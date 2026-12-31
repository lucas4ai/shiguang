/**
 * Media (视觉) 全对象专属视图 — 对标 Google Photos（沉浸式时间线网格、大图优先、
 * 月份分组）+ Lightroom（kind 筛选、细节检视）。
 *
 * 视图：网格（默认，月份 SectionGroup + 响应式正方形缩略图）/ 时间线（按天粘性
 * 头 + 当日媒体横排）。类型筛选用 MetaChip 式胶囊放 ObjectPageHeader 之后。
 *
 * 详情态：选中对象时切换为 MediaDetail（大图查看 + 安静信息区 + 标记已回看）。
 */
import { useEffect, useMemo, useState } from 'react';
import {
  Images,
  Image as ImageIcon,
  LayoutGrid,
  ListTodo,
  Plus,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
} from '@shiguang/core';
import {
  EmptyState,
  ListTools,
  ObjectPageShell,
  ObjectTimeline,
  objectCountText,
  SearchInput,
  SectionGroup,
  TimelineGranularityControl,
  ViewSwitcher,
  ObjectQuickAdd,
} from '../../components/shared';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';
import { MediaTile } from '../../components/media/MediaTile';
import { MediaDetail } from '../../components/media/MediaDetail';
import { DetailPanelActions } from '../../components/shared/DetailPanel';
import { DetailScaffold } from '../../components/shared/DetailScaffold';
import {
  DENSITY,
  MOTION,
  type ObjectViewOption,
} from '../../design';
import './scopeHandler';
import {
  groupMediaByGranularity,
  groupMediaByMonth,
  mediaCountByKind,
  readMediaTimelineGranularity,
  saveMediaTimelineGranularity,
  MEDIA_SORT_OPTIONS,
  sortMediaBy,
  type MediaSortKey,
  type MediaKindFilter,
  type MediaTimelineGranularity,
} from './mediaUtils';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

type MediaViewMode = 'grid' | 'timeline';

