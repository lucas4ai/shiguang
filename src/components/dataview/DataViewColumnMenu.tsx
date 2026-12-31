/**
 * DataView 表头列菜单（design.md §24.6.1 #3 · Item 157）。
 *
 * 列头 hover / focus / 右键 → 菜单（role="menu"）：
 * 升序 / 降序（view.sort + aria-sort）/ 隐藏此列（view.fields.hidden）/
 * 按此列分组（groupable + supportsGroupBy，否则禁用并给可见原因）/ 字段配置（复用工具条面板）/
 * 自适应列宽（autoFit，同列宽手柄双击）。
 * 全部复用宿主回调，不新造视图状态源；Esc 关闭并归还焦点到列菜单触发器。
 */
import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, EyeOff, Layers, MoveHorizontal, Settings2 } from 'lucide-react';

export interface DataViewColumnMenuActions {
  sortAsc: () => void;
  sortDesc: () => void;
  hide: () => void;
  group: () => void;
  fields: () => void;
  autoFit: () => void;
}

export interface DataViewColumnMenuProps {
  label: string;
  grouped: boolean;
  canHide: boolean;
  canGroup: boolean;
  groupReason?: string;
  /** 键盘/点击打开时把焦点落到首项（hover 打开不抢焦点）。 */
  focusOnMount?: boolean;
  actions: DataViewColumnMenuActions;
  onClose: (restoreFocus?: boolean) => void;
}

interface MenuItemSpec {
  action: string;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
  title?: string;
  onSelect: () => void;
}

export function DataViewColumnMenu({
  label,
  grouped,
  canHide,
  canGroup,
  groupReason,
  focusOnMount = false,
  actions,
  onClose,
}: DataViewColumnMenuProps) {
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (focusOnMount) itemRefs.current[0]?.focus();
  }, [focusOnMount]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      const items = itemRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
      if (items.length === 0) return;
      const current = items.findIndex((el) => el === document.activeElement);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = (Math.max(0, current) + delta + items.length) % items.length;
      items[current < 0 ? (delta > 0 ? 0 : items.length - 1) : nextIndex]?.focus();
    }
  };

  const groupDisabled = !grouped && !canGroup;
  const items: MenuItemSpec[] = [
    {
      action: 'sort-asc',
      label: '升序',
      icon: <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      onSelect: actions.sortAsc,
    },
    {
      action: 'sort-desc',
      label: '降序',
      icon: <ArrowDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      onSelect: actions.sortDesc,
    },
    {
      action: 'hide',
      label: '隐藏此列',
      icon: <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      disabled: !canHide,
      title: canHide ? undefined : '标题列不可隐藏',
      onSelect: actions.hide,
    },
    {
      action: 'group',
      label: grouped ? '取消分组' : '按此列分组',
      icon: <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      disabled: groupDisabled,
      title: groupDisabled ? groupReason ?? '该字段不支持分组' : undefined,
      onSelect: actions.group,
    },
    {
      action: 'fields',
      label: '字段配置…',
      icon: <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      onSelect: actions.fields,
    },
    {
      action: 'autofit',
      label: '自适应列宽',
      icon: <MoveHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
      onSelect: actions.autoFit,
    },
  ];

  return (
    <div
      data-column-menu
      role="menu"
      aria-label={`列「${label}」菜单`}
      onKeyDown={handleKeyDown}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="sg-dataview-menu rounded-md border border-line-strong bg-surface-2 p-1 text-left shadow-[var(--sg-shadow-popover)]"
    >
      {items.map((item, index) => (
        <button
          key={item.action}
          ref={(el) => {
            itemRefs.current[index] = el;
          }}
          type="button"
          role="menuitem"
          data-column-action={item.action}
          disabled={item.disabled}
          title={item.title}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (item.disabled) return;
            item.onSelect();
          }}
          className="flex h-7 w-full items-center gap-1.5 rounded-sm px-1.5 text-left text-meta font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
        >
          {item.icon}
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        </button>
      ))}
    </div>
  );
}
