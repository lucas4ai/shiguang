/**
 * 自我联系人（「我」）—— 联系人的本人/自我标识与默认创建者语义。
 *
 * 约定（docs/design/expired-info-policy.md 同批设计、ADR-005 §7.3 contact）：
 * - 联系人的 `payload.is_self === true` 是「我」的唯一标识（不新增对象类型）；
 * - 全局唯一：同一时刻只允许一条 live 的 self 联系人（写入时 sanitizeSelfContactFlag 兜底）；
 * - 不可删除：`isSelfContactProtected()` 判定为真时任何删除路径都必须拒绝；
 * - 固定 `object_id`（`obj_self_contact`）便于默认参与者 / 默认创建者引用，但查找永远按
 *   `is_self` 标记（显式导入 / 迁移的旧数据也能识别）。
 *
 * 纯函数：无 DOM、无仓储、无 `Date.now()` 默认值，`now` 由调用方传入。
 */
import { formatHLC } from './hlc';
import { getSpec } from './spec-registry';
import { ATTENDEE_RELATION_KIND } from './attendee-relations';
import { SPEC_URNS, type ActorKind, type ObjectRelation, type ShiguangObject, type SyncOp } from './types';

/** 联系人的「我」标记字段（与 contact.v1.1.0 schema 一致）。 */
export const SELF_CONTACT_FLAG = 'is_self' as const;
/** 自我联系人的默认显示名（真实姓名等由用户后补）。 */
export const SELF_CONTACT_DEFAULT_TITLE = '我';
/** 固定 object_id：AI 默认参与者 / 默认创建者引用稳定可预期。 */
export const SELF_CONTACT_OBJECT_ID = 'obj_self_contact';
/** 一次性种子/迁移完成标记（meta 表），与 seeded_v1 同层。 */
export const SELF_CONTACT_SEEDED_META_KEY = 'self_contact_v1';

function isLive(obj: ShiguangObject | null | undefined): boolean {
  return Boolean(obj) && !obj!.deleted_at && !obj!.purged_at;
}

/** True when `obj` is a live contact carrying the self marker. */
export function isSelfContact(obj: ShiguangObject | null | undefined): boolean {
  if (!obj || obj.spec_urn !== SPEC_URNS.CONTACT) return false;
  if (!isLive(obj)) return false;
  return (obj.payload ?? {})[SELF_CONTACT_FLAG] === true;
}

/**
 * Returns the single live self contact if any. Prefers the canonical id, then
 * the earliest created_at, so the result is deterministic even on messy data.
 */
export function findSelfContact(objects: readonly ShiguangObject[]): ShiguangObject | null {
  const hits = objects.filter((obj) => isSelfContact(obj));
  if (hits.length === 0) return null;
  const canonical = hits.find((obj) => obj.object_id === SELF_CONTACT_OBJECT_ID);
  if (canonical) return canonical;
  return [...hits].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.object_id.localeCompare(b.object_id)
  )[0]!;
}

/** 不可删除保护：自我联系人（返回 true 的对象的删除路径必须拒绝）。 */
export function isSelfContactProtected(obj: ShiguangObject | null | undefined): boolean {
  return isSelfContact(obj);
}

/**
 * 全局唯一兜底：写入前清洗 `payload.is_self`。
 *
 * 若 payload 试图把 B 标成 self，而系统里已有另一条 live self 联系人 A（A !== B），
 * 则强制 B 的 `is_self=false`（不静默「转移」本人身份，也不制造第二个「我」）。
 * 当前对象本身就是那条 self 联系人时保持 `true`。
 */
export function sanitizeSelfContactFlag(
  payload: Record<string, unknown>,
  objectId: string,
  objects: readonly ShiguangObject[]
): Record<string, unknown> {
  if (payload[SELF_CONTACT_FLAG] !== true) return payload;
  const existing = findSelfContact(objects);
  if (!existing || existing.object_id === objectId) return payload;
  return { ...payload, [SELF_CONTACT_FLAG]: false };
}

export interface SelfContactBuildOptions {
  objectId?: string;
  now?: Date | string;
  deviceId?: string;
  /** HLC node id (defaults to deviceId). */
  nodeId?: string;
}

