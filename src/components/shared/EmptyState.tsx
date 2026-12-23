import React, { type ComponentType } from 'react';
import { Inbox } from 'lucide-react';
import { DESIGN_TYPE_SCALE, RADIUS } from '../../design/designTokens';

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
      className={`${compact ? 'py-10 px-5' : 'py-16 px-6'} text-center space-y-2 rounded-lg border border-dashed border-line-strong bg-surface ${className}`}
    >
      <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-surface-muted text-ink-muted">
        <Icon className="w-4 h-4" aria-hidden="true" />
      </div>
      <p className={DESIGN_TYPE_SCALE.emptyTitle}>{title}</p>
      {description && <p className={DESIGN_TYPE_SCALE.emptyDesc}>{description}</p>}
      {action && <div className="pt-1 flex items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
