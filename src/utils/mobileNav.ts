import type { ComponentType } from 'react';
import type { SidebarNavItem } from '../components/ProgressiveSidebar';

/**
 * 底部导航固定项（Owner 2026-12-29 定稿）：记录 / 检索 / 日历 / 对象（4 项，按此顺序）。
 * 数据源同桌面侧栏 buildSidebarNavSkeleton → navItems：
 * 「对象」Tab 进入对象类型总览页（待办 / 笔记 / 灵感 / 任务 / 剪藏 / 账单 / 视觉 / 日程 / 联系人 / 自定义
 * + 待确认收件箱 + 历史 / 回收站 / 设置 / 快捷键入口）。
 */
export const MOBILE_TAB_IDS = ['capture', 'search', 'calendar', 'objects'] as const;

export interface MobileTabEntry<T extends string> {
  id: T;
  label: string;
  icon: ComponentType<{ className?: string }>;
  count?: number;
}

/** 从侧栏 navItems（含「对象」二级 children）里取出底部 Tab 复用的条目。 */
export function buildMobileTabEntries<T extends string>(
  items: ReadonlyArray<SidebarNavItem<T>>
): Array<MobileTabEntry<T>> {
  const flat: Array<SidebarNavItem<T>> = [];
  for (const item of items) {
    flat.push(item);
    if (item.children) flat.push(...item.children);
  }
  const entries: Array<MobileTabEntry<T>> = [];
  for (const id of MOBILE_TAB_IDS) {
    const hit = flat.find((item) => item.id === id);
    if (!hit) continue;
    entries.push({
      id: hit.id,
      label: hit.label,
      icon: hit.icon,
      // 「对象」Tab 不显示总对象数徽标（总数不是待处理提醒；避免 Tab 拥挤）。
      ...(typeof hit.count === 'number' && hit.id !== 'objects' ? { count: hit.count } : {}),
    });
  }
  return entries;
}

/**
 * 当前视图是否属于底部固定 Tab（记录 / 检索 / 日历 / 对象）。
 * 对象类型页 / 工具页（待办 / 笔记 / 历史 / 设置…）由「对象」Tab 承接高亮。
 */
export function isFixedMobileTab<T extends string>(
  items: ReadonlyArray<SidebarNavItem<T>>,
  activeId: T
): boolean {
  return buildMobileTabEntries(items).some((tab) => tab.id === activeId);
}
