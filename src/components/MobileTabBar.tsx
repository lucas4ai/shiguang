import type { SidebarNavItem } from './ProgressiveSidebar';
import { buildMobileTabEntries } from '../utils/mobileNav';

export { MOBILE_TAB_IDS, buildMobileTabEntries, isFixedMobileTab } from '../utils/mobileNav';

export interface MobileTabBarProps<T extends string> {
  items: ReadonlyArray<SidebarNavItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
}

/**
 * 移动端底部固定导航（< md）：记录 / 检索 / 日历 / 对象（4 项，Owner 2026-12-29 指定顺序）。
 * - 作为主列最后一个 shrink-0 成员，位于 composer 之下、不遮挡内容；
 * - 4 等分，每项 ≥48px 高、≥44px 宽，单手可点；
 * - 「对象」Tab 进入对象类型总览页（对象类型 + 待确认收件箱 + 历史 / 回收站 / 设置 / 快捷键入口）；
 * - 进入任意对象类型 / 工具页时，父级「对象」Tab 保持高亮。
 */
export function MobileTabBar<T extends string>({
  items,
  activeId,
  onSelect,
}: MobileTabBarProps<T>) {
  const entries = buildMobileTabEntries(items);
  const nestedUnderObjects =
    activeId !== 'capture' && activeId !== 'search' && activeId !== 'calendar';
  // R16：进入某个对象类型页时，「对象」Tab 位置显示当前对象名（如「待办」）并保持高亮；
  // 工具页（待确认 / 历史 / 回收站 / 设置）仍显示「对象」；回到对象总览恢复「对象」。
  const objectsItem = items.find((item) => item.id === 'objects');
  const activeObjectChild = objectsItem?.children?.find((child) => child.id === activeId);

  return (
    <nav
      data-mobile-tabbar
      role="tablist"
      aria-label="底部主导航"
      aria-orientation="horizontal"
      className="md:hidden shrink-0 flex items-stretch sg-material border-t border-line pb-[env(safe-area-inset-bottom,0px)]"
    >
      {entries.map((entry) => {
        const active =
          activeId === entry.id || (entry.id === 'objects' && nestedUnderObjects);
        const showChild = entry.id === 'objects' && activeObjectChild && nestedUnderObjects;
        const Icon = showChild ? activeObjectChild.icon : entry.icon;
        const label = showChild ? activeObjectChild.label : entry.label;
        return (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-mobile-tab={entry.id}
            data-mobile-tab-label={label}
            onClick={() => onSelect(entry.id)}
            className={`relative flex min-h-10 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-0.5 text-label transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50 ${
              active ? 'text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <span className="relative">
              {/* Item 162（§28.4 Tab Bar）：文案 12/400；选中 = ink + 图标实心态（成态填充见 .sg-tab-icon CSS）。 */}
              <Icon className="sg-tab-icon" aria-hidden="true" />
              {typeof entry.count === 'number' && entry.count > 0 && (
                <span
                  className={`sg-tab-badge absolute -right-2 -top-1 min-w-[14px] rounded-full px-0.5 tabular-nums ${
                    active ? 'bg-accent-solid text-white' : 'bg-surface-muted text-ink-muted'
                  }`}
                >
                  {entry.count > 99 ? '99+' : entry.count}
                </span>
              )}
            </span>
            <span className="max-w-full truncate leading-none">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