/** Builds the canonical empty 「我」 contact（真实姓名/生日/电话等留空可后补）。 */
export function buildSelfContactObject(options: SelfContactBuildOptions = {}): ShiguangObject {
  const now = typeof options.now === 'string' ? options.now : (options.now ?? new Date()).toISOString();
  const deviceId = options.deviceId ?? 'system';
  const hlc = formatHLC({ physical: Date.parse(now), logical: 0, nodeId: options.nodeId ?? deviceId });
  const objectId = options.objectId ?? SELF_CONTACT_OBJECT_ID;
  const payload: Record<string, unknown> = {
    title: SELF_CONTACT_DEFAULT_TITLE,
    is_self: true,
    nicknames: [],
    summary: '',
    content: '',
    status: 'active',
    category: '',
    phone: null,
    email: null,
    organization: null,
    location: null,
    birthday: null,
    anniversaries: [],
    reminder_at: null,
    media_refs: [],
    key_points: [],
  };
  return {
    object_id: objectId,
    spec_urn: SPEC_URNS.CONTACT,
    schema_version: getSpec(SPEC_URNS.CONTACT)?.schema_version ?? '1.1.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: hlc,
    created_at: now,
    updated_at: now,
  };
}

/** Builds the `set payload` SyncOp for one freshly built self contact. */
export function buildSelfContactOp(object: ShiguangObject, deviceId = 'system'): SyncOp {
  return {
    op_id: `op_self_contact_seed`,
    object_id: object.object_id,
    spec_urn: object.spec_urn,
    hlc: object.version_hlc,
    device_id: deviceId,
    app_id: 'shiguang-web',
    actor_kind: 'system',
    op_type: 'set',
    path: 'payload',
    merge_hint: 'lww',
    value_json: JSON.stringify(object.payload),
    reason: 'self_contact_seed',
    created_at: object.created_at,
  };
}

export interface SelfContactSeedPlan {
  /** The object to create, or null when a live self contact already exists. */
  object: ShiguangObject | null;
  /** Matching SyncOp (null together with `object`). */
  op: SyncOp | null;
}

/**
 * Idempotent seed/migration plan: creates 「我」 only when no live self contact
 * exists (existing datasets get backfilled on first boot after upgrade).
 */
export function planSelfContactSeed(input: {
  objects: readonly ShiguangObject[];
  now?: Date | string;
  deviceId?: string;
  objectId?: string;
}): SelfContactSeedPlan {
  if (findSelfContact(input.objects)) return { object: null, op: null };
  const object = buildSelfContactObject({
    now: input.now,
    deviceId: input.deviceId,
    objectId: input.objectId,
  });
  return { object, op: buildSelfContactOp(object, input.deviceId ?? 'system') };
}

/** 默认参与者/默认创建者的语义来源：自我联系人 id（不存在时 null）。 */
export function defaultSelfContactId(objects: readonly ShiguangObject[]): string | null {
  return findSelfContact(objects)?.object_id ?? null;
}

/**
 * 手动创建日程时默认带上「我」：把 self 联系人 id 置于参与者列表首位并去重。
 * 已显式移除（传入列表不含 self）的语义由调用方保留——本函数只用于「默认值」，
 * 用户保存过的列表原样使用，不强制加回。
 */
export function withDefaultSelfAttendee(
  contactIds: readonly string[],
  objects: readonly ShiguangObject[]
): string[] {
  const selfId = defaultSelfContactId(objects);
  const seen = new Set<string>();
  const out: string[] = [];
  if (selfId) {
    seen.add(selfId);
    out.push(selfId);
  }
  for (const id of contactIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Builds the default attendee relation (event → 「我」) for a newly created
 * event. Returns null when no self contact exists (e.g. data imported before
 * seeding finishes). Callers write it only when the event has no attendee
 * relation yet, so a user-removed 「我」 is never forced back.
 */
export function buildDefaultSelfAttendeeRelation(
  eventId: string,
  objects: readonly ShiguangObject[],
  actorKind: ActorKind = 'human',
  createdAt: string = new Date().toISOString()
): ObjectRelation | null {
  const selfId = defaultSelfContactId(objects);
  if (!selfId || !eventId) return null;
  return {
    src_id: eventId,
    dst_id: selfId,
    kind: ATTENDEE_RELATION_KIND,
    actor_kind: actorKind,
    created_at: createdAt,
  };
}
