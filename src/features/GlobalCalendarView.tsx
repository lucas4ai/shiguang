/**
 * 全 app 日历视图（对象 UI 反馈 R5）：
 *
 * 日历不再是某个对象的专属视图，而是整合全部对象的 app 级视图：
 * - 日程（event）按持续时间在时间轴上铺开（周视图 time-axis / 月视图整天条）；
 * - 待办按 due_at 落格、账单按 due_at 徽标、其余对象有 reminder_at 时打点；
 * - 不同对象类型用专属 lucide icon 区分（与侧栏 NAV_ICON_BY_ID 同源映射）；
 * - 选中某天可看当天全部条目（按类型分组的清单，每行可跳详情）。
 *
 * 月视图复用共享 `Calendar`（CalendarSource 注入全局数据），周视图复用
 * `WeekGrid`（时间轴 block，event 时长即 block 高度）。对象内的日历视图保留，
 * 作为带该对象过滤的复用（IdeaView/EventView/TodoView 各自入口不变）。
 */
import { useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import {
  Bookmark,
  CalendarDays as EventIcon,
  CheckSquare,
  FileText,
  Image as ImageIcon,
  Sparkles,
  Users,
  Wallet,
  Cpu,
} from 'lucide-react';
import { Calendar, type CalendarCursor, type CalendarSource } from '../components/calendar/Calendar';
import { WeekGrid } from '../components/calendar/WeekGrid';
import { BillDueBadge, ReminderDot, buildBillDayMap } from '../components/calendar/CalendarMarks';
import { StatusCell } from '../components/shared';
import { dayKeyOf } from '../features/todo/todoDates';
import {
  allDayBarSpans,
  buildAllDayDayMap,
  eventEndDate,
  eventStartDate,
  formatEventTimeRange,
  isEventAllDay,
} from '../features/event/eventUtils';
import { formatShortTime, getSpecLabel, getObjectTitle } from '../utils/format';

/** 对象类型 → 专属 icon（与侧栏同源，日历 chip / 清单行共用）。 */
const SPEC_CALENDAR_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  [SPEC_URNS.TODO]: CheckSquare,
  [SPEC_URNS.NOTE]: FileText,
  [SPEC_URNS.MEDIA]: ImageIcon,
  [SPEC_URNS.IDEA]: Sparkles,
  [SPEC_URNS.TASK]: Cpu,
  [SPEC_URNS.CLIP]: Bookmark,
  [SPEC_URNS.BILL]: Wallet,
  [SPEC_URNS.EVENT]: EventIcon,
  [SPEC_URNS.CONTACT]: Users,
};

export function specCalendarIcon(specUrn: string): React.ComponentType<{ className?: string }> {
  return SPEC_CALENDAR_ICON[specUrn] ?? CalendarDays;
}

export interface GlobalCalendarViewProps {
  objects: ShiguangObject[];
  relations?: ObjectRelation[];
  onSelect: (obj: ShiguangObject) => void;
}

type CalendarTier = 'month' | 'week';

function defaultTier(): CalendarTier {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
    ? 'week'
    : 'month';
}

function narrowDayCount(): 7 | 3 {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 500px)').matches ? 3 : 7;
}

