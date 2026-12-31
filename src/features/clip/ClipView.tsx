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
import { useMemo, useState } from 'react';
import {
  Bookmark,
  Download,
  LayoutGrid,
  Plus,
  Table2,
} from 'lucide-react';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { ClipDetailView } from '../../components/clip/ClipDetailView';
import { ClipCardBody } from '../../components/clip/ClipCard';
import {
  CardView,
  CategoryChip,
  EmptyState,
  ListTools,
  ObjectPageShell,
  objectCountText,
  ObjectTable,
  SearchInput,
  StatusCell,
  ViewSwitcher,
  TagChips,
  type ObjectTableColumn,
  ObjectQuickAdd,
} from '../../components/shared';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, SortSelect } from '../../components/shared/SortSelect';
import { DENSITY, MOTION, type ObjectViewOption } from '../../design';
import './scopeHandler';
import {
  buildClipsMarkdownArchive,
  clipCapturedAtOf,
  clipContentOf,
  clipKeyPointsOf,
  clipSiteNameOf,
  isClipArchived,
  isClipObject,
  CLIP_SORT_OPTIONS,
  sortClipsBy,
  type ClipSortKey,
  type ClipReviewFilter,
} from './clipUtils';
import { triggerFileDownload, formatShortTime } from '../../utils/format';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';


type ClipViewMode = 'table' | 'card';

