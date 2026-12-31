import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  Image as ImageIcon,
  X,
  CheckSquare,
  CalendarDays,
  FileText,
  Sparkles,
  Cpu,
  Bookmark,
  Layers,
  Users,
  Wallet,
  SlidersHorizontal,
  Check,
  ChevronRight,
} from 'lucide-react';
import { SPEC_URNS, getSearchFieldLabel, isSelfContact, type BlobRecord, type ObjectRelation, type SearchDoc, type SearchResult, type SemanticRetriever, type ShiguangObject ,
  normalizeTodoPriority,
} from '@shiguang/core';
import { ContactAvatar } from '../components/shared/ContactAvatar';
import { MobileSheet } from '../components/shared/MobileSheet';
import { splitHighlightSegments } from '../utils/searchHighlight';
import { SEARCH_DEBOUNCE_MS, createLatestOnly, debounce } from '../utils/searchQuery';
import { loadSearchHistory } from '../utils/searchHistory';
import { SEMANTIC_CANDIDATE_CAP, fuseSearchResults, semanticRecall } from '../utils/semanticRecall';
import {
  searchHybrid,
  serverHybridSearchAvailable,
  type SemanticSearchMeta,
} from '../services/hybridSearch';
import { extractSuggestedQueries, pickRecommendedDocs } from '../utils/searchRecommend';
import { getRovingTabIndex, rovingTabIndex } from '../utils/rovingTabs';
import {
  BILL_STATUS_LABELS,
  CONTACT_STATUS_LABELS,
  EVENT_STATUS_LABELS,
  MEDIA_KIND_LABELS,
  MATURITY_LABELS,
  NOTE_STATUS_LABELS,
  PRIORITY_LABELS,
  TASK_STATE_LABELS,
  TODO_STATUS_LABELS,
  formatMonthDay,
  formatShortTime,
  getSpecLabel,
} from '../utils/format';

interface SearchViewProps {
  searchDocs: SearchDoc[];
  objectsById: Record<string, ShiguangObject>;
  relations?: ObjectRelation[];
  blobsById: Record<string, BlobRecord>;
  initialQuery?: string;
  /** Controlled query shared with the search-scoped bottom composer. */
  query?: string;
  onQueryChange?: (value: string) => void;
  /** Whether this view is currently visible (keep-alive panes stay mounted). */
  active?: boolean;
  /**
   * Lexical query executed against the bigram inverted index in the
   * repository (ADR-003 §3.1/§3.2): tokenized AND-intersect + field-weight
   * scoring; results arrive score desc, then updated_at desc.
   */
  onQuery: (term: string, options?: { includeHistory?: boolean }) => Promise<SearchResult[]>;
  /** Optional semantic recall channel (default off; opt-in in Settings). */
  semantic?: { enabled: boolean; retriever: SemanticRetriever };
  /** Reports lexical query latency (ms) for the Settings perf readout. */
  onQueryMeasured?: (ms: number) => void;
  onSelectObject: (obj: ShiguangObject) => void;
  onRebuildIndex: () => Promise<number>;
}

const KNOWN_SPEC_SET = new Set<string>(Object.values(SPEC_URNS));

const FILTER_TABS = [
  { id: 'all', label: '全部' },
  { id: SPEC_URNS.TODO, label: '待办' },
  { id: SPEC_URNS.NOTE, label: '笔记' },
  { id: SPEC_URNS.MEDIA, label: '视觉' },
  { id: SPEC_URNS.IDEA, label: '灵感' },
  { id: SPEC_URNS.TASK, label: '任务' },
  { id: SPEC_URNS.CLIP, label: '剪藏' },
  { id: SPEC_URNS.BILL, label: '账单' },
  { id: SPEC_URNS.EVENT, label: '日程' },
  { id: SPEC_URNS.CONTACT, label: '联系人' },
  { id: 'unknown', label: '扩展' },
];

function getSpecIcon(specUrn: string) {
  if (specUrn === SPEC_URNS.TODO) return CheckSquare;
  if (specUrn === SPEC_URNS.NOTE) return FileText;
  if (specUrn === SPEC_URNS.MEDIA) return ImageIcon;
  if (specUrn === SPEC_URNS.IDEA) return Sparkles;
  if (specUrn === SPEC_URNS.TASK) return Cpu;
  if (specUrn === SPEC_URNS.CLIP) return Bookmark;
  if (specUrn === SPEC_URNS.BILL) return Wallet;
  if (specUrn === SPEC_URNS.EVENT) return CalendarDays;
  if (specUrn === SPEC_URNS.CONTACT) return Users;
  return Layers;
}

