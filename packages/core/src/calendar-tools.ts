/**
 * 应用内 AI Agent 的「日历类」工具（ADR-007 工具注册表的纯函数执行器，ADR-023 数据源）。
 *
 * 四个只读工具（`side_effect: none` / `permission: local_read`，不写任何对象）：
 * - `holiday_calendar`：某天的日历类型（法定节假日 / 调休补班 / 周末 / 工作日 + 假期名），
 *   或某一年的法定节假日段 + 调休补班日；
 * - `lunar_convert`：公历 ⇄ 农历互换（含闰月、农历月日中文写法）；
 * - `lunar_info`：今天 / 指定日期的农历信息 + 当年闰月 + 农历节日（春节/元宵/端午/七夕/中秋/重阳/腊八/除夕）；
 * - `recurrence_next`：给定结构化 `recurrence_rule`（或自然语言规则）+ 当前时间 + n，
 *   返回未来 n 次触发时刻（法定假期前/后 N 天、工作日过滤、农历生日/初一十五、weekly/monthly/yearly…）。
 *
 * 全部复用既有纯函数（`holiday-calendar.ts` / `lunar-calendar.ts` / `recurrence.ts`），
 * 零新依赖、无 LLM 参与任何日期计算：模型只能通过这些工具拿「日历事实」，不许自己编。
 *
 * 数据范围（会随结果一并返回给模型，未覆盖年份明确报错而不是猜）：
 * - 法定节假日 / 调休：中国大陆 **2004–2027**（`HOLIDAY_COVERAGE`）
 * - 农历：**1900–2100**（`LUNAR_YEAR_MIN/MAX`）
 */
import {
  dayKind,
  holidaySegments,
  HOLIDAY_DATA_MAX_YEAR,
  HOLIDAY_DATA_MIN_YEAR,
  segmentAt,
  weekdayOf,
  type DayKind,
} from './holiday-calendar';
import {
  lunarDayLabel,
  lunarLeapMonth,
  lunarMonthDays,
  lunarMonthLabel,
  lunarToSolar,
  LUNAR_YEAR_MAX,
  LUNAR_YEAR_MIN,
  solarToLunar,
} from './lunar-calendar';
import {
  describeRecurrenceRule,
  HOLIDAY_COVERAGE,
  nextOccurrences,
  normalizeRecurrenceRule,
  recurrenceDataWarning,
  type RecurrenceOccurrence,
  type RecurrenceRule,
} from './recurrence';

/** 工具名（与 `AGENT_TOOL_SPECS` 一致；Owner 口径的 holiday.calendar → holiday_calendar）。 */
export const CALENDAR_TOOL_NAMES = [
  'holiday_calendar',
  'lunar_convert',
  'lunar_info',
  'recurrence_next',
] as const;

export type CalendarToolName = (typeof CALENDAR_TOOL_NAMES)[number];

export function isCalendarToolName(name: unknown): name is CalendarToolName {
  return typeof name === 'string' && (CALENDAR_TOOL_NAMES as readonly string[]).includes(name);
}

export interface CalendarToolContext {
  now: Date;
  tzOffsetMinutes: number;
}

export interface CalendarToolResult {
  ok: boolean;
  /** 结构化结果（喂给模型 / 日志 / 测试断言）。 */
  data?: Record<string, unknown>;
  /** 一句中文摘要（≤600 字，作为 agent observation）。 */
  summary: string;
  /** 失败原因（ok=false 时）。 */
  error?: string;
}