const CLIP_VIEWS: readonly ObjectViewOption<ClipViewMode>[] = [
  { id: 'table', label: '表格', icon: Table2 },
  { id: 'card', label: '卡片', icon: LayoutGrid },
];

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
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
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
  onQuickCreate,
  onGoCapture,
}: ClipViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.CLIP}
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
  const [sortBy, setSortBy] = useState<ClipSortKey>(() => readSortValue(CLIP_SORT_OPTIONS, SPEC_URNS.CLIP));
  const [searchQuery, setSearchQuery] = useState('');

  const clips = useMemo(() => objects.filter(isClipObject), [objects]);

  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.CLIP);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.CLIP, filterFieldConfig, clips),
    [filterFieldConfig, clips]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.CLIP, CLIP_VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(SPEC_URNS.CLIP, filterFields);
  const reviewFilter = (filter.values.review ?? 'all') as ClipReviewFilter;

  const filtered = useMemo(
    () =>
      filterByQuery(
        sortClipsBy(
          clips.filter((obj) =>
            filter.matches(obj, (o, key) => objectFilterValue(SPEC_URNS.CLIP, o, key))
          ),
          sortBy
        ),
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
    [clips, searchQuery, sortBy, filter.matches]
  );

  const selected =
    selectedObjectId != null
      ? (clips.find((o) => o.object_id === selectedObjectId) ?? null)
      : null;
  const showDetail = selectedObjectId != null && selected;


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
      className={`${DENSITY.button.secondary} w-full font-normal`}
    >
      <Download className="w-3.5 h-3.5" aria-hidden="true" />
      导出 Markdown
    </button>
  );

  /** 剪藏多列表格列（对象 UI 反馈 R7）：回看状态 / 存档 / 标题 / 摘录 / 站点 / 标签 / 收藏时间。 */
  const clipColumns: ReadonlyArray<ObjectTableColumn> = useMemo(
    () => [
      {
        key: 'review',
        label: '回看',
        sortValue: (obj) =>
          typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at ? 1 : 0,
        render: (obj) => {
          const reviewed = typeof obj.payload?.reviewed_at === 'string' && obj.payload.reviewed_at;
          return <StatusCell specUrn={obj.spec_urn} status={reviewed ? 'reviewed' : 'unreviewed'} />;
        },
      },
      {
        key: 'title',
        label: '标题',
        cellTitle: (obj) => String(obj.payload?.title ?? '未命名'),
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
        key: 'site',
        label: '站点',
        sortValue: (obj) => clipSiteNameOf(obj),
        render: (obj) => {
          const site = clipSiteNameOf(obj);
          return site ? <CategoryChip>{site}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        key: 'excerpt',
        label: '摘录',
        cellTitle: (obj) => clipKeyPointsOf(obj)[0],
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
        key: 'archive',
        label: '存档',
        secondary: true,
        sortValue: (obj) => (isClipArchived(obj) ? 1 : 0),
        render: (obj) => (
          <span
            className={`whitespace-nowrap text-label font-medium ${
              isClipArchived(obj) ? 'text-status-success' : 'text-ink-muted'
            }`}
          >
            {isClipArchived(obj) ? '已存档' : '仅链接'}
          </span>
        ),
      },
      {
        key: 'tags',
        label: '标签',
        secondary: true,
        sortValue: (obj) => (obj.tags ?? []).join(' '),
        render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
      },
      {
        key: 'captured',
        label: '收藏于',
        sortValue: (obj) => clipCapturedAtOf(obj).capturedAt,
        render: (obj) => (
          <span className="whitespace-nowrap text-label tabular-nums text-ink-muted">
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
            className="w-full rounded-lg border border-line bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
          >
            <span className="flex items-center gap-2">
              <StatusCell
                specUrn={obj.spec_urn}
                status={reviewed ? 'reviewed' : 'unreviewed'}
              />
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                {String(obj.payload?.title ?? '未命名')}
              </span>
              <span className="shrink-0 text-meta tabular-nums text-ink-muted">
                {formatShortTime(clipCapturedAtOf(obj).capturedAt)}
              </span>
            </span>
            {points[0] && (
              <span className="mt-1 block truncate text-meta text-ink-secondary">{points[0].slice(0, 80)}</span>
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
        specUrn={SPEC_URNS.CLIP}
        name="clip"
        columns={clipColumns}
        rows={filtered}
        rowKey={(obj) => obj.object_id}
        onRowOpen={onSelect}
        emptyText="没有匹配的剪藏"
      />
    </>
  );

  if (showDetail && selected) {
    return (
      <ClipDetailView
        obj={selected}
        onBack={onBack ?? (() => onSelect(selected))}
        onMarkReviewed={onMarkReviewed}
        onSaveField={onSaveField}
      />
    );
  }

  const renderEmpty = () => {
    if (reviewFilter !== 'all') {
      return (
        <EmptyState
          icon={Bookmark}
          title={reviewFilter === 'unreviewed' ? '没有未回看的剪藏' : '没有已回看的剪藏'}
          description={
            reviewFilter === 'unreviewed' ? '收藏都回看完了。' : '标记回看后会出现在这里。'
          }
          action={
            <button
              type="button"
              onClick={filter.clearFilters}
              className="text-label font-medium text-accent hover:underline"
            >
              清除筛选
            </button>
          }
        />
      );
    }
    return (
      <EmptyState
        icon={Bookmark}
        title="还没有剪藏"
        description="收藏值得回看的链接，稍后再读。"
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
    );
  };


  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={Bookmark}
      label="剪藏"
      count={objectCountText(filtered.length, clips.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="剪藏视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.CLIP}
              fields={filterFields}
              activeViewId={viewId}
              label="剪藏"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.CLIP}
            view={af.customView}
            fields={filterFields}
            label="剪藏"
          />
        ) : (
        <>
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
          activeCount={filter.activeCount}
            onReset={filter.clearFilters}
          extra={<>{filter.filterNodes}{exportButton}</>}
        />
        </>
        )
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={handleCreateClick}
            aria-label="新建剪藏"
            title="新建剪藏（⌘/Ctrl+N）"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建剪藏</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.CLIP}
          label="剪藏"
          view={af.customView}
          objects={clips}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

      <div
        key={`${animationKey}::${reviewFilter}::${sortBy}::${searchQuery}`}
        className={`min-w-0 ${MOTION.viewEnterClass}`}
      >
        {filtered.length === 0 ? (
          renderEmpty()
        ) : viewId === 'card' ? (
          <CardView
            items={filtered}
            getId={(obj) => obj.object_id}
            getLabel={(obj) => `打开剪藏「${String(obj.payload?.title ?? '未命名')}」`}
            onOpen={onSelect}
            renderCard={(obj) => <ClipCardBody obj={obj} />}
            dataAttributes={{ 'data-clip-card-grid': '' }}
          />
        ) : (
          renderTable()
        )}
      </div>
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
