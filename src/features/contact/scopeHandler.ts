/**
 * Contact (联系人) object-scope deterministic commands:
 * 「把张三生日设成3月5号」「生日改成 1990-03-05」「把结婚纪念日设成5月1号」
 * 「标记为已归档 / 恢复活跃」。写入 birthday/anniversaries 并派发派生 reminder_at。
 */
import {
  SPEC_URNS,
  deriveContactReminderAt,
  type Anniversary,
  type ShiguangObject,
} from '@shiguang/core';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { getObjectTitle } from '../../utils/format';

const CONTACT_URN = SPEC_URNS.CONTACT;
const TAIL = /[。.!！?？\s]+$/u;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function validMonthDay(month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  if (month === 2 && day === 29) return true;
  return day <= daysInMonth(2024, month);
}

/**
 * Extracts a date from natural birthday text.
 * Full date → `YYYY-MM-DD`; month-day → fills the current year when still ahead
 * (same month/day counts as today), otherwise next year.
 */
export function parseContactDate(
  text: string,
  now: Date = new Date()
): { date: string; yearKnown: boolean } | null {
  const full = /(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*[日号]?/.exec(text);
  if (full) {
    const year = Number(full[1]);
    const month = Number(full[2]);
    const day = Number(full[3]);
    if (year >= 1000 && validMonthDay(month, day)) {
      const clampedDay = Math.min(day, daysInMonth(year, month));
      return { date: `${year}-${pad2(month)}-${pad2(clampedDay)}`, yearKnown: true };
    }
    return null;
  }
  const cnMonthDay = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(text);
  const dashMonthDay = cnMonthDay
    ? null
    : /(?<![\d-])(\d{1,2})\s*[-/]\s*(\d{1,2})(?![\d-])/.exec(text);
  const monthDay = cnMonthDay ?? dashMonthDay;
  if (!monthDay) return null;
  const month = Number(monthDay[1]);
  const day = Number(monthDay[2]);
  if (!validMonthDay(month, day)) return null;
  const todayMonth = now.getMonth() + 1;
  const todayDay = now.getDate();
  const upcomingThisYear = month > todayMonth || (month === todayMonth && day >= todayDay);
  const year = upcomingThisYear ? now.getFullYear() : now.getFullYear() + 1;
  const clampedDay = Math.min(day, daysInMonth(year, month));
  return { date: `${year}-${pad2(month)}-${pad2(clampedDay)}`, yearKnown: false };
}

function parseAnniversaryLabel(text: string): string {
  const m = /(?:把|将)?\s*([^\s，,。]{0,12}?)\s*纪念日/.exec(text);
  const label = (m?.[1] ?? '').replace(/^(?:这个|那个|我的)/, '').trim();
  return label || '纪念日';
}

function reminderPatchFor(
  target: ShiguangObject,
  nextPayload: Record<string, unknown>,
  now: Date
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  if (target.field_locks?.['payload.reminder_at']?.locked_by === 'human') return fields;
  const derived = deriveContactReminderAt(nextPayload, now, -now.getTimezoneOffset());
  fields.reminder_at = derived;
  return fields;
}

export async function handleContactObjectCommand(
  ctx: ScopeActionContext,
  now: Date = new Date()
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'object') return { handled: false };
  const target = ctx.target;
  if (!target || target.spec_urn !== CONTACT_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== CONTACT_URN) return { handled: false };
  const text = ctx.text.trim().replace(TAIL, '').trim();
  if (!text) return { handled: false };

  const title = getObjectTitle(target);

  // 生日：把张三生日设成3月5号 / 生日改成 1990-03-05
  if (/生日|birthday/i.test(text)) {
    const parsed = parseContactDate(text, now);
    if (!parsed) {
      return {
        handled: true,
        message: `没听懂「${text}」里的日期。请说「把生日设成 3月5号」或「生日改成 1990-03-05」。`,
      };
    }
    const nextPayload = { ...target.payload, birthday: parsed.date };
    const patch: Record<string, unknown> = {
      birthday: parsed.date,
      ...reminderPatchFor(target, nextPayload, now),
    };
    await ctx.patchObjectFields(target, patch);
    const reminderText =
      typeof patch.reminder_at === 'string'
        ? `，提醒时间 ${patch.reminder_at}`
        : '';
    return {
      handled: true,
      message: `已将「${title}」的生日设为 ${parsed.date}${reminderText}。`,
      updatedIds: [target.object_id],
    };
  }

  // 纪念日：把结婚纪念日设成5月1号
  if (/纪念日/.test(text)) {
    const parsed = parseContactDate(text, now);
    if (!parsed) {
      return {
        handled: true,
        message: `没听懂「${text}」里的日期。请说「把结婚纪念日设成 5月1号」。`,
      };
    }
    const label = parseAnniversaryLabel(text);
    const existing = Array.isArray(target.payload?.anniversaries)
      ? (target.payload.anniversaries as Anniversary[])
      : [];
    const nextAnniversaries: Anniversary[] = [...existing];
    const idx = nextAnniversaries.findIndex((item) => item?.label === label);
    if (idx >= 0) nextAnniversaries[idx] = { label, date: parsed.date };
    else nextAnniversaries.push({ label, date: parsed.date });
    const nextPayload = { ...target.payload, anniversaries: nextAnniversaries };
    const patch: Record<string, unknown> = {
      anniversaries: nextAnniversaries,
      ...reminderPatchFor(target, nextPayload, now),
    };
    await ctx.patchObjectFields(target, patch);
    const reminderText =
      typeof patch.reminder_at === 'string' ? `，提醒时间 ${patch.reminder_at}` : '';
    return {
      handled: true,
      message: `已将「${title}」的「${label}」设为 ${parsed.date}${reminderText}。`,
      updatedIds: [target.object_id],
    };
  }

  // 状态：归档 / 恢复活跃
  if (/(?:归档|存档)/.test(text) && !/(?:取消归档|恢复|解除)/.test(text)) {
    if (target.payload.status === 'archived') {
      return { handled: true, message: `「${title}」已经是已归档状态。`, updatedIds: [] };
    }
    await ctx.patchObjectFields(target, { status: 'archived' });
    return {
      handled: true,
      message: `已归档联系人「${title}」。`,
      updatedIds: [target.object_id],
    };
  }
  if (/^(?:恢复|取消归档|解除归档|标记为?活跃|设为活跃)/.test(text)) {
    if (target.payload.status === 'active') {
      return { handled: true, message: `「${title}」已经是活跃状态。`, updatedIds: [] };
    }
    await ctx.patchObjectFields(target, { status: 'active' });
    return {
      handled: true,
      message: `已将联系人「${title}」恢复为活跃。`,
      updatedIds: [target.object_id],
    };
  }

  return { handled: false };
}

