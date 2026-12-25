/**
 * Pure helpers for the 日程 / 事件 (event) dedicated view.
 * Everything groups by the local calendar day of `start_at` (派生，不落库).
 */
import type { ShiguangObject } from '@shiguang/core';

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

/** Builds a 6-week (42-cell) month grid starting on Sunday. */
export function buildMonthCells(year: number, month: number, now: Date = new Date()): CalendarCell[] {
  const first = new Date(year, month, 1);
  const gridStart = new Date(year, month, 1 - first.getDay());
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    cells.push({
      date,
      inMonth: date.getMonth() === month,
      isToday: sameLocalDay(date, now),
    });
  }
  return cells;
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
