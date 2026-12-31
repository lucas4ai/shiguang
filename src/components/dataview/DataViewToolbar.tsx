/**
 * DataView 统一工具栏（design.md §24.6 · Item 134）。
 *
 * 工具行高 40，按钮高 28（图标按钮 28×28）、搜索框高 32 输入 14px：
 * 搜索 / 筛选（计数）/ 排序（级数）/ 分组 / 字段配置 / 密度（table·list）/ 卡片尺寸（gallery·board）。
 * Item 154：分组字段 = `groupableFieldsOf`（含只读 enum/status/priority/date 与 `schema.groupableFields`）；
 * 当前视图类型 `supportsGroupBy` 为 false（feed/timeline）时禁用 + 可见说明；
 * board 视图下分组 = 列字段（`boardColumnField`），options 并入 `boardField` / 当前 `view.groupBy`。
 * 弹层宽 300、右缘对齐内容区（不压导航轨）、Esc/点击外部关闭；`toolbarExtras` 渲染为次行固定快捷条。
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Filter, Hash, Rows3, Search, SlidersHorizontal, X } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { ViewConfig } from '../../utils/viewConfig';
import { V3_VIEW } from '../../design/v3Tokens';
import {
  boardColumnField,
  findFieldDef,
  groupByUnsupportedMessage,
  groupableFieldsOf,
  viewTypeAvailability,
} from './dataViewModel';
import { DataViewFilterPanel } from './DataViewFilterPanel';
import { DataViewSortPanel } from './DataViewSortPanel';
import { DataViewFieldConfig } from './DataViewFieldConfig';
import type { ObjectViewSchema } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';
import { clampPopoverLeft } from '../shared/popoverPosition';

type PanelKind = 'filter' | 'sort' | 'fields' | null;

export interface DataViewToolbarProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: readonly T[];
  view: ViewConfig;
  filterCount: number;
  sortCount: number;
  query: string;
  onQueryChange: (query: string) => void;
  onViewChange: (patch: ViewConfigPatch) => void;
  toolbarExtras?: ReactNode;
  /** 看板是否可写（无 writeField / 只读对象 → 显示只读提示，不显示拖拽手柄）。 */
  boardWritable?: boolean;
}

const btnClass =
  'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 text-label font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40';
const btnActiveClass = 'border-line-strong bg-surface-2 text-ink';
const segBtnClass =
  'inline-flex h-6 items-center rounded px-1.5 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

