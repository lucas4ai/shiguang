/**
 * ObjectTable 纯函数模型（R12 / TanStack Table 接入）：
 * 列配置（顺序 / 可见性 / 列宽百分比）、表头排序三态、行选择剪枝与取值比较。
 *
 * 这些函数不依赖 React 与 DOM（仅 `loadColumnPrefs` 在浏览器读取 localStorage），
 * 便于 node:test 直接单测；`ObjectTable.tsx` 重新导出，保持既有 import 路径不变。
 *
 * 布局硬约束：所有可见列宽度是**百分比权重且归一化恒和 100**，配合 `table-fixed`
 * 与 `<col style={{ width: `${n}%` }}>`，任何拖拽/恢复默认都不会产生横向滚动。
 */
import type { ReactNode } from 'react';
import { normalizeTodoPriority, type ShiguangObject } from '@shiguang/core';

export interface ObjectTableColumn<T extends ShiguangObject = ShiguangObject> {
  /** Stable field key (defaults to label); used by column configuration persistence. */
  key?: string;
  /** Column header text. */
  label: string;
  /** Secondary fields are hidden by default; users can enable them in 字段配置. */
  secondary?: boolean;
  /** Marks the primary column (标题/名称/姓名 detected automatically; custom tables can opt in). */
  primary?: boolean;
  /** Relative CSS width hint (e.g. '28%'); rest columns share remaining width evenly. */
  width?: string;
  /**
   * Explicit alignment override. 缺省由 `columnAlignOf` 派生（design.md §4.3 · Item 123 Linear 对齐规则）：
   * 主列 / 长文本 / 枚举 / 状态 / 优先级 / 标签 / 分类等一律左对齐；数值 / 日期 / 金额 / 计数 / 进度右对齐
   * （tabular-nums）；操作列居中。
   */
  align?: 'left' | 'center' | 'right';
  /** Cell renderer. */
  render: (obj: T) => ReactNode;
  /** Plain-text full value for hover tooltip (truncated cells show full text). */
  cellTitle?: (obj: T) => string | undefined;
  /**
   * 表头排序值（R12）。缺省时回退到 `cellTitle`（9 类对象页主列都有，开箱即可按标题排序）；
   * 两者都没有的列不可排序，保持纯表头。返回 `null/undefined/''` 视为空值（排序恒置末尾）。
   */
  sortValue?: (obj: T) => string | number | null | undefined;
  /** 是否允许拖拽/键盘调整列宽；默认 true（至少 2 个可见数据列时生效）。 */
  resizable?: boolean;
  /**
   * Item 85：是否可点击表头排序；默认 true（所有字段可排序），
   * 仅「很长的内容」类字段（正文 / 摘要 / 描述等，见 `isLongContentColumn`）或显式 `sortable: false` 例外。
   */
  sortable?: boolean;
  /** Export semantics (not rendered). */
  ariaLabel?: string;
}

export const PRIMARY_COLUMN_LABELS = new Set(['标题', '名称', '姓名']);
export const COLUMN_CONFIG_PREFIX = 'shiguang_columns_';
/** 选择列（opt-in）在 TanStack 中的稳定列 id。 */
export const SELECT_COLUMN_ID = '__select__';
/** 选择列固定宽度（百分比，约 42px @1310px）。 */
export const SELECT_COLUMN_WIDTH = 3.2;
/** 数据列最小宽度（百分比）。 */
export const MIN_DATA_COLUMN_WIDTH = 8;
/** 主列最小宽度（百分比）。 */
export const MIN_PRIMARY_COLUMN_WIDTH = 18;
/** 主列默认宽度（百分比，与 R7/R8 的 30/70 比例一致）。 */
export const DEFAULT_PRIMARY_WIDTH = 30;

export type SortDirection = 'asc' | 'desc' | false;

/** 单级排序规则（TanStack SortingState 形状；数组顺序即排序优先级 1、2、3…）。 */
export interface SortRule {
  id: string;
  desc: boolean;
}

