/**
 * Pure helpers shared by the calendar shell (`Calendar.tsx`) and its sources.
 * No React / DOM imports — everything here is unit-testable.
 */
import type { ShiguangObject } from '@shiguang/core';

export interface VisibleSlice {
  /** Items rendered as inline chips (≤ maxPerDay). */
  visible: ShiguangObject[];
  /** Count collapsed into the `+N` overflow row. */
  hidden: number;
}

/** Splits a day's items into inline chips and the `+N` overflow count. */
export function sliceVisibleItems(
  items: readonly ShiguangObject[],
  maxPerDay: number
): VisibleSlice {
  const limit = Math.max(0, maxPerDay);
  return {
    visible: items.slice(0, limit),
    hidden: Math.max(0, items.length - limit),
  };
}

/**
 * Item 104：日期格对象图标聚合（纯函数）。
 * 同一对象类型（`specUrn`）的当天条目合并为一组，组内保持输入顺序；
 * 组顺序按 `specOrder`（固定对象色板顺序），未知类型排在最后并保持首次出现顺序。
 */
export interface SpecEntryGroup<T> {
  specUrn: string;
  entries: T[];
}

export function groupEntriesBySpec<T extends { obj: ShiguangObject }>(
  entries: readonly T[],
  specOrder: readonly string[]
): SpecEntryGroup<T>[] {
  const orderIndex = new Map<string, number>();
  specOrder.forEach((spec, index) => orderIndex.set(spec, index));
  const buckets = new Map<string, T[]>();
  const firstSeen = new Map<string, number>();
  entries.forEach((entry, index) => {
    const specUrn = entry.obj.spec_urn;
    if (!buckets.has(specUrn)) {
      buckets.set(specUrn, []);
      firstSeen.set(specUrn, index);
    }
    buckets.get(specUrn)!.push(entry);
  });
  return Array.from(buckets.entries())
    .map(([specUrn, list]) => ({ specUrn, entries: list }))
    .sort((a, b) => {
      const ai = orderIndex.get(a.specUrn) ?? specOrder.length + (firstSeen.get(a.specUrn) ?? 0);
      const bi = orderIndex.get(b.specUrn) ?? specOrder.length + (firstSeen.get(b.specUrn) ?? 0);
      return ai - bi;
    });
}

export interface SpecGroupSlice<T> {
  /** 前 `maxGroups` 个类型组（格内直接显示图标）。 */
  visible: SpecEntryGroup<T>[];
  /** 溢出的类型组（折叠进 `+n`，悬浮可查看全部）。 */
  hiddenGroups: SpecEntryGroup<T>[];
  /** 折叠掉的对象类型数量（`+n` 的 n）。 */
  hiddenCount: number;
}

/** 日期格类型图标溢出策略：前 N 类图标 + `+n`（n = 被折叠的类型数）。 */
export function sliceSpecGroups<T>(
  groups: readonly SpecEntryGroup<T>[],
  maxGroups: number
): SpecGroupSlice<T> {
  const limit = Math.max(0, Math.floor(maxGroups));
  const visible = groups.slice(0, limit);
  const hiddenGroups = groups.slice(limit);
  return { visible, hiddenGroups, hiddenCount: hiddenGroups.length };
}

/**
 * 桌面日期格类型图标按钮宽 / 间距（≥1024 lg：Item 128 = 24 / 2px，旧 20；图标 16px；
 * <1024：16 / 0，见 CalendarCellGroups `max-lg:`）。
 */
export const CELL_TYPE_ICON_W = 24;
export const CELL_TYPE_ICON_W_COMPACT = 16;
export const CELL_TYPE_ICON_GAP = 2;
export const CELL_TYPE_ICON_GAP_COMPACT = 0;

/**
 * Item 125（方案 A 让位收缩）：按日期格**可用内容宽度**收纳对象类型图标（不换行、不裁切）。
 * - 优先显示尽可能多的类型图标，剩余折叠为 1 个 `+` 溢出按钮（当日全部入口）；
 * - 空间只够 1 个图标槽位时保留 `+`（当日全部入口，比只显示第 1 类更实用）；
 * - `budgetPx < iconPx`（连 1 个图标都放不下）→ 空切片（调用方不渲染图标行内容，避免裁切）。
 */
export function sliceSpecGroupsByWidth<T>(
  groups: readonly SpecEntryGroup<T>[],
  budgetPx: number,
  iconPx: number = CELL_TYPE_ICON_W,
  gapPx: number = CELL_TYPE_ICON_GAP
): SpecGroupSlice<T> {
  if (groups.length === 0) return { visible: [], hiddenGroups: [], hiddenCount: 0 };
  const budget = Math.floor(budgetPx);
  const widthFor = (items: number) => items * iconPx + Math.max(0, items - 1) * gapPx;
  if (budget < iconPx) {
    return { visible: [], hiddenGroups: [], hiddenCount: 0 };
  }
  for (let k = groups.length; k >= 1; k -= 1) {
    const hiddenCount = groups.length - k;
    const items = k + (hiddenCount > 0 ? 1 : 0);
    if (widthFor(items) <= budget) {
      return { visible: groups.slice(0, k), hiddenGroups: groups.slice(k), hiddenCount };
    }
  }
  return { visible: [], hiddenGroups: [...groups], hiddenCount: groups.length };
}

/**
 * Item 118：月历可见格数（7 列 × 5–6 行）。
 * 5 行月（28–35 天）与 6 行月（36–42 天）都占满内容区高度（`auto-rows-fr` / `minmax(0,1fr)`），
 * 最少 5 行（如 2027-02 周一起始的 28 天月仍补足 5 行），最多 6 行。
 */
