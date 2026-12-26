/**
 * 详情页返回列表后的焦点归还（P2-1 / mainstream C4）。
 *
 * 详情页（`DetailScaffold`）`Esc` / 「返回X」→ 回到列表后，焦点必须落回**打开它的那一行**
 * （Notion / Google Calendar / Apple Photos 同款语义：退回一步不丢键盘位置）。
 *
 * 列表行统一带 `data-object-row="<object_id>"`（todo / media / idea / task / clip /
 * bill / event / contact / note / 自定义对象），这里只做「找到可见的那一行并聚焦」：
 * - keep-alive 隐藏 pane（`[hidden]` 子树）里的同名行跳过；
 * - 行本身不是原生可聚焦元素（例如 `TodoRow` 的 `div`）时，聚焦行内第一个可聚焦后代
 *   （复选框 / 主按钮），保证 Tab 继续走列表而不是落回 `<body>`；
 * - 列表尚未重新渲染时用 `requestAnimationFrame` 重试几帧（不超过 10 帧）。
 */

export const OBJECT_ROW_ATTR = 'data-object-row';

/** 原生可聚焦选择器（行自身或行内第一个）。 */
const FOCUSABLE_SELECTOR =
  'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** 元素可见（不在 `[hidden]` 子树内且有布局盒）。与 objectShortcuts 的判定同源。 */
function isVisible(el: RowLike): boolean {
  if (el.closest('[hidden]')) return false;
  const he = el as HTMLElement;
  if (typeof he.getClientRects === 'function' && he.getClientRects().length === 0) return false;
  return true;
}

/**
 * 纯判定：`Esc` 是否应该「退回列表」。
 * 弹层（`role="dialog"`：表单 / 灯箱 / 快捷键总表…）自己处理 `Esc`，这里不接管；
 * 输入法合成期的 `Esc`（取消候选词）同样不接管。
 */
export function shouldBackOnEscape(event: {
  key: string;
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  if (event.key !== 'Escape') return false;
  return !(event.isComposing === true || event.keyCode === 229);
}

/** `findObjectRow` 需要的最小行接口（真实 `HTMLElement` 天然满足，单测可用桩）。 */
export interface RowLike {
  getAttribute(name: string): string | null;
  closest(selector: string): unknown;
  getClientRects(): ArrayLike<unknown>;
}

/** 在给定行集合里找到目标对象对应的可见行（纯 DOM 遍历，便于断言）。 */
export function findObjectRow<T extends RowLike>(
  rows: ArrayLike<T>,
  objectId: string
): T | null {
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row || row.getAttribute(OBJECT_ROW_ATTR) !== objectId) continue;
    if (!isVisible(row)) continue;
    return row;
  }
  return null;
}

/** `resolveRowFocusTarget` 需要的最小行接口。 */
export interface FocusRowLike extends RowLike {
  matches(selector: string): boolean;
  querySelector(selector: string): unknown;
}

/** 行内应被聚焦的元素：行自身可聚焦则用行，否则第一个可聚焦后代。 */
export function resolveRowFocusTarget<T extends FocusRowLike>(
  row: T
): HTMLElement | T | null {
  if (row.matches(FOCUSABLE_SELECTOR)) return row;
  return (row.querySelector(FOCUSABLE_SELECTOR) as HTMLElement | null) ?? null;
}

/**
 * 焦点归还：等列表重新渲染后聚焦 `data-object-row="<objectId>"` 那一行。
 * 返回 `true` 表示已挂上重试（实际聚焦异步发生在下一帧）。
 */
export function focusObjectRow(objectId: string | null | undefined): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !objectId) {
    return false;
  }
  let remaining = 10;
  const attempt = (): void => {
    const row = findObjectRow(document.querySelectorAll<HTMLElement>(`[${OBJECT_ROW_ATTR}]`), objectId);
    if (row) {
      const target = resolveRowFocusTarget(row) as HTMLElement | null;
      if (target) {
        target.focus();
        if (typeof target.scrollIntoView === 'function') {
          const reduce =
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          target.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
        }
      }
      return;
    }
    remaining -= 1;
    if (remaining > 0) window.requestAnimationFrame(attempt);
  };
  window.requestAnimationFrame(attempt);
  return true;
}
