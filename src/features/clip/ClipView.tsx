/**
 * Clip (剪藏) 全对象专属视图 — 对标 Readwise（高亮摘录块、回看节奏、来源安静
 * 呈现）+ Pocket（稍后读列表、站点信息、快照感）。
 *
 * 视图：列表（默认，Readwise 式行：来源 MetaChip + 标题 + 摘录引用块 ≤2 + +N +
 * 回看状态 + 时间）/ 卡片（紧凑网格：标题 + 来源 + 摘录数 + 回看状态）。
 * 筛选：回看状态（全部/未回看/已回看，计数）+ 可选按站点 SectionGroup 分组。
 * 详情态：selectedObjectId 命中时内嵌渲染 ClipDetailView（摘录增删、标记已回看、
 * 快照渲染），onSelect 冒泡给宿主。
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BookMarked,
  Download,
  FolderOpen,
  LayoutGrid,
  List as ListIcon,
  Plus,
  Rows3,
} from 'lucide-react';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { UnderlineTabBar } from '../../components/UnderlineTabBar';
import { ClipCard } from '../../components/clip/ClipCard';
import { ClipListRow } from '../../components/clip/ClipListRow';
import { ClipDetailView } from '../../components/clip/ClipDetailView';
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
import { MOTION, useObjectView, type ObjectViewOption } from '../../design';
import './scopeHandler';
import {
  CLIP_REVIEW_FILTERS,
  buildClipsMarkdownArchive,
  clipContentOf,
  clipKeyPointsOf,
  clipReviewCounts,
  clipSiteNameOf,
  groupClipsBySite,
  isClipObject,
  matchesClipReviewFilter,
  CLIP_SORT_OPTIONS,
  sortClipsBy,
  type ClipSortKey,
  type ClipReviewFilter,
} from './clipUtils';
import { triggerFileDownload } from '../../utils/format';

type ClipViewId = 'list' | 'cards';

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
  { id: 'list', label: '列表', icon: ListIcon },
  { id: 'cards', label: '卡片', icon: LayoutGrid },
];

const FILTER_STORAGE_KEY = 'shiguang_clip_review_filter';
const GROUP_STORAGE_KEY = 'shiguang_clip_group_site';

function readReviewFilter(): ClipReviewFilter {
  if (typeof window === 'undefined') return 'all';
  const saved = window.localStorage.getItem(FILTER_STORAGE_KEY);
  return saved && CLIP_REVIEW_FILTERS.some((f) => f.id === saved)
    ? (saved as ClipReviewFilter)
    : 'all';
}

function readGroupBySite(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(GROUP_STORAGE_KEY) === '1';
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
  const [groupBySite, setGroupBySite] = useState<boolean>(readGroupBySite);
  const [sortBy, setSortBy] = useState<ClipSortKey>(() => readSortValue(CLIP_SORT_OPTIONS, SPEC_URNS.CLIP));
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    window.localStorage.setItem(FILTER_STORAGE_KEY, reviewFilter);
  }, [reviewFilter]);

  useEffect(() => {
    window.localStorage.setItem(GROUP_STORAGE_KEY, groupBySite ? '1' : '0');
  }, [groupBySite]);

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

  const siteGroups = useMemo(() => groupClipsBySite(filtered), [filtered]);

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

  const groupToggle = (
    <button
      type="button"
      aria-pressed={groupBySite}
      onClick={() => setGroupBySite((v) => !v)}
      title={groupBySite ? '当前按站点分组，点击恢复平铺' : '按站点分组浏览'}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
        groupBySite
          ? 'border-accent/50 bg-accent-soft text-accent'
          : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
      }`}
    >
      {groupBySite ? (
        <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
      ) : (
        <Rows3 className="w-3.5 h-3.5" aria-hidden="true" />
      )}
      按站点分组
    </button>
  );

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

  const renderRowNodes = (items: readonly ShiguangObject[]) => (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <div className="divide-y divide-line/60">
        {items.map((obj) => (
          <ClipListRow key={obj.object_id} obj={obj} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );

  const renderCardNodes = (items: readonly ShiguangObject[]) => (
    <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((obj) => (
        <ClipCard key={obj.object_id} obj={obj} onSelect={onSelect} />
      ))}
    </div>
  );

  const renderGrouped = (renderItem: (items: readonly ShiguangObject[]) => ReactNode) => (
    <div className="space-y-4">
      {siteGroups.map((group) => (
        <SectionGroup
          key={group.key}
          title={group.key}
          count={group.items.length}
          bodyClassName="pb-1"
        >
          {renderItem(group.items)}
        </SectionGroup>
      ))}
    </div>
  );

  const renderEmpty = () => {
    if (reviewFilter !== 'all') {
      return (
        <EmptyState
          icon={BookMarked}
          compact
          title={reviewFilter === 'unreviewed' ? '没有未回看的剪藏' : '没有已回看的剪藏'}
          description={
            reviewFilter === 'unreviewed'
              ? '收藏的内容都回看过了，换个筛选看看全部。'
              : '标记一条剪藏为已回看，它就会出现在这里。'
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
        description="看到值得回看的文章或文档，把链接收藏进来；高亮摘录与离线快照帮你安静地回看。"
        action={
          <>
            {onCreate && (
              <button
                type="button"
                onClick={onCreate}
                className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                新建剪藏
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
    );
  };

  const renderList = () =>
    filtered.length === 0
      ? renderEmpty()
      : groupBySite
        ? renderGrouped(renderRowNodes)
        : renderRowNodes(filtered);

  const renderCards = () =>
    filtered.length === 0
      ? renderEmpty()
      : groupBySite
        ? renderGrouped(renderCardNodes)
        : renderCardNodes(filtered);

  return (
    <div className="space-y-5">
      <ObjectPageHeader
        icon={BookMarked}
        title="剪藏"
        description="稍后读与回看：链接安静收藏，高亮摘录沉淀成回看节奏，站点分组一览来源。"
        meta={<span className="tabular-nums">{clips.length} 篇剪藏</span>}
        actions={
          onCreate && (
            <button
              type="button"
              onClick={onCreate}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              新建剪藏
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
          <HeaderStrip
            name="clip"
            stats={[
              { label: '全部剪藏', value: clips.length, hint: '稍后读 + 已回看' },
              {
                label: '未回看',
                value: counts.unreviewed,
                hint: counts.unreviewed > 0 ? '读一遍再标记' : '全部已回看',
                tone: counts.unreviewed > 0 ? 'accent' : 'default',
              },
              { label: '已回看', value: counts.reviewed, hint: '读完沉淀' },
            ]}
          />

          <ViewSwitcher
            views={VIEWS}
            activeId={viewId}
            onChange={setViewId}
            ariaLabel="剪藏视图切换"
          />
          <UnderlineTabBar
            items={filterTabs}
            activeId={reviewFilter}
            onChange={(id) => setReviewFilter(id as ClipReviewFilter)}
            ariaLabel="按回看状态筛选剪藏"
            rightSlot={
              <div className="flex items-center gap-2">
                <SearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  ariaLabel="在剪藏中搜索"
                  name="clip"
                  resultAnnouncement={`剪藏：${filtered.length} 篇`}
                  onClear={() => setSearchQuery('')}
                />
                <SortSelect
                  options={CLIP_SORT_OPTIONS}
                  value={sortBy}
                  onChange={setSortBy}
                  ariaLabel="剪藏排序方式"
                  specUrn={SPEC_URNS.CLIP}
                />
                {exportButton}
                {groupToggle}
              </div>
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
            key={`${animationKey}::${reviewFilter}::${groupBySite ? 'site' : 'flat'}`}
            className={`min-w-0 ${MOTION.viewEnterClass}`}
          >
            {viewId === 'list' ? renderList() : renderCards()}
          </div>
        </>
      )}
    </div>
  );
}
