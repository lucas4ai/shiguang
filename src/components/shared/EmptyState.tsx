import React, { type ComponentType } from 'react';
import { Inbox } from 'lucide-react';
import { DESIGN_TYPE_SCALE, DENSITY } from '../../design/designTokens';

export interface EmptyStateProps {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  /** 一行短说明（≤24 字）；信息密度 v2 只保留一行，不再有第二行说明。 */
  description?: string;
  /** Optional primary action (新建 / 去记录 / 清除筛选). */
  action?: React.ReactNode;
  /** 兼容旧调用：空态统一紧凑尺寸（不再有 py-16 大块）。 */
  compact?: boolean;
  className?: string;
}

/** Shared empty state for list, board, gallery and filtered views. */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      role="status"
      data-empty-state
      className={`${DENSITY.empty} text-center space-y-1.5 rounded-lg border border-dashed border-line-strong bg-surface ${className}`}
    >
      <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-surface-muted text-ink-muted">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>
      <p className={DESIGN_TYPE_SCALE.emptyTitle}>{title}</p>
      {description && (
        <p className={`${DESIGN_TYPE_SCALE.emptyDesc} mx-auto line-clamp-1 max-w-[18rem]`}>{description}</p>
      )}
      {action && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1">{action}</div>
      )}
    </div>
  );
}