const DAY_KIND_LABELS: Record<DayKind, string> = {
  legal_holiday: '法定节假日',
  makeup_workday: '调休补班日',
  weekend: '普通周末',
  workday: '普通工作日',
};

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function localDateStr(now: Date, tzOffsetMinutes: number): string {
  const shifted = new Date(now.getTime() + tzOffsetMinutes * 60_000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function weekdayLabel(date: string): string {
  const wd = weekdayOf(date);
  return wd === null ? '' : `星期${['日', '一', '二', '三', '四', '五', '六'][wd]}`;
}

/**
 * 固定农历节日（按农历月日；除夕另外按「腊月最后一天」判定）。
 * 只收最常用的 8 个，避免引入完整节日库。
 */
const LUNAR_FESTIVALS: ReadonlyArray<{ month: number; day: number; name: string }> = [
  { month: 1, day: 1, name: '春节' },
  { month: 1, day: 15, name: '元宵节' },
  { month: 2, day: 2, name: '龙抬头' },
  { month: 5, day: 5, name: '端午节' },
  { month: 7, day: 7, name: '七夕节' },
  { month: 7, day: 15, name: '中元节' },
  { month: 8, day: 15, name: '中秋节' },
  { month: 9, day: 9, name: '重阳节' },
  { month: 12, day: 8, name: '腊八节' },
];

/** 某农历月日对应的节日名（除夕 = 腊月最后一天）。 */
export function lunarFestivalsOn(lunarMonth: number, lunarDay: number, lunarYear?: number): string[] {
  const names: string[] = [];
  for (const item of LUNAR_FESTIVALS) {
    if (item.month === lunarMonth && item.day === lunarDay) names.push(item.name);
  }
  if (lunarMonth === 12) {
    const lastDay = lunarYear ? lunarMonthDays(lunarYear, 12) : null;
    if (lastDay !== null && lunarDay === lastDay) names.push('除夕');
  }
  return names;
}

// ---------------------------------------------------------------------------
// holiday_calendar
// ---------------------------------------------------------------------------

export interface HolidayCalendarArgs {
  /** 某一天（`YYYY-MM-DD`）：返回该日的日历类型与假期名。 */
  date?: string;
  /** 某一年（4 位）：返回该年的法定节假日段与调休补班日；缺省用「今天」所在年。 */
  year?: number;
}

export function runHolidayCalendarTool(
  args: HolidayCalendarArgs,
  ctx: CalendarToolContext
): CalendarToolResult {
  const coverage = {
    data_range: `${HOLIDAY_DATA_MIN_YEAR}–${HOLIDAY_DATA_MAX_YEAR}`,
    min_year: HOLIDAY_DATA_MIN_YEAR,
    max_year: HOLIDAY_DATA_MAX_YEAR,
  };

  const date = typeof args.date === 'string' ? args.date.trim() : '';
  if (date) {
    if (!DATE_RE.test(date)) {
      return { ok: false, error: `date 需为 YYYY-MM-DD，收到 ${date}`, summary: `holiday_calendar 失败：date 非法（${date}）` };
    }
    const kind = dayKind(date);
    if (kind === null) {
      const year = Number(date.slice(0, 4));
      return {
        ok: false,
        error: `内置法定节假日数据只覆盖 ${coverage.data_range} 年，${year} 年未收录`,
        data: { date, covered: false, ...coverage },
        summary: `${date}：内置放假数据只覆盖 ${coverage.data_range} 年，${year} 年未收录（无法判断是否节假日/工作日）`,
      };
    }
    const segment = segmentAt(date);
    const data: Record<string, unknown> = {
      date,
      weekday: weekdayLabel(date),
      day_kind: kind,
      day_kind_label: DAY_KIND_LABELS[kind],
      is_legal_holiday: kind === 'legal_holiday',
      is_makeup_workday: kind === 'makeup_workday',
      is_workday: kind === 'workday' || kind === 'makeup_workday',
      is_rest_day: kind === 'legal_holiday' || kind === 'weekend',
      holiday_name: segment?.name ?? null,
      holiday_segment: segment ? { name: segment.name, start: segment.start, end: segment.end } : null,
      covered: true,
      ...coverage,
    };
    const parts = [`${date}（${data.weekday}）是${DAY_KIND_LABELS[kind]}`];
    if (segment) parts.push(`属于「${segment.name}」假期段 ${segment.start}~${segment.end}`);
    if (kind === 'makeup_workday') parts.push('（周末上班，算工作日）');
    parts.push(`数据范围 ${coverage.data_range}`);
    return { ok: true, data, summary: parts.join('；') };
  }

  const yearRaw = args.year;
  const year = Number.isFinite(Number(yearRaw)) ? Math.round(Number(yearRaw)) : Number(localDateStr(ctx.now, ctx.tzOffsetMinutes).slice(0, 4));
  if (!Number.isInteger(year) || year < 1900 || year > 2999) {
    return { ok: false, error: `year 非法：${String(yearRaw)}`, summary: 'holiday_calendar 失败：year 非法' };
  }
  const covered = year >= HOLIDAY_DATA_MIN_YEAR && year <= HOLIDAY_DATA_MAX_YEAR;
  if (!covered) {
    return {
      ok: false,
      error: `内置法定节假日数据只覆盖 ${coverage.data_range} 年，${year} 年未收录`,
      data: { year, covered: false, ...coverage },
      summary: `holiday_calendar 失败：${year} 年放假安排未收录（内置数据只覆盖 ${coverage.data_range} 年，国务院一般每年 11 月公布次年安排）`,
    };
  }
  const segments = holidaySegments(year, year);
  const daysOf = (start: string, end: string): number => {
    const [ys, ms, ds] = start.split('-').map(Number) as [number, number, number];
    const [ye, me, de] = end.split('-').map(Number) as [number, number, number];
    return Math.round((Date.UTC(ye, me - 1, de) - Date.UTC(ys, ms - 1, ds)) / 86_400_000) + 1;
  };
  const segmentRows = segments.map((seg) => ({
    name: seg.name,
    start: seg.start,
    end: seg.end,
    days: daysOf(seg.start, seg.end),
  }));
  const totalDays = segmentRows.reduce((sum, seg) => sum + seg.days, 0);
  // 调休补班日从 holidaySegments 之外直接扫全年太贵；用覆盖表中的「补班日」集合按年过滤。
  const makeupDays = listMakeupWorkdays(year);
  const data: Record<string, unknown> = {
    year,
    covered: true,
    segments: segmentRows,
    total_holiday_days: totalDays,
    makeup_workdays: makeupDays,
    ...coverage,
  };
  const segText = segmentRows.map((seg) => `${seg.name} ${seg.start}~${seg.end}（${seg.days}天）`).join('；');
  const makeupText = makeupDays.length > 0 ? makeupDays.join('、') : '无';
  return {
    ok: true,
    data,
    summary: `${year} 年法定节假日 ${segmentRows.length} 段共 ${totalDays} 天：${segText}。调休补班日 ${makeupDays.length} 天：${makeupText}（数据范围 ${coverage.data_range}）`,
  };
}

/** 某一年的调休补班日（升序 `YYYY-MM-DD`）。 */
function listMakeupWorkdays(year: number): string[] {
  const out: string[] = [];
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const startMs = Date.parse(`${start}T00:00:00Z`);
  const endMs = Date.parse(`${end}T00:00:00Z`);
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    const date = new Date(ms).toISOString().slice(0, 10);
    if (dayKind(date) === 'makeup_workday') out.push(date);
  }
  return out;
}

// ---------------------------------------------------------------------------
// lunar_convert / lunar_info
// ---------------------------------------------------------------------------

export interface LunarConvertArgs {
  /** 公历日（`YYYY-MM-DD`）→ 农历。 */
  date?: string;
  /** 农历年（1900–2100）+ lunar_month + lunar_day (+ is_leap) → 公历。 */
  lunar_year?: number;
  lunar_month?: number;
  lunar_day?: number;
  is_leap?: boolean;
}

function parseDateParts(date: string): { year: number; month: number; day: number } | null {
  const m = DATE_RE.exec(date.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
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

export function runLunarConvertTool(args: LunarConvertArgs, _ctx: CalendarToolContext): CalendarToolResult {
  const date = typeof args.date === 'string' ? args.date.trim() : '';
  if (date) {
    const parts = parseDateParts(date);
    if (!parts) {
      return { ok: false, error: `date 需为合法 YYYY-MM-DD，收到 ${date}`, summary: `lunar_convert 失败：date 非法（${date}）` };
    }
    const lunar = solarToLunar(parts.year, parts.month, parts.day);
    if (!lunar) {
      return {
        ok: false,
        error: `农历数据覆盖 ${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX} 年，${date} 超出范围`,
        summary: `lunar_convert 失败：${date} 超出农历数据范围（${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}）`,
      };
    }
    const festivals = lunarFestivalsOn(lunar.lunarMonth, lunar.lunarDay, lunar.lunarYear);
    const label = `农历${lunarMonthLabel(lunar.lunarMonth, lunar.isLeap)}${lunarDayLabel(lunar.lunarDay)}`;
    const data = {
      solar: { date, weekday: weekdayLabel(date) },
      lunar: {
        year: lunar.lunarYear,
        month: lunar.lunarMonth,
        day: lunar.lunarDay,
        is_leap: lunar.isLeap,
        month_label: lunarMonthLabel(lunar.lunarMonth, lunar.isLeap),
        day_label: lunarDayLabel(lunar.lunarDay),
        label,
      },
      leap_month_of_lunar_year: lunarLeapMonth(lunar.lunarYear),
      festivals,
      data_range: `${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}`,
    };
    return {
      ok: true,
      data,
      summary: `${date}（${weekdayLabel(date)}）= ${label}${festivals.length > 0 ? `（${festivals.join('、')}）` : ''}；该农历年闰月：${
        lunarLeapMonth(lunar.lunarYear) || '无'
      }`,
    };
  }

  const lunarYear = Math.round(Number(args.lunar_year));
  const lunarMonth = Math.round(Number(args.lunar_month));
  const lunarDay = Math.round(Number(args.lunar_day));
  if (!Number.isFinite(lunarYear) || !Number.isFinite(lunarMonth) || !Number.isFinite(lunarDay)) {
    return {
      ok: false,
      error: '需要 date（公历 YYYY-MM-DD）或 lunar_year + lunar_month + lunar_day（农历）',
      summary: 'lunar_convert 失败：缺少 date 或农历年月日',
    };
  }
  if (lunarYear < LUNAR_YEAR_MIN || lunarYear > LUNAR_YEAR_MAX) {
    return {
      ok: false,
      error: `农历年 ${lunarYear} 超出数据范围（${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}）`,
      summary: `lunar_convert 失败：农历年 ${lunarYear} 超出数据范围（${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}）`,
    };
  }
  const isLeap = args.is_leap === true;
  if (isLeap && lunarLeapMonth(lunarYear) !== lunarMonth) {
    return {
      ok: false,
      error: `农历 ${lunarYear} 年闰月是 ${lunarLeapMonth(lunarYear) || '（无闰月）'}，不是 ${lunarMonth} 月`,
      summary: `lunar_convert 失败：农历 ${lunarYear} 年没有闰${lunarMonth}月（当年闰月：${lunarLeapMonth(lunarYear) || '无'}）`,
    };
  }
  const solar = lunarToSolar(lunarYear, lunarMonth, lunarDay, isLeap);
  if (!solar) {
    const days = lunarMonthDays(lunarYear, lunarMonth);
    return {
      ok: false,
      error: `农历 ${lunarYear} 年${lunarMonthLabel(lunarMonth, isLeap)}没有 ${lunarDay} 日（该月 ${days} 天）`,
      summary: `lunar_convert 失败：农历 ${lunarYear} 年${lunarMonthLabel(lunarMonth, isLeap)}只有 ${days} 天，没有第 ${lunarDay} 日`,
    };
  }
  const dateStr = `${solar.year}-${pad2(solar.month)}-${pad2(solar.day)}`;
  const festivals = lunarFestivalsOn(lunarMonth, lunarDay, lunarYear);
  const label = `农历${lunarMonthLabel(lunarMonth, isLeap)}${lunarDayLabel(lunarDay)}`;
  const data = {
    lunar: {
      year: lunarYear,
      month: lunarMonth,
      day: lunarDay,
      is_leap: isLeap,
      label,
    },
    solar: { date: dateStr, weekday: weekdayLabel(dateStr) },
    festivals,
    data_range: `${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}`,
  };
  return {
    ok: true,
    data,
    summary: `${label}（农历 ${lunarYear} 年）= 公历 ${dateStr}（${weekdayLabel(dateStr)}）${
      festivals.length > 0 ? `，${festivals.join('、')}` : ''
    }`,
  };
}

export interface LunarInfoArgs {
  /** 指定公历日；缺省 = 今天（按 ctx.now + 时区）。 */
  date?: string;
  /** 指定农历年（看当年闰月与各月天数）；缺省 = 今天所在农历年。 */
  year?: number;
}

export function runLunarInfoTool(args: LunarInfoArgs, ctx: CalendarToolContext): CalendarToolResult {
  const today = localDateStr(ctx.now, ctx.tzOffsetMinutes);
  const date = typeof args.date === 'string' && args.date.trim() ? args.date.trim() : today;
  const parts = parseDateParts(date);
  if (!parts) {
    return { ok: false, error: `date 需为合法 YYYY-MM-DD，收到 ${date}`, summary: `lunar_info 失败：date 非法（${date}）` };
  }
  const lunar = solarToLunar(parts.year, parts.month, parts.day);
  if (!lunar) {
    return {
      ok: false,
      error: `农历数据覆盖 ${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX} 年，${date} 超出范围`,
      summary: `lunar_info 失败：${date} 超出农历数据范围（${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}）`,
    };
  }
  const lunarYear = Number.isFinite(Number(args.year)) ? Math.round(Number(args.year)) : lunar.lunarYear;
  if (lunarYear < LUNAR_YEAR_MIN || lunarYear > LUNAR_YEAR_MAX) {
    return {
      ok: false,
      error: `农历年 ${lunarYear} 超出数据范围（${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}）`,
      summary: `lunar_info 失败：农历年 ${lunarYear} 超出数据范围`,
    };
  }
  const leapMonth = lunarLeapMonth(lunarYear);
  const festivals = lunarFestivalsOn(lunar.lunarMonth, lunar.lunarDay, lunar.lunarYear);
  const label = `农历${lunarMonthLabel(lunar.lunarMonth, lunar.isLeap)}${lunarDayLabel(lunar.lunarDay)}`;
  const data = {
    date,
    weekday: weekdayLabel(date),
    lunar: {
      year: lunar.lunarYear,
      month: lunar.lunarMonth,
      day: lunar.lunarDay,
      is_leap: lunar.isLeap,
      label,
    },
    leap_month_of_lunar_year: leapMonth,
    festivals,
    lunar_year_info: {
      lunar_year: lunarYear,
      leap_month: leapMonth,
      months: Array.from({ length: 12 }, (_, i) => ({
        month: i + 1,
        days: lunarMonthDays(lunarYear, i + 1),
      })),
    },
    data_range: `${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}`,
  };
  return {
    ok: true,
    data,
    summary: `${date === today ? '今天（' + date + '）是' : date + ' 是'} ${label}${
      festivals.length > 0 ? `（${festivals.join('、')}）` : ''
    }；农历 ${lunarYear} 年闰月：${leapMonth || '无'}`,
  };
}

// ---------------------------------------------------------------------------
// recurrence_next（含最小自然语言规则解析）
// ---------------------------------------------------------------------------

const CN_WEEKDAY: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const CN_MONTHS: Record<string, number> = {
  正: 1, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 冬: 11, 十一: 11, 腊: 12, 十二: 12,
};

const CN_DAYS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

const HOLIDAY_NAME_ALIASES: ReadonlyArray<{ pattern: RegExp; name: string }> = [
  { pattern: /元旦/, name: '元旦' },
  { pattern: /春节|过年/, name: '春节' },
  { pattern: /清明/, name: '清明' },
  { pattern: /劳动节|五一/, name: '劳动节' },
  { pattern: /端午/, name: '端午' },
  { pattern: /中秋/, name: '中秋' },
  { pattern: /国庆/, name: '国庆节' },
];

function toAsciiDigits(text: string): string {
  return text.replace(/[０-９]/g, (ch) => String(ch.charCodeAt(0) - 0xff10));
}

function parseLunarDay(raw: string): number | null {
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return n >= 1 && n <= 30 ? n : null;
  }
  if (raw === '初十') return 10;
  if (raw === '二十') return 20;
  if (raw === '三十') return 30;
  const m = /^(初|十|廿|卅)([一二三四五六七八九十])?$/.exec(raw);
  if (!m) return CN_DAYS[raw] ?? null;
  const head = m[1];
  const tail = m[2] ? (CN_DAYS[m[2]] ?? null) : null;
  if (head === '初') return tail;
  if (head === '十') return tail === null ? 10 : 10 + tail;
  if (head === '廿') return tail === null ? 20 : 20 + tail;
  if (head === '卅') return tail === null ? 30 : 30 + tail;
  return null;
}

/**
 * 最小自然语言规则解析（确定性、可测试）：把常见的口语循环规则片段解析成
 * `RecurrenceRule`。**只覆盖常见句式**；解析不出来返回 null（由模型改传结构化
 * `rule` 对象——`recurrence_next` 的 `rule` 参数永远是首选）。
 *
 * 支持：每天 / 每 N 天 / 每个工作日 / 每周X / 每月X号 / 每年 M 月 D 日 /
 * 农历 M 月 D 日 / 农历每月(初一|十五) / 法定假期(前|后)N天 / 假期当天，
 * 以及过滤词「周末不算」「落在法定假日内也算」「只要工作日」「调休不算」与钟点。
 */
export function parseRecurrenceText(text: string): RecurrenceRule | null {
  const raw = toAsciiDigits((text ?? '').trim());
  if (!raw) return null;
  const partial: Record<string, unknown> = {};

  // 钟点
  const colon = /(\d{1,2})\s*[:：]\s*(\d{2})/.exec(raw);
  const point = /(\d{1,2})\s*点\s*(半|\d{1,2}\s*分?)?/.exec(raw);
  if (colon) {
    partial.time = { hour: Number(colon[1]), minute: Number(colon[2]) };
  } else if (point) {
    const tail = (point[2] ?? '').trim();
    const minute = tail === '半' ? 30 : tail ? Number(tail.replace(/分$/, '')) || 0 : 0;
    partial.time = { hour: Number(point[1]), minute };
  }

  // 过滤词（可先收集，按最终 freq 决定是否生效）
  const dayFilter: Record<string, boolean> = {};
  if (/周末(不算|除外|跳过|不计)|跳过周末/.test(raw)) dayFilter.skipWeekend = true;
  if (/包含节假日|落在法定节假日|节假日内的周末|周末.{0,6}节假日.{0,4}算/.test(raw)) {
    dayFilter.keepIfLegalHoliday = true;
  }
  if (/只要工作日|仅工作日/.test(raw)) dayFilter.workdayOnly = true;
  if (/调休.{0,4}(不算|除外|不计)/.test(raw)) dayFilter.skipMakeupWorkday = true;

  // 节假日锚点（「法定假期前2天」「国庆假后3个工作日」「假期当天」…）
  const holidayNameHit = HOLIDAY_NAME_ALIASES.some((alias) => alias.pattern.test(raw));
  const holidayHint =
    /(法定)?(节假日|假期|放假)/.test(raw) ||
    (holidayNameHit && /(前|后|当天)/.test(raw) && /假|节/.test(raw));
  if (holidayHint) {
    const anchorText = /假(期|日)?(前|后|当天)|节假日(前|后|当天)|节(前|后|当天)/.exec(raw);
    const dir = /前/.test(anchorText?.[0] ?? raw) ? 'before' : /后/.test(anchorText?.[0] ?? raw) ? 'after' : 'on';
    const offsetMatch = /(前|后)\s*(\d{1,2})\s*(个工作日|工作日|天)/.exec(raw);
    partial.freq = 'holiday';
    partial.holidayAnchor = /当天/.test(raw) ? 'on' : dir;
    partial.offsetDays = offsetMatch ? Number(offsetMatch[2]) : 0;
    partial.offsetUnit = offsetMatch && /工作日/.test(offsetMatch[3]) ? 'workday' : 'day';
    const names: string[] = [];
    for (const alias of HOLIDAY_NAME_ALIASES) {
      if (alias.pattern.test(raw)) names.push(alias.name);
    }
    partial.holidayNames = names.length > 0 ? names : null;
    if (Object.keys(dayFilter).length > 0) partial.dayFilter = dayFilter;
    const rule = normalizeRecurrenceRule(partial);
    return rule;
  }

  // 农历
  const lunarMonthly = /农历\s*每(个)?月/.exec(raw);
  const lunarMatch = /农历\s*([正一二三四五六七八九十冬腊]{1,2})月\s*(初?[一二三四五六七八九十廿卅\d]{1,3}日?)/.exec(raw);
  if (lunarMonthly) {
    const dayMatch = /(初?[一二三四五六七八九十廿卅\d]{1,3}日?)/.exec(raw.slice(lunarMonthly.index + lunarMonthly[0].length));
    const day = dayMatch ? parseLunarDay(dayMatch[1].replace(/日$/, '')) : null;
    if (day === null) return null;
    partial.freq = 'lunar';
    partial.lunarDay = day;
    return normalizeRecurrenceRule(partial);
  }
  if (/农历/.test(raw) && lunarMatch) {
    const month = CN_MONTHS[lunarMatch[1]] ?? Number(lunarMatch[1]);
    const day = parseLunarDay(lunarMatch[2].replace(/日$/, ''));
    if (!month || day === null) return null;
    partial.freq = 'lunar';
    partial.lunarMonth = month;
    partial.lunarDay = day;
    partial.lunarLeap = /闰月.{0,4}(也|同样)?算/.test(raw) ? 'keep' : 'skip';
    return normalizeRecurrenceRule(partial);
  }

  // 每个工作日
  if (/每个?工作日/.test(raw)) {
    partial.freq = 'workday';
    if (Object.keys(dayFilter).length > 0 && dayFilter.workdayOnly) partial.dayFilter = { workdayOnly: true };
    return normalizeRecurrenceRule(partial);
  }

  // 每周X
  const weekly =
    /每(?:周|星期|礼拜)([一二三四五六日天](?:[、,，和及]?(?:周|星期|礼拜)?[一二三四五六日天])*)/.exec(raw);
  if (weekly) {
    const days = [...weekly[1]]
      .map((ch) => CN_WEEKDAY[ch])
      .filter((n): n is number => typeof n === 'number');
    if (days.length > 0) {
      partial.freq = 'weekly';
      partial.byWeekday = [...new Set(days)];
      return normalizeRecurrenceRule(partial);
    }
  }

  // 每月X号
  const monthly = /每月\s*(\d{1,2})\s*[日号]/.exec(raw);
  if (monthly) {
    partial.freq = 'monthly';
    partial.byMonthDay = [Number(monthly[1])];
    return normalizeRecurrenceRule(partial);
  }

  // 每年 M 月 D 日（阳历）
  const yearly = /每(年|年一度)?\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/.exec(raw);
  if (yearly) {
    partial.freq = 'yearly';
    partial.byMonth = Number(yearly[2]);
    partial.byMonthDay = [Number(yearly[3])];
    return normalizeRecurrenceRule(partial);
  }

  // 每 N 天 / 每天
  const dailyInterval = /每\s*(\d{1,2})\s*天/.exec(raw);
  if (dailyInterval) {
    partial.freq = 'daily';
    partial.interval = Number(dailyInterval[1]);
    return normalizeRecurrenceRule(partial);
  }
  if (/每天|每日/.test(raw)) {
    partial.freq = 'daily';
    return normalizeRecurrenceRule(partial);
  }
  return null;
}

export interface RecurrenceNextArgs {
  /** 结构化规则（首选；形状同 todo/event 的 payload.recurrence_rule）。 */
  rule?: unknown;
  /** 自然语言规则（兜底；能解析常见句式，解析不出会报错要求改用 rule）。 */
  text?: string;
  /** 未来几次（1–10，默认 3）。 */
  count?: number;
  /** 现在时刻（ISO 8601；缺省 = 服务/客户端当前时间）。 */
  now?: string;
}

export function runRecurrenceNextTool(args: RecurrenceNextArgs, ctx: CalendarToolContext): CalendarToolResult {
  let rule = normalizeRecurrenceRule(args.rule);
  let parsedFrom: 'rule' | 'text' = 'rule';
  if (!rule && typeof args.text === 'string' && args.text.trim()) {
    rule = parseRecurrenceText(args.text);
    parsedFrom = 'text';
  }
  if (!rule) {
    return {
      ok: false,
      error: '需要合法结构化 rule（freq/holidayAnchor/offsetDays/dayFilter/time…），或可解析的自然语言 text',
      summary: 'recurrence_next 失败：规则缺失或无法解析（请改传结构化 recurrence_rule）',
    };
  }
  const nowRaw = typeof args.now === 'string' ? args.now.trim() : '';
  const now = nowRaw && !Number.isNaN(Date.parse(nowRaw)) ? new Date(nowRaw) : ctx.now;
  const countRaw = Number(args.count);
  const count = Number.isFinite(countRaw) ? Math.min(10, Math.max(1, Math.round(countRaw))) : 3;

  const occurrences: RecurrenceOccurrence[] = nextOccurrences(rule, {
    now,
    tzOffsetMinutes: ctx.tzOffsetMinutes,
    limit: count,
  });
  const warning = recurrenceDataWarning(rule, now, ctx.tzOffsetMinutes);
  const text = describeRecurrenceRule(rule);
  const data: Record<string, unknown> = {
    rule,
    parsed_from: parsedFrom,
    rule_text: text,
    now: now.toISOString(),
    occurrences: occurrences.map((o) => ({
      at: o.at,
      date: o.date,
      label: o.label,
      ...(o.segment ? { holiday_segment: o.segment } : {}),
    })),
    warning,
    data_range: {
      holiday: `${HOLIDAY_COVERAGE.minYear}–${HOLIDAY_COVERAGE.maxYear}`,
      lunar: `${LUNAR_YEAR_MIN}–${LUNAR_YEAR_MAX}`,
    },
  };
  const list = occurrences
    .map((o) => `${o.at.slice(0, 16).replace('T', ' ')} ${o.label}`)
    .join('；');
  const summary =
    occurrences.length > 0
      ? `规则「${text}」未来 ${occurrences.length} 次：${list}${warning ? `（注意：${warning}）` : ''}`
      : `规则「${text}」暂时算不出下一次触发：${warning ?? '无可用触发日（可能已过 endsAt 或数据未覆盖）'}`;
  return { ok: true, data, summary };
}

// ---------------------------------------------------------------------------
// 统一分发（agent orchestrator 用）
// ---------------------------------------------------------------------------

/** 执行一个日历类工具；name 不是日历工具 → null（调用方走自己的分支）。 */
export function runCalendarTool(
  name: string,
  args: Record<string, unknown>,
  ctx: CalendarToolContext
): CalendarToolResult | null {
  switch (name) {
    case 'holiday_calendar': {
      const date = typeof args.date === 'string' ? args.date : undefined;
      const year = args.year !== undefined && args.year !== null ? Number(args.year) : undefined;
      return runHolidayCalendarTool({ ...(date ? { date } : {}), ...(year !== undefined ? { year } : {}) }, ctx);
    }
    case 'lunar_convert': {
      return runLunarConvertTool(
        {
          ...(typeof args.date === 'string' ? { date: args.date } : {}),
          ...(args.lunar_year !== undefined ? { lunar_year: Number(args.lunar_year) } : {}),
          ...(args.lunar_month !== undefined ? { lunar_month: Number(args.lunar_month) } : {}),
          ...(args.lunar_day !== undefined ? { lunar_day: Number(args.lunar_day) } : {}),
          ...(args.is_leap === true ? { is_leap: true } : {}),
        },
        ctx
      );
    }
    case 'lunar_info': {
      return runLunarInfoTool(
        {
          ...(typeof args.date === 'string' ? { date: args.date } : {}),
          ...(args.year !== undefined && args.year !== null ? { year: Number(args.year) } : {}),
        },
        ctx
      );
    }
    case 'recurrence_next': {
      return runRecurrenceNextTool(
        {
          ...(args.rule !== undefined ? { rule: args.rule } : {}),
          ...(typeof args.text === 'string' ? { text: args.text } : {}),
          ...(args.count !== undefined ? { count: Number(args.count) } : {}),
          ...(typeof args.now === 'string' ? { now: args.now } : {}),
        },
        ctx
      );
    }
    default:
      return null;
  }
}
