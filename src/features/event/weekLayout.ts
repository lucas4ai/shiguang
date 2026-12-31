/**
 * Week-grid layout math (P1-7 / C5) — pure functions, no React/DOM.
 *
 * Geometry contract (calendar-design §6): 48px per hour, blocks positioned
 * by `top = (startMinutes/60)*48` and `height = (durationMinutes/60)*48`,
 * minimum height 22px, overlapping events share at most 3 columns (each
 * ≥ 33% width; deeper overlaps stack with a `+N` tail), and multi-day /
 * out-of-week events are sliced per visible day with ←/→ continuation marks.
 */
import type { ShiguangObject } from '@shiguang/core';
import { eventEndDate, eventStartDate, isEventAllDay } from './eventUtils';
import { dayKeyOf } from '../todo/todoDates';

/** Week grid constants shared by WeekGrid.tsx and these helpers. */
export const WEEK_HOUR_PX = 48;
export const WEEK_MIN_BLOCK_PX = 22;
/** At most 3 parallel tracks; the 4th+ collapse into a `+N` stack tail. */
export const WEEK_MAX_TRACKS = 3;

export interface WeekInputEvent {
  id: string;
  obj: ShiguangObject;
  /** Minutes from the day's 00:00 for the block start (clamped to the day). */
  startMin: number;
  /** Duration in minutes within the day (≥ 1). */
  durationMin: number;
}

export interface WeekBlockLayout {
  id: string;
  obj: ShiguangObject;
  startMin: number;
  durationMin: number;
  /** Rendered px geometry inside the day column. */
  topPx: number;
  heightPx: number;
  /** 0-based overlap column and how many columns share this cluster. */
  track: number;
  trackCount: number;
  /** True when a cluster exceeded 3 tracks — this block shows `+N`. */
  isStackTail: boolean;
  /** Hidden events folded into this stack (for title/aria). */
  stackExtra: number;
}

/** Minutes from midnight for a Date, in local wall clock. */
export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Start-of-day ms for local date math. */
export function startOfDayMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/**
 * Builds the week input list for one visible day: timed events whose local
 * interval intersects the day, sliced to the day (all-day events are handled
 * by the caller's all-day strip, not the time axis).
 */
export function buildWeekDayEvents(
  objects: readonly ShiguangObject[],
  day: Date
): WeekInputEvent[] {
  const dayStart = startOfDayMs(day);
  const dayEnd = dayStart + 86_400_000;
  const result: WeekInputEvent[] = [];
  for (const obj of objects) {
    if (obj.deleted_at || isEventAllDay(obj)) continue;
    const start = eventStartDate(obj);
    if (!start) continue;
    const end = eventEndDate(obj) ?? new Date(start.getTime() + 60 * 60 * 1000);
    const startMs = Math.max(start.getTime(), dayStart);
    const endMs = Math.min(end.getTime(), dayEnd);
    if (endMs <= startMs) continue;
    const startMin = Math.round((startMs - dayStart) / 60000);
    const durationMin = Math.max(1, Math.round((endMs - startMs) / 60000));
    result.push({ id: obj.object_id, obj, startMin, durationMin });
  }
  result.sort((a, b) => a.startMin - b.startMin || b.durationMin - a.durationMin);
  return result;
}

export interface WeekOverlapGroup {
  /** Events in this overlap cluster (sorted by start, then duration desc). */
  events: WeekInputEvent[];
  /** px start of the cluster (min top). */
  topPx: number;
  /** px end of the cluster (max bottom). */
  bottomPx: number;
}

/**
 * Groups events into overlap clusters: two events share a cluster when their
 * [start, end) intervals intersect. Clusters are laid out independently, so
 * overlapping mornings don't shrink a non-overlapping afternoon.
 */
export function groupWeekOverlaps(events: readonly WeekInputEvent[]): WeekOverlapGroup[] {
  const groups: WeekOverlapGroup[] = [];
  let current: WeekInputEvent[] = [];
  let currentEndMin = -1;
  const flush = () => {
    if (current.length > 0) {
      const tops = current.map((e) => (e.startMin / 60) * WEEK_HOUR_PX);
      const bottoms = current.map((e) => blockBottomPx(e));
      groups.push({
        events: [...current],
        topPx: Math.min(...tops),
        bottomPx: Math.max(...bottoms),
      });
    }
    current = [];
    currentEndMin = -1;
  };
  for (const ev of events) {
    if (current.length > 0 && ev.startMin >= currentEndMin) {
      flush();
    }
    current.push(ev);
    const evEnd = ev.startMin + ev.durationMin;
    if (current.length === 1 || evEnd > currentEndMin) currentEndMin = evEnd;
  }
  flush();
  return groups;
}

/** px height for an event: duration-scaled with the 22px minimum. */
export function blockHeightPx(durationMin: number): number {
  return Math.max(WEEK_MIN_BLOCK_PX, (durationMin / 60) * WEEK_HOUR_PX);
}

/** px bottom edge of a block (top + height). */
export function blockBottomPx(ev: WeekInputEvent): number {
  return (ev.startMin / 60) * WEEK_HOUR_PX + blockHeightPx(ev.durationMin);
}