export interface ColumnPrefs {
  order: string[];
  hidden: string[];
  /** 可选：用户调整后的列宽（百分比），缺省 = 默认宽度；旧数据无该字段完全兼容。 */
  widths?: Record<string, number>;
  /** 可选：多级排序（第一项为主排序）；旧数据无该字段完全兼容。 */
  sorting?: SortRule[];
}

export function columnKey<T extends ShiguangObject>(col: ObjectTableColumn<T>): string {
  return col.key ?? col.label;
}

export function isPrimary<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  return col.primary === true || PRIMARY_COLUMN_LABELS.has(col.label);
}

/** 主列恒首位（旧偏好/外部传参归一化）。 */
export function normalizeColumnOrder<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  order: ReadonlyArray<string>
): string[] {
  const primary = columns.find(isPrimary);
  if (!primary) return [...order];
  const primaryKey = columnKey(primary);
  return [primaryKey, ...order.filter((key) => key !== primaryKey)];
}

/** 把列拖到目标列的前 / 后（主列恒首位，不可移动主列）。 */
export function moveColumnTo<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  order: ReadonlyArray<string>,
  key: string,
  targetKey: string,
  side: 'before' | 'after' = 'before'
): string[] | null {
  if (key === targetKey) return null;
  const col = columns.find((c) => columnKey(c) === key);
  if (!col || isPrimary(col)) return null;
  const normalized = normalizeColumnOrder(columns, order);
  const from = normalized.indexOf(key);
  if (from < 0) return null;
  const next = [...normalized];
  next.splice(from, 1);
  const targetIdx = next.indexOf(targetKey);
  if (targetIdx < 0) return null;
  const insertAt = side === 'after' ? targetIdx + 1 : targetIdx;
  const minIndex = columns.some(isPrimary) ? 1 : 0;
  if (insertAt < minIndex) return null;
  next.splice(insertAt, 0, key);
  return next;
}

/** 表头多级排序：普通点击 = 单选循环（asc → desc → 清除）；Shift 点击 = 追加/更新次级排序。 */
export function nextMultiSort(
  prev: ReadonlyArray<SortRule>,
  columnId: string,
  additive = false
): SortRule[] {
  const index = prev.findIndex((rule) => rule.id === columnId);
  if (!additive) {
    if (index === 0) {
      const current = prev[0]!;
      if (!current.desc) return [{ id: columnId, desc: true }];
      return [];
    }
    return [{ id: columnId, desc: false }];
  }
  if (index >= 0) {
    const current = prev[index]!;
    if (!current.desc) {
      const next = [...prev];
      next[index] = { id: columnId, desc: true };
      return next;
    }
    return prev.filter((rule) => rule.id !== columnId);
  }
  return [...prev, { id: columnId, desc: false }];
}

/** 清理排序规则：只保留仍存在且可排序的列，去重（保留首次出现顺序）。 */
export function normalizeSortRules<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  rules: unknown
): SortRule[] {
  if (!Array.isArray(rules)) return [];
  const sortable = new Map(
    columns.filter(isColumnSortable).map((col) => [columnKey(col), col] as const)
  );
  const seen = new Set<string>();
  const out: SortRule[] = [];
  for (const entry of rules) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : '';
    if (!id || seen.has(id) || !sortable.has(id)) continue;
    seen.add(id);
    out.push({ id, desc: record.desc === true });
  }
  return out;
}

export function moveColumn<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  order: ReadonlyArray<string>,
  key: string,
  delta: -1 | 1
): string[] | null {
  const normalized = normalizeColumnOrder(columns, order);
  const col = columns.find((c) => columnKey(c) === key);
  if (!col || isPrimary(col)) return null;
  const idx = normalized.indexOf(key);
  if (idx < 0) return null;
  const minIndex = columns.some(isPrimary) ? 1 : 0;
  const target = idx + delta;
  if (target < minIndex || target >= normalized.length) return null;
  const next = [...normalized];
  const [item] = next.splice(idx, 1);
  if (item === undefined) return null;
  next.splice(target, 0, item);
  return next;
}

