import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  GripVertical,
} from 'lucide-react';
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
  TABLE_TEXT,
} from '../../design/designTokens';
import { ObjectCheckbox } from './ObjectCheckbox';
import { PriorityFlagBadge } from './PriorityFlag';
import { TagList, tagHue } from './Tag';
import { FieldConfigDialog } from './FieldConfigDialog';
import { useTableConfigRegistration, type TableConfigDescriptor } from './TableConfigControl';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { applyFieldConfigToColumns } from '../../utils/objectFieldConfig';
import {
  COLUMN_CONFIG_PREFIX,
  SELECT_COLUMN_ID,
  SELECT_COLUMN_WIDTH,
  columnAlignOf,
  columnCellToneOf,
  columnKey,
  columnOrderWithSelection,
  compareTableValues,
  isColumnSortable,
  isPrimary,
  loadColumnPrefs,
  moveColumnTo,
  nextMultiSort,
  normalizeSortRules,
  normalizeColumnWidths,
  orderObjectTableColumns,
  pruneRowSelection,
  resetColumnWidth,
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
 * - priority flag：三档旗标识（高/中/低；Item 88）；
 * - status：复用 STATUS_SEMANTICS 的语义色点（`StatusBadge` 的表格窄版）。
 */

/** 6 个 tag 色相（浅色 soft 底 + 深色自动变体的 Tailwind 任意值类）。 */
export function tagChipClass(tag: string): string {
  void tagHue(tag);
  return 'sg-tag';
}

/** 表格内 tag chip（R13）：统一走 TagList（稳定取色 + 收敛 + AI 标识），文本语义 `# tag`。 */
export function TagChips({
  tags,
  aiTags,
  max = 3,
  ariaLabel = '标签',
}: {
  tags: readonly string[];
  aiTags?: readonly string[];
  max?: number;
  ariaLabel?: string;
}) {
  if (tags.length === 0) return <span className="text-ink-muted/60">—</span>;
  return <TagList tags={tags} aiTags={aiTags} max={max} ariaLabel={ariaLabel} />;
}

/** 分类 / 周期 / 位置等"归属性"字段：soft 底徽章（无色相语义 → 中性蓝灰）。 */
export function CategoryChip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex max-w-[140px] items-center rounded-full border border-line-strong/70 bg-surface-muted px-1.5 py-px ${TABLE_TEXT.tag} text-ink-secondary whitespace-nowrap`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

/** 优先级旗标识（Item 88）：三档（高/中/低）统一走共享 PriorityFlagBadge。 */
export function PriorityCell({
  priority,
  labels,
}: {
  priority: string;
  labels: Record<string, string>;
}) {
  return <PriorityFlagBadge priority={priority} labels={labels} size="sm" />;
}

/** 语义状态窄版（StatusBadge 的表格格）：语义色点 + 标签，无边框。 */
export function StatusCell({ specUrn, status }: { specUrn: string; status: string }) {
  const semantic = resolveStatus(specUrn, status);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap ${TABLE_TEXT.tag} text-ink-secondary`}>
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
  /** R13 对象类型 spec：提供后表格读取对象类型级字段配置（显示名/可见性/字段配置入口）。 */
  specUrn?: string;
  /** 行级附加 class（完成反馈的收起滑出等瞬时动效；缺省不变）。 */
  rowClassName?: (obj: T) => string | undefined;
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
  rowClassName?: string;
}

