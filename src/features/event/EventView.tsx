/**
 * 日程 / 事件（event）专属视图：按 start_at 分组列表（今天 / 即将 / 已过）
 * 的表格视图。对象内日历已抽掉——平台级日历是唯一日历入口。
 */
import { useMemo, useState } from 'react';
import {
  CalendarDays,
  LayoutGrid,
  Plus,
  Table2,
} from 'lucide-react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import {
  EmptyState,
  ListTools,
  ObjectTable,
  SearchInput,
  SortSelect,
  ObjectPageShell,
  objectCountText,
  SectionGroup,
  StatusCell,
  TagChips,
  ViewSwitcher,
  type ObjectTableColumn,
} from '../../components/shared';
import { DENSITY, MOTION, useObjectView, type ObjectViewOption } from '../../design';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue } from '../../components/shared/SortSelect';
import './scopeHandler';
import {
  formatEventTimeRange,
  groupEventsByTime,
  isEventAllDay,
  EVENT_SORT_OPTIONS,
  sortEventsBy,
  type EventSortKey,
  summarizeEventAttendees,
  type EventAttendeeSummary,
} from './eventUtils';

type EventBucketKey = 'today' | 'upcoming' | 'past';
type EventViewMode = 'table' | 'board';

const EVENT_VIEWS: readonly ObjectViewOption<EventViewMode>[] = [
  { id: 'table', label: '表格', icon: Table2 },
  { id: 'board', label: '看板', icon: LayoutGrid },
];

const EVENT_BOARD_BUCKETS: ReadonlyArray<{ key: EventBucketKey; label: string }> = [
  { key: 'today', label: '今天' },
  { key: 'upcoming', label: '即将' },
  { key: 'past', label: '已过' },
];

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

function CategorylessLocation({ text }: { text: string }) {
  return (
    <span className="inline-flex max-w-[140px] items-center rounded-full border border-line-strong/70 bg-surface-muted px-1.5 py-px text-meta leading-4 text-ink-secondary">
      <span className="truncate">{text}</span>
    </span>
  );
}