export function defaultPrefs<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>
): ColumnPrefs {
  return {
    order: normalizeColumnOrder(columns, columns.map(columnKey)),
    hidden: columns.filter((c) => c.secondary && !isPrimary(c)).map(columnKey),
  };
}

/** Primary field column (标题/名称/姓名) always first and left-aligned. */
export function orderObjectTableColumns<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>
): ReadonlyArray<ObjectTableColumn<T>> {
  const idx = columns.findIndex(isPrimary);
  if (idx <= 0) return columns;
  const next = [...columns];
  const [primary] = next.splice(idx, 1);
  if (primary) next.unshift(primary);
  return next;
}

/** 从 localStorage 读取列偏好（兼容只有 `{order, hidden}` 的旧数据）。 */
export function loadColumnPrefs<T extends ShiguangObject>(
  storageKey: string,
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  providerDefaultHidden: ReadonlyArray<string> = []
): ColumnPrefs {
  const keys = columns.map(columnKey);
  const fallback = defaultPrefs(columns);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ColumnPrefs>;
    const storedOrder = Array.isArray(parsed.order)
      ? parsed.order.filter((k): k is string => typeof k === 'string' && keys.includes(k))
      : [];
    const order = normalizeColumnOrder(columns, [
      ...storedOrder,
      ...keys.filter((k) => !storedOrder.includes(k)),
    ]);
    const hidden = Array.isArray(parsed.hidden)
      ? parsed.hidden
          .filter((k): k is string => typeof k === 'string' && keys.includes(k))
          .filter((k) => !isPrimary(columns.find((c) => columnKey(c) === k)!))
      : fallback.hidden;
    const widths = parseStoredWidths(parsed.widths, keys);
    const sorting = normalizeSortRules(columns, parsed.sorting);
    const mergedHidden = Array.from(new Set([...providerDefaultHidden, ...hidden]));
    const base: ColumnPrefs = { order, hidden: mergedHidden };
    if (widths) base.widths = widths;
    if (sorting.length > 0) base.sorting = sorting;
    return base;
  } catch {
    return fallback;
  }
}

function parseStoredWidths(
  raw: unknown,
  keys: ReadonlyArray<string>
): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const key of keys) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      out[key] = value;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 解析列定义里的 `width` 百分比提示（`'28%'`）；其它单位忽略。 */
function parseWidthHint(width: string | undefined): number | null {
  if (!width) return null;
  const match = /^(\d+(?:\.\d+)?)%$/.exec(width.trim());
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** 可见数据列 key（主列归一化在前、过滤 hidden）。 */
export function visibleDataColumnKeys<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  hidden: ReadonlyArray<string>
): string[] {
  return normalizeColumnOrder(columns, columns.map(columnKey)).filter(
    (key) => !hidden.includes(key)
  );
}

function minWidthFor<T extends ShiguangObject>(col: ObjectTableColumn<T>): number {
  return isPrimary(col) ? MIN_PRIMARY_COLUMN_WIDTH : MIN_DATA_COLUMN_WIDTH;
}

/**
 * 把一组数值按总和 `total` 归一化，并尊重每列最小宽度。
 * 最小宽度之和超过 total 时按比例缩放最小值（极端窄屏兜底），保证**恒和 total**。
 */
function distributeToTotal(values: ReadonlyArray<number>, mins: ReadonlyArray<number>, total: number): number[] {
  const n = values.length;
  if (n === 0) return [];
  const minSum = mins.reduce((a, b) => a + b, 0);
  if (minSum >= total) {
    return mins.map((m) => (minSum > 0 ? (m * total) / minSum : total / n));
  }
  let vals = values.map((v, i) => Math.max(mins[i] ?? 0, Number.isFinite(v) && v > 0 ? v : (mins[i] ?? 0)));
  for (let iter = 0; iter < 6; iter += 1) {
    const sum = vals.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - total) < 1e-9) break;
    const flexHeadroom = vals.map((v, i) => Math.max(0, v - (mins[i] ?? 0)));
    const flexSum = flexHeadroom.reduce((a, b) => a + b, 0);
    if (sum > total) {
      if (flexSum <= 0) break;
      const excess = sum - total;
      vals = vals.map((v, i) =>
        flexHeadroom[i]! > 0 ? Math.max(mins[i] ?? 0, v - excess * (flexHeadroom[i]! / flexSum)) : v
      );
    } else {
      const deficit = total - sum;
      if (flexSum > 0) {
        vals = vals.map((v, i) => (flexHeadroom[i]! > 0 ? v + deficit * (flexHeadroom[i]! / flexSum) : v));
      } else {
        vals = vals.map((v) => v + deficit * (v / sum));
      }
    }
  }
  return vals;
}

