/**
 * 看板（Board）纯逻辑：拖拽跨列时的待定列映射、落点解析。
 *
 * 独立于 React / dnd-kit，便于单测（`boardUtils.test.ts`）与 Board 复用：
 * - 拖拽过程中每跨过一列就把 itemId → targetColumnId 记进 pending，画布用
 *   `applyBoardPending` 立即重排（乐观反馈，不等待持久化）；
 * - 松手时 `resolveBoardDropTarget` 解析最终列，交给宿主 onMove 持久化。
 */

export interface BoardColumnData<T> {
  id: string;
  items: readonly T[];
}

export type BoardPendingMoves = Readonly<Record<string, string>>;

/**
 * 按 pending（itemId → 目标列）把列内条目重排到目标列。
 * 目标列不存在（被筛选掉）时保留在原列，避免条目凭空消失。
 */
export function applyBoardPending<T>(
  columns: readonly BoardColumnData<T>[],
  pending: BoardPendingMoves,
  getId: (item: T) => string
): BoardColumnData<T>[] {
  if (Object.keys(pending).length === 0) return columns.map((col) => ({ ...col, items: [...col.items] }));
  const columnIds = new Set(columns.map((col) => col.id));
  const bucket = new Map<string, T[]>();
  for (const col of columns) bucket.set(col.id, []);
  for (const col of columns) {
    for (const item of col.items) {
      const wanted = pending[getId(item)];
      const target = wanted && columnIds.has(wanted) ? wanted : col.id;
      bucket.get(target)?.push(item);
    }
  }
  return columns.map((col) => ({ ...col, items: bucket.get(col.id) ?? [] }));
}

/** 条目当前所在列（优先采用 pending 中的乐观列）。 */
export function boardColumnOfItem<T>(
  columns: readonly BoardColumnData<T>[],
  itemId: string,
  getId: (item: T) => string,
  pending: BoardPendingMoves = {}
): string | null {
  const pendingTarget = pending[itemId];
  if (pendingTarget && columns.some((col) => col.id === pendingTarget)) return pendingTarget;
  for (const col of columns) {
    if (col.items.some((item) => getId(item) === itemId)) return col.id;
  }
  return null;
}

/**
 * 解析 dnd-kit `over.id` 对应的列：over 可以是列 id（droppable 列），
 * 也可以是某个条目 id（兼容未来把卡片也注册为 droppable 的场景）。
 */
export function resolveBoardDropTarget<T>(
  columns: readonly BoardColumnData<T>[],
  overId: string | null | undefined,
  getId: (item: T) => string,
  pending: BoardPendingMoves = {}
): string | null {
  if (!overId) return null;
  if (columns.some((col) => col.id === overId)) return overId;
  return boardColumnOfItem(columns, overId, getId, pending);
}
