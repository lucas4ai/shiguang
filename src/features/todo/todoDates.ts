/**
 * Natural-language Chinese date parsing for todo quick commands.
 *
 * Recognizes phrases like 今天 / 明天 / 后天 / 下周一 / 周三 / 3天后 /
 * 5月20号 / 2025-06-01 / 明天下午3点半 / 周五 14:00 and converts them to a
 * concrete Date. Zero dependencies; pure functions so they are unit-testable.
 */

const DAY_MS = 24 * 3600 * 1000;

const CJK_NUMERALS: Record<string, number> = {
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
  十: 10,
};

/** Parses `十一` / `二十三`-style CJK numbers (supports up to 99). */
function parseCjkNumber(raw: string): number | null {
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number.parseInt(raw, 10);
  if (raw.length === 1) {
    const hit = CJK_NUMERALS[raw];
    return hit === undefined ? null : hit;
  }
  // 十X / X十 / X十Y
  const m = /^(一|二|两|三|四|五|六|七|八|九)?十(一|二|两|三|四|五|六|七|八|九)?$/.exec(raw);
  if (!m) return null;
  const tens = m[1] ? CJK_NUMERALS[m[1]] : 1;
  const ones = m[2] ? CJK_NUMERALS[m[2]] : 0;
  return tens * 10 + ones;
}

export interface NaturalWhen {
  date: Date;
  /** True when the phrase carried an explicit clock time (X点 / 14:30 …). */
  hasTime: boolean;
  /** The substrings consumed from the original text (for title cleanup). */
  consumed: string[];
}

interface DateMatch {
  start: number;
  end: number;
  /** Day offset from today (when the phrase is day-relative). */
  dayOffset?: number;
  /** Absolute y/m/d resolved immediately (when the phrase is date-relative). */
  absolute?: { year: number; month: number; day: number };
  /** weekday 0-6 (Sunday=0) + week offset for 下周X style phrases. */
  weekday?: { target: number; weekOffset: number };
}

interface TimeMatch {
  start: number;
  end: number;
  hour: number;
  minute: number;
}

const WEEKDAY_ALIASES: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 0,
  天: 0,
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Finds the first day-relative or absolute date phrase in `text`. */
function findDateMatch(text: string, now: Date): DateMatch | null {
  // 今天 / 今天(早|晚)上? etc. handled as bare keywords.
  const keywordPatterns: Array<{ re: RegExp; dayOffset: number }> = [
    { re: /今天|今日/, dayOffset: 0 },
    { re: /明天|明日/, dayOffset: 1 },
    { re: /大后天/, dayOffset: 3 },
    { re: /后天/, dayOffset: 2 },
  ];
  for (const { re, dayOffset } of keywordPatterns) {
    const m = re.exec(text);
    if (m) return { start: m.index, end: m.index + m[0].length, dayOffset };
  }

  // N天后 / N天之后 / 一天后
  const afterDays = /([0-9一二两三四五六七八九十]{1,3})\s*天(?:之|以)?后/.exec(text);
  if (afterDays) {
    const n = parseCjkNumber(afterDays[1]);
    if (n !== null && n >= 0) {
      return { start: afterDays.index, end: afterDays.index + afterDays[0].length, dayOffset: n };
    }
  }

  // (下下)?(周|星期|礼拜)X — 下周X offsets by calendar weeks (Monday-based).
  const week = /(下下|下)?(?:周|週|星期|礼拜)([一二三四五六日天])/u.exec(text);
  if (week) {
    const target = WEEKDAY_ALIASES[week[2]];
    if (target !== undefined) {
      const weekOffset = week[1] === '下下' ? 2 : week[1] === '下' ? 1 : 0;
      return { start: week.index, end: week.index + week[0].length, weekday: { target, weekOffset } };
    }
  }

  // 2025-06-01 / 2025.6.1 / 2025/6/1
  const iso = /(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})[日号]?/.exec(text);
  if (iso) {
    return {
      start: iso.index,
      end: iso.index + iso[0].length,
      absolute: {
        year: Number.parseInt(iso[1], 10),
        month: Number.parseInt(iso[2], 10) - 1,
        day: Number.parseInt(iso[3], 10),
      },
    };
  }

  // 6月1号 / 六月一日 / 12月31日
  const md = /(\d{1,2}|[一二三四五六七八九十]{1,3})月([0-9一二两三四五六七八九十]{1,3})[日号]/u.exec(text);
  if (md) {
    const month = /^\d+$/.test(md[1]) ? Number.parseInt(md[1], 10) - 1 : (parseCjkNumber(md[1]) ?? 1) - 1;
    const day = parseCjkNumber(md[2]);
    if (day !== null && month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let year = now.getFullYear();
      const candidate = new Date(year, month, day, 9, 0, 0, 0);
      // A past date this year rolls to next year (e.g. 1月1号 said in December).
      if (startOfDay(candidate).getTime() < startOfDay(now).getTime()) year += 1;
      return { start: md.index, end: md.index + md[0].length, absolute: { year, month, day } };
    }
  }

  // 下个月5号 / 这个月底? — 下(个)?月X号
  const nextMonth = /下(?:个)?月\s*([0-9一二两三四五六七八九十]{1,3})[日号]/u.exec(text);
  if (nextMonth) {
    const day = parseCjkNumber(nextMonth[1]);
    if (day !== null && day >= 1 && day <= 31) {
      const target = new Date(now.getFullYear(), now.getMonth() + 1, day, 9, 0, 0, 0);
      return { start: nextMonth.index, end: nextMonth.index + nextMonth[0].length, absolute: { year: target.getFullYear(), month: target.getMonth(), day: target.getDate() } };
    }
  }

  return null;
}

