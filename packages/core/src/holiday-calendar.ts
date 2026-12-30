/**
 * 中国大陆法定节假日 / 调休日历（纯函数，零依赖，离线内置）。
 *
 * 数据：`src/data/cn-holidays.json`（vendored 自 `chinese-days@2.0.0`，MIT，
 * 覆盖 2004–2027；出处与更新方式见 `src/data/README.md`）。
 *
 * 所有日期都是**日历日字符串** `YYYY-MM-DD`（按 Asia/Shanghai 日历日理解，
 * 与用户时区无关 —— 法定节假日是日历日概念）。触发钟点的时区换算由
 * `recurrence.ts` 用调用方给的 `tzOffsetMinutes` 负责。
 *
 * 四类日：
 * - `legal_holiday`   法定节假日（国务院公告的放假段，含被调休的周末）
 * - `makeup_workday`  调休补班日（本来的周末，被安排上班）
 * - `weekend`         普通周末（既非节假日也非补班日）
 * - `workday`         普通工作日
 *
 * **覆盖年份校验**：数据没有的年份返回 `null` 而不是「当普通周末猜」——
 * 上层必须显式提示「XX 年放假安排尚未公布」，绝不能静默不响。
 */
import rawHolidays from './data/cn-holidays.json';

interface RawHolidayData {
  holidays: Record<string, string>;
  workdays: Record<string, string>;
  inLieuDays: Record<string, string>;
}

const HOLIDAY_DATA = rawHolidays as unknown as RawHolidayData;

export type DayKind = 'legal_holiday' | 'makeup_workday' | 'weekend' | 'workday';

