import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  KeyboardCode,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type ScreenReaderInstructions,
  type SensorDescriptor,
  type SensorOptions,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import { ChevronRight } from 'lucide-react';
import { DATA_BOARD, DATA_CARD } from '../../design/dataView';
import {
  applyBoardPending,
  boardColumnOfItem,
  resolveBoardDropTarget,
  type BoardPendingMoves,
} from './boardUtils';

export interface BoardColumn<T> {
  /** 列标识（同时作为 dnd-kit droppable id，必须稳定唯一）。 */
  id: string;
  /** 列头展示（StatusBadge / StatusCell / 文本）。 */
  label: ReactNode;
  /** 列头纯文本（无障碍播报用）；缺省回退到 id。 */
  ariaLabel?: string;
  /** 列头右侧附加信息（缺省为条目计数）。 */
  aside?: ReactNode;
  /** 列头右侧操作（如任务看板的「+」新建）。 */
  action?: ReactNode;
  /** Item 105：列折叠态（传 `onToggleCollapse` 时列头出现折叠按钮，折叠后隐藏列内卡片）。 */
  collapsed?: boolean;
  /** Item 105：折叠 / 展开该列（与 collapsed 成对使用）。 */
  onToggleCollapse?: () => void;
  items: readonly T[];
  /** 空列文案；缺省用 Board 级 emptyText / '暂无'。 */
  emptyText?: string;
}

export interface BoardProps<T> {
  /** 画布无障碍名称。 */
  ariaLabel: string;
  columns: readonly BoardColumn<T>[];
  getId: (item: T) => string;
  /** 卡片内容（不含外壳；外壳由 Board 统一渲染，保证全站看板同一套卡片外观）。 */
  renderCard: (item: T) => ReactNode;
  /** 卡片纯文本（无障碍播报用）；缺省回退到 id。 */
  getItemLabel?: (item: T) => string;
  /** 点击卡片（键盘 Enter 同）。 */
  onOpen?: (item: T) => void;
  /** 跨列落位：宿主负责持久化；缺省时看板为只读（不可拖拽）。 */
  onMove?: (item: T, fromColumnId: string, toColumnId: string) => void | Promise<void>;
  /** 画布排布：scroll = 横向滚动定宽列；grid = 响应式等分网格。 */
  layout?: 'scroll' | 'grid';
  /** grid 模式的响应式列数 class（默认 2/4 列）。 */
  gridClass?: string;
  /** scroll 模式的列宽 class（默认 264px）。 */
  columnWidthClass?: string;
  /** Item 115（P1-1）：每列固定宽度（px，按 column.id）；缺省列仍用 columnWidthClass。 */
  columnWidths?: Partial<Record<string, number>>;
  /** Item 115（P1-1）：拖拽列右边界调宽后回调（仅传入时才渲染拖拽手柄）。 */
  onColumnWidthChange?: (columnId: string, width: number) => void;
  /** Item 115（P1-1）：双击列边界恢复该列默认自适应宽度。 */
  onColumnWidthReset?: (columnId: string) => void;
  /** 列宽拖拽范围（px，默认 220–560）。 */
  columnMinWidth?: number;
  columnMaxWidth?: number;
  /** Item 105：卡片密度（默认 comfortable；compact 收紧卡片内边距与行距）。 */
  cardDensity?: 'comfortable' | 'compact';
  /** 全局空列文案（默认「暂无」）。 */
  emptyText?: string;
  /** 挂到画布根节点的 data 属性集合（如 { 'data-task-board': 'true' }）。 */
  dataAttributes?: Record<string, string>;
  className?: string;
  testId?: string;
  /**
   * 单列首屏最多渲染卡片数（默认 60）；超过时列尾出现「显示更多」按钮分批追加。
   * 大数据量（数百 / 上千卡）时不一次性挂载整列 DOM，保证首屏渲染与滚动流畅。
   * 传 0 表示不分批（全量渲染）。
   */
  pageSize?: number;
}

