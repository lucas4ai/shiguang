/**
 * Shared「时间线」view surface (Item 106): sticky date-group headers + per-group
 * item layout + granularity control. Reused by media (horizontal tile rows) and
 * note (vertical card stream) so both objects share one grouping / sticky口径.
 *
 * Layout invariant (Item 106 bug fix)：分组头是内容滚动容器
 * （`[data-object-content]`）内的 `sticky top-0`——不能用 `top-14` 之类的偏移，
 * 否则吸顶约束会把分组头往下推到首行内容上方，挡住第一张卡片的顶边。
 */
import { Fragment, type ReactNode } from 'react';
import {
  TIMELINE_GRANULARITIES,
  type TimelineGranularity,
  type TimelineGroup,
} from '../../utils/timelineUtils';

export interface ObjectTimelineProps<T> {
  groups: readonly TimelineGroup<T>[];
  getItemKey: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  /**
   * `row` = 组内横向滚动（视觉媒体缩略图）；`column` = 组内纵向堆叠（笔记流）。
   */
  layout?: 'row' | 'column';
  className?: string;
}

export function ObjectTimeline<T>({
  groups,
  getItemKey,
  renderItem,
  layout = 'row',
  className = '',
}: ObjectTimelineProps<T>) {
  return (
    <div data-object-timeline data-timeline-layout={layout} className={className}>
      {groups.map((group) => (
        <section
          key={group.key}
          data-timeline-group={group.key}
          aria-label={`${group.label}时间线`}
        >
          <div
            data-timeline-header
            className="sticky top-0 z-[5] -mx-1 mb-2 flex items-center gap-2 bg-canvas/95 px-1 py-1.5 backdrop-blur-sm"
          >
            <h3 className="text-body font-medium text-ink">{group.label}</h3>
            <span className="text-meta text-ink-muted tabular-nums">
              {group.items.length} 项
            </span>
          </div>
          <div
            data-timeline-items
            className={
              layout === 'row'
                ? 'flex gap-2 overflow-x-auto pb-2 no-scrollbar'
                : 'flex flex-col gap-2 pb-1'
            }
          >
            {group.items.map((item) => (
              <Fragment key={getItemKey(item)}>{renderItem(item)}</Fragment>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export interface TimelineGranularityControlProps {
  value: TimelineGranularity;
  onChange: (granularity: TimelineGranularity) => void;
  /** 读屏 group 名称（默认「时间线粒度」）。 */
  label?: string;
}

/** 年/月/日 粒度分段；放在工具条筛选弹层 `extra` 中，与视觉既有位置一致。 */
export function TimelineGranularityControl({
  value,
  onChange,
  label = '时间线粒度',
}: TimelineGranularityControlProps) {
  return (
    <div
      data-timeline-granularity
      className="flex items-center justify-between gap-2 border-t border-line pt-2"
    >
      <span className="text-meta text-ink-muted">粒度</span>
      <div
        role="group"
        aria-label={label}
        className="inline-flex items-center rounded-md border border-line bg-surface p-0.5"
      >
        {TIMELINE_GRANULARITIES.map((option) => {
          const active = value === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={active}
              aria-label={`按${option.label}分组时间线`}
              title={`按${option.label}分组`}
              onClick={() => onChange(option.id)}
              className={`h-7 min-w-8 rounded px-2 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
