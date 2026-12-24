import { compareHLC } from './hlc';
import { isMergedSource } from './object-lifecycle';
import { getSpec } from './spec-registry';
import type { MergeHint, ShiguangObject, SyncOp } from './types';

function mergeArrayAppend(existing: unknown, incoming: unknown): unknown[] {
  const base = Array.isArray(existing) ? [...existing] : [];
  const next = Array.isArray(incoming) ? incoming : [incoming];
  const seen = new Set(base.map((item) => JSON.stringify(item)));
  for (const item of next) {
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      base.push(item);
    }
  }
  return base;
}

function getMergeHint(specUrn: string, path: string, opHint?: MergeHint): MergeHint {
  if (opHint) return opHint;
  const spec = getSpec(specUrn);
  const key = path.replace(/^payload\./, '');
  if (spec?.merge_rules[key]) {
    return spec.merge_rules[key];
  }
  if (key === 'tags' || key === 'raw_entry_ids') return 'append';
  return 'lww';
}

export interface MergeResult {
  object: ShiguangObject;
  applied: boolean;
  reason: string;
}

/**
 * Applies a single SyncOp to a ShiguangObject with strict conflict convergence:
 * - Unknown payload fields are preserved untouched (Protobuf rule).
 * - Human field locks block AI overwrites on non-empty locked fields.
 * - `immutable` fields cannot be overwritten once set.
 * - `append` merges deduplicated unions.
 * - `lww` uses HLC causal ordering.
 * - `delete_soft` writes tombstone `deleted_at`; `restore` reverses a tombstone;
 *   `purge` clears content permanently and can never be restored.
 */
export function applySyncOp(obj: ShiguangObject, op: SyncOp): MergeResult {
  const result = applySyncOpInner(obj, op);
  if (!result.applied) return result;
  return {
    ...result,
    object: { ...result.object, revision: (obj.revision ?? 0) + 1 },
  };
}

