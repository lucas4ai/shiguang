/**
 * 日历日期格信息（纯函数）：农历日 / 初一显示月名 / 农历节日 / 二十四节气 /
 * 公历节日 / 中国大陆法定节假日与调休补班标记。
 *
 * 全部复用仓库既有能力，不重复造轮子：
 * - 农历：`lunar-calendar.ts`（`solarToLunar` / `lunarDayLabel` / `lunarMonthLabel`）；
 * - 农历节日：`calendar-tools.ts` 的 `lunarFestivalsOn`（春节 / 元宵 / 端午 / 中秋 / 除夕…）；
 * - 节气：`solar-terms.ts`（本文档新增的纯函数）；
 * - 法定节假日 / 调休：`holiday-calendar.ts`（`dayKind` / `segmentAt`，2004–2027）。
 *
 * 展示优先级（`primaryLabel`）：法定节假日名 > 农历节日 > 节气 > 公历节日 > 农历日/月名。
 * 年份超出内置节假日数据范围时 `dayKind === null`，不猜测、不标休/班。
 */
import { dayKind, segmentAt, weekdayOf, type DayKind } from './holiday-calendar';
import { lunarDayLabel, lunarMonthLabel, solarToLunar } from './lunar-calendar';
import { lunarFestivalsOn } from './calendar-tools';
import { solarTermOn } from './solar-terms';

/** 公历固定节日（月-日 → 名）；与法定节假日同名时由节假日名优先（如 元旦 / 劳动节 / 国庆节）。 */
const GREGORIAN_FESTIVALS: Readonly<Record<string, string>> = {
  '01-01': '元旦',
  '02-14': '情人节',
  '03-08': '妇女节',
  '03-12': '植树节',
  '04-01': '愚人节',
  '05-01': '劳动节',
  '05-04': '青年节',
  '06-01': '儿童节',
  '07-01': '建党节',
  '08-01': '建军节',
  '09-10': '教师节',
  '10-01': '国庆节',
  '10-31': '万圣节',
  '12-24': '平安夜',
  '12-25': '圣诞节',
};

const WEEKDAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

/** 某公历月日的固定节日名；没有 → null。 */
export function gregorianFestivalOn(month: number, day: number): string | null {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const key = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return GREGORIAN_FESTIVALS[key] ?? null;
}

export type CalendarDayTone = 'holiday' | 'festival' | 'solar-term' | 'lunar';

export interface CalendarDayLunarInfo {
  lunarYear: number;
  lunarMonth: number;
  lunarDay: number;
  isLeap: boolean;
  /** 「冬月」/「闰六月」 */
  monthLabel: string;
  /** 「二十」/「初一」 */
  dayLabel: string;
  /** 日格内简写：初一显示月名，其余显示日名。 */
  shortLabel: string;
  /** 农历节日（非闰月才命中）。 */
  festival: string | null;
}

