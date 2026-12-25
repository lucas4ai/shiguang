/**
 * Undo batch recorder + rollback for the 30-second「拒绝」toast.
 *
 * A submission creates one UndoBatch before it writes anything. Every write
 * primitive (and the AI triage write path) records the BEFORE snapshot of the
 * objects it is about to touch (null = object did not exist yet) through
 * `recordUndoObjectBefore`. Once the submission finishes, `finalizeUndoBatch`
 * captures the AFTER snapshot of every touched object. Rejecting compares the
 * live object with the AFTER snapshot (= optimistic concurrency guard); only
 * untouched-since objects are rolled back, so later user edits are never
 * silently reverted.
 */
import {
  applySyncOp,
  compareHLC,
  tickHLC,
  type BlobRecord,
  type ObjectRelation,
  type ShiguangObject,
  type ShiguangRepository,
  type SyncOp,
} from '@shiguang/core';

export const UNDO_WINDOW_MS = 30_000;

export interface UndoObjectEntry {
  before: ShiguangObject | null;
  after: ShiguangObject | null;
}

export interface UndoBatch {
  id: string;
  createdAt: number;
  /** Original composer text (restored into the textarea on reject). */
  text: string;
  /** Attachments submitted with the text (restored on reject). */
  blobs: BlobRecord[];
  objects: Map<string, UndoObjectEntry>;
  relationsBefore: ObjectRelation[];
  relationsCaptured: boolean;
  rawIds: string[];
  runIds: string[];
}

export interface RollbackResult {
  deletedIds: string[];
  restoredIds: string[];
  /** Objects that changed after the submission; left untouched. */
  skippedIds: string[];
  removedRawIds: string[];
  removedRunIds: string[];
}

function cloneObject<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function createUndoBatch(input: {
  id: string;
  text: string;
  blobs: BlobRecord[];
  nowMs?: number;
}): UndoBatch {
  return {
    id: input.id,
    createdAt: input.nowMs ?? Date.now(),
    text: input.text,
    blobs: input.blobs.map((blob) => cloneObject(blob)),
    objects: new Map(),
    relationsBefore: [],
    relationsCaptured: false,
    rawIds: [],
    runIds: [],
  };
}

export async function recordUndoRelationSnapshot(
  repo: ShiguangRepository,
  batch: UndoBatch
): Promise<void> {
  if (batch.relationsCaptured) return;
  batch.relationsBefore = cloneObject(await repo.listRelations());
  batch.relationsCaptured = true;
}

/** Captures the object's persisted state once, before the batch mutates it. */
export async function recordUndoObjectBefore(
  repo: ShiguangRepository,
  batch: UndoBatch,
  objectId: string
): Promise<void> {
  if (batch.objects.has(objectId)) return;
  const before = await repo.getObject(objectId);
  if (batch.objects.has(objectId)) return;
  batch.objects.set(objectId, {
    before: before ? cloneObject(before) : null,
    after: null,
  });
}

/** Snapshots every touched object after the submission's writes settle. */
export async function finalizeUndoBatch(
  repo: ShiguangRepository,
  batch: UndoBatch
): Promise<void> {
  for (const [objectId, entry] of batch.objects) {
    const after = await repo.getObject(objectId);
    entry.after = after ? cloneObject(after) : null;
  }
}

/** Optimistic concurrency check: live state must equal the AFTER snapshot. */
export function isSameObjectState(
  a: ShiguangObject | null | undefined,
  b: ShiguangObject | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.object_id === b.object_id &&
    a.version_hlc === b.version_hlc &&
    a.updated_at === b.updated_at &&
    (a.deleted_at ?? null) === (b.deleted_at ?? null) &&
    JSON.stringify(a.payload ?? null) === JSON.stringify(b.payload ?? null) &&
    JSON.stringify(a.tags ?? []) === JSON.stringify(b.tags ?? []) &&
    JSON.stringify(a.field_locks ?? {}) === JSON.stringify(b.field_locks ?? {}) &&
    JSON.stringify(a.raw_entry_ids ?? []) === JSON.stringify(b.raw_entry_ids ?? [])
  );
}

