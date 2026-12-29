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

/**
 * P1-3 ①：撤销窗口内的批次不被新通知挤掉（结果条常驻语义）。
 *
 * 与 `appendToast` 相同的追加 / 替换行为，但溢出丢弃时**先跳过 pinned 项**
 * （传入 `isPinned` 谓词，App 用「toast id 在撤销窗口内」判定）：
 * - pinned 条目永不因溢出被丢弃（它们背上还挂着 30s UndoBatch）；
 * - `MAX_VISIBLE_TOASTS` 只约束非撤销类通知（普通 notice 可以被挤掉）；
 * - 全部已 pinned 且仍然超限时（不可能：pinned ≤ undo 窗口数）才回退旧行为。
 *
 * 返回的 `dropped` 仍是「被挤掉的非撤销类通知」——调用方据比清理撤销批次
 * 的旧逻辑（`undoBatchesRef` 同步）对 pinned 项永远不触发，语义零变化。
 */
export function appendToastWithPin<T extends ToastIdentity>(
  list: readonly T[],
  toast: T,
  isPinned: (item: T) => boolean,
  max: number = MAX_VISIBLE_TOASTS
): { list: T[]; dropped: T[] } {
  const next = [...list.filter((item) => item.id !== toast.id), toast];
  if (next.length <= max) return { list: next, dropped: [] };
  const overflow = next.length - max;
  const evictable: T[] = [];
  const pinned: T[] = [];
  for (const item of next) {
    (isPinned(item) ? pinned : evictable).push(item);
  }
  // 全部都被 pin 住（不可能超过撤销窗口数）→ 不丢，直接返回超长列表。
  if (evictable.length === 0) return { list: next, dropped: [] };
  const droppableCount = Math.min(overflow, evictable.length);
  const dropped = evictable.slice(0, droppableCount);
  const droppedIds = new Set(dropped.map((item) => item.id));
  return {
    list: next.filter((item) => !droppedIds.has(item.id)),
    dropped,
  };
  // pinned 项天然保留在 list 中（顺序不变：仅移除被丢的非撤销通知）。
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


/**
 * R17（Owner 2026-12-29 追加 A）：AI 结果条默认一行摘要。
 * - 单对象：`已建待办：论文查重 · 截止 12-30 23:59`（行内「标题（摘要）」的括号改「 · 」）；
 * - 多对象：`新增 2 · 更新 1：待办「论文查重」、账单「OpenAI」 等 3 项`（取前两条标题）；
 * - 纯文本：去掉「已完成 AI 处理：」/「（原件已保存…）」套话，句号收成「 · 」，超长截断（详情展开看全文）。
 */
export function compactToastLineText(line: Pick<ToastLine, 'text'>): string {
  return line.text
    .replace(/（([^（）]*)）\s*$/u, (_m, inner: string) => ` · ${inner}`)
    .replace(/\s+/g, ' ')
    .trim();
}

const TOAST_ACTION_VERB: Record<ToastLineAction, string> = {
  created: '已建',
  updated: '已更新',
  deleted: '已删',
  reminded: '提醒',
};

export function buildToastSummary(toast: {
  text: string;
  lines?: readonly ToastLine[];
}): string {
  const lines = toast.lines ?? [];
  if (lines.length === 1) {
    const line = lines[0]!;
    return `${TOAST_ACTION_VERB[line.action]}${line.specLabel}：${compactToastLineText(line)}`;
  }
  if (lines.length > 1) {
    const count = (action: ToastLineAction) => lines.filter((l) => l.action === action).length;
    const parts = [
      count('created') > 0 ? `新增 ${count('created')}` : '',
      count('updated') > 0 ? `更新 ${count('updated')}` : '',
      count('deleted') > 0 ? `删除 ${count('deleted')}` : '',
      count('reminded') > 0 ? `提醒 ${count('reminded')}` : '',
    ].filter(Boolean);
    const head = lines
      .slice(0, 2)
      .map((line) => {
        const title = line.text.split(/[（(]/)[0]!.trim() || line.specLabel;
        return `${line.specLabel}「${title}」`;
      })
      .join('、');
    const suffix = lines.length > 2 ? ` 等 ${lines.length} 项` : '';
    return `${parts.join(' · ') || '已处理'}：${head}${suffix}`;
  }
  const cleaned = toast.text
    .replace(/^已完成 AI 处理：/u, '')
    .replace(/[（(]原件已保存[^）)]*[）)]/gu, '')
    .replace(/[。\n]+/gu, ' · ')
    .replace(/ ·\s*$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || toast.text.trim();
  return base.length > 64 ? `${base.slice(0, 63)}…` : base;
}
