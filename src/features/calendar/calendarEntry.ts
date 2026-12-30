/**
 * Item 104 平台日历共享类型 / 常量（纯数据，无 React 依赖）。
 * `CalendarEntry` 在月历格图标聚合、悬浮预览、右侧侧边栏、当日议程与移动端
 * 当日清单里共用同一份条目模型；`CELL_SPEC_ORDER` 决定日期格内对象类型图标的
 * 固定展示顺序（与 `SPEC_CALENDAR_VISUAL` 色板一一对应）。
 */
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import type { ComponentType } from 'react';

export type EntryKind = 'event' | 'todo_due' | 'bill_due' | 'contact' | 'reminder';

export interface CalendarEntry {
  /** Synthetic id (`<object_id>::<kind>[::<label>]`)，同一对象一天多条也不冲突。 */
  id: string;
  obj: ShiguangObject;
  synthetic: ShiguangObject;
  kind: EntryKind;
  /** 字段标签（截止 / 提醒 / 生日 / 纪念日 …）。 */
  label: string;
  /** 清单行右侧时间 / 金额文案。 */
  timeText: string;
  /** chip 里显示的时间前缀（有钟点时）。 */
  clockText: string;
  sortMs: number;
}

export interface SpecCalendarVisual {
  icon: ComponentType<{ className?: string }>;
  /** 对象色的 chip 样式（文字 + 浅底 + 描边），浅/深色都保持对比度。 */
  chip: string;
  /** 仅用于 icon / 文字的对象色。 */
  accent: string;
}

/** 日期格对象图标顺序（固定，不随数据出现顺序抖动）。 */
export const CELL_SPEC_ORDER: readonly string[] = [
  SPEC_URNS.TODO,
  SPEC_URNS.TASK,
  SPEC_URNS.EVENT,
  SPEC_URNS.NOTE,
  SPEC_URNS.IDEA,
  SPEC_URNS.CLIP,
  SPEC_URNS.BILL,
  SPEC_URNS.CONTACT,
  SPEC_URNS.MEDIA,
];

/** Item 104 溢出策略：日期格最多显示的对象类型图标数，其余折叠进 `+n`。 */
export const MAX_CELL_TYPE_GROUPS = 4;

/** 已收尾状态（完成 / 取消 / 已付）：日历内条目置灰删除线。 */
export function isClosedObjectStatus(obj: ShiguangObject): boolean {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : '';
  return status === 'done' || status === 'cancelled' || status === 'completed' || status === 'paid';
}