/** 四舍五入到 2 位并把舍入残差补到最大列，保证总和精确为 total。 */
function roundWidths(values: ReadonlyArray<number>, total: number): number[] {
  if (values.length === 0) return [];
  const rounded = values.map((v) => Math.round(v * 100) / 100);
  const sum = rounded.reduce((a, b) => a + b, 0);
  const residual = Math.round((total - sum) * 100) / 100;
  if (residual !== 0) {
    let idx = 0;
    for (let i = 1; i < rounded.length; i += 1) {
      if (rounded[i]! > rounded[idx]!) idx = i;
    }
    rounded[idx] = Math.round((rounded[idx]! + residual) * 100) / 100;
  }
  return rounded;
}

/**
 * 默认列宽（百分比）：主列 30%（或 `width` 提示），其余均分剩余（70%）；
 * `selectable` 时选择列固定 3.2%，数据列等比缩放到 96.8%。恒和 100。
 */
export function defaultColumnWidths<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  hidden: ReadonlyArray<string>,
  selectable: boolean
): Record<string, number> {
  const visibleKeys = visibleDataColumnKeys(columns, hidden);
  const visibleCols = visibleKeys
    .map((key) => columns.find((c) => columnKey(c) === key))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c));
  const out: Record<string, number> = {};
  if (visibleCols.length === 0) return out;
  const dataTotal = selectable ? 100 - SELECT_COLUMN_WIDTH : 100;

  // raw 空间：主列默认 30，其余占剩余；带 width 提示的列固定，其余列均分余量。
  const raw = visibleCols.map((col) => {
    const hint = parseWidthHint(col.width);
    if (hint !== null) return hint;
    if (isPrimary(col)) return DEFAULT_PRIMARY_WIDTH;
    return null;
  });
  const fixedSum = raw.reduce<number>((acc, v) => acc + (v ?? 0), 0);
  const flexibleCount = raw.filter((v) => v === null).length;
  let weights: number[];
  if (flexibleCount === 0) {
    weights = raw.map((v) => v ?? DEFAULT_PRIMARY_WIDTH);
  } else {
    const remaining = Math.max(flexibleCount * MIN_DATA_COLUMN_WIDTH, 100 - fixedSum);
    weights = raw.map((v) => (v === null ? remaining / flexibleCount : v));
  }
  const mins = visibleCols.map(minWidthFor);
  const scaled = distributeToTotal(weights, mins, dataTotal);
  const rounded = roundWidths(scaled, dataTotal);
  visibleCols.forEach((col, i) => {
    out[columnKey(col)] = rounded[i]!;
  });
  return out;
}

/**
 * 归一化列宽：可见数据列恒和（selectable ? 96.8 : 100），每列 ≥ 最小宽度；
 * 未在 `stored` 中的可见列使用默认宽度；隐藏列若有存储值原样保留（便于重新显示时恢复）。
 */
