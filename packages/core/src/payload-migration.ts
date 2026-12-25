/**
 * One-shot migration for local dev data written before the unified object
 * schema (content / status / pinned_at / captured_at / progress / due_at /
 * key_points / trigger_context; idea relations in the relations store).
 *
 * This is a migration, not backward compatibility: the returned object only
 * contains the new field names. Unknown / custom specs are passed through
 * untouched (unknown-field passthrough).
 */
import { getSpec } from './spec-registry';
import { SPEC_URNS } from './types';
import type { ObjectRelation, ShiguangObject } from './types';

export interface LegacyNormalizeOptions {
  /** Timestamp used when a legacy `note.pinned: true` needs a `pinned_at`. */
  now?: string;
}

export interface LegacyNormalizeResult {
  object: ShiguangObject;
  changed: boolean;
  /** Relations extracted from removed payload fields (idea.linked_object_ids). */
  relations: ObjectRelation[];
}

/** old payload key -> new payload key for each renamed/replaced schema field. */
const FIELD_RENAMES: Record<string, Record<string, string>> = {
  [SPEC_URNS.NOTE]: { body_md: 'content', note_status: 'status' },
  [SPEC_URNS.IDEA]: { body: 'content', maturity: 'status' },
  [SPEC_URNS.TASK]: { goal: 'content', state: 'status' },
  [SPEC_URNS.CLIP]: {
    snapshot_md: 'content',
    highlights: 'key_points',
    saved_at: 'captured_at',
    reading_progress: 'progress',
  },
  [SPEC_URNS.BILL]: { next_due_at: 'due_at' },
};

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Normalizes one legacy object into the current schema. Pure: the input is
 * never mutated; returns extracted relations plus a `changed` flag so callers
 * can skip unchanged rows.
 */
export function normalizeLegacyObject(
  input: ShiguangObject,
  options: LegacyNormalizeOptions = {}
): LegacyNormalizeResult {
  const now = options.now ?? new Date().toISOString();
  const payload: Record<string, unknown> = { ...asRecord(input.payload) };
  const fieldLocks: Record<string, unknown> = { ...asRecord(input.field_locks) };
  const relations: ObjectRelation[] = [];
  const specUrn = input.spec_urn;
  const renames = FIELD_RENAMES[specUrn] ?? {};

  for (const [oldKey, newKey] of Object.entries(renames)) {
    if (!(oldKey in payload)) continue;
    if (!(newKey in payload) || payload[newKey] === undefined || payload[newKey] === null) {
      payload[newKey] = payload[oldKey];
    }
    delete payload[oldKey];
  }

  if (specUrn === SPEC_URNS.NOTE) {
    if ('pinned' in payload) {
      if (payload.pinned === true && (payload.pinned_at === undefined || payload.pinned_at === null)) {
        payload.pinned_at = now;
      }
      delete payload.pinned;
    }
  }

  if (specUrn === SPEC_URNS.IDEA) {
    if ('source_trigger' in payload) {
      const source = payload.source_trigger;
      if (typeof source === 'string' && source.trim()) {
        const existing = typeof payload.trigger_context === 'string' ? payload.trigger_context.trim() : '';
        if (!existing) payload.trigger_context = source.trim();
        else if (!existing.includes(source.trim())) payload.trigger_context = `${existing}（来源：${source.trim()}）`;
      }
      delete payload.source_trigger;
    }
    if ('linked_object_ids' in payload) {
      const ids = payload.linked_object_ids;
      if (Array.isArray(ids)) {
        const seen = new Set<string>();
        for (const rawId of ids) {
          if (typeof rawId !== 'string') continue;
          const dstId = rawId.trim();
          if (!dstId || dstId === input.object_id || seen.has(dstId)) continue;
          seen.add(dstId);
          relations.push({
            src_id: input.object_id,
            dst_id: dstId,
            kind: 'related_to',
            actor_kind: 'system',
            created_at: input.created_at || now,
          });
        }
      }
      delete payload.linked_object_ids;
    }
  }

  // Field locks keyed by `payload.<old_field>` follow the renamed field.
  for (const [oldKey, newKey] of Object.entries(renames)) {
    const oldPath = `payload.${oldKey}`;
    const newPath = `payload.${newKey}`;
    if (oldPath in fieldLocks) {
      if (!(newPath in fieldLocks)) fieldLocks[newPath] = fieldLocks[oldPath];
      delete fieldLocks[oldPath];
    }
  }
  if (specUrn === SPEC_URNS.NOTE && 'payload.pinned' in fieldLocks) {
    delete fieldLocks['payload.pinned'];
  }

  const spec = getSpec(specUrn);
  const schemaVersion = spec?.schema_version ?? input.schema_version;

  const next: ShiguangObject = {
    ...input,
    schema_version: schemaVersion,
    payload,
    field_locks: fieldLocks as ShiguangObject['field_locks'],
  };
  const changed =
    JSON.stringify(next.payload) !== JSON.stringify(input.payload) ||
    JSON.stringify(next.field_locks) !== JSON.stringify(input.field_locks) ||
    next.schema_version !== input.schema_version;

  return { object: changed ? next : input, changed, relations };
}

/**
 * Normalizes every object of an export bundle before validation/import and
 * returns any relations extracted from legacy payload fields so they can be
 * merged into `bundle.relations`.
 */
export function normalizeLegacyBundle<T extends { objects?: ShiguangObject[]; relations?: ObjectRelation[] }>(
  bundle: T,
  options: LegacyNormalizeOptions = {}
): T {
  const objects = Array.isArray(bundle.objects) ? bundle.objects : [];
  const extraRelations: ObjectRelation[] = [];
  const normalized = objects.map((obj) => {
    const result = normalizeLegacyObject(obj, options);
    extraRelations.push(...result.relations);
    return result.object;
  });
  if (extraRelations.length === 0) {
    return normalized === bundle.objects ? bundle : { ...bundle, objects: normalized };
  }
  const existing = Array.isArray(bundle.relations) ? bundle.relations : [];
  const seen = new Set(existing.map((r) => `${r.src_id}::${r.dst_id}::${r.kind}`));
  const mergedRelations = [...existing];
  for (const rel of extraRelations) {
    const key = `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
    if (seen.has(key)) continue;
    seen.add(key);
    mergedRelations.push(rel);
  }
  return { ...bundle, objects: normalized, relations: mergedRelations };
}