function statusFacetLabel(specUrn: string, rawValue: string): string {
  switch (specUrn) {
    case SPEC_URNS.TODO:
      return TODO_STATUS_LABELS[rawValue] ?? rawValue;
    case SPEC_URNS.NOTE:
      return NOTE_STATUS_LABELS[rawValue] ?? rawValue;
    case SPEC_URNS.IDEA:
      return `成熟度 ${MATURITY_LABELS[rawValue] ?? rawValue}`;
    case SPEC_URNS.TASK:
      return TASK_STATE_LABELS[rawValue] ?? rawValue;
    case SPEC_URNS.BILL:
      return BILL_STATUS_LABELS[rawValue] ?? rawValue;
    case SPEC_URNS.EVENT:
      return EVENT_STATUS_LABELS[rawValue] ?? rawValue;
    case SPEC_URNS.CONTACT:
      return CONTACT_STATUS_LABELS[rawValue] ?? rawValue;
    default:
      return rawValue;
  }
}

/**
 * 日期筛选面（P2-7 ①）：统一走 `Intl.DateTimeFormat`（`formatMonthDay`），
 * 与 `formatShortTime` 同一口径，不再手写 padStart 拼接。
 * `YYYY-MM-DD` 纯日期串按原样取月日（不经过时区换算，避免东八区回退一天）。
 */
function formatFacetDate(rawValue: string): string | null {
  const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawValue);
  if (plainDate) return `${plainDate[2]}-${plainDate[3]}`;
  const date = new Date(rawValue);
  return Number.isNaN(date.getTime()) ? null : formatMonthDay(date);
}

function formatFacet(specUrn: string, key: string, rawValue: string): string | null {
  if (key === 'spec') return null;
  if (key === 'status') return statusFacetLabel(specUrn, rawValue);
  if (key === 'priority') { const p = normalizeTodoPriority(rawValue); return p === 'medium' ? null : `优先级${PRIORITY_LABELS[p] ?? p}`; }
  if (key === 'media_kind') return MEDIA_KIND_LABELS[rawValue] ?? rawValue;
  if (key === 'permission_scope') return `权限 ${rawValue}`;
  if (key === 'all_day') return rawValue === 'true' ? '全天' : null;
  if (key === 'start_at') {
    const day = formatFacetDate(rawValue);
    return day ? `开始 ${day}` : `开始 ${rawValue}`;
  }
  if (key === 'birthday') return `生日 ${rawValue.slice(5)}`;
  if (key === 'due_at') {
    const prefix = specUrn === SPEC_URNS.BILL ? '扣款' : '截止';
    const day = formatFacetDate(rawValue);
    return `${prefix} ${day ?? rawValue}`;
  }
  return rawValue;
}

/** 联系人头像 blob（payload.avatar_ref → blobsById）；无上传时 ContactAvatar 自走文字头像。 */
function contactAvatarBlob(
  obj: ShiguangObject | undefined,
  blobsById: Record<string, BlobRecord>
): BlobRecord | null {
  const ref = typeof obj?.payload?.avatar_ref === 'string' ? obj.payload.avatar_ref : '';
  if (!ref) return null;
  return blobsById[ref] ?? null;
}

function HighlightText({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => splitHighlightSegments(text, query), [text, query]);
  return (
    <>
      {segments.map((seg, i) =>
        seg.match ? (
          <mark
            key={i}
            className="rounded-sm bg-accent-soft px-0.5 text-accent font-medium"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={i}>{seg.text}</React.Fragment>
        )
      )}
    </>
  );
}

