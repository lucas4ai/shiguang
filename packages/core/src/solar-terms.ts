/**
 * 二十四节气（纯函数、零依赖、离线内置）。
 *
 * 为什么放这里：Item 104 日历视图要在每个日期格显示节气；仓库只有农历
 * （`lunar-calendar.ts`）与法定节假日（`holiday-calendar.ts`），没有节气能力。
 * 遵循 `AGENTS.md` 零新依赖铁律，用 Meeus 太阳视黄经低精度公式（误差约
 * ±0.01°，折合时间 < 20 分钟）判定「某天是否跨过 15° 的黄经整倍数」。
 *
 * 口径与节假日一致：节气是**按北京时间（UTC+8）的日历日**概念，与用户时区无关。
 * 二十四节气对应太阳视黄经：
 *   315° 立春 · 330° 雨水 · 345° 惊蛰 ·   0° 春分 ·  15° 清明 ·  30° 谷雨
 *   45° 立夏 ·  60° 小满 ·  75° 芒种 ·  90° 夏至 · 105° 小暑 · 120° 大暑
 *  135° 立秋 · 150° 处暑 · 165° 白露 · 180° 秋分 · 195° 寒露 · 210° 霜降
 *  225° 立冬 · 240° 小雪 · 255° 大雪 · 270° 冬至 · 285° 小寒 · 300° 大寒
 */

/** 太阳视黄经整 15° → 节气名（键为 0–345）。 */
export const SOLAR_TERM_NAMES: Readonly<Record<number, string>> = {
  315: '立春',
  330: '雨水',
  345: '惊蛰',
  0: '春分',
  15: '清明',
  30: '谷雨',
  45: '立夏',
  60: '小满',
  75: '芒种',
  90: '夏至',
  105: '小暑',
  120: '大暑',
  135: '立秋',
  150: '处暑',
  165: '白露',
  180: '秋分',
  195: '寒露',
  210: '霜降',
  225: '立冬',
  240: '小雪',
  255: '大雪',
  270: '冬至',
  285: '小寒',
  300: '大寒',
};

const DEG = Math.PI / 180;
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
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

/** 公历时刻（UTC 毫秒）→ 儒略日。 */
function julianDayFromMs(ms: number): number {
  return ms / DAY_MS + 2440587.5;
}

/** 太阳视黄经（度，0–360）。Meeus《Astronomical Algorithms》低精度公式。 */
export function sunApparentLongitude(jd: number): number {
  const t = (jd - 2451545.0) / 36525;
  const l0 = 280.46646 + 36000.76983 * t + 0.0003032 * t * t;
  const m = (357.52911 + 35999.05029 * t - 0.0001537 * t * t) * DEG;
  const c =
    (1.914602 - 0.004817 * t - 0.000014 * t * t) * Math.sin(m) +
    (0.019993 - 0.000101 * t) * Math.sin(2 * m) +
    0.000289 * Math.sin(3 * m);
  const trueLongitude = l0 + c;
  const omega = (125.04 - 1934.136 * t) * DEG;
  const lambda = trueLongitude - 0.00569 - 0.00478 * Math.sin(omega);
  return ((lambda % 360) + 360) % 360;
}

function solarTermOnDayNumber(year: number, month: number, day: number): string | null {
  // 北京时间当日 00:00 = UTC 前一日 16:00。
  const startMs = Date.UTC(year, month - 1, day) - BEIJING_OFFSET_MS;
  const lonStart = sunApparentLongitude(julianDayFromMs(startMs));
  const lonEndRaw = sunApparentLongitude(julianDayFromMs(startMs + DAY_MS));
  const lonEnd = lonEndRaw < lonStart ? lonEndRaw + 360 : lonEndRaw;
  const kStart = Math.floor(lonStart / 15);
  const kEnd = Math.floor(lonEnd / 15);
  if (kEnd - kStart < 1) return null;
  const boundary = (((kStart + 1) * 15) % 360 + 360) % 360;
  return SOLAR_TERM_NAMES[boundary] ?? null;
}

/** 某日历日（`YYYY-MM-DD`，北京时间口径）的节气名；当天无节气 / 非法日期 → null。 */
export function solarTermOn(dateKey: string): string | null {
  const parts = parseDateKey(dateKey);
  if (!parts) return null;
  return solarTermOnDayNumber(parts.year, parts.month, parts.day);
}

export interface SolarTermDate {
  /** `YYYY-MM-DD`（北京时间日历日）。 */
  date: string;
  /** 节气名。 */
  name: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 某公历年内的全部 24 个节气（按日期升序；纯函数，供测试 / 数据校验）。 */
export function solarTermsOfYear(year: number): SolarTermDate[] {
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return [];
  const out: SolarTermDate[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    for (let day = 1; day <= daysInMonth; day += 1) {
      const name = solarTermOnDayNumber(year, month, day);
      if (name) out.push({ date: `${year}-${pad2(month)}-${pad2(day)}`, name });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
