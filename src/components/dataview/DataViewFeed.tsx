/**
 * DataView 动态视图（design.md §24.3 · Item 134）。
 * 按时间字段倒序的活动行（标题 14/500 + 时间 12/400 tabular + 次要字段 12/400），默认 50 条。
 */
import { useMemo } from 'react';
import { Activity } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewConfig } from '../../utils/viewConfig';
import { FieldCell } from './DataViewFieldCells';
import {
  fieldValueOf,
  findFieldDef,
  resolveViewFields,
  titleKeyOf,
} from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';

export interface DataViewFeedProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onOpen: (obj: T) => void;
}

function timestampOf<T extends ShiguangObject>(
  schema: ObjectViewSchema<T>,
  def: ViewFieldDef<T>,
  obj: T
): number {
  const raw = fieldValueOf(schema, def, obj);
  if (raw === null || raw === undefined || raw === '') return 0;
  const ts = new Date(String(raw)).getTime();
  return Number.isNaN(ts) ? 0 : ts;
}

export function DataViewFeed<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onOpen,
}: DataViewFeedProps<T>) {
  const dateKey = view.dateField ?? schema.feedField ?? 'updated_at';
  const dateDef: ViewFieldDef<T> =
    findFieldDef(schema, dateKey) ??
    ({ key: dateKey, label: dateKey === 'updated_at' ? '更新时间' : '时间', kind: 'datetime' } as ViewFieldDef<T>);
  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  const titleKey = titleKeyOf(schema);
  const titleDef = resolved.visible.find((f) => f.key === titleKey) ?? resolved.visible[0] ?? null;
  const metaFields = resolved.visible
    .filter((f) => f.key !== titleKey && f.key !== dateKey)
    .slice(0, 2);

  const sorted = useMemo(() => {
    const limit = 50;
    return [...rows]
      .map((row, index) => ({ row, index, ts: timestampOf(schema, dateDef, row) }))
      .sort((a, b) => b.ts - a.ts || a.index - b.index)
      .slice(0, limit)
      .map((entry) => entry.row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, schema, dateKey]);

  return (
    <div data-dataview-feed className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface">
      {sorted.map((obj) => {
        const id = schema.getId(obj);
        const title = schema.getTitle(obj);
        return (
          <button
            key={id}
            type="button"
            data-feed-item={id}
            data-object-row={id}
            onClick={() => onOpen(obj)}
            className="flex min-h-14 w-full items-center gap-3 border-b border-line/70 px-3 py-2 text-left transition-colors last:border-b-0 hover:bg-surface-muted/40 focus-visible:outline-none focus-visible:bg-surface-muted/50"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-muted">
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              {titleDef ? (
                <FieldCell schema={schema} def={titleDef} obj={obj} ctx={ctx} size="title" align="inherit" />
              ) : (
                <span className="truncate text-body font-medium text-ink">{title}</span>
              )}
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
            </span>
            <FieldCell
              schema={schema}
              def={dateDef}
              obj={obj}
              ctx={ctx}
              size="meta"
              align="inherit"
              className="shrink-0 tabular-nums"
            />
          </button>
        );
      })}
    </div>
  );
}
