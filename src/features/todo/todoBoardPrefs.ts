/**
 * 待办看板偏好（Item 105）：与表格偏好（`shiguang_columns_todo`）**完全独立**，
 * 持久化在 `shiguang_board_todo`。纯函数模型（normalize / 列排序 / 显隐 / 折叠 / WIP /
 * 卡片字段 / 密度），不依赖 React，便于 node:test 直接单测。
 *
 * 设计参照 Obsidian Kanban：
 * - 列 = 状态分组（未开始 / 进行中 / 已完成 / 已取消），可调顺序、显隐、折叠、WIP 上限；
 * - 卡片显示字段可勾选（优先级 / 截止 / 子任务进度 / 标签 / 描述摘要）；
 * - 卡片密度两档：comfortable（舒适） / compact（紧凑）。
 */
import { normalizeTodoStatus, type TodoStatus } from '@shiguang/core';

export const TODO_BOARD_PREF_STORAGE_KEY = 'shiguang_board_todo';

/** 看板状态列（固定四种，顺序即默认列顺序）。 */
export const TODO_BOARD_STATUSES: readonly TodoStatus[] = [
  'open',
  'in_progress',
  'done',
  'cancelled',
];

export type TodoBoardDensity = 'comfortable' | 'compact';

/** Item 115（P1-1）：列宽预设（窄 / 中 / 宽，px）。 */
export const TODO_BOARD_COLUMN_WIDTH_PRESETS = {
  narrow: 240,
  medium: 320,
  wide: 420,
} as const;

export type TodoBoardColumnWidthPreset = keyof typeof TODO_BOARD_COLUMN_WIDTH_PRESETS;
/** 列宽可调范围（拖拽 / 预设均限制在此区间）。 */
export const TODO_BOARD_COLUMN_MIN_WIDTH = 220;
export const TODO_BOARD_COLUMN_MAX_WIDTH = 560;

export interface TodoBoardCardFields {
  /** 优先级旗 + 标签文字。 */
  priority: boolean;
  /** 截止时间（逾期 / 临近高亮）。 */
  due: boolean;
  /** 子任务进度（x/y + 细进度条，可展开）。 */
  subtasks: boolean;
  /** 标签行（最多 2 个 + 折叠计数）。 */
  tags: boolean;
  /** 描述摘要（payload.notes，有则 1 行截断）。 */
  description: boolean;
}

export interface TodoBoardPrefs {
  /** 列顺序（始终包含全部四种状态，缺省项自动补末尾）。 */
  columns: TodoStatus[];
  /** 隐藏的列（不允许全部隐藏，至少保留一列）。 */
  hiddenColumns: TodoStatus[];
  /** 折叠的列（只影响展示，不丢数据）。 */
  collapsedColumns: TodoStatus[];
  /** 每列 WIP 上限（未设置 = 不限；仅提示，不阻止拖拽 / 新建）。 */
  wipLimit: Partial<Record<TodoStatus, number>>;
  /** Item 115（P1-1）：每列宽度（px）；未设置 = 默认自适应列宽。 */
  columnWidths: Partial<Record<TodoStatus, number>>;
  cardFields: TodoBoardCardFields;
  density: TodoBoardDensity;
}

export const DEFAULT_TODO_BOARD_CARD_FIELDS: TodoBoardCardFields = {
  priority: true,
  due: true,
  subtasks: true,
  tags: true,
  description: true,
};

export const DEFAULT_TODO_BOARD_PREFS: TodoBoardPrefs = {
  columns: [...TODO_BOARD_STATUSES],
  hiddenColumns: [],
  collapsedColumns: [],
  wipLimit: {},
  columnWidths: {},
  cardFields: { ...DEFAULT_TODO_BOARD_CARD_FIELDS },
  density: 'comfortable',
};

function isTodoStatus(value: unknown): value is TodoStatus {
  return (
    value === 'open' || value === 'in_progress' || value === 'done' || value === 'cancelled'
  );
}

function uniqueStatuses(raw: unknown): TodoStatus[] {
  if (!Array.isArray(raw)) return [];
  const out: TodoStatus[] = [];
  for (const entry of raw) {
    if (!isTodoStatus(entry) || out.includes(entry)) continue;
    out.push(entry);
  }
  return out;
}

function normalizeWipLimit(raw: unknown): Partial<Record<TodoStatus, number>> {
  const out: Partial<Record<TodoStatus, number>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const record = raw as Record<string, unknown>;
  for (const status of TODO_BOARD_STATUSES) {
    const value = record[status];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const limit = Math.trunc(value);
    if (limit >= 1 && limit <= 99) out[status] = limit;
  }
  return out;
}

