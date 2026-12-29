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
  objectCountText,
  SearchInput,
  SectionGroup,
  ViewSwitcher,
} from '../../components/shared';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';
import { MediaTile } from '../../components/media/MediaTile';
import { MediaDetail } from '../../components/media/MediaDetail';
import { DetailScaffold } from '../../components/shared/DetailScaffold';
import {
  DENSITY,
  MOTION,
  useObjectView,
  type ObjectViewOption,
} from '../../design';
import './scopeHandler';
import {
  MEDIA_KIND_FILTERS,
  MEDIA_TIMELINE_GRANULARITIES,
  groupMediaByGranularity,
  groupMediaByMonth,
  mediaKindOf,
  mediaCountByKind,
  readMediaTimelineGranularity,
  saveMediaTimelineGranularity,
  MEDIA_SORT_OPTIONS,
  sortMediaBy,
  type MediaSortKey,
  type MediaKindFilter,
  type MediaTimelineGranularity,
} from './mediaUtils';

type MediaViewMode = 'grid' | 'timeline';

export interface MediaViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  /** Human-patch pipeline for payload.reviewed_at (标记/取消已回看). */
  onMarkReviewed: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  onCreate: () => void;
  onGoCapture: () => void;
  /** Currently selected media object (detail mode); null = list mode. */
  selectedObject?: ShiguangObject | null;
  /** Back from detail to the list. */
  onBackToList?: () => void;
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
  onGoCapture,
  selectedObject = null,
  onBackToList,
}: MediaViewProps) {
  const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});
  const [granularity, setGranularity] = useState<MediaTimelineGranularity>(readMediaTimelineGranularity);
  const [sortBy, setSortBy] = useState<MediaSortKey>(() => readSortValue(MEDIA_SORT_OPTIONS, SPEC_URNS.MEDIA));
  const [searchQuery, setSearchQuery] = useState('');

  const { viewId, setViewId, animationKey } = useObjectView(SPEC_URNS.MEDIA, VIEWS);

  const mediaList = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.MEDIA && !obj.deleted_at),
    [objects]
  );

  const counts = useMemo(() => mediaCountByKind(mediaList), [mediaList]);
  const unreviewedCount = useMemo(
    () =>
      mediaList.filter(
        (obj) => !(typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at)
      ).length,
    [mediaList]
  );

  const filter = useObjectFilters(SPEC_URNS.MEDIA, [
    {
      key: 'kind',
      label: '类型',
      options: MEDIA_KIND_FILTERS.filter((f) => f.id !== 'all').map((f) => ({
        value: f.id,
        label: `${f.label} (${counts[f.id] ?? 0})`,
      })),
    },
    {
      key: 'created_at',
      label: '创建时间',
      options: [],
    },
    {
      key: 'title',
      label: '标题',
      options: [],
      type: 'text',
    },
    {
      key: 'reviewed',
      label: '回看',
      options: [
        { value: 'unreviewed', label: `未回看 (${unreviewedCount})` },
        { value: 'reviewed', label: `已回看 (${mediaList.length - unreviewedCount})` },
      ],
    },
  ]);
  const kindFilter = (filter.values.kind ?? 'all') as MediaKindFilter;

  /** 页内搜索（P2-3）：命中标题 / 文件名 / OCR / caption（不碰全局检索）。 */
  const filtered = useMemo(
    () =>
      filterByQuery(
        sortMediaBy(
          mediaList.filter((obj) =>
            filter.matches(obj, (o, key) => {
              if (key === 'kind') return mediaKindOf(o);
              if (key === 'reviewed') {
                return typeof o.payload?.reviewed_at === 'string' && o.payload.reviewed_at
                  ? 'reviewed'
                  : 'unreviewed';
              }
              if (key === 'tags') return (o.tags ?? []).join(',');
              return String(o.payload?.[key] ?? '');
            })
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
          className="text-meta text-ink-muted hover:text-ink hover:underline"
        >
          清除筛选
        </button>
      ) : (
        <button
          type="button"
          onClick={onGoCapture}
          className="text-meta text-ink-muted hover:text-ink hover:underline"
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
      <div className="space-y-6">
        {timelineGroups.map((group) => {
          return (
            <section key={group.key} aria-label={`${group.label}时间线`}>
              <div className="sticky top-14 z-[5] -mx-1 mb-2 flex items-center gap-2 bg-canvas/95 px-1 py-1.5 backdrop-blur-sm">
                <h3 className="text-body font-medium text-ink">{group.label}</h3>
                <span className="text-meta text-ink-muted tabular-nums">
                  {group.items.length} 项
                </span>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                {group.items.map((obj) => (
                  <MediaTile
                    key={obj.object_id}
                    obj={obj}
                    blobsById={blobsById}
                    onSelect={onSelect}
                    className="w-32 shrink-0 sm:w-36"
                  />
                ))}
              </div>
            </section>
          );
        })}
      </div>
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
          views={VIEWS}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="视觉视图切换"
          inline
        />
      }
      tools={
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
          extra={
            <>
              {filter.filterNodes}
              {viewId === 'timeline' && (
                <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                  <span className="text-meta text-ink-muted">粒度</span>
                  <div
                    role="group"
                    aria-label="时间线粒度"
                    className="inline-flex items-center rounded-md border border-line bg-surface p-0.5"
                  >
                    {MEDIA_TIMELINE_GRANULARITIES.map((option) => {
                      const active = granularity === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={active}
                          aria-label={`按${option.label}分组时间线`}
                          title={`按${option.label}分组`}
                          onClick={() => setGranularity(option.id)}
                          className={`h-7 min-w-8 rounded px-2 text-meta font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
                            active
                              ? 'bg-accent-soft text-accent'
                              : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {unreviewedCount > 0 && (
                <p className="text-meta leading-4 text-ink-muted tabular-nums">
                  {unreviewedCount} 个未回看
                </p>
              )}
            </>
          }
        />
      }
      create={
        <button
          type="button"
          onClick={onCreate}
          aria-label="新建视觉"
          title="新建视觉（⌘/Ctrl+N）"
          className={DENSITY.button.primary}
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span className="sg-page-cta-label">新建视觉</span>
        </button>
      }
    >
      <div key={`${animationKey}::${viewId === 'timeline' ? granularity : ''}`} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewId === 'grid' && renderGrid()}
        {viewId === 'timeline' && renderTimeline()}
      </div>
    </ObjectPageShell>
  );
}
