import type { ActorKind, ShiguangObject, SyncOp } from './types';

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