export function normalizeColumnWidths<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  hidden: ReadonlyArray<string>,
  stored: Readonly<Record<string, number>> | undefined,
  selectable: boolean
): Record<string, number> {
  const defaults = defaultColumnWidths(columns, hidden, selectable);
  const visibleKeys = visibleDataColumnKeys(columns, hidden);
  const out: Record<string, number> = {};
  // 保留隐藏列的已存宽度（不参与求和归一化）。
  if (stored) {
    for (const col of columns) {
      const key = columnKey(col);
      const value = stored[key];
      if (!visibleKeys.includes(key) && typeof value === 'number' && Number.isFinite(value) && value > 0) {
        out[key] = value;
      }
    }
  }
  const visibleCols = visibleKeys
    .map((key) => columns.find((c) => columnKey(c) === key))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c));
  if (visibleCols.length === 0) return out;
  const dataTotal = selectable ? 100 - SELECT_COLUMN_WIDTH : 100;
  const values = visibleCols.map((col) => {
    const key = columnKey(col);
    const value = stored?.[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
    return defaults[key] ?? MIN_DATA_COLUMN_WIDTH;
  });
  const mins = visibleCols.map(minWidthFor);
  const normalized = roundWidths(distributeToTotal(values, mins, dataTotal), dataTotal);
  visibleCols.forEach((col, i) => {
    out[columnKey(col)] = normalized[i]!;
  });
  return out;
}

/**
 * 调整某列宽度（百分比增量，右为正），从相邻可见列转移空间；
 * 触到最小宽度 / 无可转移空间时返回 null（调用方保持原状）。
 * 返回值恒和 100（含选择列时为 96.8）。
 */
export function resizeColumnWidths<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  hidden: ReadonlyArray<string>,
  stored: Readonly<Record<string, number>> | undefined,
  selectable: boolean,
  key: string,
  deltaPercent: number
): Record<string, number> | null {
  if (!Number.isFinite(deltaPercent) || Math.abs(deltaPercent) < 0.001) return null;
  const visibleKeys = visibleDataColumnKeys(columns, hidden);
  const idx = visibleKeys.indexOf(key);
  if (idx < 0) return null;
  const col = columns.find((c) => columnKey(c) === key);
  if (!col || col.resizable === false) return null;
  // 至少两个可见数据列才有转移对象。
  const donorKey = visibleKeys[idx + 1] ?? visibleKeys[idx - 1];
  if (!donorKey) return null;
  const donorCol = columns.find((c) => columnKey(c) === donorKey);
  if (!donorCol) return null;
  const widths = normalizeColumnWidths(columns, hidden, stored, selectable);
  const current = widths[key] ?? minWidthFor(col);
  const donor = widths[donorKey] ?? minWidthFor(donorCol);
  if (deltaPercent > 0) {
    const capacity = donor - minWidthFor(donorCol);
    if (capacity <= 0.001) return null;
    const amount = Math.min(deltaPercent, capacity);
    if (amount <= 0.001) return null;
    widths[key] = current + amount;
    widths[donorKey] = donor - amount;
  } else {
    const capacity = current - minWidthFor(col);
    if (capacity <= 0.001) return null;
    const amount = Math.min(-deltaPercent, capacity);
    if (amount <= 0.001) return null;
    widths[key] = current - amount;
    widths[donorKey] = donor + amount;
  }
  // 归一化兜底（保证四舍五入后仍恒和 dataTotal）。
  const dataTotal = selectable ? 100 - SELECT_COLUMN_WIDTH : 100;
  const visibleAll = visibleKeys
    .map((k) => columns.find((c) => columnKey(c) === k))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c));
  const packed = visibleAll.map((c) => widths[columnKey(c)] ?? minWidthFor(c));
  const final = roundWidths(
    distributeToTotal(packed, visibleAll.map(minWidthFor), dataTotal),
    dataTotal
  );
  const out: Record<string, number> = { ...widths };
  visibleAll.forEach((c, i) => {
    out[columnKey(c)] = final[i]!;
  });
  return out;
}

/**
 * Item 95：恢复单列默认宽度 —— 该列回到默认百分比（`defaultColumnWidths`），
 * 其余可见列按当前比例缩放填满剩余空间（恒和 100 / selectable 时 96.8）。
 * 该列本就无自定义宽度 / 不可见 / 只剩一列时返回 null（调用方保持原状）。
 * shortcut: 其余列等比缩放而非只挪邻列，保持恒和 100 不需额外分摊策略；
 * 若将来要「只动相邻列」再改为邻列转移。
 */