/** Finds the first clock-time phrase (X点半 / 下午3点 / 14:30). */
function findTimeMatch(text: string): TimeMatch | null {
  const periodMap: Record<string, number> = {
    凌晨: 0,
    早上: 0,
    早晨: 0,
    早: 0,
    上午: 0,
    中午: 12,
    下午: 12,
    傍晚: 12,
    晚上: 12,
    夜里: 12,
    晚: 12,
  };

  // 中午12点 special-case: 中午 stays 12, 下午X点 shifts +12.
  const withPeriod =
    /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|夜里|早|晚)?\s*([0-9一二两三四五六七八九十]{1,3})\s*[点时]\s*(半|[0-9一二两三四五六七八九十]{1,3}\s*分?)?/u.exec(
      text
    );
  if (withPeriod) {
    const hourRaw = parseCjkNumber(withPeriod[2]);
    if (hourRaw !== null && hourRaw >= 0 && hourRaw <= 24) {
      let hour = hourRaw;
      const period = withPeriod[1];
      if (period && periodMap[period] === 12 && hour <= 12) {
        hour = hour === 12 ? 12 : hour + 12;
      }
      let minute = 0;
      const minRaw = withPeriod[3]?.trim();
      if (minRaw) {
        if (minRaw.startsWith('半')) minute = 30;
        else {
          const mv = parseCjkNumber(minRaw.replace(/分$/, '').trim());
          if (mv !== null) minute = mv;
        }
      }
      return { start: withPeriod.index, end: withPeriod.index + withPeriod[0].length, hour: hour % 24, minute };
    }
  }

  // 14:30 / 9:05
  const clock = /([01]?\d|2[0-3])[:：]([0-5]\d)/.exec(text);
  if (clock) {
    return {
      start: clock.index,
      end: clock.index + clock[0].length,
      hour: Number.parseInt(clock[1], 10),
      minute: Number.parseInt(clock[2], 10),
    };
  }
  return null;
}

function resolveDateMatch(match: DateMatch, now: Date): Date {
  const base = startOfDay(now);
  if (match.absolute) {
    return new Date(match.absolute.year, match.absolute.month, match.absolute.day, 9, 0, 0, 0);
  }
  if (match.weekday) {
    const currentDow = now.getDay(); // 0=Sunday
    // Monday-based week index: Monday=0 … Sunday=6.
    const mondayIndex = (currentDow + 6) % 7;
    const targetIndex = (match.weekday.target + 6) % 7;
    let daysAhead = targetIndex - mondayIndex;
    if (match.weekday.weekOffset === 0) {
      // 周X said mid-week refers to the coming occurrence within this week;
      // if the day already passed this week it rolls to next week.
      if (daysAhead < 0) daysAhead += 7;
    } else {
      daysAhead += 7 * match.weekday.weekOffset;
    }
    return new Date(base.getTime() + daysAhead * DAY_MS);
  }
  const offset = match.dayOffset ?? 0;
  return new Date(base.getTime() + offset * DAY_MS);
}

/**
 * Extracts a date (+ optional clock time) from free text.
 * Returns null when the text carries no recognizable time phrase.
 */