function EventList({
  objects,
  attendeeSummaries,
  onSelect,
  configurable = true,
}: {
  objects: ShiguangObject[];
  attendeeSummaries?: Map<string, EventAttendeeSummary>;
  onSelect: (obj: ShiguangObject) => void;
  configurable?: boolean;
}) {
  /** 日程多列表格列（对象 UI 反馈 R6）：状态 / 标题 / 时间 / 地点 / 参与者 / 标签。 */
  const eventColumns: ReadonlyArray<ObjectTableColumn> = [
    {
      key: 'status',
      label: '状态',
      render: (obj) => (
        <StatusCell
          specUrn={SPEC_URNS.EVENT}
          status={typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled'}
        />
      ),
    },
    {
      key: 'title',
      label: '标题',
      cellTitle: (obj) => String(obj.payload?.title ?? '未命名日程'),
      render: (obj) => {
        const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
        const closed = status === 'done' || status === 'cancelled';
        return (
          <span
            className={`min-w-0 truncate font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
            title={String(obj.payload?.title ?? '未命名日程')}
          >
            {String(obj.payload?.title ?? '未命名日程')}
          </span>
        );
      },
    },
    {
      key: 'time',
      label: '时间',
      render: (obj) => (
        <span className="whitespace-nowrap tabular-nums text-meta text-ink-secondary">
          {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
        </span>
      ),
    },
    {
      key: 'location',
      label: '地点',
      secondary: true,
      render: (obj) => {
        const location = typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
        return location ? <span className="truncate" title={location}>{location}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      key: 'attendees',
      label: '参与者',
      secondary: true,
      render: (obj) => {
        const summary = attendeeSummaries?.get(obj.object_id);
        return summary && summary.count > 0 ? (
          <span className="whitespace-nowrap tabular-nums text-meta text-ink-secondary" title={summary.names.join('、')}>
            {summary.label}
          </span>
        ) : (
          <span className="text-ink-muted/50">—</span>
        );
      },
    },
    {
      key: 'tags',
      label: '标签',
      secondary: true,
      render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
    },
  ];
  return (
    <>
      {/* 手机端紧凑卡片降级（<md）。 */}
      <div className="space-y-1.5 md:hidden" data-event-table-cards>
        {objects.map((obj) => {
          const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
          const closed = status === 'done' || status === 'cancelled';
          return (
            <button
              key={obj.object_id}
              type="button"
              data-object-row={obj.object_id}
              onClick={() => onSelect(obj)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
            >
              <span className="flex items-center gap-2">
                <StatusCell specUrn={SPEC_URNS.EVENT} status={status} />
                <span className={`min-w-0 flex-1 truncate text-body font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}>
                  {String(obj.payload?.title ?? '未命名日程')}
                </span>
              </span>
              <span className="mt-1 block text-meta tabular-nums text-ink-muted">
                {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
              </span>
            </button>
          );
        })}
      </div>
      <ObjectTable
        name="event"
        configStorageKey="shiguang_columns_event"
        configurable={configurable}
        columns={eventColumns}
        rows={objects}
        rowKey={(obj) => obj.object_id}
        onRowOpen={onSelect}
      />
    </>
  );
}

export default function EventView({
  objects,
  relations,
  contacts,
  onSelect,
  onCreate,
  onGoCapture,
  onSetStatus,
}: EventViewProps) {
  // 「标记完成」保留在详情页 / composer 确定性命令；表格化后列表行内不放状态按钮。
  void onSetStatus;
  const now = new Date();
  const [sortBy, setSortBy] = useState<EventSortKey>(() => readSortValue(EVENT_SORT_OPTIONS, SPEC_URNS.EVENT));
  const [searchQuery, setSearchQuery] = useState('');

  const allEvents = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.EVENT && !obj.deleted_at),
    [objects]
  );

  /** 页内搜索（P2-3）：标题 / 地点 / 备注 / 标签。 */
  const filter = useObjectFilters(SPEC_URNS.EVENT, [
    { key: 'status', label: '状态', options: [
      { value: 'scheduled', label: '待进行' },
      { value: 'done', label: '已完成' },
      { value: 'cancelled', label: '已取消' },
    ] },
    { key: 'tags', label: '标签', options: Array.from(new Set(allEvents.flatMap((o) => o.tags ?? []))).map((v) => ({ value: v, label: v })) },
  ]);

  const { viewId, setViewId, animationKey } = useObjectView<EventViewMode>(SPEC_URNS.EVENT, EVENT_VIEWS);
  const events = useMemo(
    () =>
      filterByQuery(sortEventsBy(allEvents.filter((obj) => filter.matches(obj)), sortBy), searchQuery, (obj) =>
        [
          String(obj.payload?.title ?? ''),
          String(obj.payload?.location ?? ''),
          String(obj.payload?.notes ?? ''),
          ...(Array.isArray(obj.tags) ? obj.tags : []),
        ].join(' ')
      ),
    [allEvents, searchQuery, sortBy, filter.matches]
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

  const renderListView = () => {
    const sections: Array<{ key: EventBucketKey; title: string; items: ShiguangObject[] }> = [
      { key: 'today', title: '今天', items: buckets.today },
      { key: 'upcoming', title: '即将', items: buckets.upcoming },
      { key: 'past', title: '已过', items: buckets.past },
    ];
    const firstKey = sections.find((s) => s.items.length > 0)?.key;
    return (
      <div className={DENSITY.sectionGap}>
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
                  configurable={section.key === firstKey}
                />
              </div>
            </SectionGroup>
          )
        )}
      </div>
    );
  };

  const renderBoard = () => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-event-board>
      {EVENT_BOARD_BUCKETS.map((bucket) => {
        const items = buckets[bucket.key];
        return (
          <section
            key={bucket.key}
            aria-label={`${bucket.label}列`}
            className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-canvas/60 p-2"
          >
            <header className="flex items-center justify-between gap-2 px-1 pt-0.5">
              <span className="text-title font-medium leading-5 text-ink">
                {bucket.label}
              </span>
              <span className="text-meta leading-4 tabular-nums text-ink-muted">
                {items.length}
              </span>
            </header>
            {items.length === 0 ? (
              <div className="rounded-md border border-dashed border-line/80 px-2 py-5 text-center text-meta text-ink-muted">
                暂无
              </div>
            ) : (
              items.map((obj) => {
                const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
                const closed = status === 'done' || status === 'cancelled';
                const summary = attendeeSummaries.get(obj.object_id);
                const location = typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
                return (
                  <button
                    key={obj.object_id}
                    type="button"
                    data-object-row={obj.object_id}
                    onClick={() => onSelect(obj)}
                    className="w-full rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <StatusCell specUrn={SPEC_URNS.EVENT} status={status} />
                      <span className="shrink-0 text-meta leading-4 tabular-nums text-ink-muted">
                        {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
                      </span>
                    </span>
                    <span
                      className={`mt-1.5 block truncate text-body font-medium ${
                        closed ? 'text-ink-muted line-through' : 'text-ink'
                      }`}
                      title={String(obj.payload?.title ?? '未命名日程')}
                    >
                      {String(obj.payload?.title ?? '未命名日程')}
                    </span>
                    {(location || (summary && summary.count > 0) || (obj.tags?.length ?? 0) > 0) && (
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {location && <CategorylessLocation text={location} />}
                        {summary && summary.count > 0 && (
                          <span className="text-meta leading-4 text-ink-muted" title={summary.names.join('、')}>
                            {summary.label}
                          </span>
                        )}
                        <TagChips tags={obj.tags ?? []} max={2} />
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </section>
        );
      })}
    </div>
  );

  return (
    <ObjectPageShell
      icon={CalendarDays}
      label="日程"
      count={objectCountText(events.length, allEvents.length)}
      views={
        <ViewSwitcher
          views={EVENT_VIEWS}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="日程视图切换"
          inline
        />
      }
      tools={
        <>
        <ListTools
          name="event"
          search={
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在日程中搜索"
              name="event"
              resultAnnouncement={`日程：${events.length} 条`}
              onClear={() => setSearchQuery('')}
            />
          }
          sort={
            <SortSelect
              options={EVENT_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="日程排序方式"
              specUrn={SPEC_URNS.EVENT}
            />
          }
          activeCount={filter.activeCount}
          extra={filter.filterNodes}
        />
        </>
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={onCreate}
            aria-label="新建日程"
            title="新建日程"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建日程</span>
          </button>
        ) : undefined
      }
    >

      {allEvents.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="还没有日程"
          description="点右上 + 新建或说一句话。"
          action={
            <>
              {onGoCapture && (
                <button
                  type="button"
                  onClick={onGoCapture}
                  className="text-meta text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      ) : (
        <div
          key={`${animationKey}::${sortBy}::${searchQuery}::${filter.values.status ?? ''}`}
          className={`min-w-0 ${MOTION.viewEnterClass}`}
        >
          {viewId === 'board' ? renderBoard() : renderListView()}
        </div>
      )}
    </ObjectPageShell>
  );
}
