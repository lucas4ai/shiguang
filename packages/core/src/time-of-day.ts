/**
 * Spoken time-of-day → default clock time (ADR-006 §2.2 / 硬规则 12).
 *
 * Pure client-side mirror of the prompt's time-of-day table: the AI is told the
 * same table, and this module gives deterministic, unit-tested answers for the
 * client fallback (and keeps the model from drifting between 18:00/19:00/20:00
 * for 「晚上聚餐」).
 *
 * All computations stay in the machine's LOCAL timezone — the returned ISO 8601
 * string always carries the local offset suffix (e.g. `2026-12-25T19:00:00+08:00`).
 */

export interface TimeOfDayEntry {
  /** Canonical period key. */
  period: TimeOfDayPeriod;
  /** Chinese words that trigger this period. */
  words: readonly string[];
  hour: number;
  minute: number;
}

export type TimeOfDayPeriod =
  | 'early_morning'
  | 'morning'
  | 'forenoon'
  | 'noon'
  | 'afternoon'
  | 'dusk'
  | 'evening'
  | 'late_night';

/**
 * Default start clock for a spoken time-of-day word (no explicit hour given).
 * Matches the prompt hard rule 12 table one-to-one.
 */
export const TIME_OF_DAY_TABLE: readonly TimeOfDayEntry[] = [
  { period: 'early_morning', words: ['凌晨'], hour: 0, minute: 0 },
  { period: 'morning', words: ['早上', '清早', '早晨', '清晨', '一早', '今早', '明早'], hour: 8, minute: 0 },
  { period: 'forenoon', words: ['上午'], hour: 9, minute: 0 },
  { period: 'noon', words: ['中午', '正午'], hour: 12, minute: 0 },
  { period: 'afternoon', words: ['下午', '午后'], hour: 14, minute: 0 },
  { period: 'dusk', words: ['傍晚', '黄昏', '日落'], hour: 18, minute: 0 },
  { period: 'evening', words: ['晚上', '今晚', '明晚', '夜间', '夜里', '晚'], hour: 19, minute: 0 },
  { period: 'late_night', words: ['深夜', '半夜', '午夜'], hour: 22, minute: 0 },
];

const PERIOD_BY_WORD = new Map<string, TimeOfDayEntry>();
for (const entry of TIME_OF_DAY_TABLE) {
  for (const word of entry.words) PERIOD_BY_WORD.set(word, entry);
}

/** Longest-first word list so 「晚上」 wins over the bare 「晚」. */
const PERIOD_WORDS_LONGEST_FIRST = Array.from(PERIOD_BY_WORD.keys()).sort(
  (a, b) => b.length - a.length
);

