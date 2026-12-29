import test from 'node:test';
import type { ComponentType } from 'react';
import assert from 'node:assert/strict';
import { PenLine, CheckSquare, CalendarDays, Search, Layers, History, Inbox, Settings, Trash2 } from 'lucide-react';
import { buildSidebarNavSkeleton, deriveObjectMenu } from './objectMenu';
import type { SidebarNavItem } from '../components/ProgressiveSidebar';
import { buildMobileTabEntries, isFixedMobileTab, MOBILE_TAB_IDS } from './mobileNav';

function navItems(): Array<SidebarNavItem<string>> {
  const menu = deriveObjectMenu();
  const icons: Record<string, ComponentType<{ className?: string }>> = {
    capture: PenLine,
    objects: Layers,
    todo: CheckSquare,
    event: CalendarDays,
    calendar: CalendarDays,
    search: Search,
    history: History,
    pending: Inbox,
    settings: Settings,
    trash: Trash2,
  };
  return buildSidebarNavSkeleton(menu.navSpecViews).map((entry) => ({
    id: entry.id,
    label: entry.label,
    icon: icons[entry.id] ?? Layers,
    ...(entry.children
      ? {
          children: entry.children.map((child) => ({
            id: child.id,
            label: child.label,
            icon: icons[child.id] ?? Layers,
          })),
        }
      : {}),
  }));
}

test('mobile tabs reuse buildSidebarNavSkeleton labels — 记录 / 检索 / 日历 / 对象（Owner 定稿顺序）', () => {
  const entries = buildMobileTabEntries(navItems());
  assert.deepEqual(
    entries.map((entry) => entry.id),
    [...MOBILE_TAB_IDS]
  );
  assert.deepEqual(
    entries.map((entry) => entry.label),
    ['记录', '检索', '日历', '对象']
  );
  assert.deepEqual([...MOBILE_TAB_IDS], ['capture', 'search', 'calendar', 'objects']);
});

test('fixed mobile tab check covers the four tabs; nested object/tool views belong to 对象', () => {
  const items = navItems();
  assert.equal(isFixedMobileTab(items, 'capture'), true);
  assert.equal(isFixedMobileTab(items, 'search'), true);
  assert.equal(isFixedMobileTab(items, 'calendar'), true);
  assert.equal(isFixedMobileTab(items, 'objects'), true);
  assert.equal(isFixedMobileTab(items, 'todo'), false);
  assert.equal(isFixedMobileTab(items, 'note'), false);
  assert.equal(isFixedMobileTab(items, 'settings'), false);
});
