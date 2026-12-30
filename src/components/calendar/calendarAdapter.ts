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
 * Item 113：手机紧凑月历日期格宽度预算（390px 视口 7 列 ≈ 52px/格，预留 4px 视觉呼吸）。
 * 紧凑格高度固定 44px，类型图标行高 20px（h-5），按像素预算贪心收纳
 * 「类型图标 12px + 数量（>1 才显示，text-2xs 数字徽标 6/12px）+ 分隔 2px」，
 * 余下的类型折叠为 `+n`（12/18px），保证不溢出单元格、不与邻格碰撞。
 */
export const COMPACT_CELL_TYPE_BUDGET = 48;
const COMPACT_ICON_W = 12;
const COMPACT_GAP_W = 2;

function compactCountWidth(count: number): number {
  if (count <= 1) return 0;
  // 与图标间 1px + 10px 数字宽度（1 位 ≈ 6px，2 位 ≈ 12px）。
  return 1 + (count <= 9 ? 6 : 12);
}

function compactOverflowWidth(hiddenCount: number): number {
  return hiddenCount <= 9 ? 12 : 18;
}

export function sliceCompactTypeGroups<T>(
  groups: readonly SpecEntryGroup<T>[],
  budget: number = COMPACT_CELL_TYPE_BUDGET
): SpecGroupSlice<T> {
  if (groups.length === 0) return { visible: [], hiddenGroups: [], hiddenCount: 0 };
  const widths = groups.map((group) => COMPACT_ICON_W + compactCountWidth(group.entries.length));
  for (let k = groups.length; k >= 1; k -= 1) {
    const groupsWidth =
      widths.slice(0, k).reduce((sum, w) => sum + w, 0) + COMPACT_GAP_W * (k - 1);
    const hiddenCount = groups.length - k;
    const overflowWidth = hiddenCount > 0 ? COMPACT_GAP_W + compactOverflowWidth(hiddenCount) : 0;
    if (groupsWidth + overflowWidth <= budget) {
      return { visible: groups.slice(0, k), hiddenGroups: groups.slice(k), hiddenCount };
    }
  }
  return { visible: groups.slice(0, 1), hiddenGroups: groups.slice(1), hiddenCount: groups.length - 1 };
}