export function visibleMonthCellCount(cells: readonly Date[], month: number): number {
  let lastIndex = -1;
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i].getMonth() === month) lastIndex = i;
  }
  if (lastIndex < 0) return 35;
  const rows = Math.min(6, Math.max(5, Math.floor(lastIndex / 7) + 1));
  return rows * 7;
}

/** Item 118：`YYYY-MM-DD` 闭区间内的全部日期 key（周/月统计计数用，纯函数）。 */
export function dayKeysBetween(startKey: string, endKey: string): string[] {
  const parse = (key: string): Date | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const start = parse(startKey);
  const end = parse(endKey);
  if (!start || !end || start > end) return [];
  const keys: string[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor <= end && keys.length < 400) {
    keys.push(
      `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
    );
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

/**
 * Item 113 / Item 118：手机紧凑月历日期格宽度预算（390px 视口 7 列 ≈ 52px/格，预留 4px 视觉呼吸）。
 * 紧凑格高度固定 44px，类型图标行高 20px（h-5），按像素预算贪心收纳
 * 「类型图标 12px（只渲染图标，不带计数文案）+ 分隔 2px」，
 * 余下的类型折叠为 `+` 图标（12px），保证不溢出单元格、不与邻格碰撞。
 */
export const COMPACT_CELL_TYPE_BUDGET = 48;
const COMPACT_ICON_W = 12;
const COMPACT_GAP_W = 2;
const COMPACT_OVERFLOW_W = 12;

export function sliceCompactTypeGroups<T>(
  groups: readonly SpecEntryGroup<T>[],
  budget: number = COMPACT_CELL_TYPE_BUDGET
): SpecGroupSlice<T> {
  if (groups.length === 0) return { visible: [], hiddenGroups: [], hiddenCount: 0 };
  const widths = groups.map(() => COMPACT_ICON_W);
  for (let k = groups.length; k >= 1; k -= 1) {
    const groupsWidth =
      widths.slice(0, k).reduce((sum, w) => sum + w, 0) + COMPACT_GAP_W * (k - 1);
    const hiddenCount = groups.length - k;
    const overflowWidth = hiddenCount > 0 ? COMPACT_GAP_W + COMPACT_OVERFLOW_W : 0;
    if (groupsWidth + overflowWidth <= budget) {
      return { visible: groups.slice(0, k), hiddenGroups: groups.slice(k), hiddenCount };
    }
  }
  return { visible: groups.slice(0, 1), hiddenGroups: groups.slice(1), hiddenCount: groups.length - 1 };
}

/**
 * Item 141（design.md §25.3 / §29.3）：月历日期格的键盘导航（纯函数）。
 *
 * - `←/→` 焦点 ±1 日、`↑/↓` 焦点 ±7 日（跨周跨月按真实日期运算，调用方负责翻页）；
 * - `Home` / `End` 行首（周一）/ 行尾（周日）；
 * - `PageUp` / `PageDown` 上一月 / 下一月（同日，超出月长时夹到当月最后一天）。
 */
export type CalendarDayMoveKey =
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown';

export const CALENDAR_DAY_MOVE_KEYS: readonly CalendarDayMoveKey[] = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
];

export function isCalendarDayMoveKey(key: string): key is CalendarDayMoveKey {
  return (CALENDAR_DAY_MOVE_KEYS as readonly string[]).includes(key);
}

function formatDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function moveCalendarDayKey(dayKey: string, moveKey: CalendarDayMoveKey): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim());
  if (!match) return dayKey;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const base = new Date(year, month, day);
  if (Number.isNaN(base.getTime())) return dayKey;
  const iso = (base.getDay() + 6) % 7; // Monday = 0
  switch (moveKey) {
    case 'ArrowLeft':
      return formatDayKey(new Date(year, month, day - 1));
    case 'ArrowRight':
      return formatDayKey(new Date(year, month, day + 1));
    case 'ArrowUp':
      return formatDayKey(new Date(year, month, day - 7));
    case 'ArrowDown':
      return formatDayKey(new Date(year, month, day + 7));
    case 'Home':
      return formatDayKey(new Date(year, month, day - iso));
    case 'End':
      return formatDayKey(new Date(year, month, day + (6 - iso)));
    case 'PageUp':
    case 'PageDown': {
      const delta = moveKey === 'PageUp' ? -1 : 1;
      const targetYear = year + Math.floor((month + delta) / 12);
      const targetMonth = ((month + delta) % 12 + 12) % 12;
      const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
      return formatDayKey(new Date(targetYear, targetMonth, Math.min(day, daysInMonth)));
    }
    default:
      return dayKey;
  }
}

/**
 * Item 141（design.md §25.6）：周视图全天行 / 日期格账单金额缩写（§22.8）——
 * 整数不带小数（`¥1,280`）、有分两位（`¥12.50`）、≥1 万 `¥1.2 万`；外币保留币种前缀。
 */
export function formatMoneyCompact(amount: number, currency = 'CNY'): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const symbol = currency === 'CNY' ? '¥' : `${currency} `;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 10_000) {
    const wan = Math.round((abs / 10_000) * 10) / 10;
    const text = Number.isInteger(wan) ? String(wan) : wan.toFixed(1);
    return `${sign}${symbol}${text} 万`;
  }
  if (Number.isInteger(abs)) {
    return `${sign}${symbol}${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(abs)}`;
  }
  return `${sign}${symbol}${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs)}`;
}
