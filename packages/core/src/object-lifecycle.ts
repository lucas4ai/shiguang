import type { ActorKind, ObjectRelation, ShiguangObject, SyncOp } from './types';

/** Tombstone reason prefix marking an object absorbed by a merge. */
export const MERGED_INTO_REASON_PREFIX = 'merged_into:';

export interface LifecycleOpOptions {
  opId: string;
  hlc: string;
  deviceId: string;
  createdAt: string;
  actorKind?: ActorKind;
  appId?: string;
  reason?: string | null;
}

function baseOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    op_id: opts.opId,
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: opts.hlc,
    device_id: opts.deviceId,
    app_id: opts.appId ?? 'shiguang-web',
    actor_kind: opts.actorKind ?? 'human',
    op_type: 'set',
    path: 'deleted_at',
    merge_hint: 'lww',
    reason: opts.reason ?? null,
    created_at: opts.createdAt,
  };
}

/**
 * Writes a soft-delete tombstone (`deleted_at` + actor + reason) so the object
 * disappears from lists and the search index without destroying its lineage.
 * Deletion is an administrative op, intentionally not surfaced as a primary UI action.
 */
export function buildSoftDeleteOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    ...baseOp(obj, opts),
    op_type: 'delete_soft',
    value_json: JSON.stringify(opts.createdAt),
  };
}

/** Reverses a soft-delete tombstone. Purged objects can never be restored. */
export function buildRestoreOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    ...baseOp(obj, opts),
    op_type: 'restore',
    value_json: JSON.stringify(null),
  };
}

/**
 * Typed merge lineage: `source` was merged INTO `target` and tombstoned.
 * Written by the merge primitive with `actor_kind: 'system'` (derived write).
 */
export function buildMergedIntoRelation(
  sourceId: string,
  targetId: string,
  createdAt: string
): ObjectRelation {
  return {
    src_id: sourceId,
    dst_id: targetId,
    kind: 'merged_into',
    actor_kind: 'system',
    created_at: createdAt,
  };
}

/** Tombstone reason recorded on a merged source: `merged_into:<target_id>`. */
export function mergedIntoReason(targetId: string): string {
  return `${MERGED_INTO_REASON_PREFIX}${targetId}`;
}

/** True when the object is a merge source tombstone (restore is forbidden). */
export function isMergedSource(obj: Pick<ShiguangObject, 'delete_reason'>): boolean {
  return (
    typeof obj.delete_reason === 'string' &&
    obj.delete_reason.startsWith(MERGED_INTO_REASON_PREFIX)
  );
}

/** Extracts the surviving target id from a `merged_into:<target_id>` reason. */
export function mergedIntoTargetId(reason: string | null | undefined): string | null {
  if (typeof reason !== 'string' || !reason.startsWith(MERGED_INTO_REASON_PREFIX)) return null;
  const id = reason.slice(MERGED_INTO_REASON_PREFIX.length).trim();
  return id || null;
}

/** Privacy purge: clears payload + blobs permanently and marks the object purged. */
export function buildPurgeOp(obj: ShiguangObject, opts: LifecycleOpOptions): SyncOp {
  return {
    ...baseOp(obj, opts),
    op_type: 'purge',
    path: '*',
    merge_hint: undefined,
    value_json: undefined,
  };
}
