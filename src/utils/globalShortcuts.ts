/**
 * 全局快捷键 Top10（P1-10）：一个 window keydown 监听器统一注册，
 * 全部判定走 `objectShortcuts.ts`（R-8：单文件可审计）。
 *
 * - ⌘/Ctrl+K 全局查找：跳到检索页并聚焦统一输入框（4 个页面同一输入）；
 * - ⌘/Ctrl+Z  撤回最近一次处理：只在 30s UndoBatch 窗口内生效，
 *   窗口外 no-op + 轻提示（mainstream C5 / Todoist 同款窗口语义）；
 * - N         聚焦当前可见 composer（不开模态、不填表单）；
 * - T         今天：当前页日历可用（「今天」按钮存在）时回到今天；
 * - V         循环当前对象页视图（列表 ⇄ 看板 ⇄ 日历…）；
 * - ?         只读快捷键总表（ShortcutHelp）。
 *
 * App 通过 `installGlobalShortcuts` 接线：回调全部可空，App 级只加一个
 * useEffect 挂载（冲突面最小化）；卸载时原样移除监听器。
 */
import {
  hasOpenDialog,
  isCompositionKeyEvent,
  isEditableTarget,
  isFindChord,
  isHelpKey,
  isNewChord,
  isPlainLetterKey,
  isUndoChord,
  clickVisibleTodayButton,
  cycleObjectViewViaDom,
  focusUnifiedSearchInput,
  focusVisibleComposerTextarea,
  shouldBlockShortcut,
} from './objectShortcuts';

export interface GlobalShortcutCallbacks {
  /** ⌘/Ctrl+K：跳转检索页（App 里 `navigateView('search')`）。 */
  onFind?: () => void;
  /** ⌘/Ctrl+N：打开新建对象弹窗（默认当前对象类型，光标进输入框）。 */
  onNew?: () => void;
  /** ⌘/Ctrl+Z：撤回最近 UndoBatch（App 里复用「拒绝」链路）；返回是否真的撤了。 */
  onUndo?: () => boolean | Promise<boolean>;
  /** 轻提示（窗口外 / 撤回失败等），走既有 toast 通道。 */
  notify?: (message: string) => void;
  /** ? 快捷键总表开 / 关（App 里 setState）。 */
  onToggleHelp?: () => void;
}

/** 执行一次 ⌘Z 的完整语义（App 的 onUndo 回调内部复用同一个函数）。 */
export type UndoExecutor = () => boolean | Promise<boolean>;

interface ShortcutContext {
  /** 当前是否在检索页（⌘K 已聚焦输入框时不再重复跳页）。 */
  isSearchView: () => boolean;
  onFind?: () => void;
  onNew?: () => void;
  onUndo?: UndoExecutor;
  notify?: (message: string) => void;
  onToggleHelp?: () => void;
}

export const UNDO_OUTSIDE_WINDOW_HINT = '30 秒撤销窗口内没有可撤回的处理结果。';

async function runUndo(context: ShortcutContext): Promise<void> {
  if (!context.onUndo) return;
  let undone = false;
  try {
    undone = (await context.onUndo()) === true;
  } catch {
    undone = false;
  }
  if (!undone && context.notify) context.notify(UNDO_OUTSIDE_WINDOW_HINT);
}

export function createGlobalShortcutHandler(
  getContext: () => ShortcutContext
): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent) => {
    // 任一可见弹层打开 → 快捷键整体停用（在弹层里打字 / 操作不受干扰）。
    if (hasOpenDialog()) return;
    const target = event.target;
    const context = getContext();

    if (isFindChord(event)) {
      // ⌘K 在输入框里也生效（主流行为：随时呼出查找）。
      event.preventDefault();
      if (!context.isSearchView()) context.onFind?.();
      // 已在检索页时也聚焦一次（可能焦点已移走），失败不提示。
      focusUnifiedSearchInput();
      return;
    }

    if (isNewChord(event)) {
      // ⌘/Ctrl+N 在输入框里也生效（随时快速新建），但 IME 合成期屏蔽。
      if (isCompositionKeyEvent(event)) return;
      event.preventDefault();
      context.onNew?.();
      return;
    }

    if (isUndoChord(event)) {
      // ⌘Z 在输入框里也生效（Todoist/Linear 同款）：撤回最近一次处理。
      // preventDefault 同时阻止了 textarea 的文本级 undo，单一语义不冲突。
      if (isCompositionKeyEvent(event)) return;
      event.preventDefault();
      void runUndo(context);
      return;
    }

    if (isHelpKey(event)) {
      if (shouldBlockShortcut(event, target)) return;
      event.preventDefault();
      context.onToggleHelp?.();
      return;
    }

    // 单字母键（N / T / V）：输入框 / contenteditable / 合成期一律屏蔽。
    if (shouldBlockShortcut(event, target)) return;
    if (isEditableTarget(target)) return;

    if (isPlainLetterKey(event, 'n')) {
      event.preventDefault();
      if (focusVisibleComposerTextarea()) return;
      // 没有 composer 的页面（objects/history/settings…）不拦截默认行为。
      return;
    }

    if (isPlainLetterKey(event, 't')) {
      event.preventDefault();
      // 日历可用（可见「今天」按钮）才有动作；其余页面 no-op。
      if (!clickVisibleTodayButton()) {
        // 恢复浏览器默认行为对应的按键语义：无默认行为，安全。
      }
      return;
    }

    if (isPlainLetterKey(event, 'v')) {
      event.preventDefault();
      // 无视图条（单视图页面）→ no-op。
      cycleObjectViewViaDom();
      return;
    }
  };
}

export interface GlobalShortcutsController {
  dispose: () => void;
}

/** App 级唯一挂载点：`useEffect(() => installGlobalShortcuts({...}), deps)`。 */
export function installGlobalShortcuts(
  getContext: () => ShortcutContext
): GlobalShortcutsController {
  const handler = createGlobalShortcutHandler(getContext);
  window.addEventListener('keydown', handler);
  return {
    dispose: () => {
      window.removeEventListener('keydown', handler);
    },
  };
}
