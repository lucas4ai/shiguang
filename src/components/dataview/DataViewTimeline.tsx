/**
 * DataView 时间线视图（design.md §24.3 / §24.8 / §24.8.1 · Item 134 / Item 137 / Item 153）。
 * 按日期字段横向排布（日期列宽 168、条目高 44、日期轴标签 12/600 tabular），横向滚动指示；
 * 无日期条目归入末尾「无日期」列；条目标题 14/500 + 次要字段 12/400（fieldDisplay）。
 *
 * Item 137 可选扩展（缺省行为不变）：
 * - `schema.timelineGranularityKey` 存在时：按年/月/日分桶（复用 `timelineUtils`），
 *   顶部渲染共享 `TimelineGranularityControl` 并把粒度持久化到该键（视觉沿用
 *   `shiguang_media_timeline_granularity`）；
 * - `schema.renderCover` 存在时：条目前显示封面（如视觉图片 blob），图片卡片优先。
 *
 * Item 153：
 * - **不消费 groupBy**（`supportsGroupBy` 缺省排除 timeline）：`view.groupBy` 残留时忽略并显示
 *   可见说明「时间线暂不支持分组」；工具栏禁用由 F 线接入；
 * - 条目消费 `renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix` 展示 hooks；
 * - 可写时（`boardDragWritable(schema, dateFieldKey, canMutate)`）保留横向拖拽改日期
 *   （指针 / 键盘均走 `useDataViewDrag` + 目标日期列高亮，写回 `writeField` / `onMutate`）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { V3_VIEW } from '../../design/v3Tokens';
import type { ViewConfig } from '../../utils/viewConfig';
import {
  groupByTimelineGranularity,
  readSavedTimelineGranularity,
  saveTimelineGranularity,
  type TimelineGranularity,
} from '../../utils/timelineUtils';
import { TimelineGranularityControl } from '../shared/ObjectTimeline';
import { DragHandle } from './DragHandle';
import { DropIndicator } from './DropIndicator';
import { useDataViewDrag } from './useDataViewDrag';
import { FieldCell, alignClassOf } from './DataViewFieldCells';
import {
  boardDragWritable,
  displayOf,
  fieldValueOf,
  findFieldDef,
  groupByUnsupportedMessage,
  resolveViewFields,
  titleKeyOf,
} from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';

export interface DataViewTimelineProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onOpen: (obj: T) => void;
  onMutate?: (obj: T, fieldKey: string, value: string) => void | Promise<void>;
  readOnly?: boolean;
}

interface TimelineBucket<T> {
  key: string;
  label: string;
  items: T[];
}

interface TimelineDragState {
  id: string;
  label: string;
  sourceKey: string;
  targetKey: string;
  pointerX: number;
  pointerY: number;
  keyboard: boolean;
}

function dayKeyOf(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const date = new Date(String(raw));
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function timestampOf(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return 0;
  const ts = new Date(String(raw)).getTime();
  return Number.isNaN(ts) ? 0 : ts;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * 由目标日期列 bucket key（`YYYY-MM-DD` / `mYYYY-MM` / `yYYYY`）推导新的日期值：
 * 保留原条目的时间部分（时 / 分 / 秒），无法落位（无日期 / unknown）返回 null。
 */
