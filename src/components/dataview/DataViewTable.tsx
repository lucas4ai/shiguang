/**
 * DataView 表格视图（design.md §4.1–§4.3.1 / §24.3 / §24.7 / §24.8 · Item 134 / Item 151）。
 *
 * - 紧凑单元格：表头 34 / 行 36 / padding 12×6（compact：32/32/12×4）；对齐矩阵走 `getCellAlign` 唯一出口；
 * - gutter 24px（桌面；触控 40）：首列（标题）th / td 统一预留（列手柄绝对定位不占流）；
 *   `canReorderRows=false` 时 gutter 仍占位（标题 x 不跳动）；表头 label 左起点 == 单元格首字符
 *   左起点（枚举/状态色点、旗标、图标、标签胶囊内边距均不入布局流）；
 * - 列拖拽重排（表头 DragHandle，DropIndicator 竖线实时跟随，键盘 Space/←→/Space/Esc）；
 * - 列宽拖拽（右缘 8px 手柄，DropIndicator 竖线 + 宽度 tooltip，双击/Enter 自适应，←→ ±8 / Shift 32）；
 *   日期 / datetime 列默认宽度 ≥188（含 gutter + padding，日期不截断）；
 * - 行顺序拖拽（行首 gutter DragHandle，DropIndicator 横线实时落位，写 `manualOrder`；有排序/分组时禁用）；
 * - sticky 表头（body 为纵向滚动容器，th sticky top 0 z-index 2 + 不透明表面）；
 * - 表宽 `width: max(100%, totalWidth)`：窄表铺满容器，超宽时 `[data-dataview-hscroll-hint]` 渐隐提示；
 * - 分组行（view.groupBy）折叠 + `aria-expanded` + view.collapsedGroups 持久化；手机 `<md` 卡片同分组；
 * - 手机 `<md` 卡片降级（DataViewFieldCells 同一 fieldDisplay 出口 + 同一展示 hooks）。
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { type ViewConfig, type ViewSortRule } from '../../utils/viewConfig';
import { stepFieldKey } from '../../utils/fieldOrder';
import { V3_VIEW } from '../../design/v3Tokens';
import { DragHandle } from './DragHandle';
import { DropIndicator } from './DropIndicator';
import { useDataViewDrag } from './useDataViewDrag';
import { FieldCell, getCellAlign, titleLeadingSlotOf } from './DataViewFieldCells';
import {
  autoFitColumnWidth,
  clampColumnWidth,
  defaultColumnWidthOf,
  displayOf,
  findFieldDef,
  groupRowsByField,
  mergeManualOrder,
  reorderKeysByBoundary,
  resolveInsertIndex,
  resolveViewFields,
  stepIdOrder,
  titleKeyOf,
  updateManualOrderForMove,
} from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';

export interface DataViewTableProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  /** 已筛选 + 已排序（含 manualOrder）后的行。 */
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onViewChange: (patch: ViewConfigPatch) => void;
  onOpen: (obj: T) => void;
  readOnly?: boolean;
}

interface ColDrop {
  boundary: number;
  x: number;
}

interface RowDrop {
  boundary: number;
  y: number;
}

interface ResizeState {
  key: string;
  width: number;
  x: number;
}

/** 日期 / datetime 列最小宽度：16 字符 ×8 = 135 + 左右 padding 24 + 余量（§4.3.1 日期不截断）。 */
export const DATE_COLUMN_MIN_WIDTH = 168;
/** time 列最小宽（保持 160–168 档）。 */
export const TIME_COLUMN_MIN_WIDTH = 168;
/** 首列（标题）gutter 宽（桌面 24；触控由 CSS 变量覆盖）。 */
export const TITLE_GUTTER_WIDTH = 24;

/** 分组折叠纯函数：按组值切换（供 UI 与单测共用，租户值不按序号）。 */
export function isGroupCollapsed(
  collapsedGroups: readonly string[] | undefined,
  value: string
): boolean {
  return Boolean(collapsedGroups?.includes(value));
}

export function toggleGroupCollapsed(
  collapsedGroups: readonly string[] | undefined,
  value: string
): string[] {
  const current = collapsedGroups ?? [];
  return current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
}

