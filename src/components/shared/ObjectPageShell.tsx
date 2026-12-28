import React from 'react';
import { ObjectPageHeader } from './ObjectPageHeader';
import { OBJECT_SPACING } from '../../design/designTokens';

export interface ObjectPageShellProps {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  descriptionTitle?: string;
  description?: string;
  views?: React.ReactNode;
  actions?: React.ReactNode;
  mobileToolbar?: boolean;
  /** 页头与内容之间的统一区块间距由 shell 负责。 */
  children: React.ReactNode;
  className?: string;
}

/**
 * 对象页共享骨架（R5 统一与复用）：所有对象列表页统一由
 * `ObjectPageShell`（统一容器间距/最大宽度） + `ObjectPageHeader`（统一页头）
 * + `ObjectTable` / `DetailScaffold` 组成；对象视图只提供数据、列定义与槽位。
 */
export function ObjectPageShell({
  icon,
  title,
  descriptionTitle,
  description,
  views,
  actions,
  mobileToolbar,
  children,
  className = '',
}: ObjectPageShellProps) {
  return (
    <div
      data-object-page-shell
      className={`mx-auto w-full max-w-[1440px] ${OBJECT_SPACING.sectionGap} ${className}`.trim()}
    >
      <ObjectPageHeader
        icon={icon}
        title={title}
        description={description}
        descriptionTitle={descriptionTitle}
        views={views}
        actions={actions}
        mobileToolbar={mobileToolbar}
      />
      {children}
    </div>
  );
}
