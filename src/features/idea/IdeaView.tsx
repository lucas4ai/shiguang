import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { LayoutGrid, Lightbulb, Network, Pin, Plus, Table2 } from 'lucide-react';
import {
  SPEC_URNS,
  advanceIdeaMaturity,
  normalizeIdeaMaturity,
  type BlobRecord,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { IdeaDetailView } from '../../components/idea/IdeaDetailView';
import { IdeaBoardCard } from '../../components/idea/IdeaBoardCard';
import {
  Board,
  CategoryChip,
  EmptyState,
  ListTools,
  ObjectPageShell,
  objectCountText,
  ObjectTable,
  SearchInput,
  SortSelect,
  StatusCell,
  TagChips,
  ViewSwitcher,
  type BoardColumn,
  type ObjectTableColumn,
  ObjectQuickAdd,
} from '../../components/shared';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { DATA_BOARD, DENSITY, MOTION, useMobileViewport, type ObjectViewOption } from '../../design';
import { registerIdeaScopeHandlers } from './scopeHandler';
import { isIdeaPinned, sortIdeasForFlow } from './ideaFlow';
import { formatShortTime } from '../../utils/format';
import { ideaDisplayTitle } from '../../components/idea/ideaMaturity';
/**
 * 图谱视图按需加载（React.lazy）：Cytoscape.js 与布局 worker 只在使用者切到
 * 「图谱」时才下载，不进入首屏 bundle（见 docs/design/data-view-components.md）。
 */
const IdeaGraphView = lazy(() =>
  import('./graph/IdeaGraphView').then((module) => ({ default: module.IdeaGraphView }))
);
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

type MaturityFilter = 'all' | IdeaMaturity;
type SortKey = 'updated' | 'created';
type IdeaViewMode = 'table' | 'board' | 'graph';

const IDEA_VIEWS: readonly ObjectViewOption<IdeaViewMode>[] = [
  { id: 'table', label: '表格', icon: Table2 },
  { id: 'board', label: '看板', icon: LayoutGrid },
  { id: 'graph', label: '图谱', icon: Network },
];

const IDEA_SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'updated', label: '按最近更新' },
  { value: 'created', label: '按创建时间' },
];

export interface IdeaViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  /** 打开一条灵感（卡片 / 行点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /**
   * 当前详情对象 id（可选）。传入时灵感详情页内嵌在本视图中渲染；
   * 缺省（undefined）时仅渲染列表，onSelect 冒泡给宿主（如 ObjectWorkspace）。
   */
  selectedObjectId?: string | null;
  /** 详情页返回列表。 */
  onBack?: () => void;
  /** 推进成熟度（spark→growing→ready，等价现有 handleAdvanceIdea）。 */
  onAdvanceIdea?: (obj: ShiguangObject) => void | Promise<void>;
  /** 显式设置成熟度（含 archived / 恢复；建议接 applyHumanFieldPatch）。 */
  onSetMaturity?: (obj: ShiguangObject, next: IdeaMaturity) => void | Promise<void>;
  /** 详情字段保存（同 ObjectWorkspace 的 onSaveField）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  /** 详情标签保存。 */
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  /** R13：一键确认 AI 标签（转为用户已确认标签）。 */
  onConfirmAITags?: (obj: ShiguangObject) => void | Promise<void>;
  /** 孵化为笔记（等价现有 handlePromoteIdeaToNote）。 */
  onPromoteToNote?: (obj: ShiguangObject) => void | Promise<void>;
  /** 新建灵感（页头按钮）。 */
  onCreate?: () => void;
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
  /** 打开 App 层元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
  /** 元数据面板是否已打开（三图标组的 aria-pressed / 文案）。 */
  metaPanelOpen?: boolean;
  /** 删除灵感（侧边栏三图标组的删除，二次确认后回调 App）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理灵感（无 raw_entry_ids 时禁用置灰）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
  /** 点击关联对象时跳转（可选）。 */
  onOpenObjectById?: (objectId: string) => void;
  /** 共享 relations store：详情页关联对象从 relations 读取。 */
  relations?: ObjectRelation[];
}

const FILTERS: ReadonlyArray<{ id: MaturityFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'spark', label: '火花' },
  { id: 'growing', label: '孵化中' },
  { id: 'ready', label: '可立项' },
  { id: 'archived', label: '已归档' },
];

const SORT_STORAGE_KEY = 'shiguang_idea_sort';

