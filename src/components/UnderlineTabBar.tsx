import React, { useRef, type ComponentType } from 'react';
import { getNextTabIndex } from '../utils/progressiveNav';
import { OBJECT_SPACING } from '../design/designTokens';

export interface TabOption {
  id: string;
  label: string;
  count?: number;
  icon?: ComponentType<{ className?: string }>;
  /** 计数为 0 的选项仍渲染但不进 Tab 序列（`disabled`）。 */
  disabled?: boolean;
}

interface UnderlineTabBarProps {
  items: TabOption[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  rightSlot?: React.ReactNode;
  /** 页头内嵌模式：无下边框、行高 44/32，和 CTA 共享一行 chrome。 */
  inline?: boolean;
  /**
   * 语义锚点（`data-role="view"` / `"filter"` / `"tier"`）：手机端布局降级需要
   * 区分「视图切换 / 状态过滤 / 日历档位」三套 tablist（断言与样式钩子）。
   */
  role?: 'view' | 'filter' | 'tier';
  /** 外层附加类（如手机端布局降级的响应式隐藏）。 */
  className?: string;
}

/**
 * Apple HIG Segmented controls：等宽成组的相邻视图/范围切换，
 * 选中段以实心胶囊 + 轻阴影抬升；取消旧版滑动下划线（消除重排与闪烁）。
 * 移动端每段热区 ≥44px，桌面 28px；支持 ←/→/Home/End roving tabindex。
 */
export function UnderlineTabBar({
  items,
  activeId,
  onChange,
  ariaLabel,
  rightSlot,
  inline = false,
  role,
  className = '',
  // 调用方以 JSX 属性 `data-role="filter"` 传入（非 `role` prop），这里从原始 props 取。
  ...rest
}: UnderlineTabBarProps & { 'data-role'?: 'view' | 'filter' | 'tier' }) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = getNextTabIndex(index, e.key, items.length);
    if (next === null) return;
    e.preventDefault();
    const target = items[next];
    if (target) {
      onChange(target.id);
      tabRefs.current[next]?.focus();
    }
  };

  return (
    <div
      data-chrome
      data-list-tabs={inline ? 'inline' : 'row'}
      data-role={rest['data-role'] ?? role}
      className={`flex min-w-0 max-w-full items-center justify-between ${OBJECT_SPACING.headerGap} ${className}`.trim()}
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="sg-segment flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto no-scrollbar max-w-full rounded-lg bg-surface-muted/80 p-0.5"
      >
        {items.map((item, index) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={item.disabled === true}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(item.id)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={`sg-segment__item inline-flex h-11 sm:h-[var(--control-height-md)] flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-body font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40 ${
                active
                  ? 'border border-hairline-strong bg-surface-2 text-ink shadow-[var(--sg-elevated-highlight),0_1px_3px_rgba(0,0,0,0.10)] dark:shadow-[var(--sg-elevated-highlight),0_1px_3px_rgba(0,0,0,0.45)]'
                  : 'text-ink-muted hover:bg-surface-3 hover:text-ink active:bg-surface-4'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {item.icon && <item.icon className="h-4 w-4 shrink-0" />}
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`text-meta tabular-nums ${
                    active ? 'text-ink font-semibold' : 'text-ink-muted/80'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {rightSlot && (
        <div className={`flex shrink-0 items-center ${OBJECT_SPACING.actionGap}`}>{rightSlot}</div>
      )}
    </div>
  );
}
