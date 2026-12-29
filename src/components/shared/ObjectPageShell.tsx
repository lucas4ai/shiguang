import React, { useState } from 'react';
import type { ComponentType } from 'react';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../../design/designTokens';

/** 统一计数文案（R7）：所有对象页同一格式，筛选态可见 shown / total。 */
export function objectCountText(shown: number, total: number): string {
  return shown === total ? `共 ${total} 条` : `共 ${shown} / ${total} 条`;
}

export interface ObjectPageShellProps {
  /** 对象专属 icon（与侧边栏同一映射），与计数一起以次要层级并入工具条同一行。 */
  icon?: ComponentType<{ className?: string }>;
  /** 读屏用页面名；页面内不渲染对象名（对象名归左侧导航栏）。 */
  label?: string;
  /** 统一计数（objectCountText），与工具条同行右侧次要层级展示。 */
  count?: React.ReactNode;
  /** 左侧：ViewSwitcher（单视图留等高占位，保证像素级对齐）。 */
  views?: React.ReactNode;
  /** 右侧：ListTools（搜索 / 排序 / 真实字段筛选）。 */
  tools?: React.ReactNode;
  /** 右侧末：新建对象主按钮（固定位置，所有页面一致）。 */
  create?: React.ReactNode;
  /** R13：已生效筛选 chips（固定区，位于工具条下方、内容区上方）。 */
  activeFilters?: React.ReactNode;
  /** 工具条下直接是内容区（表格 / 看板 / 卡片 / 网格），无对象名/说明行。 */
  children: React.ReactNode;
  className?: string;
}

/**
 * 对象页统一骨架（R6 + R7 + R13）：
 * - 第一行（唯一工具条行）：左侧视图切换；右侧依次为图标+计数（次要层级）、
 *   筛选/排序/搜索工具、新建对象（同一行、同高同风格）。不再单独占一行放统计信息；
 * - 已生效筛选 chips 紧随工具条下方（固定区）；
 * - 内容区 min-h-0 flex-1 独立滚动（页头/工具条/chips 固定不动）。
 */
export function ObjectPageShell({
  icon: Icon,
  label,
  count,
  views,
  tools,
  create,
  activeFilters,
  children,
  className = '',
}: ObjectPageShellProps) {
  // R15：手机端大字标题随内容滚动收成紧凑标题（iOS Large Title 行为；标题仍在固定区不滚走）。
  const [titleCollapsed, setTitleCollapsed] = useState(false);
  return (
    <div
      data-object-page-shell
      className={`mx-auto flex h-full min-h-0 w-full max-w-[1440px] flex-col gap-2 sm:gap-3 ${className}`.trim()}
    >
      {/* R14 移动端 iOS Large Title：对象名在手机上是唯一页面标题来源（桌面对象名归侧栏，不渲染）。 */}
      <div
        data-mobile-page-title
        data-title-collapsed={titleCollapsed ? 'true' : 'false'}
        className="flex shrink-0 items-center justify-between gap-2 md:hidden"
      >
        <h1
          className={`sg-large-title flex min-w-0 items-center gap-2 ${
            titleCollapsed ? 'sg-large-title--compact' : ''
          }`}
        >
          {Icon && (
            <Icon
              className={`shrink-0 text-accent ${titleCollapsed ? 'h-4 w-4' : 'h-5 w-5'}`}
              aria-hidden="true"
            />
          )}
          <span className="truncate">{label ?? ''}</span>
        </h1>
        {count !== undefined && count !== null && (
          <span
            data-mobile-page-count
            className="shrink-0 text-meta leading-5 tabular-nums text-ink-muted"
          >
            {count}
          </span>
        )}
      </div>
      <div
        data-object-toolbar
        data-chrome
        aria-label={label}
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-line pb-2 sm:pb-2.5 ${OBJECT_SPACING.headerGap}`}
      >
        <div className={`flex min-w-0 flex-1 items-center ${CONTROL_TOKENS.height}`}>
          {views ?? <span aria-hidden="true" className="block h-11 w-px sm:h-7" />}
        </div>
        <div className={`flex shrink-0 items-center ${OBJECT_SPACING.actionGap}`}>
          {(Icon || (count !== undefined && count !== null)) && (
            <span
              data-page-header
              data-page-count
              title={label}
              className="hidden items-center gap-1 whitespace-nowrap text-meta leading-4 tabular-nums text-ink-muted sm:inline-flex"
            >
              {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted/80" aria-hidden="true" />}
              {count !== undefined && count !== null ? count : null}
            </span>
          )}
          {tools}
          {create}
        </div>
      </div>
      {activeFilters ? <div data-object-active-filters className="shrink-0">{activeFilters}</div> : null}
      {/* R13 固定关键信息区：工具条 / 筛选 chips 固定，只有内容区滚动。 */}
      <div
        data-object-content
        className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-1"
        onScroll={(event) => {
          const next = event.currentTarget.scrollTop > 8;
          if (next !== titleCollapsed) setTitleCollapsed(next);
        }}
      >
        {children}
      </div>
    </div>
  );
}
