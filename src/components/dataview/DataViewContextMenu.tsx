/**
 * DataView 右键菜单（design.md §24.6.1 #4 · Item 157）。
 *
 * 单元格 / 行 / 分组行右键 → `role="menu"`（`[data-dataview-context-menu]`）：
 * 打开详情 / 复制值 / 隐藏此列 / 按此列分组 / 升序·降序（分组行：展开·折叠分组）。
 * Esc / 点击空白 / 滚动 / resize 关闭；关闭后焦点归还触发目标（由宿主 `onClose` 负责）。
 * 行内 checkbox / 手柄 / 输入框的右键由宿主过滤，不拦截。
 */
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';

export interface DataViewContextMenuAction {
  id: string;
  label: string;
  disabled?: boolean;
  title?: string;
  onSelect: () => void;
}

export interface DataViewContextMenuProps {
  x: number;
  y: number;
  label: string;
  actions: DataViewContextMenuAction[];
  onClose: () => void;
}

const MENU_ESTIMATE_WIDTH = 190;
const MENU_ESTIMATE_HEIGHT = 240;

export function DataViewContextMenu({ x, y, label, actions, onClose }: DataViewContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    itemRefs.current.find((el) => Boolean(el) && !el!.disabled)?.focus();
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(event.target as Node)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    const onDismiss = () => onClose();
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('scroll', onDismiss, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('scroll', onDismiss, true);
    };
  }, [onClose]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    event.stopPropagation();
    const items = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
    if (items.length === 0) return;
    const current = items.findIndex((el) => el === document.activeElement);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (Math.max(0, current) + delta + items.length) % items.length;
    items[current < 0 ? (delta > 0 ? 0 : items.length - 1) : nextIndex]?.focus();
  };

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 900;
  const left = Math.max(8, Math.min(x, viewportW - MENU_ESTIMATE_WIDTH - 8));
  const top = Math.max(8, Math.min(y, viewportH - MENU_ESTIMATE_HEIGHT - 8));

  return (
    <div
      ref={menuRef}
      data-dataview-context-menu
      role="menu"
      aria-label={label}
      onKeyDown={handleMenuKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      style={{ position: 'fixed', left, top, zIndex: 60 }}
      className="min-w-[184px] rounded-md border border-line-strong bg-surface-2 p-1 text-left shadow-[var(--sg-shadow-popover)]"
    >
      {actions.map((action, index) => (
        <button
          key={action.id}
          ref={(el) => {
            itemRefs.current[index] = el;
          }}
          type="button"
          role="menuitem"
          data-context-action={action.id}
          disabled={action.disabled}
          title={action.title}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (action.disabled) return;
            action.onSelect();
            onClose();
          }}
          className="flex h-7 w-full items-center gap-1.5 rounded-sm px-1.5 text-left text-meta font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
        >
          <span className="min-w-0 flex-1 truncate">{action.label}</span>
        </button>
      ))}
    </div>
  );
}
