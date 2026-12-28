import React, { type ComponentType } from 'react';
import { DESIGN_TYPE_SCALE } from '../../design/designTokens';

export interface ObjectPageHeaderProps {
  icon?: ComponentType<{ className?: string }>;
  title: string;
  /** 统一计数文案（`objectCountText(shown, total)`）：`共 N 条` / `共 shown / total 条`。 */
  count?: React.ReactNode;
  className?: string;
}

/**
 * 统一对象页头部（R7 硬约束）：对象 icon + 对象名 + 计数，一行。
 * 不再渲染页面说明 / 描述文字（说明统一归左侧导航栏 tooltip），
 * 也不再承载视图切换与工具按钮（统一由 ObjectPageShell 的 Row2 工具条承载）。
 */
export function ObjectPageHeader({
  icon: Icon,
  title,
  count,
  className = '',
}: ObjectPageHeaderProps) {
  return (
    <header
      data-page-header
      data-chrome
      className={`flex min-w-0 flex-1 items-center gap-2 ${className}`.trim()}
    >
      {Icon && (
        <Icon
          className={`${DESIGN_TYPE_SCALE.pageIcon} text-accent shrink-0`}
          aria-hidden="true"
        />
      )}
      <h2
        data-page-title
        className={`${DESIGN_TYPE_SCALE.pageTitle} text-ink truncate whitespace-nowrap`}
      >
        {title}
      </h2>
      {count !== undefined && count !== null && (
        <span
          data-page-count
          className="text-meta leading-4 tabular-nums text-ink-muted whitespace-nowrap"
        >
          {count}
        </span>
      )}
    </header>
  );
}