const COLUMN_DROPPABLE_PREFIX = 'column:';

function stripColumnPrefix(id: string | null | undefined): string | null {
  if (!id) return null;
  return id.startsWith(COLUMN_DROPPABLE_PREFIX) ? id.slice(COLUMN_DROPPABLE_PREFIX.length) : id;
}

const screenReaderInstructions: ScreenReaderInstructions = {
  draggable:
    '按空格键拿起卡片，用左右方向键移到相邻列，再按空格或回车放下；按 Esc 取消。按回车打开卡片详情。',
};

/** 卡片外壳：统一圆角 / 边线 / 内边距 / hover / focus / 拖拽占位态。 */
interface BoardCardShellProps {
  id: string;
  itemLabel: string;
  columnLabel: string;
  interactive: boolean;
  compact?: boolean;
  /** 稳定回调（收 itemId）：保证 memo 的卡片在拖拽 pending 重排时不被全量重渲染。 */
  onOpenItem?: (id: string) => void;
  suppressClickRef: { current: boolean };
  children: ReactNode;
}

const BoardCardShell = memo(function BoardCardShell({
  id,
  itemLabel,
  columnLabel,
  interactive,
  compact = false,
  onOpenItem,
  suppressClickRef,
  children,
}: BoardCardShellProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id,
    disabled: !interactive,
    data: { itemLabel },
  });

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      // 卡片内的按钮 / 复选框 / 展开控件（data-board-no-drag）不触发拖拽。
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-board-no-drag]')) return;
      listeners?.onPointerDown?.(event);
    },
    [listeners]
  );

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key === KeyboardCode.Enter && !event.nativeEvent.isComposing) {
        event.preventDefault();
        if (!suppressClickRef.current) onOpenItem?.(id);
        return;
      }
      listeners?.onKeyDown?.(event);
    },
    [listeners, onOpenItem, suppressClickRef, id]
  );

  const className = [
    compact ? DATA_CARD.baseCompact : DATA_CARD.base,
    isDragging ? DATA_CARD.placeholder : '',
    interactive ? `${DATA_CARD.interactive} active:cursor-grabbing` : '',
  ]
    .join(' ')
    .trim();

  return (
    <article
      ref={setNodeRef}
      data-object-row={id}
      data-board-card={id}
      data-board-dragging={isDragging ? 'true' : undefined}
      {...attributes}
      role="button"
      tabIndex={0}
      aria-label={
        interactive
          ? `${itemLabel}（${columnLabel}列，可拖拽换列；空格拿起，方向键移动，回车打开）`
          : `${itemLabel}（${columnLabel}列）`
      }
      style={interactive ? { touchAction: 'manipulation' } : undefined}
      onClick={() => {
        if (suppressClickRef.current || isDragging) return;
        onOpenItem?.(id);
      }}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      {...(listeners
        ? Object.fromEntries(
            Object.entries(listeners).filter(([key]) => key !== 'onPointerDown' && key !== 'onKeyDown')
          )
        : {})}
      className={className}
    >
      {children}
    </article>
  );
});

interface BoardColumnViewProps<T> {
  column: BoardColumn<T>;
  cards: ReactNode;
  interactive: boolean;
  emptyText: string;
  dropping: boolean;
  hiddenCount: number;
  onShowMore?: () => void;
}

