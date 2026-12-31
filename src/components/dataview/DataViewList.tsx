/**
 * DataView 列表视图（design.md §24.3 / §24.7 / §24.8 / §24.8.1 · Item 134 / 152）。
 * 行高 40/56（compact 32/48）；标题 14/500 + meta 12/400；行首 DragHandle 行排序（写 manualOrder，
 * 有排序规则时禁用）；实时落位指示线；键盘 Space/↑↓/Space/Esc + aria-live。
 * Item 152：消费 `view.groupBy` + `view.collapsedGroups`（按组渲染分组头 32px + 折叠 button
 * `aria-expanded`，折叠隐藏组内条目并写回 `collapsedGroups` 持久化）；消费 schema 展示 hook
 * `renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix`（affix 非 null 替换纯文本，
 * 保留 `data-field-key` / `data-field-kind` 锚点）。
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewConfig } from '../../utils/viewConfig';
import { V3_VIEW } from '../../design/v3Tokens';
import { DragHandle } from './DragHandle';
import { DropIndicator } from './DropIndicator';
import { useDataViewDrag } from './useDataViewDrag';
import { FieldCell } from './DataViewFieldCells';
import {
  groupRowsByField,
  mergeManualOrder,
  resolveInsertIndex,
  resolveViewFields,
  stepIdOrder,
  titleKeyOf,
  updateManualOrderForMove,
} from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';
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

  // Item 152：schema 字段级附动（非 null 替换纯文本，保留 data-field-key 锚点）。
  const affixOf = useCallback(
    (fieldKey: string, obj: T): ReactNode | null =>
      schema.renderFieldAffix ? schema.renderFieldAffix(fieldKey, obj, ctx) ?? null : null,
    [schema, ctx]
  );

  const renderFieldValue = (obj: T, def: ViewFieldDef<T>, size: 'title' | 'meta') => {
    const affix = affixOf(def.key, obj);
    if (affix !== null) {
      return (
        <span
          data-field-key={def.key}
          data-field-kind={def.kind}
          data-field-affix={def.key === titleKey ? 'title' : def.key}
          className={`inline-flex min-w-0 max-w-full items-center ${
            size === 'title' ? 'text-body font-medium text-ink' : 'text-meta text-ink-muted'
          }`}
        >
          {affix}
        </span>
      );
    }
    return (
      <FieldCell
        schema={schema}
        def={def}
        obj={obj}
        ctx={ctx}
        size={size}
        align="inherit"
      />
    );
  };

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

  // Item 152：分组（view.groupBy）— 键盘行拖拽进行中退化为平铺（避免组内/组间交叉拖拽）。
  const groups = useMemo(() => {
    if (!view.groupBy || kbIds) return null;
    const buckets = groupRowsByField(schema, orderedRows, view.groupBy, {
      keepEmpty: false,
      collapsedGroups: view.collapsedGroups ?? [],
    });
    return buckets.length > 0 ? buckets : null;
  }, [schema, orderedRows, view.groupBy, view.collapsedGroups, kbIds]);

  const toggleGroup = (value: string) => {
    const set = new Set(view.collapsedGroups ?? []);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    onViewChange({ collapsedGroups: [...set] });
  };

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

  const renderRow = (obj: T) => {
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
        {schema.renderTitleLeading ? schema.renderTitleLeading(obj, ctx) : null}
        <button
          type="button"
          onClick={() => {
            if (drag.consumeClickGuard()) return;
            onOpen(obj);
          }}
          className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-sm"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {titleDef ? renderFieldValue(obj, titleDef, 'title') : null}
            {schema.renderTitleBadges ? schema.renderTitleBadges(obj, ctx) : null}
          </span>
          {metaFields.length > 0 ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {metaFields.map((def) => (
                <span key={def.key} className="inline-flex min-w-0 max-w-full items-center">
                  {renderFieldValue(obj, def, 'meta')}
                </span>
              ))}
            </span>
          ) : null}
        </button>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/70" aria-hidden="true" />
      </div>
    );
  };

  return (
    <div
      ref={wrapperRef}
      data-dataview-list
      data-density={view.density}
      className="relative min-w-0 overflow-hidden rounded-lg border border-line bg-surface"
    >
      {groups
        ? groups.map((group) => {
            const collapsed = group.collapsed === true;
            const groupLabel = group.label;
            return (
              <section
                key={`grp_${group.value}`}
                data-dataview-group-section={group.value}
                className="border-b border-line/70 last:border-b-0"
              >
                <div
                  data-dataview-group-header={group.value}
                  style={{ height: V3_VIEW.groupRowHeight }}
                  className="flex items-center bg-surface-3 pr-3"
                >
                  <button
                    type="button"
                    data-group-toggle
                    aria-expanded={!collapsed}
                    aria-label={`${collapsed ? '展开' : '折叠'}分组「${groupLabel}」`}
                    onClick={() => toggleGroup(group.value)}
                    className="flex h-full w-full items-center gap-1.5 px-3 text-left text-meta font-semibold text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                        collapsed ? '-rotate-90' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate">{groupLabel}</span>
                    <span className="ml-1.5 shrink-0 tabular-nums font-normal">
                      {' '}
                      {group.count}
                    </span>
                  </button>
                </div>
                {!collapsed ? group.rows.map(renderRow) : null}
              </section>
            );
          })
        : orderedRows.map(renderRow)}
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