export interface CalendarDayInfo {
  /** `YYYY-MM-DD` */
  date: string;
  weekday: number | null;
  weekdayLabel: string;
  lunar: CalendarDayLunarInfo | null;
  solarTerm: string | null;
  gregorianFestival: string | null;
  /** 法定节假日名（仅 `dayKind === 'legal_holiday'` 时有值）。 */
  holidayName: string | null;
  dayKind: DayKind | null;
  /** 「休」法定节假日 / 「班」调休补班；普通日 / 未覆盖年份 → null。 */
  dayOffBadge: '休' | '班' | null;
  /** 日期格第二行主标签（按优先级取一个非空值）。 */
  primaryLabel: string;
  primaryTone: CalendarDayTone;
  /** 完整说明（title / aria-label 用）。 */
  fullLabel: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const m = DATE_RE.exec((dateKey ?? '').trim());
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

function emptyInfo(date: string, parts: { year: number; month: number; day: number } | null): CalendarDayInfo {
  return {
    date,
    weekday: null,
    weekdayLabel: '',
    lunar: null,
    solarTerm: null,
    gregorianFestival: null,
    holidayName: null,
    dayKind: null,
    dayOffBadge: null,
    primaryLabel: '',
    primaryTone: 'lunar',
    fullLabel: parts ? `${parts.year}年${parts.month}月${parts.day}日` : date,
  };
}

/** 某个 `YYYY-MM-DD` 日历日的完整展示信息；非法日期返回空信息（不抛错）。 */
export function calendarDayInfo(dateKey: string): CalendarDayInfo {
  const parts = parseDateKey(dateKey);
  if (!parts) return emptyInfo(dateKey, null);
  const { year, month, day } = parts;
  const info = emptyInfo(dateKey, parts);

  const weekday = weekdayOf(dateKey);
  info.weekday = weekday;
  info.weekdayLabel = weekday === null ? '' : WEEKDAY_LABELS[weekday] ?? '';

  const lunarRaw = solarToLunar(year, month, day);
  let lunarFestival: string | null = null;
  if (lunarRaw) {
    const festivalNames = lunarRaw.isLeap
      ? []
      : lunarFestivalsOn(lunarRaw.lunarMonth, lunarRaw.lunarDay, lunarRaw.lunarYear);
    lunarFestival = festivalNames[0] ?? null;
    const monthLabel = lunarMonthLabel(lunarRaw.lunarMonth, lunarRaw.isLeap);
    const dayLabel = lunarDayLabel(lunarRaw.lunarDay);
    info.lunar = {
      lunarYear: lunarRaw.lunarYear,
      lunarMonth: lunarRaw.lunarMonth,
      lunarDay: lunarRaw.lunarDay,
      isLeap: lunarRaw.isLeap,
      monthLabel,
      dayLabel,
      shortLabel: lunarRaw.lunarDay === 1 ? monthLabel : dayLabel,
      festival: lunarFestival,
    };
  }

  info.solarTerm = solarTermOn(dateKey);
  info.gregorianFestival = gregorianFestivalOn(month, day);

  const kind = dayKind(dateKey);
  info.dayKind = kind;
  if (kind === 'legal_holiday') {
    info.holidayName = segmentAt(dateKey)?.name ?? '法定节假日';
    info.dayOffBadge = '休';
  } else if (kind === 'makeup_workday') {
    info.dayOffBadge = '班';
  }

  // 主标签优先级：法定节假日 > 农历节日 > 节气 > 公历节日 > 农历日/月名。
  if (info.holidayName) {
    info.primaryLabel = info.holidayName;
    info.primaryTone = 'holiday';
  } else if (lunarFestival) {
    info.primaryLabel = lunarFestival;
    info.primaryTone = 'festival';
  } else if (info.solarTerm) {
    info.primaryLabel = info.solarTerm;
    info.primaryTone = 'solar-term';
  } else if (info.gregorianFestival) {
    info.primaryLabel = info.gregorianFestival;
    info.primaryTone = 'festival';
  } else if (info.lunar) {
    info.primaryLabel = info.lunar.shortLabel;
    info.primaryTone = 'lunar';
  }

  const fullParts: string[] = [
    `${year}年${month}月${day}日`,
    info.weekdayLabel,
  ].filter(Boolean);
  if (info.lunar) {
    fullParts.push(
      `农历${info.lunar.monthLabel}${info.lunar.dayLabel}${lunarFestival ? `（${lunarFestival}）` : ''}`
    );
  }
  if (info.solarTerm && info.solarTerm !== info.primaryLabel) fullParts.push(`节气：${info.solarTerm}`);
  if (info.gregorianFestival && info.gregorianFestival !== info.primaryLabel) {
    fullParts.push(info.gregorianFestival);
  }
  if (info.holidayName) fullParts.push(`${info.holidayName}假期`);
  else if (kind === 'makeup_workday') fullParts.push('调休补班日');
  info.fullLabel = fullParts.join(' · ');

  return info;
}
