import test from 'node:test';
import type { ComponentType } from 'react';
import assert from 'node:assert/strict';
import { PenLine, CheckSquare, CalendarDays, Layers, Search } from 'lucide-react';
import { buildSidebarNavSkeleton, deriveObjectMenu } from './objectMenu';
import type { SidebarNavItem } from '../components/ProgressiveSidebar';
import { buildMobileTabEntries, isMoreTabActive, MOBILE_TAB_IDS } from './mobileNav';

function navItems(): Array<SidebarNavItem<string>> {
  const menu = deriveObjectMenu();
  const icons: Record<string, ComponentType<{ className?: string }>> = {
    capture: PenLine,
    objects: Layers,
    todo: CheckSquare,
    event: CalendarDays,
    calendar: CalendarDays,
    search: Search,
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

test('mobile tabs reuse buildSidebarNavSkeleton labels (capture / todo / calendar / search)', () => {
  const entries = buildMobileTabEntries(navItems());
  assert.deepEqual(
    entries.map((entry) => entry.id),
    [...MOBILE_TAB_IDS]
  );
  assert.deepEqual(
    entries.map((entry) => entry.label),
    ['记录', '待办', '日历', '检索']
  );
});

test('more tab is active only outside the fixed tabs', () => {
  const items = navItems();
  assert.equal(isMoreTabActive(items, 'capture'), false);
  assert.equal(isMoreTabActive(items, 'todo'), false);
  assert.equal(isMoreTabActive(items, 'calendar'), false);
  assert.equal(isMoreTabActive(items, 'search'), false);
  assert.equal(isMoreTabActive(items, 'event'), true);
  assert.equal(isMoreTabActive(items, 'objects'), true);
  assert.equal(isMoreTabActive(items, 'note'), true);
  assert.equal(isMoreTabActive(items, 'settings'), true);
});