/** 今天（或选定日）清单行：icon + 标题 + 时间 + 语义状态，整行可点开详情。 */
function DayItemRow({
  obj,
  onSelect,
  timeText,
}: {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
  timeText: string;
}) {
  const Icon = specCalendarIcon(obj.spec_urn);
  const closed =
    obj.payload?.status === 'done' ||
    obj.payload?.status === 'cancelled' ||
    obj.payload?.status === 'completed' ||
    obj.payload?.status === 'paid';
  return (
    <button
      type="button"
      data-calendar-day-item={obj.object_id}
      onClick={() => onSelect(obj)}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
    >
      <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
      <span className="shrink-0 text-[11px] font-medium text-ink-muted">{getSpecLabel(obj.spec_urn)}</span>
      <span
        className={`min-w-0 flex-1 truncate text-[13px] ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
      >
        {getObjectTitle(obj)}
      </span>
      {typeof obj.payload?.status === 'string' && obj.payload.status && (
        <StatusCell specUrn={obj.spec_urn} status={String(obj.payload.status)} />
      )}
      <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">{timeText}</span>
    </button>
  );
}

/**
 * 全 app 日历视图：月历（共享 Calendar + 全对象 source）+ 周时间轴（WeekGrid）。
 * 顶部月/周档位与「今天」快捷回跳；选中某天展开当日全部条目清单。
 */
export default function GlobalCalendarView({
  objects,
  relations,
  onSelect,
}: GlobalCalendarViewProps) {
  void relations;
  const [tier, setTier] = useState<CalendarTier>(defaultTier);
  const [dayCount] = useState<7 | 3>(narrowDayCount);
  const now = useMemo(() => new Date(), []);
  const [monthCursor, setMonthCursor] = useState({
    year: now.getFullYear(),
    month: now.getMonth(),
  });
  const [weekCursor, setWeekCursor] = useState<CalendarCursor>({
    year: now.getFullYear(),
    month: now.getMonth(),
    day: now.getDate(),
  });

  const live = useMemo(() => objects.filter((obj) => !obj.deleted_at), [objects]);

  // 日程：时间轴 / 整天条数据源。
  const events = useMemo(() => live.filter((obj) => obj.spec_urn === SPEC_URNS.EVENT), [live]);
  // 待办：due_at 落格。
  const todos = useMemo(() => live.filter((obj) => obj.spec_urn === SPEC_URNS.TODO), [live]);
  // 账单徽标 + 其余对象提醒点。
  const billByDay = useMemo(() => buildBillDayMap(live, now), [live, now]);
  const reminderByDay = useMemo(() => {
    const map = new Map<string, ShiguangObject[]>();
    for (const obj of live) {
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
  }, [live]);

  /** 待办 + 日程按天归位（月历 chip 主来源）。 */
  const itemsByDay = useMemo(() => {
    const map = new Map<string, ShiguangObject[]>();
    const push = (key: string, obj: ShiguangObject) => {
      const bucket = map.get(key) ?? [];
      bucket.push(obj);
      map.set(key, bucket);
    };
    for (const todo of todos) {
      const dueRaw = typeof todo.payload?.due_at === 'string' ? todo.payload.due_at : '';
      if (!dueRaw) continue;
      const t = new Date(dueRaw).getTime();
      if (Number.isNaN(t)) continue;
      push(dayKeyOf(new Date(t)), todo);
    }
    for (const event of events) {
      const start = eventStartDate(event);
      if (!start) continue;
      push(dayKeyOf(start), event);
    }
    return map;
  }, [todos, events]);

  // 周时间轴（WeekGrid）只吃 event（时长铺开）；all-day / timed 两路。
  const allDayByDay = useMemo(() => buildAllDayDayMap(events), [events]);
  const allDayRanges = useMemo(() => {
    const map = new Map<string, { startDay: string; lastDay: string }>();
    for (const obj of events) {
      if (!isEventAllDay(obj)) continue;
      const start = eventStartDate(obj);
      if (!start) continue;
      const end = eventEndDate(obj);
      const startDay = dayKeyOf(start);
      const lastDay = end
        ? dayKeyOf(
            (() => {
              const lastDate = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
              const startDate = new Date(start.getFullYear(), start.getMonth(), start.getDate());
              return lastDate < startDate ? startDate : lastDate;
            })()
          )
        : startDay;
      map.set(obj.object_id, { startDay, lastDay });
    }
    return map;
  }, [events]);

  const source = useMemo<CalendarSource>(
    () => ({
      itemsOn: (key) => itemsByDay.get(key) ?? [],
      maxPerDay: 3,
      extraCountOn: (key) => allDayByDay.get(key)?.length ?? 0,
      summarizeDay: (items) => {
        const bySpec = new Map<string, number>();
        for (const obj of items) bySpec.set(obj.spec_urn, (bySpec.get(obj.spec_urn) ?? 0) + 1);
        return Array.from(bySpec.entries())
          .map(([urn, n]) => `${n} 个${getSpecLabel(urn)}`)
          .join('、') || '0 项';
      },
      renderCellMarks: (key) => <ReminderDot items={reminderByDay.get(key) ?? []} />,
      renderCellBottom: (key) => {
        const dayBills = billByDay.get(key);
        if (!dayBills || dayBills.length === 0) return null;
        return <BillDueBadge bills={dayBills} onSelect={onSelect} />;
      },
      renderChip: (obj) => {
        const Icon = specCalendarIcon(obj.spec_urn);
        const closed =
          obj.payload?.status === 'done' ||
          obj.payload?.status === 'cancelled' ||
          obj.payload?.status === 'paid';
        const isEvent = obj.spec_urn === SPEC_URNS.EVENT;
        const start = isEvent ? eventStartDate(obj) : null;
        const timeLabel = start
          ? `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
          : '';
        return (
          <button
            key={obj.object_id}
            type="button"
            onClick={() => onSelect(obj)}
            title={`${getSpecLabel(obj.spec_urn)} · ${getObjectTitle(obj)}${
              isEvent ? ` · ${formatEventTimeRange(obj)}` : ''
            }`}
            className={`flex min-w-0 w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              closed
                ? 'bg-surface-muted text-ink-muted line-through'
                : isEvent
                  ? 'bg-accent-soft text-accent hover:brightness-95'
                  : 'bg-surface-muted text-ink-secondary hover:bg-accent-soft hover:text-accent'
            }`}
          >
            <Icon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            {timeLabel && <span className="shrink-0 tabular-nums opacity-80">{timeLabel}</span>}
            <span className="min-w-0 flex-1 truncate">{getObjectTitle(obj)}</span>
          </button>
        );
      },
      renderDayTop: (key) => {
        const allDay = allDayByDay.get(key) ?? [];
        if (allDay.length === 0) return null;
        const first = allDay[0];
        const range = allDayRanges.get(first.object_id);
        const spans = range ? allDayBarSpans(first, key, range) : { isStart: true, isEnd: true };
        const rest = allDay.length - 1;
        return (
          <div className="mb-0.5 flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => onSelect(first)}
              title={String(first.payload?.title ?? '全天日程')}
              className={`flex min-w-0 items-center gap-1 rounded-sm bg-accent/15 px-1 py-0.5 text-left text-[11px] font-medium text-accent transition-colors hover:bg-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                spans.isStart ? 'rounded-l-md border-l-2 border-accent' : 'rounded-l-none'
              } ${spans.isEnd ? 'rounded-r-md border-r-2 border-accent' : 'rounded-r-none'}`}
            >
              <EventIcon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">
                {!spans.isStart && '← '}
                {String(first.payload?.title ?? '全天日程')}
                {!spans.isEnd && ' →'}
              </span>
            </button>
            {rest > 0 && (
              <button
                type="button"
                onClick={() => onSelect(allDay[1])}
                title={`${rest} 个全天日程`}
                className="rounded px-1 text-left text-[11px] font-medium text-ink-muted transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                全天 +{rest}
              </button>
            )}
          </div>
        );
      },
      /** 当日全部条目清单：待办 + 日程 + 提醒 + 账单，按类型排序、每行可跳。 */
      renderDayPanel: (key, items) => {
        const reminders = reminderByDay.get(key) ?? [];
        const bills = billByDay.get(key) ?? [];
        const seen = new Set(items.map((obj) => obj.object_id));
        const extra = [...reminders, ...bills].filter(
          (obj) => !seen.has(obj.object_id) && !obj.deleted_at
        );
        const all = [...items, ...extra];
        if (all.length === 0) return null;
        const timeOf = (obj: ShiguangObject): string => {
          if (obj.spec_urn === SPEC_URNS.EVENT) {
            const start = eventStartDate(obj);
            return start ? formatShortTime(start.toISOString()) : '全天';
          }
          const reminder = typeof obj.payload?.reminder_at === 'string' ? obj.payload.reminder_at : '';
          if (reminder) return formatShortTime(reminder);
          const due = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
          return due ? due.slice(5) : '';
        };
        const grouped = new Map<string, ShiguangObject[]>();
        for (const obj of all) {
          const bucket = grouped.get(obj.spec_urn) ?? [];
          bucket.push(obj);
          grouped.set(obj.spec_urn, bucket);
        }
        const nodes: ReactNode[] = [];
        for (const [urn, list] of grouped) {
          nodes.push(
            <div key={urn} className="py-1">
              <p className="px-2 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                {getSpecLabel(urn)} · {list.length}
              </p>
              {list.map((obj) => (
                <DayItemRow key={obj.object_id} obj={obj} onSelect={onSelect} timeText={timeOf(obj)} />
              ))}
            </div>
          );
        }
        return <div className="divide-y divide-line/70">{nodes}</div>;
      },
    }),
    [itemsByDay, allDayByDay, allDayRanges, reminderByDay, billByDay, onSelect]
  );

  return (
    <div className="space-y-2 sm:space-y-3" data-global-calendar>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="日历档位"
          data-chrome
          className="inline-flex items-center gap-0.5 rounded-md border border-line p-0.5"
        >
          {(
            [
              { id: 'month', label: '月' },
              { id: 'week', label: '周' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tier === t.id}
              onClick={() => setTier(t.id)}
              className={`h-11 sm:h-8 rounded px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                tier === t.id
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] leading-4 text-ink-muted">
          整合全部对象：日程按时长铺开、待办按截止落格、账单扣款与提醒打点；点日期看当天全部条目。
        </p>
      </div>
      {tier === 'month' ? (
        <Calendar
          source={source}
          cursor={monthCursor}
          onCursorChange={setMonthCursor}
          ariaLabel="全部对象月历"
          onOpenFocused={onSelect}
        />
      ) : (
        <WeekGrid
          events={events}
          allObjects={live}
          cursor={weekCursor}
          onCursorChange={setWeekCursor}
          dayCount={dayCount}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}
