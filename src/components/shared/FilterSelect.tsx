import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { CONTROL_TOKENS } from '../../design/designTokens';
import { Popover } from './Popover';

export interface FilterSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface FilterSelectProps {
  /** 弹层/行内左侧字段名（如「排序」「分类」）；可选。 */
  label?: string;
  value: string;
  options: ReadonlyArray<FilterSelectOption>;
  onChange: (value: string) => void;
  ariaLabel: string;
  /** 数据锚点前缀：`data-filter-select="<name>"`。 */
  name?: string;
  className?: string;
}

/**
 * 统一筛选/排序下拉（R5 / R10）：不再使用浏览器原生 select（各平台弹层风格不一致），
 * 触发按钮与视图切换 / 新建按钮共用 CONTROL_TOKENS（h-11 sm:h-7 / text-meta /
 * rounded-md / border-line）。
 *
 * R10：下拉 listbox 改为 portal 到 body + fixed 定位（`Popover`），宽度跟随触发按钮、
 * 贴视口底部自动上翻、内容超高内部滚动；不再被对象页 main / 筛选面板的 overflow 裁剪。
 * 键盘：打开后焦点落在选中项，↑↓ / Home / End 移动，Enter 选中，Esc/Tab 关闭并归还焦点。
 */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
  ariaLabel,
  name,
  className = '',
}: FilterSelectProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const activeLabel = options.find((option) => option.value === value)?.label ?? value;

  // 打开后焦点落在当前选中项（没有则首项），并滚进可视区；Esc 关闭时 Popover 归还焦点到触发按钮。
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const selected = panel.querySelector<HTMLButtonElement>(
      '[role="option"][aria-selected="true"]:not([disabled])'
    );
    const first = panel.querySelector<HTMLButtonElement>('[role="option"]:not([disabled])');
    const target = selected ?? first;
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  }, [open]);

  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel) return;
    if (event.key === 'Tab') {
      // 弹层挂在 body 末尾：Tab 不再把焦点丢到文档末尾，先关弹层并归还触发按钮。
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = Array.from(
      panel.querySelectorAll<HTMLButtonElement>('[role="option"]:not([disabled])')
    );
    if (items.length === 0) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === 'ArrowUp')
      next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    const target = items[next];
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <div
      data-filter-select={name ?? ''}
      className={`flex min-w-0 w-full items-center gap-2 ${className}`.trim()}
    >
      {label && (
        <span className="w-10 shrink-0 text-meta leading-4 text-ink-muted">{label}</span>
      )}
      <div className="relative min-w-0 flex-1">
        <button
          ref={triggerRef}
          type="button"
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={menuId}
          onClick={() => setOpen((v) => !v)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
              if (!open) {
                event.preventDefault();
                setOpen(true);
              }
            }
          }}
          className={`${CONTROL_TOKENS.trigger} w-full justify-between px-2.5 font-normal ${
            open ? 'border-accent/60 bg-accent-soft text-ink' : ''
          }`}
        >
          <span className="min-w-0 truncate">{activeLabel}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        <Popover
          open={open}
          onClose={() => setOpen(false)}
          anchorRef={triggerRef}
          panelRef={panelRef}
          id={menuId}
          role="listbox"
          ariaLabel={ariaLabel}
          align="start"
          side="bottom"
          offset={4}
          matchWidth
          maxHeight={240}
          autoFocus="none"
          className="sg-popover p-1"
          onKeyDown={onPanelKeyDown}
        >
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={selected}
                disabled={option.disabled}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`${CONTROL_TOKENS.option} ${
                  selected
                    ? 'bg-accent-soft font-medium text-accent'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                } disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </Popover>
      </div>
    </div>
  );
}
