import React from 'react';
import { UnderlineTabBar } from '../UnderlineTabBar';
import type { ObjectViewOption } from '../../design/useObjectView';

export interface ViewSwitcherProps<Id extends string = string> {
  /** Custom view list for this object type (e.g. 列表 / 看板 / 日历). */
  views: readonly ObjectViewOption<Id>[];
  activeId: Id;
  onChange: (id: Id) => void;
  ariaLabel: string;
  /** Optional right-aligned controls (filters, sort, view settings). */
  rightSlot?: React.ReactNode;
  /** 页头内嵌（单行 chrome，44/32 高，无下边框）。 */
  inline?: boolean;
}

/**
 * Shared multi-view switcher with a sliding GPU underline indicator and
 * keyboard navigation. Pair with `useObjectView(specUrn, views)` for
 * localStorage persistence (`shiguang_view_<specUrn>`).
 */
export function ViewSwitcher<Id extends string = string>({
  views,
  activeId,
  onChange,
  ariaLabel,
  rightSlot,
  inline = false,
}: ViewSwitcherProps<Id>) {
  const items = views.map((view) => ({
    id: view.id,
    label: view.label,
    icon: view.icon,
    ...(typeof view.count === 'number' ? { count: view.count } : {}),
    ...(view.disabled ? { disabled: true } : {}),
  }));

  return (
    <UnderlineTabBar
      items={items}
      activeId={activeId}
      onChange={(id) => onChange(id as Id)}
      ariaLabel={ariaLabel}
      rightSlot={rightSlot}
      inline={inline}
    />
  );
}