function applySyncOpInner(obj: ShiguangObject, op: SyncOp): MergeResult {
  const next: ShiguangObject = {
    ...obj,
    raw_entry_ids: [...(obj.raw_entry_ids ?? [])],
    tags: [...(obj.tags ?? [])],
    payload: { ...(obj.payload ?? {}) },
    field_locks: { ...(obj.field_locks ?? {}) },
  };

  if (op.op_type === 'delete_soft') {
    if (!next.deleted_at || compareHLC(op.hlc, next.version_hlc) >= 0) {
      next.deleted_at = op.created_at;
      next.deleted_by = op.actor_kind;
      next.delete_reason = op.reason ?? obj.delete_reason ?? null;
      next.restored_at = null;
      next.updated_at = op.created_at;
      next.version_hlc = op.hlc;
      return { object: next, applied: true, reason: 'soft_deleted' };
    }
    return { object: next, applied: false, reason: 'stale_hlc' };
  }

  // Soft-delete reversal: restores the tombstone without resurrecting purged content.
  if (op.op_type === 'restore') {
    if (next.purged_at) {
      return { object: next, applied: false, reason: 'already_purged' };
    }
    // Merge sources were absorbed into a surviving target; restoring them
    // alone would resurrect duplicate data, so the merge is irreversible here.
    if (isMergedSource(next)) {
      return { object: next, applied: false, reason: 'merged_source_restore_forbidden' };
    }
    if (!next.deleted_at) {
      return { object: next, applied: false, reason: 'not_deleted' };
    }
    if (compareHLC(op.hlc, next.version_hlc) < 0) {
      return { object: next, applied: false, reason: 'stale_hlc' };
    }
    next.deleted_at = null;
    next.deleted_by = null;
    next.delete_reason = null;
    next.restored_at = op.created_at;
    next.updated_at = op.created_at;
    next.version_hlc = op.hlc;
    return { object: next, applied: true, reason: 'restored' };
  }

  if (op.op_type === 'purge') {
    next.payload = { title: '已彻底抹除的内容' };
    next.tags = [];
    next.purged_at = op.created_at;
    next.deleted_at = op.created_at;
    next.deleted_by = op.actor_kind;
    next.delete_reason = op.reason ?? obj.delete_reason ?? null;
    next.updated_at = op.created_at;
    next.version_hlc = op.hlc;
    return { object: next, applied: true, reason: 'purged' };
  }

  // Once purged, never resurrect content
  if (next.purged_at) {
    return { object: next, applied: false, reason: 'already_purged' };
  }

  const hint = getMergeHint(next.spec_urn, op.path, op.merge_hint);
  const parsedValue = op.value_json !== undefined && op.value_json !== null ? JSON.parse(op.value_json) : null;

  // Envelope string-set handling: `set` replaces the whole set (human form edits),
  // `remove` subtracts, and anything else unions so concurrent additions survive.
  if (op.path === 'tags' || op.path === 'raw_entry_ids') {
    const isTags = op.path === 'tags';
    const base = isTags ? next.tags : next.raw_entry_ids;
    const incoming =
      parsedValue === undefined || parsedValue === null
        ? []
        : (Array.isArray(parsedValue) ? parsedValue : [parsedValue]).map(String);

    let merged: string[];
    if (op.op_type === 'set') {
      merged = Array.from(new Set(incoming));
    } else if (op.op_type === 'remove') {
      const dropped = new Set(incoming);
      merged = base.filter((item) => !dropped.has(item));
    } else {
      merged = mergeArrayAppend(base, incoming) as string[];
    }

    if (isTags) {
      next.tags = merged;
    } else {
      next.raw_entry_ids = merged;
    }
    if (compareHLC(op.hlc, next.version_hlc) > 0) next.version_hlc = op.hlc;
    next.updated_at = op.created_at;
    return {
      object: next,
      applied: true,
      reason: op.op_type === 'set' ? 'set_replaced' : 'set_appended',
    };
  }

  const isPayloadField = op.path.startsWith('payload.');
  const fieldKey = isPayloadField ? op.path.slice('payload.'.length) : op.path;
  const currentValue = isPayloadField ? next.payload[fieldKey] : next[fieldKey];
  const existingLock = next.field_locks[op.path];

  // Immutable guardrail
  if (hint === 'immutable' && currentValue !== undefined && currentValue !== null && currentValue !== '') {
    return { object: next, applied: false, reason: 'immutable_field' };
  }

  // Human priority over AI guardrail
  const isIncomingAI = op.actor_kind === 'ai';
  const isLockedByHuman = existingLock?.locked_by === 'human';
  const currentIsNonEmpty =
    currentValue !== undefined &&
    currentValue !== null &&
    currentValue !== '' &&
    !(Array.isArray(currentValue) && currentValue.length === 0);

  if (isIncomingAI && isLockedByHuman && currentIsNonEmpty) {
    return { object: next, applied: false, reason: 'blocked_by_human_lock' };
  }

  // Append merge does not discard concurrent additions
  // Spec-level "append" defaults only apply to additive ops: a full-array
  // `set` (human form edit) must replace, exactly like the envelope tags rule.
  // Ops that explicitly carry merge_hint "append" (AI unions) keep appending.
  const explicitAppend = op.merge_hint === 'append';
  if (op.op_type === 'add' || (explicitAppend && hint === 'append')) {
    const merged = mergeArrayAppend(currentValue, parsedValue);
    if (isPayloadField) {
      next.payload[fieldKey] = merged;
    } else {
      next[fieldKey] = merged;
    }
    if (op.actor_kind === 'human') {
      next.field_locks[op.path] = { locked_by: 'human', hlc: op.hlc, updated_at: op.created_at };
    }
    if (compareHLC(op.hlc, next.version_hlc) > 0) next.version_hlc = op.hlc;
    next.updated_at = op.created_at;
    return { object: next, applied: true, reason: 'array_appended' };
  }

  // LWW / CRDT text fallback guarded by HLC
  if (existingLock && compareHLC(op.hlc, existingLock.hlc) < 0) {
    return { object: next, applied: false, reason: 'stale_hlc' };
  }

  if (op.op_type === 'remove') {
    if (isPayloadField) {
      delete next.payload[fieldKey];
    } else {
      delete next[fieldKey];
    }
  } else {
    if (isPayloadField) {
      next.payload[fieldKey] = parsedValue;
    } else {
      next[fieldKey] = parsedValue;
    }
  }

  if (op.actor_kind === 'human') {
    next.field_locks[op.path] = { locked_by: 'human', hlc: op.hlc, updated_at: op.created_at };
  }
  if (compareHLC(op.hlc, next.version_hlc) > 0) next.version_hlc = op.hlc;
  next.updated_at = op.created_at;

  return { object: next, applied: true, reason: 'applied_lww' };
}

export function replaySyncOps(base: ShiguangObject, ops: SyncOp[]): ShiguangObject {
  const sorted = [...ops].sort((a, b) => compareHLC(a.hlc, b.hlc));
  let current = base;
  for (const op of sorted) {
    current = applySyncOp(current, op).object;
  }
  return current;
}
