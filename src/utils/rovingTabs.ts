/**
 * Tablist 键盘规范（P0-11 ⑥）。
 *
 * 统一的 roving tabindex 语义：整组只有一个 `tabIndex=0`（当前选中项），其余 `-1`，
 * `←/→/Home/End` 切换并把焦点移到新的选中项。`UnderlineTabBar` 与 SearchView
 * 首屏的 pill 组都用这一份判断，避免两处各写一套。
 */

export interface RovingTabKeyEvent {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

/** 返回焦点应移到的索引（`null` = 不接管该按键）。 */
export function getRovingTabIndex(
  currentIndex: number,
  event: RovingTabKeyEvent,
  total: number
): number | null {
  if (total <= 0) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (currentIndex + 1 + total) % total;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (currentIndex - 1 + total) % total;
    case 'Home':
      return 0;
    case 'End':
      return total - 1;
    default:
      return null;
  }
}

/** roving tabindex：只有选中项进 Tab 序列。 */
export function rovingTabIndex(isActive: boolean): 0 | -1 {
  return isActive ? 0 : -1;
}
