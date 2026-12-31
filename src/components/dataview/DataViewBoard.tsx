/**
 * DataView 看板视图（design.md §24.3 / §24.7 / §24.8 / §24.8.1 · Item 134 / Item 153）。
 *
 * - 分组字段统一由纯函数 `boardColumnField(schema, view)` 解析（view.groupBy → schema.boardField
 *   → groupable[0]）；无可用分组字段时渲染只读/不可用空态并给出原因（`boardGroupHint`），
 *   不渲染任何拖拽手柄，也不误显示空列；
 * - 可写能力统一由 `boardWritable(schema, view, canMutate)` 判定（`writableFields` 限定 +
 *   字段 writable + 写入口存在）；不可写（只读对象 / writableFields 为空 / 只读模式）→ 只读分列；
 * - 列宽 280–320，gap 12；列头 32 + 计数 tabular + 折叠（`view.collapsedColumns` 持久化，
 *   兼容旧 `shiguang_board_*` 种子）；卡片 padding 12、标题 14/500 两行截断、meta 12/400
 *   （全部走 fieldDisplay，不重复展示分组字段）；标题前 / 徽标 / 字段 affix 消费 schema hooks；
 * - 跨列拖拽 → 写对象字段（`schema.writeField` / `onMutate`）；列内排序 → `manualOrder`；
 * - 实时落位：目标列高亮（DropIndicator targetBorder → data-drop-target）+ 卡片间插入线；
 * - 键盘：Space/Enter 拿起 → ←/→ 换列、↑/↓ 换位 → Space/Enter 放下 → Esc 取消；aria-live 播报；
 * - 每列分批 60 + 「显示更多（还有 N 张）」；空列虚线「暂无」。
 */
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { V3_VIEW } from '../../design/v3Tokens';
import { STATUS_TONE_CLASS } from '../../design/designTokens';
import { DragHandle } from './DragHandle';
import { DropIndicator } from './DropIndicator';
import { useDataViewDrag } from './useDataViewDrag';
import { FieldCell, alignClassOf } from './DataViewFieldCells';
import {
  BOARD_NO_GROUP_FIELD_REASON,
  boardColumnField,
  boardGroupHint,
  boardWritable,
  displayOf,
  findFieldDef,
  groupRowsByField,
  moveIdToPosition,
  normalizedFieldKeyValue,
  resolveInsertIndex,
  resolveViewFields,
  titleKeyOf,
  updateManualOrderForMove,
} from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';
import type { ViewConfig } from '../../utils/viewConfig';

export interface DataViewBoardProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onViewChange: (patch: ViewConfigPatch) => void;
  onOpen: (obj: T) => void;
  onMutate?: (obj: T, fieldKey: string, value: string) => void | Promise<void>;
  readOnly?: boolean;
}

interface BoardDragState {
  id: string;
  label: string;
  sourceCol: string;
  targetCol: string;
  boundary: number;
  pointerX: number;
  pointerY: number;
  keyboard: boolean;
}

/** 字段展示 + schema.renderFieldAffix 消费（affix 非 null 时作为该字段值的展示覆盖）。 */
function HookedFieldCell<T extends ShiguangObject>({
  schema,
  def,
  obj,
  ctx,
  size = 'cell',
  align = 'field',
  className = '',
}: {
  schema: ObjectViewSchema<T>;
  def: ViewFieldDef<T>;
  obj: T;
  ctx: FieldDisplayContext;
  size?: 'title' | 'cell' | 'meta';
  align?: 'inherit' | 'field';
  className?: string;
}): ReactNode {
  const affix = schema.renderFieldAffix?.(def.key, obj, ctx) ?? null;
  if (affix === null || affix === undefined) {
    return (
      <FieldCell
        schema={schema}
        def={def}
        obj={obj}
        ctx={ctx}
        size={size}
        align={align}
        className={className}
      />
    );
  }
  const alignClass = align === 'field' ? alignClassOf(def) : '';
  return (
    <span
      data-field-key={def.key}
      data-field-kind={def.kind}
      data-field-affix="true"
      className={`inline-flex min-w-0 max-w-full items-center ${alignClass} ${className}`.trim()}
    >
      {affix}
    </span>
  );
}

