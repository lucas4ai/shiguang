/**
 * 日程 / 事件（event）专属视图：按 start_at 分组列表（今天 / 即将 / 已过）
 * 的表格视图。对象内日历已抽掉——平台级日历是唯一日历入口。
 */
import { useMemo, useState } from 'react';
import {
  CalendarDays,
  Plus,
} from 'lucide-react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import {
  CountLine,
  EmptyState,
  ListTools,
  ObjectTable,
  SearchInput,
  SortSelect,
  ObjectPageHeader,
  SectionGroup,
  StatusCell,
  TagChips,
  type ObjectTableColumn,
} from '../../components/shared';
import { DENSITY } from '../../design';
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

function EventList({
  objects,
  attendeeSummaries,
  onSelect,
}: {
  objects: ShiguangObject[];
  attendeeSummaries?: Map<string, EventAttendeeSummary>;
  onSelect: (obj: ShiguangObject) => void;
}) {
  /** 日程多列表格列（对象 UI 反馈 R6）：状态 / 标题 / 时间 / 地点 / 参与者 / 标签。 */
  const eventColumns: ReadonlyArray<ObjectTableColumn> = [
    {
      label: '状态',
      render: (obj) => (
        <StatusCell
          specUrn={SPEC_URNS.EVENT}
          status={typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled'}
        />
      ),
    },
    {
      label: '标题',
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
      label: '时间',
      render: (obj) => (
        <span className="whitespace-nowrap tabular-nums text-[12px] text-ink-secondary">
          {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
        </span>
      ),
    },
    {
      label: '地点',
      render: (obj) => {
        const location = typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
        return location ? <span className="truncate" title={location}>{location}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      label: '参与者',
      render: (obj) => {
        const summary = attendeeSummaries?.get(obj.object_id);
        return summary && summary.count > 0 ? (
          <span className="whitespace-nowrap tabular-nums text-[12px] text-ink-secondary" title={summary.names.join('、')}>
            {summary.label}
          </span>
        ) : (
          <span className="text-ink-muted/50">—</span>
        );
      },
    },
    {
      label: '标签',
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
                <span className={`min-w-0 flex-1 truncate text-[13px] font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}>
                  {String(obj.payload?.title ?? '未命名日程')}
                </span>
              </span>
              <span className="mt-1 block text-[12px] tabular-nums text-ink-muted">
                {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
              </span>
            </button>
          );
        })}
      </div>
      <ObjectTable
        name="event"
        columns={eventColumns}
        rows={objects}
        rowKey={(obj) => obj.object_id}
        onRowOpen={onSelect}
      />
    </>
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
                />
              </div>
            </SectionGroup>
          )
        )}
      </div>
    );
  };

  return (
    <div className={DENSITY.sectionGap}>
      <ObjectPageHeader
        icon={CalendarDays}
        title="日程"
        descriptionTitle="按时间区间管理日程与事件：今天 / 即将 / 已过分组表格，点条目进入详情。平台级日历在左侧「日历」入口统一查看。"
        actions={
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
      />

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
          <div className="flex items-center justify-between gap-2">
            <CountLine
              total={allEvents.length}
              shown={events.length}
              unit="条日程"
              extra={`${buckets.today.length} 今天 · ${buckets.upcoming.length} 即将`}
              name="event"
            />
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
            />
          </div>
          <div key={`${sortBy}::${searchQuery}`} className="min-w-0">
            {renderListView()}
          </div>
        </>
      )}
    </div>
  );
}