/** 列宽：显式持久化 / schema 默认，日期 / datetime / time 不低于最小宽（不截断）；
 * 首列默认宽补偿 gutter 24 + 标题前导槽，保持文字可用宽与 schema 设计一致。 */
export function columnWidthOf<T extends ShiguangObject>(
  def: ViewFieldDef<T>,
  storedWidths: Record<string, number>,
  options: { titleKey?: string; leadingSlot?: number; gutter?: number } = {}
): number {
  const stored = storedWidths[def.key];
  const isTitle = Boolean(options.titleKey && def.key === options.titleKey);
  const extra = isTitle
    ? (options.gutter ?? TITLE_GUTTER_WIDTH) + (options.leadingSlot ?? 0)
    : 0;
  const base =
    typeof stored === 'number' ? stored : defaultColumnWidthOf(def) + extra;
  const minWidth =
    def.kind === 'date' || def.kind === 'datetime'
      ? DATE_COLUMN_MIN_WIDTH + extra
      : def.kind === 'time'
        ? TIME_COLUMN_MIN_WIDTH + extra
        : 0;
  // 表头 label 不得被列宽裁切（CJK 12 / ASCII 7 + padding 24 + 余量 8；首列含 gutter + 前导槽）。
  const label = typeof def.label === 'string' ? def.label : '';
  const labelPx = [...label].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 0x2e80 ? 12 : 7), 0);
  const labelMin = labelPx > 0 ? labelPx + 32 + extra : 0;
  return clampColumnWidth(Math.max(base, minWidth, labelMin));
}