export function parseNaturalWhen(text: string, now: Date = new Date()): NaturalWhen | null {
  const dateMatch = findDateMatch(text, now);
  const timeMatch = findTimeMatch(text);

  if (!dateMatch && !timeMatch) return null;

  let when: Date;
  const consumed: string[] = [];
  let hasTime = false;

  if (dateMatch) {
    when = resolveDateMatch(dateMatch, now);
    consumed.push(text.slice(dateMatch.start, dateMatch.end));
  } else {
    // Time-only phrase: today, or tomorrow when the time already passed.
    when = startOfDay(now);
  }

  if (timeMatch) {
    const candidate = new Date(when.getFullYear(), when.getMonth(), when.getDate(), timeMatch.hour, timeMatch.minute, 0, 0);
    if (!dateMatch && candidate.getTime() <= now.getTime()) {
      candidate.setDate(candidate.getDate() + 1);
    }
    when = candidate;
    hasTime = true;
    consumed.push(text.slice(timeMatch.start, timeMatch.end));
  } else if (!dateMatch) {
    // Unreachable (guarded above) — keeps TS flow analysis happy.
    return null;
  } else if (dateMatch.dayOffset === 0 && !hasTime) {
    // 今天 without a clock time keeps the day only.
  }

  return { date: when, hasTime, consumed };
}

/**
 * Parses a natural when and strips the consumed time phrases from the text,
 * returning a clean title plus the resolved date.
 */
export function splitWhenFromText(
  text: string,
  now: Date = new Date()
): { title: string; when: Date | null; hasTime: boolean } {
  const parsed = parseNaturalWhen(text, now);
  if (!parsed) return { title: text.trim(), when: null, hasTime: false };
  let remainder = text;
  for (const fragment of parsed.consumed) {
    remainder = remainder.replace(fragment, ' ');
  }
  remainder = remainder.replace(/^[，。、,.\s]+|[，。、,.\s]+$/g, '').replace(/\s{2,}/g, ' ');
  return { title: remainder.trim(), when: parsed.date, hasTime: parsed.hasTime };
}

/** Applies a relative shift like 推迟一天 / 推迟一周 / 推迟一个月. */
export function parseRelativeDelta(text: string): { days: number } | null {
  const m = /(半天|([0-9一二两三四五六七八九十]{1,3})\s*(天|周|星期|个月|月))(?:之|以)?后?/u.exec(text);
  if (!m) return null;
  if (m[1] === '半天') return { days: 0.5 };
  const n = parseCjkNumber(m[2]);
  if (n === null) return null;
  const unit = m[3];
  if (unit === '天') return { days: n };
  if (unit === '周' || unit === '星期') return { days: n * 7 };
  if (unit === '个月' || unit === '月') return { days: n * 30 };
  return null;
}

/** Human-friendly date rendering for notify messages (明天 14:30 / 明天 / 5-20). */
export function formatWhenForMessage(date: Date, now: Date = new Date(), hasTime = true): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const startToday = startOfDay(now).getTime();
  const startTarget = startOfDay(date).getTime();
  const dayDiff = Math.round((startTarget - startToday) / DAY_MS);
  if (dayDiff === 0) return hasTime ? `今天 ${hhmm}` : '今天';
  if (dayDiff === 1) return hasTime ? `明天 ${hhmm}` : '明天';
  if (dayDiff === 2) return hasTime ? `后天 ${hhmm}` : '后天';
  if (dayDiff === -1) return hasTime ? `昨天 ${hhmm}` : '昨天';
  if (dayDiff < 0) return `${Math.abs(dayDiff)} 天前${hasTime ? ` ${hhmm}` : ''}`;
  if (dayDiff <= 7) return `${dayDiff} 天后${hasTime ? ` ${hhmm}` : ''}`;
  return `${date.getMonth() + 1}-${date.getDate()}${hasTime ? ` ${hhmm}` : ''}`;
}

/** Stable day key (local timezone) used by the calendar view. */
export function dayKeyOf(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Date at 09:00 local for a day key. */
export function dayKeyToDate(key: string): Date {
  const [y, m, d] = key.split('-').map((part) => Number.parseInt(part, 10));
  return new Date(y, (m ?? 1) - 1, d ?? 1, 9, 0, 0, 0);
}

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;

/**
 * Builds a Monday-first 6×7 month grid (42 cells) covering `year/month`
 * including leading/trailing days from adjacent months.
 */
export function buildMonthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday-based offset
  const start = new Date(year, month, 1 - lead);
  const cells: Date[] = [];
  for (let i = 0; i < 42; i += 1) {
    cells.push(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }
  return cells;
}
