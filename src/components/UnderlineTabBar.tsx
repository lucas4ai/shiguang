import React, { useCallback, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { getNextTabIndex } from '../utils/progressiveNav';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../design/designTokens';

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
  const trackRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [indicator, setIndicator] = useState<{ x: number; width: number; ready: boolean }>({
    x: 0,
    width: 0,
    ready: false,
  });

  const syncIndicator = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const idx = items.findIndex((item) => item.id === activeId);
    const el = idx >= 0 ? tabRefs.current[idx] : null;
    if (!el) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const x = el.offsetLeft;
    const width = el.offsetWidth;
    const ready = width > 0;
    setIndicator((prev) =>
      prev.x === x && prev.width === width && prev.ready === ready
        ? prev
        : { x, width, ready }
    );
  }, [activeId, items]);

  useLayoutEffect(() => {
    syncIndicator();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncIndicator);
    ro.observe(track);
    return () => ro.disconnect();
  }, [syncIndicator]);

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
      className={`flex min-w-0 max-w-full items-center justify-between ${OBJECT_SPACING.headerGap} ${
        inline ? '' : 'border-b border-line'
      } ${className}`.trim()}
    >
      <div
        ref={trackRef}
        role="tablist"
        aria-label={ariaLabel}
        className={`relative flex min-w-0 flex-1 items-center ${OBJECT_SPACING.toolbarItemGap} overflow-x-auto no-scrollbar max-w-full`}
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
              className={`relative inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40 ${
                inline
                  ? `${CONTROL_TOKENS.height} px-2.5 text-meta font-medium leading-4 rounded-md`
                  : `${CONTROL_TOKENS.height} px-2.5 text-meta font-medium leading-4 rounded-md`
              } ${active ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}
            >
              <span className="inline-flex items-center gap-1.5">
                {item.icon && <item.icon className="w-3.5 h-3.5 shrink-0" />}
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && (
                <span
                  className={`text-meta tabular-nums ${
                    active ? 'text-accent font-semibold' : 'text-ink-muted/80'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}

        <span
          aria-hidden="true"
          className="sg-tab-indicator sg-tab-indicator--thin"
          style={{
            opacity: indicator.ready ? 1 : 0,
            transform: `translate3d(${indicator.x}px, 0, 0) scaleX(${Math.max(1, indicator.width)})`,
          }}
        />
      </div>

      {rightSlot && (
        <div className={`flex shrink-0 items-center ${OBJECT_SPACING.actionGap}`}>{rightSlot}</div>
      )}
    </div>
  );
}
