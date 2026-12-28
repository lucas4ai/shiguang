import { useEffect, useMemo, useState } from 'react';
import { Lightbulb, List as ListIcon, Pin, Plus, Sparkles, Table2 } from 'lucide-react';
import {
  SPEC_URNS,
  advanceIdeaMaturity,
  normalizeIdeaMaturity,
  type BlobRecord,
  type IdeaMaturity,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { UnderlineTabBar } from '../../components/UnderlineTabBar';
import { IdeaDetailView } from '../../components/idea/IdeaDetailView';
import {
  CategoryChip,
  CountLine,
  EmptyState,
  ListTools,
  ObjectPageHeader,
  ObjectTable,
  SearchInput,
  SortSelect,
  StatusCell,
  TagChips,
  ViewSwitcher,
  type ObjectTableColumn,
} from '../../components/shared';
import { filterByQuery } from '../../components/shared/SearchInput';
import { DENSITY, useObjectView, type ObjectViewOption } from '../../design';
import { registerIdeaScopeHandlers } from './scopeHandler';
import { isIdeaPinned, sortIdeasForFlow } from './ideaFlow';
import { formatShortTime } from '../../utils/format';
import { ideaDisplayTitle } from '../../components/idea/ideaMaturity';

type IdeaViewId = 'list' | 'table';
type MaturityFilter = 'all' | IdeaMaturity;
type SortKey = 'updated' | 'created';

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
  /** 孵化为笔记（等价现有 handlePromoteIdeaToNote）。 */
  onPromoteToNote?: (obj: ShiguangObject) => void | Promise<void>;
  /** 新建灵感（页头按钮）。 */
  onCreate?: () => void;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
  /** 打开 App 层元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
  /** 点击关联对象时跳转（可选）。 */
  onOpenObjectById?: (objectId: string) => void;
  /** 共享 relations store：详情页关联对象从 relations 读取。 */
  relations?: ObjectRelation[];
}

const VIEWS: readonly ObjectViewOption<IdeaViewId>[] = [
  { id: 'list', label: '列表', icon: Table2 },
  { id: 'table', label: '字段表', icon: ListIcon },
];

const FILTERS: ReadonlyArray<{ id: MaturityFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'spark', label: '火花' },
  { id: 'growing', label: '孵化中' },
  { id: 'ready', label: '可立项' },
  { id: 'archived', label: '已归档' },
];

const FILTER_STORAGE_KEY = 'shiguang_idea_filter';
const SORT_STORAGE_KEY = 'shiguang_idea_sort';