function relationKey(rel: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>): string {
  return `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
}

function diff(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
}

function buildRollbackOps(
  current: ShiguangObject,
  before: ShiguangObject,
  batchId: string,
  deviceId: string,
  nextHlc: () => string,
  now: () => string
): SyncOp[] {
  const ops: SyncOp[] = [];
  const push = (path: string, value: unknown) => {
    ops.push({
      op_id: `op_undo_${batchId}_${ops.length.toString(36)}_${Math.random()
        .toString(36)
        .slice(2, 8)}`,
      object_id: current.object_id,
      spec_urn: current.spec_urn,
      hlc: nextHlc(),
      device_id: deviceId,
      app_id: 'shiguang-web',
      actor_kind: 'system',
      op_type: 'set',
      path,
      merge_hint: 'lww',
      value_json: JSON.stringify(value ?? null),
      created_at: now(),
      reason: `undo:${batchId}`,
    });
  };

  if (diff(current.payload, before.payload)) push('payload', before.payload ?? {});
  if (diff(current.tags ?? [], before.tags ?? [])) push('tags', before.tags ?? []);
  if (diff(current.field_locks ?? {}, before.field_locks ?? {})) {
    push('field_locks', before.field_locks ?? {});
  }
  if (diff(current.raw_entry_ids ?? [], before.raw_entry_ids ?? [])) {
    push('raw_entry_ids', before.raw_entry_ids ?? []);
  }
  if (diff(current.privacy ?? null, before.privacy ?? null)) {
    push('privacy', before.privacy ?? null);
  }
  for (const key of [
    'deleted_at',
    'deleted_by',
    'delete_reason',
    'restored_at',
    'purged_at',
  ] as const) {
    if ((current[key] ?? null) !== (before[key] ?? null)) {
      push(key, before[key] ?? null);
    }
  }
  return ops;
}

export interface RollbackOptions {
  deviceId: string;
  nextHlc: () => string;
  now?: () => string;
}

export async function rollbackUndoBatch(
  repo: ShiguangRepository,
  batch: UndoBatch,
  options: RollbackOptions
): Promise<RollbackResult> {
  const now = options.now ?? (() => new Date().toISOString());
  let lastHlc: string | null = null;
  const nextMonotonicHlc = (): string => {
    const raw = options.nextHlc();
    const hlc =
      lastHlc && compareHLC(raw, lastHlc) <= 0 ? tickHLC(lastHlc, options.deviceId) : raw;
    lastHlc = hlc;
    return hlc;
  };

  const result: RollbackResult = {
    deletedIds: [],
    restoredIds: [],
    skippedIds: [],
    removedRawIds: [],
    removedRunIds: [],
  };

  for (const [objectId, entry] of batch.objects) {
    const current = await repo.getObject(objectId);
    if (!entry.before && !entry.after && !current) continue;
    if (!isSameObjectState(entry.after, current)) {
      result.skippedIds.push(objectId);
      continue;
    }
    if (entry.before === null) {
      // Created by this submission → hard delete it and its derived records.
      if (current) await repo.hardDeleteObject?.(objectId);
      result.deletedIds.push(objectId);
      continue;
    }
    if (!current) {
      result.skippedIds.push(objectId);
      continue;
    }
    const ops = buildRollbackOps(
      current,
      entry.before,
      batch.id,
      options.deviceId,
      nextMonotonicHlc,
      now
    );
    let updated = current;
    for (const op of ops) {
      updated = applySyncOp(updated, op).object;
      await repo.appendOp(op);
    }
    await repo.putObject(updated);
    result.restoredIds.push(objectId);
  }

  // Relations: restore prior relations touching rolled-back objects and
  // remove relations added by this submission.
  if (batch.relationsCaptured && repo.listRelations && repo.putRelation && repo.deleteRelation) {
    const beforeMap = new Map(batch.relationsBefore.map((rel) => [relationKey(rel), rel]));
    const currentRelations = await repo.listRelations();
    const currentMap = new Map(currentRelations.map((rel) => [relationKey(rel), rel]));
    const relevantIds = new Set<string>([
      ...result.restoredIds,
      ...result.deletedIds,
      ...batch.rawIds,
    ]);
    const touchesRelevant = (rel: ObjectRelation) =>
      relevantIds.has(rel.src_id) || relevantIds.has(rel.dst_id);
    for (const [key, rel] of beforeMap) {
      if (!touchesRelevant(rel)) continue;
      const cur = currentMap.get(key);
      if (!cur || cur.actor_kind !== rel.actor_kind || cur.created_at !== rel.created_at) {
        await repo.putRelation(cloneObject(rel));
      }
    }
    for (const [key, rel] of currentMap) {
      if (!touchesRelevant(rel)) continue;
      if (!beforeMap.has(key)) {
        await repo.deleteRelation({
          src_id: rel.src_id,
          dst_id: rel.dst_id,
          kind: rel.kind,
        });
      }
    }
  }

  // Raw entries / processing runs created by this submission are only removed
  // when no object was skipped (otherwise lineage may still be referenced).
  if (result.skippedIds.length === 0) {
    for (const runId of Array.from(new Set(batch.runIds))) {
      await repo.deleteProcessingRun?.(runId);
      result.removedRunIds.push(runId);
    }
    for (const rawId of Array.from(new Set(batch.rawIds))) {
      await repo.deleteRawEntry?.(rawId);
      result.removedRawIds.push(rawId);
    }
  }

  return result;
}