function BoardColumnView<T>({
  column,
  cards,
  interactive,
  emptyText,
  dropping,
  hiddenCount,
  onShowMore,
}: BoardColumnViewProps<T>) {
  const labelText = column.ariaLabel ?? column.id;
  const collapsed = column.collapsed === true;
  const { setNodeRef, isOver } = useDroppable({
    id: `${COLUMN_DROPPABLE_PREFIX}${column.id}`,
    // Item 115（P1-1）：折叠列不可拖入（禁用 droppable 热区 + 列内明确提示）。
    disabled: !interactive || collapsed,
    data: { columnLabel: labelText },
  });
  return (
    <section
      data-board-column={column.id}
      data-board-column-over={isOver && dropping ? 'true' : undefined}
      data-board-collapsed={collapsed ? 'true' : undefined}
      aria-label={`${labelText}列，${column.items.length} 项${collapsed ? '（已折叠）' : ''}`}
      className={`${DATA_BOARD.column}${isOver && dropping ? ` ${DATA_BOARD.columnOver}` : ''}`}
    >
      <header className={DATA_BOARD.columnHeader}>
        <span className="inline-flex min-w-0 items-center gap-2">
          {column.onToggleCollapse && (
            <button
              type="button"
              data-board-column-toggle={column.id}
              aria-expanded={!collapsed}
              aria-label={`${collapsed ? '展开' : '折叠'}${labelText}列`}
              title={collapsed ? '展开此列' : '折叠此列'}
              onClick={column.onToggleCollapse}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
            >
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform duration-150 ${collapsed ? '' : 'rotate-90'}`}
                aria-hidden="true"
              />
            </button>
          )}
          {column.label}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {column.aside ?? <span className={DATA_BOARD.columnCount}>{column.items.length}</span>}
          {column.action}
        </span>
      </header>
      {collapsed && (
        <p
          data-board-collapsed-hint={column.id}
          className="rounded-md border border-dashed border-line px-2 py-2 text-center text-meta leading-4 text-ink-muted"
        >
          已折叠 · 不可拖入，展开后可接收卡片
        </p>
      )}
      {!collapsed && (
        <div ref={setNodeRef} className={DATA_BOARD.columnBody}>
          {column.items.length === 0 && !isOver ? (
            <p className={DATA_BOARD.emptyColumn}>{column.emptyText ?? emptyText}</p>
          ) : null}
          {cards}
          {hiddenCount > 0 && onShowMore && (
            <button
              type="button"
              data-board-more={column.id}
              onClick={onShowMore}
              className="inline-flex h-8 w-full items-center justify-center rounded-md border border-dashed border-line text-meta leading-4 text-ink-muted transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
              aria-label={`${labelText}列还有 ${hiddenCount} 张卡片，显示更多`}
            >
              显示更多（还有 {hiddenCount} 张）
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * 共享看板（Kanban）视图 —— 全站唯一看板实现。
 *
 * 交互由 `@dnd-kit/core` 驱动（MIT）：鼠标拖拽（位移 6px 起拖，不抢点击）、
 * 触屏长按拖拽（220ms / 8px 容差）、键盘（空格拿起 → 方向键换列 → 空格/回车
 * 放下 → Esc 取消，aria-live 中文播报）。所有数据列由宿主传入，卡片内容由
 * `renderCard` 提供，外壳 / 占位 / overlay / 列壳统一走 `DATA_BOARD`/`DATA_CARD`。
 */
export function Board<T>({
  ariaLabel,
  columns,
  getId,
  renderCard,
  getItemLabel,
  onOpen,
  onMove,
  layout = 'scroll',
  gridClass = 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4',
  columnWidthClass = 'w-[260px] sm:w-[276px]',
  columnWidths,
  onColumnWidthChange,
  onColumnWidthReset,
  columnMinWidth = 220,
  columnMaxWidth = 560,
  cardDensity = 'comfortable',
  emptyText = '暂无',
  dataAttributes,
  className = '',
  testId,
  pageSize = 60,
}: BoardProps<T>) {
  const interactive = Boolean(onMove);
  const [pending, setPending] = useState<BoardPendingMoves>({});
  const [activeId, setActiveId] = useState<string | null>(null);
  const [visibleCounts, setVisibleCounts] = useState<Record<string, number>>({});
  const [activeWidth, setActiveWidth] = useState<number | null>(null);
  const suppressClickRef = useRef(false);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const columnsRef = useRef(columns);
  columnsRef.current = columns;

  // 宿主重新派生列（持久化回来 / 筛选变化）后清理乐观待定映射与分批计数。
  useEffect(() => {
    setPending((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    setVisibleCounts((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    if (pendingTimerRef.current) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, [columns]);

  useEffect(
    () => () => {
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    },
    []
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates as KeyboardCoordinateGetter,
      keyboardCodes: {
        start: [KeyboardCode.Space],
        cancel: [KeyboardCode.Esc],
        end: [KeyboardCode.Space, KeyboardCode.Enter],
      },
    })
  ) as SensorDescriptor<SensorOptions>[];

  const effectiveColumns = useMemo<BoardColumn<T>[]>(() => {
    const moved = applyBoardPending(columns, pending, getId);
    return moved.map((col, index) => ({ ...columns[index]!, items: col.items }));
  }, [columns, pending, getId]);

  const itemById = useMemo(() => {
    const map = new Map<string, T>();
    for (const col of columns) for (const item of col.items) map.set(getId(item), item);
    return map;
  }, [columns, getId]);
  const itemByIdRef = useRef(itemById);
  itemByIdRef.current = itemById;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const handleOpenItem = useCallback((id: string) => {
    const item = itemByIdRef.current.get(id);
    if (item) onOpenRef.current?.(item);
  }, []);

  const columnLabelOf = useCallback(
    (columnId: string) => {
      const key = stripColumnPrefix(columnId) ?? columnId;
      return columns.find((col) => col.id === key)?.ariaLabel ?? key;
    },
    [columns]
  );

  const labelOf = useCallback(
    (itemId: string) => {
      const item = itemById.get(itemId);
      if (!item) return itemId;
      return getItemLabel ? getItemLabel(item) : getId(item);
    },
    [itemById, getItemLabel, getId]
  );

  const findItem = useCallback(
    (itemId: string): T | undefined => itemById.get(itemId),
    [itemById]
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    suppressClickRef.current = false;
    setActiveId(String(event.active.id));
    const width = event.active.rect.current.initial?.width ?? null;
    setActiveWidth(width && width > 0 ? width : null);
  }, []);

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const { active, over } = event;
      if (!over) return;
      const id = String(active.id);
      const target = resolveBoardDropTarget(
        columnsRef.current,
        stripColumnPrefix(String(over.id)),
        getId,
        {}
      );
      if (!target) return;
      setPending((prev) => (prev[id] === target ? prev : { ...prev, [id]: target }));
    },
    [getId]
  );

  const finishDrag = useCallback(
    (event: DragEndEvent | null) => {
      const id = activeId;
      setActiveId(null);
      setActiveWidth(null);
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
      if (!id) {
        setPending({});
        return;
      }
      const overId = stripColumnPrefix(event?.over ? String(event.over.id) : null);
      const target = resolveBoardDropTarget(
        columnsRef.current,
        overId,
        getId,
        pending
      ) ?? pending[id] ?? boardColumnOfItem(columnsRef.current, id, getId);
      const source = boardColumnOfItem(columnsRef.current, id, getId);
      setPending((prev) => (target ? { ...prev, [id]: target } : {}));
      if (!onMove || !target || !source || target === source) {
        // 同列或无效落点：还原为 props 派生顺序。
        setPending({});
        return;
      }
      const item = findItem(id);
      if (item) void onMove(item, source, target);
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = setTimeout(() => {
        pendingTimerRef.current = null;
        setPending({});
      }, 2200);
    },
    [activeId, pending, getId, onMove, findItem]
  );

  const handleDragCancel = useCallback(() => {
    setActiveId(null);
    setActiveWidth(null);
    setPending({});
  }, []);

  const [resizing, setResizing] = useState<{ id: string; width: number } | null>(null);
  const activeItem = activeId ? findItem(activeId) : undefined;

  /** Item 115（P1-1）：拖动列右边界调宽（拖动中本地预览，松手后一次回调持久化）。 */
  const handleColumnResizeStart = useCallback(
    (event: ReactPointerEvent<HTMLElement>, columnId: string, labelText: string) => {
      if (!onColumnWidthChange) return;
      event.preventDefault();
      event.stopPropagation();
      const wrapper = event.currentTarget.closest('[data-board-column-wrapper]') as HTMLElement | null;
      const startX = event.clientX;
      const startWidth =
        wrapper?.getBoundingClientRect().width ?? columnWidths?.[columnId] ?? 280;
      let last = Math.round(startWidth);
      const clamp = (value: number) =>
        Math.min(columnMaxWidth, Math.max(columnMinWidth, Math.round(value)));
      const onMove = (e: PointerEvent) => {
        last = clamp(startWidth + (e.clientX - startX));
        setResizing({ id: columnId, width: last });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setResizing(null);
        onColumnWidthChange(columnId, last);
      };
      // 键盘：←/→ 每次 16px（与指针拖拽同一钳制范围）。
      void labelText;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [onColumnWidthChange, columnWidths, columnMinWidth, columnMaxWidth]
  );

  const announcements = useMemo<Announcements>(
    () => ({
      onDragStart: ({ active }) =>
        `已拿起「${labelOf(String(active.id))}」`,
      onDragOver: ({ active, over }) =>
        over
          ? `「${labelOf(String(active.id))}」移到 ${columnLabelOf(String(over.id))} 列`
          : `「${labelOf(String(active.id))}」在画布中移动`,
      onDragEnd: ({ active, over }) =>
        over
          ? `「${labelOf(String(active.id))}」已放到 ${columnLabelOf(String(over.id))} 列`
          : `「${labelOf(String(active.id))}」已放下`,
      onDragCancel: ({ active }) => `已取消移动「${labelOf(String(active.id))}」`,
    }),
    [labelOf, columnLabelOf]
  );

  // 卡片正文按条目引用缓存：拖拽跨列（pending / 列重排）时不重新创建未变条目的
  // 元素，React 可直接跳过其子树（几百卡场景显著降低重渲染成本）。
  const cardContentCacheRef = useRef(new Map<string, { item: T; node: ReactNode }>());
  const renderCardRef = useRef(renderCard);

  const cardsByColumn = useMemo(() => {
    const cache = cardContentCacheRef.current;
    if (renderCardRef.current !== renderCard) {
      cache.clear();
      renderCardRef.current = renderCard;
    }
    const map = new Map<string, { cards: ReactNode[]; hidden: number }>();
    for (const col of effectiveColumns) {
      const limit = pageSize > 0 ? visibleCounts[col.id] ?? pageSize : col.items.length;
      const shown = col.items.slice(0, limit);
      const hidden = Math.max(col.items.length - shown.length, 0);
      map.set(
        col.id,
        { hidden, cards: shown.map((item) => {
          const id = getId(item);
          const label = getItemLabel ? getItemLabel(item) : id;
          let cached = cache.get(id);
          if (!cached || cached.item !== item) {
            cached = { item, node: renderCard(item) };
            cache.set(id, cached);
          }
          return (
            <BoardCardShell
              key={id}
              id={id}
              itemLabel={label}
              columnLabel={col.ariaLabel ?? col.id}
              interactive={interactive}
              compact={cardDensity === 'compact'}
              onOpenItem={onOpen ? handleOpenItem : undefined}
              suppressClickRef={suppressClickRef}
            >
              {cached.node}
            </BoardCardShell>
          );
        }) },
      );
    }
    return map;
  }, [effectiveColumns, getId, getItemLabel, handleOpenItem, onOpen, renderCard, interactive, cardDensity, pageSize, visibleCounts]);

  const canvasClass =
    layout === 'grid'
      ? `${DATA_BOARD.grid} ${gridClass}`
      : DATA_BOARD.scroll;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={(e) => finishDrag(e)}
      onDragCancel={handleDragCancel}
      accessibility={{
        announcements,
        screenReaderInstructions,
      }}
    >
      <div
        data-board-scroll={layout === 'scroll' ? '' : undefined}
        data-board-layout={layout}
        data-testid={testId}
        {...dataAttributes}
        aria-label={ariaLabel}
        className={`${canvasClass} ${className}`.trim()}
      >
        {effectiveColumns.map((col) => {
          const sourceColumn = columns.find((c) => c.id === col.id);
          if (!sourceColumn) return null;
          const explicitWidth =
            resizing?.id === col.id ? resizing.width : columnWidths?.[col.id];
          const hasFixedWidth = layout === 'scroll' && typeof explicitWidth === 'number';
          const labelText = sourceColumn.ariaLabel ?? col.id;
          return (
            <div
              key={col.id}
              data-board-column-wrapper={col.id}
              data-board-column-width={hasFixedWidth ? Math.round(explicitWidth as number) : undefined}
              style={
                hasFixedWidth
                  ? { width: explicitWidth as number, flex: '0 0 auto' }
                  : undefined
              }
              className={
                layout === 'scroll'
                  ? `group/col relative shrink-0 ${hasFixedWidth ? '' : columnWidthClass}`
                  : 'relative min-w-0'
              }
            >
              <BoardColumnView
                column={{ ...sourceColumn, items: col.items }}
                cards={cardsByColumn.get(col.id)?.cards ?? []}
                hiddenCount={cardsByColumn.get(col.id)?.hidden ?? 0}
                onShowMore={
                  pageSize > 0
                    ? () =>
                        setVisibleCounts((prev) => ({
                          ...prev,
                          [col.id]: (prev[col.id] ?? pageSize) + pageSize,
                        }))
                    : undefined
                }
                interactive={interactive}
                emptyText={emptyText}
                dropping={activeId !== null}
              />
              {layout === 'scroll' && onColumnWidthChange && (
                <span
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={`调整${labelText}列宽`}
                  aria-valuemin={columnMinWidth}
                  aria-valuemax={columnMaxWidth}
                  aria-valuenow={Math.round(
                    typeof explicitWidth === 'number' ? explicitWidth : 0
                  )}
                  title={`拖动调整「${labelText}」列宽（键盘 ←/→，双击恢复自适应）`}
                  tabIndex={0}
                  data-board-column-resizer={col.id}
                  data-resizing={resizing?.id === col.id ? 'true' : undefined}
                  onPointerDown={(e) => handleColumnResizeStart(e, col.id, labelText)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onColumnWidthReset?.(col.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                    e.preventDefault();
                    const base =
                      typeof explicitWidth === 'number' ? explicitWidth : 300;
                    const next = Math.min(
                      columnMaxWidth,
                      Math.max(columnMinWidth, base + (e.key === 'ArrowRight' ? 16 : -16))
                    );
                    onColumnWidthChange(col.id, next);
                  }}
                  className="absolute -right-2 bottom-0 top-0 z-10 flex w-3 cursor-col-resize touch-none items-center justify-center focus-visible:outline-none"
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none w-0.5 rounded-full transition-colors ${
                      resizing?.id === col.id
                        ? 'h-full bg-accent-solid'
                        : 'h-full bg-transparent group-hover/col:bg-line-strong'
                    }`}
                  />
                </span>
              )}
            </div>
          );
        })}
      </div>
      <DragOverlay dropAnimation={null} zIndex={60}>
        {activeId && activeItem ? (
          <div
            className={DATA_CARD.overlay}
            style={{ width: activeWidth ?? 260 }}
            data-board-overlay={activeId}
          >
            {renderCard(activeItem)}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

/** 卡片内标题（统一 14px medium、单行截断；muted 供已关闭条目使用）。 */
export function BoardCardTitle({ children, muted = false, title }: { children: ReactNode; muted?: boolean; title?: string }) {
  return (
    <h3 className={muted ? DATA_CARD.titleMuted : DATA_CARD.title} title={title}>
      {children}
    </h3>
  );
}

/** 卡片内一行元信息（统一 12px muted、单行）。 */
export function BoardCardMeta({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`${DATA_CARD.meta} ${className}`.trim()}>{children}</div>;
}
