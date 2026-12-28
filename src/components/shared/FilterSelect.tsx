import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { CONTROL_TOKENS } from '../../design/designTokens';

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
 * 统一筛选/排序下拉（R5）：不再使用浏览器原生 select（各平台弹层风格不一致），
 * 触发按钮与视图切换 / 新建按钮共用 CONTROL_TOKENS（h-11 sm:h-7 / text-meta /
 * rounded-md / border-line），下拉 popover 统一内边距、行高、hover 与选中态。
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
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const activeLabel = options.find((option) => option.value === value)?.label ?? value;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      data-filter-select={name ?? ''}
      className={`flex min-w-0 w-full items-center gap-2 ${className}`.trim()}
    >
      {label && (
        <span className="w-10 shrink-0 text-meta leading-4 text-ink-muted">{label}</span>
      )}
      <div className="relative min-w-0 flex-1">
        <button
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
        <div
          id={menuId}
          role="listbox"
          aria-label={ariaLabel}
          hidden={!open}
          className={`absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto ${CONTROL_TOKENS.popover} p-1`}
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
        </div>
      </div>
    </div>
  );
}