/** 一条法定节假日放假段（同一名称的连续日期）。 */
export interface HolidaySegment {
  /** 中文名，如「春节」。 */
  name: string;
  /** 英文名（数据原样，用于检索/调试）。 */
  enName: string;
  /** 段首日 `YYYY-MM-DD`。 */
  start: string;
  /** 段末日 `YYYY-MM-DD`。 */
  end: string;
}

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseParts(date: string): { year: number; month: number; day: number } | null {
  const m = DATE_RE.exec((date ?? '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function dayNumber(date: string): number | null {
  const parts = parseParts(date);
  if (!parts) return null;
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

function fromDayNumber(dn: number): string {
  const d = new Date(dn * DAY_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** `date` 加减 n 天（纯日历运算，不碰时区）。非法输入返回 null。 */
export function addDays(date: string, n: number): string | null {
  const dn = dayNumber(date);
  if (dn === null) return null;
  return fromDayNumber(dn + Math.round(n));
}

/** 两个日期相差的整日数（b − a）；非法输入返回 null。 */
export function diffDays(a: string, b: string): number | null {
  const da = dayNumber(a);
  const db = dayNumber(b);
  if (da === null || db === null) return null;
  return db - da;
}

/** 星期几：0 = 周日 … 6 = 周六；非法输入返回 null。 */
export function weekdayOf(date: string): number | null {
  const parts = parseParts(date);
  if (!parts) return null;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

const COVERED_YEARS: ReadonlySet<number> = (() => {
  const years = new Set<number>();
  const sources: Array<Record<string, string>> = [
    HOLIDAY_DATA.holidays,
    HOLIDAY_DATA.workdays,
    HOLIDAY_DATA.inLieuDays,
  ];
  for (const source of sources) {
    for (const key of Object.keys(source ?? {})) {
      const year = Number(key.slice(0, 4));
      if (Number.isFinite(year)) years.add(year);
    }
  }
  return years;
})();

/** 内置节假日数据的覆盖年份（升序）。 */
export const HOLIDAY_DATA_YEARS: readonly number[] = [...COVERED_YEARS].sort((a, b) => a - b);

/** 该公历年份的放假安排是否已被内置数据覆盖。 */
export function isHolidayDataCovered(year: number): boolean {
  return COVERED_YEARS.has(year);
}

/** 数据覆盖的最早年 / 最晚年（UI 提示与文案用）。 */
export const HOLIDAY_DATA_MIN_YEAR = HOLIDAY_DATA_YEARS[0] ?? 0;
export const HOLIDAY_DATA_MAX_YEAR = HOLIDAY_DATA_YEARS[HOLIDAY_DATA_YEARS.length - 1] ?? 0;

function parseValue(value: string): { enName: string; name: string } {
  const parts = (value ?? '').split(',');
  return { enName: (parts[0] ?? '').trim(), name: (parts[1] ?? parts[0] ?? '').trim() };
}

const HOLIDAY_NAMES: ReadonlyMap<string, { enName: string; name: string }> = new Map(
  Object.entries(HOLIDAY_DATA.holidays ?? {}).map(([date, value]) => [date, parseValue(value)])
);
const MAKEUP_DAYS: ReadonlySet<string> = new Set(Object.keys(HOLIDAY_DATA.workdays ?? {}));

/**
 * 某天的日历类型；年份未被数据覆盖或日期非法 → **null**（调用方必须提示，不能当普通日猜）。
 */
export function dayKind(date: string): DayKind | null {
  const parts = parseParts(date);
  if (!parts) return null;
  if (!COVERED_YEARS.has(parts.year)) return null;
  const key = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  if (HOLIDAY_NAMES.has(key)) return 'legal_holiday';
  if (MAKEUP_DAYS.has(key)) return 'makeup_workday';
  const weekday = weekdayOf(key);
  if (weekday === 0 || weekday === 6) return 'weekend';
  return 'workday';
}

/** 是否法定节假日（国务院公告的放假段内）。未覆盖年份返回 false（判据请用 dayKind 的 null）。 */
export function isLegalHoliday(date: string): boolean {
  return dayKind(date) === 'legal_holiday';
}

/** 是否调休补班日（周末上班）。 */
export function isMakeupWorkday(date: string): boolean {
  return dayKind(date) === 'makeup_workday';
}

/**
 * 是否「工作日」：普通工作日 或 调休补班日（周末上班算工作日）；
 * 法定节假日与普通周末不算。未覆盖年份 → false。
 */
export function isWorkday(date: string): boolean {
  const kind = dayKind(date);
  return kind === 'workday' || kind === 'makeup_workday';
}

/** 是否「休息日」：法定节假日 或 普通周末。未覆盖年份 → false。 */
export function isRestDay(date: string): boolean {
  const kind = dayKind(date);
  return kind === 'legal_holiday' || kind === 'weekend';
}

/**
 * 返回 [startYear, endYear] 内的全部法定节假日放假段（按开始日期升序）。
 * 只包含数据覆盖到的年份；未覆盖的年份直接不出现（用 `isHolidayDataCovered` 判定）。
 */
export function holidaySegments(startYear: number, endYear: number): HolidaySegment[] {
  const dates = [...HOLIDAY_NAMES.keys()].sort();
  const segments: HolidaySegment[] = [];
  let current: HolidaySegment | null = null;
  let prevDay: number | null = null;
  for (const date of dates) {
    const parts = parseParts(date);
    if (!parts) continue;
    if (parts.year < startYear || parts.year > endYear) continue;
    const info = HOLIDAY_NAMES.get(date)!;
    const dn = dayNumber(date)!;
    const continues =
      current !== null && prevDay !== null && dn === prevDay + 1 && current.name === info.name;
    if (continues && current) {
      current.end = date;
    } else {
      current = { name: info.name, enName: info.enName, start: date, end: date };
      segments.push(current);
    }
    prevDay = dn;
  }
  return segments;
}

/** 包含 `date` 的法定节假日放假段；不是法定节假日 / 未覆盖年份 → null。 */
export function segmentAt(date: string): HolidaySegment | null {
  const parts = parseParts(date);
  if (!parts || !COVERED_YEARS.has(parts.year)) return null;
  if (!HOLIDAY_NAMES.has(date)) return null;
  const startYear = parts.year - 1;
  const segments = holidaySegments(startYear, parts.year + 1);
  return segments.find((s) => date >= s.start && date <= s.end) ?? null;
}

/** 数据覆盖范围内的全部放假段（遍历 / 测试用）。 */
export function allHolidaySegments(): HolidaySegment[] {
  return holidaySegments(HOLIDAY_DATA_MIN_YEAR, HOLIDAY_DATA_MAX_YEAR);
}
