/**
 * DataView 空态 / 加载（design.md §24.9 · Item 134）。
 *
 * - 视图空态（无数据）：标题 16/600 + 说明 14/400 + 可选 ghost 按钮（指向底部输入框，不内联输入）；
 * - 筛选后空态：标题 16/600「没有符合条件的记录」+「清除筛选」；
 * - 时间线空态：标题 16/600「当前时间范围没有记录」；
 * - 加载：骨架行 36 高 × 5（surface-2 pulse），不整区 spinner。
 */
import type { ComponentType, ReactNode } from 'react';
import { Inbox } from 'lucide-react';

export interface DataViewEmptyProps {
  variant?: 'empty' | 'filtered' | 'timeline';
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ComponentType<{ className?: string }>;
  children?: ReactNode;
}

export function DataViewEmpty({
  variant = 'empty',
  title,
  description,
  actionLabel,
  onAction,
  icon: Icon = Inbox,
  children,
}: DataViewEmptyProps) {
  return (
    <div
      data-dataview-empty={variant}
      className="flex flex-col items-center justify-center gap-2 px-4 py-16 text-center"
    >
      <Icon className="h-6 w-6 text-ink-muted/70" aria-hidden="true" />
      <h3 className="text-title font-semibold text-ink">{title}</h3>
      {description ? <p className="max-w-sm text-body text-ink-muted">{description}</p> : null}
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          data-dataview-empty-action
          className="mt-1 inline-flex h-7 items-center rounded-md border border-line bg-surface px-2.5 text-label font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          {actionLabel}
        </button>
      ) : null}
      {children}
    </div>
  );
}

/** 骨架行：36 高 × 5（§24.9）。 */
export function DataViewSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div data-dataview-loading className="flex flex-col gap-1 p-3">
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="h-9 animate-pulse rounded-md bg-surface-2"
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
