import React from 'react';
import type { ComponentType } from 'react';
import { CONTROL_TOKENS, OBJECT_SPACING } from '../../design/designTokens';

/** 统一计数文案（R7）：所有对象页同一格式，筛选态可见 shown / total。 */
export function objectCountText(shown: number, total: number): string {
  return shown === total ? `共 ${total} 条` : `共 ${shown} / ${total} 条`;
}

export interface ObjectPageShellProps {
  /** 对象专属 icon（与侧边栏同一映射），只在顶部一行与计数并排出现。 */
  icon?: ComponentType<{ className?: string }>;
  /** 读屏用页面名；页面内不渲染对象名（对象名归左侧导航栏）。 */
  label?: string;
  /** 统一计数（objectCountText），顶部一行与 icon 并排。 */
  count?: React.ReactNode;
  /** 第二行左侧：ViewSwitcher（单视图留等高占位，保证像素级对齐）。 */
  views?: React.ReactNode;
  /** 第二行右侧：ListTools（搜索 / 排序 / 真实字段筛选）。 */
  tools?: React.ReactNode;
  /** 第二行右侧末：新建对象主按钮（固定位置，所有页面一致）。 */
  create?: React.ReactNode;
  /** R13：已生效筛选 chips（固定区，位于工具条下方、内容区上方）。 */
  activeFilters?: React.ReactNode;
  /** 工具条下直接是内容区（表格 / 看板 / 卡片 / 网格），无对象名/说明行。 */
  children: React.ReactNode;
  className?: string;
}

/**
 * 对象页统一骨架（R6 + R7 硬约束）：
 * - Row1：对象专属 icon + 计数（页面内不出现对象名 / 说明文案，说明归侧边栏）；
 * - Row2：左侧视图切换、右侧筛选/排序/搜索 + 新建对象（同一行、同高同风格）；
 * - Row3：内容区直接接上；单视图左侧留等高占位，不跳动。
 * 所有对象页共用同一骨架，同视口下 toolbar/content 的 x/y 坐标完全一致。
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
  return (
    <div
      data-object-page-shell
      className={`mx-auto flex h-full min-h-0 w-full max-w-[1440px] flex-col gap-2 sm:gap-3 ${className}`.trim()}
    >
      <header
        data-page-header
        data-chrome
        aria-label={label}
        className="flex min-w-0 shrink-0 items-center gap-2"
      >
        {Icon && (
          <Icon
            className="h-[18px] w-[18px] text-accent shrink-0"
            aria-hidden="true"
          />
        )}
        {count !== undefined && count !== null && (
          <span
            data-page-count
            className="text-meta leading-4 tabular-nums text-ink-muted whitespace-nowrap"
          >
            {count}
          </span>
        )}
      </header>
      <div
        data-object-toolbar
        className={`flex shrink-0 items-center justify-between border-b border-line pb-2 sm:pb-2.5 ${OBJECT_SPACING.headerGap}`}
      >
        <div className={`flex min-w-0 flex-1 items-center ${CONTROL_TOKENS.height}`}>
          {views ?? <span aria-hidden="true" className="block h-11 w-px sm:h-7" />}
        </div>
        <div className={`flex shrink-0 items-center ${OBJECT_SPACING.actionGap}`}>
          {tools}
          {create}
        </div>
      </div>
      {activeFilters ? <div data-object-active-filters className="shrink-0">{activeFilters}</div> : null}
      {/* R13 固定关键信息区：页头 / 工具条 / 筛选 chips 固定，只有内容区滚动。 */}
      <div data-object-content className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-1">
        {children}
      </div>
    </div>
  );
}