function ObjectTableRowView<T extends ShiguangObject>({
  row,
  rowKeyValue,
  selectable,
  selected,
  expanded,
  onRowOpen,
  renderExpanded,
  rowClassName,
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
        className={`sg-table-row cursor-pointer align-middle transition-colors hover:bg-surface-muted/45 focus-visible:outline-none focus-visible:bg-surface-muted/45 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50 ${
          selected ? 'bg-accent-soft/40' : ''
        } ${rowClassName ?? ''}`}
      >
        {row.getVisibleCells().map((cell) => {
          const meta = cell.column.columnDef.meta as ObjectTableMeta<T> | undefined;
          if (meta?.kind === 'select') {
            return (
              <td
                key={cell.id}
                className={`border-r border-line last:border-r-0 ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableCellY} text-center align-middle`}
              >
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            );
          }
          const col = meta?.col;
          if (!col) return null;
          const align = columnAlignOf(col);
          const alignClass =
            align === 'right'
              ? 'text-right tabular-nums'
              : align === 'left'
                ? 'text-left'
                : 'text-center';
          const tone = columnCellToneOf(col);
          const toneClass =
            tone === 'primary' ? TABLE_TEXT.primary : tone === 'meta' ? TABLE_TEXT.meta : TABLE_TEXT.body;
          return (
            <td
              key={cell.id}
              className={`max-w-0 overflow-hidden border-r border-line last:border-r-0 ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableCellY} align-middle ${toneClass} ${alignClass}`}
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
    prev.renderExpanded === next.renderExpanded &&
    prev.rowClassName === next.rowClassName
  );
}

const MemoObjectTableRow = React.memo(
  ObjectTableRowView as React.FunctionComponent<ObjectTableRowViewProps<ShiguangObject>>,
  areRowViewPropsEqual as (
    prev: ObjectTableRowViewProps<ShiguangObject>,
    next: ObjectTableRowViewProps<ShiguangObject>
  ) => boolean
) as typeof ObjectTableRowView;

/** 排序指示 icon（未排序弱化为 ChevronsUpDown）；多级排序时带优先级序号。 */
function SortIndicator({
  direction,
  priority,
}: {
  direction: false | 'asc' | 'desc';
  priority?: number;
}) {
  if (direction === 'asc' || direction === 'desc') {
    return (
      <span className="inline-flex shrink-0 items-center gap-0.5 text-accent">
        {direction === 'asc' ? (
          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {priority !== undefined && (
          <span className="sg-num sg-text-2xs leading-none font-semibold" aria-hidden="true">
            {priority}
          </span>
        )}
      </span>
    );
  }
  return <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 opacity-45" aria-hidden="true" />;
}

/**
 * 全对象多列表格骨架（R4/R6/R7/R12）：
 * - R12：状态与行/列模型由 @tanstack/react-table v8（headless）驱动 —— 排序、列可见性/顺序/列宽、
 *   行选择（opt-in）、行展开；视觉与 DOM 结构仍由本组件 + 光格 token 控制。
 * - 桌面（≥md）：`table-fixed` + 百分比列宽（可见列恒和 100%，可拖拽/键盘调宽）+ 单元格 truncate，
 *   任何状态都不出现横向滚动条；hover 单元格看全文（`cellTitle`）；
 * - 次要列默认隐藏，可在字段配置里勾选显示 / 上下重排 / 恢复默认（同时重置列宽），按对象持久化 localStorage；
 * - Item 95：列宽手柄跨列边界（8px 热区 + hover/focus 可见竖条），拖拽实时预览、双击手柄恢复该列默认宽度、
 *   表格设置里可「恢复默认列宽」（列顺序/显隐/排序不变）；
 * - 手机（<md）：表格隐藏，由调用方渲染卡片降级（无列宽拖拽热区，不会误触）。
 */
export function ObjectTable<T extends ShiguangObject>({
  columns: columnsProp,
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
  specUrn,
  rowClassName,
}: ObjectTableProps<T>) {
  const storageKey = configStorageKey ?? `${COLUMN_CONFIG_PREFIX}${name}`;
  // R13 数据级字段配置：显示名 / 可见性以对象类型配置为准（表格偏好只管顺序与列宽）。
  const { config: fieldConfig, update: updateFieldConfig } = useObjectFieldConfig(specUrn);
  const [fieldConfigOpen, setFieldConfigOpen] = useState(false);
  const resolved = useMemo(
    () => applyFieldConfigToColumns(fieldConfig, columnsProp),
    [fieldConfig, columnsProp]
  );
  const columns = resolved.columns;
  const providerHidden = resolved.forcedHidden;
  const providerHiddenSig = providerHidden.join('|');
  const columnsSig = columns.map(columnKey).join('|');
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const [prefs, setPrefs] = useState<ColumnPrefs>(() =>
    loadColumnPrefs(storageKey, columns, providerHidden)
  );
  const [sorting, setSorting] = useState<SortingState>(() => prefs.sorting ?? []);
  // 列拖拽状态（HTML5 drag）：拖动中的列 key + 当前落点（目标列 + 插入侧）。
  const [dragColumn, setDragColumn] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ key: string; side: 'before' | 'after' } | null>(null);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  // Item 95：正在拖拽的列（拖拽态高亮 + body 光标/禁选），以及双击手柄的间隔判定。
  const [resizingKey, setResizingKey] = useState<string | null>(null);
  const lastResizeDownRef = useRef<{ key: string; time: number } | null>(null);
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
    const loaded = loadColumnPrefs(storageKey, columnsRef.current, providerHidden);
    setPrefs(loaded);
    setSorting(loaded.sorting ?? []);
    // columnsSig tracks column key/order changes; avoids identity-only reruns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, columnsSig, providerHiddenSig]);

  const updatePrefs = (next: ColumnPrefs) => {
    setPrefs(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    }
  };

  const persistSorting = (next: SortingState) => {
    const clean = normalizeSortRules(columns, next);
    setSorting(clean);
    if (clean.length === 0) {
      const { sorting: _drop, ...rest } = prefs;
      updatePrefs(rest);
    } else {
      updatePrefs({ ...prefs, sorting: clean });
    }
  };

  // Item 79：把列/排序/字段配置入口注册到 ObjectPageShell 工具条（与筛选同级），
  // 不再在表格右侧渲染配置控件。回调通过 ref 保持稳定，避免每次渲染重复注册。
  const updatePrefsRef = useRef(updatePrefs);
  updatePrefsRef.current = updatePrefs;
  const clearSortingRef = useRef(() => persistSorting([]));
  clearSortingRef.current = () => persistSorting([]);
  const stableOnPrefsChange = useCallback((next: ColumnPrefs) => updatePrefsRef.current(next), []);
  const stableOnClearSorting = useCallback(() => clearSortingRef.current(), []);
  const configDescriptor = useMemo<TableConfigDescriptor>(
    () => ({
      columns: columns as unknown as ReadonlyArray<ObjectTableColumn>,
      prefs,
      onPrefsChange: stableOnPrefsChange,
      defaultHidden: providerHidden,
      fieldMode: Boolean(specUrn),
      onOpenFieldConfig: specUrn && updateFieldConfig ? () => setFieldConfigOpen(true) : undefined,
      sorting,
      onClearSorting: stableOnClearSorting,
      configurable,
    }),
    // providerHiddenSig tracks providerHidden content without identity churn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      columns,
      prefs,
      providerHiddenSig,
      specUrn,
      updateFieldConfig,
      sorting,
      configurable,
      stableOnPrefsChange,
      stableOnClearSorting,
    ]
  );
  useTableConfigRegistration(configDescriptor);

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
          const content = col.render(obj);
          const empty =
            content === null || content === undefined || content === '' || content === false;
          return (
            <div
              className={`min-w-0 ${col.align === 'right' ? '' : 'truncate'}`}
              title={title}
            >
              {empty ? <span className="text-ink-muted/70">—</span> : content}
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
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      persistSorting(next);
    },
    onRowSelectionChange: handleRowSelectionChange,
    enableRowSelection: selectable,
    enableSubRowSelection: false,
    enableMultiSort: true,
    isMultiSortEvent: (e) => Boolean((e as React.MouseEvent | undefined)?.shiftKey),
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

  const tableRows = table.getRowModel().rows;

  const handleSort = (columnId: string, additive = false) => {
    persistSorting(nextMultiSort(sorting, columnId, additive));
  };

  const handleColumnDrop = (targetKey: string, side: 'before' | 'after') => {
    if (!dragColumn) return;
    const order = moveColumnTo(columns, prefs.order, dragColumn, targetKey, side);
    setDragColumn(null);
    setDropTarget(null);
    if (!order) return;
    updatePrefs({ ...prefs, order });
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

  // Item 95：双击手柄 / 恢复单列默认宽度。
  const applyResetColumn = (key: string) => {
    const next = resetColumnWidth(columns, prefs.hidden, prefs.widths, selectable, key);
    if (next) updatePrefs({ ...prefs, widths: next });
  };

  // 拖拽期间禁选文本并保持 col-resize 光标（pointer capture 之外仍覆盖整页）。
  useEffect(() => {
    if (!resizingKey || typeof document === 'undefined') return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };
  }, [resizingKey]);

  const onResizePointerDown = (e: React.PointerEvent<HTMLSpanElement>, key: string) => {
    if (e.button !== 0) return;
    const tableWidth = wrapperRef.current?.getBoundingClientRect().width ?? 0;
    if (tableWidth <= 0) return;
    // pointerdown 被 preventDefault 后浏览器不再派发 dblclick，这里自行判定双击重置。
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = lastResizeDownRef.current;
    if (last && last.key === key && now - last.time < 400) {
      lastResizeDownRef.current = null;
      e.preventDefault();
      e.stopPropagation();
      applyResetColumn(key);
      return;
    }
    lastResizeDownRef.current = { key, time: now };
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* 某些环境不支持 pointer capture，退化为普通 pointermove */
    }
    setResizingKey(key);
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
    setResizingKey(null);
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
      data-resizing-column={resizingKey ?? undefined}
    >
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
                  if (meta?.kind === 'select') {
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        title="选择"
                        className={`whitespace-nowrap border-r border-line last:border-r-0 ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableHeadY} text-center align-middle`}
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
                  const headerAlign = columnAlignOf(col);
                  const headerAlignClass =
                    headerAlign === 'right'
                      ? 'text-right'
                      : headerAlign === 'left'
                        ? 'text-left'
                        : 'text-center';
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      title={col.ariaLabel ?? col.label}
                      aria-sort={ariaSort}
                      onDragOver={(e) => {
                        if (!dragColumn || dragColumn === column.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        const rect = e.currentTarget.getBoundingClientRect();
                        const side = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                        setDropTarget((prev) =>
                          prev && prev.key === column.id && prev.side === side
                            ? prev
                            : { key: column.id, side }
                        );
                      }}
                      onDragLeave={() => {
                        setDropTarget((prev) => (prev && prev.key === column.id ? null : prev));
                      }}
                      onDrop={(e) => {
                        if (!dragColumn) return;
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const side = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                        handleColumnDrop(column.id, side);
                      }}
                      data-sortable-column={column.id}
                      data-column-align={headerAlign}
                      className={`group/th group relative whitespace-nowrap border-r border-line last:border-r-0 transition-colors hover:border-r-line-strong focus-within:border-r-line-strong ${OBJECT_SPACING.tableCellX} ${OBJECT_SPACING.tableHeadY} ${headerAlignClass} ${TABLE_TEXT.header} ${
                        dropTarget?.key === column.id
                          ? dropTarget.side === 'before'
                            ? 'border-l-2 border-l-accent'
                            : 'border-r-2 border-r-accent'
                          : ''
                      } ${dragColumn === column.id ? 'opacity-50' : ''}`}
                    >
                      {dragColumn && dragColumn !== column.id && dropTarget?.key === column.id && (
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-y-1 w-0.5 rounded-full bg-accent-solid ${
                            dropTarget.side === 'before' ? '-left-px' : '-right-px'
                          }`}
                        />
                      )}
                      <span className="inline-flex max-w-full items-center gap-0.5">
                        {configurable && !isPrimary(col) && (
                          <span
                            role="button"
                            tabIndex={-1}
                            draggable
                            aria-label={`拖动${col.label}列调整顺序`}
                            title="拖动调整列顺序（也可在「字段」面板中上下移动）"
                            data-column-drag-handle={column.id}
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDragColumn(column.id);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', column.id);
                            }}
                            onDragEnd={() => {
                              setDragColumn(null);
                              setDropTarget(null);
                            }}
                            className="-ml-2 inline-flex h-8 w-8 shrink-0 cursor-grab items-center justify-center rounded text-ink-muted opacity-0 transition-opacity hover:bg-surface-muted hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 active:cursor-grabbing"
                          >
                            <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                          </span>
                        )}
                        {sortable ? (
                          <button
                            type="button"
                            onClick={(e) => handleSort(column.id, e.shiftKey)}
                            aria-label={`按${col.label}排序${sorting.length > 0 ? '（Shift 点击追加为次级排序）' : '（Shift 点击追加次级排序）'}`}
                            aria-keyshortcuts="Shift"
                            data-sort-button={column.id}
                            className={`inline-flex h-8 max-w-full items-center gap-1 rounded-sm transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                              headerAlign === 'right' ? 'flex-row-reverse' : ''
                            } ${sortedDirection ? 'text-ink' : ''}`}
                          >
                            <span className="truncate">{col.label}</span>
                            <SortIndicator
                              direction={sortedDirection}
                              priority={
                                sorting.length > 1
                                  ? sorting.findIndex((rule) => rule.id === column.id) + 1
                                  : undefined
                              }
                            />
                          </button>
                        ) : (
                          col.label
                        )}
                      </span>
                      {canResize && (
                        <span
                          role="separator"
                          aria-orientation="vertical"
                          aria-label={`调整${col.label}列宽`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(normalizedWidths[column.id] ?? 0)}
                          aria-keyshortcuts="ArrowLeft ArrowRight"
                          title={`拖动调整「${col.label}」列宽（双击恢复默认，键盘 ←/→）`}
                          tabIndex={0}
                          data-column-resize={column.id}
                          data-resizing={resizingKey === column.id ? 'true' : undefined}
                          onPointerDown={(e) => onResizePointerDown(e, column.id)}
                          onPointerMove={onResizePointerMove}
                          onPointerUp={onResizePointerEnd}
                          onPointerCancel={onResizePointerEnd}
                          onKeyDown={(e) => onResizeKeyDown(e, column.id)}
                          className="absolute -right-1 bottom-0 top-0 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none"
                        >
                          {/* Item 95：跨列边界 8px 热区 + 可见手柄竖条（hover/focus/拖拽态高亮），双击恢复该列默认宽度。 */}
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none w-0.5 rounded-full transition-colors ${
                              resizingKey === column.id
                                ? 'h-full bg-accent-solid'
                                : 'h-full bg-transparent group-hover/th:bg-line-strong group-focus-within/th:bg-accent-solid/70'
                            }`}
                          />
                        </span>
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
                  className={`${OBJECT_SPACING.tableCellX} py-6 text-center ${TABLE_TEXT.empty}`}
                >
                  {emptyText}
                </td>
              </tr>
            ) : (
              tableRows.map((row) => (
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
                  rowClassName={rowClassName ? rowClassName(row.original) : undefined}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
      {fieldConfigOpen && specUrn && updateFieldConfig && (
        <FieldConfigDialog
          open={fieldConfigOpen}
          onClose={() => setFieldConfigOpen(false)}
          specUrn={specUrn}
          config={fieldConfig}
          onChange={(next) => updateFieldConfig(next)}
        />
      )}
    </div>
  );
}

/** 表格列头统一高度节奏（手机卡片降级区的分组标题复用）。 */
export const TABLE_CELL_META = `${DESIGN_TYPE_SCALE.meta} tabular-nums`;

/** 光格卡半径（手机卡片降级区复用）。 */
export const TABLE_CARD_RADIUS = RADIUS.card;
