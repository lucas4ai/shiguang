/**
 * 日程（event）对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 136 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook（无写入口 → 只读对象，`writableFields: []`）：
 * - 看板 `boardField: 'time_bucket'`（**派生**时间桶：今天 / 即将 / 已过）只放在
 *   `filterOnlyFields`（派生字段只进筛选，不进字段配置 / 数据列）；只读看板仍可按它只读分列展示；
 * - **分组能力 ≠ 可写能力**（design.md §24.8.1）：`groupableFields` 显式含 `time_bucket`（派生只读字段
 *   同样可作表格 / 列表 / 画廊 / 看板分组维度），另含 status / priority / recurrence / location；
 * - `priority` / `start_at` 恢复默认可见（design.md §24.5.1）；
 * - 字段完整性：spec 全字段（含 end_at / captured_at / reviewed_at / key_points / recurrence_rule /
 *   media_refs）均有出口；
 * - 搜索补充 `searchText`：content / 旧 notes 键 + key_points + location + 循环文案 + 参与者姓名；
 * - 旧键别名：`notes → content`、`updated → updated_at`。
 */
import { createElement, type ReactNode } from 'react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { recurrenceDisplayInfo } from '../../utils/recurrenceDisplay';
import {
  eventEndDate,
  eventStartDate,
  formatEventTimeRange,
  isEventAllDay,
  summarizeEventAttendees,
} from './eventUtils';

export type EventTimeBucket = 'today' | 'upcoming' | 'past';

const EVENT_STATUS_OPTIONS: Array<{ value: string; label: string; tone: 'info' | 'success' | 'muted' }> = [
  { value: 'scheduled', label: '已安排', tone: 'info' },
  { value: 'in_progress', label: '进行中', tone: 'info' },
  { value: 'done', label: '已完成', tone: 'success' },
  { value: 'cancelled', label: '已取消', tone: 'muted' },
];

/** spec enum：low / normal / high / urgent。 */
const EVENT_PRIORITY_OPTIONS: Array<{ value: string; label: string; tone: 'danger' | 'warning' | 'info' | 'neutral' }> = [
  { value: 'urgent', label: '紧急', tone: 'danger' },
  { value: 'high', label: '高', tone: 'warning' },
  { value: 'normal', label: '中', tone: 'info' },
  { value: 'low', label: '低', tone: 'neutral' },
];

export const EVENT_TIME_BUCKET_OPTIONS: Array<{ value: EventTimeBucket; label: string; tone: 'info' | 'neutral' | 'muted' }> = [
  { value: 'today', label: '今天', tone: 'info' },
  { value: 'upcoming', label: '即将', tone: 'neutral' },
  { value: 'past', label: '已过', tone: 'muted' },
];

export function eventStatusOf(obj: ShiguangObject): string {
  const raw = obj.payload?.status;
  return typeof raw === 'string' && raw ? raw : 'scheduled';
}

/** 派生时间桶（与 `groupEventsByTime` 同一口径：本地日历日相对今天）。 */
export function eventTimeBucketOf(obj: ShiguangObject, now: Date = new Date()): EventTimeBucket {
  const start = eventStartDate(obj);
  if (!start) return 'past';
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const todayStart = dayStart(now);
  const tomorrowStart = todayStart + 86_400_000;
  const day = dayStart(start);
  if (day === todayStart) return 'today';
  if (day >= tomorrowStart) return 'upcoming';
  return 'past';
}

function eventTimeText(obj: ShiguangObject): string {
  if (isEventAllDay(obj)) {
    const start = eventStartDate(obj);
    const end = eventEndDate(obj);
    if (start && end) {
      const lastDay = new Date(end.getTime() - 60_000);
      if (
        start.getFullYear() === lastDay.getFullYear() &&
        start.getMonth() === lastDay.getMonth() &&
        start.getDate() === lastDay.getDate()
      ) {
        return '全天';
      }
    }
    return formatEventTimeRange(obj);
  }
  return formatEventTimeRange(obj);
}

function eventRecurrenceText(obj: ShiguangObject): string | null {
  const info = recurrenceDisplayInfo((obj.payload ?? {}) as Record<string, unknown>);
  if (!info) return null;
  if (!info.nextShort) return info.text;
  const head = info.text.split(' ')[0] ?? info.text;
  return `${head} · 下次 ${info.nextShort}`;
}

const textOf = (obj: ShiguangObject, key: string): string | null => {
  const raw = obj.payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
};

function stringsOf(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
    : [];
}

