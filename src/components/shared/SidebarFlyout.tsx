/**
 * 左侧栏折叠态子项 flyout（design.md v3.0 §27.2 · Item 142）。
 *
 * 折叠 rail 不得内联展开分组（否则下方项垂直位移 ⇒ Owner 反馈的「鼠标要额外上下移动」）。
 * 分组项的子项改为绝对定位的 `SidebarFlyout`：
 * - 定位：`left = 当前可见侧栏右缘 + 4`、`top = 父项顶`（由调用方算好传入 anchor）；
 * - 几何：宽 180（`--sg-sidebar-flyout-w`）、项高 32、圆角 md 8、`surface-1` 不透明、
 *   1px hairline + `--sg-shadow-popover`、内边距 6、最多 8 项（超出内部滚动）；
 * - 选中子项：`surface-2` + `ink` + 左侧 2px `accent-solid` 竖条（h20）；
 * - 键盘：`role="menu"` / 子项 `role="menuitem"`；`↑/↓` roving、`Home/End`、`Esc` → `onClose`
 *   （调用方把焦点归还父项）；`focusOnMount` 时进入即聚焦当前子项（或首项）。
 */
import { useCallback, useEffect, useRef } from 'react';
import type { SidebarNavItem } from '../ProgressiveSidebar';

export interface SidebarFlyoutAnchor {
  left: number;
  top: number;
}

export interface SidebarFlyoutProps<T extends string = string> {
  items: ReadonlyArray<SidebarNavItem<T>>;
  activeId: T;
  anchor: SidebarFlyoutAnchor;
  parentLabel?: string;
  /** 键盘 / 点击打开时为 true：挂载即聚焦当前子项（或首项）。 */
  focusOnMount?: boolean;
  onSelect: (id: T) => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onClose?: () => void;
}

export function SidebarFlyout<T extends string>({
  items,
  activeId,
  anchor,
  parentLabel,
  focusOnMount = false,
  onSelect,
  onMouseEnter,
  onMouseLeave,
  onClose,
}: SidebarFlyoutProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const focusItemAt = useCallback((index: number) => {
    const count = items.length;
    if (count === 0) return;
    const next = ((index % count) + count) % count;
    itemRefs.current[next]?.focus();
  }, [items.length]);

  useEffect(() => {
    if (!focusOnMount) return;
    const activeIndex = items.findIndex((item) => item.id === activeId);
    focusItemAt(activeIndex >= 0 ? activeIndex : 0);
    // 仅在打开瞬间聚焦一次（items 引用变化不重复抢焦点）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusOnMount]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = itemRefs.current.findIndex((el) => el === document.activeElement);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusItemAt(currentIndex + 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusItemAt(currentIndex - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusItemAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusItemAt(items.length - 1);
        break;
      case 'Escape':
      case 'ArrowLeft':
        event.preventDefault();
        event.stopPropagation();
        onClose?.();
        break;
      default:
        break;
    }
  };

  return (
    <div
      ref={containerRef}
      data-sidebar-flyout
      role="menu"
      aria-label={parentLabel ? `${parentLabel} 子项` : '子项'}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onKeyDown={handleKeyDown}
      style={{ left: anchor.left, top: anchor.top, width: 'var(--sg-sidebar-flyout-w)' }}
      className="absolute z-50 max-h-[268px] overflow-y-auto rounded-md border border-line bg-surface p-1.5 shadow-[var(--sg-shadow-popover)] no-scrollbar"
    >
      <div className="flex flex-col gap-0.5">
        {items.slice(0, 8).map((item, index) => {
          const Icon = item.icon;
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              ref={(el) => {
                itemRefs.current[index] = el;
              }}
              type="button"
              role="menuitem"
              data-sidebar-flyout-item={item.id}
              data-active={active ? 'true' : undefined}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              tabIndex={-1}
              onClick={() => onSelect(item.id)}
              className={`relative flex h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-body transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active
                  ? 'bg-surface-2 font-medium text-ink'
                  : 'text-ink-secondary hover:bg-surface-3 hover:text-ink'
              }`}
            >
              {active && (
                <span
                  data-sidebar-active-bar
                  aria-hidden="true"
                  className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-accent-solid"
                />
              )}
              <span className="flex min-w-0 items-center gap-2">
                <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                <span className="truncate text-left">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.2 sg-text-2xs font-medium tabular-nums ${
                    active ? 'bg-surface-3 text-ink' : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
