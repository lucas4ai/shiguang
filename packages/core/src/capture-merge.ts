import { applySyncOp } from './sync-merge';
import type { ShiguangObject, SyncOp } from './types';

export type UpdateAction = 'append' | 'supersede';

export interface CaptureUpdateOpInput {
  target: ShiguangObject;
  /** Payload fields the AI extracted from the new input. */
  incomingPayload: Record<string, unknown>;
  incomingTags?: string[];
  action: UpdateAction;
  /** Fields the AI must never write, e.g. user-locked or schema-critical keys. */
  protectedFields?: string[];
  /**
   * When true, an explicit `null` in `incomingPayload` clears an existing
   * non-null field in `supersede` mode (object-scope partial updates).
   * Callers are responsible for filtering out required / human-locked fields
   * (e.g. `mergeObjectScopedPayload` does). Off by default: generic capture
   * updates must never accidentally wipe fields because the AI emitted nulls.
   */
  allowNullClear?: boolean;
  hlc: string;
  deviceId: string;
  createdAt: string;
  opIdPrefix: string;
}

export interface CaptureUpdateResult {
  object: ShiguangObject;
  ops: SyncOp[];
  /** Fields skipped because the target is human-locked or schema-protected. */
  skippedFields: string[];
}

/**
 * Payload keys that describe *how* the object was produced rather than what
 * the user is working on. AI updates never rewrite these.
 */
export const SCHEMA_OWNED_FIELDS = new Set([
  'source_url',
  'media_kind',
  'extracted_meta',
  'media_refs',
]);

/**
 * Builds the field-level SyncOp batch that lands a new user input on an
 * existing object.
 *
 * - `append`: merges list fields, leaves existing scalars unless the incoming
 *   value is non-empty and the field is editable.
 * - `supersede`: incoming non-empty scalars overwrite editable fields.
 *
 * In both modes a human-locked field or a schema-owned field is skipped, never
 * silently overwritten.
 */
export function buildCaptureUpdateOps(input: CaptureUpdateOpInput): CaptureUpdateResult {
  const { target, incomingPayload, action, hlc, deviceId, createdAt, opIdPrefix } = input;
  const protectedFields = new Set(input.protectedFields ?? []);
  const ops: SyncOp[] = [];
  const skippedFields: string[] = [];

  const keys = new Set<string>([
    ...Object.keys(incomingPayload ?? {}),
    ...(action === 'append' ? [] : Object.keys(target.payload ?? {})),
  ]);

  let index = 0;
  for (const key of keys) {
    if (key === 'title') continue; // handled explicitly below (LWW unless human-locked)
    if (SCHEMA_OWNED_FIELDS.has(key)) {
      skippedFields.push(key);
      continue;
    }
    if (protectedFields.has(key) || target.field_locks?.[`payload.${key}`]?.locked_by === 'human') {
      skippedFields.push(key);
      continue;
    }
    const existing = target.payload[key];
    const incoming = incomingPayload[key];

    if (action === 'append') {
      if (incoming === undefined || incoming === null) continue;
      if (Array.isArray(existing) && Array.isArray(incoming)) {
        const union = [...existing];
        const seen = new Set(union.map((item) => JSON.stringify(item)));
        for (const item of incoming) {
          const key2 = JSON.stringify(item);
          if (!seen.has(key2)) {
            seen.add(key2);
            union.push(item);
          }
        }
        if (JSON.stringify(union) !== JSON.stringify(existing)) {
          ops.push(makeOp(target, `payload.${key}`, union, hlc, deviceId, createdAt, opIdPrefix, index++));
        }
        continue;
      }
      if (typeof existing === 'string' && typeof incoming === 'string') {
        // Append mode never overwrites user text; only fills blanks.
        if (!existing.trim() && incoming.trim()) {
          ops.push(makeOp(target, `payload.${key}`, incoming, hlc, deviceId, createdAt, opIdPrefix, index++));
        }
        continue;
      }
      if (existing === undefined || existing === null || existing === '') {
        ops.push(makeOp(target, `payload.${key}`, incoming, hlc, deviceId, createdAt, opIdPrefix, index++));
      }
      continue;
    }

    // supersede: only non-empty incoming values replace the existing field.
    if (incoming === undefined) continue;
    if (incoming === null) {
      if (!input.allowNullClear) continue;
      if (existing === null || existing === undefined) continue;
      ops.push(makeOp(target, `payload.${key}`, null, hlc, deviceId, createdAt, opIdPrefix, index++));
      continue;
    }
    if (typeof incoming === 'string' && !incoming.trim()) continue;
    if (JSON.stringify(incoming) === JSON.stringify(existing)) continue;
    ops.push(makeOp(target, `payload.${key}`, incoming, hlc, deviceId, createdAt, opIdPrefix, index++));
  }

  // Title: LWW when the AI extracts a shorter/cleaner title, unless the user
  // has locked it. Applies in both append and supersede modes.
  const incomingTitle = incomingPayload.title;
  const titleLocked =
    protectedFields.has('title') ||
    target.field_locks?.['payload.title']?.locked_by === 'human';
  if (titleLocked) {
    if (incomingTitle !== undefined) skippedFields.push('title');
  } else if (
    typeof incomingTitle === 'string' &&
    incomingTitle.trim() &&
    JSON.stringify(incomingTitle) !== JSON.stringify(target.payload.title)
  ) {
    ops.push(
      makeOp(target, 'payload.title', incomingTitle, hlc, deviceId, createdAt, opIdPrefix, index++)
    );
  }

  // Tags always union — AI never deletes a user's tag.
  const incomingTags = input.incomingTags ?? [];
  if (incomingTags.length > 0) {
    const merged = Array.from(new Set([...(target.tags ?? []), ...incomingTags]));
    if (merged.length !== (target.tags ?? []).length) {
      ops.push({
        op_id: `${opIdPrefix}_tags`,
        object_id: target.object_id,
        spec_urn: target.spec_urn,
        hlc,
        device_id: deviceId,
        app_id: 'shiguang-web',
        actor_kind: 'ai',
        op_type: 'add',
        path: 'tags',
        merge_hint: 'append',
        value_json: JSON.stringify(incomingTags),
        created_at: createdAt,
      });
    }
  }

  let object = target;
  for (const op of ops) {
    object = applySyncOp(object, op).object;
  }
  return { object, ops, skippedFields };
}

function makeOp(
  target: ShiguangObject,
  path: string,
  value: unknown,
  hlc: string,
  deviceId: string,
  createdAt: string,
  opIdPrefix: string,
  index: number
): SyncOp {
  return {
    op_id: `${opIdPrefix}_${index}`,
    object_id: target.object_id,
    spec_urn: target.spec_urn,
    hlc,
    device_id: deviceId,
    app_id: 'shiguang-web',
    actor_kind: 'ai',
    op_type: Array.isArray(value) ? 'add' : 'set',
    path,
    merge_hint: Array.isArray(value) ? 'append' : 'lww',
    value_json: JSON.stringify(value),
    created_at: createdAt,
  };
}