function normalizeColumnWidths(raw: unknown): Partial<Record<TodoStatus, number>> {
  const out: Partial<Record<TodoStatus, number>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const record = raw as Record<string, unknown>;
  for (const status of TODO_BOARD_STATUSES) {
    const value = record[status];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    out[status] = Math.min(
      TODO_BOARD_COLUMN_MAX_WIDTH,
      Math.max(TODO_BOARD_COLUMN_MIN_WIDTH, Math.round(value))
    );
  }
  return out;
}

/** 归一化任意存储值：非法项丢弃、缺省项补全、至少保留一个可见列。 */
export function normalizeTodoBoardPrefs(raw: unknown): TodoBoardPrefs {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const storedColumns = uniqueStatuses(record.columns);
  const columns = [
    ...storedColumns,
    ...TODO_BOARD_STATUSES.filter((status) => !storedColumns.includes(status)),
  ];
  const hidden = uniqueStatuses(record.hiddenColumns);
  const hiddenColumns =
    hidden.length >= columns.length ? [] : hidden;
  const collapsedColumns = uniqueStatuses(record.collapsedColumns);
  const rawFields =
    record.cardFields && typeof record.cardFields === 'object' && !Array.isArray(record.cardFields)
      ? (record.cardFields as Record<string, unknown>)
      : {};
  const cardFields: TodoBoardCardFields = {
    priority:
      typeof rawFields.priority === 'boolean'
        ? rawFields.priority
        : DEFAULT_TODO_BOARD_CARD_FIELDS.priority,
    due: typeof rawFields.due === 'boolean' ? rawFields.due : DEFAULT_TODO_BOARD_CARD_FIELDS.due,
    subtasks:
      typeof rawFields.subtasks === 'boolean'
        ? rawFields.subtasks
        : DEFAULT_TODO_BOARD_CARD_FIELDS.subtasks,
    tags: typeof rawFields.tags === 'boolean' ? rawFields.tags : DEFAULT_TODO_BOARD_CARD_FIELDS.tags,
    description:
      typeof rawFields.description === 'boolean'
        ? rawFields.description
        : DEFAULT_TODO_BOARD_CARD_FIELDS.description,
  };
  return {
    columns,
    hiddenColumns,
    collapsedColumns,
    wipLimit: normalizeWipLimit(record.wipLimit),
    columnWidths: normalizeColumnWidths(record.columnWidths),
    cardFields,
    density: record.density === 'compact' ? 'compact' : 'comfortable',
  };
}

/** 解析 localStorage 原始 JSON；损坏 / 缺失回退默认值。 */
export function parseTodoBoardPrefs(raw: string | null | undefined): TodoBoardPrefs {
  if (!raw) return normalizeTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS);
  try {
    return normalizeTodoBoardPrefs(JSON.parse(raw));
  } catch {
    return normalizeTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS);
  }
}

export function loadTodoBoardPrefs(): TodoBoardPrefs {
  if (typeof window === 'undefined') {
    return normalizeTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS);
  }
  try {
    return parseTodoBoardPrefs(window.localStorage.getItem(TODO_BOARD_PREF_STORAGE_KEY));
  } catch {
    return normalizeTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS);
  }
}

export function saveTodoBoardPrefs(prefs: TodoBoardPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      TODO_BOARD_PREF_STORAGE_KEY,
      JSON.stringify(normalizeTodoBoardPrefs(prefs))
    );
  } catch {
    /* localStorage 不可用时静默降级为内存态 */
  }
}

/** 当前可见列（按 prefs.columns 顺序过滤 hidden）。 */
export function visibleBoardStatuses(prefs: TodoBoardPrefs): TodoStatus[] {
  const normalized = normalizeTodoBoardPrefs(prefs);
  return normalized.columns.filter((status) => !normalized.hiddenColumns.includes(status));
}

/** 上移 / 下移列顺序；越界返回 null。 */
export function moveBoardStatus(
  prefs: TodoBoardPrefs,
  status: TodoStatus,
  delta: -1 | 1
): TodoBoardPrefs | null {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const index = normalized.columns.indexOf(status);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= normalized.columns.length) return null;
  const columns = [...normalized.columns];
  const [moved] = columns.splice(index, 1);
  if (moved === undefined) return null;
  columns.splice(target, 0, moved);
  return { ...normalized, columns };
}

/** 切换列显隐（至少保留一列可见）。 */
export function toggleBoardStatusHidden(prefs: TodoBoardPrefs, status: TodoStatus): TodoBoardPrefs {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const hidden = normalized.hiddenColumns.includes(status);
  if (hidden) {
    return {
      ...normalized,
      hiddenColumns: normalized.hiddenColumns.filter((entry) => entry !== status),
    };
  }
  const visibleCount = normalized.columns.length - normalized.hiddenColumns.length;
  if (visibleCount <= 1) return normalized;
  return { ...normalized, hiddenColumns: [...normalized.hiddenColumns, status] };
}

