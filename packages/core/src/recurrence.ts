/**
 * 循环规则引擎（ADR-023）：把结构化 `payload.recurrence_rule` 算成**确定的**未来
 * 触发时刻。纯函数、零依赖、无 `Date.now()` 默认 —— 调用方传 `now`，可单测可回放。
 *
 * 设计原则（铁律）：**模型只做语义分类，日期由本模块算**。节假日/调休/农历数据
 * 全部来自内置纯函数（`holiday-calendar.ts` / `lunar-calendar.ts`），LLM 不参与
 * 任何日期计算（它背不出 2027 年的放假安排）。
 *
 * 支持的频率：
 * - `daily`   每天 / 每 N 天
 * - `workday` 每个工作日（法定节假日与普通周末不算；**调休补班日算工作日**）
 * - `weekly`  每周固定星期几
 * - `monthly` 每月固定几号（超出当月天数时落在当月最后一天）
 * - `yearly`  阳历每年固定月日
 * - `holiday` 法定节假日锚点：假期前/后/当天 ± N 天（自然日或工作日步进）+ 过滤
 * - `lunar`   农历：每年固定农历月日（生日/纪念日）或每月固定农历日（初一/十五）
 *
 * 时间语义：日历日一律按 **Asia/Shanghai 的中国日历日**（节假日本身就是日历日概念），
 * 触发钟点 `time` 按调用方给的 `tzOffsetMinutes`（用户本地时区）落成 ISO 8601。
 */

import {
  addDays,
  dayKind,
  holidaySegments,
  HOLIDAY_DATA_MAX_YEAR,
  HOLIDAY_DATA_MIN_YEAR,
  HOLIDAY_DATA_YEARS,
  isHolidayDataCovered,
  weekdayOf,
} from './holiday-calendar';
import {
  lunarDayLabel,
  lunarMonthLabel,
  lunarMonthsOfYear,
  lunarToSolar,
  solarToLunar,
} from './lunar-calendar';

const MINUTE_MS = 60_000;
/** 与 due-reminders 的 24h 静默窗口对齐：过期 24h 内仍算「这一次还没响」。 */
export const RECURRENCE_REMINDER_GRACE_MS = 24 * 60 * 60 * 1000;
const MAX_HORIZON_YEARS = 12;

export type RecurrenceFreq =
  | 'daily'
  | 'workday'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'holiday'
  | 'lunar';
export type HolidayAnchor = 'before' | 'after' | 'on';
export type HolidayAnchorPoint = 'segmentStart' | 'segmentEnd';
export type OffsetUnit = 'day' | 'workday';

/** 落点过滤（Owner 原话：「日常周末不算，但是日常周末包含节假日就算」）。 */
export interface RecurrenceDayFilter {
  /** 普通周末不算（落在法定节假日内的周末 / 调休补班日按 keepIfLegalHoliday 处理）。 */
  skipWeekend?: boolean;
  /** 落点虽是周末，但该日属法定节假日段 → 保留。 */
  keepIfLegalHoliday?: boolean;
  /** 连调休补班日也不算（默认算工作日）。 */
  skipMakeupWorkday?: boolean;
  /** 只要工作日（普通工作日 + 调休补班日），排除周末与法定节假日。 */
  workdayOnly?: boolean;
}

export interface RecurrenceTime {
  hour: number;
  minute: number;
}

export interface RecurrenceRule {
  version: 1;
  freq: RecurrenceFreq;
  /** 间隔（daily/weekly/monthly/yearly；holiday/lunar 固定 1）。 */
  interval: number;
  /** weekly：0=周日 … 6=周六。 */
  byWeekday?: number[] | null;
  /** monthly / yearly(阳历) 的几号（1–31）。 */
  byMonthDay?: number[] | null;
  /** yearly(阳历) 的月份（1–12）。 */
  byMonth?: number | null;
  lunarMonth?: number | null;
  lunarDay?: number | null;
  /** 农历闰月策略：skip = 只在普通月；keep = 该年有同名闰月时闰月也算一次。 */
  lunarLeap?: 'skip' | 'keep';
  holidayAnchor?: HolidayAnchor | null;
  anchorPoint?: HolidayAnchorPoint | null;
  /** 限定假期名（如 ["春节"]）；null/空 = 全部法定节假日段。 */
  holidayNames?: string[] | null;
  offsetDays?: number;
  offsetUnit?: OffsetUnit;
  dayFilter?: RecurrenceDayFilter | null;
  time?: RecurrenceTime;
  /** 规则失效日（含当天仍触发），YYYY-MM-DD；null = 不限。 */
  endsAt?: string | null;
  /** 人类可读文案（与 payload.recurrence 同文）。 */
  text?: string | null;
}

