/**
 * 对象页快捷键统一守卫与 DOM 落点（P1-10 / R-8）。
 *
 * 全部新增键位（⌘/Ctrl+K、⌘/Ctrl+Z、N、T、V、?）的判定都集中在本文件：
 * - 输入框 / textarea / select / contenteditable 聚焦时，单字母键一律屏蔽；
 * - IME 合成期（`isComposing` / `keyCode 229`）一律屏蔽；
 * - 任一弹层（`role="dialog"`：表单 / 灯箱 / 路由确认 / 快捷键总表…）打开时，
 *   全局快捷键整体停用，避免在弹层背后切视图或抢焦点。
 * 纯判定函数可直接单测；少量「可见元素」DOM 查询只在浏览器里执行（SSR 安全）。
 * （R-8：一个文件关闭全部新键位。）
 */

/** 结构化最小键事件（真实 KeyboardEvent 天然满足；node:test 可直接构造）。 */
export interface ShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** IME 合成中（DOM KeyboardEvent 原生字段）。 */
  isComposing?: boolean;
  /** 合成期旧式信号：Safari / 部分输入法发 keyCode 229。 */
  keyCode?: number;
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** 焦点落在可编辑元素（输入框 / textarea / select / contenteditable）上。 */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (EDITABLE_TAGS.has(el.tagName)) return true;
  if (el.isContentEditable === true) return true;
  return typeof el.closest === 'function' && Boolean(el.closest('[contenteditable="true"]'));
}

/** IME 合成期（含 Safari 合成刚结束的 keyCode 229 尾随事件）。 */
export function isCompositionKeyEvent(event: ShortcutKeyEvent): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

/** 单字母键统一守卫：可编辑焦点 / 合成期 → 屏蔽。 */
export function shouldBlockShortcut(event: ShortcutKeyEvent, target: EventTarget | null): boolean {
  return isEditableTarget(target) || isCompositionKeyEvent(event);
}

/** 无任何修饰键的裸字母键（`n`；Shift 产生的 `N` 不算——主流单字母键都不带 Shift）。 */
export function isPlainLetterKey(event: ShortcutKeyEvent, letter: string): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
  return /^[a-z]$/i.test(event.key) && event.key.toLowerCase() === letter;
}

/** `?`（Shift+/ 或直接产出 `?` 的布局）；不带 ⌘/Ctrl/Alt。 */
export function isHelpKey(event: ShortcutKeyEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return event.key === '?';
}

/** ⌘/Ctrl+K 全局查找（不带 Alt/Shift，避免与输入法/终端习惯冲突）。 */
export function isFindChord(event: ShortcutKeyEvent): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return false;
  return event.key.toLowerCase() === 'k';
}

/** ⌘/Ctrl+N 快速新建对象（不带 Alt/Shift；与浏览器新窗口冲突时由全局监听 preventDefault）。 */
export function isNewChord(event: ShortcutKeyEvent): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return false;
  return event.key.toLowerCase() === 'n';
}

/** ⌘/Ctrl+Z 撤回最近一次处理（不带 Alt/Shift）。 */
export function isUndoChord(event: ShortcutKeyEvent): boolean {
  if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return false;
  return event.key.toLowerCase() === 'z';
}

/** 循环序列的下一个下标：无选中 → 第一个；末尾 → 回绕到头。 */
export function pickNextCycleIndex(selectedIndex: number, length: number): number {
  if (length <= 0) return -1;
  if (selectedIndex < 0 || selectedIndex >= length) return 0;
  return (selectedIndex + 1) % length;
}

// ---------------------------------------------------------------------------
// 以下为可见性 DOM 落点（只在浏览器执行；全部跳过 `[hidden]` 的 keep-alive 隐藏 pane）。
// ---------------------------------------------------------------------------

/** 元素当前可见（不在 `[hidden]` 子树内且有布局盒）。 */
export function isVisibleElement(el: Element | null): boolean {
  if (!el || typeof document === 'undefined') return false;
  if (el.closest('[hidden]')) return false;
  const he = el as HTMLElement;
  if (typeof he.getClientRects === 'function' && he.getClientRects().length === 0) return false;
  return true;
}

/**
 * 任一可见 `role="dialog"` 打开时，全局快捷键整体停用
 * （对象表单 / 灯箱 / 路由确认 / 相机 / 快捷键总表…）。
 */
export function hasOpenDialog(): boolean {
  if (typeof document === 'undefined') return false;
  const dialogs = document.querySelectorAll('[role="dialog"]');
  for (const dialog of dialogs) {
    if (isVisibleElement(dialog)) return true;
  }
  return false;
}