export function dateValueForTimelineBucket(key: string, originalRaw: unknown): string | null {
  if (!key || key === '__undated__' || key === 'unknown') return null;
  let year: number;
  let monthIndex: number;
  let day: number;
  const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  const monthMatch = /^m(\d{4})-(\d{2})$/.exec(key);
  const yearMatch = /^y(\d{4})$/.exec(key);
  const base = originalRaw === null || originalRaw === undefined || originalRaw === '' ? null : new Date(String(originalRaw));
  const hasBase = Boolean(base && !Number.isNaN(base.getTime()));
  if (dayMatch) {
    year = Number(dayMatch[1]);
    monthIndex = Number(dayMatch[2]) - 1;
    day = Number(dayMatch[3]);
  } else if (monthMatch) {
    year = Number(monthMatch[1]);
    monthIndex = Number(monthMatch[2]) - 1;
    day = hasBase ? base!.getDate() : 1;
  } else if (yearMatch) {
    year = Number(yearMatch[1]);
    monthIndex = hasBase ? base!.getMonth() : 0;
    day = hasBase ? base!.getDate() : 1;
  } else {
    return null;
  }
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex) || monthIndex < 0 || monthIndex > 11) return null;
  const clampedDay = Math.max(1, Math.min(daysInMonth(year, monthIndex), Number.isFinite(day) ? day : 1));
  const hours = hasBase ? base!.getHours() : 9;
  const minutes = hasBase ? base!.getMinutes() : 0;
  const seconds = hasBase ? base!.getSeconds() : 0;
  const next = new Date(year, monthIndex, clampedDay, hours, minutes, seconds, 0);
  if (Number.isNaN(next.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMin = -next.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const offset = `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(hours)}:${pad(
    minutes
  )}:${pad(seconds)}${offset}`;
}

/** 字段展示 + schema.renderFieldAffix 消费（affix 非 null 时覆盖该字段值展示）。 */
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

export function DataViewTimeline<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onOpen,
  onMutate,
  readOnly = false,
}: DataViewTimelineProps<T>) {
  const fallbackDateKey =
    schema.timelineField ??
    schema.fields.find((f) => f.kind === 'date' || f.kind === 'datetime')?.key ??
    'updated_at';
  const dateKey = view.dateField ?? fallbackDateKey;
  const dateDef: ViewFieldDef<T> =
    findFieldDef(schema, dateKey) ??
    ({ key: dateKey, label: '日期', kind: 'date' } as ViewFieldDef<T>);
  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  const titleKey = titleKeyOf(schema);
  const titleDef = resolved.visible.find((f) => f.key === titleKey) ?? resolved.visible[0] ?? null;
  const metaDef =
    resolved.visible.find(
      (f) => f.key !== titleKey && f.key !== dateKey && (f.kind === 'status' || f.kind === 'priority' || f.kind === 'enum')
    ) ?? null;

  // Timeline 不支持分组：view.groupBy 残留时忽略并给出可见说明（不使用 view.groupBy 渲染任何分组）。
  const ignoredGroupBy = Boolean(view.groupBy);
  const groupHintMessage = groupByUnsupportedMessage(schema, 'timeline') ?? '此视图不支持分组';

  const granularityKey = schema.timelineGranularityKey ?? null;
  const [granularity, setGranularity] = useState<TimelineGranularity>(() =>
    granularityKey ? readSavedTimelineGranularity(granularityKey) : 'day'
  );
  useEffect(() => {
    if (granularityKey) saveTimelineGranularity(granularityKey, granularity);
  }, [granularityKey, granularity]);

  const buckets = useMemo(() => {
    if (granularityKey) {
      const sorted = [...rows].sort(
        (a, b) =>
          timestampOf(fieldValueOf(schema, dateDef, b)) -
          timestampOf(fieldValueOf(schema, dateDef, a))
      );
      const groups = groupByTimelineGranularity(
        sorted,
        granularity,
        (row) => {
          const raw = fieldValueOf(schema, dateDef, row);
          return raw === null || raw === undefined ? '' : String(raw);
        },
        new Date(ctx.now ?? Date.now())
      );
      return groups.map((group) => ({
        key: group.key,
        label: group.key === 'unknown' ? '无日期' : group.label,
        items: group.items as T[],
      }));
    }
    const dated = new Map<string, TimelineBucket<T>>();
    const undated: T[] = [];
    for (const row of rows) {
      const key = dayKeyOf(fieldValueOf(schema, dateDef, row));
      if (!key) {
        undated.push(row);
        continue;
      }
      let bucket = dated.get(key);
      if (!bucket) {
        bucket = { key, label: displayOf(schema, dateDef, row, ctx).text, items: [] };
        dated.set(key, bucket);
      }
      bucket.items.push(row);
    }
    const out = [...dated.values()].sort((a, b) => a.key.localeCompare(b.key));
    if (undated.length > 0) out.push({ key: '__undated__', label: '无日期', items: undated });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, schema, dateKey, ctx, granularityKey, granularity]);

  // ── 横向拖拽改日期（仅可写时渲染手柄） ───────────────────────────────────
  const canMutate = !readOnly && Boolean(onMutate ?? schema.writeField);
  const dateWritable = boardDragWritable(schema, dateKey, canMutate);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<TimelineDragState | null>(null);
  const [drag, setDrag] = useState<TimelineDragState | null>(null);
  const latest = useRef({ buckets, dateKey, dateDef, dateWritable, rows, onMutate });
  latest.current = { buckets, dateKey, dateDef, dateWritable, rows, onMutate };
  const setDragBoth = (next: TimelineDragState | null) => {
    dragRef.current = next;
    setDrag(next);
  };
  const bucketLabelOf = (key: string | null | undefined): string =>
    latest.current.buckets.find((b) => b.key === key)?.label ?? '无日期';
  const sourceBucketOf = (obj: T): string => {
    for (const bucket of latest.current.buckets) {
      if (bucket.items.some((item) => schema.getId(item) === schema.getId(obj))) return bucket.key;
    }
    return '';
  };
  const computePointerBucket = (clientX: number): string | null => {
    const scroll = scrollRef.current;
    if (!scroll) return null;
    const colEls = [...scroll.querySelectorAll<HTMLElement>('[data-timeline-column]')];
    let best: { key: string; dist: number } | null = null;
    for (const el of colEls) {
      const key = el.dataset.timelineColumn ?? '';
      if (!dateValueForTimelineBucket(key, '2000-01-01T00:00:00Z')) continue;
      const rect = el.getBoundingClientRect();
      const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
      if (!best || dx < best.dist) best = { key, dist: dx };
    }
    return best?.key ?? null;
  };
  const applyDateDrop = (state: TimelineDragState | null) => {
    if (!state) return;
    const { dateWritable: canWrite, dateKey: fieldKey, rows: currentRows, dateDef: def, onMutate: mutateProp } = latest.current;
    if (!canWrite || !fieldKey) return;
    const obj = currentRows.find((row) => schema.getId(row) === state.id);
    if (!obj) return;
    if (state.targetKey === state.sourceKey) return;
    const nextValue = dateValueForTimelineBucket(state.targetKey, fieldValueOf(schema, def, obj));
    if (!nextValue) return;
    const mutate = mutateProp ?? schema.writeField;
    if (mutate) void mutate(obj, fieldKey, nextValue);
  };
  const timelineDrag = useDataViewDrag({
    axis: 'x',
    autoScroll: true,
    formatAnnounce: (event) => {
      const state = dragRef.current;
      if (event.type === 'grab') return `已拿起条目 ${event.label ?? event.id ?? ''}`.trim();
      if (event.type === 'move') {
        return `条目 ${event.label ?? event.id ?? ''} 改期到「${bucketLabelOf(state?.targetKey)}」`;
      }
      if (event.type === 'drop') return `已放下条目 ${event.label ?? event.id ?? ''}`;
      return '已取消拖拽';
    },
    onDragStart: (info) => {
      if (!latest.current.dateWritable) return;
      const obj = latest.current.rows.find((row) => schema.getId(row) === info.id);
      if (!obj) return;
      const sourceKey = sourceBucketOf(obj);
      setDragBoth({
        id: schema.getId(obj),
        label: schema.getTitle(obj),
        sourceKey,
        targetKey: sourceKey,
        pointerX: info.clientX,
        pointerY: info.clientY,
        keyboard: false,
      });
    },
    onDragMove: (info) => {
      const prev = dragRef.current;
      if (!prev) return;
      const targetKey = computePointerBucket(info.clientX) ?? prev.targetKey;
      setDragBoth({ ...prev, targetKey, pointerX: info.clientX, pointerY: info.clientY });
    },
    onDrop: () => {
      const state = dragRef.current;
      setDragBoth(null);
      applyDateDrop(state);
    },
    onCancel: () => setDragBoth(null),
    onKeyboardGrab: (id) => {
      if (!id || !latest.current.dateWritable) return;
      const obj = latest.current.rows.find((row) => schema.getId(row) === id);
      if (!obj) return;
      const sourceKey = sourceBucketOf(obj);
      setDragBoth({
        id,
        label: schema.getTitle(obj),
        sourceKey,
        targetKey: sourceKey,
        pointerX: 0,
        pointerY: 0,
        keyboard: true,
      });
    },
    onKeyboardMove: (step, id) => {
      const prev = dragRef.current;
      if (!prev || !id) return;
      const keys = latest.current.buckets
        .map((bucket) => bucket.key)
        .filter((key) => dateValueForTimelineBucket(key, '2000-01-01T00:00:00Z') !== null);
      if (keys.length === 0) return;
      const currentIndex = keys.indexOf(prev.targetKey);
      const baseIndex = currentIndex >= 0 ? currentIndex : keys.indexOf(prev.sourceKey);
      const nextIndex = Math.max(0, Math.min(keys.length - 1, (baseIndex < 0 ? 0 : baseIndex) + (step < 0 ? -1 : 1)));
      const targetKey = keys[nextIndex]!;
      setDragBoth({ ...prev, targetKey });
    },
    onKeyboardDrop: () => {
      const state = dragRef.current;
      setDragBoth(null);
      applyDateDrop(state);
    },
    onKeyboardCancel: () => setDragBoth(null),
  });

  if (buckets.length === 0) {
    return (
      <div data-dataview-timeline data-dataview-timeline-empty className="relative min-w-0">
        <div className="flex min-h-[140px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface px-4 py-8 text-center">
          <p className="text-body font-medium text-ink-secondary">暂无时间线条目</p>
          <p className="text-meta text-ink-muted">带日期字段的记录会按时间轴排布在这里。</p>
        </div>
      </div>
    );
  }

  return (
    <div data-dataview-timeline data-readonly={readOnly ? 'true' : undefined} className="relative min-w-0">
      {ignoredGroupBy ? (
        <p
          data-dataview-group-hint
          data-group-unsupported="timeline"
          className="mb-2 text-meta text-ink-muted"
        >
          {groupHintMessage}，已忽略该视图的分组设置。
        </p>
      ) : null}
      {granularityKey ? (
        <div data-dataview-timeline-granularity className="mb-2 max-w-[260px]">
          <TimelineGranularityControl value={granularity} onChange={setGranularity} />
        </div>
      ) : null}
      <div
        ref={scrollRef}
        data-dataview-timeline-scroll
        className="flex items-start gap-3 overflow-x-auto pb-2"
      >
        {buckets.map((bucket) => {
          const isTarget = Boolean(drag) && drag!.targetKey === bucket.key;
          return (
            <section
              key={bucket.key}
              data-timeline-column={bucket.key}
              data-timeline-target={isTarget ? 'true' : undefined}
              style={{ minWidth: 168, width: 168 }}
              className={`relative flex shrink-0 flex-col gap-2 rounded-lg border p-2 transition-colors ${
                isTarget ? 'border-accent/50 bg-accent-soft/20' : 'border-line bg-canvas/60'
              }`}
            >
              {isTarget ? <DropIndicator axis="y" position={0} targetBorder /> : null}
              <header
                data-timeline-date
                className="flex h-7 items-center justify-between px-1 text-meta font-semibold tabular-nums text-ink-muted"
              >
                <span>{bucket.label}</span>
                <span className="font-normal tabular-nums">{bucket.items.length}</span>
              </header>
              <div className="flex flex-col gap-2">
                {bucket.items.map((obj) => {
                  const id = schema.getId(obj);
                  const title = schema.getTitle(obj);
                  const cover = schema.renderCover ? schema.renderCover(obj) : null;
                  const leading = schema.renderTitleLeading?.(obj, ctx) ?? null;
                  const badges = schema.renderTitleBadges?.(obj, ctx) ?? null;
                  const titleAffix = schema.renderFieldAffix?.('title', obj, ctx) ?? null;
                  const isSource = drag?.id === id;
                  return (
                    <div
                      key={id}
                      data-timeline-item={id}
                      data-object-row={id}
                      aria-roledescription={dateWritable ? '可拖拽条目' : undefined}
                      style={{ minHeight: V3_VIEW.timelineItemHeight }}
                      className={`flex min-w-0 items-stretch gap-1 rounded-md border border-line bg-surface transition-colors ${
                        isSource ? 'sg-drag-source' : ''
                      }`.trim()}
                    >
                      {dateWritable ? (
                        <DragHandle
                          label={`条目「${title}」`}
                          onPointerDown={(event) => timelineDrag.startPointerDrag(event, id)}
                          onKeyDown={(event) =>
                            timelineDrag.handleHandleKeyDown(event, id, `条目「${title}」`)
                          }
                          dragging={isSource || timelineDrag.keyboardId === id}
                        />
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          if (timelineDrag.consumeClickGuard()) return;
                          onOpen(obj);
                        }}
                        className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                      >
                        {cover ? (
                          <span className="mb-1 block aspect-video w-full overflow-hidden rounded-md bg-surface-2">
                            {cover}
                          </span>
                        ) : null}
                        <span className="flex min-w-0 items-start gap-1">
                          {leading ? (
                            <span data-timeline-title-leading className="flex shrink-0 items-center">
                              {leading}
                            </span>
                          ) : null}
                          {titleAffix ? (
                            <span
                              data-field-key={titleKey}
                              data-field-affix="true"
                              className="min-w-0 flex-1 truncate text-body font-medium text-ink"
                              title={title}
                            >
                              {titleAffix}
                            </span>
                          ) : titleDef ? (
                            <FieldCell schema={schema} def={titleDef} obj={obj} ctx={ctx} size="title" align="inherit" />
                          ) : (
                            <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">{title}</span>
                          )}
                          {badges ? (
                            <span data-timeline-title-badges className="flex shrink-0 items-center">
                              {badges}
                            </span>
                          ) : null}
                        </span>
                        {metaDef ? (
                          <HookedFieldCell
                            schema={schema}
                            def={metaDef}
                            obj={obj}
                            ctx={ctx}
                            size="meta"
                            align="inherit"
                          />
                        ) : null}
                        {dateWritable ? (
                          <span className="sr-only" data-timeline-date-hint>
                            <ChevronRight className="h-3 w-3" aria-hidden="true" />
                          </span>
                        ) : null}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {drag && !drag.keyboard ? (
        <div
          data-drag-overlay
          aria-hidden="true"
          className="pointer-events-none fixed z-50 max-w-[220px] rounded-lg border border-accent/50 bg-surface-2 p-2 text-body font-medium text-ink shadow-[var(--sg-shadow-popover)] ring-1 ring-accent/20"
          style={{ left: drag.pointerX + 8, top: drag.pointerY + 8 }}
        >
          <span className="line-clamp-2 block">{drag.label}</span>
        </div>
      ) : null}
      {timelineDrag.liveRegion}
    </div>
  );
}