/**
 * Lays out one day's events into absolute-positioned blocks. Overlap
 * clusters get greedy first-fit track assignment capped at `WEEK_MAX_TRACKS`
 * (3); events beyond the cap fold into the visually last track as a `+N`
 * stack (each stack member still opens the object on click).
 */
export function layoutWeekDay(events: readonly WeekInputEvent[]): WeekBlockLayout[] {
  const groups = groupWeekOverlaps(events);
  const layouts: WeekBlockLayout[] = [];
  for (const group of groups) {
    // First-fit track assignment within the cluster.
    const tracks: WeekInputEvent[][] = [];
    const assigned = new Map<string, number>();
    for (const ev of group.events) {
      let track = -1;
      for (let t = 0; t < tracks.length; t += 1) {
        const last = tracks[t][tracks[t].length - 1];
        if (ev.startMin >= last.startMin + last.durationMin) {
          track = t;
          break;
        }
      }
      if (track === -1) {
        tracks.push([ev]);
        track = tracks.length - 1;
      } else {
        tracks[track].push(ev);
      }
      assigned.set(ev.id, track);
    }
    const trackCount = Math.min(tracks.length, WEEK_MAX_TRACKS);
    const overflow = tracks.length - WEEK_MAX_TRACKS;
    // Count how many overflow events fold into each remaining slot.
    let remainingOverflow = Math.max(0, overflow);
    const stackExtra = new Map<string, number>();
    // Walk clusters in reverse so the bottom-most visible track carries +N.
    const visibleTracks = Math.min(tracks.length, WEEK_MAX_TRACKS);
    if (remainingOverflow > 0) {
      for (let t = visibleTracks - 1; t >= 0 && remainingOverflow > 0; t -= 1) {
        const last = tracks[t][tracks[t].length - 1];
        stackExtra.set(last.id, remainingOverflow);
        remainingOverflow = 0;
      }
    }
    for (const ev of group.events) {
      const rawTrack = assigned.get(ev.id) ?? 0;
      const track = Math.min(rawTrack, WEEK_MAX_TRACKS - 1);
      const isStackTail = rawTrack >= WEEK_MAX_TRACKS;
      layouts.push({
        id: ev.id,
        obj: ev.obj,
        startMin: ev.startMin,
        durationMin: ev.durationMin,
        topPx: (ev.startMin / 60) * WEEK_HOUR_PX,
        heightPx: blockHeightPx(ev.durationMin),
        track,
        trackCount,
        isStackTail,
        stackExtra: stackExtra.get(ev.id) ?? 0,
      });
    }
  }
  return layouts;
}

/** Week column width share in percent (each track ≥ 33% at ≤3 tracks). */
export function trackWidthPercent(trackCount: number): number {
  const count = Math.max(1, Math.min(trackCount, WEEK_MAX_TRACKS));
  return 100 / count;
}

export interface EventDaySlice {
  /** `YYYY-MM-DD` of the slice's local day. */
  dayKey: string;
  /** True when the event starts on this day. */
  isStart: boolean;
  /** True when the event ends on this day (inclusive). */
  isEnd: boolean;
}

/**
 * Slices an event's local interval into per-day keys. The last covered day
 * is the day BEFORE `end_at`'s local day when the event ends at/after that
 * day's midnight, i.e. the interval is [start, end) — an event ending
 * exactly at midnight does not occupy the next day.
 */
export function sliceEventDays(obj: ShiguangObject, maxDays = 62): EventDaySlice[] {
  const start = eventStartDate(obj);
  if (!start) return [];
  const end = eventEndDate(obj) ?? start;
  const slices: EventDaySlice[] = [];
  let cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const startKey = dayKeyOf(start);
  const endKey = dayKeyOf(end);
  const endTimeOfDay = end.getHours() * 60 + end.getMinutes();
  // [start, end): ending exactly at local midnight belongs to the previous day.
  const lastKey = endTimeOfDay === 0 && endKey !== startKey
    ? dayKeyOf(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1))
    : endKey;
  for (let i = 0; i < maxDays; i += 1) {
    const key = dayKeyOf(cursor);
    slices.push({ dayKey: key, isStart: key === startKey, isEnd: key === lastKey });
    if (key === lastKey) break;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1);
  }
  return slices;
}

/** Current-time line position in px from the day top (null outside 0–24h). */
export function nowLinePx(now: Date, day: Date): number | null {
  if (
    now.getFullYear() !== day.getFullYear() ||
    now.getMonth() !== day.getMonth() ||
    now.getDate() !== day.getDate()
  ) {
    return null;
  }
  return (minutesOfDay(now) / 60) * WEEK_HOUR_PX;
}

/**
 * Item 141（design.md §25.6）：周视图初次进入时的首屏滚动目标（分钟，从 00:00 起）。
 *
 * - 今天在周内 → 当前时刻 − 1h（但不早于工作时段起点 08:00，避免深夜停在全天空白处）；
 * - 今天不在周内 → 工作时段起点 08:00。
 */
export const WEEK_WORK_START_MIN = 8 * 60;

export function weekInitialScrollMinute(nowMinutes: number, todayInWeek: boolean): number {
  if (!todayInWeek) return WEEK_WORK_START_MIN;
  const target = Math.round(nowMinutes) - 60;
  return Math.max(WEEK_WORK_START_MIN, Number.isFinite(target) ? target : WEEK_WORK_START_MIN);
}
