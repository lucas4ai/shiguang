/**
 * 日程（event）对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 136）。
 *
 * 纯数据描述（无 JSX / 无副作用），可被单测与页面复用：
 * - 看板 `boardField: 'time_bucket'`（**派生**时间桶：今天 / 即将 / 已过）只放在
 *   `filterOnlyFields`（派生字段只进筛选，不进字段配置 / 数据列）；只读看板仍可按它只读分列展示，
 *   不可跨列拖拽（无写入口、字段 `writable: false` → 不渲染拖拽手柄）；
 * - 参与者由 relations + contacts 解析（`createEventSchema({ relations, contacts })` → refs 字段走
 *   `fieldDisplay` 输出姓名，不输出对象 JSON / raw id）；
 * - 地点 / 时间范围（含全天）/ 循环文案（含下次触发）保留为字段展示，零 raw ISO / 英文枚举。
 */
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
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

const EVENT_PRIORITY_OPTIONS: Array<{ value: string; label: string; tone: 'danger' | 'warning' | 'neutral' }> = [
  { value: 'high', label: '高', tone: 'danger' },
  { value: 'medium', label: '中', tone: 'warning' },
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
  { key: 'start_at', label: '开始时间', kind: 'datetime', defaultHidden: true, width: 132 },
  {
    key: 'priority',
    label: '优先级',
    kind: 'priority',
    writable: false,
    defaultHidden: true,
    width: 84,
    options: EVENT_PRIORITY_OPTIONS,
  },
  { key: 'all_day', label: '全天', kind: 'bool', defaultHidden: true, width: 72 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'content', label: '内容', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 132 },
];

export interface EventSchemaDeps {
  /** Relations snapshot（attendee: src=event, dst=contact）。 */
  relations?: ObjectRelation[];
  /** Contact objects used to resolve attendee names. */
  contacts?: ShiguangObject[];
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
    filterOnlyFields: [
      {
        key: 'time_bucket',
        label: '时间分组',
        kind: 'status',
        writable: false,
        options: EVENT_TIME_BUCKET_OPTIONS,
        display: (obj) => eventTimeBucketOf(obj as ShiguangObject),
      },
    ],
  };
}

/** 默认日程 schema：供测试 / 快照复用；页面使用 `createEventSchema({ relations, contacts })`。 */
export const eventSchema: ObjectViewSchema<ShiguangObject> = createEventSchema();
