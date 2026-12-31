/**
 * Week time-axis grid (P1-7 / C5): 7 (or 3 on narrow screens via `dayCount`)
 * columns × 0–24h at 48px/hour, blocks positioned by the pure helpers in
 * `weekLayout.ts`, an all-day strip on top, a live current-time line, and
 * ←/→ continuation marks on cross-week events. Blocks are read-only —
 * clicking one opens the object; rescheduling goes through the composer
 * (calendar-design §0/§6: no drag editing in phase 1).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { dayKeyOf } from '../../features/todo/todoDates';
import { formatEventTimeRange, isEventAllDay } from '../../features/event/eventUtils';
import {
  WEEK_HOUR_PX,
  WEEK_MIN_BLOCK_PX,
  buildWeekDayEvents,
  layoutWeekDay,
  nowLinePx,
  trackWidthPercent,
  type WeekBlockLayout,
} from '../../features/event/weekLayout';
import { BillDueBadge, ReminderDot, buildBillDayMap } from './CalendarMarks';
import type { CalendarCursor } from './Calendar';

const WEEKDAY_HEADER = ['一', '二', '三', '四', '五', '六', '日'] as const;

export interface WeekGridProps {
  /** Timed + all-day events (already filtered to this type, non-deleted). */
  events: ShiguangObject[];
  /** P1-8 marks source. */
  allObjects?: ShiguangObject[];
  /** Controlled cursor; `month` is the month, `year` the year of the week's Thursday. */
  cursor: CalendarCursor;
  onCursorChange: (cursor: CalendarCursor) => void;
  /** 7 天完整展示（列宽自适应整周，不再窄屏只显示 3 列）。 */
  dayCount?: 7 | 3;
  /** Anchor date (today); the week containing it is shown first. */
  onSelect: (obj: ShiguangObject) => void;
  /** Item 118：隐藏自带周导航行（周标题 / 上一周下一周 / 今天由日历页顶部工具栏承接）。 */
  hideHeader?: boolean;
}

interface WeekDayColumn {
  date: Date;
  dayKey: string;
  isToday: boolean;
}

/** Monday-based start of the week containing `date`. */
function startOfWeek(date: Date): Date {
  const lead = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - lead);
}

/** Shifts the cursor by `delta` weeks, keeping the cursor anchored mid-week. */
function shiftWeek(cursor: CalendarCursor, delta: number): CalendarCursor {
  const thursday = new Date(cursor.year, cursor.month, cursor.day ?? 1);
  thursday.setDate(thursday.getDate() + delta * 7);
  return { year: thursday.getFullYear(), month: thursday.getMonth(), day: thursday.getDate() };
}

/**
 * Item 141（§25.6）：窄列阈值 —— 面板展开后列宽约 96px（1024 视口 ≈ 73px），
 * 低于该宽度时去掉行内图标、收紧内边距，让标题 / 时间地点两行保持可辨（title 全文始终保留）。
 */
const WEEK_NARROW_COL_PX = 120;