function readFilter(): MaturityFilter {
  if (typeof window === 'undefined') return 'all';
  const saved = window.localStorage.getItem(FILTER_STORAGE_KEY);
  return saved && (saved === 'all' || FILTERS.some((f) => f.id === saved))
    ? (saved as MaturityFilter)
    : 'all';
}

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
  onPromoteToNote,
  onCreate,
  onGoCapture,
  onOpenMetadata,
  onOpenObjectById,
  relations = [],
}: IdeaViewProps) {
  const { viewId, setViewId, animationKey } = useObjectView<IdeaViewId>(SPEC_URNS.IDEA, VIEWS);
  const [filter, setFilter] = useState<MaturityFilter>(readFilter);
  const [sort, setSort] = useState<SortKey>(readSort);
  const [searchQuery, setSearchQuery] = useState('');

  // 灵感专属命令处理（type: 新建灵感/推进；object: 推进成熟度/追加）。
  useEffect(() => registerIdeaScopeHandlers(), []);

  useEffect(() => {
    window.localStorage.setItem(FILTER_STORAGE_KEY, filter);
  }, [filter]);

  useEffect(() => {
    window.localStorage.setItem(SORT_STORAGE_KEY, sort);
  }, [sort]);

  const ideas = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.IDEA && !obj.deleted_at),
    [objects]
  );

  const counts = useMemo(() => {
    const base: Record<MaturityFilter, number> = {
      all: ideas.length,
      spark: 0,
      growing: 0,
      ready: 0,
      archived: 0,
    };
    for (const obj of ideas) {
      base[normalizeIdeaMaturity(obj.payload.status)] += 1;
    }
    return base;
  }, [ideas]);

  const filtered = useMemo(() => {
    const list = ideas.filter(
      (obj) => filter === 'all' || normalizeIdeaMaturity(obj.payload.status) === filter
    );
    // 页内搜索（P2-3）：标题 / 正文 / 触发场景 / 标签。
    return [
      ...filterByQuery(sortIdeasForFlow(list, sort), searchQuery, (obj) =>
        [
          String(obj.payload?.title ?? ''),
          String(obj.payload?.content ?? ''),
          String(obj.payload?.trigger_context ?? ''),
          ...(Array.isArray(obj.tags) ? obj.tags : []),
        ].join(' ')
      ),
    ];
  }, [ideas, filter, sort, searchQuery]);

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
        label: '成熟度',
        render: (obj) => (
          <StatusCell specUrn={SPEC_URNS.IDEA} status={normalizeIdeaMaturity(obj.payload.status)} />
        ),
      },
      {
        label: '标题',
        render: (obj) => (
          <span className="flex min-w-0 items-center gap-1.5">
            {isIdeaPinned(obj) && <Pin className="h-3 w-3 shrink-0 text-accent" aria-label="已置顶" />}
            <span className="min-w-0 truncate font-medium text-ink" title={ideaDisplayTitle(obj)}>
              {ideaDisplayTitle(obj)}
            </span>
          </span>
        ),
      },
      {
        label: '摘要',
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
        label: '触发场景',
        render: (obj) => {
          const ctx = typeof obj.payload?.trigger_context === 'string' ? obj.payload.trigger_context.trim() : '';
          return ctx ? <CategoryChip title={ctx}>{ctx}</CategoryChip> : <span className="text-ink-muted/50">—</span>;
        },
      },
      {
        label: '标签',
        render: (obj) => <TagChips tags={obj.tags ?? []} max={3} />, 
      },
      {
        label: '更新时间',
        render: (obj) => (
          <span className="whitespace-nowrap text-ink-muted tabular-nums text-[12px]">
            {formatShortTime(obj.updated_at)}
          </span>
        ),
      },
    ],
    []
  );

  const filterTabs = FILTERS.map((f) => ({ id: f.id, label: f.label, count: counts[f.id] }));

  const sortControl = (
    <SortSelect
      options={IDEA_SORT_OPTIONS}
      value={sort}
      onChange={setSort}
      ariaLabel="灵感排序方式"
      specUrn={SPEC_URNS.IDEA}
    />
  );

  const renderList = () => {
    if (filtered.length === 0) {
      return filter === 'all' ? (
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
                  className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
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
          title={`没有「${FILTERS.find((f) => f.id === filter)?.label ?? filter}」状态的灵感`}
          description="换个成熟度筛选看看。"
          action={
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="text-xs font-medium text-accent hover:underline"
            >
              查看全部灵感
            </button>
          }
        />
      );
    }

    /** 手机端紧凑卡片降级（<md，表格骨架自身不渲染）。 */
    const mobileCards = (
      <div className="space-y-2 md:hidden" data-idea-table-cards>
        {filtered.map((obj) => {
          const content = typeof obj.payload?.content === 'string' ? obj.payload.content.trim() : '';
          const ctx = typeof obj.payload?.trigger_context === 'string' ? obj.payload.trigger_context.trim() : '';
          return (
            <button
              key={obj.object_id}
              type="button"
              data-object-row={obj.object_id}
              onClick={() => onSelect(obj)}
              className="w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
            >
              <span className="flex items-center gap-2">
                <StatusCell specUrn={SPEC_URNS.IDEA} status={normalizeIdeaMaturity(obj.payload.status)} />
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                  {ideaDisplayTitle(obj)}
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">
                  {formatShortTime(obj.updated_at)}
                </span>
              </span>
              {content && (
                <span className="mt-1 block truncate text-[12px] text-ink-secondary">{content.slice(0, 80)}</span>
              )}
              {(ctx || obj.tags.length > 0) && (
                <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {ctx && <CategoryChip>{ctx}</CategoryChip>}
                  <TagChips tags={obj.tags ?? []} max={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>
    );

    return (
      <>
        {mobileCards}
        <ObjectTable
          name="idea"
          columns={ideaColumns}
          rows={filtered}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
          emptyText={filter === 'all' ? undefined : '没有匹配的灵感'}
        />
      </>
    );
  };

  return (
    <div className={DENSITY.sectionGap}>
      <ObjectPageHeader
        icon={Sparkles}
        title="灵感"
        descriptionTitle="轻量卡片流捕捉一闪而过的念头：火花 → 孵化中 → 可立项，写下来就走，随时推进成熟度。"
        views={
          !showDetail ? (
            <ViewSwitcher
              views={VIEWS}
              activeId={viewId}
              onChange={setViewId}
              ariaLabel="灵感视图切换"
              inline
            />
          ) : undefined
        }
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建灵感"
              title="新建灵感"
              className={DENSITY.button.primary}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建灵感</span>
            </button>
          ) : undefined
        }
      />

      {showDetail && selected ? (
        <IdeaDetailView
          obj={selected}
          objects={objects}
          relations={relations}
          onBack={onBack ?? (() => onSelect(selected))}
          onAdvanceIdea={onAdvanceIdea}
          onSetMaturity={onSetMaturity}
          onSaveField={onSaveField}
          onSaveTags={onSaveTags}
          onPromoteToNote={onPromoteToNote}
          onOpenMetadata={onOpenMetadata}
          onOpenObjectById={onOpenObjectById}
        />
      ) : (
        <>
          <UnderlineTabBar
            items={filterTabs}
            activeId={filter}
            onChange={(id) => setFilter(id as MaturityFilter)}
            ariaLabel="按成熟度筛选灵感"
            rightSlot={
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
              />
            }
          />
          <CountLine
            total={ideas.length}
            shown={filtered.length}
            unit="条灵感"
            onClearFilter={filter !== 'all' ? () => setFilter('all') : undefined}
            name="idea"
          />
          <div
            key={`${animationKey}::${filter}::${sort}`}
            className="sg-object-view-enter min-w-0"
          >
            {renderList()}
          </div>
        </>
      )}
    </div>
  );
}