/** 检索页统一搜索框（SearchView 固定 id，4 个页面 ⌘K 都聚焦它）。 */
export function focusUnifiedSearchInput(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const input = document.getElementById('unified-search-input') as HTMLInputElement | null;
  if (input) {
    if (!isVisibleElement(input)) {
      // keep-alive pane 尚未完成布局：rAF 轮询等待可见后聚焦。
      waitAndFocusSearchInput(input);
      return true;
    }
    input.focus();
    if (typeof input.select === 'function') input.select();
    return true;
  }
  // 刚 navigate 到检索页：React 尚未渲染（同 tick），元素不存在 →
  // rAF 轮询等它挂载（≤60 帧 ≈ 1s），挂载后聚焦同一输入框。
  waitAndFocusSearchInput(null);
  return true;
}

/** rAF 轮询：等待 `#unified-search-input` 出现并可见后聚焦（≤60 帧）。 */
function waitAndFocusSearchInput(el: HTMLInputElement | null): void {
  let remaining = 60;
  const attempt = (): void => {
    const target = el ?? (document.getElementById('unified-search-input') as HTMLInputElement | null);
    if (!target || !target.isConnected || !isVisibleElement(target)) {
      if (remaining > 0) {
        remaining -= 1;
        window.requestAnimationFrame(attempt);
      }
      return;
    }
    target.focus();
    if (typeof target.select === 'function') target.select();
  };
  window.requestAnimationFrame(attempt);
}

/**
 * 聚焦当前可见页的底部 composer（`N` 新建的唯一实现：不开模态、只交焦点）。
 * 首页 capture / 类型页 / 详情页 / 检索页的 ScopeComposer 都带
 * `data-scope-kind`；keep-alive 隐藏 pane 里的 composer 不可见，跳过。
 */
export function focusVisibleComposerTextarea(): boolean {
  if (typeof document === 'undefined') return false;
  const nodes = document.querySelectorAll('[data-scope-kind] textarea');
  let target: HTMLTextAreaElement | null = null;
  for (const node of nodes) {
    if (isVisibleElement(node)) target = node as HTMLTextAreaElement;
  }
  if (!target) return false;
  target.focus();
  const end = target.value.length;
  if (typeof target.setSelectionRange === 'function') target.setSelectionRange(end, end);
  return true;
}

/**
 * `V` 循环视图：点当前可见页视图条里的下一个 tab。
 * 视图条（ViewSwitcher / UnderlineTabBar / NotesView 按钮组）统一带
 * 「视图切换」aria-label（P2-5 后日程页也统一为「日程视图切换」），tab 由
 * aria-selected / aria-pressed 标记——点击即走组件自身的 setViewId（持久化 +
 * 动画零回归）。没有视图条的页面（账单 / 联系人单视图）no-op。
 */
const VIEW_SWITCHER_SELECTOR = '[aria-label*="视图切换"], [aria-label="日程视图"]';

export function cycleObjectViewViaDom(): boolean {
  if (typeof document === 'undefined') return false;
  const switchers = document.querySelectorAll(VIEW_SWITCHER_SELECTOR);
  let container: Element | null = null;
  for (const node of switchers) {
    if (isVisibleElement(node)) {
      container = node;
      break;
    }
  }
  if (!container) return false;
  const tabs = Array.from(container.querySelectorAll('button')).filter(
    (button) => isVisibleElement(button) && !button.hasAttribute('disabled')
  );
  if (tabs.length < 2) return false;
  const currentIdx = tabs.findIndex(
    (tab) => tab.getAttribute('aria-selected') === 'true' || tab.getAttribute('aria-pressed') === 'true'
  );
  const nextIdx = pickNextCycleIndex(currentIdx, tabs.length);
  const next = nextIdx >= 0 ? tabs[nextIdx] : null;
  if (!next) return false;
  (next as HTMLButtonElement).click();
  return true;
}

/**
 * `T` 今天：点当前可见日历的「今天」按钮（平台日历月/周视图提供）。
 * 只有日历视图可用时才有该按钮（「日历可用时」的判定即按钮存在）；否则 no-op。
 */
export function clickVisibleTodayButton(): boolean {
  if (typeof document === 'undefined') return false;
  const buttons = document.querySelectorAll('button');
  for (const button of buttons) {
    if (!isVisibleElement(button)) continue;
    if ((button.textContent ?? '').trim() !== '今天') continue;
    (button as HTMLButtonElement).click();
    return true;
  }
  return false;
}
