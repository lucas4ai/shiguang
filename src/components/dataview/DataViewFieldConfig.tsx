/**
 * DataView 字段配置面板（design.md §24.6 · Item 134）。
 * 显隐（checkbox，标题锁定）/ 顺序拖拽（DragHandle + DropIndicator + 键盘）/ 列宽输入（table）；
 * 只列 schema 数据字段（派生字段不出现在此面板，仅筛选面板可见；至少保留标题可见）。
 */
import { useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { ViewConfig } from '../../utils/viewConfig';
import { clampColumnWidth, defaultColumnWidthOf, defaultHiddenKeysOf, resolveViewFields, titleKeyOf } from './dataViewModel';
import { DragHandle } from './DragHandle';
import { DropIndicator } from './DropIndicator';
import { useDataViewDrag } from './useDataViewDrag';
import { stepFieldKey } from '../../utils/fieldOrder';
import type { ObjectViewSchema } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';

export interface DataViewFieldConfigProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  view: ViewConfig;
  onViewChange: (patch: ViewConfigPatch) => void;
}

interface FieldDrop {
  boundary: number;
  y: number;
}

export function DataViewFieldConfig<T extends ShiguangObject>({
  schema,
  view,
  onViewChange,
}: DataViewFieldConfigProps<T>) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const titleKey = titleKeyOf(schema);
  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  // Item 154（design.md §24.5.1 / 审计 §2.7）：默认隐藏字段仍列出（隐藏态、可勾选恢复），并标「默认隐藏」。
  const defaultHiddenKeys = useMemo(() => new Set(defaultHiddenKeysOf(schema)), [schema]);
  const showWidths = view.type === 'table' || view.type === 'list';

  const [kbOrder, setKbOrder] = useState<string[] | null>(null);
  const kbRef = useRef<string[] | null>(null);
  const setKb = (order: string[] | null) => {
    kbRef.current = order;
    setKbOrder(order);
  };

  const baseOrder = resolved.order;
  const order = kbOrder ?? baseOrder;
  const byKey = useMemo(() => new Map(resolved.fields.map((f) => [f.key, f] as const)), [resolved.fields]);
  const fields = order.map((k) => byKey.get(k)).filter(Boolean) as typeof resolved.fields;

  const latest = useRef({ order: baseOrder, view });
  latest.current = { order: baseOrder, view };

  const dragIdRef = useRef<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const dropRef = useRef<FieldDrop | null>(null);
  const [drop, setDrop] = useState<FieldDrop | null>(null);
  const setDropBoth = (next: FieldDrop | null) => {
    dropRef.current = next;
    setDrop(next);
  };

  const computeDrop = (clientY: number): FieldDrop | null => {
    const wrapper = listRef.current;
    if (!wrapper) return null;
    const keys = latest.current.order;
    const rects = keys
      .map((k) => rowRefs.current.get(k)?.getBoundingClientRect())
      .filter((r): r is DOMRect => Boolean(r));
    if (rects.length === 0) return null;
    const top = wrapper.getBoundingClientRect().top;
    let boundary = 0;
    const centers = rects.map((r) => r.top + r.height / 2);
    for (const center of centers) {
      if (clientY > center) boundary += 1;
      else break;
    }
    const y =
      boundary <= 0
        ? rects[0]!.top - top
        : boundary >= rects.length
          ? rects[rects.length - 1]!.bottom - top
          : (rects[boundary - 1]!.bottom + rects[boundary]!.top) / 2 - top;
    return { boundary, y };
  };

  const commitOrder = (next: string[]) => {
    if (next.join('|') === latest.current.view.fields.order.join('|')) return;
    onViewChange({ fields: { order: next } });
  };

  const commitBoundary = (dragKey: string, boundary: number) => {
    const keys = latest.current.order;
    const from = keys.indexOf(dragKey);
    if (from < 0) return;
    const remaining = keys.filter((k) => k !== dragKey);
    let at = boundary - (from < boundary ? 1 : 0);
    const minIndex = keys[0] === titleKey ? 1 : 0;
    at = Math.max(minIndex, Math.min(remaining.length, at));
    remaining.splice(at, 0, dragKey);
    commitOrder(remaining);
  };

  const drag = useDataViewDrag({
    axis: 'y',
    autoScroll: false,
    onDragStart: (info) => {
      dragIdRef.current = info.id;
      setDragId(info.id);
    },
    onDragMove: (info) => setDropBoth(computeDrop(info.clientY)),
    onDrop: (info) => {
      const key = dragIdRef.current;
      const landed = computeDrop(info.clientY) ?? dropRef.current;
      dragIdRef.current = null;
      setDragId(null);
      setDropBoth(null);
      if (key && landed) commitBoundary(key, landed.boundary);
    },
    onCancel: () => {
      dragIdRef.current = null;
      setDragId(null);
      setDropBoth(null);
    },
    onKeyboardGrab: (id) => {
      if (id) setKb([...latest.current.order]);
    },
    onKeyboardMove: (step, id) => {
      const prev = kbRef.current;
      if (!prev || !id) return;
      setKb(stepFieldKey(prev, id, step, [titleKey]));
    },
    onKeyboardDrop: (id) => {
      const preview = kbRef.current;
      setKb(null);
      if (preview && id) commitOrder(preview);
    },
    onKeyboardCancel: () => setKb(null),
  });

  const toggleHidden = (key: string) => {
    if (key === titleKey) return;
    const hidden = new Set(view.fields.hidden);
    if (hidden.has(key)) hidden.delete(key);
    else {
      const visibleCount = resolved.order.filter((k) => k === titleKey || !hidden.has(k)).length;
      if (visibleCount <= 1) return;
      hidden.add(key);
    }
    onViewChange({ fields: { hidden: [...hidden] } });
  };

  const setWidth = (key: string, width: number) => {
    onViewChange({ fields: { widths: { ...view.fields.widths, [key]: clampColumnWidth(width) } } });
  };

  const resetFields = () => {
    onViewChange({ fields: { order: [], hidden: [], widths: {} } });
  };

  const kbIndicator = (() => {
    if (!kbOrder) return null;
    const wrapper = listRef.current;
    const key = drag.keyboardId;
    if (!wrapper || !key) return null;
    const el = rowRefs.current.get(key);
    if (!el) return null;
    return el.getBoundingClientRect().top - wrapper.getBoundingClientRect().top;
  })();

  return (
    <div data-dataview-field-config className="flex max-h-[80vh] w-[300px] flex-col">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="text-body font-medium text-ink">字段配置</span>
        <button
          type="button"
          data-field-reset
          onClick={resetFields}
          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          恢复默认
        </button>
      </header>
      <div ref={listRef} data-dataview-field-list className="relative min-h-0 flex-1 overflow-y-auto p-1.5">
        {fields.map((def) => {
          const isTitle = def.key === titleKey;
          const visible = isTitle || !resolved.hidden.has(def.key);
          const isDragging = dragId === def.key;
          const width = view.fields.widths[def.key] ?? defaultColumnWidthOf(def);
          return (
            <div
              key={def.key}
              ref={(el) => {
                if (el) rowRefs.current.set(def.key, el);
                else rowRefs.current.delete(def.key);
              }}
              data-field-config-row={def.key}
              data-drag-row
              style={{ minHeight: 32 }}
              className={`flex items-center gap-1 rounded-md px-1 ${
                isDragging ? 'sg-drag-source' : ''
              }`.trim()}
            >
              <DragHandle
                label={`字段「${def.label}」`}
                disabled={isTitle}
                onPointerDown={(event) => {
                  if (isTitle) return;
                  drag.startPointerDrag(event, def.key);
                }}
                onKeyDown={(event) => {
                  if (isTitle) return;
                  drag.handleHandleKeyDown(event, def.key, `字段「${def.label}」`);
                }}
                dragging={isDragging || drag.keyboardId === def.key}
              />
              <input
                type="checkbox"
                data-field-visible={def.key}
                checked={visible}
                disabled={isTitle}
                aria-label={`显示「${def.label}」`}
                onChange={() => toggleHidden(def.key)}
                className="h-3.5 w-3.5 shrink-0 accent-[var(--sg-accent-solid)]"
              />
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                {def.label}
                {defaultHiddenKeys.has(def.key) ? (
                  <span
                    data-field-default-hidden={def.key}
                    title="默认隐藏字段：可在字段配置勾选恢复显示"
                    className="ml-1 text-meta font-normal text-ink-muted"
                  >
                    默认隐藏
                  </span>
                ) : null}
                {view.groupBy === def.key ? (
                  <span className="ml-1 text-meta font-normal text-ink-muted">分组</span>
                ) : null}
              </span>
              {showWidths ? (
                <input
                  type="number"
                  data-field-width={def.key}
                  aria-label={`「${def.label}」宽度`}
                  min={56}
                  max={480}
                  value={width}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next)) setWidth(def.key, next);
                  }}
                  className="h-7 w-14 shrink-0 rounded-md border border-line bg-surface px-1.5 text-right text-meta tabular-nums text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                />
              ) : null}
            </div>
          );
        })}
        {drop && !kbOrder ? (
          <DropIndicator
            axis="y"
            position={drop.y}
            className="left-0"
            dataAttributes={{ 'data-field-drop': 'true' }}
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
      </div>
      <footer className="border-t border-line px-3 py-2 text-meta text-ink-muted">
        标题固定首列；派生筛选项（如「已逾期」）仅在筛选面板出现。
      </footer>
      {drag.liveRegion}
    </div>
  );
}