/** Type-page deterministic create: 「新建联系人 张三 电话138xxxx 生日3月5号」。 */
export async function handleContactTypeCommand(
  ctx: ScopeActionContext,
  now: Date = new Date()
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'type' || ctx.scope.specUrn !== CONTACT_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  const createMatch =
    /^(?:新建|创建|添加|新增)\s*(?:一个|一位)?\s*(?:联系人|名片)\s*[：:、，,]?\s*([\s\S]+)$/u.exec(
      text
    );
  if (!createMatch) return { handled: false };
  const remainder = createMatch[1].trim();
  if (!remainder) return { handled: false };

  // 标题 = 首段名字（到「电话 / 手机 / 生日 / 分类词」或首个分隔符为止）。
  const titleMatch =
    /^[\s，,、]*((?:(?!电话|手机|联系方式|生日|同学|同事|家人|朋友|客户|，|,|。|；|;|：|:).)+)/u.exec(
      remainder
    );
  const title = (titleMatch?.[1] ?? '').trim();
  if (!title) return { handled: false };

  const phoneMatch = /(?:电话|手机|联系方式)[:：]?\s*(1[3-9]\d{9}|\d{3,4}-?\d{7,8})/u.exec(remainder);
  const birthdayMatch = /生日[^\d]{0,4}((?:\d{4})?\s*[-/.年]?\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*[日号]?)/u.exec(remainder);
  const categoryMatch = /(?:同学|同事|家人|朋友|客户)/u.exec(remainder);

  const payload: Record<string, unknown> = {
    title,
    summary: '',
    content: '',
    status: 'active',
    category: categoryMatch ? categoryMatch[0] : '',
    phone: phoneMatch ? phoneMatch[1] : '',
    email: '',
    organization: '',
    location: '',
    birthday: null,
    anniversaries: [],
    reminder_at: null,
    media_refs: [],
    key_points: [],
  };
  if (birthdayMatch) {
    const parsed = parseContactDate(`生日 ${birthdayMatch[1]}`, now);
    if (parsed) {
      payload.birthday = parsed.date;
      const derived = deriveContactReminderAt(payload, now, -now.getTimezoneOffset());
      if (derived) payload.reminder_at = derived;
    }
  }

  const created = await ctx.createObject(CONTACT_URN, payload);
  const extras = [
    payload.phone ? `电话 ${payload.phone}` : null,
    payload.birthday ? `生日 ${payload.birthday}${payload.reminder_at ? '（已派生提醒）' : ''}` : null,
    payload.category ? `分类「${payload.category}」` : null,
  ].filter(Boolean);
  return {
    handled: true,
    message: `已新建联系人「${title}」${extras.length > 0 ? `：${extras.join('，')}` : ''}。`,
    createdIds: [created.object_id],
  };
}

registerScopeActionHandler(`object:${CONTACT_URN}`, handleContactObjectCommand);
registerScopeActionHandler(`type:${CONTACT_URN}`, handleContactTypeCommand);

export const contactScopeHandlers = {
  handleContactObjectCommand,
  handleContactTypeCommand,
  parseContactDate,
};
