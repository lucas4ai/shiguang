import type { ComponentType } from 'react';
import type { SidebarNavItem } from '../components/ProgressiveSidebar';

/** 底部导航固定项：记录 / 待办 / 日程（数据源同桌面侧栏 buildSidebarNavSkeleton → navItems）。 */
export const MOBILE_TAB_IDS = ['capture', 'todo', 'event'] as const;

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
      ...(typeof hit.count === 'number' ? { count: hit.count } : {}),
    });
  }
  return entries;
}

/**
 * 当前视图是否属于底部「更多」范畴：不在固定 Tab 里时高亮「更多」。
 * 打开「对象」总览 / 其他对象类型 / 检索 / 历史 / 回收站 / 设置时均如此。
 */
export function isMoreTabActive<T extends string>(
  items: ReadonlyArray<SidebarNavItem<T>>,
  activeId: T
): boolean {
  return !buildMobileTabEntries(items).some((tab) => tab.id === activeId);
}
