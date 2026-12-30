/**
 * Item 104 平台日历共享类型 / 常量（纯数据，无 React 依赖）。
 * `CalendarEntry` 在月历格图标聚合、悬浮预览、右侧侧边栏、当日议程与移动端
 * 当日清单里共用同一份条目模型；`CELL_SPEC_ORDER` 决定日期格内对象类型图标的
 * 固定展示顺序（与 `SPEC_CALENDAR_VISUAL` 色板一一对应）。
 */
import { SPEC_URNS, type CalendarDayInfo, type ShiguangObject } from '@shiguang/core';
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

/**
 * Item 118：当日详情面板头部的公历 / 农历摘要（纯函数）：
 * 「农历冬月二十 · 元旦」——农历日期 + 主标签（节假日 / 节日 / 节气）+ 节气 / 公历节日补偿，
 * 去重保序；无农历数据时只回主标签。
 */
export function daySummaryParts(info: CalendarDayInfo): string[] {
  const parts: string[] = [];
  const push = (value: string | null | undefined) => {
    const text = (value ?? '').trim();
    if (!text || parts.includes(text)) return;
    parts.push(text);
  };
  if (info.lunar) push(`农历${info.lunar.monthLabel}${info.lunar.dayLabel}`);
  if (info.primaryTone !== 'lunar') push(info.primaryLabel);
  if (info.solarTerm && info.solarTerm !== info.primaryLabel) push(info.solarTerm);
  if (info.gregorianFestival && info.gregorianFestival !== info.primaryLabel) {
    push(info.gregorianFestival);
  }
  if (parts.length === 0) push(info.primaryLabel);
  return parts;
}

/**
 * Item 113：手机紧凑月历日期格文案压缩（≤2 个汉字，保证 390px 宽度下
 * 「日期数字 + 文案 + 休/班」不溢出 52px 单元格；完整文案保留在 title / aria 里）。
 *
 * - `圣诞节 / 端午节 / 清明节` → `圣诞 / 端午 / 清明`（去掉尾字「节」）；
 * - `闰六月` → `闰六`（闰月月名取前两字）；
 * - 其他 3 字以上（`平安夜 / 万圣节`）→ 前两字（`平安 / 万圣`）；
 * - ≤2 字（`廿二 / 冬至 / 元旦 / 春节 / 休 / 班`）原样保留。
 */
export function compactCalendarLabel(label: string): string {
  const text = (label ?? '').trim();
  if (text.length <= 2) return text;
  if (text.startsWith('闰')) return text.slice(0, 2);
  if (text.endsWith('节')) return text.slice(0, -1);
  return text.slice(0, 2);
}