export interface RecurrenceOccurrence {
  /** 触发时刻，ISO 8601 带调用方时区偏移（即 reminder_at 用的值）。 */
  at: string;
  /** 本地日历日 YYYY-MM-DD。 */
  date: string;
  /** 这一次的人类可读说明（如「春节前2天」/「农历八月十五」）。 */
  label: string;
  /** 节假日锚点段（仅 freq=holiday）。 */
  segment?: { name: string; start: string; end: string };
}

export interface NextOccurrenceOptions {
  now: Date;
  /** 用户时区偏移（分钟，东为正）；缺省取 `now` 本机偏移。 */
  tzOffsetMinutes?: number;
  /** 取多少个（默认 3）。 */
  limit?: number;
  /**
   * 允许把「刚过去但还没超过 graceMs」的一次算进来（默认 0 = 只取未来）。
   * 派生 reminder_at 时用 24h（与 due-reminders 静默窗口对齐）。
   */
  graceMs?: number;
}

const FREQS: readonly RecurrenceFreq[] = [
  'daily',
  'workday',
  'weekly',
  'monthly',
  'yearly',
  'holiday',
  'lunar',
];

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function optInt(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n);
  if (r < min || r > max) return null;
  return r;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 把任意来源（模型输出 / 旧数据 / UI）的规则清洗成合法结构；无法识别 → null。 */
export function normalizeRecurrenceRule(raw: unknown): RecurrenceRule | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const freqRaw = typeof rec.freq === 'string' ? rec.freq.trim().toLowerCase() : '';
  if (!(FREQS as readonly string[]).includes(freqRaw)) return null;
  const freq = freqRaw as RecurrenceFreq;

  const rule: RecurrenceRule = { version: 1, freq, interval: 1 };

  if (freq === 'daily' || freq === 'weekly' || freq === 'monthly' || freq === 'yearly') {
    rule.interval = clampInt(rec.interval, 1, 366, 1);
  }

  if (freq === 'weekly') {
    const days = Array.isArray(rec.byWeekday) ? rec.byWeekday : [];
    const cleaned = [
      ...new Set(
        days
          .map((d) => optInt(d, 0, 6))
          .filter((d): d is number => d !== null)
      ),
    ].sort((a, b) => a - b);
    rule.byWeekday = cleaned.length > 0 ? cleaned : null;
  }

  if (freq === 'monthly' || freq === 'yearly') {
    const days = Array.isArray(rec.byMonthDay)
      ? rec.byMonthDay
      : rec.byMonthDay !== undefined && rec.byMonthDay !== null
        ? [rec.byMonthDay]
        : [];
    const cleaned = [
      ...new Set(
        days.map((d) => optInt(d, 1, 31)).filter((d): d is number => d !== null)
      ),
    ].sort((a, b) => a - b);
    rule.byMonthDay = cleaned.length > 0 ? cleaned : null;
  }

  if (freq === 'yearly') {
    rule.byMonth = optInt(rec.byMonth, 1, 12);
  }

  if (freq === 'lunar') {
    rule.lunarMonth = optInt(rec.lunarMonth, 1, 12);
    rule.lunarDay = optInt(rec.lunarDay, 1, 30);
    rule.lunarLeap = rec.lunarLeap === 'keep' ? 'keep' : 'skip';
  }

  if (freq === 'holiday') {
    const anchor = rec.holidayAnchor === 'after' || rec.holidayAnchor === 'on' ? rec.holidayAnchor : 'before';
    rule.holidayAnchor = anchor;
    rule.anchorPoint =
      rec.anchorPoint === 'segmentEnd' || rec.anchorPoint === 'segmentStart'
        ? rec.anchorPoint
        : anchor === 'after'
          ? 'segmentEnd'
          : 'segmentStart';
    const names = Array.isArray(rec.holidayNames)
      ? rec.holidayNames
          .map((n) => (typeof n === 'string' ? n.trim() : ''))
          .filter((n) => n.length > 0 && n.length <= 20)
      : [];
    rule.holidayNames = names.length > 0 ? [...new Set(names)] : null;
    rule.offsetDays = clampInt(rec.offsetDays, 0, 60, 0);
    rule.offsetUnit = rec.offsetUnit === 'workday' ? 'workday' : 'day';
  }

  const filterRaw = asRecord(rec.dayFilter);
  if (filterRaw) {
    const filter: RecurrenceDayFilter = {};
    if (filterRaw.skipWeekend === true) filter.skipWeekend = true;
    if (filterRaw.keepIfLegalHoliday === true) filter.keepIfLegalHoliday = true;
    if (filterRaw.skipMakeupWorkday === true) filter.skipMakeupWorkday = true;
    if (filterRaw.workdayOnly === true) filter.workdayOnly = true;
    if (Object.keys(filter).length > 0) rule.dayFilter = filter;
  }

  const timeRaw = asRecord(rec.time);
  const hour = timeRaw ? optInt(timeRaw.hour, 0, 23) : null;
  const minute = timeRaw ? optInt(timeRaw.minute, 0, 59) : null;
  rule.time = { hour: hour ?? 9, minute: minute ?? 0 };

  const endsAt = typeof rec.endsAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.endsAt.trim())
    ? rec.endsAt.trim()
    : null;
  rule.endsAt = endsAt;

  const text = typeof rec.text === 'string' && rec.text.trim() ? rec.text.trim().slice(0, 120) : null;
  rule.text = text;
  return rule;
}

function formatOffsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/** 本地日历日字符串（把 `now` 按 tzOffsetMinutes 投影到当地墙上时钟）。 */
export function localDateStr(now: Date, tzOffsetMinutes: number): string {
  const shifted = new Date(now.getTime() + tzOffsetMinutes * MINUTE_MS);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function localEpochMs(date: string, time: RecurrenceTime, tzOffsetMinutes: number): number {
  const [y, m, d] = date.split('-').map(Number);
  return (
    Date.UTC(y!, (m ?? 1) - 1, d ?? 1, time.hour, time.minute, 0) - tzOffsetMinutes * MINUTE_MS
  );
}

function localIso(date: string, time: RecurrenceTime, tzOffsetMinutes: number): string {
  return `${date}T${pad2(time.hour)}:${pad2(time.minute)}:00${formatOffsetSuffix(tzOffsetMinutes)}`;
}

function monthDays(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 落点过滤（见 `RecurrenceDayFilter`）。数据未覆盖年份 → 不过（不猜）。 */
function passesDayFilter(date: string, filter: RecurrenceDayFilter | null | undefined): boolean {
  if (!filter) return true;
  const kind = dayKind(date);
  if (kind === null) return false;
  if (filter.workdayOnly) return kind === 'workday' || kind === 'makeup_workday';
  if (filter.skipWeekend) {
    // 法定节假日不算「周末」（keepIfLegalHoliday 在此语义下天然成立）；
    // 调休补班日默认算工作日；只有普通周末被排除。
    if (kind === 'legal_holiday') return true;
    if (kind === 'makeup_workday') return filter.skipMakeupWorkday !== true;
    if (kind === 'weekend') return false;
    return true;
  }
  if (filter.skipMakeupWorkday && kind === 'makeup_workday') return false;
  return true;
}

/** 从 `anchor` 起按工作日步进（不含 anchor 当天），向前(−)/向后(+)数 n 个工作日。 */
function stepWorkdays(anchor: string, direction: -1 | 1, count: number): string | null {
  let cursor = anchor;
  let counted = 0;
  let guard = 0;
  while (counted < count && guard < 400) {
    const next = addDays(cursor, direction);
    if (next === null) return null;
    cursor = next;
    guard += 1;
    const kind = dayKind(cursor);
    if (kind === null) return null;
    if (kind === 'workday' || kind === 'makeup_workday') counted += 1;
  }
  return counted >= count ? cursor : null;
}

function holidayAnchorDate(
  anchor: HolidayAnchor,
  anchorPoint: HolidayAnchorPoint,
  segment: { start: string; end: string }
): string {
  if (anchor === 'on') return anchorPoint === 'segmentEnd' ? segment.end : segment.start;
  if (anchor === 'before') return anchorPoint === 'segmentEnd' ? segment.end : segment.start;
  return anchorPoint === 'segmentEnd' ? segment.end : segment.start;
}

function occurrenceLabel(rule: RecurrenceRule): string {
  const anchorWord =
    rule.holidayAnchor === 'after' ? '后' : rule.holidayAnchor === 'on' ? '当天' : '前';
  const scope = rule.holidayNames && rule.holidayNames.length > 0 ? rule.holidayNames.join('、') : '法定假期';
  const offset =
    rule.holidayAnchor === 'on'
      ? `${scope}当天`
      : `${scope}${anchorWord}${rule.offsetDays ?? 0}${
          rule.offsetUnit === 'workday' ? '个工作日' : '天'
        }`;
  if (rule.freq === 'lunar') {
    const month = rule.lunarMonth;
    const day = rule.lunarDay ?? 1;
    return month ? `农历${lunarMonthLabel(month)}${lunarDayLabel(day)}` : `农历每月${lunarDayLabel(day)}`;
  }
  if (rule.freq === 'holiday') return offset;
  if (rule.freq === 'workday') return '每个工作日';
  if (rule.freq === 'daily') return rule.interval > 1 ? `每${rule.interval}天` : '每天';
  if (rule.freq === 'weekly') {
    const days = rule.byWeekday ?? [];
    return `每周${days.length > 0 ? days.map((d) => WEEKDAY_LABELS[d]).join('、') : '同一天'}`;
  }
  if (rule.freq === 'monthly') {
    const days = rule.byMonthDay ?? [];
    return `每月${days.length > 0 ? days.join('、') + '日' : '同一天'}`;
  }
  const month = rule.byMonth ?? 1;
  const days = rule.byMonthDay ?? [1];
  return `每年${month}月${days.join('、')}日`;
}

/** 人类可读文案（payload.recurrence 用），如「法定假期前2天 14:30（跳过普通周末）」。 */
export function describeRecurrenceRule(rule: RecurrenceRule): string {
  const time = rule.time ?? { hour: 9, minute: 0 };
  const clock = `${pad2(time.hour)}:${pad2(time.minute)}`;
  const head = occurrenceLabel(rule);
  const interval = rule.interval > 1 && (rule.freq === 'weekly' || rule.freq === 'monthly' || rule.freq === 'yearly')
    ? `每${rule.interval}${rule.freq === 'weekly' ? '周' : rule.freq === 'monthly' ? '个月' : '年'}`
    : '';
  const base = interval ? `${interval} ${head.replace(/^每/, '')}` : head;
  const filter = rule.dayFilter;
  const notes: string[] = [];
  if (filter?.workdayOnly) notes.push('仅工作日');
  if (filter?.skipWeekend) notes.push('跳过普通周末');
  if (filter?.keepIfLegalHoliday) notes.push('落在法定节假日内的周末保留');
  if (filter?.skipMakeupWorkday) notes.push('调休补班日不算');
  const tail = notes.length > 0 ? `（${notes.join('，')}）` : '';
  const end = rule.endsAt ? `，截至 ${rule.endsAt}` : '';
  return `${base} ${clock}${tail}${end}`.trim();
}

/** 该规则是否需要节假日/调休数据（决定「未覆盖年份」是否要提示）。 */
export function ruleNeedsHolidayData(rule: RecurrenceRule): boolean {
  if (rule.freq === 'holiday') return true;
  if (rule.offsetUnit === 'workday') return true;
  const f = rule.dayFilter;
  return Boolean(f && (f.skipWeekend || f.keepIfLegalHoliday || f.skipMakeupWorkday || f.workdayOnly));
}

/** 内置放假数据的覆盖年份区间（供 UI 提示）。 */
export const HOLIDAY_COVERAGE = {
  minYear: HOLIDAY_DATA_MIN_YEAR,
  maxYear: HOLIDAY_DATA_MAX_YEAR,
  years: HOLIDAY_DATA_YEARS,
} as const;

/**
 * 数据未覆盖提示：规则需要节假日数据、且下一个候选年份超出内置覆盖范围时返回文案；
 * 否则 null。UI 必须把非 null 的文案显示出来（不静默不响）。
 */
export function recurrenceDataWarning(
  rule: RecurrenceRule,
  now: Date,
  tzOffsetMinutes: number
): string | null {
  if (!ruleNeedsHolidayData(rule)) return null;
  const year = Number(localDateStr(now, tzOffsetMinutes).slice(0, 4));
  if (isHolidayDataCovered(year) && isHolidayDataCovered(year + 1)) return null;
  return `内置放假安排只覆盖 ${HOLIDAY_DATA_MIN_YEAR}–${HOLIDAY_DATA_MAX_YEAR} 年，${
    year + 1
  } 年及以后的触发日需等国务院公布后才能算出`;
}

interface RawCandidate {
  date: string;
  label: string;
  segment?: { name: string; start: string; end: string };
}

function enumerateCandidates(
  rule: RecurrenceRule,
  today: string,
  horizonYear: number
): RawCandidate[] {
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const out: RawCandidate[] = [];
  const label = occurrenceLabel(rule);

  if (rule.freq === 'daily') {
    for (let k = 0; ; k += 1) {
      const d = addDays(today, k * rule.interval);
      if (!d || Number(d.slice(0, 4)) > horizonYear) break;
      out.push({ date: d, label });
    }
    return out;
  }

  if (rule.freq === 'workday') {
    let cursor: string | null = today;
    let index = 0;
    while (cursor && Number(cursor.slice(0, 4)) <= horizonYear) {
      const kind = dayKind(cursor);
      if (kind === null) break;
      if (kind === 'workday' || kind === 'makeup_workday') {
        if (index % rule.interval === 0) out.push({ date: cursor, label });
        index += 1;
      }
      cursor = addDays(cursor, 1);
    }
    return out;
  }

  if (rule.freq === 'weekly') {
    const days = rule.byWeekday ?? [weekdayOf(today) ?? 0];
    let cursor: string | null = today;
    while (cursor && Number(cursor.slice(0, 4)) <= horizonYear) {
      const wd = weekdayOf(cursor);
      if (wd !== null && days.includes(wd)) out.push({ date: cursor, label });
      cursor = addDays(cursor, 1);
    }
    return out;
  }

  if (rule.freq === 'monthly') {
    const days = rule.byMonthDay ?? [td];
    let year = ty;
    let month = tm;
    while (year <= horizonYear) {
      const last = monthDays(year, month);
      for (const day of days) {
        const clamped = Math.min(day, last);
        out.push({ date: `${year}-${pad2(month)}-${pad2(clamped)}`, label });
      }
      month += rule.interval;
      while (month > 12) {
        month -= 12;
        year += 1;
      }
    }
    return out;
  }

  if (rule.freq === 'yearly') {
    const month = rule.byMonth ?? tm;
    const days = rule.byMonthDay ?? [td];
    let year = ty;
    while (year <= horizonYear) {
      const last = monthDays(year, month);
      for (const day of days) {
        out.push({ date: `${year}-${pad2(month)}-${pad2(Math.min(day, last))}`, label });
      }
      year += rule.interval;
    }
    return out;
  }

  if (rule.freq === 'lunar') {
    const lunarDay = rule.lunarDay;
    if (lunarDay == null) return out;
    const lunarMonth = rule.lunarMonth;
    const todayLunar = solarToLunar(ty, tm, td);
    if (!todayLunar) return out;
    if (lunarMonth != null) {
      for (let lunarYear = todayLunar.lunarYear; lunarYear <= horizonYear + 1; lunarYear += 1) {
        const attempts: boolean[] = [false];
        if (rule.lunarLeap === 'keep' && lunarMonthsOfYear(lunarYear).some((e) => e.isLeap && e.month === lunarMonth)) {
          attempts.push(true);
        }
        for (const isLeap of attempts) {
          const solar = lunarToSolar(lunarYear, lunarMonth, lunarDay, isLeap);
          if (!solar) continue;
          const date = `${solar.year}-${pad2(solar.month)}-${pad2(solar.day)}`;
          if (Number(date.slice(0, 4)) > horizonYear) continue;
          out.push({
            date,
            label: `农历${lunarMonthLabel(lunarMonth, isLeap)}${lunarDayLabel(lunarDay)}`,
          });
        }
      }
      return out;
    }
    // lunarMonth == null → 每月农历日（初一 / 十五）
    let lunarYear = todayLunar.lunarYear;
    let lunarCursorMonth = todayLunar.lunarMonth;
    let cursorIsLeap = todayLunar.isLeap;
    while (lunarYear <= horizonYear + 1) {
      const solar = lunarToSolar(lunarYear, lunarCursorMonth, lunarDay, cursorIsLeap);
      if (solar) {
        const date = `${solar.year}-${pad2(solar.month)}-${pad2(solar.day)}`;
        if (Number(date.slice(0, 4)) <= horizonYear) {
          out.push({
            date,
            label: `农历${lunarMonthLabel(lunarCursorMonth, cursorIsLeap)}${lunarDayLabel(lunarDay)}`,
          });
        }
      }
      // 走向下一个月（含闰月）
      const months = lunarMonthsOfYear(lunarYear);
      const idx = months.findIndex((e) => e.month === lunarCursorMonth && e.isLeap === cursorIsLeap);
      const next = idx >= 0 ? months[idx + 1] : undefined;
      if (next) {
        lunarCursorMonth = next.month;
        cursorIsLeap = next.isLeap;
      } else {
        lunarYear += 1;
        lunarCursorMonth = 1;
        cursorIsLeap = false;
      }
    }
    return out;
  }

  // holiday
  const segments = holidaySegments(ty - 1, horizonYear).filter((seg) =>
    !rule.holidayNames || rule.holidayNames.length === 0
      ? true
      : rule.holidayNames.includes(seg.name) || rule.holidayNames.includes(seg.enName)
  );
  const anchor = rule.holidayAnchor ?? 'before';
  const anchorPoint = rule.anchorPoint ?? (anchor === 'after' ? 'segmentEnd' : 'segmentStart');
  const offsetDays = rule.offsetDays ?? 0;
  const direction: -1 | 1 = anchor === 'after' ? 1 : -1;
  for (const seg of segments) {
    const anchorDate = holidayAnchorDate(anchor, anchorPoint, seg);
    let landing: string | null;
    if (anchor === 'on' || offsetDays === 0) {
      landing = anchorDate;
    } else if (rule.offsetUnit === 'workday') {
      landing = stepWorkdays(anchorDate, direction, offsetDays);
    } else {
      landing = addDays(anchorDate, direction * offsetDays);
    }
    if (!landing) continue;
    if (Number(landing.slice(0, 4)) > horizonYear) continue;
    if (!passesDayFilter(landing, rule.dayFilter)) continue;
    const anchorWord = anchor === 'after' ? '后' : anchor === 'on' ? '当天' : '前';
    out.push({
      date: landing,
      label:
        anchor === 'on'
          ? `${seg.name}当天`
          : `${seg.name}${anchorWord}${offsetDays}${rule.offsetUnit === 'workday' ? '个工作日' : '天'}`,
      segment: { name: seg.name, start: seg.start, end: seg.end },
    });
  }
  return out;
}

/**
 * 未来（或含 grace 窗口内的最近一次）触发时刻，按时间升序，**同日去重**
 * （多个假期段可能算出同一天）。取不到 → 空数组（UI/调用方须提示未覆盖或已结束）。
 */
export function nextOccurrences(
  rule: RecurrenceRule,
  options: NextOccurrenceOptions
): RecurrenceOccurrence[] {
  const now = options.now;
  const tz = options.tzOffsetMinutes ?? -now.getTimezoneOffset();
  const limit = Math.max(1, Math.min(20, options.limit ?? 3));
  const graceMs = Math.max(0, options.graceMs ?? 0);
  const time = rule.time ?? { hour: 9, minute: 0 };
  const today = localDateStr(now, tz);
  const horizonYear = Number(today.slice(0, 4)) + MAX_HORIZON_YEARS;
  const thresholdMs = now.getTime() - graceMs;

  const candidates = enumerateCandidates(rule, today, horizonYear).filter((c) => {
    if (rule.endsAt && c.date > rule.endsAt) return false;
    return localEpochMs(c.date, time, tz) >= thresholdMs;
  });
  candidates.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const seen = new Set<string>();
  const result: RecurrenceOccurrence[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.date)) continue;
    seen.add(candidate.date);
    result.push({
      at: localIso(candidate.date, time, tz),
      date: candidate.date,
      label: candidate.label,
      ...(candidate.segment ? { segment: candidate.segment } : {}),
    });
    if (result.length >= limit) break;
  }
  return result;
}

