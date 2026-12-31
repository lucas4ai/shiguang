/**
 * 日程 / 事件（event）专属视图：按 start_at 分组列表（今天 / 即将 / 已过）
 * 的表格视图。对象内日历已抽掉——平台级日历是唯一日历入口。
 */
import { useMemo, useState } from 'react';
import {
  CalendarDays,
  LayoutGrid,
  Plus,
  Repeat,
  Table2,
} from 'lucide-react';
import {
  SPEC_URNS,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import {
  Board,
  BoardCardMeta,
  BoardCardTitle,
  EmptyState,
  ListTools,
  ObjectTable,
  SearchInput,
  SortSelect,
  ObjectPageShell,
  objectCountText,
  StatusCell,
  TagChips,
  TagList,
  ViewSwitcher,
  type BoardColumn,
  type ObjectTableColumn,
  ObjectQuickAdd,
} from '../../components/shared';
import { DATA_BOARD, DENSITY, MOTION, type ObjectViewOption } from '../../design';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue } from '../../components/shared/SortSelect';
import './scopeHandler';
import { recurrenceDisplayInfo, recurrenceNextSentence } from '../../utils/recurrenceDisplay';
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
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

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
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture?: () => void;
  /** 快速切换日程状态（status）。 */
  onSetStatus?: (obj: ShiguangObject, next: string) => void | Promise<void>;
}

function CategorylessLocation({ text }: { text: string }) {
  return (
    <span className="inline-flex max-w-[140px] items-center rounded-full border border-line-strong/70 bg-surface-muted px-1.5 py-px text-meta text-ink-secondary">
      <span className="truncate">{text}</span>
    </span>
  );
}

