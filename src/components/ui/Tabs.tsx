import * as TabsPrimitive from '@radix-ui/react-tabs';
import type { ReactNode } from 'react';
import { UI_TABS } from '../../design/uiKit';

export interface TabsItem {
  id: string;
  label: ReactNode;
}

export interface TabsProps {
  value: string;
  onChange: (next: string) => void;
  items: readonly TabsItem[];
  ariaLabel: string;
  className?: string;
  /** 每个 tab 的 data-* 钩子（保留既有 QA 锚点）。 */
  itemDataAttributes?: (id: string) => Record<string, string>;
}

/**
 * 统一分段页签 —— 基座 `@radix-ui/react-tabs`（MIT，~10KB gzip）：
 * 方向键 / Home / End 切换、roving tabindex、aria-selected / aria-controls。
 * 新接入的视图切换 / 设置分区直接用它；旧 ViewSwitcher 仍保留（见 ui-kit.md 待统一表）。
 */
export function Tabs({ value, onChange, items, ariaLabel, className = '', itemDataAttributes }: TabsProps) {
  return (
    <TabsPrimitive.Root value={value} onValueChange={onChange} className={className}>
      <TabsPrimitive.List aria-label={ariaLabel} className={UI_TABS.list}>
        {items.map((item) => (
          <TabsPrimitive.Trigger
            key={item.id}
            value={item.id}
            {...itemDataAttributes?.(item.id)}
            className={`${UI_TABS.trigger} data-[state=active]:border data-[state=active]:border-hairline-strong data-[state=active]:bg-surface-2 data-[state=active]:font-medium data-[state=active]:text-ink data-[state=inactive]:text-ink-muted data-[state=inactive]:hover:bg-surface-3 data-[state=inactive]:hover:text-ink`}
          >
            {item.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
    </TabsPrimitive.Root>
  );
}
