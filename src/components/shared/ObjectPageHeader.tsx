import React, { useId, type ComponentType } from 'react';
import { DESIGN_TYPE_SCALE, OBJECT_SPACING } from '../../design/designTokens';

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
  /**
   * 手机单工具条模式（<768px）：App 顶栏已有「图标 + 标题」与计数 badge，
   * 页面内再渲染大标题即三重重复 —— 本模式在手机端隐藏图标与大标题，
   * 只留一行工具条（views + actions，两端对齐）；桌面（≥768px）保持完整
   * 页头不变。标题语义不丢：`aria-label` 挂 header，读屏仍有页面名。
   */
  mobileToolbar?: boolean;
}

/**
 * Unified object page header: icon + title + inline views + right action slot.
 * 信息密度 v2：无可见 description / meta 行；长说明只保留在 `title` tooltip。
 * 手机端（mobileToolbar）降级为单工具条：大标题只在 App 顶栏出现一次。
 */
export function ObjectPageHeader({
  icon: Icon,
  title,
  description,
  descriptionTitle,
  views,
  actions,
  className = '',
  mobileToolbar = false,
}: ObjectPageHeaderProps) {
  const titleId = useId();
  return (
    <header
      data-page-header
      data-page-header-toolbar={mobileToolbar ? '' : undefined}
      aria-label={mobileToolbar ? `${title}工具条` : undefined}
      data-chrome
      className={`flex flex-wrap items-center justify-between ${OBJECT_SPACING.headerGap} ${className}`.trim()}
    >
      {mobileToolbar ? (
        <>
          {/* 手机单工具条：视图切换 + 筛选 + 新建两端对齐；可见大标题归 App 顶栏，
              标题语义由 header aria-label 提供；手机端不再渲染 [data-page-title]
              （断言口径：可见「待办」大标题全页只出现一次，即顶栏）。 */}
          <div className="sm:hidden">
            <span className="sr-only">{title}</span>
            {(views || actions) && (
              <div className={`flex min-w-0 flex-1 items-center justify-between ${OBJECT_SPACING.actionGap}`}>
                {views}
                {actions}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {Icon && (
              <Icon
                className={`${DESIGN_TYPE_SCALE.pageIcon} text-accent shrink-0`}
                aria-hidden="true"
              />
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
            <div className={`flex shrink-0 items-center ${OBJECT_SPACING.actionGap}`}>
              {views}
              {actions}
            </div>
          )}
        </>
      )}
    </header>
  );
}
