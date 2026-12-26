import { useEffect, useMemo, useState } from 'react';
import { LayoutGrid, Lightbulb, List as ListIcon, Plus, Sparkles } from 'lucide-react';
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
import { IdeaCard } from '../../components/idea/IdeaCard';
import { IdeaDetailView } from '../../components/idea/IdeaDetailView';
import { IdeaListRow } from '../../components/idea/IdeaListRow';
import {
  CountLine,
  EmptyState,
  HeaderStrip,
  SearchInput,
  SortSelect,
  ViewSwitcher,
} from '../../components/shared';
import { filterByQuery } from '../../components/shared/SearchInput';
import { useObjectView, type ObjectViewOption } from '../../design';
import { registerIdeaScopeHandlers } from './scopeHandler';
import {
  IDEA_COLUMN_OPTIONS,
  isIdeaPinned,
  readIdeaColumns,
  readIdeaCompact,
  saveIdeaColumns,
  saveIdeaCompact,
  sortIdeasForFlow,
  type IdeaColumnCount,
} from './ideaFlow';
import { TYPE_SCALE } from '../../utils/typography';

type IdeaViewId = 'cards' | 'list';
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
  { id: 'cards', label: '卡片流', icon: LayoutGrid },
  { id: 'list', label: '列表', icon: ListIcon },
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
 * 灵感对象视图（对标 Flomo 卡片流 + Bear 孵化标签/成熟度）:
 * - 卡片流（默认）：CSS columns 零依赖 masonry，content 为主角，触发场景 MetaChip、
 *   status StatusBadge、TagRow 标签、hover 快捷推进/归档。
 * - 列表：紧凑行（成熟度色点 + 标题/首行 + 时间）。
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
  const [columns, setColumns] = useState<IdeaColumnCount>(readIdeaColumns);
  const [compact, setCompact] = useState<boolean>(readIdeaCompact);

  // 灵感专属命令处理（type: 新建灵感/推进；object: 推进成熟度/追加）。
  useEffect(() => registerIdeaScopeHandlers(), []);

  useEffect(() => {
    window.localStorage.setItem(FILTER_STORAGE_KEY, filter);
  }, [filter]);

  useEffect(() => {
    window.localStorage.setItem(SORT_STORAGE_KEY, sort);
  }, [sort]);

  useEffect(() => {
    saveIdeaColumns(columns);
  }, [columns]);

  useEffect(() => {
    saveIdeaCompact(compact);
  }, [compact]);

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

  /** 置顶 / 取消置顶：payload.pinned_at（ISO/null，lww），走 human patch。 */
  const togglePin = (obj: ShiguangObject) => {
    if (!onSaveField) return;
    const next = isIdeaPinned(obj) ? null : new Date().toISOString();
    void onSaveField(obj, 'payload.pinned_at', next);
  };

  const filterTabs = FILTERS.map((f) => ({ id: f.id, label: f.label, count: counts[f.id] }));

  const flowControls = (
    <div className="flex items-center gap-2">
      <div
        role="group"
        aria-label="卡片流列数"
        className="inline-flex items-center rounded-md border border-line bg-surface p-0.5"
      >
        {IDEA_COLUMN_OPTIONS.map((count) => (
          <button
            key={count}
            type="button"
            aria-pressed={columns === count}
            aria-label={`${count} 列卡片流`}
            title={`${count} 列卡片流`}
            onClick={() => setColumns(count)}
            className={`h-6 w-6 rounded text-[11px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
              columns === count ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
            }`}
          >
            {count}
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-pressed={compact}
        aria-label={compact ? '关闭紧凑模式' : '开启紧凑模式'}
        onClick={() => setCompact((v) => !v)}
        title={compact ? '关闭紧凑模式' : '开启紧凑模式（更小的内边距与两行正文）'}
        className={`inline-flex items-center rounded-md border px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
          compact
            ? 'border-accent/50 bg-accent-soft text-accent'
            : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
        }`}
      >
        紧凑
      </button>
    </div>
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

  const renderList = () => {
    if (filtered.length === 0) {
      return filter === 'all' ? (
        <EmptyState
          icon={Lightbulb}
          title="还没有灵感"
          description="念头一闪而过时随手记下，AI 会帮你补全触发场景与下一步问题，火花也能慢慢孵化成项目。"
          action={
            <>
              {onCreate && (
                <button
                  type="button"
                  onClick={onCreate}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  新建灵感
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
      ) : (
        <EmptyState
          icon={Lightbulb}
          compact
          title={`没有「${FILTERS.find((f) => f.id === filter)?.label ?? filter}」状态的灵感`}
          description="换个成熟度筛选看看，或去卡片流里推进一条。"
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

    if (viewId === 'cards') {
      return (
        <div
          className={`gap-3 ${columns === 1 ? 'columns-1' : columns === 2 ? 'columns-2' : 'columns-3'}`}
          aria-label={`${columns} 列灵感卡片流${compact ? '，紧凑模式' : ''}`}
        >
          {filtered.map((obj) => (
            <IdeaCard
              key={obj.object_id}
              obj={obj}
              className="mb-3"
              compact={compact}
              pinned={isIdeaPinned(obj)}
              onPin={onSaveField ? togglePin : undefined}
              onSelect={onSelect}
              onAdvance={onAdvanceIdea || onSetMaturity ? advanceObj : undefined}
              onArchive={onSetMaturity ? (o) => onSetMaturity(o, 'archived') : undefined}
              onRestore={onSetMaturity ? (o) => onSetMaturity(o, 'spark') : undefined}
            />
          ))}
        </div>
      );
    }

    return (
      <div className="overflow-hidden rounded-lg border border-line bg-surface py-1">
        <div className="divide-y divide-line/60">
          {filtered.map((obj) => (
            <IdeaListRow key={obj.object_id} obj={obj} onSelect={onSelect} />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className={`flex items-center gap-2 ${TYPE_SCALE.pageTitle} text-ink`}>
            <Sparkles className={TYPE_SCALE.pageIcon} aria-hidden="true" />
            灵感
          </h2>
          <p className={TYPE_SCALE.pageDesc}>
            轻量卡片流捕捉一闪而过的念头：火花 → 孵化中 → 可立项，写下来就走，随时推进成熟度。
          </p>
        </div>
        {onCreate && (
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            新建灵感
          </button>
        )}
      </div>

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
          <HeaderStrip
            name="idea"
            stats={[
              { label: '全部灵感', value: ideas.length, hint: '随手写、慢慢孵化' },
              {
                label: '待孵化',
                value: counts.spark,
                hint: counts.spark > 0 ? '火花还没推进' : '没有待孵化',
                tone: counts.spark > 0 ? 'accent' : 'default',
              },
              { label: '可立项', value: counts.ready, hint: '可以拆成任务' },
            ]}
          />
          <ViewSwitcher
            views={VIEWS}
            activeId={viewId}
            onChange={setViewId}
            ariaLabel="灵感视图切换"
          />
          <UnderlineTabBar
            items={filterTabs}
            activeId={filter}
            onChange={(id) => setFilter(id as MaturityFilter)}
            ariaLabel="按成熟度筛选灵感"
            rightSlot={
              <div className="flex items-center gap-3">
                <SearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  ariaLabel="在灵感中搜索"
                  name="idea"
                  resultAnnouncement={`灵感：${filtered.length} 条`}
                  onClear={() => setSearchQuery('')}
                />
                {viewId === 'cards' && flowControls}
                {sortControl}
              </div>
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
