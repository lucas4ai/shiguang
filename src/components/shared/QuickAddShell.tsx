import { useEffect, useRef, type ReactNode } from 'react';
import { ArrowUp, Plus, Settings2 } from 'lucide-react';

export interface QuickAddDataAttrs {
  root?: Record<string, string>;
  input?: Record<string, string>;
  submit?: Record<string, string>;
  options?: Record<string, string>;
}

export interface QuickAddShellProps {
  /** 主输入值（标题）。 */
  value: string;
  onChange: (value: string) => void;
  /** 提交（Enter / 提交按钮）。 */
  onSubmit: () => void | Promise<void>;
  placeholder: string;
  ariaLabel: string;
  submitAriaLabel?: string;
  submitTitle?: string;
  /** 递增信号：变化时展开并聚焦输入框（工具条「新建 X」按钮触发）。 */
  focusSignal?: number;
  /** 展开态（由宿主 state 持有，聚焦自动展开、失焦且无草稿自动收起）。 */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** 有草稿内容（失焦 / Esc 时不自动收起）。 */
  hasDraft?: boolean;
  /** Esc 且无草稿被收起时调用（可清空宿主草稿）。 */
  onClear?: () => void;
  busy?: boolean;
  error?: string | null;
  /** 展开后显示的补充字段（优先级 / 截止 / 标签 / 时长等）。 */
  options?: ReactNode;
  /** 二级入口：完整字段弹窗（可选）。 */
  advancedLabel?: string;
  onOpenAdvanced?: () => void;
  dataAttrs?: QuickAddDataAttrs;
  className?: string;
}

/**
 * Item 115（P1-3）一行式复合新建输入原语（全对象页共用）：
 * - 常驻内容区底部一行（sticky bottom-0，作数据区的最后成员）；
 * - 聚焦展开补充字段（`options`），Enter 即创建、Esc 收起/清空；
 * - 失焦且无草稿自动收起；
 * - 待办 `TodoQuickAdd` 与通用 `ObjectQuickAdd` 共用同一交互与外观。
 */
export function QuickAddShell({
  value,
  onChange,
  onSubmit,
  placeholder,
  ariaLabel,
  submitAriaLabel,
  submitTitle,
  focusSignal = 0,
  expanded,
  onExpandedChange,
  hasDraft = false,
  onClear,
  busy = false,
  error,
  options,
  advancedLabel,
  onOpenAdvanced,
  dataAttrs,
  className = '',
}: QuickAddShellProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSignal <= 0) return;
    onExpandedChange(true);
    inputRef.current?.focus({ preventScroll: false });
    // 只在 focusSignal 变化时触发（onExpandedChange 由宿主稳定提供）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSignal]);

  const onBlurContainer = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    if (!hasDraft) onExpandedChange(false);
  };

  return (
    <div
      {...dataAttrs?.root}
      data-quick-add-expanded={expanded ? 'true' : undefined}
      onBlur={onBlurContainer}
      className={`sticky bottom-0 z-[5] min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] transition-shadow focus-within:shadow-[var(--sg-shadow-focus)] ${className}`.trim()}
    >
      <div className="flex min-h-11 items-center gap-2 px-2.5 sm:px-3">
        <Plus className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <input
          ref={inputRef}
          type="text"
          value={value}
          {...dataAttrs?.input}
          aria-label={ariaLabel}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => onExpandedChange(true)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              void onSubmit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              if (hasDraft) onClear?.();
              else onExpandedChange(false);
              inputRef.current?.blur();
            }
          }}
          className="min-w-0 flex-1 bg-transparent py-2 text-body text-ink placeholder:text-ink-muted focus:outline-none focus-visible:outline-none"
        />
        <button
          type="button"
          {...dataAttrs?.submit}
          aria-label={submitAriaLabel ?? '创建'}
          title={submitTitle ?? '创建（Enter）'}
          disabled={!value.trim() || busy}
          onClick={() => void onSubmit()}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-accent-solid text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-[var(--control-height-lg)] sm:w-[var(--control-height-lg)] sm:rounded-md"
        >
          <ArrowUp className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {expanded && (options || onOpenAdvanced) && (
        <div
          {...dataAttrs?.options}
          className="flex flex-wrap items-center gap-2 border-t border-line/70 bg-surface-muted/35 px-2.5 py-2 sm:px-3"
        >
          {options}
          {onOpenAdvanced && (
            <button
              type="button"
              data-quick-add-advanced
              onClick={(event) => {
                event.stopPropagation();
                onOpenAdvanced();
              }}
              title="打开完整字段弹窗"
              aria-label={advancedLabel ?? '更多字段（打开完整弹窗）'}
              className="inline-flex h-11 shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-body font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-[var(--control-height-md)]"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{advancedLabel ?? '更多字段'}</span>
            </button>
          )}
          {error && (
            <span role="alert" className="sg-error-text">
              {error}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