/** 切换列折叠态。 */
export function toggleBoardStatusCollapsed(
  prefs: TodoBoardPrefs,
  status: TodoStatus
): TodoBoardPrefs {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const collapsed = normalized.collapsedColumns.includes(status);
  return {
    ...normalized,
    collapsedColumns: collapsed
      ? normalized.collapsedColumns.filter((entry) => entry !== status)
      : [...normalized.collapsedColumns, status],
  };
}

/** 设置列 WIP 上限（null / 0 / 非法值 = 清除上限）。 */
export function setBoardWipLimit(
  prefs: TodoBoardPrefs,
  status: TodoStatus,
  limit: number | null
): TodoBoardPrefs {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const wipLimit = { ...normalized.wipLimit };
  if (limit === null || !Number.isFinite(limit) || limit < 1) {
    delete wipLimit[status];
  } else {
    const normalizedLimit = Math.min(99, Math.trunc(limit));
    if (normalizedLimit >= 1) wipLimit[status] = normalizedLimit;
  }
  return { ...normalized, wipLimit };
}

/** Item 115（P1-1）：设置列宽（px；null 清除 = 恢复自适应）；钳制在 220–560。 */
export function setBoardColumnWidth(
  prefs: TodoBoardPrefs,
  status: TodoStatus,
  width: number | null
): TodoBoardPrefs {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const columnWidths = { ...normalized.columnWidths };
  if (width === null || !Number.isFinite(width)) {
    delete columnWidths[status];
  } else {
    columnWidths[status] = Math.min(
      TODO_BOARD_COLUMN_MAX_WIDTH,
      Math.max(TODO_BOARD_COLUMN_MIN_WIDTH, Math.round(width))
    );
  }
  return { ...normalized, columnWidths };
}

/** Item 115（P1-1）：应用列宽预设（窄 / 中 / 宽；null = 恢复默认自适应）。 */
export function setBoardColumnWidthPreset(
  prefs: TodoBoardPrefs,
  status: TodoStatus,
  preset: TodoBoardColumnWidthPreset | null
): TodoBoardPrefs {
  return setBoardColumnWidth(
    prefs,
    status,
    preset === null ? null : TODO_BOARD_COLUMN_WIDTH_PRESETS[preset]
  );
}

/** 已配置列宽对应的预设名（未配置 / 非预设值返回 null）。 */
export function columnWidthPresetOf(
  prefs: TodoBoardPrefs,
  status: TodoStatus
): TodoBoardColumnWidthPreset | null {
  const width = normalizeTodoBoardPrefs(prefs).columnWidths[status];
  if (typeof width !== 'number') return null;
  for (const preset of Object.keys(TODO_BOARD_COLUMN_WIDTH_PRESETS) as TodoBoardColumnWidthPreset[]) {
    if (TODO_BOARD_COLUMN_WIDTH_PRESETS[preset] === width) return preset;
  }
  return null;
}

/** 切换卡片显示字段。 */
export function toggleBoardCardField(
  prefs: TodoBoardPrefs,
  field: keyof TodoBoardCardFields
): TodoBoardPrefs {
  const normalized = normalizeTodoBoardPrefs(prefs);
  return {
    ...normalized,
    cardFields: { ...normalized.cardFields, [field]: !normalized.cardFields[field] },
  };
}

/** 设置卡片密度。 */
export function setBoardDensity(prefs: TodoBoardPrefs, density: TodoBoardDensity): TodoBoardPrefs {
  return { ...normalizeTodoBoardPrefs(prefs), density };
}

/** 是否与默认偏好完全一致（用于触发按钮的 active 圆点）。 */
export function isDefaultTodoBoardPrefs(prefs: TodoBoardPrefs): boolean {
  const normalized = normalizeTodoBoardPrefs(prefs);
  const base = normalizeTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS);
  return JSON.stringify(normalized) === JSON.stringify(base);
}

/**
 * 按状态分组（组内保持输入顺序，即筛选 / 搜索 / 排序后的稳定顺序）。
 * 列顺序由 `statuses` 决定；同一状态内不做二次排序。
 */
export function groupTodoBoardItems<T>(
  items: readonly T[],
  statusOf: (item: T) => TodoStatus,
  statuses: readonly TodoStatus[] = TODO_BOARD_STATUSES
): Array<{ status: TodoStatus; items: T[] }> {
  const buckets = new Map<TodoStatus, T[]>();
  for (const status of statuses) buckets.set(status, []);
  for (const item of items) {
    const status = normalizeTodoStatus(statusOf(item));
    if (!buckets.has(status)) buckets.set(status, []);
    buckets.get(status)!.push(item);
  }
  return statuses.map((status) => ({ status, items: buckets.get(status) ?? [] }));
}