export const EVENT_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 220, display: (obj) => textOf(obj, 'title') ?? '未命名日程' },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    writable: false,
    width: 96,
    options: EVENT_STATUS_OPTIONS,
    display: (obj) => eventStatusOf(obj as ShiguangObject),
  },
  {
    key: 'time',
    label: '时间',
    kind: 'text',
    align: 'right',
    width: 160,
    display: (obj) => eventTimeText(obj as ShiguangObject),
  },
  {
    key: 'start_at',
    label: '开始时间',
    kind: 'datetime',
    width: 132,
  },
  {
    key: 'end_at',
    label: '结束时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
    display: (obj) => textOf(obj as ShiguangObject, 'end_at') ?? undefined,
  },
  {
    key: 'priority',
    label: '优先级',
    kind: 'priority',
    writable: false,
    width: 84,
    options: EVENT_PRIORITY_OPTIONS,
  },
  {
    key: 'recurrence',
    label: '循环',
    kind: 'text',
    width: 180,
    maxChars: 28,
    display: (obj) => eventRecurrenceText(obj as ShiguangObject) ?? undefined,
  },
  { key: 'location', label: '地点', kind: 'text', width: 130, display: (obj) => textOf(obj as ShiguangObject, 'location') ?? undefined },
  { key: 'attendees', label: '参与者', kind: 'refs', width: 140 },
  { key: 'tags', label: '标签', kind: 'tags', width: 140 },
  { key: 'all_day', label: '全天', kind: 'bool', defaultHidden: true, width: 72 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'content', label: '内容', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  {
    key: 'key_points',
    label: '要点',
    kind: 'tags',
    defaultHidden: true,
    width: 150,
    display: (obj) => stringsOf((obj as ShiguangObject).payload?.key_points),
  },
  {
    key: 'recurrence_rule',
    label: '循环规则',
    kind: 'text',
    maxChars: 28,
    defaultHidden: true,
    width: 160,
    display: (obj) => eventRecurrenceText(obj as ShiguangObject) ?? undefined,
  },
  {
    key: 'captured_at',
    label: '采集时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
    display: (obj) => textOf(obj as ShiguangObject, 'captured_at') ?? undefined,
  },
  {
    key: 'reviewed_at',
    label: '已回看时间',
    kind: 'datetime',
    defaultHidden: true,
    width: 132,
    display: (obj) => textOf(obj as ShiguangObject, 'reviewed_at') ?? undefined,
  },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 132 },
];

/** 派生 / 二进制引用字段（只进筛选，不进数据列）。 */
export const EVENT_FILTER_ONLY_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  {
    key: 'time_bucket',
    label: '时间分组',
    kind: 'status',
    writable: false,
    options: EVENT_TIME_BUCKET_OPTIONS,
    display: (obj) => eventTimeBucketOf(obj as ShiguangObject),
  },
  {
    key: 'media_refs',
    label: '媒体引用',
    kind: 'refs',
    writable: false,
    display: (obj) => stringsOf((obj as ShiguangObject).payload?.media_refs),
  },
];

export interface EventSchemaDeps {
  /** Relations snapshot（attendee: src=event, dst=contact）。 */
  relations?: ObjectRelation[];
  /** Contact objects used to resolve attendee names. */
  contacts?: ShiguangObject[];
}

/** 搜索补充：content / 旧 notes 键 + key_points + location + 循环文案 + 参与者姓名。 */
export function eventSearchTextOf(
  obj: ShiguangObject,
  deps: Pick<EventSchemaDeps, 'relations' | 'contacts'> = {}
): string {
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ['content', 'notes', 'location'] as const) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) parts.push(v.trim());
  }
  for (const point of stringsOf(p.key_points)) parts.push(point);
  const rec = eventRecurrenceText(obj);
  if (rec) parts.push(rec);
  const attendees = summarizeEventAttendees(obj.object_id, deps.relations, deps.contacts, 10);
  if (attendees.count > 0) parts.push(...attendees.names);
  return parts.join(' ');
}

export function createEventSchema(deps: EventSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const fields: ViewFieldDef<ShiguangObject>[] = EVENT_FIELDS.map((def) =>
    def.key === 'attendees'
      ? {
          ...def,
          display: (obj: ShiguangObject) => {
            const summary = summarizeEventAttendees(
              obj.object_id,
              deps.relations,
              deps.contacts,
              3
            );
            return summary.count > 0 ? summary.names : undefined;
          },
        }
      : def
  );
  const renderFieldAffix = (
    fieldKey: string,
    obj: ShiguangObject,
    _ctx: FieldDisplayContext
  ): ReactNode | null => {
    if (fieldKey !== 'priority') return null;
    const raw = textOf(obj as ShiguangObject, 'priority');
    if (!raw) return null;
    const option = EVENT_PRIORITY_OPTIONS.find((opt) => opt.value === raw);
    if (!option) return null;
    const toneClass =
      option.value === 'urgent' || option.value === 'high'
        ? 'text-status-danger'
        : option.value === 'normal'
          ? 'text-status-warning'
          : 'text-ink-muted';
    return createElement(
      'span',
      {
        'data-priority-affix': option.value,
        'data-field-affix': 'priority',
        className: `inline-flex items-center gap-1 ${toneClass}`,
      },
      createElement('span', { className: 'h-1.5 w-1.5 shrink-0 rounded-full bg-current', 'aria-hidden': 'true' }),
      createElement('span', { className: 'min-w-0 truncate' }, option.label)
    );
  };
  return {
    specUrn: SPEC_URNS.EVENT,
    label: '日程',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => String(obj.payload?.title ?? '未命名日程'),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'time_bucket',
    timelineField: 'start_at',
    feedField: 'updated_at',
    fields,
    filterOnlyFields: EVENT_FILTER_ONLY_FIELDS,
    defaultViews: ['table'],
    legacyKeyAliases: { notes: 'content', updated: 'updated_at' },
    groupableFields: ['time_bucket', 'status', 'priority', 'recurrence', 'location'],
    writableFields: [],
    searchText: (obj) => eventSearchTextOf(obj, deps),
    renderFieldAffix,
  };
}

/** 默认日程 schema：供测试 / 快照复用；页面使用 `createEventSchema({ relations, contacts })`。 */
export const eventSchema: ObjectViewSchema<ShiguangObject> = createEventSchema();
