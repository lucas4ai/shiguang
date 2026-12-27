/**
 * 日程 / 事件（event）专属视图：按 start_at 分组列表（今天 / 即将 / 已过）+
 * 简洁月历网格（按 start_at 落格）。详情走通用 ObjectWorkspace。
 */
import { useMemo, useState } from 'react';
import {
  CalendarDays,
  Clock,
  List as ListIcon,
  MapPin,
  Plus,
  Repeat,
  Users,
} from 'lucide-react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import {
  CountLine,
  EmptyState,
  HeaderStrip,
  MetaChip,
  SearchInput,
  SortSelect,
  ObjectPageHeader,
  SectionGroup,
  StatusBadge,
  ViewSwitcher,
} from '../../components/shared';
import { useObjectView, type ObjectViewOption } from '../../design';
import { TYPE_SCALE } from '../../utils/typography';
import { dayKeyOf } from '../todo/todoDates';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue } from '../../components/shared/SortSelect';
import {
  Calendar,
  type CalendarCursor,
  type CalendarSource,
} from '../../components/calendar/Calendar';
import { WeekGrid } from '../../components/calendar/WeekGrid';
import { BillDueBadge, ReminderDot, buildBillDayMap } from '../../components/calendar/CalendarMarks';
import './scopeHandler';
import {
  allDayBarSpans,
  buildAllDayDayMap,
  buildEventDayMap,
  eventEndDate,
  eventStartDate,
  formatEventDayLabel,
  formatEventTimeRange,
  groupEventsByTime,
  isEventAllDay,
  EVENT_SORT_OPTIONS,
  sortEventsBy,
  type EventSortKey,
  summarizeEventAttendees,
  type EventAttendeeSummary,
} from './eventUtils';

type EventViewId = 'list' | 'calendar';

export interface EventViewProps {
  objects: ShiguangObject[];
  /** Relations store snapshot (attendee: src=event, dst=contact). */
  relations?: ObjectRelation[];
  /** Contact objects used to resolve attendee names. */
  contacts?: ShiguangObject[];
  /** All objects (P1-8): bills render due badges + objects with reminders render dots on the calendar. */
  allObjects?: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  onGoCapture?: () => void;
  /** 快速切换日程状态（status）。 */
  onSetStatus?: (obj: ShiguangObject, next: string) => void | Promise<void>;
}

const VIEWS: readonly ObjectViewOption<EventViewId>[] = [
  { id: 'list', label: '列表', icon: ListIcon },
  { id: 'calendar', label: '日历', icon: CalendarDays },
];

const PRIORITY_TONE: Record<string, 'default' | 'accent' | 'muted'> = {
  urgent: 'accent',
  high: 'accent',
  normal: 'muted',
  low: 'muted',
};

const PRIORITY_LABELS: Record<string, string> = {
  urgent: '紧急',
  high: '高',
  normal: '常规',
  low: '低',
};

