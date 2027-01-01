/**
 * DataView 外壳（design.md §24.1–§24.2 · architecture-v3 §2.2 · Item 134）。
 *
 * 视图标签条 + 统一工具栏 + 内容区（唯一滚动容器 `[data-object-content]`）+ 空态：
 * - 视图配置协调（useDataViewPrefs：data_views_v2 + shiguang_view_<urn>）；
 * - 筛选 / 排序 / 搜索 → 视图级 `view.filter` / `view.sort`（applyViewFilter / applyViewSort）；
 * - 各视图只替换内部 body（table / board / gallery / list / feed / timeline）；
 * - `toolbarExtras(api)` 供对象页注入固定快捷条（待办状态计数条）而不接管 composer。
 */
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewFilterGroup } from '../../utils/viewConfig';
import { buildFilterGroup, applyViewFilter, applyViewSort } from './dataViewModel';
import { useDataViewPrefs, type ViewConfigPatch } from './useDataViewPrefs';
import { DataViewTabs } from './DataViewTabs';
import { DataViewToolbar } from './DataViewToolbar';
import { DataViewTable } from './DataViewTable';
import { DataViewBoard } from './DataViewBoard';
import { DataViewGallery } from './DataViewGallery';
import { DataViewList } from './DataViewList';
import { DataViewFeed } from './DataViewFeed';
import { DataViewTimeline } from './DataViewTimeline';
import { DataViewEmpty, DataViewSkeleton } from './DataViewEmpty';
import { isConditionActive, type ObjectFilterCondition } from '../shared/useObjectFilters';
import type { ExtraDataView, ObjectViewSchema } from './types';

export interface DataViewFilterApi {
  conditions: ObjectFilterCondition[];
  combinator: 'and' | 'or';
  query: string;
  setQuery: (query: string) => void;
  setFilter: (filter: ViewFilterGroup | null) => void;
  /** 快捷筛选：按字段设置/清除 eq 条件（value 为 null / 'all' 时清除）。 */
  setQuickEq: (field: string, value: string | null) => void;
  clearFilters: () => void;
  activeCount: number;
}

export interface DataViewProps<T extends ShiguangObject = ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  loading?: boolean;
  readOnly?: boolean;
  onOpen: (obj: T) => void;
  onMutate?: (obj: T, fieldKey: string, value: string) => void | Promise<void>;
  /** 空态「跳到输入框」（聚焦底部 composer）。 */
  onGoCapture?: () => void;
  /**
   * 表格 `+ 新建行` / 空态「新建」→ 宿主打开对象表单弹窗（Item 157）。
   * 分组显示时携带 `groupBy` 当前分组值预填（如 `{ status: 'open' }`）。
   */
  onCreateRow?: (prefill?: Record<string, unknown>) => void;
  toolbarExtras?: (api: DataViewFilterApi) => ReactNode;
  /** 对象专属视图例外（如灵感图谱 `graph`）：额外标签 + 自定义内容区渲染。 */
  extraViews?: ExtraDataView<T>[];
}