function WeekBlock({
  layout,
  onSelect,
  narrow,
}: {
  layout: WeekBlockLayout;
  onSelect: (obj: ShiguangObject) => void;
  narrow: boolean;
}) {
  const { obj, topPx, heightPx, track, trackCount, stackExtra } = layout;
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
  const closed = status === 'done' || status === 'cancelled';
  const title = String(obj.payload?.title ?? '未命名日程');
  const timeText = formatEventTimeRange(obj);
  const location = typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
  const compact = heightPx < 34; // single-line: drop the time range
  // 1.5h+ 的块（≥64px）允许标题折成 2 行（14/500），短块保持「标题 + 时间/地点」两行可读。
  const allowTwoLineTitle = heightPx >= 64;
  const metaText = location ? `${timeText} · ${location}` : timeText;
  const widthPercent = trackWidthPercent(trackCount);
  const fullTitle = [title, timeText, location].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      data-calendar-week-block={obj.object_id}
      onClick={() => onSelect(obj)}
      onContextMenu={(e) => {
        // Item 141（§25.3）：右键事件块 = 点击（面板直接进入该对象二级详情），阻止原生菜单。
        e.preventDefault();
        e.currentTarget.focus();
        onSelect(obj);
      }}
      title={fullTitle}
      aria-label={`${title}，${metaText}`}
      className={`sg-week-block absolute overflow-hidden rounded-sm border-l-2 text-left text-label transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
        compact ? 'sg-week-block--compact' : ''
      } ${
        narrow ? 'px-0.5 py-px' : 'px-1 py-px'
      } ${
        closed
          ? 'border-line-strong bg-surface-muted text-ink-muted line-through'
          : 'border-accent bg-accent-soft text-accent hover:brightness-95'
      }`}
      style={{
        top: `${topPx}px`,
        height: `${heightPx}px`,
        left: `calc(${(track * 100) / trackCount}% + 1px)`,
        width: `calc(${widthPercent}% - 2px)`,
        minHeight: WEEK_MIN_BLOCK_PX,
      }}
    >
      {compact ? (
        <span className="flex min-w-0 items-center gap-1">
          {!narrow && <CalendarDays className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
          <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
          <span className="sg-week-block__title min-w-0 flex-1 truncate">{title}</span>
          {stackExtra > 0 && (
            <span className="shrink-0 rounded bg-surface px-1 text-label font-medium tabular-nums" title={`${stackExtra} 条重叠日程`}>
              +{stackExtra}
            </span>
          )}
        </span>
      ) : (
        <>
          <span className="flex min-w-0 items-start gap-1">
            {!narrow && (
              <CalendarDays className="mt-0.5 h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            )}
            <span
              className={`sg-week-block__title min-w-0 flex-1 ${
                allowTwoLineTitle ? 'line-clamp-2 break-words' : 'truncate'
              }`}
            >
              {title}
            </span>
            {stackExtra > 0 && (
              <span className="shrink-0 rounded bg-surface px-1 text-label font-medium tabular-nums" title={`${stackExtra} 条重叠日程`}>
                +{stackExtra}
              </span>
            )}
          </span>
          <span className="sg-week-block__meta block truncate text-meta opacity-80 tabular-nums">
            {metaText}
          </span>
        </>
      )}
    </button>
  );
}

export function WeekGrid({
  events,
  allObjects,
  cursor,
  onCursorChange,
  dayCount = 7,
  onSelect,
  hideHeader = false,
}: WeekGridProps) {
  const today = useMemo(() => new Date(), []);
  const todayKey = dayKeyOf(today);
  // Item 141：监听列宽 → 窄列（面板展开）收起行内图标、收紧内边距（标题 / 时间地点保持可辨）。
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [colPx, setColPx] = useState(0);
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const col = grid.querySelector<HTMLElement>('[data-week-day-col]');
      if (!col) return;
      const next = Math.round(col.clientWidth);
      setColPx((prev) => (prev === next ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [dayCount]);
  const narrowWeek = colPx > 0 && colPx < WEEK_NARROW_COL_PX;

  // Week days: the 7-day window containing the cursor's anchor day.
  const weekDays = useMemo<WeekDayColumn[]>(() => {
    const anchor = new Date(cursor.year, cursor.month, cursor.day ?? 1);
    const start = startOfWeek(anchor);
    return Array.from({ length: dayCount }, (_, i) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      return { date, dayKey: dayKeyOf(date), isToday: dayKeyOf(date) === todayKey };
    });
  }, [cursor.year, cursor.month, cursor.day, dayCount, todayKey]);

  const timedByDay = useMemo(() => {
    const map = new Map<string, WeekBlockLayout[]>();
    for (const col of weekDays) {
      map.set(col.dayKey, layoutWeekDay(buildWeekDayEvents(events, col.date)));
    }
    return map;
  }, [events, weekDays]);

  const allDayByDay = useMemo(() => {
    const map = new Map<string, ShiguangObject[]>();
    for (const obj of events) {
      if (!isEventAllDay(obj) || obj.deleted_at) continue;
      const start = obj.payload?.start_at ? new Date(String(obj.payload.start_at)) : null;
      if (!start || Number.isNaN(start.getTime())) continue;
      const endRaw = obj.payload?.end_at ? new Date(String(obj.payload.end_at)) : null;
      const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      let lastDay = startDay;
      if (endRaw && !Number.isNaN(endRaw.getTime())) {
        const endDay = new Date(endRaw.getFullYear(), endRaw.getMonth(), endRaw.getDate());
        // all_day end is next-day 00:00 → last covered day is the previous day.
        lastDay = endDay.getTime() === startDay.getTime() ? startDay : new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() - 1);
        if (lastDay < startDay) lastDay = startDay;
      }
      for (const col of weekDays) {
        if (col.date >= startDay && col.date <= lastDay) {
          const bucket = map.get(col.dayKey) ?? [];
          bucket.push(obj);
          map.set(col.dayKey, bucket);
        }
      }
    }
    return map;
  }, [events, weekDays]);

  const reminderByDay = useMemo(() => {
    const map = new Map<string, ShiguangObject[]>();
    for (const obj of allObjects ?? []) {
      if (obj.deleted_at) continue;
      const raw = obj.payload?.reminder_at;
      if (typeof raw !== 'string' || !raw) continue;
      const t = new Date(raw).getTime();
      if (Number.isNaN(t)) continue;
      const key = dayKeyOf(new Date(t));
      const bucket = map.get(key) ?? [];
      bucket.push(obj);
      map.set(key, bucket);
    }
    return map;
  }, [allObjects]);

  const billByDay = useMemo(() => buildBillDayMap(allObjects ?? [], today), [allObjects, today]);

  const goToday = () => {
    onCursorChange({ year: today.getFullYear(), month: today.getMonth(), day: today.getDate() });
  };

  const weekLabel = useMemo(() => {
    const first = weekDays[0]?.date;
    const last = weekDays[weekDays.length - 1]?.date;
    if (!first || !last) return '';
    return first.getMonth() === last.getMonth()
      ? `${first.getFullYear()} 年 ${first.getMonth() + 1} 月 ${first.getDate()}–${last.getDate()} 日`
      : `${first.getFullYear()} 年 ${first.getMonth() + 1} 月 ${first.getDate()} 日 – ${last.getMonth() + 1} 月 ${last.getDate()} 日`;
  }, [weekDays]);

  const hours = Array.from({ length: 24 }, (_, h) => h);

  return (
    <div className="space-y-3 pb-4 sg-calendar md:pb-0" aria-label="日程周视图">
      {/* Header: week label + today + ←/→（Item 118：日历页隐藏，由顶部工具栏承接） */}
      {!hideHeader && (
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <button
            type="button"
            aria-label="上一周"
            onClick={() => onCursorChange(shiftWeek(cursor, -1))}
            className="shrink-0 rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-0 flex-1 truncate text-center text-label font-semibold tabular-nums text-ink sm:min-w-[150px] sm:text-title">
            {weekLabel}
          </span>
          <button
            type="button"
            aria-label="下一周"
            onClick={() => onCursorChange(shiftWeek(cursor, 1))}
            className="shrink-0 rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          onClick={goToday}
          className="shrink-0 rounded-md border border-line px-2 py-0.5 text-label font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          今天
        </button>
      </div>
      )}

      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        {/* All-day strip */}
        <div className="flex border-b border-line bg-surface-muted/40" role="row" aria-label="全天与到期">
          <div className="w-10 shrink-0 py-1.5 text-center text-meta text-ink-muted">全天</div>
          <div className="grid flex-1" style={{ gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))` }}>
            {weekDays.map((col) => {
              const allDay = allDayByDay.get(col.dayKey) ?? [];
              const bills = billByDay.get(col.dayKey) ?? [];
              return (
                <div key={col.dayKey} role="gridcell" className="min-h-[26px] border-r border-line/50 p-0.5 last:border-r-0">
                  {allDay.slice(0, 2).map((obj) => {
                    const title = String(obj.payload?.title ?? '全天日程');
                    return (
                      <button
                        key={obj.object_id}
                        type="button"
                        data-calendar-all-day={obj.object_id}
                        onClick={() => onSelect(obj)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.currentTarget.focus();
                          onSelect(obj);
                        }}
                        title={`${title} · ${formatEventTimeRange(obj)}`}
                        aria-label={`${title}，${formatEventTimeRange(obj)}`}
                        className="mb-0.5 flex w-full items-center gap-1 rounded-sm border border-accent/30 bg-accent-soft px-1 py-px text-left text-label font-medium text-accent transition-colors hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                      >
                        {!narrowWeek && <CalendarDays className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
                        <span className="min-w-0 truncate">{title}</span>
                      </button>
                    );
                  })}
                  {bills.length > 0 && (
                    <div className="px-0.5">
                      <BillDueBadge bills={bills} onSelect={onSelect} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Day headers */}
        <div className="flex border-b border-line" role="row">
          <div className="w-10 shrink-0" />
          <div className="grid flex-1" style={{ gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))` }}>
            {weekDays.map((col) => (
              <div
                key={col.dayKey}
                role="columnheader"
                className={`py-1 text-center text-label font-medium tabular-nums ${
                  col.isToday ? 'text-accent' : 'text-ink-secondary'
                }`}
              >
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-label font-medium tabular-nums ${
                    col.isToday ? 'bg-accent-solid text-white' : ''
                  }`}
                >
                  {col.date.getDate()}
                </span>
                <span className="ml-1 text-meta tabular-nums text-ink-muted">
                  {WEEKDAY_HEADER[(col.date.getDay() + 6) % 7]}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Time axis + blocks */}
        <div className="flex" data-week-time-axis>
          {/* Hour ruler */}
          <div className="w-10 shrink-0" aria-hidden="true">
            {hours.map((h) => (
              <div
                key={h}
                className="relative text-right text-meta text-ink-muted tabular-nums"
                style={{ height: WEEK_HOUR_PX }}
              >
                <span className="absolute -top-1 right-1">{String(h).padStart(2, '0')}:00</span>
              </div>
            ))}
          </div>

          {/* Columns */}
          <div
            ref={gridRef}
            className="relative grid flex-1"
            style={{ gridTemplateColumns: `repeat(${dayCount}, minmax(0, 1fr))` }}
            role="grid"
            aria-label="周日程时间轴"
          >
            {weekDays.map((col) => {
              const linePx = nowLinePx(new Date(), col.date);
              const blocks = timedByDay.get(col.dayKey) ?? [];
              const reminders = reminderByDay.get(col.dayKey) ?? [];
              return (
                <div
                  key={col.dayKey}
                  role="gridcell"
                  data-week-day-col={col.dayKey}
                  aria-label={`${col.date.getMonth() + 1}月${col.date.getDate()}日，${blocks.length} 个事件`}
                  className="relative border-r border-line/50 last:border-r-0"
                  style={{ height: 24 * WEEK_HOUR_PX + WEEK_MIN_BLOCK_PX }}
                >
                  {/* Hour separators */}
                  {hours.map((h) => (
                    <div
                      key={h}
                      aria-hidden="true"
                      className="absolute inset-x-0 border-t border-line/40"
                      style={{ top: h * WEEK_HOUR_PX }}
                    />
                  ))}
                  {linePx !== null && (
                    <div
                      aria-hidden="true"
                      className="absolute inset-x-0 z-20 border-t border-accent"
                      style={{ top: `${linePx}px` }}
                    >
                      <span className="absolute -left-0.5 -top-[3px] h-1.5 w-1.5 rounded-full bg-accent-solid" />
                    </div>
                  )}
                  {blocks.map((block) => (
                    <WeekBlock key={block.id} layout={block} onSelect={onSelect} narrow={narrowWeek} />
                  ))}
                  {reminders.length > 0 && (
                    <div className="absolute right-0.5 top-0.5 z-10">
                      <ReminderDot items={reminders} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