export function DataViewTable<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onViewChange,
  onOpen,
  readOnly = false,
}: DataViewTableProps<T>) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const gridWrapRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLTableElement | null>(null);
  const headerRefs = useRef<Map<string, HTMLTableCellElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const titleKey = titleKeyOf(schema);
  const titleLeadingSlot = titleLeadingSlotOf(schema);

  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  const hiddenKey = [...resolved.hidden].sort().join('|');

  // ── 列键盘预览（拖动列顺序） ─────────────────────────────────────────────
  const [colKbOrder, setColKbOrder] = useState<string[] | null>(null);
  const colKbRef = useRef<string[] | null>(null);
  const setColKb = (order: string[] | null) => {
    colKbRef.current = order;
    setColKbOrder(order);
  };
  // ── 行键盘预览 ──────────────────────────────────────────────────────────
  const [rowKbIds, setRowKbIds] = useState<string[] | null>(null);
  const rowKbRef = useRef<string[] | null>(null);
  const setRowKb = (ids: string[] | null) => {
    rowKbRef.current = ids;
    setRowKbIds(ids);
  };

  const baseOrder = resolved.order;
  const displayOrder = colKbOrder ?? baseOrder;
  const displayFields = useMemo(() => {
    const byKey = new Map(resolved.fields.map((f) => [f.key, f] as const));
    return displayOrder
      .map((key) => byKey.get(key))
      .filter((f): f is ViewFieldDef<T> => Boolean(f))
      .filter((f) => !resolved.hidden.has(f.key));
  }, [displayOrder, resolved.fields, hiddenKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const orderedRows = useMemo(() => {
    if (!rowKbIds) return rows;
    const byId = new Map(rows.map((r) => [schema.getId(r), r] as const));
    const out: T[] = [];
    for (const id of rowKbIds) {
      const row = byId.get(id);
      if (row) out.push(row);
    }
    for (const row of rows) if (!rowKbIds.includes(schema.getId(row))) out.push(row);
    return out;
  }, [rows, rowKbIds, schema]);

  // 最新状态 ref（拖拽回调闭包读取）
  const latest = useRef({ rows, orderedRows, displayOrder, baseOrder, view, displayFields });
  latest.current = { rows, orderedRows, displayOrder, baseOrder, view, displayFields };

  const commitFieldOrder = useCallback(
    (order: string[]) => {
      if (order.join('|') === latest.current.view.fields.order.join('|')) return;
      onViewChange({ fields: { order } });
    },
    [onViewChange]
  );

  const commitWidth = useCallback(
    (key: string, width: number) => {
      const next = { ...latest.current.view.fields.widths, [key]: clampColumnWidth(width) };
      onViewChange({ fields: { widths: next } });
    },
    [onViewChange]
  );

  // ── 列拖拽 ──────────────────────────────────────────────────────────────
  const colDragKeyRef = useRef<string | null>(null);
  const [colDragKey, setColDragKey] = useState<string | null>(null);
  const colDropRef = useRef<ColDrop | null>(null);
  const [colDrop, setColDrop] = useState<ColDrop | null>(null);
  const setColDropBoth = (drop: ColDrop | null) => {
    colDropRef.current = drop;
    setColDrop(drop);
  };

  const computeColDrop = (clientX: number): ColDrop | null => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return null;
    const fields = latest.current.displayFields;
    const rects = fields
      .map((f) => headerRefs.current.get(f.key)?.getBoundingClientRect())
      .filter((r): r is DOMRect => Boolean(r));
    if (rects.length === 0) return null;
    const wrapperLeft = wrapper.getBoundingClientRect().left;
    const centers = rects.map((r) => r.left + r.width / 2);
    const boundary = resolveInsertIndex(clientX, centers);
    const x =
      boundary <= 0
        ? rects[0]!.left - wrapperLeft
        : boundary >= rects.length
          ? rects[rects.length - 1]!.right - wrapperLeft
          : (rects[boundary - 1]!.right + rects[boundary]!.left) / 2 - wrapperLeft;
    return { boundary, x };
  };

  const commitColBoundary = (dragKey: string, boundary: number) => {
    const keys = latest.current.baseOrder;
    const next = reorderKeysByBoundary(keys, dragKey, boundary, [titleKey]);
    if (next.join('|') === keys.join('|')) return;
    commitFieldOrder(next);
  };

  const colDrag = useDataViewDrag({
    axis: 'x',
    autoScroll: true,
    onDragStart: (info) => {
      colDragKeyRef.current = info.id;
      setColDragKey(info.id);
    },
    onDragMove: (info) => {
      setColDropBoth(computeColDrop(info.clientX));
    },
    onDrop: (info) => {
      const dragKey = colDragKeyRef.current;
      const drop = computeColDrop(info.clientX) ?? colDropRef.current;
      colDragKeyRef.current = null;
      setColDragKey(null);
      setColDropBoth(null);
      if (dragKey && drop) commitColBoundary(dragKey, drop.boundary);
    },
    onCancel: () => {
      colDragKeyRef.current = null;
      setColDragKey(null);
      setColDropBoth(null);
    },
    onKeyboardGrab: (id) => {
      if (id) setColKb([...latest.current.baseOrder]);
    },
    onKeyboardMove: (step, id) => {
      const prev = colKbRef.current;
      if (!prev || !id) return;
      setColKb(stepFieldKey(prev, id, step, [titleKey]));
    },
    onKeyboardDrop: (id) => {
      const preview = colKbRef.current;
      setColKb(null);
      if (preview && id) commitFieldOrder(preview);
    },
    onKeyboardCancel: () => setColKb(null),
  });

  // ── 行拖拽 ──────────────────────────────────────────────────────────────
  const canReorderRows =
    !readOnly && rows.length > 1 && (view.sort?.length ?? 0) === 0 && !view.groupBy;
  const rowDragIdRef = useRef<string | null>(null);
  const [rowDragId, setRowDragId] = useState<string | null>(null);
  const rowDropRef = useRef<RowDrop | null>(null);
  const [rowDrop, setRowDrop] = useState<RowDrop | null>(null);
  const setRowDropBoth = (drop: RowDrop | null) => {
    rowDropRef.current = drop;
    setRowDrop(drop);
  };

  const computeRowDrop = (clientY: number): RowDrop | null => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return null;
    const ids = latest.current.rows.map((r) => schema.getId(r));
    const rects = ids
      .map((id) => rowRefs.current.get(id)?.getBoundingClientRect())
      .filter((r): r is DOMRect => Boolean(r));
    if (rects.length === 0) return null;
    const wrapperTop = wrapper.getBoundingClientRect().top;
    const centers = rects.map((r) => r.top + r.height / 2);
    const boundary = resolveInsertIndex(clientY, centers);
    const y =
      boundary <= 0
        ? rects[0]!.top - wrapperTop
        : boundary >= rects.length
          ? rects[rects.length - 1]!.bottom - wrapperTop
          : (rects[boundary - 1]!.bottom + rects[boundary]!.top) / 2 - wrapperTop;
    return { boundary, y };
  };

  const commitRowBoundary = (dragId: string, boundary: number) => {
    const ids = latest.current.rows.map((r) => schema.getId(r));
    if (!ids.includes(dragId)) return;
    const next = updateManualOrderForMove(latest.current.view.manualOrder, ids, dragId, boundary);
    if (next.join('|') === ids.join('|')) return;
    onViewChange({ manualOrder: next });
  };

  const rowDrag = useDataViewDrag({
    axis: 'y',
    autoScroll: true,
    onDragStart: (info) => {
      rowDragIdRef.current = info.id;
      setRowDragId(info.id);
    },
    onDragMove: (info) => {
      setRowDropBoth(computeRowDrop(info.clientY));
    },
    onDrop: (info) => {
      const dragId = rowDragIdRef.current;
      const drop = computeRowDrop(info.clientY) ?? rowDropRef.current;
      rowDragIdRef.current = null;
      setRowDragId(null);
      setRowDropBoth(null);
      if (dragId && drop) commitRowBoundary(dragId, drop.boundary);
    },
    onCancel: () => {
      rowDragIdRef.current = null;
      setRowDragId(null);
      setRowDropBoth(null);
    },
    onKeyboardGrab: (id) => {
      if (id) setRowKb(latest.current.rows.map((r) => schema.getId(r)));
    },
    onKeyboardMove: (step, id) => {
      const prev = rowKbRef.current;
      if (!prev || !id) return;
      setRowKb(stepIdOrder(prev, id, step));
    },
    onKeyboardDrop: (id) => {
      const preview = rowKbRef.current;
      setRowKb(null);
      if (preview && id) onViewChange({ manualOrder: mergeManualOrder(latest.current.view.manualOrder, preview) });
    },
    onKeyboardCancel: () => setRowKb(null),
  });

  // ── 列宽拖拽 ────────────────────────────────────────────────────────────
  const [resize, setResize] = useState<ResizeState | null>(null);
  const resizeRef = useRef<{
    key: string;
    startX: number;
    startWidth: number;
    rightRel: number;
    width: number;
  } | null>(null);

  const widthOf = (def: ViewFieldDef<T>): number => {
    if (resize && resize.key === def.key) return resize.width;
    return columnWidthOf(def, view.fields.widths, {
      titleKey,
      leadingSlot: titleLeadingSlot,
    });
  };

  const startResize = (
    event: ReactPointerEvent<HTMLButtonElement>,
    def: ViewFieldDef<T>,
    currentWidth: number
  ) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const wrapper = wrapperRef.current;
    const th = headerRefs.current.get(def.key);
    if (!wrapper || !th) return;
    const wrapperRect = wrapper.getBoundingClientRect();
    const rect = th.getBoundingClientRect();
    resizeRef.current = {
      key: def.key,
      startX: event.clientX,
      startWidth: currentWidth,
      rightRel: rect.right - wrapperRect.left,
      width: currentWidth,
    };
    const onMove = (ev: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const width = clampColumnWidth(r.startWidth + (ev.clientX - r.startX));
      r.width = width;
      setResize({ key: r.key, width, x: r.rightRel + (width - r.startWidth) });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      const r = resizeRef.current;
      resizeRef.current = null;
      setResize(null);
      if (r && r.width !== r.startWidth) commitWidth(r.key, r.width);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleResizeKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    def: ViewFieldDef<T>,
    currentWidth: number
  ) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      const step = (event.shiftKey ? 32 : 8) * (event.key === 'ArrowLeft' ? -1 : 1);
      commitWidth(def.key, currentWidth + step);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      commitWidth(def.key, autoFitColumnWidth(schema, def, rows, ctx));
    }
  };

  // 卸载清理：指针拖拽中移除监听（resize 自带 cleanup；拖拽 hook 自清）。
  useEffect(
    () => () => {
      resizeRef.current = null;
    },
    []
  );

  // ── 排序表头 ────────────────────────────────────────────────────────────
  const cycleSort = (key: string) => {
    if (readOnly) return;
    const existing = view.sort.find((r) => r.field === key);
    let next: ViewSortRule[];
    if (!existing) next = [...view.sort, { field: key, direction: 'asc' as const }].slice(0, 3);
    else if (existing.direction === 'asc') {
      next = view.sort.map((r) => (r.field === key ? { ...r, direction: 'desc' as const } : r));
    } else {
      next = view.sort.filter((r) => r.field !== key);
    }
    onViewChange({ sort: next });
  };

  // ── 分组折叠（Item 151 · §24.8.1） ──────────────────────────────────────
  const toggleGroup = useCallback(
    (value: string) => {
      onViewChange({
        collapsedGroups: toggleGroupCollapsed(latest.current.view.collapsedGroups, value),
      });
    },
    [onViewChange]
  );

  // ── 密度 ────────────────────────────────────────────────────────────────
  const compact = view.density === 'compact';
  const headerHeight = compact ? 32 : V3_VIEW.table.headerHeight;
  const rowHeight = compact ? V3_VIEW.table.compactRowHeight : V3_VIEW.table.rowHeight;
  const cellY = compact ? 4 : V3_VIEW.table.cellY;

  const groups = useMemo(() => {
    if (!view.groupBy || rowKbIds || colKbOrder) return null;
    const def = findFieldDef(schema, view.groupBy);
    if (!def) return null;
    return groupRowsByField(schema, orderedRows, view.groupBy, {
      keepEmpty: false,
      collapsedGroups: view.collapsedGroups,
    });
  }, [view.groupBy, view.collapsedGroups, orderedRows, schema, rowKbIds, colKbOrder]); // eslint-disable-line react-hooks/exhaustive-deps

  const widths = displayFields.map((def) => widthOf(def));
  const totalWidth = widths.reduce((sum, w) => sum + w, 0);
  const widthsKey = widths.join('|');

  // ── 超宽横向滚动渐隐提示（表宽 max(100%, totalWidth)；body 为横向滚动容器） ──
  const [overflowX, setOverflowX] = useState(false);
  useEffect(() => {
    const wrap = gridWrapRef.current;
    const table = tableRef.current;
    if (!wrap || !table) return;
    const measure = () => {
      const tableW = table.getBoundingClientRect().width;
      setOverflowX(tableW > wrap.clientWidth + 1);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(wrap);
      ro.observe(table);
    }
    window.addEventListener('resize', measure);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [widthsKey, orderedRows.length, displayFields.length, view.density, view.groupBy, resize?.width]);

  const metaFields = displayFields.filter((f) => f.key !== titleKey).slice(0, 6);

  // 键盘预览的落位指示线位置（相对 wrapper）。
  const kbIndicator = (() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return null;
    const wrapperRect = wrapper.getBoundingClientRect();
    if (colKbOrder) {
      const dragKey = colDrag.keyboardId;
      const th = dragKey ? headerRefs.current.get(dragKey) : null;
      if (!th) return null;
      return { axis: 'x' as const, position: th.getBoundingClientRect().left - wrapperRect.left, span: headerHeight + 12 };
    }
    if (rowKbIds) {
      const dragId = rowDrag.keyboardId;
      const tr = dragId ? rowRefs.current.get(dragId) : null;
      if (!tr) return null;
      return { axis: 'y' as const, position: tr.getBoundingClientRect().top - wrapperRect.top, span: undefined };
    }
    return null;
  })();

  const renderRow = (obj: T) => {
    const id = schema.getId(obj);
    const isDragging = rowDragId === id;
    return (
      <tr
        key={id}
        ref={(el) => {
          if (el) rowRefs.current.set(id, el);
          else rowRefs.current.delete(id);
        }}
        data-object-row={id}
        data-dataview-row
        data-drag-row
        data-row-id={id}
        data-dragging-source={isDragging ? 'true' : undefined}
        style={{ height: rowHeight }}
        tabIndex={0}
        onClick={() => {
          if (rowDrag.consumeClickGuard()) return;
          onOpen(obj);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            onOpen(obj);
          }
        }}
        className={`cursor-pointer border-b border-line/70 transition-colors last:border-b-0 hover:bg-surface-muted/40 focus-visible:bg-surface-muted/50 focus-visible:outline-none ${
          isDragging ? 'sg-drag-source' : ''
        }`.trim()}
      >
        {displayFields.map((def, index) => {
          const alignInfo = getCellAlign(def);
          const isTitle = def.key === titleKey;
          const isFirstCol = index === 0;
          return (
            <td
              key={def.key}
              data-cell-key={def.key}
              data-column-align={alignInfo.align}
              className={`relative min-w-0 align-middle border-r border-line/70 ${alignInfo.rootClass}`.trim()}
              style={{
                paddingTop: cellY,
                paddingBottom: cellY,
                paddingRight: V3_VIEW.table.cellX,
                paddingLeft: isFirstCol
                  ? `calc(${V3_VIEW.table.cellX}px + var(--sg-dataview-gutter))`
                  : V3_VIEW.table.cellX,
              }}
            >
              <div className={`flex min-w-0 items-center ${alignInfo.justifyClass}`}>
                {isFirstCol ? (
                  <DragHandle
                    className="sg-dataview-row-handle"
                    label={`行「${schema.getTitle(obj)}」`}
                    disabled={!canReorderRows}
                    onPointerDown={(event) => {
                      if (!canReorderRows) return;
                      rowDrag.startPointerDrag(event, id);
                    }}
                    onKeyDown={(event) => {
                      if (!canReorderRows) return;
                      rowDrag.handleHandleKeyDown(event, id, `行「${schema.getTitle(obj)}」`);
                    }}
                    dragging={isDragging || rowDrag.keyboardId === id}
                  />
                ) : null}
                <FieldCell
                  schema={schema}
                  def={def}
                  obj={obj}
                  ctx={ctx}
                  size={isTitle ? 'title' : 'cell'}
                  align="field"
                  className={isTitle ? 'min-w-0 flex-1' : 'min-w-0'}
                />
              </div>
            </td>
          );
        })}
      </tr>
    );
  };

  return (
    <div
      ref={wrapperRef}
      data-dataview-table
      data-density={view.density}
      data-header-height={headerHeight}
      data-row-height={rowHeight}
      className="relative min-w-0"
    >
      {/* 手机 <md：卡片列表降级（同一 fieldDisplay 出口 + 同分组/折叠） */}
      <div
        data-dataview-table-cards
        className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface md:hidden"
      >
        {(() => {
          type CardEntry =
            | { kind: 'group'; value: string; label: string; count: number; collapsed: boolean }
            | { kind: 'row'; obj: T };
          const entries: CardEntry[] = [];
          if (groups) {
            for (const group of groups) {
              const collapsed =
                group.collapsed ?? isGroupCollapsed(view.collapsedGroups, group.value);
              entries.push({
                kind: 'group',
                value: group.value,
                label: group.label,
                count: group.items.length,
                collapsed,
              });
              if (!collapsed) for (const obj of group.items) entries.push({ kind: 'row', obj });
            }
          } else {
            for (const obj of orderedRows) entries.push({ kind: 'row', obj });
          }
          return entries.map((entry) => {
            if (entry.kind === 'group') {
              return (
                <div
                  key={`mgrp_${entry.value}`}
                  data-dataview-group-header={entry.value}
                  data-dataview-group-row={entry.value}
                  className="flex items-center bg-surface-3 px-3 py-1"
                >
                  <button
                    type="button"
                    data-group-toggle
                    aria-expanded={!entry.collapsed}
                    onClick={() => toggleGroup(entry.value)}
                    className="inline-flex min-w-0 items-center gap-1.5 text-meta font-semibold text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-sm"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform ${entry.collapsed ? '-rotate-90' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{entry.label}</span>
                    <span className="ml-0.5 text-meta font-normal tabular-nums">{entry.count}</span>
                  </button>
                </div>
              );
            }
            const obj = entry.obj;
            const id = schema.getId(obj);
            const titleDef = displayFields[0];
            const cardMeta = metaFields
              .map((def) => ({ def, disp: displayOf(schema, def, obj, ctx) }))
              .filter((entryMeta) => !entryMeta.disp.isPlaceholder)
              .slice(0, 4);
            return (
              <div key={id} data-object-row={id} data-dataview-card-row data-list-row className="bg-surface">
                <button
                  type="button"
                  onClick={() => onOpen(obj)}
                  className="flex min-h-11 w-full items-start gap-2 px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    {titleDef ? (
                      <FieldCell schema={schema} def={titleDef} obj={obj} ctx={ctx} size="title" align="inherit" />
                    ) : null}
                    {cardMeta.length > 0 ? (
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {cardMeta.map((entryMeta) => (
                          <FieldCell
                            key={entryMeta.def.key}
                            schema={schema}
                            def={entryMeta.def}
                            obj={obj}
                            ctx={ctx}
                            size="meta"
                            align="inherit"
                          />
                        ))}
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted/70" aria-hidden="true" />
                </button>
              </div>
            );
          });
        })()}
      </div>

      {/* 桌面 ≥md：紧凑表格（sticky 表头；窄表铺满 / 超宽渐隐提示） */}
      <div className="relative hidden min-w-0 md:block">
        <div ref={gridWrapRef} className="min-w-0 rounded-lg border border-line bg-surface">
          <table
            ref={tableRef}
            data-dataview-table-grid
            className="table-fixed border-collapse"
            style={{ width: `max(100%, ${totalWidth}px)`, minWidth: totalWidth }}
          >
            <colgroup>
              {displayFields.map((def, index) => (
                <col key={def.key} style={{ width: widths[index] }} />
              ))}
            </colgroup>
            <thead>
              <tr
                data-dataview-header
                style={{ height: headerHeight }}
                className="border-b border-line bg-surface-muted/40 text-meta text-ink-muted"
              >
                {displayFields.map((def, index) => {
                  const alignInfo = getCellAlign(def);
                  const isFirstCol = index === 0;
                  const rule = view.sort.find((r) => r.field === def.key);
                  const ariaSort = rule ? (rule.direction === 'asc' ? 'ascending' : 'descending') : 'none';
                  const isTitle = def.key === titleKey;
                  const currentWidth = widthOf(def);
                  const padLeft = isTitle && titleLeadingSlot > 0 ? titleLeadingSlot : 0;
                  return (
                    <th
                      key={def.key}
                      ref={(el) => {
                        if (el) headerRefs.current.set(def.key, el);
                        else headerRefs.current.delete(def.key);
                      }}
                      scope="col"
                      aria-sort={ariaSort}
                      data-drag-row
                      data-column-key={def.key}
                      data-column-align={alignInfo.align}
                      className={`sg-dataview-th relative h-full min-w-0 select-none border-r border-line/70 py-0 align-middle text-meta font-semibold text-ink-muted ${alignInfo.rootClass}`.trim()}
                      style={{
                        paddingLeft: isFirstCol
                          ? `calc(${V3_VIEW.table.cellX}px + var(--sg-dataview-gutter)${
                              padLeft > 0 ? ` + ${padLeft}px` : ''
                            })`
                          : V3_VIEW.table.cellX,
                        paddingRight: V3_VIEW.table.cellX,
                      }}
                    >
                      {!isTitle && !readOnly ? (
                        <DragHandle
                          className="sg-dataview-col-handle"
                          label={`列「${def.label}」`}
                          onPointerDown={(event) => colDrag.startPointerDrag(event, def.key)}
                          onKeyDown={(event) =>
                            colDrag.handleHandleKeyDown(event, def.key, `列「${def.label}」`)
                          }
                          dragging={colDragKey === def.key || colDrag.keyboardId === def.key}
                        />
                      ) : null}
                      <div className={`flex min-w-0 items-center ${alignInfo.justifyClass}`}>
                        <button
                          type="button"
                          onClick={() => cycleSort(def.key)}
                          data-column-sort={def.key}
                          aria-label={`按「${def.label}」排序`}
                          className={`min-w-0 flex-1 truncate text-meta font-semibold text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-sm ${alignInfo.textAlignClass}`.trim()}
                        >
                          {def.label}
                          {rule ? (
                            <span aria-hidden="true" className="ml-1 text-ink-secondary">
                              {rule.direction === 'asc' ? '↑' : '↓'}
                            </span>
                          ) : null}
                        </button>
                      </div>
                      {!readOnly ? (
                        <button
                          type="button"
                          data-col-resize-handle={def.key}
                          aria-label={`调整「${def.label}」列宽`}
                          title="拖拽调整列宽；双击自适应；←/→ ±8（Shift 32），Enter 自适应"
                          onPointerDown={(event) => startResize(event, def, currentWidth)}
                          onDoubleClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            commitWidth(def.key, autoFitColumnWidth(schema, def, rows, ctx));
                          }}
                          onKeyDown={(event) => handleResizeKeyDown(event, def, currentWidth)}
                          className="absolute right-0 top-0 z-[1] h-full w-2 cursor-col-resize border-0 bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 after:absolute after:right-0 after:top-1 after:bottom-1 after:w-px after:bg-transparent after:content-[''] hover:after:bg-accent/60"
                        />
                      ) : null}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {groups
                ? groups.map((group) => {
                    const collapsed =
                      group.collapsed ?? isGroupCollapsed(view.collapsedGroups, group.value);
                    return (
                      <Fragment key={`grp_${group.value}`}>
                        <GroupHeaderRow
                          group={group}
                          colCount={displayFields.length}
                          collapsed={collapsed}
                          onToggle={toggleGroup}
                        />
                        {collapsed ? null : group.items.map(renderRow)}
                      </Fragment>
                    );
                  })
                : orderedRows.map(renderRow)}
            </tbody>
          </table>
        </div>
        {overflowX ? (
          <div
            data-dataview-hscroll-hint="right"
            aria-hidden="true"
            className="sg-dataview-hscroll-hint"
          />
        ) : null}
      </div>

      {/* 落位指示：列拖拽（x）/ 行拖拽（y）/ 列宽（x） */}
      {colDrop && !colKbOrder ? (
        <DropIndicator
          axis="x"
          position={colDrop.x}
          span={headerHeight + 12}
          className="top-0"
          dataAttributes={{ 'data-col-drop': 'true' }}
        />
      ) : null}
      {rowDrop && !rowKbIds ? (
        <DropIndicator
          axis="y"
          position={rowDrop.y}
          className="left-0"
          dataAttributes={{ 'data-row-drop': 'true' }}
        />
      ) : null}
      {resize ? (
        <>
          <DropIndicator
            axis="x"
            position={resize.x}
            span={headerHeight}
            className="top-0"
            dataAttributes={{ 'data-col-resize-indicator': resize.key }}
          />
          <span
            data-col-resize-tooltip
            className="pointer-events-none absolute z-10 rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-meta tabular-nums text-ink-secondary shadow-[var(--sg-shadow-popover)]"
            style={{ left: resize.x + 6, top: 4 }}
          >
            {resize.width}px
          </span>
        </>
      ) : null}
      {kbIndicator ? (
        <DropIndicator
          axis={kbIndicator.axis}
          position={kbIndicator.position}
          span={kbIndicator.span}
          className={kbIndicator.axis === 'x' ? 'top-0' : 'left-0'}
          dataAttributes={{ 'data-keyboard-drop': 'true' }}
        />
      ) : null}

      {colDrag.liveRegion}
      {rowDrag.liveRegion}
    </div>
  );
}

function GroupHeaderRow<T extends ShiguangObject>({
  group,
  colCount,
  collapsed,
  onToggle,
}: {
  group: { value: string; label: string; items: T[] };
  colCount: number;
  collapsed: boolean;
  onToggle: (value: string) => void;
}) {
  return (
    <tr
      data-dataview-group-row={group.value}
      data-dataview-group-header={group.value}
      style={{ height: V3_VIEW.groupRowHeight }}
      className="border-b border-line/70 bg-surface-3 text-meta font-semibold text-ink-muted"
    >
      <td colSpan={colCount} className="px-3 align-middle">
        <button
          type="button"
          data-group-toggle
          aria-expanded={!collapsed}
          onClick={() => onToggle(group.value)}
          className="inline-flex min-w-0 items-center gap-1.5 rounded-sm text-meta font-semibold text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${collapsed ? '-rotate-90' : ''}`}
            aria-hidden="true"
          />
          <span className="truncate">{group.label}</span>
          <span className="ml-0.5 text-meta font-normal tabular-nums">{group.items.length}</span>
        </button>
      </td>
    </tr>
  );
}
