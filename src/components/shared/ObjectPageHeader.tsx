import React, { useId, type ComponentType } from 'react';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';

export interface ObjectPageHeaderProps {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  /**
   * 兼容旧调用：页面级说明文字不再渲染进界面（信息密度 v2 硬原则：
   * 界面给内容/数据，说明文字归零），仅作为 title 的兜底 tooltip 文案。
   */
  description?: string;
  /** 完整说明文案，挂在标题的 `title` 属性（hover tooltip / 读屏标题），不进可见文案。 */
  descriptionTitle?: string;
  /** 页头内嵌视图切换（ViewSwitcher 等）——单行 chrome，不再单独占一行。 */
  views?: React.ReactNode;
  /** Right-aligned actions (新建等). */
  actions?: React.ReactNode;
  /** 旧版本的计数行（已废弃；计数统一交给 CountLine，不再重复显示）。 */
  meta?: React.ReactNode;
  className?: string;
}

/**
 * Unified object page header: icon + title + inline views + right action slot.
 * 信息密度 v2：无可见 description / meta 行；长说明只保留在 `title` tooltip。
 */
export function ObjectPageHeader({
  icon: Icon,
  title,
  description,
  descriptionTitle,
  views,
  actions,
  className = '',
}: ObjectPageHeaderProps) {
  const titleId = useId();
  return (
    <header
      data-page-header
      data-chrome
      className={`flex flex-wrap items-center justify-between gap-2 sm:gap-3 ${className}`.trim()}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {Icon && (
          <Icon className={`${DESIGN_TYPE_SCALE.pageIcon} text-accent shrink-0`} aria-hidden="true" />
        )}
        <h2
          id={titleId}
          data-page-title
          title={descriptionTitle ?? description}
          className={`${DESIGN_TYPE_SCALE.pageTitle} text-ink truncate whitespace-nowrap`}
        >
          {title}
        </h2>
      </div>
      {(views || actions) && (
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {views}
          {actions}
        </div>
      )}
    </header>
  );
}