export function SearchView({
  searchDocs,
  objectsById,
  relations = [],
  blobsById,
  initialQuery = '',
  active = true,
  query: queryProp,
  onQueryChange,
  onQuery,
  semantic,
  onQueryMeasured,
  onSelectObject,
  onRebuildIndex,
}: SearchViewProps) {
  const [internalQuery, setInternalQuery] = useState(initialQuery);
  const query = queryProp ?? internalQuery;
  const setQuery = onQueryChange ?? setInternalQuery;
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [historyOnlyCount, setHistoryOnlyCount] = useState(0);
  /** 查询失败（P0-11）：与「确实没结果」分开，并给出重试入口。 */
  const [queryError, setQueryError] = useState<string | null>(null);
  /** 重试计数：+1 触发同一防抖查询重新执行。 */
  const [retryNonce, setRetryNonce] = useState(0);
  const [visibleCount, setVisibleCount] = useState(50);
  const [specFilter, setSpecFilter] = useState<string>('all');
  const [includeHistory, setIncludeHistory] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  /** 服务端混合（关键词 + 语义）检索元信息：用于显示降级 / 混合提示。 */
  const [hybridInfo, setHybridInfo] = useState<{
    degraded: boolean;
    semantic: SemanticSearchMeta;
  } | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildNote, setRebuildNote] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  // Keep the latest doc list for semantic candidate ids without re-querying on
  // every unrelated object patch (slice refresh changes `searchDocs` identity).
  const searchDocsRef = useRef(searchDocs);
  searchDocsRef.current = searchDocs;

  // ADR-003 §3.3: input debounce (180–250ms window) + stale-result guard.
  // specFilter switches stay immediate: they only re-filter the current
  // results client-side, so no debounce is involved.
  const scheduleQuery = useMemo(
    () => debounce((value: string) => setDebouncedQuery(value), SEARCH_DEBOUNCE_MS),
    []
  );
  const runQuery = useMemo(() => createLatestOnly(), []);

  useEffect(() => () => scheduleQuery.cancel(), [scheduleQuery]);

  // External query updates (e.g. search-scoped bottom composer) jump straight
  // to the debounced value; local typing keeps the 200ms trailing debounce.
  const lastEmittedQueryRef = useRef(query);
  useEffect(() => {
    if (queryProp === undefined || queryProp === lastEmittedQueryRef.current) return;
    lastEmittedQueryRef.current = queryProp;
    scheduleQuery.cancel();
    setDebouncedQuery(queryProp);
  }, [queryProp, scheduleQuery]);

  const handleQueryInput = (value: string) => {
    if (queryProp !== undefined) lastEmittedQueryRef.current = value;
    setQuery(value);
    scheduleQuery(value);
  };

  useEffect(() => {
    if (!active) return;
    const trimmed = debouncedQuery.trim();
    if (!trimmed) {
      setResults([]);
      setHistoryOnlyCount(0);
      setQueryError(null);
      setHybridInfo(null);
      return;
    }
    setQueryError(null);
    const useServerHybrid = serverHybridSearchAvailable();
    const semanticEnabled = semantic?.enabled ?? false;
    const retriever = semantic?.retriever;
    const docs = searchDocsRef.current;
    const docsById = new Map(docs.map((doc) => [doc.object_id, doc]));
    const candidateIds = docs.slice(0, SEMANTIC_CANDIDATE_CAP).map((doc) => doc.object_id);

    /** 词法路径：本地仓储查询 + 可选的浏览器端语义召回（IndexedDB 逃生阀）。 */
    const lexicalPath = async (): Promise<{ main: SearchResult[]; withHistory: SearchResult[] | null }> => {
      const [main, withHistory] = await Promise.all([
        onQuery(trimmed, { includeHistory }),
        includeHistory
          ? Promise.resolve<SearchResult[] | null>(null)
          : onQuery(trimmed, { includeHistory: true }),
      ]);
      if (semanticEnabled && retriever) {
        try {
          const semanticHits = await semanticRecall(trimmed, candidateIds, docsById, retriever);
          return { main: fuseSearchResults(main, semanticHits, true), withHistory };
        } catch {
          // semantic failures are silent; lexical results stay intact
          return { main, withHistory };
        }
      }
      return { main, withHistory };
    };

    (async () => {
      try {
        const payload = await runQuery(async () => {
          const t0 = performance.now();
          if (useServerHybrid) {
            try {
              const [mainRes, historyRes] = await Promise.all([
                searchHybrid(trimmed, { includeHistory }),
                includeHistory
                  ? Promise.resolve(null)
                  : searchHybrid(trimmed, { includeHistory: true }),
              ]);
              onQueryMeasured?.(performance.now() - t0);
              return {
                main: mainRes.results,
                withHistory: historyRes ? historyRes.results : null,
                info: { degraded: mainRes.degraded, semantic: mainRes.semantic },
              };
            } catch {
              // 服务端混合检索不可用（网络 / 未启动）→ 静默退回词法查询
            }
          }
          const legacy = await lexicalPath();
          onQueryMeasured?.(performance.now() - t0);
          return { ...legacy, info: null };
        });
        if (!payload) return; // stale — a newer query superseded this one
        setResults(payload.main);
        setHistoryOnlyCount(
          payload.withHistory ? Math.max(0, payload.withHistory.length - payload.main.length) : 0
        );
        setHybridInfo(payload.info);
        setQueryError(null);
      } catch (err) {
        // 失败不静默（P0-11）：清空结果但保留「搜索失败」状态与重试入口。
        setResults([]);
        setHistoryOnlyCount(0);
        setHybridInfo(null);
        setQueryError(err instanceof Error ? err.message : '搜索服务暂时不可用。');
      }
    })();
  }, [active, debouncedQuery, includeHistory, onQuery, onQueryMeasured, runQuery, semantic?.enabled, semantic?.retriever, retryNonce]);

  useEffect(() => {
    setVisibleCount(50);
  }, [results, specFilter, includeHistory]);

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  const hasQuery = query.trim().length > 0;

  const tabCounts = useMemo(() => {
    const counts: Record<string, number> = { all: results.length, unknown: 0 };
    for (const doc of results) {
      if (!KNOWN_SPEC_SET.has(doc.spec_urn)) {
        counts.unknown = (counts.unknown ?? 0) + 1;
      } else {
        counts[doc.spec_urn] = (counts[doc.spec_urn] ?? 0) + 1;
      }
    }
    return counts;
  }, [results]);

  const filtered = useMemo(() => {
    if (specFilter === 'all') return results;
    if (specFilter === 'unknown') {
      return results.filter((doc) => !KNOWN_SPEC_SET.has(doc.spec_urn));
    }
    return results.filter((doc) => doc.spec_urn === specFilter);
  }, [results, specFilter]);

  const recommendedDocs = useMemo(
    () => pickRecommendedDocs(searchDocs, specFilter, 6),
    [searchDocs, specFilter]
  );

  const suggestedQueries = useMemo(
    () => Array.from(new Set([...loadSearchHistory(), ...extractSuggestedQueries(searchDocs, 5)])).slice(0, 5),
    [searchDocs]
  );

  const handleRebuild = async () => {
    setRebuilding(true);
    setRebuildNote(null);
    try {
      const count = await onRebuildIndex();
      setRebuildNote(`已重建 ${count} 条索引`);
    } finally {
      setRebuilding(false);
    }
  };

  return (
    /* 检索页是 main 级整页滚动 + search 作用域 composer fixed bottom-3：
       底部留出 composer 的高度（pb-32 = 128px），否则滑到底时最后一条结果会被
       输入的固定面板遮住。 */
    <div className="mx-auto max-w-4xl space-y-1.5 pb-16 sm:space-y-3 md:pb-32">
      {/* Apple HIG Search fields：搜索作为独立标签页入口，字段置顶、默认宽范围、边输边搜。
         界面稳定锚点（owner 反馈：输入时页面不动，开始检索时检索框跳到最顶部）：
         标题 / 输入框 / 类型筛选条永远同址渲染（不再随 hasQuery 挂载卸载），
         空态与结果态仅在输入框下方切换内容区，且共用同一宽度容器，消除视觉跳动。 */}
      <section className="mx-auto max-w-2xl space-y-2 sm:space-y-4">
        <h1
          data-mobile-page-title
          className="sg-large-title font-display text-hero font-semibold text-ink md:text-center"
        >
          检索全部拾光
        </h1>

        <div className="flex items-center gap-2">
          <div className="sg-search-field relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 h-4 w-4 shrink-0 text-ink-muted"
              aria-hidden="true"
            />
            <label htmlFor="unified-search-input" className="sr-only">
              搜索全部记录
            </label>
            <input
              ref={searchInputRef}
              id="unified-search-input"
              type="search"
              value={query}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (query) {
                    handleQueryInput('');
                  } else {
                    e.currentTarget.blur();
                  }
                }
              }}
              onChange={(e) => handleQueryInput(e.target.value)}
              placeholder="搜索笔记、待办、视觉或剪藏…"
              className="h-full w-full min-w-0 bg-transparent pl-10 pr-10 text-body text-ink placeholder:text-ink-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                aria-label="清空搜索词"
                onClick={() => {
                  handleQueryInput('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:right-1 sm:h-[var(--control-height-md)] sm:w-[var(--control-height-md)]"
              >
                <span className="sg-search-clear" aria-hidden="true">
                  <X className="h-2.5 w-2.5" />
                </span>
              </button>
            ) : (
              !inputFocused && (
                <kbd
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 items-center justify-center rounded border border-line bg-surface/80 px-1.5 text-meta tabular-nums text-ink-muted sm:inline-flex"
                >
                  /
                </kbd>
              )
            )}
          </div>
          {/* HIG iOS：聚焦时显示 Cancel，清空查询并退出搜索态。 */}
          {(inputFocused || query) && (
            <button
              type="button"
              onClick={() => {
                handleQueryInput('');
                searchInputRef.current?.blur();
              }}
              className="inline-flex h-11 shrink-0 items-center rounded-lg px-2 text-label font-medium text-accent hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:hidden"
            >
              取消
            </button>
          )}
        </div>

        {/* Apple HIG Scope bar（桌面）：默认全部（宽范围），可横向滚动细分类型。
           常驻展示（空态用于筛选推荐内容，结果态显示各类型命中数）。
           手机（<md）：类型筛选收进底部 Sheet，默认只留一个筛选按钮，减少首屏控件。 */}
        <div className="flex flex-col items-center gap-2.5 pt-0.5">
          <button
            type="button"
            data-search-filter-trigger
            onClick={() => setFilterSheetOpen(true)}
            className="inline-flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 text-title font-medium text-ink transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 md:hidden"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-ink-muted" aria-hidden="true" />
              {specFilter === 'all'
                ? '全部类型'
                : FILTER_TABS.find((t) => t.id === specFilter)?.label ?? '全部类型'}
              {hasQuery && specFilter !== 'all' && (
                <span className="text-meta tabular-nums text-ink-muted">
                  {tabCounts[specFilter] ?? 0}
                </span>
              )}
            </span>
            <span className="text-label text-accent">筛选</span>
          </button>
          <div
            role="tablist"
            aria-label="按类型筛选"
            className="sg-h-scroll hidden max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-surface-muted/80 p-0.5 no-scrollbar md:flex"
          >
            {FILTER_TABS.map((tab, index) => {
              const active = specFilter === tab.id;
              const count = tabCounts[tab.id] ?? 0;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={rovingTabIndex(active)}
                  data-search-filter-tab={tab.id}
                  onClick={() => setSpecFilter(tab.id)}
                  onKeyDown={(e) => {
                    const next = getRovingTabIndex(index, e, FILTER_TABS.length);
                    if (next === null) return;
                    e.preventDefault();
                    setSpecFilter(FILTER_TABS[next]!.id);
                    tabRefs.current[next]?.focus();
                  }}
                  className={`inline-flex h-11 sm:h-[var(--control-height-md)] items-center justify-center rounded-md px-2.5 text-body font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    active
                      ? 'bg-surface text-ink shadow-[0_1px_3px_rgba(0,0,0,0.10),0_1px_1px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_3px_rgba(0,0,0,0.45)]'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                  {hasQuery && count > 0 && (
                    <span className="ml-1 opacity-70">{count}</span>
                  )}
                </button>
              );
            })}
          </div>

          {!hasQuery && suggestedQueries.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-meta text-ink-muted">
              <span>常搜：</span>
              {suggestedQueries.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    handleQueryInput(term);
                    searchInputRef.current?.focus();
                  }}
                  className="inline-flex h-11 min-w-11 sm:min-w-0 sm:h-[var(--control-height-md)] items-center justify-center px-2 sm:px-0 text-label text-ink-secondary hover:text-accent transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded"
                >
                  {term}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 内容区：空态（推荐）/ 结果态 / 查询错误共用同一宽度锚点（max-w-3xl 居中）。 */}
      {!hasQuery ? (
        <section className="mx-auto max-w-3xl space-y-2.5 sm:space-y-3">
          <div className="flex items-center justify-between gap-4 border-b border-line pb-2">
            <div className="flex items-center gap-2.5">
              <h2 className="text-title font-semibold text-ink">
                {specFilter === 'all'
                  ? '推荐内容'
                  : `推荐${FILTER_TABS.find((t) => t.id === specFilter)?.label ?? '内容'}`}
              </h2>
              <span className="text-meta text-ink-muted tabular-nums">
                {recommendedDocs.length} 项
              </span>
            </div>

            <div className="flex items-center gap-3 text-meta">
              {rebuildNote && (
                <span className="text-accent" role="status">
                  {rebuildNote}
                </span>
              )}
              <button
                type="button"
                disabled={rebuilding}
                onClick={handleRebuild}
                className="inline-flex min-h-6 items-center gap-1 text-ink-muted hover:text-ink disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${rebuilding ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{rebuilding ? '重建中' : '重建索引'}</span>
              </button>
            </div>
          </div>

          {recommendedDocs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong bg-surface py-6 sm:py-10 px-6 text-center space-y-1.5">
              <p className="text-title font-medium text-ink">该分类下暂无推荐内容</p>
              <button
                type="button"
                onClick={() => setSpecFilter('all')}
                className="text-label text-accent hover:underline"
              >
                查看全部推荐
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3.5 lg:grid-cols-3">
              {recommendedDocs.map((doc) => {
                const obj = objectsById[doc.object_id];
                const firstThumb = doc.media_refs?.[0] ? blobsById[doc.media_refs[0]] : undefined;
                const hasImage = Boolean(
                  firstThumb?.data_url && firstThumb.mime_type.startsWith('image/')
                );
                const SpecIcon = getSpecIcon(doc.spec_urn);
                const isContact = doc.spec_urn === SPEC_URNS.CONTACT;

                return (
                  <button
                    key={doc.object_id}
                    type="button"
                    onClick={() => obj && onSelectObject(obj)}
                    className="group flex w-full items-start gap-2 rounded-xl border border-line bg-surface p-2 text-left transition-colors hover:border-accent/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 md:flex-col md:items-stretch md:justify-between md:gap-2.5 md:p-4"
                  >
                    {hasImage && firstThumb?.data_url ? (
                      <img
                        src={firstThumb.data_url}
                        alt={doc.title}
                        width={640}
                        height={112}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="hidden h-28 w-full rounded-lg border border-line bg-surface-muted object-cover md:block"
                      />
                    ) : null}
                    <div className="min-w-0 flex-1 space-y-1 md:space-y-2.5">
                      <div
                        className={`flex items-center justify-between gap-2 ${
                          hasImage && firstThumb?.data_url ? 'md:hidden' : ''
                        }`}
                      >
                        {isContact ? (
                          <ContactAvatar
                            name={doc.title}
                            blob={contactAvatarBlob(obj, blobsById)}
                            size="md"
                            isSelf={isSelfContact(obj)}
                          />
                        ) : (
                          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                            <SpecIcon className="h-4 w-4" aria-hidden="true" />
                          </span>
                        )}
                        <span className="text-meta text-ink-muted tabular-nums whitespace-nowrap">
                          <span className="md:hidden">
                            {getSpecLabel(doc.spec_urn)} · {formatShortTime(doc.updated_at)}
                          </span>
                          <span className="hidden md:inline">{formatShortTime(doc.updated_at)}</span>
                        </span>
                      </div>

                      <div className="min-w-0 space-y-1">
                        <h3 className="text-title font-semibold text-ink transition-colors group-hover:text-accent line-clamp-1">
                          {doc.title}
                        </h3>
                        {doc.body && (
                          <p className="text-meta text-ink-secondary line-clamp-1 md:line-clamp-2">
                            {doc.body.replace(/^[#>*`\-\s]+/gm, ' ').replace(/\s+/g, ' ').trim()}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="hidden items-center justify-between gap-2 border-t border-line/60 pt-1 text-meta text-ink-muted tabular-nums md:flex">
                      <span className="truncate font-medium text-ink-secondary">
                        {getSpecLabel(doc.spec_urn)}
                        {doc.tags[0] ? ` · ${doc.tags[0]}` : ''}
                      </span>
                      {hasImage && firstThumb?.data_url && (
                        <span className="shrink-0 whitespace-nowrap">
                          {formatShortTime(doc.updated_at)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* Active Query Results Stream */
        <section className="mx-auto max-w-3xl space-y-3">
          {/* 结果态头部与空态「推荐内容」头部同高同序：左侧标题 + 计数，右侧操作；
              类型筛选已上提为常驻 scope bar（不再在结果态另起一条 tab 栏）。 */}
          <div className="flex items-center justify-between gap-4 border-b border-line pb-2">
            <div className="flex items-center gap-2.5">
              <h2 className="text-title font-semibold text-ink">检索结果</h2>
              <span className="text-meta text-ink-muted tabular-nums">
                {filtered.length} 条结果
              </span>
            </div>
            <div className="flex items-center gap-3 text-meta text-ink-muted tabular-nums whitespace-nowrap">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeHistory}
                  onChange={(e) => setIncludeHistory(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--sg-accent)]"
                />
                <span>含历史输入</span>
              </label>
            </div>
          </div>

          {historyOnlyCount > 0 && !includeHistory && (
            <p className="text-meta text-ink-muted">
              另有 {historyOnlyCount} 条命中来自已改写的原始输入。
              <button
                type="button"
                onClick={() => setIncludeHistory(true)}
                className="ml-1 font-medium text-accent hover:underline"
              >
                显示历史输入
              </button>
            </p>
          )}

          {/* 混合检索（需求 8）：语义可用时低调标注；向量服务不可用时明确提示已降级。 */}
          {hybridInfo && hybridInfo.degraded && (
            <p className="text-meta text-ink-muted" role="status" data-search-semantic-degraded>
              语义召回暂不可用（{hybridInfo.semantic.reason || '向量服务不可达'}），已自动退回关键词检索。
            </p>
          )}
          {hybridInfo && !hybridInfo.degraded && hybridInfo.semantic.status === 'ok' && (
            <p className="text-meta text-ink-muted" data-search-hybrid-mode>
              关键词 + 语义混合检索
              {typeof hybridInfo.semantic.candidates === 'number'
                ? ` · 语义命中 ${hybridInfo.semantic.candidates} 条`
                : ''}
            </p>
          )}

          {queryError ? (
            /* 失败与空结果分离（P0-11）：断网时明确说「搜索失败」并给重试，而不是「未找到」。 */
            <div
              role="alert"
              data-search-error
              className="py-6 sm:py-10 px-4 text-center space-y-1.5"
            >
              <p className="text-title font-medium text-ink">搜索失败</p>
              <p className="text-body text-ink-muted">
                查询没有完成，可能是本地服务暂时不可用。{queryError ? `（${queryError}）` : ''}
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  data-search-retry
                  onClick={() => setRetryNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent-solid px-3.5 py-2 text-label font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  重试搜索
                </button>
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-6 sm:py-10 px-4 text-center space-y-1.5">
              <p className="text-title font-medium text-ink">未找到与「{query}」匹配的记录</p>
              <p className="text-meta text-ink-muted">
                换一组关键词或切换类型。
              </p>
              <div className="pt-1 flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={() => {
                    handleQueryInput('');
                    searchInputRef.current?.focus();
                  }}
                  className="text-label font-medium text-accent hover:underline"
                >
                  清空搜索词
                </button>
                {specFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSpecFilter('all')}
                    className="text-label font-medium text-ink-secondary hover:text-ink hover:underline"
                  >
                    查看全部类型
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {filtered.slice(0, visibleCount).map((doc) => {
                const obj = objectsById[doc.object_id];
                const firstThumb = doc.media_refs?.[0] ? blobsById[doc.media_refs[0]] : undefined;
                const facetLabels = Object.entries(doc.facets ?? {})
                  .map(([k, v]) => formatFacet(doc.spec_urn, k, v))
                  .filter((x): x is string => Boolean(x));
                const outgoingRefs = relations.filter(
                  (r) => r.kind === 'references' && r.src_id === doc.object_id && r.dst_id.startsWith('obj_')
                );
                const incomingRefs = relations.filter(
                  (r) => r.kind === 'references' && r.dst_id === doc.object_id && r.src_id.startsWith('obj_')
                );
                const refTitle = (id: string) => {
                  const title = objectsById[id]?.payload?.title;
                  return typeof title === 'string' && title.trim() ? title.trim() : id;
                };
                const isContactHit = doc.spec_urn === SPEC_URNS.CONTACT;

                return (
                  <div
                    key={doc.object_id}
                    role="group"
                    data-search-result={doc.object_id}
                    aria-label={`搜索结果：${doc.title}`}
                    className="group -mx-3 flex w-full items-start gap-2 rounded-lg px-3 py-2 transition-colors hover:bg-surface sm:-mx-4 sm:px-4 sm:py-3"
                  >
                    {/* 联系人命中行与联系人列表/卡片同源：有头像渲染 blob，无上传走文字头像。 */}
                    {isContactHit && (
                      <span className="shrink-0 pt-0.5" data-search-result-avatar={doc.object_id}>
                        <ContactAvatar
                          name={doc.title}
                          blob={contactAvatarBlob(obj, blobsById)}
                          size="md"
                          isSelf={isSelfContact(obj)}
                        />
                      </span>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-ink-muted tabular-nums">
                        <span className="font-medium text-ink-secondary">
                          {getSpecLabel(doc.spec_urn)}
                        </span>
                        <span className="hidden md:contents">
                          {facetLabels.map((label, i) => (
                            <React.Fragment key={`${label}-${i}`}>
                              <span aria-hidden="true">·</span>
                              <span>{label}</span>
                            </React.Fragment>
                          ))}
                          <span aria-hidden="true">·</span>
                        </span>
                        <span>{formatShortTime(doc.updated_at)}</span>
                        {doc.matched_fields?.length > 0 && (
                          <span className="ml-1 hidden items-center gap-1 text-label text-accent md:inline-flex">
                            命中：
                            {doc.matched_fields
                              .slice(0, 3)
                              .map((field) => getSearchFieldLabel(field))
                              .join(' / ')}
                            {doc.matched_fields.length > 3 ? ' …' : ''}
                          </span>
                        )}
                        {(doc.match_source === 'semantic' || doc.match_source === 'hybrid') && (
                          <span className="ml-1 hidden items-center gap-1 text-label text-accent md:inline-flex">
                            语义
                            {typeof doc.semantic_similarity === 'number'
                              ? ` ${doc.semantic_similarity.toFixed(2)}`
                              : ''}
                          </span>
                        )}
                      </div>

                      <h3 className="text-title font-semibold text-ink group-hover:text-accent transition-colors">
                        <HighlightText text={doc.title} query={query} />
                      </h3>

                      {doc.body && (
                        <p className="text-body text-ink-secondary line-clamp-1 md:line-clamp-2">
                          <HighlightText text={doc.body.replace(/\s+/g, ' ')} query={query} />
                        </p>
                      )}

                      {includeHistory &&
                        (doc.history_text ?? []).some((text) =>
                          text.toLowerCase().includes(query.trim().toLowerCase())
                        ) && (
                          <p className="rounded bg-surface-muted px-2 py-1 text-meta text-ink-muted line-clamp-2">
                            历史输入：
                            {doc.history_text
                              ?.find((text) =>
                                text.toLowerCase().includes(query.trim().toLowerCase())
                              )}
                          </p>
                        )}

                      {doc.tags.length > 0 && (
                        <p className="hidden pt-0.5 text-meta text-ink-muted md:block">
                          <HighlightText text={doc.tags.join(' · ')} query={query} />
                        </p>
                      )}

                      {(outgoingRefs.length > 0 || incomingRefs.length > 0) && (
                        <p className="hidden flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-meta text-ink-muted md:flex">
                          {outgoingRefs.length > 0 && (
                            <span>
                              引用了：
                              {outgoingRefs.slice(0, 2).map((r, i) => (
                                <React.Fragment key={`out-${i}`}>
                                  {i > 0 ? '、' : ''}
                                  <button
                                    type="button"
                                    data-search-result-ref={r.dst_id}
                                    aria-label={`打开引用对象 ${refTitle(r.dst_id)}`}
                                    onClick={() => {
                                      const target = objectsById[r.dst_id];
                                      if (target) onSelectObject(target);
                                    }}
                                    className="rounded text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                                  >
                                    {refTitle(r.dst_id)}
                                  </button>
                                </React.Fragment>
                              ))}
                              {outgoingRefs.length > 2 ? ` 等 ${outgoingRefs.length}` : ''}
                            </span>
                          )}
                          {incomingRefs.length > 0 && (
                            <span>
                              被引用：
                              {incomingRefs.slice(0, 2).map((r, i) => (
                                <React.Fragment key={`in-${i}`}>
                                  {i > 0 ? '、' : ''}
                                  <button
                                    type="button"
                                    data-search-result-ref={r.src_id}
                                    aria-label={`打开引用对象 ${refTitle(r.src_id)}`}
                                    onClick={() => {
                                      const target = objectsById[r.src_id];
                                      if (target) onSelectObject(target);
                                    }}
                                    className="rounded text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                                  >
                                    {refTitle(r.src_id)}
                                  </button>
                                </React.Fragment>
                              ))}
                              {incomingRefs.length > 2 ? ` 等 ${incomingRefs.length}` : ''}
                            </span>
                          )}
                        </p>
                      )}
                    </div>

                    {doc.media_refs?.length > 0 && (
                      <div className="hidden shrink-0 pt-0.5 md:block">
                        {firstThumb?.data_url && firstThumb.mime_type.startsWith('image/') ? (
                          <img
                            src={firstThumb.data_url}
                            alt={doc.title}
                            width={64}
                            height={64}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-lg object-cover border border-line"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-lg border border-line bg-surface-muted flex items-center justify-center text-ink-muted">
                            <ImageIcon className="w-4 h-4" aria-hidden="true" />
                          </div>
                        )}
                      </div>
                    )}

                    {/* 打开对象：整行唯一的导航按钮（P0-10，消除 button 嵌 button）。 */}
                    <button
                      type="button"
                      data-search-result-open={doc.object_id}
                      aria-label={`打开对象 ${doc.title}`}
                      onClick={() => obj && onSelectObject(obj)}
                      className="inline-flex shrink-0 items-center justify-center self-center rounded-md border border-line p-2 text-label font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 md:px-2.5 md:py-1.5"
                    >
                      <span className="hidden md:inline">打开</span>
                      <ChevronRight className="h-4 w-4 md:hidden" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {filtered.length > visibleCount && (
            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + 50)}
                className="rounded-md border border-line px-4 py-2 text-label text-ink-secondary hover:bg-surface hover:text-ink transition-colors"
              >
                加载更多（已显示 {visibleCount} / {filtered.length}）
              </button>
            </div>
          )}
        </section>
      )}
      <MobileSheet
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title="按类型筛选"
        ariaLabel="按类型筛选"
        dataAttributes={{ 'data-search-filter-sheet': '' }}
        footer={
          <>
            <button
              type="button"
              data-search-filter-reset
              onClick={() => setSpecFilter('all')}
              className="inline-flex min-h-11 items-center rounded-lg px-2 text-title font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              重置
            </button>
            <button
              type="button"
              data-search-filter-apply
              onClick={() => setFilterSheetOpen(false)}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-accent-solid px-4 text-title font-semibold text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 dark:text-slate-950"
            >
              应用
            </button>
          </>
        }
      >
        <div className="divide-y divide-line" role="radiogroup" aria-label="按类型筛选">
          {FILTER_TABS.map((tab) => {
            const active = specFilter === tab.id;
            const count = tabCounts[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-search-filter-option={tab.id}
                onClick={() => setSpecFilter(tab.id)}
                className="flex min-h-10 w-full items-center justify-between gap-3 px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <span className={`text-title ${active ? 'font-semibold text-accent' : 'text-ink'}`}>
                  {tab.label}
                </span>
                <span className="flex items-center gap-2 text-meta tabular-nums text-ink-muted">
                  {hasQuery ? count : null}
                  {active && <Check className="h-4 w-4 text-accent" aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      </MobileSheet>
    </div>
  );
}
