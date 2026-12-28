/**
 * Clip (剪藏) 全对象专属视图 — 对标 Readwise（高亮摘录块、回看节奏、来源安静
 * 呈现）+ Pocket（稍后读列表、站点信息、快照感）。
 *
 * 视图：列表（默认，Readwise 式行：来源 MetaChip + 标题 + 摘录引用块 ≤2 + +N +
 * 回看状态 + 时间）/ 卡片（紧凑网格：标题 + 来源 + 摘录数 + 回看状态）。
 * 筛选：回看状态（全部/未回看/已回看，计数）+ 页内搜索（命中站点/标题/摘录）；
 * P2-4：「按站点分组」开关已砍（站点信息进搜索 facet，不再单独分组）。
 * 详情态：selectedObjectId 命中时内嵌渲染 ClipDetailView（摘录增删、标记已回看、
 * 快照渲染），onSelect 冒泡给宿主。
 */
import { useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Download,
  Plus,
  Table2,
  Rows3,
} from 'lucide-react';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { UnderlineTabBar } from '../../components/UnderlineTabBar';
import { ClipDetailView } from '../../components/clip/ClipDetailView';
import {
  CategoryChip,
  CountLine,
  EmptyState,
  ListTools,
  ObjectPageHeader,
  ObjectTable,
  SearchInput,
  StatusCell,
  TagChips,
  ViewSwitcher,
  type ObjectTableColumn,
} from '../../components/shared';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';
import { DENSITY, MOTION, useObjectView, type ObjectViewOption } from '../../design';
import './scopeHandler';
import {
  CLIP_REVIEW_FILTERS,
  buildClipsMarkdownArchive,
  clipCapturedAtOf,
  clipContentOf,
  clipKeyPointsOf,
  clipReviewCounts,
  clipSiteNameOf,
  isClipArchived,
  isClipObject,
  matchesClipReviewFilter,
  CLIP_SORT_OPTIONS,
  sortClipsBy,
  type ClipSortKey,
  type ClipReviewFilter,
} from './clipUtils';
import { triggerFileDownload, formatShortTime } from '../../utils/format';

type ClipViewId = 'list' | 'table';

export interface ClipViewProps {
  objects: ShiguangObject[];
  /** 打开一条剪藏（行 / 卡片点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /**
   * 当前详情对象 id（可选）。传入且命中时剪藏详情内嵌在本视图中渲染；
   * 缺省（undefined / null / 未命中）时仅渲染列表，onSelect 冒泡给宿主。
   */
  selectedObjectId?: string | null;
  /** 详情页返回列表。 */
  onBack?: () => void;
  /** 标记/取消已回看（payload.reviewed_at，建议接 applyHumanFieldPatch）。 */
  onMarkReviewed?: (obj: ShiguangObject, reviewedAt: string | null) => void | Promise<void>;
  /** 详情字段保存（等价 ObjectWorkspace 的 onSaveField）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  /** 新建剪藏（页头按钮）。 */
  onCreate?: () => void;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
}

const VIEWS: readonly ObjectViewOption<ClipViewId>[] = [
  { id: 'list', label: '列表', icon: Table2 },
  { id: 'table', label: '字段表', icon: Rows3 },
];

const FILTER_STORAGE_KEY = 'shiguang_clip_review_filter';

function readReviewFilter(): ClipReviewFilter {
  if (typeof window === 'undefined') return 'all';
  const saved = window.localStorage.getItem(FILTER_STORAGE_KEY);
  return saved && CLIP_REVIEW_FILTERS.some((f) => f.id === saved)
    ? (saved as ClipReviewFilter)
    : 'all';
}

/**
 * 剪藏对象视图：Readwise 式摘录回看 + Pocket 式稍后读列表。
 * 回看状态筛选（含计数）与站点分组可选，持久化到 localStorage；
 * 挂载时模块级注册剪藏专属 ScopeActionHandler（见 ./scopeHandler.ts）。
 */