function readSort(): SortKey {
  if (typeof window === 'undefined') return 'updated';
  const saved = window.localStorage.getItem(SORT_STORAGE_KEY);
  return saved === 'created' ? 'created' : 'updated';
}

/**
 * 灵感对象视图（对象 UI 反馈 R7：卡片流取消，列表一律表格化）:
 * - 列表（默认）：多列表格 —— 成熟度 / 标题 / 摘要 / 触发场景 / 标签 / 更新时间，
 *   手机降级为紧凑卡片行；置顶行置顶（payload.pinned_at）。
 * - 字段表：多列字段展开（同表格骨架，含置顶列）。
 * - 成熟度快速筛选（含计数）与排序，持久化到 localStorage。
 * - 挂载时注册灵感专属 ScopeActionHandler（type/object 两类作用域）。
 */
export default function IdeaView({
  objects,
  onSelect,
  selectedObjectId,
  onBack,
  onAdvanceIdea,
  onSetMaturity,
  onSaveField,
  onSaveTags,
  onConfirmAITags,
  onPromoteToNote,
  onCreate,
  onQuickCreate,
  onGoCapture,
  onOpenMetadata,
  metaPanelOpen,
  onDelete,
  onReparseObject,
  reparseBusy,
  onOpenObjectById,
  relations = [],
}: IdeaViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.IDEA}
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
  const [sort, setSort] = useState<SortKey>(readSort);
  const [searchQuery, setSearchQuery] = useState('');
    const isMobileViewport = useMobileViewport();

  // 灵感专属命令处理（type: 新建灵感/推进；object: 推进成熟度/追加）。
  useEffect(() => registerIdeaScopeHandlers(), []);

  useEffect(() => {
    window.localStorage.setItem(SORT_STORAGE_KEY, sort);
  }, [sort]);

  const ideas = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.IDEA && !obj.deleted_at),
    [objects]
  );

  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.IDEA);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.IDEA, filterFieldConfig, ideas),
    [filterFieldConfig, ideas]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.IDEA, IDEA_VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(SPEC_URNS.IDEA, filterFields);

  const filtered = useMemo(() => {
    const list = ideas.filter((obj) =>
      filter.matches(obj, (o, key) => objectFilterValue(SPEC_URNS.IDEA, o, key))
    );
    // 页内搜索（P2-3）：标题 / 正文 / 触发场景 / 标签。
    return filterByQuery(sortIdeasForFlow(list, sort), searchQuery, (obj) =>
      [
        String(obj.payload?.title ?? ''),
        String(obj.payload?.content ?? ''),
        String(obj.payload?.trigger_context ?? ''),
        ...(Array.isArray(obj.tags) ? obj.tags : []),
      ].join(' ')
    );
  }, [ideas, filter.matches, sort, searchQuery]);

  const selected =
    selectedObjectId != null ? (ideas.find((o) => o.object_id === selectedObjectId) ?? null) : null;
  const showDetail = selectedObjectId != null && selected;

  const advanceObj = (obj: ShiguangObject) => {
    if (onAdvanceIdea) {
      void onAdvanceIdea(obj);
      return;
    }
    const next = advanceIdeaMaturity(normalizeIdeaMaturity(obj.payload.status));
    if (next && onSetMaturity) void onSetMaturity(obj, next);
  };
  void advanceObj;

  /** 置顶 / 取消置顶：payload.pinned_at（ISO/null，lww），走 human patch。 */
  const togglePin = (obj: ShiguangObject) => {
    if (!onSaveField) return;
    const next = isIdeaPinned(obj) ? null : new Date().toISOString();
    void onSaveField(obj, 'payload.pinned_at', next);
  };
  void togglePin;

  /**
   * 多列表格列（对象 UI 反馈 R7）：成熟度 / 标题 / 摘要 / 触发场景 / 标签 / 更新时间。
   * 字段横向展开，长文本列截断；两视图共用同一套列语义。
   */
  const ideaColumns: ReadonlyArray<ObjectTableColumn> = useMemo(
    () => [
      {
        key: 'status',
        label: '成熟度',
        sortValue: (obj) => normalizeIdeaMaturity(obj.payload.status),
        render: (obj) => (
          <StatusCell specUrn={SPEC_URNS.IDEA} status={normalizeIdeaMaturity(obj.payload.status)} />
        ),
      },
      {
        key: 'title',
        label: '标题',
        cellTitle: (obj) => ideaDisplayTitle(obj),
        render: (obj) => (
          <span className="flex min-w-0 items-center gap-1.5">
            {isIdeaPinned(obj) && <Pin className="h-3.5 w-3.5 shrink-0 text-accent" aria-label="已置顶" />}
            <span className="min-w-0 truncate font-medium text-ink" title={ideaDisplayTitle(obj)}>
              {ideaDisplayTitle(obj)}
            </span>
          </span>
        ),
      },
      {
        key: 'summary',
        label: '摘要',
        cellTitle: (obj) => {
          const content = typeof obj.payload?.content === 'string' ? obj.payload.content.trim() : '';
          return content || undefined;
        },
        render: (obj) => {
          const content = typeof obj.payload?.content === 'string' ? obj.payload.content.trim() : '';
          return content ? (
            <span className="line-clamp-1 text-ink-secondary/90" title={content.slice(0, 200)}>
              {content.slice(0, 60)}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        key: 'trigger',
        label: '触发场景',
        sortValue: (obj) =>
          typeof obj.payload?.trigger_context === 'string' ? obj.payload.trigger_context : '',
        render: (obj) => {
          const ctx = typeof obj.payload?.trigger_context === 'string' ? obj.payload.trigger_context.trim() : '';
          return ctx ? <CategoryChip title={ctx}>{ctx}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        key: 'tags',
        label: '标签',
        secondary: true,
        sortValue: (obj) => (obj.tags ?? []).join(' '),
        render: (obj) => <TagChips tags={obj.tags ?? []} max={3} />,
      },
      {
        key: 'updated',
        label: '更新时间',
        sortValue: (obj) => obj.updated_at,
        render: (obj) => (
          <span className="whitespace-nowrap text-ink-muted tabular-nums text-label">
            {formatShortTime(obj.updated_at)}
          </span>
        ),
      },
    ],
    []
  );

  const sortControl = (
    <SortSelect
      options={IDEA_SORT_OPTIONS}
      value={sort}
      onChange={setSort}
      ariaLabel="灵感排序方式"
      specUrn={SPEC_URNS.IDEA}
    />
  );

  /** 手机端精简列表（表格 / 图谱视图在 <md 共用）。 */
  const renderMobileIdeaCards = () => (
    <div
      className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] md:hidden"
      data-idea-table-cards
    >
      {filtered.map((obj) => {
        const content = typeof obj.payload?.content === 'string' ? obj.payload.content.trim() : '';
        return (
          <button
            key={obj.object_id}
            type="button"
            data-object-row={obj.object_id}
            onClick={() => onSelect(obj)}
            className="flex min-h-[48px] w-full items-center gap-1.5 px-2 py-1.5 text-left transition-colors active:bg-surface-muted/70 focus-visible:outline-none focus-visible:bg-surface-muted/60"
          >
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-title font-medium text-ink">
                  {ideaDisplayTitle(obj)}
                </span>
                <span className="shrink-0 text-meta tabular-nums text-ink-muted">
                  {formatShortTime(obj.updated_at)}
                </span>
              </span>
              <span className="mt-0.5 flex items-center gap-2">
                <StatusCell specUrn={SPEC_URNS.IDEA} status={normalizeIdeaMaturity(obj.payload.status)} />
                {content && (
                  <span className="min-w-0 flex-1 truncate text-meta text-ink-secondary">
                    {content.slice(0, 60)}
                  </span>
                )}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );

  const renderList = () => {
    if (filtered.length === 0) {
      return filter.activeCount === 0 ? (
        <EmptyState
          icon={Lightbulb}
          title="还没有灵感"
          description="随手记下一个念头，慢慢孵化。"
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
        <EmptyState
          icon={Lightbulb}
          title="没有符合筛选条件的灵感"
          description="清除筛选条件看看全部。"
          action={
            <button
              type="button"
              onClick={filter.clearFilters}
              className="text-label font-medium text-accent hover:underline"
            >
              查看全部灵感
            </button>
          }
        />
      );
    }

    /** 手机端精简行（<md，HIG 信息克制）：标题 + 正文一行 + 成熟度 + 时间；触发场景 / 标签收进详情。 */
    const mobileCards = renderMobileIdeaCards();

    return (
      <>
        {mobileCards}
        <ObjectTable
        specUrn={SPEC_URNS.IDEA}
          name="idea"
          columns={ideaColumns}
          rows={filtered}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
          emptyText={filter.activeCount === 0 ? undefined : '没有匹配的灵感'}
        />
      </>
    );
  };

  const renderGraph = () => (
    <Suspense
      fallback={
        <div
          data-idea-graph-loading
          className="flex h-[min(64vh,620px)] min-h-[340px] items-center justify-center rounded-lg border border-line bg-surface text-meta text-ink-muted"
        >
          正在加载图谱…
        </div>
      }
    >
      <IdeaGraphView
        objects={filtered}
        relations={relations}
        onSelect={onSelect}
        selectedObjectId={selectedObjectId}
      />
    </Suspense>
  );

  const renderBoard = () => {
    const columns: BoardColumn<ShiguangObject>[] = FILTERS.filter((f) => f.id !== 'all').map((col) => {
      const items = filtered.filter(
        (obj) => normalizeIdeaMaturity(obj.payload.status) === col.id
      );
      return {
        id: col.id,
        label: <StatusCell specUrn={SPEC_URNS.IDEA} status={col.id} />,
        ariaLabel: col.label,
        aside: <span className={DATA_BOARD.columnCount}>{items.length}</span>,
        items,
        emptyText: '暂无',
      };
    });
    return (
      <div data-idea-board>
        <Board
          ariaLabel="按成熟度分列的灵感看板"
          columns={columns}
          layout="grid"
          gridClass="grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          getId={(obj) => obj.object_id}
          getItemLabel={ideaDisplayTitle}
          onOpen={onSelect}
          onMove={
            onSetMaturity
              ? (obj, _from, to) => onSetMaturity(obj, to as IdeaMaturity)
              : undefined
          }
          renderCard={(obj) => (
            <IdeaBoardCard
              obj={obj}
              onAdvance={onAdvanceIdea ? advanceObj : onSetMaturity ? advanceObj : undefined}
              onPin={onSaveField ? togglePin : undefined}
            />
          )}
        />
      </div>
    );
  };

  if (showDetail && selected) {
    return (
      <IdeaDetailView
        obj={selected}
        objects={objects}
        relations={relations}
        onBack={onBack ?? (() => onSelect(selected))}
        onAdvanceIdea={onAdvanceIdea}
        onSetMaturity={onSetMaturity}
        onSaveField={onSaveField}
        onSaveTags={onSaveTags}
        onConfirmAITags={onConfirmAITags}
        onPromoteToNote={onPromoteToNote}
        onOpenMetadata={onOpenMetadata}
        metaPanelOpen={metaPanelOpen}
        onDelete={onDelete}
        onReparseObject={onReparseObject}
        reparseBusy={reparseBusy}
        onOpenObjectById={onOpenObjectById}
      />
    );
  }

  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={Lightbulb}
      label="灵感"
      count={objectCountText(filtered.length, ideas.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel="灵感视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.IDEA}
              fields={filterFields}
              activeViewId={viewId}
              label="灵感"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.IDEA}
            view={af.customView}
            fields={filterFields}
            label="灵感"
          />
        ) : (
        <>
        <ListTools
          name="idea"
          search={
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在灵感中搜索"
              name="idea"
              resultAnnouncement={`灵感：${filtered.length} 条`}
              onClear={() => setSearchQuery('')}
            />
          }
          sort={sortControl}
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
            aria-label="新建灵感"
            title="新建灵感（⌘/Ctrl+N）"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建灵感</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.IDEA}
          label="灵感"
          view={af.customView}
          objects={ideas}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

      <div
        key={`${animationKey}::${filter.activeCount > 0 ? JSON.stringify(filter.values) : ''}::${sort}::${searchQuery}`}
        className={`min-w-0 ${MOTION.viewEnterClass}`}
      >
        {viewId === 'graph' ? (
          isMobileViewport ? (
            <div className="space-y-2" data-idea-graph-mobile-fallback>
              <p className="px-1 text-meta text-ink-muted">移动端以列表呈现灵感图谱（完整关系图请在桌面查看）。</p>
              {filtered.length === 0 ? (
                <EmptyState
                  icon={Lightbulb}
                  title="还没有灵感"
                  description="随手记下一个念头，慢慢孵化。"
                />
              ) : (
                renderMobileIdeaCards()
              )}
            </div>
          ) : (
            renderGraph()
          )
        ) : filtered.length === 0 || viewId === 'table' ? (
          renderList()
        ) : (
          renderBoard()
        )}
      </div>
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
