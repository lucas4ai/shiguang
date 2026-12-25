/**
 * 右下角 Toast 的纯状态机（便于单测）：
 * - 追加时按 id 去重（同一 id 替换为新内容）；
 * - 超过上限时丢弃最旧的一条（返回值里带出 dropped，调用方据此清理撤销批次）；
 * - 移除只按 id 过滤，不改动其它同时到达的 toast。
 */
export const MAX_VISIBLE_TOASTS = 4;

export interface ToastIdentity {
  id: string;
}

export function appendToast<T extends ToastIdentity>(
  list: readonly T[],
  toast: T,
  max: number = MAX_VISIBLE_TOASTS
): { list: T[]; dropped: T[] } {
  const next = [...list.filter((item) => item.id !== toast.id), toast];
  if (next.length <= max) return { list: next, dropped: [] };
  const overflow = next.length - max;
  return { list: next.slice(overflow), dropped: next.slice(0, overflow) };
}

export function removeToast<T extends ToastIdentity>(
  list: readonly T[],
  id: string
): T[] {
  return list.filter((item) => item.id !== id);
}

/**
 * 多对象结果 toast 的「按对象分行」条目（ADR-006/ADR-004 §6）。
 * 有 lines 时 ToastCard 一行渲染一个对象，每行末尾各自带「查看」按钮。
 */
export type ToastLineAction = 'created' | 'updated' | 'deleted' | 'reminded';

export interface ToastLine {
  /** 分组动作：created→新增 / updated→更新 / deleted→删除 / reminded→提醒（ADR-015）。
   * `deleted` 与 `reminded` 的分组标题在 Toast 层复用（`ToastLineGroup.action`）。 */
  action: ToastLineAction;
  /** 对象类型标签（待办 / 联系人 / 账单…）。 */
  specLabel: string;
  /** 对象标题 + 关键字段摘要（≤60 字）。 */
  text: string;
  /** 该行对应对象 id（点击「查看」跳转）。 */
  objectId?: string;
}

export const TOAST_LINE_GROUP_LABELS: Record<ToastLineAction, string> = {
  created: '新增',
  updated: '更新',
  deleted: '删除',
  reminded: '到点提醒',
};

/** Canonical action-group order used for rendering. */
export const TOAST_LINE_GROUP_ORDER: readonly ToastLineAction[] = [
  'created',
  'updated',
  'deleted',
  'reminded',
];

export interface ToastLineGroup<T extends ToastLine = ToastLine> {
  action: ToastLineAction;
  label: string;
  lines: T[];
  hiddenCount: number;
}

/**
 * Groups lines by action (新增/更新/删除) in canonical order and caps each
 * group at `max` visible lines with an「等 N 条」overflow marker.
 */
export function groupToastLines<T extends ToastLine>(
  lines: readonly T[],
  max: number = MAX_VISIBLE_TOAST_LINES
): ToastLineGroup<T>[] {
  const groups: ToastLineGroup<T>[] = [];
  for (const action of TOAST_LINE_GROUP_ORDER) {
    const actionLines = lines.filter((line) => line.action === action);
    if (actionLines.length === 0) continue;
    const { visible, hiddenCount } = sliceToastLines(actionLines, max);
    groups.push({ action, label: TOAST_LINE_GROUP_LABELS[action], lines: visible, hiddenCount });
  }
  // 未知 action（未来扩展）兜底成「更新」组之后附加，不丢行。
  const known = new Set(TOAST_LINE_GROUP_ORDER);
  const unknown = lines.filter((line) => !known.has(line.action as ToastLineAction));
  if (unknown.length > 0) {
    const { visible, hiddenCount } = sliceToastLines(unknown, max);
    groups.push({ action: 'updated', label: TOAST_LINE_GROUP_LABELS.updated, lines: visible, hiddenCount });
  }
  return groups;
}

export const MAX_VISIBLE_TOAST_LINES = 4;

/** Splits lines into the visible prefix (≤max) and the hidden overflow count. */
export function sliceToastLines<T>(
  lines: readonly T[],
  max: number = MAX_VISIBLE_TOAST_LINES
): { visible: T[]; hiddenCount: number } {
  if (max <= 0) return { visible: [], hiddenCount: lines.length };
  if (lines.length <= max) return { visible: [...lines], hiddenCount: 0 };
  return { visible: lines.slice(0, max), hiddenCount: lines.length - max };
}

/** Removes one line (default: first matching objectId / index) from a toast. */
export function removeToastLine<T extends ToastLine>(
  lines: readonly T[],
  target: { index?: number; objectId?: string }
): T[] {
  let index = typeof target.index === 'number' ? target.index : -1;
  if (index < 0 && target.objectId) {
    index = lines.findIndex((line) => line.objectId === target.objectId);
  }
  if (index < 0 || index >= lines.length) return [...lines];
  return lines.filter((_, i) => i !== index);
}