export interface MediaViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  /** Human-patch pipeline for payload.reviewed_at (标记/取消已回看). */
  onMarkReviewed: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  onCreate: () => void;
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture: () => void;
  /** Currently selected media object (detail mode); null = list mode. */
  selectedObject?: ShiguangObject | null;
  /** Back from detail to the list. */
  onBackToList?: () => void;
  /** 侧边栏三图标组的元数据回调（可选）。 */
  onOpenMetadata?: () => void;
  metaPanelOpen?: boolean;
  /** 侧边栏三图标组的删除回调（二次确认后触发）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理（无 raw_entry_ids 时禁用置灰）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
}

const VIEWS: readonly ObjectViewOption<MediaViewMode>[] = [
  { id: 'grid', label: '网格', icon: LayoutGrid },
  { id: 'timeline', label: '时间线', icon: ListTodo },
];

const EMPTY_COPY = {
  all: {
    title: '还没有视觉记录',
    hint: '去「记录」拍一张白板或票据。',
  },
  filtered: {
    title: '没有符合筛选的媒体',
    hint: '换一个类型筛选看看。',
  },
};

export default function MediaView({
  objects,
  blobsById,
  onSelect,
  onMarkReviewed,
  onCreate,
  onQuickCreate,
  onGoCapture,
  selectedObject = null,
  onBackToList,
  onOpenMetadata,
  metaPanelOpen = false,
  onDelete,
  onReparseObject,
  reparseBusy = false,
}: MediaViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.MEDIA}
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
  const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});
  const [granularity, setGranularity] = useState<MediaTimelineGranularity>(readMediaTimelineGranularity);
  const [sortBy, setSortBy] = useState<MediaSortKey>(() => readSortValue(MEDIA_SORT_OPTIONS, SPEC_URNS.MEDIA));
  const [searchQuery, setSearchQuery] = useState('');


  const mediaList = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.MEDIA && !obj.deleted_at),
    [objects]
  );

  void mediaCountByKind;
  const unreviewedCount = useMemo(
    () =>
      mediaList.filter(
        (obj) => !(typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at)
      ).length,
    [mediaList]
  );

  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.MEDIA);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.MEDIA, filterFieldConfig, mediaList),
    [filterFieldConfig, mediaList]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.MEDIA, VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(SPEC_URNS.MEDIA, filterFields);
  const kindFilter = (filter.values.kind ?? 'all') as MediaKindFilter;

  /** 页内搜索（P2-3）：命中标题 / 文件名 / OCR / caption（不碰全局检索）。 */
  const filtered = useMemo(
    () =>
      filterByQuery(
        sortMediaBy(
          mediaList.filter((obj) =>
            filter.matches(obj, (o, key) => objectFilterValue(SPEC_URNS.MEDIA, o, key))
          ),
          sortBy
        ),
        searchQuery,
        (obj) =>
          [
            String(obj.payload?.title ?? ''),
            String(obj.payload?.caption ?? ''),
            String(obj.payload?.ocr_text ?? ''),
            ...(Array.isArray(obj.payload?.text ?? []) ? (obj.payload.text as string[]) : []),
            ...(Array.isArray(obj.tags) ? obj.tags : []),
          ].join(' ')
      ),
    [mediaList, filter.matches, searchQuery, sortBy]
  );

  const monthGroups = useMemo(() => groupMediaByMonth(filtered), [filtered]);
  const timelineGroups = useMemo(() => groupMediaByGranularity(filtered, granularity), [filtered, granularity]);

  useEffect(() => {
    saveMediaTimelineGranularity(granularity);
  }, [granularity]);

  // ── Detail mode ──────────────────────────────────────────────────────────
  if (selectedObject) {
    return (
      <DetailScaffold
        backLabel="返回视觉列表"
        onBack={() => onBackToList?.()}
        objectId={selectedObject.object_id}
        contentClassName="space-y-4"
        actions={
          <DetailPanelActions
            specLabel="视觉"
            metaPanelOpen={metaPanelOpen}
            onOpenMetadata={onOpenMetadata}
            onReparse={
              onReparseObject ? () => void onReparseObject(selectedObject) : undefined
            }
            reparseBusy={reparseBusy}
            hasRawEntry={(selectedObject.raw_entry_ids?.length ?? 0) > 0}
            onDelete={onDelete ? () => onDelete(selectedObject) : undefined}
            deleted={Boolean(selectedObject.deleted_at)}
          />
        }
      >
        <MediaDetail
          obj={selectedObject}
          blobsById={blobsById}
          onMarkReviewed={onMarkReviewed}
        />
      </DetailScaffold>
    );
  }

  // ── List mode ────────────────────────────────────────────────────────────
  const emptyCopy = kindFilter === 'all' ? EMPTY_COPY.all : EMPTY_COPY.filtered;
  const emptyActions = (
    <>
      {filter.activeCount > 0 ? (
        <button
          type="button"
          onClick={filter.clearFilters}
          className="text-label text-ink-muted hover:text-ink hover:underline"
        >
          清除筛选
        </button>
      ) : (
        <button
          type="button"
          onClick={onGoCapture}
          className="text-label text-ink-muted hover:text-ink hover:underline"
        >
          去记录
        </button>
      )}
    </>
  );

  const renderGrid = () => {
    if (filtered.length === 0) {
      return (
        <EmptyState
          icon={Images}
          title={emptyCopy.title}
          description={emptyCopy.hint}
          action={emptyActions}
        />
      );
    }
    return (
      <div className="space-y-4">
        {monthGroups.map((group) => (
          <SectionGroup
            key={group.key}
            title={group.key}
            count={group.items.length}
            open={!collapsedMonths[group.key]}
            onOpenChange={(open) =>
              setCollapsedMonths((prev) => ({ ...prev, [group.key]: !open }))
            }
            bodyClassName="pb-1"
          >
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-1.5 sm:gap-2">
              {group.items.map((obj) => (
                <MediaTile
                  key={obj.object_id}
                  obj={obj}
                  blobsById={blobsById}
                  onSelect={onSelect}
                />
              ))}
            </div>
          </SectionGroup>
        ))}
      </div>
    );
  };

  const renderTimeline = () => {
    if (filtered.length === 0) {
      return (
        <EmptyState
          icon={ListTodo}
          title={emptyCopy.title}
          description={emptyCopy.hint}
          action={emptyActions}
        />
      );
    }
    return (
      <ObjectTimeline
        className="space-y-6"
        layout="row"
        groups={timelineGroups}
        getItemKey={(obj) => obj.object_id}
        renderItem={(obj) => (
          <MediaTile
            obj={obj}
            blobsById={blobsById}
            onSelect={onSelect}
            className="w-32 shrink-0 sm:w-36"
          />
        )}
      />
    );
  };

  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={ImageIcon}
      label="视觉"
      count={objectCountText(filtered.length, mediaList.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="视觉视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.MEDIA}
              fields={filterFields}
              activeViewId={viewId}
              label="视觉"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.MEDIA}
            view={af.customView}
            fields={filterFields}
            label="视觉"
          />
        ) : (
        <ListTools
          name="media"
          search={
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在视觉中搜索"
              name="media"
              resultAnnouncement={`视觉：${filtered.length} 个`}
              onClear={() => setSearchQuery('')}
            />
          }
          sort={
            <SortSelect
              options={MEDIA_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="视觉排序方式"
              specUrn={SPEC_URNS.MEDIA}
            />
          }
          activeCount={filter.activeCount}
            onReset={filter.clearFilters}
          extra={
            <>
              {filter.filterNodes}
              {viewId === 'timeline' && (
                <TimelineGranularityControl value={granularity} onChange={setGranularity} />
              )}
              {unreviewedCount > 0 && (
                <p className="text-meta text-ink-muted tabular-nums">
                  {unreviewedCount} 个未回看
                </p>
              )}
            </>
          }
        />
        )
      }
      create={
        <button
          type="button"
          onClick={handleCreateClick}
          aria-label="新建视觉"
          title="新建视觉（⌘/Ctrl+N）"
          className={DENSITY.button.primary}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span className="sg-page-cta-label">新建视觉</span>
        </button>
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.MEDIA}
          label="视觉"
          view={af.customView}
          objects={mediaList}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>
      <div key={`${animationKey}::${viewId === 'timeline' ? granularity : ''}`} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewId === 'grid' && renderGrid()}
        {viewId === 'timeline' && renderTimeline()}
      </div>
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