/** 最近一次触发；没有则 null。 */
export function nextOccurrence(
  rule: RecurrenceRule,
  options: NextOccurrenceOptions
): RecurrenceOccurrence | null {
  return nextOccurrences(rule, { ...options, limit: 1 })[0] ?? null;
}

/**
 * 从 payload 派生「这一轮该响的 reminder_at」：取 grace 窗口（24h，与
 * due-reminders 静默窗口对齐）内最近一次，否则取下一次。无法算出 → null。
 */
export function deriveRecurrenceReminderAt(
  payload: Record<string, unknown> | null | undefined,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset()
): string | null {
  const rule = normalizeRecurrenceRule(payload?.recurrence_rule);
  if (!rule) return null;
  const occurrence = nextOccurrence(rule, {
    now,
    tzOffsetMinutes,
    graceMs: RECURRENCE_REMINDER_GRACE_MS,
  });
  return occurrence?.at ?? null;
}

/** 该 payload 是否带有一条可执行的循环规则。 */
export function hasRecurrenceRule(payload: Record<string, unknown> | null | undefined): boolean {
  return normalizeRecurrenceRule(payload?.recurrence_rule) !== null;
}

/**
 * 服务端/核心统一的「规则落 payload」：清洗规则 → 写 `recurrence_rule` +
 * 人类可读 `recurrence` + **确定性重写 `reminder_at`**（只保留钟点，日期不算给模型）。
 * 规则无法识别时原样返回（不静默改字段）。
 */
export function applyRecurrenceRuleToPayload(
  payload: Record<string, unknown>,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset(),
  options: { setStartAt?: boolean } = {}
): Record<string, unknown> {
  if (!('recurrence_rule' in payload)) return payload;
  const raw = payload.recurrence_rule;
  if (raw === null || raw === undefined) return payload;
  const rule = normalizeRecurrenceRule(raw);
  if (!rule) return payload;
  const occurrence = nextOccurrence(rule, { now, tzOffsetMinutes });
  const next: Record<string, unknown> = {
    ...payload,
    recurrence_rule: rule,
    recurrence: describeRecurrenceRule(rule),
  };
  if (occurrence) {
    next.reminder_at = occurrence.at;
    // 日程（长期循环条目）：把 start_at 也钉到下一次触发（仅在没有区间 end_at 时），
    // 这样列表/详情展示的时间就是「下一次发生」，模型猜的日期一律被覆盖。
    const endAt = typeof payload.end_at === 'string' ? payload.end_at.trim() : '';
    if (options.setStartAt === true && endAt.length === 0) next.start_at = occurrence.at;
  }
  return next;
}