/** 看板只读提示文案（只读模式 / 无写入口 / writableFields 未含当前分组字段）。 */
function boardReadOnlyHint<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  groupField: string | null,
  readOnly: boolean,
  canMutate: boolean
): string | null {
  if (!groupField) return null;
  if (readOnly) return '当前为只读模式 · 看板不可拖拽';
  if (boardWritable(schema, { groupBy: groupField }, canMutate)) return null;
  const def = findFieldDef(schema, groupField);
  const writableSet = schema.writableFields ?? [];
  if (!canMutate || writableSet.length === 0) return '只读看板（该对象没有可写的状态字段）';
  if (def?.writable === false) return '只读看板（该字段不可写回）';
  return '只读看板（当前分组字段不在可写字段内）';
}

export function DataViewBoard<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onViewChange,
  onOpen,
  onMutate,
  readOnly = false,
}: DataViewBoardProps<T>) {
  const boardRef = useRef<HTMLDivElement | null>(null);
  const titleKey = titleKeyOf(schema);
  const hint = useMemo(() => boardGroupHint(schema, view), [schema, view]);
  const groupField = hint.field ?? boardColumnField(schema, view);
  const groupDef = findFieldDef(schema, groupField);
  const canMutate = !readOnly && Boolean(onMutate ?? schema.writeField);
  const writable = boardWritable(schema, view, canMutate);
  const readonlyHint = boardReadOnlyHint(schema, groupField, readOnly, canMutate);

  const columns = useMemo(
    () => groupRowsByField(schema, rows, groupField, { keepEmpty: true }),
    [schema, rows, groupField]
  );
  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  const cardFields = resolved.visible
    .filter((f) => f.key !== titleKey && f.key !== groupField)
    .slice(0, 4);
  const titleDef = resolved.fields.find((f) => f.key === titleKey) ?? resolved.fields[0] ?? null;

  const collapsed = new Set(view.collapsedColumns ?? []);
  const pageSize = view.pageSize || V3_VIEW.board.pageSize;
  const [limits, setLimits] = useState<Record<string, number>>({});

  const latest = useRef({ rows, columns, view, groupDef, groupField, writable, cardFields });
  latest.current = { rows, columns, view, groupDef, groupField, writable, cardFields };

  // ── 拖拽状态（pointer / keyboard 统一：{id, targetCol, boundary}） ─────────
  const dragRef = useRef<BoardDragState | null>(null);
  const [drag, setDrag] = useState<BoardDragState | null>(null);
  const setDragBoth = (next: BoardDragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };

  const colLabelOf = (value: string | null | undefined): string =>
    latest.current.columns.find((c) => c.value === value)?.label ?? '未设置';

  const sourceColOf = (obj: T): string =>
    latest.current.groupDef ? normalizedFieldKeyValue(schema, latest.current.groupDef, obj) : '';

  const computePointerTarget = (clientX: number, clientY: number) => {
    const board = boardRef.current;
    if (!board) return null;
    const colEls = [...board.querySelectorAll<HTMLElement>('[data-board-column]')];
    if (colEls.length === 0) return null;
    let best: { value: string; dist: number } | null = null;
    for (const el of colEls) {
      const rect = el.getBoundingClientRect();
      const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
      const value = el.dataset.boardColumn ?? '';
      if (!best || dx < best.dist) best = { value, dist: dx };
    }
    if (!best) return null;
    const targetEl = colEls.find((el) => el.dataset.boardColumn === best!.value);
    if (!targetEl) return null;
    const cardEls = [...targetEl.querySelectorAll<HTMLElement>('[data-board-card]')];
    const centers = cardEls.map((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
    return { targetCol: best.value, boundary: resolveInsertIndex(clientY, centers) };
  };

  const applyDrop = (state: BoardDragState | null) => {
    if (!state) return;
    const { groupDef: def, groupField: fieldKey, writable: canWrite } = latest.current;
    if (!def || !fieldKey || !canWrite) return;
    const obj = latest.current.rows.find((r) => schema.getId(r) === state.id);
    if (!obj) return;
    const sourceCol = sourceColOf(obj);
    const colChanged = state.targetCol !== sourceCol;
    if (colChanged && canWrite) {
      const mutate = onMutate ?? schema.writeField;
      if (mutate) void mutate(obj, fieldKey, state.targetCol);
    }
    if ((latest.current.view.sort?.length ?? 0) === 0) {
      const targetItems = latest.current.columns.find((c) => c.value === state.targetCol)?.items ?? [];
      const targetIds = targetItems.map((item) => schema.getId(item));
      const orderedIds =
        colChanged || !targetIds.includes(state.id) ? [...targetIds, state.id] : targetIds;
      const nextColIds = moveIdToPosition(orderedIds, state.id, state.boundary);
      if (nextColIds.join('|') !== targetIds.join('|')) {
        const nextManual = updateManualOrderForMove(
          latest.current.view.manualOrder,
          orderedIds,
          state.id,
          state.boundary
        );
        onViewChange({ manualOrder: nextManual });
      }
    }
  };

  const boardDrag = useDataViewDrag({
    axis: 'x',
    autoScroll: true,
    formatAnnounce: (event) => {
      const state = dragRef.current;
      if (event.type === 'grab') return `已拿起卡片 ${event.label ?? event.id ?? ''}`.trim();
      if (event.type === 'move') {
        return `卡片 ${event.label ?? event.id ?? ''} 移动到「${colLabelOf(state?.targetCol)}」第 ${(state?.boundary ?? 0) + 1} 位`;
      }
      if (event.type === 'drop') return `已放下卡片 ${event.label ?? event.id ?? ''}`;
      return '已取消拖拽';
    },
    onDragStart: (info) => {
      if (!latest.current.writable) return;
      const obj = latest.current.rows.find((r) => schema.getId(r) === info.id);
      if (!obj) return;
      const sourceCol = sourceColOf(obj);
      const sourceItems = latest.current.columns.find((c) => c.value === sourceCol)?.items ?? [];
      const boundary = Math.max(0, sourceItems.findIndex((item) => schema.getId(item) === info.id));
      setDragBoth({
        id: schema.getId(obj),
        label: schema.getTitle(obj),
        sourceCol,
        targetCol: sourceCol,
        boundary,
        pointerX: info.clientX,
        pointerY: info.clientY,
        keyboard: false,
      });
    },
    onDragMove: (info) => {
      const prev = dragRef.current;
      if (!prev) return;
      const target = computePointerTarget(info.clientX, info.clientY);
      setDragBoth({
        ...prev,
        targetCol: target?.targetCol ?? prev.targetCol,
        boundary: target?.boundary ?? prev.boundary,
        pointerX: info.clientX,
        pointerY: info.clientY,
      });
    },
    onDrop: () => {
      const state = dragRef.current;
      setDragBoth(null);
      applyDrop(state);
    },
    onCancel: () => setDragBoth(null),
    onKeyboardGrab: (id) => {
      if (!id || !latest.current.writable) return;
      const obj = latest.current.rows.find((r) => schema.getId(r) === id);
      if (!obj) return;
      const sourceCol = sourceColOf(obj);
      const sourceItems = latest.current.columns.find((c) => c.value === sourceCol)?.items ?? [];
      const boundary = Math.max(0, sourceItems.findIndex((item) => schema.getId(item) === id));
      setDragBoth({
        id,
        label: schema.getTitle(obj),
        sourceCol,
        targetCol: sourceCol,
        boundary,
        pointerX: 0,
        pointerY: 0,
        keyboard: true,
      });
    },
    onKeyboardMove: (step, id) => {
      const prev = dragRef.current;
      if (!prev || !id) return;
      const colIndex = latest.current.columns.findIndex((c) => c.value === prev.targetCol);
      const nextIndex = Math.max(0, Math.min(latest.current.columns.length - 1, colIndex + step));
      const nextCol = latest.current.columns[nextIndex];
      if (!nextCol) return;
      const boundary = Math.min(prev.boundary, nextCol.items.length);
      setDragBoth({ ...prev, targetCol: nextCol.value, boundary });
    },
    onKeyboardDrop: () => {
      const state = dragRef.current;
      setDragBoth(null);
      applyDrop(state);
    },
    onKeyboardCancel: () => setDragBoth(null),
  });

  const handleCardKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    id: string,
    label: string
  ) => {
    const state = dragRef.current;
    if (boardDrag.keyboardId === id && state && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      event.stopPropagation();
      const col = latest.current.columns.find((c) => c.value === state.targetCol);
      const max = col
        ? col.items.filter((item) => schema.getId(item) !== id).length
        : 0;
      const boundary = Math.max(0, Math.min(max, state.boundary + (event.key === 'ArrowDown' ? 1 : -1)));
      setDragBoth({ ...state, boundary });
      boardDrag.announceMessage(
        `卡片 ${label} 移动到「${colLabelOf(state.targetCol)}」第 ${boundary + 1} 位`
      );
      return;
    }
    boardDrag.handleHandleKeyDown(event, id, label);
  };

  const toggleCollapse = (value: string) => {
    const set = new Set(view.collapsedColumns ?? []);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    onViewChange({ collapsedColumns: [...set] });
  };

  // 插入线 y（相对目标列 body)
  const insertionY = (colValue: string, boundary: number): number => {
    const board = boardRef.current;
    if (!board) return 0;
    const colEl = board.querySelector<HTMLElement>(`[data-board-column="${CSS.escape(colValue)}"]`);
    const body = colEl?.querySelector<HTMLElement>('[data-board-column-body]');
    if (!body) return 0;
    const bodyTop = body.getBoundingClientRect().top;
    const cards = [...body.querySelectorAll<HTMLElement>('[data-board-card]')].filter(
      (el) => el.dataset.boardCard !== drag?.id
    );
    if (cards.length === 0) return 4;
    const rects = cards.map((el) => el.getBoundingClientRect());
    if (boundary <= 0) return rects[0]!.top - bodyTop;
    if (boundary >= rects.length) return rects[rects.length - 1]!.bottom - bodyTop;
    return (rects[boundary - 1]!.bottom + rects[boundary]!.top) / 2 - bodyTop;
  };

  // ── 无可用分组字段：只读 / 置灰空态（不渲染空列 / 拖拽手柄） ──────────────
  if (!hint.available || !groupField) {
    return (
      <div
        ref={boardRef}
        data-dataview-board
        data-dataview-board-unavailable="true"
        data-dataview-board-empty
        className="relative min-w-0"
      >
        <div
          data-board-unavailable-state
          className="flex min-h-[160px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong bg-canvas/40 px-4 py-8 text-center"
        >
          <p className="text-body font-medium text-ink-secondary">该对象无可用状态字段</p>
          <p data-board-unavailable-reason className="text-meta text-ink-muted">
            {hint.reason ?? BOARD_NO_GROUP_FIELD_REASON}
          </p>
          <p data-board-unavailable-hint className="text-meta text-ink-muted">
            看板不可用 · 请在工具栏选择支持分组的视图或为该对象补齐枚举 / 状态字段。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div ref={boardRef} data-dataview-board className="relative min-w-0">
      {readonlyHint ? (
        <p data-dataview-board-readonly-hint className="pb-2 text-meta text-ink-muted">
          {readonlyHint}
        </p>
      ) : null}
      <div className="flex items-start gap-3 overflow-x-auto pb-1 no-scrollbar">
        {columns.map((col) => {
          const isTarget = Boolean(drag) && drag!.targetCol === col.value;
          const isCollapsed = collapsed.has(col.value);
          const limit = limits[col.value] ?? pageSize;
          const shown = col.items.slice(0, limit);
          const remaining = col.items.length - shown.length;
          return (
            <section
              key={col.value || '__none__'}
              role="group"
              aria-label={`${col.label}，${col.items.length} 项`}
              data-board-column={col.value}
              data-collapsed={isCollapsed ? 'true' : undefined}
              data-board-target={isTarget ? 'true' : undefined}
              style={{
                minWidth: isCollapsed ? 72 : V3_VIEW.board.columnMinWidth,
                maxWidth: isCollapsed ? 72 : V3_VIEW.board.columnMaxWidth,
              }}
              className={`relative flex flex-1 flex-col gap-2 rounded-lg border border-line bg-canvas/60 p-2 transition-colors ${
                isTarget ? 'border-accent/50 bg-accent-soft/20' : ''
              }`}
            >
              {isTarget ? <DropIndicator axis="y" position={0} targetBorder /> : null}
              <header
                data-board-column-header
                style={{ height: V3_VIEW.board.headerHeight }}
                className="flex items-center justify-between gap-1 px-1"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {col.tone ? (
                    <span
                      aria-hidden="true"
                      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_TONE_CLASS[col.tone]}`}
                    />
                  ) : null}
                  <span className="min-w-0 truncate text-meta font-semibold text-ink-secondary">
                    {col.label}
                  </span>
                  <span
                    data-board-column-count
                    className="ml-0.5 shrink-0 text-meta tabular-nums font-normal text-ink-muted"
                  >
                    {col.items.length}
                  </span>
                </span>
                <button
                  type="button"
                  data-board-collapse={col.value}
                  aria-expanded={!isCollapsed}
                  aria-label={`${isCollapsed ? '展开' : '折叠'}「${col.label}」列`}
                  onClick={() => toggleCollapse(col.value)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </header>

              {!isCollapsed ? (
                <div
                  data-board-column-body
                  className="relative flex min-h-2 flex-col gap-2"
                >
                  {shown.map((obj) => {
                    const id = schema.getId(obj);
                    const title = schema.getTitle(obj);
                    const isSource = drag?.id === id;
                    const displayTitle = titleDef ? displayOf(schema, titleDef, obj, ctx).text : title;
                    const leading = schema.renderTitleLeading?.(obj, ctx) ?? null;
                    const badges = schema.renderTitleBadges?.(obj, ctx) ?? null;
                    const titleAffix = schema.renderFieldAffix?.('title', obj, ctx) ?? null;
                    const cover = schema.renderCover ? schema.renderCover(obj) : null;
                    return (
                      <article
                        key={id}
                        data-board-card={id}
                        data-object-row={id}
                        data-drag-row
                        aria-roledescription={writable ? '可拖拽卡片' : undefined}
                        className={`rounded-lg border border-line bg-surface p-3 transition-colors ${
                          isSource ? 'sg-drag-source' : ''
                        }`.trim()}
                        style={{ padding: V3_VIEW.board.cardPadding }}
                      >
                        {cover ? (
                          <div
                            data-board-card-cover
                            className="mb-2 block aspect-video w-full overflow-hidden rounded-md bg-surface-2"
                          >
                            {cover}
                          </div>
                        ) : null}
                        <div className="flex items-start gap-1">
                          {writable ? (
                            <DragHandle
                              label={`卡片「${title}」`}
                              onPointerDown={(event) => boardDrag.startPointerDrag(event, id)}
                              onKeyDown={(event) => handleCardKeyDown(event, id, `卡片「${title}」`)}
                              dragging={isSource || boardDrag.keyboardId === id}
                            />
                          ) : null}
                          {leading ? (
                            <span data-board-title-leading className="flex shrink-0 items-center">
                              {leading}
                            </span>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => {
                              if (boardDrag.consumeClickGuard()) return;
                              onOpen(obj);
                            }}
                            className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                          >
                            <span className="flex min-w-0 items-start gap-1">
                              <span
                                className="line-clamp-2 block min-w-0 text-body font-medium text-ink"
                                title={title}
                              >
                                {titleAffix ?? displayTitle}
                              </span>
                              {badges ? (
                                <span data-board-title-badges className="flex shrink-0 items-center">
                                  {badges}
                                </span>
                              ) : null}
                            </span>
                          </button>
                        </div>
                        {(() => {
                          const cardMeta = cardFields
                            .map((def) => ({ def, disp: displayOf(schema, def, obj, ctx) }))
                            .filter((entry) => !entry.disp.isPlaceholder)
                            .slice(0, 4);
                          if (cardMeta.length === 0) return null;
                          return (
                            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                              {cardMeta.map((entry) => (
                                <HookedFieldCell
                                  key={entry.def.key}
                                  schema={schema}
                                  def={entry.def}
                                  obj={obj}
                                  ctx={ctx}
                                  size="meta"
                                  align="inherit"
                                />
                              ))}
                            </div>
                          );
                        })()}
                      </article>
                    );
                  })}
                  {col.items.length === 0 ? (
                    <div
                      data-board-empty-column={col.value}
                      className="flex min-h-[96px] items-center justify-center rounded-md border border-dashed border-line-strong px-2 text-body text-ink-muted"
                    >
                      暂无
                    </div>
                  ) : null}
                  {isTarget && drag ? (
                    <DropIndicator
                      axis="y"
                      position={insertionY(col.value, drag.boundary)}
                      dataAttributes={{ 'data-board-drop': col.value }}
                    />
                  ) : null}
                  {remaining > 0 ? (
                    <button
                      type="button"
                      data-board-more={col.value}
                      onClick={() =>
                        setLimits((prev) => ({ ...prev, [col.value]: limit + pageSize }))
                      }
                      className="inline-flex h-7 items-center justify-center rounded-md text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                    >
                      显示更多（还有 {remaining} 张）
                    </button>
                  ) : null}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>

      {/* 跟手浮层（指针拖拽） */}
      {drag && !drag.keyboard ? (
        <div
          data-drag-overlay
          aria-hidden="true"
          className="pointer-events-none fixed z-50 max-w-[280px] rounded-lg border border-accent/50 bg-surface-2 p-3 text-body font-medium text-ink shadow-[var(--sg-shadow-popover)] ring-1 ring-accent/20"
          style={{ left: drag.pointerX + 8, top: drag.pointerY + 8 }}
        >
          <span className="line-clamp-2 block">{drag.label}</span>
        </div>
      ) : null}

      {boardDrag.liveRegion}
    </div>
  );
}
