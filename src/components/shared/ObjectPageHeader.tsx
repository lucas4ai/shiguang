import React, { useId, type ComponentType } from 'react';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';

export interface ObjectPageHeaderProps {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  /**
   * 一行短描述（D-6 信息密度：≤16 字）；更长的说明放 `descriptionTitle`
   * （hover tooltip），不撑高页头。
   */
  description?: string;
  /** 完整说明文案，挂在 description 的 title 属性（tooltip）；无则不加。 */
  descriptionTitle?: string;
  /** Right-aligned actions (新建、筛选、视图切换等). */
  actions?: React.ReactNode;
  /** Optional secondary line under the description (e.g. counts / scope hint). */
  meta?: React.ReactNode;
  className?: string;
}

/** Unified object page header: icon + title + description + right action slot. */
export function ObjectPageHeader({
  icon: Icon,
  title,
  description,
  descriptionTitle,
  actions,
  meta,
  className = '',
}: ObjectPageHeaderProps) {
  const titleId = useId();
  return (
    <header data-page-header className={`flex flex-wrap items-center justify-between gap-2 sm:items-end sm:gap-3 ${className}`.trim()}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 min-w-0">
          {Icon && <Icon className={`${DESIGN_TYPE_SCALE.pageIcon} text-accent shrink-0`} aria-hidden="true" />}
          <h2
            id={titleId}
            data-page-title
            title={descriptionTitle ?? description}
            className={`${DESIGN_TYPE_SCALE.pageTitle} text-ink truncate whitespace-nowrap`}
          >
            {title}
          </h2>
        </div>
        {description && (
          <p
            data-page-desc
            className={`${DESIGN_TYPE_SCALE.pageDesc} hidden truncate sm:block`}
            {...(descriptionTitle ? { title: descriptionTitle } : {})}
          >
            {description}
          </p>
        )}
        {meta && (
          <div data-page-meta className="truncate text-[11px] leading-4 text-ink-muted">
            {meta}
          </div>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">{actions}</div>}
    </header>
  );
}