const CN_DIGITS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** `+08:00` / `-05:00` style suffix for a minute offset east of UTC. */
export function formatOffsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** Formats a Date as ISO 8601 with the machine's local timezone offset. */
export function formatLocalIso(date: Date): string {
  const offset = -date.getTimezoneOffset();
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}${formatOffsetSuffix(offset)}`;
}

function parseChineseHour(raw: string): number | null {
  if (!raw) return null;
  if (raw === '十') return 10;
  if (raw.startsWith('十')) {
    const rest = CN_DIGITS[raw.slice(1)];
    return rest === undefined ? null : 10 + rest;
  }
  if (raw.endsWith('十')) {
    const head = CN_DIGITS[raw.slice(0, -1)];
    return head === undefined ? null : head * 10;
  }
  if (raw.includes('十')) {
    const [headRaw, tailRaw] = raw.split('十');
    const head = CN_DIGITS[headRaw] ?? 1;
    const tail = CN_DIGITS[tailRaw] ?? 0;
    return head * 10 + tail;
  }
  const single = CN_DIGITS[raw];
  return single === undefined ? null : single;
}

interface ExplicitClock {
  hour: number;
  minute: number;
}

/** Extracts an explicit clock time (「8点」「8点半」「10:30」「八点」) when present. */
function findExplicitClock(text: string): ExplicitClock | null {
  // 19:30 / 19：30
  const colon = /(\d{1,2})\s*[:：]\s*(\d{2})/.exec(text);
  if (colon) {
    const hour = Number(colon[1]);
    const minute = Number(colon[2]);
    if (hour >= 0 && hour <= 24 && minute >= 0 && minute < 60) return { hour, minute };
  }
  // 8点 / 8点半 / 8点15分 / 八点 / 十一点半
  const point = /(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*点\s*(半|\d{1,2}\s*分?)?/.exec(text);
  if (point) {
    const rawHour = point[1];
    const hour = /^\d+$/.test(rawHour) ? Number(rawHour) : parseChineseHour(rawHour);
    if (hour === null || hour < 0 || hour > 24) return null;
    let minute = 0;
    const tail = (point[2] ?? '').trim();
    if (tail === '半') minute = 30;
    else if (tail) {
      const parsed = Number(tail.replace(/分$/, '').trim());
      if (Number.isFinite(parsed) && parsed >= 0 && parsed < 60) minute = parsed;
    }
    return { hour, minute };
  }
  return null;
}

function findPeriod(text: string): TimeOfDayEntry | null {
  for (const word of PERIOD_WORDS_LONGEST_FIRST) {
    if (text.includes(word)) return PERIOD_BY_WORD.get(word) ?? null;
  }
  return null;
}

/** Past-day anchors (昨天/前天) must never be defaulted to today/future. */
const PAST_DAY_RE = /昨天|昨日|昨晚|前天|前日/;

/** Day offset from the anchors 「今天/明天/后天」 and the fused 「今晚/明晚」 words. */
function findDayOffset(text: string): number | null {
  if (PAST_DAY_RE.test(text)) return null;
  if (/大后天/.test(text)) return 3;
  if (/后天/.test(text)) return 2;
  if (/明天|明日|明晚|明早|明儿/.test(text)) return 1;
  if (/今天|今日|今晚|今早|今儿|今晨/.test(text)) return 0;
  return null;
}

/**
 * Applies the spoken period to an explicit hour (「晚上8点」→ 20:00,
 * 「下午3点」→ 15:00, 「上午12点」→ 00:00). Explicit clock always wins over the
 * period default.
 */
function adjustHourByPeriod(hour: number, period: TimeOfDayEntry | null): number {
  if (!period) return hour;
  if (hour === 24) return 0;
  if (hour > 12) return hour;
  switch (period.period) {
    case 'afternoon':
    case 'dusk':
    case 'evening':
    case 'late_night':
      return hour >= 1 && hour <= 11 ? hour + 12 : hour;
    case 'noon':
      return hour >= 1 && hour <= 5 ? hour + 12 : hour;
    case 'early_morning':
    case 'morning':
    case 'forenoon':
      return hour === 12 ? 0 : hour;
    default:
      return hour;
  }
}

/**
 * Resolves the spoken clock (hour + minute) implied by a text, without any
 * date anchoring: explicit clock wins over the time-of-day table
 * (「晚上8点」→ 20:00, 「下午3点半」→ 15:30, 「下午」→ 14:00).
 *
 * Used by the server-side event/todo time normalization (缺陷 D-3): when the
 * model keeps the object's original DATE but gets the spoken CLOCK wrong,
 * the deterministic clock lets us rewrite hour:minute while preserving the
 * model's date + timezone offset.
 *
 * Returns null when the text mentions neither a clock nor a period word, or
 * when the day anchor is in the past (昨天/前天 — never guess those).
 */
export function resolveSpokenClock(
  text: string
): { hour: number; minute: number } | null {
  const clean = (text ?? '').trim();
  if (!clean) return null;
  if (PAST_DAY_RE.test(clean)) return null;
  const period = findPeriod(clean);
  const clock = findExplicitClock(clean);
  if (!period && !clock) return null;
  const hour = clock ? adjustHourByPeriod(clock.hour, period) : period!.hour;
  const minute = clock ? clock.minute : period!.minute;
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 24 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/**
 * Resolves the default start time implied by a spoken input.
 *
 * - explicit clock wins over the time-of-day table (「晚上8点」→ 20:00);
 * - 「今天/明天/今晚上/明晚/后天」 shifts the local calendar day;
 * - returns ISO 8601 with the local offset, or `null` when the text carries
 *   neither a clock nor a time-of-day word (all-day / no-time input).
 */
/**
 * Resolves the default start time implied by a spoken input.
 *
 * - explicit clock wins over the time-of-day table (「晚上8点」→ 20:00);
 * - 「今天/明天/今晚上/明晚/后天」 shifts the local calendar day;
 * - returns ISO 8601 with the offset suffix, or `null` when the text carries
 *   neither a clock nor a time-of-day word (all-day / no-time input).
 *
 * `tzOffsetMinutes` (minutes east of UTC, e.g. +480 for +08:00) injects the
 * user's timezone: server-side callers MUST pass the client's offset from the
 * request so resolution never depends on the server machine's timezone. When
 * omitted, the client-side browser local timezone is used (render with the
 * machine's current offset).
 */
export function resolveDefaultStart(
  text: string,
  now: Date = new Date(),
  tzOffsetMinutes?: number
): string | null {
  const clean = (text ?? '').trim();
  if (!clean) return null;

  const period = findPeriod(clean);
  const clock = findExplicitClock(clean);
  if (!period && !clock) return null;
  if (PAST_DAY_RE.test(clean)) return null;

  const dayOffset = findDayOffset(clean) ?? 0;
  const hour = clock ? adjustHourByPeriod(clock.hour, period) : period!.hour;
  const minute = clock ? clock.minute : period!.minute;

  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const offset = Math.round(tzOffsetMinutes);
    // Wall-clock fields of `now` in the target offset, read via UTC getters.
    const shiftedNow = new Date(now.getTime() + offset * 60_000);
    const wallUtcMs = Date.UTC(
      shiftedNow.getUTCFullYear(),
      shiftedNow.getUTCMonth(),
      shiftedNow.getUTCDate() + dayOffset,
      hour,
      minute,
      0,
      0
    );
    if (!Number.isFinite(wallUtcMs)) return null;
    const wall = new Date(wallUtcMs);
    return `${wall.getUTCFullYear()}-${pad2(wall.getUTCMonth() + 1)}-${pad2(
      wall.getUTCDate()
    )}T${pad2(wall.getUTCHours())}:${pad2(wall.getUTCMinutes())}:${pad2(
      wall.getUTCSeconds()
    )}${formatOffsetSuffix(offset)}`;
  }

  // Date constructor normalizes day overflow across months / years in LOCAL time.
  const target = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    hour,
    minute,
    0,
    0
  );
  if (Number.isNaN(target.getTime())) return null;
  return formatLocalIso(target);
}

interface ParsedIso {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  offsetMinutes: number;
  hasOffset: boolean;
}

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/;

export function parseIsoWithOffset(iso: string): ParsedIso | null {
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
  let hasOffset = false;
  if (suffix === 'Z') {
    hasOffset = true;
  } else if (suffix) {
    const sign = suffix.startsWith('-') ? -1 : 1;
    const digits = suffix.slice(1).replace(':', '');
    offsetMinutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
    hasOffset = true;
  }
  return { year, month, day, hour, minute, second, offsetMinutes, hasOffset };
}

/**
 * Shifts an ISO 8601 timestamp by `deltaMinutes` and re-renders it with the
 * offset it came in with (cross-day / cross-month / cross-year safe).
 * Returns null when the input is not a parseable ISO timestamp.
 */
export function shiftIsoMinutes(iso: string, deltaMinutes: number): string | null {
  const parsed = parseIsoWithOffset(iso);
  if (!parsed) return null;
  const offset = parsed.hasOffset
    ? parsed.offsetMinutes
    : -(new Date(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute, parsed.second).getTimezoneOffset());
  const utcMs =
    Date.UTC(parsed.year, parsed.month - 1, parsed.day, parsed.hour, parsed.minute, parsed.second) -
    offset * 60_000 +
    deltaMinutes * 60_000;
  const shifted = new Date(utcMs + offset * 60_000);
  if (Number.isNaN(shifted.getTime())) return null;
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate()
  )}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(
    shifted.getUTCSeconds()
  )}${formatOffsetSuffix(offset)}`;
}

/**
 * Derives the reminder time for「请提醒我」from a start timestamp: 1 hour
 * before the start, keeping the same timezone offset (cross-day safe:
 * `2026-01-01T00:30:00+08:00` → `2025-12-31T23:30:00+08:00`).
 */
export function deriveReminderFromStart(startIso: string): string | null {
  return shiftIsoMinutes(startIso, -60);
}
