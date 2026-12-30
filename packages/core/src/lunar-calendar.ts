/**
 * 农历（中国阴历）纯函数内核：公历 ⇄ 农历互转，1900–2100。
 *
 * 为什么自己写而不是引库：`AGENTS.md` 零新依赖铁律 + ADR-023 决策（数据源方案 A）。
 * 常规候选 `lunar-javascript` 是 438KB 单文件 CJS（含八字/宜忌大表，不可 tree-shake），
 * 本项目只需要「某天是农历几月几日」和「某个农历月日对应公历哪天」两个能力。
 *
 * 数据来源：`solarlunar@3.1.0`（ISC）的 `lunarInfo` 压缩表（1900–2100 每年一条
 * 16 进制记录：闰月月份 + 12 个月大小 + 闰月大小），该表是公开通行的农历压缩表；
 * 转换算法由本文件自行实现（用「绝对天数」计算，不碰时区 / DST）。
 * 出处与许可见 `src/data/README.md`。
 *
 * 纯函数：无 DOM、无 `Date.now()` 默认、零运行时依赖。
 */

/** 农历表覆盖的年份范围（含端点）。 */
export const LUNAR_YEAR_MIN = 1900;
export const LUNAR_YEAR_MAX = 2100;

const DAY_MS = 86_400_000;

/**
 * 农历年表（1900–2100）：每年一条记录。
 * bit 0–3：闰月月份（0 = 无闰月）；bit 4–15：十二个月大小（1 = 30 天，0 = 29 天，
 * 从正月到腊月依次为 bit 15 → bit 4）；bit 16：闰月大小（1 = 30 天）。
 */
const LUNAR_INFO: readonly number[] = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x092e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a4d0, 0x0d150, 0x0f252,
  0x0d520,
];

function dayNumber(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}
/** 1900 年农历正月初一 = 公历 1900-01-31（绝对天数基准）。 */
const BASE_DAY = dayNumber(1900, 1, 31);

export interface SolarDate {
  year: number;
  month: number;
  day: number;
}

export interface LunarDate {
  /** 农历年（以正月初一为界，不是立春）。 */
  lunarYear: number;
  /** 农历月 1–12。 */
  lunarMonth: number;
  /** 农历日 1–30。 */
  lunarDay: number;
  /** 该月是否为闰月。 */
  isLeap: boolean;
}

function yearInfo(year: number): number | null {
  if (year < LUNAR_YEAR_MIN || year > LUNAR_YEAR_MAX) return null;
  return LUNAR_INFO[year - LUNAR_YEAR_MIN] ?? null;
}

/** 农历 year 年闰哪个月（0 = 无闰月）。 */
export function lunarLeapMonth(year: number): number {
  const info = yearInfo(year);
  return info === null ? 0 : info & 0xf;
}

/** 农历 year 年闰月的天数（无闰月 = 0）。 */
export function lunarLeapDays(year: number): number {
  const info = yearInfo(year);
  if (info === null) return 0;
  if ((info & 0xf) === 0) return 0;
  return info & 0x10000 ? 30 : 29;
}

/** 农历 year 年普通月 month（1–12）的天数。 */
export function lunarMonthDays(year: number, month: number): number {
  const info = yearInfo(year);
  if (info === null || month < 1 || month > 12) return 0;
  return info & (0x10000 >> month) ? 30 : 29;
}

/** 农历 year 年全年天数（含闰月）。 */
export function lunarYearDays(year: number): number {
  const info = yearInfo(year);
  if (info === null) return 0;
  let sum = 0;
  for (let m = 1; m <= 12; m += 1) sum += lunarMonthDays(year, m);
  return sum + lunarLeapDays(year);
}

export interface LunarMonthEntry {
  month: number;
  isLeap: boolean;
  days: number;
}

/** 农历 year 年的月份序列（正月→腊月，闰月紧随同名月之后）。 */
export function lunarMonthsOfYear(year: number): LunarMonthEntry[] {
  const out: LunarMonthEntry[] = [];
  const leap = lunarLeapMonth(year);
  for (let m = 1; m <= 12; m += 1) {
    out.push({ month: m, isLeap: false, days: lunarMonthDays(year, m) });
    if (leap === m) out.push({ month: m, isLeap: true, days: lunarLeapDays(year) });
  }
  return out;
}

/** 公历 → 农历；超出 1900-01-31 … 2100-12-31 范围返回 null。 */
export function solarToLunar(year: number, month: number, day: number): LunarDate | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  const dn = dayNumber(year, month, day);
  let offset = dn - BASE_DAY;
  if (offset < 0) return null;
  let lunarYear = LUNAR_YEAR_MIN;
  while (lunarYear <= LUNAR_YEAR_MAX) {
    const days = lunarYearDays(lunarYear);
    if (offset < days) break;
    offset -= days;
    lunarYear += 1;
  }
  if (lunarYear > LUNAR_YEAR_MAX) return null;
  const months = lunarMonthsOfYear(lunarYear);
  for (const entry of months) {
    if (offset < entry.days) {
      return {
        lunarYear,
        lunarMonth: entry.month,
        lunarDay: offset + 1,
        isLeap: entry.isLeap,
      };
    }
    offset -= entry.days;
  }
  return null;
}

/**
 * 农历 → 公历。`isLeap` 为真表示取闰月；该年无此闰月或该月无此日 → null。
 */
export function lunarToSolar(
  lunarYear: number,
  lunarMonth: number,
  lunarDay: number,
  isLeap = false
): SolarDate | null {
  if (lunarYear < LUNAR_YEAR_MIN || lunarYear > LUNAR_YEAR_MAX) return null;
  if (lunarMonth < 1 || lunarMonth > 12) return null;
  if (lunarDay < 1 || lunarDay > 30) return null;
  const months = lunarMonthsOfYear(lunarYear);
  const index = months.findIndex((e) => e.month === lunarMonth && e.isLeap === isLeap);
  if (index < 0) return null;
  const entry = months[index]!;
  if (lunarDay > entry.days) return null;
  let offset = 0;
  for (let y = LUNAR_YEAR_MIN; y < lunarYear; y += 1) offset += lunarYearDays(y);
  for (let i = 0; i < index; i += 1) offset += months[i]!.days;
  offset += lunarDay - 1;
  const date = new Date((BASE_DAY + offset) * DAY_MS);
  if (Number.isNaN(date.getTime())) return null;
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

const CN_MONTHS = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const CN_DIGITS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];

/** 「正月」/「闰六月」/「腊月」 */
export function lunarMonthLabel(month: number, isLeap = false): string {
  const name = CN_MONTHS[month - 1] ?? `${month}`;
  return `${isLeap ? '闰' : ''}${name}月`;
}

/** 「初一」…「三十」 */
export function lunarDayLabel(day: number): string {
  if (day <= 0) return '';
  if (day <= 10) return day === 10 ? '初十' : `初${CN_DIGITS[day]}`;
  if (day < 20) return `十${CN_DIGITS[day - 10]}`;
  if (day === 20) return '二十';
  if (day < 30) return `廿${CN_DIGITS[day - 20]}`;
  if (day === 30) return '三十';
  return `${day}`;
}

/** 「农历八月十五」（`isLeap` = 闰月时前缀「闰」）。 */
export function lunarDateLabel(month: number, day: number, isLeap = false): string {
  return `农历${lunarMonthLabel(month, isLeap)}${lunarDayLabel(day)}`;
}
