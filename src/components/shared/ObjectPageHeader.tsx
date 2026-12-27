import React, { useId, type ComponentType } from 'react';
import { DESIGN_TYPE_SCALE, SPACING } from '../../design/designTokens';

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
    <header className={`flex flex-wrap items-end justify-between ${SPACING.md} ${className}`}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 min-w-0">
          {Icon && <Icon className={`${DESIGN_TYPE_SCALE.pageIcon} text-accent shrink-0`} aria-hidden="true" />}
          <h2 id={titleId} className={`${DESIGN_TYPE_SCALE.pageTitle} text-ink truncate`}>
            {title}
          </h2>
        </div>
        {description && (
          <p
            className={`${DESIGN_TYPE_SCALE.pageDesc} truncate`}
            {...(descriptionTitle ? { title: descriptionTitle } : {})}
          >
            {description}
          </p>
        )}
        {meta && <div className="text-[11px] leading-4 text-ink-muted">{meta}</div>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}