export default function ClipView({
  objects,
  onSelect,
  selectedObjectId,
  onBack,
  onMarkReviewed,
  onSaveField,
  onCreate,
  onGoCapture,
}: ClipViewProps) {
  const { viewId, setViewId, animationKey } = useObjectView<ClipViewId>(SPEC_URNS.CLIP, VIEWS);
  const [reviewFilter, setReviewFilter] = useState<ClipReviewFilter>(readReviewFilter);
  const [sortBy, setSortBy] = useState<ClipSortKey>(() => readSortValue(CLIP_SORT_OPTIONS, SPEC_URNS.CLIP));
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    window.localStorage.setItem(FILTER_STORAGE_KEY, reviewFilter);
  }, [reviewFilter]);

  const clips = useMemo(() => objects.filter(isClipObject), [objects]);

  const counts = useMemo(() => clipReviewCounts(clips), [clips]);

  const filtered = useMemo(
    () =>
      [
        ...filterByQuery(
          sortClipsBy(clips.filter((obj) => matchesClipReviewFilter(obj, reviewFilter)), sortBy),
          searchQuery,
          (obj) =>
            [
              String(obj.payload?.title ?? ''),
              clipSiteNameOf(obj),
              clipContentOf(obj).slice(0, 400),
              ...(clipKeyPointsOf(obj).slice(0, 10)),
              ...(Array.isArray(obj.tags) ? obj.tags : []),
            ].join(' ')
        ),
      ],
    [clips, reviewFilter, searchQuery, sortBy]
  );

  const selected =
    selectedObjectId != null
      ? (clips.find((o) => o.object_id === selectedObjectId) ?? null)
      : null;
  const showDetail = selectedObjectId != null && selected;

  const filterTabs = CLIP_REVIEW_FILTERS.map((f) => ({
    id: f.id,
    label: f.label,
    count: counts[f.id],
  }));

  /** 导出当前筛选下的剪藏为一个 Markdown 归档（Blob 下载，零依赖）。 */
  const exportArchive = () => {
    if (filtered.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    triggerFileDownload(
      `shiguang-clips-${stamp}.md`,
      buildClipsMarkdownArchive(filtered),
      'text/markdown;charset=utf-8'
    );
  };

  const exportButton = (
    <button
      type="button"
      onClick={exportArchive}
      disabled={filtered.length === 0}
      title={`导出当前 ${filtered.length} 篇剪藏为 Markdown（含高亮、快照与来源）`}
      aria-label={`导出 ${filtered.length} 篇剪藏为 Markdown`}
      className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Download className="w-3.5 h-3.5" aria-hidden="true" />
      导出 Markdown
    </button>
  );

  /** 剪藏多列表格列（对象 UI 反馈 R7）：回看状态 / 存档 / 标题 / 摘录 / 站点 / 标签 / 收藏时间。 */
  const clipColumns: ReadonlyArray<ObjectTableColumn> = useMemo(
    () => [
      {
        label: '回看',
        render: (obj) => {
          const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at;
          return <StatusCell specUrn={obj.spec_urn} status={reviewed ? 'reviewed' : 'unreviewed'} />;
        },
      },
      {
        label: '标题',
        render: (obj) => (
          <span
            className="min-w-0 truncate font-medium text-ink"
            title={String(obj.payload?.title ?? '未命名')}
          >
            {String(obj.payload?.title ?? '未命名')}
          </span>
        ),
      },
      {
        label: '站点',
        render: (obj) => {
          const site = clipSiteNameOf(obj);
          return site ? <CategoryChip>{site}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        label: '摘录',
        render: (obj) => {
          const points = clipKeyPointsOf(obj);
          return points.length > 0 ? (
            <span className="line-clamp-1 text-ink-secondary/90" title={points[0]}>
              {points[0].slice(0, 50)}
              {points.length > 1 ? ` (+${points.length - 1})` : ''}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        label: '存档',
        render: (obj) => (
          <span
            className={`whitespace-nowrap text-[11px] font-medium ${
              isClipArchived(obj) ? 'text-status-success' : 'text-ink-muted'
            }`}
          >
            {isClipArchived(obj) ? '已存档' : '仅链接'}
          </span>
        ),
      },
      {
        label: '标签',
        render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
      },
      {
        label: '收藏于',
        render: (obj) => (
          <span className="whitespace-nowrap text-[12px] tabular-nums text-ink-muted">
            {formatShortTime(clipCapturedAtOf(obj).capturedAt)}
          </span>
        ),
      },
    ],
    []
  );

  /** 手机端紧凑卡片降级（<md）。 */
  const mobileClipCards = (
    <div className="space-y-2 md:hidden" data-clip-table-cards>
      {filtered.map((obj) => {
        const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at;
        const points = clipKeyPointsOf(obj);
        return (
          <button
            key={obj.object_id}
            type="button"
            data-object-row={obj.object_id}
            onClick={() => onSelect(obj)}
            className="w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
          >
            <span className="flex items-center gap-2">
              <StatusCell
                specUrn={obj.spec_urn}
                status={reviewed ? 'reviewed' : 'unreviewed'}
              />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                {String(obj.payload?.title ?? '未命名')}
              </span>
              <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">
                {formatShortTime(clipCapturedAtOf(obj).capturedAt)}
              </span>
            </span>
            {points[0] && (
              <span className="mt-1 block truncate text-[12px] text-ink-secondary">{points[0].slice(0, 80)}</span>
            )}
            <span className="mt-1.5 flex items-center gap-1.5">
              {clipSiteNameOf(obj) && <CategoryChip>{clipSiteNameOf(obj)}</CategoryChip>}
              <TagChips tags={obj.tags ?? []} max={2} />
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderTable = () => (
    <>
      {mobileClipCards}
      <ObjectTable
        name="clip"
        columns={clipColumns}
        rows={filtered}
        rowKey={(obj) => obj.object_id}
        onRowOpen={onSelect}
        emptyText="没有匹配的剪藏"
      />
    </>
  );

  const renderEmpty = () => {
    if (reviewFilter !== 'all') {
      return (
        <EmptyState
          icon={BookMarked}
          title={reviewFilter === 'unreviewed' ? '没有未回看的剪藏' : '没有已回看的剪藏'}
          description={
            reviewFilter === 'unreviewed' ? '收藏都回看完了。' : '标记回看后会出现在这里。'
          }
          action={
            <button
              type="button"
              onClick={() => setReviewFilter('all')}
              className="text-xs font-medium text-accent hover:underline"
            >
              查看全部剪藏
            </button>
          }
        />
      );
    }
    return (
      <EmptyState
        icon={BookMarked}
        title="还没有剪藏"
        description="收藏值得回看的链接，稍后再读。"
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
    );
  };

  const renderList = () =>
    filtered.length === 0 ? renderEmpty() : renderTable();

  return (
    <div className={DENSITY.sectionGap}>
      <ObjectPageHeader
        icon={BookMarked}
        title="剪藏"
        descriptionTitle="稍后读与回看：链接安静收藏，高亮摘录沉淀成回看节奏，站点分组一览来源。"
        views={
          !showDetail ? (
            <ViewSwitcher
              views={VIEWS}
              activeId={viewId}
              onChange={setViewId}
              ariaLabel="剪藏视图切换"
              inline
            />
          ) : undefined
        }
        actions={
          onCreate && (
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建剪藏"
              title="新建剪藏"
              className={DENSITY.button.primary}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建剪藏</span>
            </button>
          )
        }
      />

      {showDetail && selected ? (
        <ClipDetailView
          obj={selected}
          onBack={onBack ?? (() => onSelect(selected))}
          onMarkReviewed={onMarkReviewed}
          onSaveField={onSaveField}
        />
      ) : (
        <>
          <UnderlineTabBar
            items={filterTabs}
            activeId={reviewFilter}
            onChange={(id) => setReviewFilter(id as ClipReviewFilter)}
            ariaLabel="按回看状态筛选剪藏"
            rightSlot={
              <ListTools
                name="clip"
                search={
                  <SearchInput
                    value={searchQuery}
                    onChange={setSearchQuery}
                    ariaLabel="在剪藏中搜索"
                    name="clip"
                    resultAnnouncement={`剪藏：${filtered.length} 篇`}
                    onClear={() => setSearchQuery('')}
                  />
                }
                sort={
                  <SortSelect
                    options={CLIP_SORT_OPTIONS}
                    value={sortBy}
                    onChange={setSortBy}
                    ariaLabel="剪藏排序方式"
                    specUrn={SPEC_URNS.CLIP}
                  />
                }
                extra={exportButton}
              />
            }
          />
          <CountLine
            total={clips.length}
            shown={filtered.length}
            unit="篇"
            onClearFilter={reviewFilter !== 'all' ? () => setReviewFilter('all') : undefined}
            name="clip"
          />
          <div
            key={`${animationKey}::${reviewFilter}`}
            className={`min-w-0 ${MOTION.viewEnterClass}`}
          >
            {renderList()}
          </div>
        </>
      )}
    </div>
  );
}
