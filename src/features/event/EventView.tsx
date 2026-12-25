/**
 * 日程 / 事件（event）专属视图：按 start_at 分组列表（今天 / 即将 / 已过）+
 * 简洁月历网格（按 start_at 落格）。详情走通用 ObjectWorkspace。
 */
import { useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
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
  EmptyState,
  MetaChip,
  ObjectPageHeader,
  SectionGroup,
  StatusBadge,
  ViewSwitcher,
} from '../../components/shared';
import { useObjectView, type ObjectViewOption } from '../../design';
import { TYPE_SCALE } from '../../utils/typography';
import './scopeHandler';
import {
  buildMonthCells,
  eventStartDate,
  eventsOnLocalDay,
  formatEventDayLabel,
  formatEventTimeRange,
  groupEventsByTime,
  isEventAllDay,
  sortEventsAsc,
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
    <div className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-surface-muted/60">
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

type EventBucketKey = 'today' | 'upcoming' | 'past';

export default function EventView({
  objects,
  relations,
  contacts,
  onSelect,
  onCreate,
  onGoCapture,
  onSetStatus,
}: EventViewProps) {
  const { viewId, setViewId, animationKey } = useObjectView<EventViewId>(SPEC_URNS.EVENT, VIEWS);
  const now = new Date();
  const events = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.EVENT && !obj.deleted_at),
    [objects]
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
  const cells = useMemo(
    () => buildMonthCells(monthCursor.year, monthCursor.month, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthCursor.year, monthCursor.month]
  );

  const shiftMonth = (delta: number) => {
    setMonthCursor((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const renderListView = () => {
    const sections: Array<{ key: EventBucketKey; title: string; items: ShiguangObject[] }> = [
      { key: 'today', title: '今天', items: buckets.today },
      { key: 'upcoming', title: '即将', items: buckets.upcoming },
      { key: 'past', title: '已过', items: buckets.past },
    ];
    return (
      <div className="space-y-5">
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

  const renderCalendarView = () => {
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[13px] leading-5 font-medium text-ink tabular-nums">
              {monthCursor.year} 年 {monthCursor.month + 1} 月
            </h3>
            <button
              type="button"
              onClick={() => {
                const current = new Date();
                setMonthCursor({ year: current.getFullYear(), month: current.getMonth() });
              }}
              className="rounded-md border border-line px-2 py-0.5 text-[11px] text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              今天
            </button>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="上个月"
              onClick={() => shiftMonth(-1)}
              className="rounded-md border border-line p-1.5 text-ink-secondary transition-colors hover:bg-surface-muted"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label="下个月"
              onClick={() => shiftMonth(1)}
              className="rounded-md border border-line p-1.5 text-ink-secondary transition-colors hover:bg-surface-muted"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="grid grid-cols-7 border-b border-line bg-surface-muted/50 text-center text-[11px] font-medium text-ink-muted">
            {weekdays.map((day) => (
              <div key={day} className="py-1.5">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((cell, idx) => {
              const dayEvents = eventsOnLocalDay(events, cell.date);
              const key = `${cell.date.getFullYear()}-${cell.date.getMonth()}-${cell.date.getDate()}-${idx}`;
              return (
                <div
                  key={key}
                  className={`min-h-[86px] border-b border-r border-line/60 p-1.5 last:border-r-0 ${
                    cell.inMonth ? 'bg-surface' : 'bg-surface-muted/30'
                  }`}
                >
                  <div
                    className={`mb-1 text-[11px] tabular-nums ${
                      cell.isToday
                        ? 'inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-semibold text-white dark:text-slate-950'
                        : cell.inMonth
                          ? 'text-ink-secondary'
                          : 'text-ink-muted/60'
                    }`}
                  >
                    {cell.date.getDate()}
                  </div>
                  <div className="space-y-1">
                    {dayEvents.slice(0, 2).map((obj) => {
                      const status =
                        typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
                      const closed = status === 'done' || status === 'cancelled';
                      const attendeeSummary = attendeeSummaries.get(obj.object_id);
                      const attendeeCount = attendeeSummary?.count ?? 0;
                      return (
                        <button
                          key={obj.object_id}
                          type="button"
                          onClick={() => onSelect(obj)}
                          title={`${String(obj.payload?.title ?? '')} · ${formatEventTimeRange(obj)}${
                            attendeeCount > 0
                              ? ` · 参与者 ${attendeeSummary?.names.join('、') ?? ''}`
                              : ''
                          }`}
                          className={`block w-full rounded px-1 py-0.5 text-left text-[10.5px] transition-colors ${
                            closed
                              ? 'bg-surface-muted text-ink-muted line-through'
                              : isEventAllDay(obj)
                                ? 'bg-accent text-white hover:bg-accent-hover dark:text-slate-950'
                                : 'bg-accent-soft text-accent hover:brightness-95'
                          }`}
                        >
                          <span className="flex items-center gap-1">
                            <span className="min-w-0 flex-1 truncate">
                              {String(obj.payload?.title ?? '未命名日程')}
                            </span>
                            {attendeeCount > 0 && (
                              <span
                                className="inline-flex shrink-0 items-center gap-0.5 tabular-nums opacity-80"
                                aria-label={`${attendeeCount} 位参与者`}
                              >
                                <Users className="h-2.5 w-2.5" aria-hidden="true" />
                                {attendeeCount}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                    {dayEvents.length > 2 && (
                      <span className="block px-1 text-[10px] text-ink-muted">
                        +{dayEvents.length - 2}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <ObjectPageHeader
        icon={CalendarDays}
        title="日程"
        description="按时间区间管理日程与事件：今天 / 即将 / 已过分组 + 月历落格，点条目进入详情。"
        meta={`${sortEventsAsc(events).length} 条日程`}
        actions={
          <div className="flex items-center gap-2">
            <ViewSwitcher
              views={VIEWS}
              activeId={viewId}
              onChange={(id) => setViewId(id as EventViewId)}
              ariaLabel="日程视图"
            />
            {onCreate && (
              <button
                type="button"
                onClick={onCreate}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                新建日程
              </button>
            )}
          </div>
        }
      />

      {events.length === 0 ? (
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
        <div key={`${animationKey}-${viewId}`} className="min-w-0">
          {viewId === 'calendar' ? renderCalendarView() : renderListView()}
        </div>
      )}
    </div>
  );
}
