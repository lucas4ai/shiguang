import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3, RotateCcw } from 'lucide-react';
import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type OnChangeFn,
  type Row,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import type { ShiguangObject } from '@shiguang/core';
import { STATUS_SEMANTICS, resolveStatus } from '../../design/statusSemantics';
import {
  STATUS_TONE_CLASS,
  DESIGN_TYPE_SCALE,
  RADIUS,
  OBJECT_SPACING,
  CONTROL_TOKENS,
} from '../../design/designTokens';
import { ObjectCheckbox } from './ObjectCheckbox';
import { Popover } from './Popover';
import {
  COLUMN_CONFIG_PREFIX,
  SELECT_COLUMN_ID,
  SELECT_COLUMN_WIDTH,
  columnKey,
  columnOrderWithSelection,
  compareTableValues,
  defaultPrefs,
  isColumnSortable,
  isPrimary,
  loadColumnPrefs,
  moveColumn,
  nextSortDirection,
  normalizeColumnOrder,
  normalizeColumnWidths,
  orderObjectTableColumns,
  pruneRowSelection,
  resizeColumnWidths,
  selectedRowsFrom,
  tableSortValue,
  visibilityFromPrefs,
  type ColumnPrefs,
  type ObjectTableColumn,
} from './objectTableModel';

/**
 * 光格系彩色 chip（对象 UI 反馈 R6/R7/R10）：不同字段类型各有自己的视觉语言，
 * 不再千篇一律的灰色 MetaChip。
 *
 * - tag chip：按标签名稳定散列到 6 个色相（tag 名一样色一样，跨列表稳定）；
 * - category chip：语义色 soft 底徽章（Bill 分类 / Contact 分类 / Note 分类）；
 * - priority dot：色点 + 文字（urgent=红 / high=橙 / normal=无 / low=弱化）；
 * - status：复用 STATUS_SEMANTICS 的语义色点（`StatusBadge` 的表格窄版）。
 */

/** 6 个 tag 色相（浅色 soft 底 + 深色自动变体的 Tailwind 任意值类）。 */
const TAG_CHIP_PALETTE = [
  'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/25',
  'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
  'bg-violet-500/10 text-violet-700 dark:text-violet-300 border-violet-500/25',
  'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
  'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 border-cyan-500/25',
] as const;

/** 稳定字符串散列（FNV-1a），同一个 tag 永远落同一个色相。 */
function tagHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function tagChipClass(tag: string): string {
  return TAG_CHIP_PALETTE[tagHash(tag) % TAG_CHIP_PALETTE.length];
}

/** 表格内 tag chip：`#tag` 彩色胶囊（语义与 TagRow 一致，色彩区分不同标签）。 */
export function TagChips({
  tags,
  max = 3,
  ariaLabel = '标签',
}: {
  tags: readonly string[];
  max?: number;
  ariaLabel?: string;
}) {
  if (tags.length === 0) return <span className="text-ink-muted/50">—</span>;
  const visible = tags.slice(0, max);
  const overflow = tags.slice(max);
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center overflow-hidden ${OBJECT_SPACING.chipGap}`}
      role="list"
      aria-label={ariaLabel}
    >
      {visible.map((tag) => (
        <span
          key={tag}
          role="listitem"
          title={`#${tag}`}
          className={`inline-flex max-w-[120px] shrink-0 items-center rounded-full border px-1.5 py-px text-meta leading-4 whitespace-nowrap ${tagChipClass(tag)}`}
        >
          <span className="truncate"># {tag}</span>
        </span>
      ))}
      {overflow.length > 0 && (
        <span
          role="listitem"
          className="text-meta tabular-nums text-ink-muted"
          title={overflow.map((t) => `#${t}`).join('、')}
        >
          +{overflow.length}
        </span>
      )}
    </span>
  );
}

/** 分类 / 周期 / 位置等"归属性"字段：soft 底徽章（无色相语义 → 中性蓝灰）。 */
export function CategoryChip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="inline-flex max-w-[140px] items-center rounded-full border border-line-strong/70 bg-surface-muted px-1.5 py-px text-meta leading-4 text-ink-secondary whitespace-nowrap"
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

