/**
 * 日程参与者 AI 解析的客户端辅助（纯函数，可单测）。
 *
 * 服务端 `/api/ai/triage` 的 event item 携带 `attendees`（`AttendeeResolution`，见
 * `server/ai/attendee-resolution.ts`）；这里负责：
 * - 把本地联系人投影成请求体里的 `contacts` 白名单；
 * - 从解析结果得到「可直接写入 attendee 关系的联系人 id」（唯一命中 + 默认「我」）；
 * - 生成不确定项的提示文案（多候选必须让用户选择、无命中给一键新建入口）；
 * - 从 `create_contact_and_join` 动作得到新建联系人 payload（一键新建并加入）。
 */
import {
  SPEC_URNS,
  isSelfContact,
  type ContactPayload,
  type ShiguangObject,
} from '@shiguang/core';
import { getObjectTitle } from './format';
import { applySpecCreationDefaults } from './objectDefaults';

export type AttendeeMatchKind =
  | 'self'
  | 'exact'
  | 'nickname'
  | 'homophone'
  | 'containment'
  | 'fuzzy';

export interface AttendeeCandidateScore {
  contact_id: string;
  title: string;
  score: number;
  match: AttendeeMatchKind;
}

export interface AttendeeAction {
  type: 'join_resolved' | 'choose_candidate' | 'create_contact_and_join';
  mention: string;
  contact_id?: string;
  title?: string;
  self?: boolean;
  candidates?: AttendeeCandidateScore[];
  suggested_contact?: Record<string, unknown>;
}

/** Mirror of the server `AttendeeResolution` shape (kept structural, no server import). */
export interface AttendeeResolution {
  mentions: string[];
  resolved: Array<AttendeeCandidateScore & { mention: string }>;
  ambiguous: Array<{ mention: string; candidates: AttendeeCandidateScore[] }>;
  unmatched: Array<{ mention: string; suggested_contact: Record<string, unknown> }>;
  include_self: boolean;
  self_contact_id: string | null;
  actions: AttendeeAction[];
  llm_used?: boolean;
}

export interface AttendeeContactPayload {
  object_id: string;
  title: string;
  nicknames?: string[];
  category?: string;
  is_self?: boolean;
}

function isLive(obj: ShiguangObject): boolean {
  return !obj.deleted_at && !obj.purged_at;
}

/**
 * Project live contacts into the `/api/ai/triage` request `contacts` payload
 * (same whitelist shape as the server sanitizer: id / title / nicknames / category / is_self).
 */
export function buildAttendeeContactsPayload(
  objects: readonly ShiguangObject[],
  limit = 500
): AttendeeContactPayload[] {
  const out: AttendeeContactPayload[] = [];
  for (const obj of objects) {
    if (out.length >= limit) break;
    if (obj.spec_urn !== SPEC_URNS.CONTACT || !isLive(obj)) continue;
    const title = getObjectTitle(obj).trim();
    if (!title) continue;
    const payload = (obj.payload ?? {}) as ContactPayload;
    const nicknames = Array.isArray(payload.nicknames)
      ? payload.nicknames
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .map((n) => n.trim())
          .slice(0, 8)
      : [];
    const entry: AttendeeContactPayload = { object_id: obj.object_id, title };
    if (nicknames.length > 0) entry.nicknames = nicknames;
    const category = typeof payload.category === 'string' ? payload.category.trim() : '';
    if (category) entry.category = category.slice(0, 32);
    if (isSelfContact(obj)) entry.is_self = true;
    out.push(entry);
  }
  return out;
}

/**
 * Contact ids to join for one event from a resolution: uniquely resolved
 * contacts first, then the default 「我」 when `include_self` is on. Deduped,
 * order preserved; ambiguous / unmatched mentions are never included.
 */
export function attendeeContactIdsFromResolution(
  resolution: AttendeeResolution | null | undefined,
  fallbackSelfId?: string | null
): string[] {
  if (!resolution) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (!id || seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };
  for (const item of resolution.resolved ?? []) add(item.contact_id);
  if (resolution.include_self !== false) {
    add(resolution.self_contact_id ?? fallbackSelfId ?? null);
  }
  return ids;
}

/**
 * Human-readable follow-ups for the non-confident cases (never silently guessed):
 * ambiguous → 让用户选择；unmatched → 说明可一键新建联系人并加入。
 */
export function describeAttendeeFollowups(
  resolution: AttendeeResolution | null | undefined
): string[] {
  if (!resolution) return [];
  const lines: string[] = [];
  for (const item of resolution.ambiguous ?? []) {
    const names = (item.candidates ?? []).map((c) => c.title).filter(Boolean);
    lines.push(
      names.length > 0
        ? `「${item.mention}」匹配到多个联系人（${names.join(' / ')}），请在参与者里选择`
        : `「${item.mention}」匹配到多个联系人，请在参与者里选择`
    );
  }
  for (const item of resolution.unmatched ?? []) {
    lines.push(`「${item.mention}」未找到对应联系人，可新建联系人并加入参与者`);
  }
  return lines;
}

/** Actions that require a user decision (choose candidate / one-click create). */
export function pendingAttendeeActions(
  resolution: AttendeeResolution | null | undefined
): AttendeeAction[] {
  if (!resolution) return [];
  return (resolution.actions ?? []).filter(
    (action) => action.type === 'choose_candidate' || action.type === 'create_contact_and_join'
  );
}

/**
 * Payload for the one-click「新建联系人并加入」action: contact creation defaults
 * applied on top of the server-suggested contact payload (title = mention,
 * is_self=false, status active, empty nullable fields).
 */
export function buildContactPayloadForUnmatched(
  suggested: Record<string, unknown> | null | undefined,
  mention: string
): Record<string, unknown> {
  const title = (suggested?.title as string | undefined)?.trim() || mention.trim();
  return applySpecCreationDefaults(SPEC_URNS.CONTACT, {
    ...(suggested ?? {}),
    title,
    is_self: false,
  });
}

/** True when the resolution has nothing to link and nothing to follow up. */
export function isAttendeeResolutionEmpty(resolution: AttendeeResolution | null | undefined): boolean {
  if (!resolution) return true;
  return (
    (resolution.resolved?.length ?? 0) === 0 &&
    (resolution.ambiguous?.length ?? 0) === 0 &&
    (resolution.unmatched?.length ?? 0) === 0
  );
}