function EventMobileCards({
  objects,
  onSelect,
}: {
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
}) {
  return (
    <div className="space-y-1.5" data-event-table-cards>
      {objects.map((obj) => {
        const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
        const closed = status === 'done' || status === 'cancelled';
        const recurrenceInfo = recurrenceDisplayInfo(obj.payload as Record<string, unknown>);
        return (
          <button
            key={obj.object_id}
            type="button"
            data-object-row={obj.object_id}
            onClick={() => onSelect(obj)}
            className="w-full rounded-lg border border-line bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
          >
            <span className="flex items-center gap-2">
              <StatusCell specUrn={SPEC_URNS.EVENT} status={status} />
              <span className={`min-w-0 flex-1 truncate text-body font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}>
                {String(obj.payload?.title ?? '未命名日程')}
              </span>
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-1.5 text-meta tabular-nums text-ink-muted">
              <span>{isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}</span>
              {recurrenceInfo && (
                // ADR-023：移动端也看得到循环规则 + 下次触发（完整文案 / 未来 3 次在详情）
                <span
                  data-recurrence-chip
                  title={`${recurrenceNextSentence(recurrenceInfo)}｜${recurrenceInfo.text}`}
                  className="inline-flex items-center gap-1 rounded-full border border-line/70 px-1.5 py-0.5 text-ink-muted"
                >
                  <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {recurrenceInfo.nextShort ? `下次 ${recurrenceInfo.nextShort}` : recurrenceInfo.text}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function EventTable({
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
      key: 'status',
      label: '状态',
      sortValue: (obj) =>
        typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled',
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
      sortValue: (obj) =>
        typeof obj.payload?.start_at === 'string' ? obj.payload.start_at : '',
      render: (obj) => (
        <span className="whitespace-nowrap tabular-nums text-label text-ink-secondary">
          {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
        </span>
      ),
    },
    {
      key: 'recurrence',
      label: '循环',
      width: '22%',
      sortValue: (obj) => recurrenceDisplayInfo(obj.payload as Record<string, unknown>)?.text ?? '',
      cellTitle: (obj) => {
        const info = recurrenceDisplayInfo(obj.payload as Record<string, unknown>);
        return info ? `${recurrenceNextSentence(info)}｜${info.text}` : '';
      },
      render: (obj) => {
        const info = recurrenceDisplayInfo(obj.payload as Record<string, unknown>);
        if (!info) return <span className="text-ink-muted/50">—</span>;
        return (
          <span
            data-recurrence-cell
            className="inline-flex min-w-0 max-w-[260px] items-center gap-1 text-label text-ink-secondary"
          >
            <Repeat className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 truncate">{info.nextShort ? info.text.split(' ')[0] : info.text}</span>
            {info.nextShort && (
              <span className="shrink-0 tabular-nums text-ink-muted">· 下次 {info.nextShort}</span>
            )}
          </span>
        );
      },
    },
    {
      key: 'location',
      label: '地点',
      secondary: true,
      sortValue: (obj) =>
        typeof obj.payload?.location === 'string' ? obj.payload.location : '',
      render: (obj) => {
        const location = typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
        return location ? <span className="truncate" title={location}>{location}</span> : <span className="text-ink-muted/50">—</span>;
      },
    },
    {
      key: 'attendees',
      label: '参与者',
      secondary: true,
      sortValue: (obj) => attendeeSummaries?.get(obj.object_id)?.count ?? 0,
      render: (obj) => {
        const summary = attendeeSummaries?.get(obj.object_id);
        return summary && summary.count > 0 ? (
          <span className="whitespace-nowrap tabular-nums text-label text-ink-secondary" title={summary.names.join('、')}>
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
      sortValue: (obj) => (obj.tags ?? []).join(' '),
      render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
    },
  ];
  return (
    <ObjectTable
      specUrn={SPEC_URNS.EVENT}
      name="event"
      configStorageKey="shiguang_columns_event"
      columns={eventColumns}
      rows={objects}
      rowKey={(obj) => obj.object_id}
      onRowOpen={onSelect}
    />
  );
}

export default function EventView({
  objects,
  relations,
  contacts,
  onSelect,
  onCreate,
  onQuickCreate,
  onGoCapture,
  onSetStatus,
}: EventViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.EVENT}
      onCreate={onQuickCreate}
      onOpenAdvanced={onCreate ? () => onCreate() : undefined}
      focusSignal={quickAddSignal}
    />
  ) : null;
  const handleCreateClick = () => {
    if (onQuickCreate) {
      setQuickAddSignal((value) => value + 1);
      return;
    }
    onCreate?.();
  };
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
  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.EVENT);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.EVENT, filterFieldConfig, allEvents),
    [filterFieldConfig, allEvents]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.EVENT, EVENT_VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(SPEC_URNS.EVENT, filterFields);

    const events = useMemo(
    () =>
      filterByQuery(
        sortEventsBy(
          allEvents.filter((obj) => filter.matches(obj, (o, key) => objectFilterValue(SPEC_URNS.EVENT, o, key))),
          sortBy
        ),
        searchQuery,
        (obj) =>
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
    const rows = sections.flatMap((section) => section.items);    return (
      <div className={DENSITY.sectionGap}>
        {/* 手机端紧凑卡片：只呈现字段数据（状态在卡片字段中），不叠加时间分组标题。 */}
        <div className="space-y-2 md:hidden">
          <EventMobileCards objects={rows} onSelect={onSelect} />
        </div>
        {/* 桌面单表：只呈现字段数据，不插入分组标题等非字段文字。 */}
        <EventTable
          objects={rows}
          attendeeSummaries={attendeeSummaries}
          onSelect={onSelect}
        />
      </div>
    );
  };

  const renderBoard = () => {
    const columns: BoardColumn<ShiguangObject>[] = EVENT_BOARD_BUCKETS.map((bucket) => ({
      id: bucket.key,
      label: <span className="text-title font-medium text-ink">{bucket.label}</span>,
      ariaLabel: bucket.label,
      aside: <span className={DATA_BOARD.columnCount}>{buckets[bucket.key].length}</span>,
      items: buckets[bucket.key],
      emptyText: '暂无',
    }));
    return (
      <Board
        ariaLabel="按时间分组的日程看板"
        columns={columns}
        layout="grid"
        gridClass="grid-cols-1 gap-3 sm:grid-cols-3"
        getId={(obj) => obj.object_id}
        getItemLabel={(obj) => String(obj.payload?.title ?? '未命名日程')}
        onOpen={onSelect}
        renderCard={(obj) => {
          const status = typeof obj.payload?.status === 'string' ? obj.payload.status : 'scheduled';
          const closed = status === 'done' || status === 'cancelled';
          const summary = attendeeSummaries.get(obj.object_id);
          const location = typeof obj.payload?.location === 'string' ? obj.payload.location.trim() : '';
          const title = String(obj.payload?.title ?? '未命名日程');
          const tags = obj.tags ?? [];
          return (
            <>
              <div className="flex items-center justify-between gap-2">
                <StatusCell specUrn={SPEC_URNS.EVENT} status={status} />
                <span className="shrink-0 whitespace-nowrap text-meta tabular-nums text-ink-muted">
                  {isEventAllDay(obj) ? '全天' : formatEventTimeRange(obj)}
                </span>
              </div>
              <BoardCardTitle muted={closed} title={title}>
                {title}
              </BoardCardTitle>
              {(location || (summary && summary.count > 0) || tags.length > 0) && (
                <BoardCardMeta>
                  {location && <CategorylessLocation text={location} />}
                  {summary && summary.count > 0 && (
                    <span className="shrink-0" title={summary.names.join('、')}>
                      {summary.label}
                    </span>
                  )}
                  {tags.length > 0 && <TagList tags={obj.tags ?? []} max={2} />}
                </BoardCardMeta>
              )}
            </>
          );
        }}
        dataAttributes={{ 'data-event-board': 'true' }}
      />
    );
  };

  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={CalendarDays}
      label="日程"
      count={objectCountText(events.length, allEvents.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="日程视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.EVENT}
              fields={filterFields}
              activeViewId={viewId}
              label="日程"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.EVENT}
            view={af.customView}
            fields={filterFields}
            label="日程"
          />
        ) : (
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
            onReset={filter.clearFilters}
          extra={filter.filterNodes}
        />
        </>
        )
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={handleCreateClick}
            aria-label="新建日程"
            title="新建日程（⌘/Ctrl+N）"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建日程</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.EVENT}
          label="日程"
          view={af.customView}
          objects={allEvents}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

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
                  className="text-label text-ink-muted underline-offset-2 hover:text-ink hover:underline"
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
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