export function DataView<T extends ShiguangObject = ShiguangObject>({
  schema,
  rows,
  loading = false,
  readOnly = false,
  onOpen,
  onMutate,
  onGoCapture,
  onCreateRow,
  toolbarExtras,
  extraViews,
}: DataViewProps<T>) {
  const extraList = extraViews ?? [];
  const extraIdsKey = extraList.map((extra) => extra.id).join('|');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const extraIds = useMemo(() => (extraIdsKey ? extraIdsKey.split('|') : []), [extraIdsKey]);
  const prefs = useDataViewPrefs(schema, extraIds);
  const { views, activeView: view, activeViewId } = prefs;
  const activeExtra = extraList.find((extra) => extra.id === activeViewId) ?? null;
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const ctx = useMemo<FieldDisplayContext>(() => ({ now: Date.now() }), [rows]);

  const filtered = useMemo(
    () => applyViewFilter(rows, schema, view, { now: new Date() }),
    [rows, schema, view]
  );
  const sorted = useMemo(() => applyViewSort(filtered, schema, view), [filtered, schema, view]);

  const updateView = useCallback(
    (patch: ViewConfigPatch) => prefs.updateView(view.id, patch),
    [prefs, view.id]
  );

  // 切换视图 / 视图类型时数据区滚回顶部（避免继承上个视图滚动偏移）。
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [activeViewId, view.type]);

  const conditions = view.filter?.conditions ?? [];
  const combinator = view.filter?.combinator ?? 'and';
  const query = view.filter?.query ?? '';
  const filterCount = conditions.filter(isConditionActive).length + (query.trim() ? 1 : 0);

  const api: DataViewFilterApi = useMemo(
    () => ({
      conditions,
      combinator,
      query,
      activeCount: filterCount,
      setQuery: (next: string) => {
        const nextFilter = buildFilterGroup(combinator, conditions, next);
        updateView({ filter: nextFilter });
      },
      setFilter: (next: ViewFilterGroup | null) => updateView({ filter: next }),
      setQuickEq: (field: string, value: string | null) => {
        const kept = conditions.filter(
          (cond) => !(cond.id.startsWith('quick_') && cond.field === field)
        );
        const nextConditions =
          value && value !== 'all'
            ? [...kept, { id: `quick_${field}`, field, op: 'eq' as const, value }]
            : kept;
        updateView({
          filter: buildFilterGroup(combinator, nextConditions, query),
        });
      },
      clearFilters: () => updateView({ filter: null }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [conditions, combinator, query, filterCount, updateView]
  );

  const mutate =
    onMutate ??
    (schema.writeField
      ? (obj: T, fieldKey: string, value: string) => schema.writeField!(obj, fieldKey, value)
      : undefined);

  const newRowAction = onCreateRow ? (
    <button
      type="button"
      data-dataview-new-row
      onClick={() => onCreateRow()}
      aria-label={`新建${schema.label}`}
      className="mt-1 inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-label font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
      <span>新建{schema.label}</span>
    </button>
  ) : null;

  const renderBody = () => {
    if (loading) return <DataViewSkeleton />;
    if (sorted.length === 0) {
      if (filterCount > 0) {
        return (
          <DataViewEmpty
            variant="filtered"
            title="没有符合条件的记录"
            description="试试调整筛选条件，或清除筛选查看全部。"
            actionLabel="清除筛选"
            onAction={api.clearFilters}
          >
            {newRowAction}
          </DataViewEmpty>
        );
      }
      if (view.type === 'timeline') {
        return (
          <DataViewEmpty
            variant="timeline"
            title="当前时间范围没有记录"
            description={`在下方输入框写一句，AI 会帮你整理成${schema.label}。`}
            actionLabel={onGoCapture ? '跳到输入框' : undefined}
            onAction={onGoCapture}
          >
            {newRowAction}
          </DataViewEmpty>
        );
      }
      return (
        <DataViewEmpty
          variant="empty"
          title={`还没有${schema.label}`}
          description={`在下方输入框写一句，AI 会帮你整理成${schema.label}。`}
          actionLabel={onGoCapture ? '跳到输入框' : undefined}
          onAction={onGoCapture}
        >
          {newRowAction}
        </DataViewEmpty>
      );
    }
    if (activeExtra) return activeExtra.render({ rows: sorted });
    switch (view.type) {
      case 'board':
        return (
          <DataViewBoard
            schema={schema}
            rows={sorted}
            view={view}
            ctx={ctx}
            onViewChange={updateView}
            onOpen={onOpen}
            onMutate={mutate}
            readOnly={readOnly}
          />
        );
      case 'gallery':
        return (
          <DataViewGallery schema={schema} rows={sorted} view={view} ctx={ctx} onOpen={onOpen} />
        );
      case 'list':
        return (
          <DataViewList
            schema={schema}
            rows={sorted}
            view={view}
            ctx={ctx}
            onViewChange={updateView}
            onOpen={onOpen}
            readOnly={readOnly}
          />
        );
      case 'feed':
        return <DataViewFeed schema={schema} rows={sorted} view={view} ctx={ctx} onOpen={onOpen} />;
      case 'timeline':
        return (
          <DataViewTimeline schema={schema} rows={sorted} view={view} ctx={ctx} onOpen={onOpen} />
        );
      case 'table':
      default:
        return (
          <DataViewTable
            schema={schema}
            rows={sorted}
            view={view}
            ctx={ctx}
            onViewChange={updateView}
            onOpen={onOpen}
            onMutate={mutate}
            onCreateRow={onCreateRow}
            readOnly={readOnly}
          />
        );
    }
  };

  return (
    <div
      data-dataview
      data-dataview-view={view.type}
      data-dataview-view-id={activeExtra ? activeExtra.id : view.id}
      data-dataview-extra-view={activeExtra ? activeExtra.id : undefined}
      data-dataview-spec={schema.specUrn}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <DataViewTabs
        schema={schema}
        views={views}
        extraViews={extraList}
        activeViewId={activeViewId}
        onSelect={prefs.setActiveViewId}
        onCreate={prefs.createView}
        onRename={prefs.renameView}
        onDuplicate={prefs.duplicateView}
        onDelete={prefs.deleteView}
      />
      <DataViewToolbar
        schema={schema}
        rows={rows}
        view={view}
        filterCount={filterCount}
        sortCount={(view.sort ?? []).length}
        query={query}
        onQueryChange={api.setQuery}
        onViewChange={updateView}
        toolbarExtras={toolbarExtras ? toolbarExtras(api) : undefined}
        boardWritable={!readOnly && Boolean(onMutate ?? schema.writeField)}
      />
      <div
        ref={bodyRef}
        data-object-content
        data-dataview-body
        className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-4 pt-2"
      >
        {renderBody()}
      </div>
    </div>
  );
}