function EventRow({
  obj,
  attendeeSummary,
  onSelect,
  onSetStatus,
}: {
  obj: ShiguangObject;
  attendeeSummary?: EventAttendeeSummary;
  onSelect: (obj: ShiguangObject) => void;
  onSetStatus?: (obj: ShiguangObject, next: string) => void | Promise<void>;
}) {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
  const allDay = isEventAllDay(obj);
  const location =
    typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
  const recurrence =
    typeof obj.payload?.recurrence === 'string' ? obj.payload.recurrence.trim() : '';
  const priority =
    typeof obj.payload?.priority === 'string' ? obj.payload.priority : 'normal';
  const start = eventStartDate(obj);
  const closed = status === 'done' || status === 'cancelled';
  const dateLabel = start ? formatEventDayLabel(start) : '时间待定';
  const showDateLabel = !start || start.getFullYear() !== new Date().getFullYear();

  return (
    <div
      data-object-row={obj.object_id}
      className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-muted/60"
    >
      <button
        type="button"
        onClick={() => onSelect(obj)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <StatusBadge specUrn={SPEC_URNS.EVENT} status={status} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span
              className={`min-w-0 truncate ${TYPE_SCALE.cardTitle} ${
                closed ? 'text-ink-muted line-through' : 'text-ink'
              }`}
            >
              {String(obj.payload?.title ?? '未命名日程')}
            </span>
            {priority !== 'normal' && (
              <MetaChip tone={PRIORITY_TONE[priority] ?? 'muted'}>
                {PRIORITY_LABELS[priority] ?? priority}
              </MetaChip>
            )}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            {showDateLabel && <MetaChip tone="muted">{dateLabel}</MetaChip>}
            <MetaChip
              icon={allDay ? CalendarDays : Clock}
              tone={allDay ? 'muted' : 'default'}
            >
              {formatEventTimeRange(obj)}
            </MetaChip>
            {location && (
              <MetaChip icon={MapPin} tone="muted">
                {location}
              </MetaChip>
            )}
            {recurrence && (
              <MetaChip icon={Repeat} tone="muted">
                {recurrence}
              </MetaChip>
            )}
            {attendeeSummary && attendeeSummary.count > 0 && (
              <MetaChip
                icon={Users}
                tone="muted"
                label={`参与者 ${attendeeSummary.count} 人`}
                title={attendeeSummary.names.join('、')}
              >
                {attendeeSummary.label}
              </MetaChip>
            )}
            {Array.isArray(obj.tags) &&
              obj.tags.slice(0, 3).map((tag) => (
                <span key={tag} className="text-[11px] text-ink-muted">
                  #{tag}
                </span>
              ))}
          </span>
        </span>
      </button>
      {onSetStatus && !closed && (
        <button
          type="button"
          onClick={() => void onSetStatus(obj, 'done')}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line-strong bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:border-accent/50 hover:bg-accent-soft hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          标记完成
        </button>
      )}
    </div>
  );
}

function EventList({
  objects,
  attendeeSummaries,
  onSelect,
  onSetStatus,
}: {
  objects: ShiguangObject[];
  attendeeSummaries?: Map<string, EventAttendeeSummary>;
  onSelect: (obj: ShiguangObject) => void;
  onSetStatus?: (obj: ShiguangObject, next: string) => void | Promise<void>;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface py-1">
      <div className="divide-y divide-line/60">
        {objects.map((obj) => (
          <EventRow
            key={obj.object_id}
            obj={obj}
            attendeeSummary={attendeeSummaries?.get(obj.object_id)}
            onSelect={onSelect}
            onSetStatus={onSetStatus}
          />
        ))}
      </div>
    </div>
  );
}

function EventDayPanelRow({
  obj,
  attendeeSummary,
  onSelect,
}: {
  obj: ShiguangObject;
  attendeeSummary?: EventAttendeeSummary;
  onSelect: (obj: ShiguangObject) => void;
}) {
  const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
  const closed = status === 'done' || status === 'cancelled';
  const allDay = isEventAllDay(obj);
  const title = String(obj.payload?.title ?? '未命名日程');
  return (
    <button
      type="button"
      data-object-row={obj.object_id}
      onClick={() => onSelect(obj)}
      className={`flex w-full items-center gap-2 px-2 py-1.5 text-left text-[12px] transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
        closed ? 'text-ink-muted' : 'text-ink'
      }`}
    >
      <StatusBadge specUrn={SPEC_URNS.EVENT} status={status} />
      <span className={`min-w-0 flex-1 truncate ${closed ? 'line-through' : ''}`}>{title}</span>
      <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
        {allDay ? '全天' : formatEventTimeRange(obj)}
      </span>
      {attendeeSummary && attendeeSummary.count > 0 && (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] text-ink-muted tabular-nums">
          <Users className="h-2.5 w-2.5" aria-hidden="true" />
          {attendeeSummary.count}
        </span>
      )}
    </button>
  );
}

