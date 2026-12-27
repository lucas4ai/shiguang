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
  CountLine,
  EmptyState,
  HeaderStrip,
  ObjectPageHeader,
  SearchInput,
  SectionGroup,
  ViewSwitcher,
} from '../../components/shared';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';
import { UnderlineTabBar } from '../../components/UnderlineTabBar';
import { MediaTile } from '../../components/media/MediaTile';
import { MediaDetail } from '../../components/media/MediaDetail';
import { DetailScaffold } from '../../components/shared/DetailScaffold';
import {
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
  matchesKindFilter,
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
    hint: '去「记录」拍一张白板、票据或照片，AI 会自动识别并归档到这里。',
  },
  filtered: {
    title: '没有符合筛选的媒体',
    hint: '换一个类型筛选，或清除筛选条件查看全部。',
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
  const [kindFilter, setKindFilter] = useState<MediaKindFilter>(() => {
    if (typeof window === 'undefined') return 'all';
    const saved = window.localStorage.getItem('shiguang_media_kind_filter');
    return MEDIA_KIND_FILTERS.some((f) => f.id === saved) && saved !== 'all'
      ? (saved as MediaKindFilter)
      : 'all';
  });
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

  /** 页内搜索（P2-3）：命中标题 / 文件名 / OCR / caption（不碰全局检索）。 */
  const filtered = useMemo(
    () =>
      filterByQuery(
        sortMediaBy(mediaList.filter((obj) => matchesKindFilter(obj, kindFilter)), sortBy),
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
    [mediaList, kindFilter, searchQuery, sortBy]
  );

  /** S3 筛选条统一 `UnderlineTabBar`：计数为 0 的类型仍可见但不可选。 */
  const kindTabs = useMemo(
    () =>
      MEDIA_KIND_FILTERS.map((filter) => {
        const count = counts[filter.id] ?? 0;
        return {
          id: filter.id,
          label: filter.label,
          count,
          disabled: filter.id !== 'all' && count === 0 && kindFilter !== filter.id,
        };
      }),
    [counts, kindFilter]
  );

  const monthGroups = useMemo(() => groupMediaByMonth(filtered), [filtered]);
  const timelineGroups = useMemo(() => groupMediaByGranularity(filtered, granularity), [filtered, granularity]);

  const unreviewedCount = useMemo(
    () =>
      mediaList.filter(
        (obj) => !(typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at)
      ).length,
    [mediaList]
  );

  useEffect(() => {
    window.localStorage.setItem('shiguang_media_kind_filter', kindFilter);
  }, [kindFilter]);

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
      <button
        type="button"
        onClick={onCreate}
        className="text-xs font-medium text-accent hover:underline"
      >
        新建视觉
      </button>
      {kindFilter !== 'all' ? (
        <button
          type="button"
          onClick={() => setKindFilter('all')}
          className="text-xs text-ink-muted hover:text-ink hover:underline"
        >
          清除筛选
        </button>
      ) : (
        <button
          type="button"
          onClick={onGoCapture}
          className="text-xs text-ink-muted hover:text-ink hover:underline"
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
                <h3 className="text-[13px] font-medium text-ink">{group.label}</h3>
                <span className="text-[11px] text-ink-muted tabular-nums">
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
    <div className="space-y-3 sm:space-y-4">
      <ObjectPageHeader
        icon={ImageIcon}
        title="视觉"
        description="白板 / 票据 / 照片回看"
        descriptionTitle="网格 / 时间线两视图浏览白板、票据、照片与音视频：按月份回看，或用类型筛选聚焦一类内容。"
        meta={<span className="tabular-nums">{mediaList.length} 个媒体</span>}
        actions={
          <button
            type="button"
            onClick={onCreate}
            aria-label="新建视觉"
            title="新建视觉"
            className="sg-page-cta inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建视觉</span>
          </button>
        }
      />

      <HeaderStrip
        name="media"
        stats={[
          { label: '全部媒体', value: mediaList.length, hint: `${counts.photo ?? 0} 张照片` },
          {
            label: '未回看',
            value: unreviewedCount,
            hint: unreviewedCount > 0 ? '回看一遍再归档' : '全部已回看',
            tone: unreviewedCount > 0 ? 'accent' : 'default',
          },
          { label: '音视频', value: (counts.audio ?? 0) + (counts.video ?? 0), hint: '音频 + 视频' },
        ]}
      />

      <ViewSwitcher
        views={VIEWS}
        activeId={viewId}
        onChange={setViewId}
        ariaLabel="视觉视图切换"
        rightSlot={
          viewId === 'timeline' ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-muted">粒度</span>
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
                      className={`h-6 min-w-7 rounded px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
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
          ) : undefined
        }
      />

      <UnderlineTabBar
        items={kindTabs}
        activeId={kindFilter}
        onChange={(id) => setKindFilter(id as MediaKindFilter)}
        ariaLabel="按类型筛选视觉"
        rightSlot={
          <div className="flex items-center gap-2">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在视觉中搜索"
              name="media"
              resultAnnouncement={`视觉：${filtered.length} 个`}
              onClear={() => setSearchQuery('')}
            />
            <SortSelect
              options={MEDIA_SORT_OPTIONS}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel="视觉排序方式"
              specUrn={SPEC_URNS.MEDIA}
            />
          </div>
        }
      />

      <CountLine
        total={mediaList.length}
        shown={filtered.length}
        unit="个媒体"
        extra={unreviewedCount > 0 ? <span>{unreviewedCount} 个未回看</span> : undefined}
        onClearFilter={kindFilter !== 'all' ? () => setKindFilter('all') : undefined}
        name="media"
      />

      <div key={`${animationKey}::${viewId === 'timeline' ? granularity : ''}`} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewId === 'grid' && renderGrid()}
        {viewId === 'timeline' && renderTimeline()}
      </div>
    </div>
  );
}
