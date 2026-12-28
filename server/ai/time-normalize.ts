/**
 * Server-side deterministic normalization for event times (ADR-006 rule 12):
 * spoken time words (「晚上」「明天下午3点」…) are resolved from the raw text
 * instead of trusting the model's clock arithmetic. A resolved value only
 * replaces the model's `start_at` when the model's local date matches (or the
 * model gave no time), so inputs mentioning several different days aren't
 * collapsed onto one date.
 */
/**
 * Server-side deterministic time normalization for event reminders
 * (ADR-006 hard rule 12 / A2): the LLM is unreliable at computing
 * "start - 1h" (it often returns "now + n minutes"). We override
 * `reminder_at` deterministically from `start_at` whenever the user asked
 * for a reminder or the model supplied one — keeping the same UTC offset.
 */

interface ParsedIso {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  offsetMinutes: number;
}

import { resolveDefaultStart, resolveSpokenClock } from '../../packages/core/src/time-of-day';

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseIsoWithOffset(iso: string): ParsedIso | null {
  const m = ISO_RE.exec((iso ?? '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = m[6] ? Number(m[6]) : 0;
  const suffix = m[7];
  let offsetMinutes = 0;
  if (suffix !== 'Z') {
    const sign = suffix.startsWith('-') ? -1 : 1;
    const digits = suffix.slice(1).replace(':', '');
    offsetMinutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
  }
  const check = Date.UTC(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(check)) return null;
  return { year, month, day, hour, minute, second, offsetMinutes };
}

function formatOffsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/**
 * 「请提醒我」→ 开始前 1 小时（保持同一时区偏移；跨日/跨月/跨年安全）。
 * Returns null when `startIso` is not a parseable ISO timestamp.
 */
export function deriveReminderFromStart(startIso: string): string | null {
  const p = parseIsoWithOffset(startIso);
  if (!p) return null;
  const utcMs =
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) -
    p.offsetMinutes * 60_000 -
    60 * 60_000;
  const shifted = new Date(utcMs + p.offsetMinutes * 60_000);
  if (Number.isNaN(shifted.getTime())) return null;
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate()
  )}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(
    shifted.getUTCSeconds()
  )}${formatOffsetSuffix(p.offsetMinutes)}`;
}

/**
 * Normalizes an event payload's `reminder_at` from its `start_at` when the
 * user asked for a reminder (text contains 提醒) or the model already gave
 * one. Returns a new payload (does not mutate the input).
 */
export function normalizeEventReminder(
  payload: Record<string, unknown>,
  askedReminder: boolean
): Record<string, unknown> {
  const startAt = typeof payload.start_at === 'string' ? payload.start_at.trim() : '';
  if (!startAt) return payload;
  const hasReminder = typeof payload.reminder_at === 'string' && payload.reminder_at.trim().length > 0;
  if (!askedReminder && !hasReminder) return payload;
  const derived = deriveReminderFromStart(startAt);
  if (!derived) return payload;
  if (payload.reminder_at === derived) return payload;
  return { ...payload, reminder_at: derived };
}


/**
 * Overrides an event payload's `start_at` with the spoken-time resolution when
 * the raw text carries a clock/time-of-day and the model's date matches (or it
 * gave none). Returns a new payload when changed.
 */
/** Strips client-appended context blocks (【范围选择：…】/【当前对象…】/候选块) so spoken-time rules only read the user's own words. */
export function extractUserText(rawText: string): string {
  const cut = (rawText ?? '').search(/\n\s*\n\s*【/);
  return (cut >= 0 ? rawText.slice(0, cut) : rawText ?? '').trim();
}

export function normalizeEventStart(
  payload: Record<string, unknown>,
  rawText: string,
  now: Date = new Date(),
  tzOffsetMinutes?: number
): Record<string, unknown> {
  // Server-side resolution must use the user's timezone (client offset), never
  // the server machine's local timezone (Docker defaults to UTC).
  const resolved = resolveDefaultStart(extractUserText(rawText), now, tzOffsetMinutes);
  if (!resolved) return payload;
  const startAt = typeof payload.start_at === 'string' ? payload.start_at.trim() : '';
  if (startAt) {
    const modelDay = startAt.slice(0, 10);
    const resolvedDay = resolved.slice(0, 10);
    if (modelDay !== resolvedDay) return payload;
    if (startAt === resolved) return payload;
  }
  return { ...payload, start_at: resolved };
}

/** Convenience: start normalization then reminder normalization. */
export function normalizeEventTimes(
  payload: Record<string, unknown>,
  rawText: string,
  askedReminder: boolean,
  now: Date = new Date(),
  tzOffsetMinutes?: number
): Record<string, unknown> {
  const started = normalizeEventStart(payload, rawText, now, tzOffsetMinutes);
  return normalizeEventReminder(started, askedReminder);
}

/**
 * D-3 确定性钟点归一（缺陷清单 §3 D-3，发布条件）。
 *
 * 部分更新场景：模型在「把日程改到下午4点」时常常保留对象原日期却写错钟点
 * （实测 start_at 落 10:00 而非 16:00）。`normalizeEventStart` 只在「模型日期
 * = 口语推算日期」时改写，救不了这种「日期对、钟点错」的 payload。
 *
 * 这里用 `resolveSpokenClock` 抽出口语钟点（「下午4点」→ 16:00，明确钟点压过
 * 时段表），当模型给出的时刻与口语钟点不一致、且**用户原文带明确钟点或时段词**
 * 时，把钟点改写进去，保留模型日期与时区偏移。模型钟点已正确 → 原样返回。
 *
 * @param keys 要归一的时间字段（event 用 start_at / end_at，todo 用 due_at 等）。
 *             只处理带合法时区偏移的 ISO 8601 字符串；null / 非法值不动。
 *             `now` 保留为未来锚点（如相对词处理）的参数位，当前解析不依赖。 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function normalizeSpokenClockFields(
  payload: Record<string, unknown>,
  rawText: string,
  keys: readonly string[],
  _now: Date = new Date()
): Record<string, unknown> {
  const clock = resolveSpokenClock(extractUserText(rawText));
  if (!clock) return payload;
  let next: Record<string, unknown> | null = null;
  for (const key of keys) {
    const value = payload[key];
    if (typeof value !== 'string') continue;
    const parsed = parseIsoWithOffset(value);
    if (!parsed || !/(Z|[+-]\d{2}:?\d{2})$/.test(value.trim())) continue;
    if (parsed.hour === clock.hour && parsed.minute === clock.minute) continue;
    const utcMs =
      Date.UTC(
        parsed.year,
        parsed.month - 1,
        parsed.day,
        clock.hour % 24,
        clock.minute,
        parsed.second
      ) - parsed.offsetMinutes * 60_000;
    const shifted = new Date(utcMs + parsed.offsetMinutes * 60_000);
    if (Number.isNaN(shifted.getTime())) continue;
    const rewritten = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
      shifted.getUTCDate()
    )}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(
      shifted.getUTCSeconds()
    )}${formatOffsetSuffix(parsed.offsetMinutes)}`;
    if (rewritten === value) continue;
    next = { ...(next ?? payload), [key]: rewritten };
  }
  return next ?? payload;
}
