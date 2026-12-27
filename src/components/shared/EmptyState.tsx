import React, { type ComponentType } from 'react';
import { Inbox } from 'lucide-react';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';

export interface EmptyStateProps {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  /** Optional primary action (新建 / 去记录 / 清除筛选). */
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

/** Shared empty state for list, board, gallery and filtered views. */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  compact = false,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={`${compact ? 'px-4 py-6 sm:px-5 sm:py-10' : 'px-4 py-6 sm:px-6 sm:py-16'} text-center space-y-1.5 sm:space-y-2 rounded-lg border border-dashed border-line-strong bg-surface ${className}`}
    >
      <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-surface-muted text-ink-muted sm:h-9 sm:w-9">
        <Icon className="w-4 h-4" aria-hidden="true" />
      </div>
      <p className={DESIGN_TYPE_SCALE.emptyTitle}>{title}</p>
      {description && (
        <p className={`${DESIGN_TYPE_SCALE.emptyDesc} line-clamp-2 sm:line-clamp-none`}>{description}</p>
      )}
      {action && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1">{action}</div>
      )}
    </div>
  );
}