const PRIORITY_DOT: Record<string, { dot: string; text: string } | null> = {
  urgent: { dot: 'bg-status-danger', text: 'text-status-danger font-medium' },
  high: { dot: 'bg-status-warning', text: 'text-status-warning font-medium' },
  normal: null,
  low: { dot: 'bg-status-muted', text: 'text-ink-muted' },
};

/** 优先级色点 + 文字；normal 折叠为「常规」弱化文本（不给色点，降噪）。 */
export function PriorityCell({
  priority,
  labels,
}: {
  priority: string;
  labels: Record<string, string>;
}) {
  const conf = PRIORITY_DOT[priority] ?? null;
  if (!conf) return <span className="text-ink-muted/70">{labels[priority] ?? priority}</span>;
  return (
    <span className={`inline-flex items-center gap-1 text-meta leading-4 ${conf.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${conf.dot}`} aria-hidden="true" />
      {labels[priority] ?? priority}
    </span>
  );
}

/** 语义状态窄版（StatusBadge 的表格格）：语义色点 + 标签，无边框。 */
export function StatusCell({ specUrn, status }: { specUrn: string; status: string }) {
  const semantic = resolveStatus(specUrn, status);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-meta leading-4 text-ink-secondary">
      <span
        className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE_CLASS[semantic.tone] ?? STATUS_TONE_CLASS.neutral}`}
        aria-hidden="true"
      />
      {semantic.label}
    </span>
  );
}

/** hasStatus 派生（表格行复用：media/clip 用 reviewed_at 派生已/未回看）。 */
export function hasStatusSemantics(specUrn: string): boolean {
  return Boolean(STATUS_SEMANTICS[specUrn]);
}

export interface ObjectTableProps<T extends ShiguangObject = ShiguangObject> {
  columns: ReadonlyArray<ObjectTableColumn<T>>;
  rows: readonly T[];
  rowKey: (obj: T) => string;
  onRowOpen: (obj: T) => void;
  /** `data-*` anchor prefix (e.g. `todo-table`). */
  name: string;
  /** Empty state text when filter yields nothing. */
  emptyText?: string;
  /** Expanded row predicate (hierarchical subtasks). */
  isExpanded?: (obj: T) => boolean;
  /** Expanded row content inserted below parent row. */
  renderExpanded?: (obj: T) => React.ReactNode;
  /** Enable user column configuration (字段配置 popover). Defaults to true. */
  configurable?: boolean;
  /** localStorage key; defaults to `shiguang_columns_<name>`. */
  configStorageKey?: string;
  /** R12 opt-in 行选择：启用后列首出现选择列（全选 / 半选 / 逐行选择）。默认 false。 */
  selectable?: boolean;
  /** R12 行选择变化回调（按当前 rows 顺序返回已选对象）。 */
  onSelectionChange?: (selected: T[]) => void;
  /** R12 外部清空选择的信号：值变化即清空内部行选择（用于「清除选择」按钮）。 */
  selectionResetKey?: string | number;
  /** R12 列宽拖拽/键盘调整开关（默认 true；需 configurable 且 ≥2 个可见数据列）。 */
  resizable?: boolean;
}

export * from './objectTableModel';

/** 列定义附带元信息：选择列（display column）或原数据列。 */
interface ObjectTableMeta<T extends ShiguangObject> {
  kind: 'select' | 'data';
  col?: ObjectTableColumn<T>;
}

/** 行选择 state 是否等价（避免剪枝后无意义重渲染）。 */
function sameRowSelection(
  a: Readonly<Record<string, boolean>>,
  b: Readonly<Record<string, boolean>>
): boolean {
  const aKeys = Object.keys(a).filter((k) => a[k]);
  const bKeys = Object.keys(b).filter((k) => b[k]);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => b[k]);
}

/** Shared table column configuration popover (R7): checkboxes + reorder + reset. */
function ColumnConfigButton<T extends ShiguangObject>({
  columns,
  prefs,
  onPrefsChange,
}: {
  columns: ReadonlyArray<ObjectTableColumn<T>>;
  prefs: ColumnPrefs;
  onPrefsChange: (next: ColumnPrefs) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const ordered = normalizeColumnOrder(columns, prefs.order)
    .map((k) => columns.find((c) => columnKey(c) === k))
    .filter((c): c is ObjectTableColumn<T> => Boolean(c));

  const toggle = (key: string) => {
    const col = columns.find((c) => columnKey(c) === key);
    if (!col || isPrimary(col)) return;
    const hidden = prefs.hidden.includes(key)
      ? prefs.hidden.filter((k) => k !== key)
      : [...prefs.hidden, key];
    onPrefsChange({ ...prefs, hidden });
  };

  const move = (key: string, delta: -1 | 1) => {
    const order = moveColumn(columns, prefs.order, key, delta);
    if (!order) return;
    onPrefsChange({ ...prefs, order });
  };

  return (
    <div className="relative shrink-0" data-table-column-config>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="配置表格字段"
        title="配置表格字段"
        onClick={() => setOpen((v) => !v)}
        className={`${CONTROL_TOKENS.trigger} ${open ? 'border-accent/60 bg-accent-soft text-accent' : ''}`}
      >
        <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
        <span>字段</span>
      </button>
      {/* R10：弹层 portal 到 body + fixed 定位，不再被表格容器 overflow-hidden 裁剪。 */}
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={triggerRef}
        id={panelId}
        role="dialog"
        ariaLabel="配置表格字段"
        align="end"
        side="bottom"
        offset={4}
        maxHeight={320}
        className="w-56 sg-popover p-1"
      >
        <div className="min-h-0">
          {ordered.map((col) => {
            const key = columnKey(col);
            const visible = !prefs.hidden.includes(key);
            const locked = isPrimary(col);
            const canMoveUp = !locked && moveColumn(columns, prefs.order, key, -1) !== null;
            const canMoveDown = !locked && moveColumn(columns, prefs.order, key, 1) !== null;
            return (
              <div
                key={key}
                className="flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-surface-muted/60"
              >
                <ObjectCheckbox
                  checked={visible}
                  disabled={locked}
                  ariaLabel={`显示${col.label}列`}
                  onChange={() => toggle(key)}
                />
                <span
                  className={`min-w-0 flex-1 truncate text-meta leading-4 ${
                    visible ? 'text-ink' : 'text-ink-muted'
                  }`}
                >
                  {col.label}
                </span>
                <button
                  type="button"
                  aria-label={`上移${col.label}`}
                  title="上移"
                  disabled={!canMoveUp}
                  onClick={() => move(key, -1)}
                  className="rounded p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  aria-label={`下移${col.label}`}
                  title="下移"
                  disabled={!canMoveDown}
                  onClick={() => move(key, 1)}
                  className="rounded p-0.5 text-ink-muted hover:text-ink disabled:opacity-30"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
        <div className="mt-1 border-t border-line pt-1">
          <button
            type="button"
            onClick={() => onPrefsChange(defaultPrefs(columns))}
            className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-meta text-ink-secondary hover:bg-surface-muted"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            恢复默认
          </button>
        </div>
      </Popover>
    </div>
  );
}

/** 行视图 props（R12：memo 化单行，排序/切列时避免 500+ 行单元格整表重渲染）。 */
interface ObjectTableRowViewProps<T extends ShiguangObject> {
  row: Row<T>;
  rowKeyValue: string;
  columnsVersion: ReadonlyArray<ColumnDef<T, unknown>>;
  visibleColumnIds: string;
  selectable: boolean;
  selected: boolean;
  expanded: boolean;
  onRowOpen: (obj: T) => void;
  renderExpanded?: (obj: T) => React.ReactNode;
}

function ObjectTableRowView<T extends ShiguangObject>({
  row,
  rowKeyValue,
  selectable,
  selected,
  expanded,
  onRowOpen,
  renderExpanded,
}: ObjectTableRowViewProps<T>) {
  const obj = row.original;
  return (
    <>
      <tr
        data-object-row={rowKeyValue}
        data-selected={selected ? 'true' : undefined}
        aria-selected={selectable ? selected : undefined}
        tabIndex={0}
        onClick={() => onRowOpen(obj)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget === e.target) {
            onRowOpen(obj);
          }
        }}
        className={`cursor-pointer align-middle transition-colors hover:bg-surface-muted/45 focus-visible:outline-none focus-visible:bg-surface-muted/45 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/30 ${
          selected ? 'bg-accent-soft/40' : ''
        }`}
      >
        {row.getVisibleCells().map((cell) => {
          const meta = cell.column.columnDef.meta as ObjectTableMeta<T> | undefined;
          if (meta?.kind === 'select') {
            return (
              <td
                key={cell.id}
                className={`${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableCellY} align-middle`}
              >
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            );
          }
          const col = meta?.col;
          if (!col) return null;
          return (
            <td
              key={cell.id}
              className={`max-w-0 overflow-hidden ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableCellY} text-left align-middle text-body leading-5 text-ink-secondary ${
                col.align === 'right' ? 'text-right tabular-nums' : ''
              }`}
            >
              {flexRender(cell.column.columnDef.cell, cell.getContext())}
            </td>
          );
        })}
      </tr>
      {expanded && renderExpanded && (
        <tr data-subtask-expanded-row={rowKeyValue} className="bg-surface-muted/25">
          <td
            colSpan={row.getVisibleCells().length}
            className="px-3 pb-2 pt-1"
          >
            {renderExpanded(obj)}
          </td>
        </tr>
      )}
    </>
  );
}

/** 行 memo 比较：只看影响行内容的量（列定义版本/可见列/选中/展开），忽略 row 对象身份变化。 */
function areRowViewPropsEqual<T extends ShiguangObject>(
  prev: ObjectTableRowViewProps<T>,
  next: ObjectTableRowViewProps<T>
): boolean {
  return (
    prev.row.id === next.row.id &&
    prev.row.original === next.row.original &&
    prev.rowKeyValue === next.rowKeyValue &&
    prev.columnsVersion === next.columnsVersion &&
    prev.visibleColumnIds === next.visibleColumnIds &&
    prev.selectable === next.selectable &&
    prev.selected === next.selected &&
    prev.expanded === next.expanded &&
    prev.onRowOpen === next.onRowOpen &&
    prev.renderExpanded === next.renderExpanded
  );
}

const MemoObjectTableRow = React.memo(
  ObjectTableRowView as React.FunctionComponent<ObjectTableRowViewProps<ShiguangObject>>,
  areRowViewPropsEqual as (
    prev: ObjectTableRowViewProps<ShiguangObject>,
    next: ObjectTableRowViewProps<ShiguangObject>
  ) => boolean
) as typeof ObjectTableRowView;

/** 排序指示 icon（未排序弱化为 ChevronsUpDown）。 */
function SortIndicator({ direction }: { direction: false | 'asc' | 'desc' }) {
  if (direction === 'asc') {
    return <ArrowUp className="h-3 w-3 shrink-0 text-accent" aria-hidden="true" />;
  }
  if (direction === 'desc') {
    return <ArrowDown className="h-3 w-3 shrink-0 text-accent" aria-hidden="true" />;
  }
  return <ChevronsUpDown className="h-3 w-3 shrink-0 opacity-45" aria-hidden="true" />;
}

/**
 * 全对象多列表格骨架（R4/R6/R7/R12）：
 * - R12：状态与行/列模型由 @tanstack/react-table v8（headless）驱动 —— 排序、列可见性/顺序/列宽、
 *   行选择（opt-in）、行展开；视觉与 DOM 结构仍由本组件 + 光格 token 控制。
 * - 桌面（≥md）：`table-fixed` + 百分比列宽（可见列恒和 100%，可拖拽/键盘调宽）+ 单元格 truncate，
 *   任何状态都不出现横向滚动条；hover 单元格看全文（`cellTitle`）；
 * - 次要列默认隐藏，可在字段配置里勾选显示 / 上下重排 / 恢复默认（同时重置列宽），按对象持久化 localStorage；
 * - 手机（<md）：表格隐藏，由调用方渲染卡片降级。
 */
export function ObjectTable<T extends ShiguangObject>({
  columns,
  rows,
  rowKey,
  onRowOpen,
  name,
  emptyText = '没有匹配的记录',
  isExpanded,
  renderExpanded,
  configurable = true,
  configStorageKey,
  selectable = false,
  onSelectionChange,
  selectionResetKey,
  resizable = true,
}: ObjectTableProps<T>) {
  const storageKey = configStorageKey ?? `${COLUMN_CONFIG_PREFIX}${name}`;
  const columnsSig = columns.map(columnKey).join('|');
  const [prefs, setPrefs] = useState<ColumnPrefs>(() => loadColumnPrefs(storageKey, columns));
  const [sorting, setSorting] = useState<SortingState>([]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const wrapperRef = useRef<HTMLDivElement>(null);
  const rowKeyRef = useRef(rowKey);
  rowKeyRef.current = rowKey;
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;
  const emittedSelectionRef = useRef('');
  const resizeStateRef = useRef<{
    key: string;
    startX: number;
    startWidths: Record<string, number>;
    tableWidth: number;
    pointerId: number;
  } | null>(null);

  useEffect(() => {
    setPrefs(loadColumnPrefs(storageKey, columns));
    // columnsSig tracks column key/order changes; avoids identity-only reruns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, columnsSig]);

  const updatePrefs = (next: ColumnPrefs) => {
    setPrefs(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    }
  };

  const hiddenSig = prefs.hidden.join('|');
  const widthSig = JSON.stringify(prefs.widths ?? null);
  const orderSig = prefs.order.join('|');

  // 归一化列宽（可见数据列恒和 100%，selectable 时为 96.8% + 选择列 3.2%）。
  const normalizedWidths = useMemo(
    () => normalizeColumnWidths(columns, prefs.hidden, prefs.widths, selectable),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, hiddenSig, widthSig, selectable]
  );

  const columnVisibility = useMemo(
    () => visibilityFromPrefs(columns, prefs.hidden),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, hiddenSig]
  );

  const columnOrder = useMemo(
    () => columnOrderWithSelection(columns, prefs.order, selectable),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, orderSig, selectable]
  );

  const primaryCol = useMemo(() => orderObjectTableColumns(columns).find(isPrimary), [columns]);

  const rowLabel = (obj: T): string => {
    const title = primaryCol?.cellTitle?.(obj);
    if (title) return title;
    const value = primaryCol ? tableSortValue(primaryCol, obj) : undefined;
    return value !== undefined ? String(value) : rowKeyRef.current(obj);
  };

  const dataColumnDefs = useMemo<ColumnDef<T, unknown>[]>(
    () =>
      columns.map((col) => ({
        id: columnKey(col),
        header: col.label,
        accessorFn: (obj: T) => tableSortValue(col, obj),
        enableSorting: isColumnSortable(col),
        enableHiding: !isPrimary(col),
        enableResizing: col.resizable !== false,
        sortUndefined: 'last' as const,
        sortingFn: (rowA, rowB, columnId) =>
          compareTableValues(rowA.getValue(columnId), rowB.getValue(columnId)),
        meta: { kind: 'data', col } satisfies ObjectTableMeta<T>,
        cell: (ctx) => {
          const obj = ctx.row.original;
          const title = col.cellTitle?.(obj);
          return (
            <div
              className={`min-w-0 ${col.align === 'right' ? '' : 'truncate'}`}
              title={title}
            >
              {col.render(obj)}
            </div>
          );
        },
      })),
    [columns]
  );

  const tableColumns = useMemo<ColumnDef<T, unknown>[]>(() => {
    if (!selectable) return dataColumnDefs;
    const selectColumn: ColumnDef<T, unknown> = {
      id: SELECT_COLUMN_ID,
      header: '',
      enableSorting: false,
      enableHiding: false,
      enableResizing: false,
      meta: { kind: 'select' } satisfies ObjectTableMeta<T>,
      cell: ({ row }) => (
        <ObjectCheckbox
          checked={row.getIsSelected()}
          onChange={(next) => row.toggleSelected(next)}
          ariaLabel={`选择「${rowLabel(row.original)}」`}
        />
      ),
    };
    return [selectColumn, ...dataColumnDefs];
    // rowLabel 读取 primaryCol / rowKeyRef，不单独列入依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataColumnDefs, selectable, primaryCol]);

  const expandedState = useMemo<ExpandedState>(() => {
    const out: Record<string, boolean> = {};
    if (!isExpanded) return out;
    for (const obj of rows) {
      if (isExpanded(obj)) out[rowKey(obj)] = true;
    }
    return out;
  }, [rows, isExpanded, rowKey]);

  const handleRowSelectionChange: OnChangeFn<RowSelectionState> = (updater) => {
    setRowSelection((prev) => (typeof updater === 'function' ? updater(prev) : updater));
  };

  const table = useReactTable<T>({
    data: rows as T[],
    columns: tableColumns,
    getRowId: (row) => rowKeyRef.current(row),
    state: {
      sorting,
      columnVisibility,
      columnOrder,
      columnSizing: normalizedWidths,
      rowSelection,
      expanded: expandedState,
    },
    onSortingChange: setSorting,
    onRowSelectionChange: handleRowSelectionChange,
    enableRowSelection: selectable,
    enableSubRowSelection: false,
    enableMultiSort: false,
    enableSortingRemoval: true,
    sortDescFirst: false,
    autoResetAll: false,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowCanExpand: () => typeof renderExpanded === 'function',
    // 列宽用「百分比权重」而非 px 默认值：关闭 TanStack 默认 minSize=20 的钳制。
    defaultColumn: { minSize: 0.5, maxSize: 100, size: 100 },
  });

  // 外部清空选择（「清除选择」按钮）。
  useEffect(() => {
    setRowSelection({});
    emittedSelectionRef.current = '';
  }, [selectionResetKey]);

  // 行被筛选/删除后剪掉失效的 rowKey 选择，避免幽灵选中。
  useEffect(() => {
    if (!selectable) return;
    setRowSelection((prev) => {
      const validIds = rows.map((obj) => rowKeyRef.current(obj));
      const next = pruneRowSelection(prev, validIds);
      return sameRowSelection(prev, next) ? prev : next;
    });
  }, [rows, selectable]);

  // 选择变化回调（选择集合真正变化时才触发，避免渲染环）。
  useEffect(() => {
    if (!selectable) return;
    const sig = Object.keys(rowSelection)
      .filter((key) => rowSelection[key])
      .sort()
      .join('|');
    if (sig === emittedSelectionRef.current) return;
    emittedSelectionRef.current = sig;
    onSelectionChangeRef.current?.(selectedRowsFrom(rows, rowSelection, rowKeyRef.current));
  }, [rowSelection, rows, selectable]);

  const safeColumns = table.getVisibleLeafColumns();
  const visibleColumnIds = safeColumns.map((column) => column.id).join('|');
  const dataVisibleCount = safeColumns.filter(
    (column) => (column.columnDef.meta as ObjectTableMeta<T> | undefined)?.kind === 'data'
  ).length;
  const canResizeAny = resizable && configurable && dataVisibleCount > 1;
  const allSelected = selectable && table.getIsAllRowsSelected();
  const someSelected = selectable && table.getIsSomeRowsSelected();

  const handleSort = (columnId: string) => {
    setSorting((prev) => {
      const current = prev.find((entry) => entry.id === columnId);
      const direction = nextSortDirection(current ? (current.desc ? 'desc' : 'asc') : false);
      if (direction === false) return [];
      return [{ id: columnId, desc: direction === 'desc' }];
    });
  };

  const applyResize = (key: string, base: Record<string, number>, deltaPercent: number) => {
    const next = resizeColumnWidths(
      columns,
      prefs.hidden,
      base,
      selectable,
      key,
      deltaPercent
    );
    if (next) updatePrefs({ ...prefs, widths: next });
  };

  const onResizePointerDown = (e: React.PointerEvent<HTMLSpanElement>, key: string) => {
    if (e.button !== 0) return;
    const tableWidth = wrapperRef.current?.getBoundingClientRect().width ?? 0;
    if (tableWidth <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 某些环境不支持 pointer capture，退化为普通 pointermove */
    }
    resizeStateRef.current = {
      key,
      startX: e.clientX,
      startWidths: normalizedWidths,
      tableWidth,
      pointerId: e.pointerId,
    };
  };

  const onResizePointerMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    const drag = resizeStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const deltaPercent = ((e.clientX - drag.startX) / drag.tableWidth) * 100;
    applyResize(drag.key, drag.startWidths, deltaPercent);
  };

  const onResizePointerEnd = (e: React.PointerEvent<HTMLSpanElement>) => {
    const drag = resizeStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    resizeStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onResizeKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>, key: string) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const step = (e.shiftKey ? 4 : 1.5) * (e.key === 'ArrowRight' ? 1 : -1);
    applyResize(key, normalizedWidths, step);
  };

  return (
    <div
      className="relative hidden min-w-0 overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] md:block"
      data-object-table={name}
      data-table-selectable={selectable ? 'true' : undefined}
    >
      {configurable && (
        <div className="absolute right-2 top-1 z-10">
          <ColumnConfigButton
            columns={columns}
            prefs={prefs}
            onPrefsChange={updatePrefs}
          />
        </div>
      )}
      <div ref={wrapperRef} className="min-w-0 overflow-hidden">
        <table className="w-full table-fixed text-left">
          <colgroup>
            {safeColumns.map((column) => {
              const meta = column.columnDef.meta as ObjectTableMeta<T> | undefined;
              const width = meta?.kind === 'select' ? SELECT_COLUMN_WIDTH : column.getSize();
              return <col key={column.id} style={{ width: `${width}%` }} />;
            })}
          </colgroup>
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-line bg-surface-muted/50">
                {headerGroup.headers.map((header) => {
                  const column = header.column;
                  const meta = column.columnDef.meta as ObjectTableMeta<T> | undefined;
                  const columnIndex = safeColumns.findIndex((c) => c.id === column.id);
                  const isLast = columnIndex === safeColumns.length - 1;
                  if (meta?.kind === 'select') {
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        title="选择"
                        className={`whitespace-nowrap ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableHeadY} text-left align-middle`}
                      >
                        <span className="inline-flex items-center">
                          <ObjectCheckbox
                            checked={allSelected}
                            indeterminate={someSelected}
                            ariaLabel={allSelected ? '取消全选当前表格行' : '全选当前表格行'}
                            onChange={(next) => table.toggleAllRowsSelected(next)}
                          />
                        </span>
                      </th>
                    );
                  }
                  const col = meta?.col;
                  if (!col) return null;
                  const sortable = column.getCanSort();
                  const sortedDirection = column.getIsSorted();
                  const ariaSort = !sortable
                    ? undefined
                    : sortedDirection === 'asc'
                      ? 'ascending'
                      : sortedDirection === 'desc'
                        ? 'descending'
                        : 'none';
                  const canResize =
                    canResizeAny && column.getCanResize() && col.resizable !== false;
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      title={col.ariaLabel ?? col.label}
                      aria-sort={ariaSort}
                      className={`relative whitespace-nowrap ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableHeadY} text-left text-meta font-semibold text-ink-muted ${
                        col.align === 'right' ? 'text-right' : ''
                      } ${
                        configurable && isLast ? 'pr-[4.75rem]' : ''
                      }`}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => handleSort(column.id)}
                          aria-label={`按${col.label}排序`}
                          data-sort-button={column.id}
                          className={`inline-flex max-w-full items-center gap-1 rounded-sm transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 ${
                            col.align === 'right' ? 'flex-row-reverse' : ''
                          } ${sortedDirection ? 'text-ink' : ''}`}
                        >
                          <span className="truncate">{col.label}</span>
                          <SortIndicator direction={sortedDirection} />
                        </button>
                      ) : (
                        col.label
                      )}
                      {canResize && (
                        <span
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`调整${col.label}列宽`}
                          tabIndex={0}
                          data-column-resize={column.id}
                          onPointerDown={(e) => onResizePointerDown(e, column.id)}
                          onPointerMove={onResizePointerMove}
                          onPointerUp={onResizePointerEnd}
                          onPointerCancel={onResizePointerEnd}
                          onKeyDown={(e) => onResizeKeyDown(e, column.id)}
                          className="absolute bottom-1 right-0 top-1 w-1.5 cursor-col-resize touch-none rounded-full bg-transparent transition-colors hover:bg-accent/40 focus-visible:bg-accent/50 focus-visible:outline-none"
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-line/70">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={safeColumns.length}
                  className="px-3 py-6 text-center text-meta text-ink-muted"
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <MemoObjectTableRow
                  key={row.id}
                  row={row as Row<T>}
                  rowKeyValue={rowKey(row.original)}
                  columnsVersion={tableColumns}
                  visibleColumnIds={visibleColumnIds}
                  selectable={selectable}
                  selected={selectable && row.getIsSelected()}
                  expanded={row.getIsExpanded() && typeof renderExpanded === 'function'}
                  onRowOpen={onRowOpen}
                  renderExpanded={renderExpanded}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** 表格列头统一高度节奏（手机卡片降级区的分组标题复用）。 */
export const TABLE_CELL_META = `${DESIGN_TYPE_SCALE.meta} tabular-nums`;

/** 光格卡半径（手机卡片降级区复用）。 */
export const TABLE_CARD_RADIUS = RADIUS.card;