export function resetColumnWidth<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  hidden: ReadonlyArray<string>,
  stored: Readonly<Record<string, number>> | undefined,
  selectable: boolean,
  key: string
): Record<string, number> | null {
  if (!stored || !(key in stored)) return null;
  const col = columns.find((c) => columnKey(c) === key);
  if (!col) return null;
  const visibleKeys = visibleDataColumnKeys(columns, hidden);
  if (!visibleKeys.includes(key) || visibleKeys.length < 2) return null;
  const defaults = defaultColumnWidths(columns, hidden, selectable);
  const target = defaults[key] ?? minWidthFor(col);
  const cur = normalizeColumnWidths(columns, hidden, stored, selectable);
  const dataTotal = selectable ? 100 - SELECT_COLUMN_WIDTH : 100;
  const othersSum = dataTotal - (cur[key] ?? target);
  if (othersSum <= 0.001) return null;
  const scale = (dataTotal - target) / othersSum;
  const visibleCols = visibleKeys
    .map((k) => columns.find((c) => columnKey(c) === k))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c));
  const values = visibleKeys.map((k) => {
    if (k === key) return target;
    const c = columns.find((cc) => columnKey(cc) === k);
    return (cur[k] ?? (c ? minWidthFor(c) : MIN_DATA_COLUMN_WIDTH)) * scale;
  });
  const final = roundWidths(
    distributeToTotal(values, visibleCols.map(minWidthFor), dataTotal),
    dataTotal
  );
  const out: Record<string, number> = { ...cur };
  visibleKeys.forEach((k, i) => {
    out[k] = final[i]!;
  });
  return out;
}

/** 表头排序三态循环：未排序 → asc → desc → 未排序。 */
export function nextSortDirection(current: SortDirection): SortDirection {
  if (current === 'asc') return 'desc';
  if (current === 'desc') return false;
  return 'asc';
}

/**
 * Item 85：「很长的内容」类字段不可点击排序（正文 / 摘要 / 描述 / 备注 / 日志 / 转写等）。
 * 其余所有字段（含状态 / 优先级 / 标签 / 日期 / 数值 / 派生列）一律可点击排序。
 */
const LONG_CONTENT_KEY_PATTERN =
  /^(content|body|description|desc|notes|summary|excerpt|caption|ocr_text|logs|transcript|text)$/i;
const LONG_CONTENT_LABEL_PATTERN = /正文|内容|摘要|摘录|描述|备注|日志|转写|文本/;

export function isLongContentColumn<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  const key = col.key ?? col.label;
  return LONG_CONTENT_KEY_PATTERN.test(key) || LONG_CONTENT_LABEL_PATTERN.test(col.label);
}

/** 列是否可排序：所有字段默认可排序，只有很长的内容类字段（或显式 `sortable: false`）例外。 */
export function isColumnSortable<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  if (col.sortable === false) return false;
  return !isLongContentColumn(col);
}

/**
 * Item 105 / 115 / 123：表格列对齐语义（design.md §4.3「对齐规则矩阵」单一实现）。
 * - 文本列（主列 标题/名称/姓名 + 长文本 描述/摘要/正文/备注）左对齐；
 * - 枚举 / 状态 / 优先级 / 标签 / 分类 / 重复规则等字段列（带图标或徐标）**左对齐**（不再居中混杂）；
 * - 数值 / 日期 / 金额 / 计数 / 子任务进度 / 字数列右对齐 + tabular-nums；
 * - 操作列（label 含「操作」/ key=actions）居中；
 * - 显式 `col.align` 优先。表头与单元格共用同一判定，保证对齐一致。
 *
 * Item 123（Linear 对齐抽查）：全局默认从 center → left，只有数值/日期右、操作列中。
 * Item 115（P1-2）：日期列别名补齐（扣款日 / 收藏于 / 到期 等）。
 */
const NUMERIC_OR_DATE_KEY_PATTERN =
  /^(amount|price|total|count|word_count|reading_minutes|progress|subtasks|duration_s|estimate_minutes|due|captured|birthday|artifacts|logs)$|(_at|_ms)$/i;
const NUMERIC_OR_DATE_LABEL_PATTERN =
  /金额|字数|数量|计数|进度|时长|分钟|子任务|截止|时间|日期|生日|扣款日|收藏于|到期|开始日|结束日|产物|日志/;

