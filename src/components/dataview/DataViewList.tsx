/**
 * DataView 列表视图（design.md §24.3 / §24.7 / §24.8 · Item 134）。
 * 行高 40/56（compact 32/48）；标题 14/500 + meta 12/400；行首 DragHandle 行排序（写 manualOrder，
 * 有排序规则时禁用）；实时落位指示线；键盘 Space/↑↓/Space/Esc + aria-live。
 */
import { useMemo, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewConfig } from '../../utils/viewConfig';
import { V3_VIEW } from '../../design/v3Tokens';
import { DragHandle } from './DragHandle';
import { DropIndicator } from './DropIndicator';
import { useDataViewDrag } from './useDataViewDrag';
import { FieldCell } from './DataViewFieldCells';
import {
  mergeManualOrder,
  resolveInsertIndex,
  resolveViewFields,
  stepIdOrder,
  titleKeyOf,
  updateManualOrderForMove,
} from './dataViewModel';
import type { ObjectViewSchema } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';

export interface DataViewListProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onViewChange: (patch: ViewConfigPatch) => void;
  onOpen: (obj: T) => void;
  readOnly?: boolean;
}

interface RowDrop {
  boundary: number;
  y: number;
}

export function DataViewList<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onViewChange,
  onOpen,
  readOnly = false,
}: DataViewListProps<T>) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const titleKey = titleKeyOf(schema);
  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  const metaFields = resolved.visible.filter((f) => f.key !== titleKey).slice(0, 3);
  const titleDef = resolved.visible.find((f) => f.key === titleKey) ?? resolved.visible[0] ?? null;

  const compact = view.density === 'compact';
  const rowMinHeight = metaFields.length > 0
    ? compact ? V3_VIEW.listRowCompactMetaHeight : V3_VIEW.listRowMetaHeight
    : compact ? V3_VIEW.listRowCompactHeight : V3_VIEW.listRowHeight;

  const canReorder =
    !readOnly && rows.length > 1 && (view.sort?.length ?? 0) === 0 && !view.groupBy;

  const [kbIds, setKbIds] = useState<string[] | null>(null);
  const kbRef = useRef<string[] | null>(null);
  const setKb = (ids: string[] | null) => {
    kbRef.current = ids;
    setKbIds(ids);
  };

  const orderedRows = useMemo(() => {
    if (!kbIds) return rows;
    const byId = new Map(rows.map((r) => [schema.getId(r), r] as const));
    const out: T[] = [];
    for (const id of kbIds) {
      const row = byId.get(id);
      if (row) out.push(row);
    }
    for (const row of rows) if (!kbIds.includes(schema.getId(row))) out.push(row);
    return out;
  }, [rows, kbIds, schema]);

  const latest = useRef({ rows, orderedRows, view });
  latest.current = { rows, orderedRows, view };

  const dragIdRef = useRef<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const dropRef = useRef<RowDrop | null>(null);
  const [drop, setDrop] = useState<RowDrop | null>(null);
  const setDropBoth = (next: RowDrop | null) => {
    dropRef.current = next;
    setDrop(next);
  };

  const computeDrop = (clientY: number): RowDrop | null => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return null;
    const ids = latest.current.orderedRows.map((r) => schema.getId(r));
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

  const commitBoundary = (dragKey: string, boundary: number) => {
    const ids = latest.current.orderedRows.map((r) => schema.getId(r));
    if (!ids.includes(dragKey)) return;
    const next = updateManualOrderForMove(latest.current.view.manualOrder, ids, dragKey, boundary);
    if (next.join('|') === ids.join('|')) return;
    onViewChange({ manualOrder: next });
  };

  const drag = useDataViewDrag({
    axis: 'y',
    autoScroll: true,
    onDragStart: (info) => {
      dragIdRef.current = info.id;
      setDragId(info.id);
    },
    onDragMove: (info) => setDropBoth(computeDrop(info.clientY)),
    onDrop: (info) => {
      const dragKey = dragIdRef.current;
      const landed = computeDrop(info.clientY) ?? dropRef.current;
      dragIdRef.current = null;
      setDragId(null);
      setDropBoth(null);
      if (dragKey && landed) commitBoundary(dragKey, landed.boundary);
    },
    onCancel: () => {
      dragIdRef.current = null;
      setDragId(null);
      setDropBoth(null);
    },
    onKeyboardGrab: (id) => {
      if (id) setKb(latest.current.orderedRows.map((r) => schema.getId(r)));
    },
    onKeyboardMove: (step, id) => {
      const prev = kbRef.current;
      if (!prev || !id) return;
      setKb(stepIdOrder(prev, id, step));
    },
    onKeyboardDrop: (id) => {
      const preview = kbRef.current;
      setKb(null);
      if (preview && id) {
        onViewChange({ manualOrder: mergeManualOrder(latest.current.view.manualOrder, preview) });
      }
    },
    onKeyboardCancel: () => setKb(null),
  });

  const kbIndicator = (() => {
    if (!kbIds) return null;
    const wrapper = wrapperRef.current;
    const dragKey = drag.keyboardId;
    if (!wrapper || !dragKey) return null;
    const el = rowRefs.current.get(dragKey);
    if (!el) return null;
    return el.getBoundingClientRect().top - wrapper.getBoundingClientRect().top;
  })();

  return (
    <div
      ref={wrapperRef}
      data-dataview-list
      data-density={view.density}
      className="relative min-w-0 overflow-hidden rounded-lg border border-line bg-surface"
    >
      {orderedRows.map((obj) => {
        const id = schema.getId(obj);
        const isSource = dragId === id;
        return (
          <div
            key={id}
            ref={(el) => {
              if (el) rowRefs.current.set(id, el);
              else rowRefs.current.delete(id);
            }}
            data-list-row
            data-object-row={id}
            data-row-id={id}
            data-drag-row
            data-dragging-source={isSource ? 'true' : undefined}
            style={{ minHeight: rowMinHeight }}
            className={`flex items-center gap-2 border-b border-line/70 px-3 transition-colors last:border-b-0 hover:bg-surface-muted/40 ${
              isSource ? 'sg-drag-source' : ''
            }`.trim()}
          >
            {canReorder ? (
              <DragHandle
                label={`行「${schema.getTitle(obj)}」`}
                onPointerDown={(event) => drag.startPointerDrag(event, id)}
                onKeyDown={(event) =>
                  drag.handleHandleKeyDown(event, id, `行「${schema.getTitle(obj)}」`)
                }
                dragging={isSource || drag.keyboardId === id}
              />
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (drag.consumeClickGuard()) return;
                onOpen(obj);
              }}
              className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-sm"
            >
              {titleDef ? (
                <FieldCell schema={schema} def={titleDef} obj={obj} ctx={ctx} size="title" align="inherit" />
              ) : null}
              {metaFields.length > 0 ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {metaFields.map((def) => (
                    <FieldCell
                      key={def.key}
                      schema={schema}
                      def={def}
                      obj={obj}
                      ctx={ctx}
                      size="meta"
                      align="inherit"
                    />
                  ))}
                </span>
              ) : null}
            </button>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/70" aria-hidden="true" />
          </div>
        );
      })}
      {drop && !kbIds ? (
        <DropIndicator
          axis="y"
          position={drop.y}
          className="left-0"
          dataAttributes={{ 'data-row-drop': 'true' }}
        />
      ) : null}
      {kbIndicator != null ? (
        <DropIndicator
          axis="y"
          position={kbIndicator}
          className="left-0"
          dataAttributes={{ 'data-keyboard-drop': 'true' }}
        />
      ) : null}
      {drag.liveRegion}
    </div>
  );
}
