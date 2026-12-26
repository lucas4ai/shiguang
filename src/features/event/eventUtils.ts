/**
 * Pure helpers for the 日程 / 事件 (event) dedicated view.
 * Everything groups by the local calendar day of `start_at` (派生，不落库).
 */
import {
  SPEC_URNS,
  listContactAttendeeEventIds,
  listEventAttendeeIds,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { buildMonthGrid, dayKeyOf, dayKeyToDate } from '../todo/todoDates';

export function parseEventDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function eventStartDate(obj: ShiguangObject): Date | null {
  return parseEventDate(obj.payload?.start_at);
}

export function eventEndDate(obj: ShiguangObject): Date | null {
  return parseEventDate(obj.payload?.end_at);
}

export function isEventAllDay(obj: ShiguangObject): boolean {
  return obj.payload?.all_day === true;
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export interface EventBuckets {
  today: ShiguangObject[];
  upcoming: ShiguangObject[];
  past: ShiguangObject[];
}

/** Groups events by local calendar day relative to `now`: 今天 / 即将 / 已过. */
export function groupEventsByTime(
  objects: readonly ShiguangObject[],
  now: Date = new Date()
): EventBuckets {
  const todayStart = startOfLocalDay(now);
  const tomorrowStart = todayStart + 86_400_000;
  const today: ShiguangObject[] = [];
  const upcoming: ShiguangObject[] = [];
  const past: ShiguangObject[] = [];
  const sorted = sortEventsAsc(objects);
  for (const obj of sorted) {
    const start = eventStartDate(obj);
    if (!start) {
      past.push(obj);
      continue;
    }
    const day = startOfLocalDay(start);
    if (day === todayStart) today.push(obj);
    else if (day >= tomorrowStart) upcoming.push(obj);
    else past.push(obj);
  }
  past.sort((a, b) => {
    const at = eventStartDate(a)?.getTime() ?? 0;
    const bt = eventStartDate(b)?.getTime() ?? 0;
    return bt - at;
  });
  return { today, upcoming, past };
}

export type EventSortKey = 'start_asc' | 'updated_desc' | 'title_asc';

/** Sorts events by the chosen key (default = start time ascending, event 主维度）。 */
export function sortEventsBy(events: readonly ShiguangObject[], sortBy: EventSortKey): ShiguangObject[] {
  if (sortBy === 'start_asc') return sortEventsAsc([...events]);
  const base = [...events];
  if (sortBy === 'title_asc') {
    return base.sort(
      (a, b) =>
        String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''), 'zh-CN') ||
        b.updated_at.localeCompare(a.updated_at)
    );
  }
  return base.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export const EVENT_SORT_OPTIONS: ReadonlyArray<{ value: EventSortKey; label: string }> = [
  { value: 'start_asc', label: '按开始时间' },
  { value: 'updated_desc', label: '最近更新' },
  { value: 'title_asc', label: '标题 A→Z' },
];

export function sortEventsAsc(objects: readonly ShiguangObject[]): ShiguangObject[] {
  return [...objects].sort((a, b) => {
    const at = eventStartDate(a)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const bt = eventStartDate(b)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return at - bt;
  });
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** 「全天」 or 「15:00–17:00」/ 跨天「12-25 15:00 – 12-26 09:00」/ 无结束时间「15:00」. */
export function formatEventTimeRange(obj: ShiguangObject): string {
  const start = eventStartDate(obj);
  if (!start) return '时间待定';
  if (isEventAllDay(obj)) {
    const end = eventEndDate(obj);
    if (!end) return '全天';
    // all_day end_at 为结束日次日 00:00；展示含结束日当天。
    const lastDay = new Date(end.getTime() - 60_000);
    if (sameLocalDay(start, lastDay)) return '全天';
    return `全天 · ${pad2(start.getMonth() + 1)}-${pad2(start.getDate())} 至 ${pad2(
      lastDay.getMonth() + 1
    )}-${pad2(lastDay.getDate())}`;
  }
  const startText = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
  const end = eventEndDate(obj);
  if (!end) return startText;
  if (sameLocalDay(start, end)) {
    return `${startText}–${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
  }
  const dateFmt = (d: Date) =>
    `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return `${dateFmt(start)} – ${dateFmt(end)}`;
}

export function formatEventDayLabel(date: Date): string {
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  return `${date.getMonth() + 1}月${date.getDate()}日 周${weekdays[date.getDay()]}`;
}

export interface CalendarCell {
  date: Date;
  inMonth: boolean;
  isToday: boolean;
}

/** Builds a 6-week (42-cell) month grid — delegates to the shared
 * Monday-first implementation in todoDates (P1-5: single grid math). */
export function buildMonthCells(year: number, month: number, now: Date = new Date()): CalendarCell[] {
  const grid = buildMonthGrid(year, month);
  return grid.map((date) => ({
    date,
    inMonth: date.getMonth() === month,
    isToday: sameLocalDay(date, now),
  }));
}

export function eventsOnLocalDay(
  objects: readonly ShiguangObject[],
  date: Date
): ShiguangObject[] {
  return sortEventsAsc(objects).filter((obj) => {
    const start = eventStartDate(obj);
    return start ? sameLocalDay(start, date) : false;
  });
}

/**
 * One pass over events → Map<dayKey, timed events[]> (P1-6: replaces the
 * per-cell `eventsOnLocalDay` full scans; 42 lookups per month total).
 * Timed events land on their local start day.
 */
export function buildEventDayMap(
  objects: readonly ShiguangObject[]
): Map<string, ShiguangObject[]> {
  const map = new Map<string, ShiguangObject[]>();
  const timed = sortEventsAsc(objects.filter((obj) => !isEventAllDay(obj)));
  for (const obj of timed) {
    const start = eventStartDate(obj);
    if (!start) continue;
    const key = dayKeyOf(start);
    const bucket = map.get(key) ?? [];
    bucket.push(obj);
    map.set(key, bucket);
  }
  return map;
}

/** A multi-day all-day event covers [startDay, lastDay] inclusive locally. */
export function allDayCoverRange(obj: ShiguangObject): { startDay: string; lastDay: string } | null {
  if (!isEventAllDay(obj)) return null;
  const start = eventStartDate(obj);
  if (!start) return null;
  const startDay = dayKeyOf(start);
  const end = eventEndDate(obj);
  if (!end) return { startDay, lastDay: startDay };
  // end_at is the day after the last covered day (next-day 00:00).
  const lastDate = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const lastDay = dayKeyOf(lastDate < start ? start : lastDate);
  return { startDay, lastDay };
}

/**
 * One pass over all-day events → Map<dayKey, events[]> expanded across every
 * covered day so the shared calendar can draw continuous full-width bars.
 */
export function buildAllDayDayMap(
  objects: readonly ShiguangObject[]
): Map<string, ShiguangObject[]> {
  const map = new Map<string, ShiguangObject[]>();
  for (const obj of objects) {
    const range = allDayCoverRange(obj);
    if (!range) continue;
    let cursor = dayKeyToDate(range.startDay);
    // Iterate day keys inclusively (bounded at 62 days for safety).
    for (let i = 0; i < 62; i += 1) {
      const key = dayKeyOf(cursor);
      const bucket = map.get(key) ?? [];
      bucket.push(obj);
      map.set(key, bucket);
      if (key === range.lastDay) break;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
    }
  }
  return map;
}

/** Whole-day continuation markers for an all-day bar spanning `range`. */
export function allDayBarSpans(_obj: ShiguangObject, dayKey: string, range: { startDay: string; lastDay: string }): { isStart: boolean; isEnd: boolean } {
  return {
    isStart: dayKey === range.startDay,
    isEnd: dayKey === range.lastDay,
  };
}

export function contactDisplayName(
  obj: ShiguangObject | undefined,
  fallbackId = ''
): string {
  const title = obj?.payload?.title;
  if (typeof title === 'string' && title.trim()) return title.trim();
  return fallbackId || '未命名联系人';
}

/** 「张三、李四 +1」；空列表返回空串，max 至少显示 1 人。 */
export function formatAttendeeSummary(names: readonly string[], max = 2): string {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  if (clean.length === 0) return '';
  const limit = Math.max(1, Math.floor(max));
  const shown = clean.slice(0, limit).join('、');
  const rest = clean.length - limit;
  return rest > 0 ? `${shown} +${rest}` : shown;
}

export interface EventAttendeeSummary {
  /** Existing (non-deleted) contact object ids linked via attendee relations. */
  attendeeIds: string[];
  names: string[];
  count: number;
  /** Compact display label, e.g. `张三、李四 +1`; empty when no attendees. */
  label: string;
}

/**
 * Resolves an event's attendee summary from relations (src=event, dst=contact,
 * kind='attendee') + the available contact objects.
 */
export function summarizeEventAttendees(
  eventId: string,
  relations: readonly ObjectRelation[] | undefined,
  contacts: readonly ShiguangObject[] | undefined,
  maxNames = 2
): EventAttendeeSummary {
  const ids = listEventAttendeeIds(relations ?? [], eventId);
  const byId = new Map((contacts ?? []).map((contact) => [contact.object_id, contact]));
  const attendeeIds: string[] = [];
  const names: string[] = [];
  for (const id of ids) {
    const contact = byId.get(id);
    if (!contact || contact.deleted_at) continue;
    attendeeIds.push(id);
    names.push(contactDisplayName(contact, id));
  }
  return {
    attendeeIds,
    names,
    count: names.length,
    label: formatAttendeeSummary(names, maxNames),
  };
}

/** Reverse lookup for contact detail: attended events ordered by start_at asc. */
export function eventsForContact(
  contactId: string,
  relations: readonly ObjectRelation[] | undefined,
  events: readonly ShiguangObject[] | undefined
): ShiguangObject[] {
  const ids = new Set(listContactAttendeeEventIds(relations ?? [], contactId));
  if (ids.size === 0) return [];
  return sortEventsAsc(
    (events ?? []).filter(
      (obj) => ids.has(obj.object_id) && obj.spec_urn === SPEC_URNS.EVENT && !obj.deleted_at
    )
  );
}