type EventBucketKey = 'today' | 'upcoming' | 'past';

type EventCalendarTier = 'month' | 'week';

function narrowScreenTier(): EventCalendarTier {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches
    ? 'week'
    : 'month';
}

function narrowDayCount(): 7 | 3 {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 500px)').matches ? 3 : 7;
}

export default function EventView({
  objects,
  relations,
  contacts,
  allObjects,
  onSelect,
  onCreate,
  onGoCapture,
  onSetStatus,
}: EventViewProps) {
  const { viewId, setViewId, animationKey } = useObjectView<EventViewId>(SPEC_URNS.EVENT, VIEWS);
  const now = new Date();
  const [sortBy, setSortBy] = useState<EventSortKey>(() => readSortValue(EVENT_SORT_OPTIONS, SPEC_URNS.EVENT));
  const [searchQuery, setSearchQuery] = useState('');

  const allEvents = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.EVENT && !obj.deleted_at),
    [objects]
  );

  /** 页内搜索（P2-3）：标题 / 地点 / 备注 / 标签。 */
  const events = useMemo(
    () =>
      [
        ...filterByQuery(sortEventsBy(allEvents, sortBy), searchQuery, (obj) =>
          [
            String(obj.payload?.title ?? ''),
            String(obj.payload?.location ?? ''),
            String(obj.payload?.notes ?? ''),
            ...(Array.isArray(obj.tags) ? obj.tags : []),
          ].join(' ')
        ),
      ],
    [allEvents, searchQuery, sortBy]
  );

  // P1-8 marks: bill due badges + reminder dots share the calendar cells.
  const calendarNow = useMemo(() => new Date(), []);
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
  const billByDay = useMemo(
    () => buildBillDayMap(allObjects ?? [], calendarNow),
    [allObjects, calendarNow]
  );
  const buckets = useMemo(
    () => groupEventsByTime(events, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events]
  );
  const attendeeSummaries = useMemo(() => {
    const map = new Map<string, EventAttendeeSummary>();
    for (const event of events) {
      map.set(
        event.object_id,
        summarizeEventAttendees(event.object_id, relations, contacts)
      );
    }
    return map;
  }, [events, relations, contacts]);

  const [monthCursor, setMonthCursor] = useState(() => ({
    year: now.getFullYear(),
    month: now.getMonth(),
  }));

  // P1-6: one pass over events → Map<dayKey, items[]> per lane (timed chips
  // and continuous all-day bars); the shared shell does O(1) lookups per cell.
  const timedByDay = useMemo(() => buildEventDayMap(events), [events]);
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

  const calendarSource = useMemo<CalendarSource>(
    () => ({
      itemsOn: (key) => timedByDay.get(key) ?? [],
      maxPerDay: 3,
      extraCountOn: (key) => allDayByDay.get(key)?.length ?? 0,
      summarizeDay: (items) => `${items.length} 个事件`,
      renderCellMarks: (key) => <ReminderDot items={reminderByDay.get(key) ?? []} />,
      renderCellBottom: (key) => {
        const dayBills = billByDay.get(key);
        if (!dayBills || dayBills.length === 0) return null;
        return <BillDueBadge bills={dayBills} onSelect={onSelect} />;
      },
      renderChip: (obj) => {
        const status =
          typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
        const closed = status === 'done' || status === 'cancelled';
        const attendeeSummary = attendeeSummaries.get(obj.object_id);
        const attendeeCount = attendeeSummary?.count ?? 0;
        const title = String(obj.payload?.title ?? '未命名日程');
        const start = eventStartDate(obj);
        const timeLabel = start
          ? `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
          : '';
        return (
          <button
            key={obj.object_id}
            type="button"
            onClick={() => onSelect(obj)}
            title={`${title} · ${formatEventTimeRange(obj)}${
              attendeeCount > 0
                ? ` · 参与者 ${attendeeSummary?.names.join('、') ?? ''}`
                : ''
            }`}
            className={`flex min-w-0 w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[10.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              closed
                ? 'bg-surface-muted text-ink-muted line-through'
                : 'bg-accent-soft text-accent hover:brightness-95'
            }`}
          >
            <span className="shrink-0 tabular-nums opacity-80">{timeLabel}</span>
            <span className="min-w-0 flex-1 truncate">{title}</span>
            {attendeeCount > 0 && (
              <span
                className="inline-flex shrink-0 items-center gap-0.5 tabular-nums opacity-80"
                aria-label={`${attendeeCount} 位参与者`}
              >
                <Users className="h-2.5 w-2.5" aria-hidden="true" />
                {attendeeCount}
              </span>
            )}
          </button>
        );
      },
      renderDayTop: (key) => {
        const allDay = allDayByDay.get(key) ?? [];
        if (allDay.length === 0) return null;
        const first = allDay[0];
        const range = allDayRanges.get(first.object_id);
        const spans = range
          ? allDayBarSpans(first, key, range)
          : { isStart: true, isEnd: true };
        const rest = allDay.length - 1;
        return (
          <div className="mb-0.5 flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => onSelect(first)}
              title={String(first.payload?.title ?? '全天日程')}
              className={`flex min-w-0 items-center gap-1 rounded-sm bg-accent/15 px-1 py-0.5 text-left text-[10px] font-medium text-accent transition-colors hover:bg-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                spans.isStart ? 'rounded-l-md border-l-2 border-accent' : 'rounded-l-none'
              } ${spans.isEnd ? 'rounded-r-md border-r-2 border-accent' : 'rounded-r-none'}`}
            >
              <CalendarDays className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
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
                className="rounded px-1 text-left text-[9.5px] font-medium text-ink-muted transition-colors hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                全天 +{rest}
              </button>
            )}
          </div>
        );
      },
      renderDayPanel: (_key, items) => {
        const allDay = allDayByDay.get(_key) ?? [];
        if (items.length === 0 && allDay.length === 0) return null;
        return (
          <div className="divide-y divide-line/70">
            {allDay.map((obj) => (
              <EventDayPanelRow
                key={obj.object_id}
                obj={obj}
                attendeeSummary={attendeeSummaries.get(obj.object_id)}
                onSelect={onSelect}
              />
            ))}
            {items.map((obj) => (
              <EventDayPanelRow
                key={obj.object_id}
                obj={obj}
                attendeeSummary={attendeeSummaries.get(obj.object_id)}
                onSelect={onSelect}
              />
            ))}
          </div>
        );
      },
    }),
    // attendeeSummaries/onSelect remain stable per render cycle of the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timedByDay, allDayByDay, allDayRanges, attendeeSummaries, reminderByDay, billByDay]
  );

  const renderListView = () => {
    const sections: Array<{ key: EventBucketKey; title: string; items: ShiguangObject[] }> = [
      { key: 'today', title: '今天', items: buckets.today },
      { key: 'upcoming', title: '即将', items: buckets.upcoming },
      { key: 'past', title: '已过', items: buckets.past },
    ];
    return (
      <div className="space-y-3 sm:space-y-5">
        {sections.map((section) =>
          section.items.length === 0 ? null : (
            <SectionGroup
              key={section.key}
              title={section.title}
              count={section.items.length}
              defaultOpen={section.key !== 'past'}
            >
              <div className="pt-1">
                <EventList
                  objects={section.items}
                  attendeeSummaries={attendeeSummaries}
                  onSelect={onSelect}
                  onSetStatus={onSetStatus}
                />
              </div>
            </SectionGroup>
          )
        )}
      </div>
    );
  };

  const renderCalendarView = () => (
    <EventCalendarInner
      calendarSource={calendarSource}
      monthCursor={monthCursor}
      setMonthCursor={setMonthCursor}
      events={events}
      allObjects={allObjects}
      onSelect={onSelect}
    />
  );
  return (
    <div className="space-y-3 sm:space-y-5">
      <ObjectPageHeader
        icon={CalendarDays}
        title="日程"
        description="今天 / 即将 / 已过 · 月历"
        descriptionTitle="按时间区间管理日程与事件：今天 / 即将 / 已过分组 + 月历落格，点条目进入详情。"
        meta={`${events.length} 条日程`}
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建日程"
              title="新建日程"
              className="sg-page-cta inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建日程</span>
            </button>
          ) : undefined
        }
      />

      {/* P2-5：视图条移出页头 actions → 页头正下方（S2 统一槽位，读屏中页头后第一个 tablist 即视图切换）。 */}
      <ViewSwitcher
        views={VIEWS}
        activeId={viewId}
        onChange={(id) => setViewId(id as EventViewId)}
        ariaLabel="日程视图切换"
      />

      {events.length > 0 && (
        <HeaderStrip
          name="event"
          stats={[
            {
              label: '今天',
              value: buckets.today.length,
              hint: buckets.today.length > 0 ? '今天要赴约' : '今天没有日程',
              tone: buckets.today.length > 0 ? 'accent' : 'default',
            },
            { label: '即将', value: buckets.upcoming.length, hint: '未来日程' },
            { label: '已过', value: buckets.past.length, hint: '历史归档' },
          ]}
        />
      )}

      {allEvents.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="还没有日程"
          description="点击「新建日程」填写开始/结束时间、地点与提醒，或在「记录」里直接说「明天下午3点到5点开会」。"
          action={
            <>
              {onCreate && (
                <button
                  type="button"
                  onClick={onCreate}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  新建日程
                </button>
              )}
              {onGoCapture && (
                <button
                  type="button"
                  onClick={onGoCapture}
                  className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CountLine total={allEvents.length} shown={events.length} unit="条日程" name="event" />
            <div className="flex items-center gap-2">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                ariaLabel="在日程中搜索"
                name="event"
                resultAnnouncement={`日程：${events.length} 条`}
                onClear={() => setSearchQuery('')}
              />
              <SortSelect
                options={EVENT_SORT_OPTIONS}
                value={sortBy}
                onChange={setSortBy}
                ariaLabel="日程排序方式"
                specUrn={SPEC_URNS.EVENT}
              />
            </div>
          </div>
          <div key={`${animationKey}-${viewId}`} className="min-w-0">
            {viewId === 'calendar' ? renderCalendarView() : renderListView()}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Calendar tier switcher (P1-7): 月/周 is a tier *inside* the calendar view
 * (object-view-matrix keeps Event at two views: list / calendar). Narrow
 * screens default to the week tier with a 3-day grid (no new view entry).
 */
function EventCalendarInner({
  calendarSource,
  monthCursor,
  setMonthCursor,
  events,
  allObjects,
  onSelect,
}: {
  calendarSource: CalendarSource;
  monthCursor: { year: number; month: number };
  setMonthCursor: (cursor: { year: number; month: number }) => void;
  events: ShiguangObject[];
  allObjects?: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
}) {
  const [tier, setTier] = useState<EventCalendarTier>(() => narrowScreenTier());
  const [dayCount] = useState<7 | 3>(() => narrowDayCount());
  const [weekCursor, setWeekCursor] = useState<CalendarCursor>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  });

  return (
    <div className="space-y-3">
      <div
        role="tablist"
        aria-label="日历档位"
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
            className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              tier === t.id ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tier === 'month' ? (
        <Calendar
          source={calendarSource}
          cursor={monthCursor}
          onCursorChange={setMonthCursor}
          ariaLabel="日程月历"
          onOpenFocused={onSelect}
        />
      ) : (
        <WeekGrid
          events={events}
          allObjects={allObjects}
          cursor={weekCursor}
          onCursorChange={setWeekCursor}
          dayCount={dayCount}
          onSelect={onSelect}
        />
      )}
    </div>
  );
}