export function DataViewToolbar<T extends ShiguangObject>({
  schema,
  rows,
  view,
  filterCount,
  sortCount,
  query,
  onQueryChange,
  onViewChange,
  toolbarExtras,
  boardWritable = true,
}: DataViewToolbarProps<T>) {
  const [panel, setPanel] = useState<PanelKind>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 0 : window.innerWidth
  );

  // 切换视图 / 视图类型变化时关闭面板
  useEffect(() => {
    setPanel(null);
  }, [view.id, view.type]);

  // Esc 关闭 + 点击外部关闭
  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setPanel(null);
      }
    };
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(event.target as Node)) setPanel(null);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown);
    };
  }, [panel]);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  /**
   * 弹层左边界 clamp 到内容区（Item 143 · R31 P2-4）：贴内容区右缘优先，宽度不足时回退到
   * 内容区左缘（toolbar-wrap 左缘），不压左侧导航轨；高度上限 80vh 内滚由样式承接。
   */
  const panelStyle = (panelWidth: number): CSSProperties => {
    const rect = rootRef.current?.getBoundingClientRect();
    const vw = viewportWidth || (typeof window === 'undefined' ? 0 : window.innerWidth);
    if (!rect || vw <= 0) return { right: 0 };
    const minLeft = rect.left;
    const width = Math.min(panelWidth, Math.max(160, vw - minLeft - 8));
    const left = clampPopoverLeft({
      left: rect.right - width,
      panelWidth: width,
      viewportWidth: vw,
      viewportPadding: 8,
      minLeft,
    });
    return { left: Math.max(0, Math.round(left - rect.left)), right: 'auto', width };
  };

  const groupable = groupableFieldsOf(schema);
  const isBoard = view.type === 'board';
  const boardAvailability = viewTypeAvailability(schema, 'board');
  const showDensity = view.type === 'table' || view.type === 'list';
  const showCardSize = view.type === 'gallery' || view.type === 'board';

  // Item 154（design.md §24.6 / §24.8.1 B·C）：分组控件新契约
  // - feed / timeline 不支持分组 → disabled + 可见说明（不再「可点无效」）；
  // - options = groupableFieldsOf ∪ { view.groupBy, boardField }（防 value 不匹配）；
  // - board 分组字段 = 列字段（boardColumnField：view.groupBy ?? boardField ?? groupable[0]），文案/行为一致；
  // - 只读对象不禁用分组（分组能力 ≠ 可写能力）；确实无可分组字段时控件下方可见 meta 说明。
  const groupUnsupported = groupByUnsupportedMessage(schema, view.type);
  const boardColumn = isBoard ? boardColumnField(schema, view) : null;
  const groupValue = isBoard ? boardColumn ?? '' : view.groupBy ?? '';
  const groupOptions = (() => {
    const out = [...groupable];
    const seen = new Set(out.map((f) => f.key));
    for (const key of [view.groupBy, isBoard ? boardColumn ?? schema.boardField ?? null : null]) {
      if (!key || seen.has(key)) continue;
      const def = findFieldDef(schema, key);
      if (!def) continue;
      seen.add(key);
      out.push(def);
    }
    return out;
  })();
  const groupDisabled = Boolean(groupUnsupported) || groupOptions.length === 0;
  // 只读看板（无可用分组字段）：分组下拉禁用，看板仍按 schema.boardField 只读分列展示。
  const boardReadOnly = isBoard && groupDisabled;
  const groupLabel = groupOptions.find((f) => f.key === groupValue)?.label ?? '';
  const groupHint =
    groupUnsupported ??
    (groupable.length === 0 && !isBoard ? '该对象没有可分组的状态/分类字段' : null);

  return (
    <div ref={rootRef} data-dataview-toolbar-wrap className="relative shrink-0">
      <div
        data-dataview-toolbar
        style={{ minHeight: V3_VIEW.toolbarHeight }}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-1.5"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-[240px]">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              data-dataview-search
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              aria-label={`在「${schema.label}」中搜索`}
              placeholder={`搜索${schema.label}…`}
              style={{ height: V3_VIEW.searchHeight }}
              className="h-8 w-full rounded-md border border-line bg-surface pl-7 pr-7 text-body text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            />
            {query ? (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => onQueryChange('')}
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Item 154：工具行允许收缩换行（390 移动不再 6px 溢出裁切；桌面宽度充裕时保持单行） */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
          <button
            type="button"
            data-dataview-toolbar-btn="filter"
            aria-expanded={panel === 'filter'}
            onClick={() => setPanel(panel === 'filter' ? null : 'filter')}
            className={`${btnClass} ${panel === 'filter' ? btnActiveClass : ''}`}
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            筛选
            {filterCount > 0 ? (
              <span
                data-dataview-filter-count
                className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-soft px-1 text-tag font-medium tabular-nums text-accent"
              >
                {filterCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            data-dataview-toolbar-btn="sort"
            aria-expanded={panel === 'sort'}
            onClick={() => setPanel(panel === 'sort' ? null : 'sort')}
            className={`${btnClass} ${panel === 'sort' ? btnActiveClass : ''}`}
          >
            <Rows3 className="h-3.5 w-3.5" aria-hidden="true" />
            排序
            {sortCount > 0 ? (
              <span
                data-dataview-sort-count
                className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-soft px-1 text-tag font-medium tabular-nums text-accent"
              >
                {sortCount}
              </span>
            ) : null}
          </button>

          <label
            data-dataview-group-wrap
            title={
              groupUnsupported
                ? groupUnsupported
                : groupDisabled
                  ? isBoard
                    ? '该对象无可用状态字段'
                    : '该对象无可用状态/分类字段'
                  : groupValue
                    ? `按「${groupLabel || '字段'}」分组`
                    : '选择分组字段'
            }
            className={`${btnClass} ${groupDisabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'} !px-1.5`}
          >
            <Hash className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <select
              data-dataview-group
              aria-label="分组字段"
              disabled={groupDisabled}
              value={groupValue}
              onChange={(event) =>
                onViewChange({ groupBy: event.target.value ? event.target.value : null })
              }
              className="h-6 min-w-0 max-w-[110px] cursor-[inherit] truncate border-0 bg-transparent p-0 text-label font-medium text-ink-secondary focus-visible:outline-none"
            >
              {isBoard ? null : <option value="">不分组</option>}
              {groupOptions.map((field) => (
                <option key={field.key} value={field.key}>
                  {field.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            data-dataview-toolbar-btn="fields"
            aria-expanded={panel === 'fields'}
            onClick={() => setPanel(panel === 'fields' ? null : 'fields')}
            className={`${btnClass} ${panel === 'fields' ? btnActiveClass : ''}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            字段
          </button>

          {showDensity ? (
            <div
              role="group"
              aria-label="密度"
              data-dataview-density-group
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
            >
              {(
                [
                  { value: 'compact', label: '紧凑' },
                  { value: 'default', label: '标准' },
                ] as const
              ).map((option) => {
                const active = (view.density ?? 'default') === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    data-dataview-density={option.value}
                    aria-pressed={active}
                    onClick={() => onViewChange({ density: option.value })}
                    className={`${segBtnClass} ${
                      active ? 'bg-surface-2 text-ink shadow-[var(--sg-shadow-card)]' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {showCardSize ? (
            <div
              role="group"
              aria-label="卡片尺寸"
              data-dataview-card-size-group
              className="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
            >
              {(['s', 'm', 'l'] as const).map((size) => {
                const active = (view.cardSize ?? 'm') === size;
                return (
                  <button
                    key={size}
                    type="button"
                    data-dataview-card-size={size}
                    aria-pressed={active}
                    aria-label={`卡片尺寸 ${size.toUpperCase()}`}
                    onClick={() => onViewChange({ cardSize: size })}
                    className={`${segBtnClass} ${
                      active ? 'bg-surface-2 text-ink shadow-[var(--sg-shadow-card)]' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {size.toUpperCase()}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {toolbarExtras ? (
        <div data-object-active-filters className="shrink-0 pt-1.5">
          {toolbarExtras}
        </div>
      ) : null}

      {panel ? (
        <div
          data-dataview-panel={panel}
          style={panelStyle(300)}
          className="absolute top-full z-30 mt-1 max-h-[80vh] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-line bg-surface shadow-[var(--sg-shadow-popover)]"
        >
          {panel === 'filter' ? (
            <DataViewFilterPanel schema={schema} rows={rows} view={view} onViewChange={onViewChange} />
          ) : null}
          {panel === 'sort' ? (
            <DataViewSortPanel schema={schema} view={view} onViewChange={onViewChange} />
          ) : null}
          {panel === 'fields' ? (
            <DataViewFieldConfig schema={schema} view={view} onViewChange={onViewChange} />
          ) : null}
        </div>
      ) : null}

      {isBoard && (boardReadOnly || !boardAvailability.available) ? (
        <p className="pt-1 text-meta text-ink-muted" data-dataview-board-hint>
          {boardAvailability.available ? '该对象无可用状态字段 · 只读看板' : boardAvailability.reason}
        </p>
      ) : null}
      {isBoard && boardAvailability.available && boardWritable === false ? (
        <p className="pt-1 text-meta text-ink-muted" data-dataview-board-hint>
          当前看板只读（该对象没有可写的状态字段）
        </p>
      ) : null}
      {groupHint ? (
        <p className="pt-1 text-meta text-ink-muted" data-dataview-group-hint>
          {groupHint}
        </p>
      ) : null}
    </div>
  );
}
