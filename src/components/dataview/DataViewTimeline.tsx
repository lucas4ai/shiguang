/**
 * DataView 时间线视图（design.md §24.3 / §24.8 · Item 134；Item 137 最小扩展）。
 * 按日期字段横向排布（日期列宽 168、条目高 44、日期轴标签 12/600 tabular），横向滚动指示；
 * 无日期条目归入末尾「无日期」列；条目标题 14/500 + 次要字段 12/400（fieldDisplay）。
 *
 * Item 137 可选扩展（缺省行为不变）：
 * - `schema.timelineGranularityKey` 存在时：按年/月/日分桶（复用 `timelineUtils`），
 *   顶部渲染共享 `TimelineGranularityControl` 并把粒度持久化到该键（视觉沿用
 *   `shiguang_media_timeline_granularity`）；
 * - `schema.renderCover` 存在时：条目前显示封面（如视觉图片 blob），图片卡片优先。
 */
import { useEffect, useMemo, useState } from 'react';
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
import { FieldCell } from './DataViewFieldCells';
import {
  displayOf,
  fieldValueOf,
  findFieldDef,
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
}

interface TimelineBucket<T> {
  key: string;
  label: string;
  items: T[];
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

export function DataViewTimeline<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onOpen,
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

  return (
    <div data-dataview-timeline className="relative min-w-0">
      {granularityKey ? (
        <div data-dataview-timeline-granularity className="mb-2 max-w-[260px]">
          <TimelineGranularityControl value={granularity} onChange={setGranularity} />
        </div>
      ) : null}
      <div
        data-dataview-timeline-scroll
        className="flex items-start gap-3 overflow-x-auto pb-2"
      >
        {buckets.map((bucket) => (
          <section
            key={bucket.key}
            data-timeline-column={bucket.key}
            style={{ minWidth: 168, width: 168 }}
            className="flex shrink-0 flex-col gap-2 rounded-lg border border-line bg-canvas/60 p-2"
          >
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
                return (
                  <button
                    key={id}
                    type="button"
                    data-timeline-item={id}
                    data-object-row={id}
                    onClick={() => onOpen(obj)}
                    style={{ minHeight: V3_VIEW.timelineItemHeight }}
                    className="flex min-w-0 flex-col justify-center gap-0.5 rounded-md border border-line bg-surface px-2 py-1.5 text-left transition-colors hover:border-line-strong hover:bg-surface-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                  >
                    {cover ? (
                      <span className="mb-1 block aspect-video w-full overflow-hidden rounded-md bg-surface-2">
                        {cover}
                      </span>
                    ) : null}
                    {titleDef ? (
                      <FieldCell schema={schema} def={titleDef} obj={obj} ctx={ctx} size="title" align="inherit" />
                    ) : (
                      <span className="truncate text-body font-medium text-ink">{title}</span>
                    )}
                    {metaDef ? (
                      <FieldCell schema={schema} def={metaDef} obj={obj} ctx={ctx} size="meta" align="inherit" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