export function isNumericOrDateColumn<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  const key = columnKey(col);
  return NUMERIC_OR_DATE_KEY_PATTERN.test(key) || NUMERIC_OR_DATE_LABEL_PATTERN.test(col.label);
}

/**
 * Item 119（design.md §4.2）：日期 / 计数 / 重复规则列 → 单元格 12px/400 + tabular-nums。
 * 在数值/日期列基础上补上循环重复规则与派生计数列（循环 / 重复 / 参与者 / 产物 / 日志）。
 */
const META_CELL_KEY_PATTERN = /^(recurrence|repeat|cycle|attendees|artifacts|logs)$/i;
const META_CELL_LABEL_PATTERN = /循环|重复|参与者|产物|日志/;

export function isMetaCellColumn<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  const key = columnKey(col);
  return (
    isNumericOrDateColumn(col) ||
    META_CELL_KEY_PATTERN.test(key) ||
    META_CELL_LABEL_PATTERN.test(col.label)
  );
}

/** 表格单元格语义档：主信息 13/500 · 日期计数重复规则 12/400 tabular-nums · 普通字段 13/400。 */
export type ObjectTableCellTone = 'primary' | 'meta' | 'body';

export function columnCellToneOf<T extends ShiguangObject>(
  col: ObjectTableColumn<T>
): ObjectTableCellTone {
  if (isPrimary(col)) return 'primary';
  if (isMetaCellColumn(col)) return 'meta';
  return 'body';
}

export type ObjectTableAlign = 'left' | 'center' | 'right';

/** 操作列（若有）：key=actions 或 label 含「操作」——唯一允许居中的列类型（Item 123）。 */
const ACTION_COLUMN_KEY_PATTERN = /^(actions?|row_actions)$/i;
const ACTION_COLUMN_LABEL_PATTERN = /操作|动作/;

export function isActionColumn<T extends ShiguangObject>(col: ObjectTableColumn<T>): boolean {
  return ACTION_COLUMN_KEY_PATTERN.test(columnKey(col)) || ACTION_COLUMN_LABEL_PATTERN.test(col.label);
}

/**
 * design.md §4.3 对齐规则矩阵（Item 123 · 参考 Linear）：
 * 文本列 / 枚举·状态·优先级·标签 / 数值·日期（右 + tabular-nums）/ 操作列（中）。
 */
export const TABLE_ALIGN_RULES = {
  text: 'left',
  enum: 'left',
  numeric: 'right',
  action: 'center',
} as const;

export function columnAlignOf<T extends ShiguangObject>(
  col: ObjectTableColumn<T>
): ObjectTableAlign {
  if (col.align === 'left' || col.align === 'center' || col.align === 'right') return col.align;
  if (isActionColumn(col)) return TABLE_ALIGN_RULES.action;
  if (isPrimary(col)) return TABLE_ALIGN_RULES.text;
  // 数值 / 日期优先于长文本：`logs`（日志计数）同时命中两张表，按「计数」处理（右对齐）。
  if (isNumericOrDateColumn(col)) return TABLE_ALIGN_RULES.numeric;
  if (isLongContentColumn(col)) return TABLE_ALIGN_RULES.text;
  return TABLE_ALIGN_RULES.enum;
}

/** 列 key / 标签 → 常见 payload 字段映射（用于没有显式 sortValue 的字段列统一兜底）。 */
const SORT_KEY_ALIASES: Record<string, string> = {
  标题: 'title',
  名称: 'title',
  姓名: 'title',
  状态: 'status',
  成熟度: 'status',
  优先级: 'priority',
  分类: 'category',
  标签: 'tags',
  字数: 'word_count',
  更新时间: 'updated_at',
  创建时间: 'created_at',
  触发场景: 'trigger_context',
  权限: 'permission_scope',
  产物: 'artifacts',
  回看: 'reviewed_at',
  站点: 'site_name',
  收藏于: 'captured_at',
  金额: 'amount',
  周期: 'billing_cycle',
  账户: 'account',
  扣款日: 'due_at',
  截止: 'due_at',
  时间: 'start_at',
  地点: 'location',
  生日: 'birthday',
};

