import { Menu } from 'lucide-react';
import type { SidebarNavItem } from './ProgressiveSidebar';
import { buildMobileTabEntries, isMoreTabActive } from '../utils/mobileNav';

export { MOBILE_TAB_IDS, buildMobileTabEntries, isMoreTabActive } from '../utils/mobileNav';

export interface MobileTabBarProps<T extends string> {
  items: ReadonlyArray<SidebarNavItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  onMore: () => void;
  /** 抽屉是否打开（aria-expanded）。 */
  moreOpen?: boolean;
}

/**
 * 移动端底部固定导航（< md）：首页 / 待办 / 日程 / 更多。
 * - 作为主列最后一个 shrink-0 成员，位于 composer 之下、不遮挡内容；
 * - 每个 Tab ≥ 56px 高、≥ 44px 宽，单手可点；
 * - 「更多」打开移动端原生全屏「更多」页（MobileMorePage：对象类型 / 检索 / 历史 / 回收站 / 设置 / 快捷键）。
 */
export function MobileTabBar<T extends string>({
  items,
  activeId,
  onSelect,
  onMore,
  moreOpen = false,
}: MobileTabBarProps<T>) {
  const entries = buildMobileTabEntries(items);
  const moreActive = isMoreTabActive(items, activeId);

  return (
    <nav
      data-mobile-tabbar
      role="tablist"
      aria-label="底部主导航"
      aria-orientation="horizontal"
      className="md:hidden shrink-0 flex items-stretch border-t border-line bg-surface pb-[env(safe-area-inset-bottom,0px)]"
    >
      {entries.map((entry) => {
        const active = activeId === entry.id;
        const Icon = entry.icon;
        return (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-mobile-tab={entry.id}
            onClick={() => onSelect(entry.id)}
            className={`relative flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
              active ? 'text-accent font-semibold' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                className="absolute inset-x-4 top-0 h-[2px] rounded-b bg-accent"
              />
            )}
            <span className="relative">
              <Icon className="h-5 w-5" aria-hidden="true" />
              {typeof entry.count === 'number' && entry.count > 0 && (
                <span
                  className={`absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full px-1 text-[12px] leading-4 tabular-nums ${
                    active ? 'bg-accent text-white dark:text-slate-950' : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {entry.count > 99 ? '99+' : entry.count}
                </span>
              )}
            </span>
            <span className="max-w-full truncate leading-none">{entry.label}</span>
          </button>
        );
      })}
      <button
        type="button"
        role="tab"
        aria-selected={moreActive}
        aria-haspopup="dialog"
        aria-expanded={moreOpen}
        aria-label="更多导航（打开全部菜单）"
        data-mobile-tab="more"
        onClick={onMore}
        className={`relative flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
          moreActive || moreOpen ? 'text-accent font-semibold' : 'text-ink-muted hover:text-ink'
        }`}
      >
        {(moreActive || moreOpen) && (
          <span
            aria-hidden="true"
            className="absolute inset-x-4 top-0 h-[2px] rounded-b bg-accent"
          />
        )}
        <Menu className="h-5 w-5" aria-hidden="true" />
        <span className="leading-none">更多</span>
      </button>
    </nav>
  );
}