function comparePayloadValue(value: unknown): string | number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') return Number.isNaN(value) ? undefined : value;
  if (typeof value === 'boolean') return Number(value);
  if (Array.isArray(value)) return value.length > 0 ? value.map(String).join(' ') : undefined;
  if (typeof value === 'string') {
    const text = value.trim();
    return text.length > 0 ? text : undefined;
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * 排序取值：显式 `sortValue` → `cellTitle` → payload 同名字段兜底（别名映射 + 优先级权重）。
 * 空值归一化为 undefined（排序恒末位）。
 */
export function tableSortValue<T extends ShiguangObject>(
  col: ObjectTableColumn<T>,
  obj: T
): string | number | undefined {
  const key = col.key ?? col.label;
  let raw: unknown;
  if (col.sortValue) raw = col.sortValue(obj);
  else if (col.cellTitle) raw = col.cellTitle(obj);
  else {
    if (key === 'priority' || col.label === '优先级') {
      const map: Record<string, number> = { high: 0, medium: 1, low: 2 };
      return map[normalizeTodoPriority(obj.payload?.priority)];
    }
    if (key === 'tags' || col.label === '标签') return comparePayloadValue(obj.tags ?? []);
    const payloadKey = SORT_KEY_ALIASES[key] ?? key;
    raw = obj.payload?.[payloadKey];
    if (raw === undefined) raw = (obj as unknown as Record<string, unknown>)[payloadKey];
  }
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'number') return Number.isNaN(raw) ? undefined : raw;
  if (typeof raw === 'boolean') return Number(raw);
  if (Array.isArray(raw)) return comparePayloadValue(raw);
  const text = String(raw).trim();
  return text.length > 0 ? text : undefined;
}

const zhCollator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });

/** 中文拼音 + 数字自然序比较；数字按数值；空值恒排末尾（配合 `sortUndefined: 'last'`）。 */
export function compareTableValues(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return zhCollator.compare(String(a), String(b));
}

/** 由 hidden 列表派生 TanStack columnVisibility（主列与选择列强制可见；全隐藏兜底首列）。 */
export function visibilityFromPrefs<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  hidden: ReadonlyArray<string>
): Record<string, boolean> {
  const visibility: Record<string, boolean> = {};
  for (const col of columns) {
    visibility[columnKey(col)] = isPrimary(col) ? true : !hidden.includes(columnKey(col));
  }
  const anyVisible = Object.values(visibility).some(Boolean);
  if (!anyVisible && columns.length > 0) {
    const first = columns[0];
    if (first) visibility[columnKey(first)] = true;
  }
  return visibility;
}

/** TanStack columnOrder：[选择列?, ...归一化后的数据列顺序]（主列恒首位）。 */
export function columnOrderWithSelection<T extends ShiguangObject>(
  columns: ReadonlyArray<ObjectTableColumn<T>>,
  order: ReadonlyArray<string>,
  selectable: boolean
): string[] {
  const dataOrder = normalizeColumnOrder(columns, order);
  return selectable ? [SELECT_COLUMN_ID, ...dataOrder] : dataOrder;
}

/** 行选择剪枝：只保留当前仍存在的 rowKey（行被筛选/删除后丢弃选择）。 */
export function pruneRowSelection(
  selection: Readonly<Record<string, boolean>>,
  validIds: Iterable<string>
): Record<string, boolean> {
  const valid = new Set(validIds);
  const next: Record<string, boolean> = {};
  let changed = false;
  for (const [key, value] of Object.entries(selection)) {
    if (value && valid.has(key)) next[key] = true;
    else changed = true;
  }
  return changed ? next : { ...selection };
}

/** 按当前 rows 顺序取出已选对象。 */
export function selectedRowsFrom<T>(
  rows: readonly T[],
  selection: Readonly<Record<string, boolean>>,
  rowKey: (row: T) => string
): T[] {
  const out: T[] = [];
  for (const row of rows) {
    if (selection[rowKey(row)]) out.push(row);
  }
  return out;
}
