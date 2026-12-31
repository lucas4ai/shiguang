/**
 * DataView 动态视图（design.md §24.3 / §24.8.1 · Item 134 / Item 153）。
 *
 * - 按时间字段倒序的活动行（标题 14/500 + 时间 12/400 tabular + 次要字段 12/400），默认 50 条；
 * - **不消费 groupBy**（`supportsGroupBy` 缺省排除 feed）：`view.groupBy` 残留时忽略并显示
 *   可见说明「动态不支持分组」（`groupByUnsupportedMessage`）；工具栏禁用由 F 线接入；
 * - 字段展示走 `fieldDisplay` + `schema.renderTitleLeading` / `renderTitleBadges` /
 *   `renderFieldAffix` 展示 hooks；只读对象无写入口（本视图本身不提供写操作）。
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { Activity } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewConfig } from '../../utils/viewConfig';
import { FieldCell, alignClassOf } from './DataViewFieldCells';
import {
  fieldValueOf,
  findFieldDef,
  groupByUnsupportedMessage,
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
  readOnly?: boolean;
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

export function DataViewFeed<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onOpen,
  readOnly = false,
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

  // Feed 不支持分组：view.groupBy 残留时忽略并给出可见说明（不使用 view.groupBy 渲染任何分组）。
  const ignoredGroupBy = Boolean(view.groupBy);
  const groupHintMessage = groupByUnsupportedMessage(schema, 'feed') ?? '此视图不支持分组';

  const sorted = useMemo(() => {
    const limit = 50;
    return [...rows]
      .map((row, index) => ({ row, index, ts: timestampOf(schema, dateDef, row) }))
      .sort((a, b) => b.ts - a.ts || a.index - b.index)
      .slice(0, limit)
      .map((entry) => entry.row);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, schema, dateKey]);

  if (sorted.length === 0) {
    return (
      <div
        data-dataview-feed
        data-dataview-feed-empty
        className="flex min-h-[140px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border border-line bg-surface px-4 py-8 text-center"
      >
        <p className="text-body font-medium text-ink-secondary">暂无动态</p>
        <p className="text-meta text-ink-muted">按时间字段排布的活动会显示在这里。</p>
      </div>
    );
  }

  return (
    <div data-dataview-feed data-readonly={readOnly ? 'true' : undefined} className="min-w-0 overflow-hidden rounded-lg border border-line bg-surface">
      {ignoredGroupBy ? (
        <p
          data-dataview-group-hint
          data-group-unsupported="feed"
          className="border-b border-line/70 bg-surface-muted/30 px-3 py-2 text-meta text-ink-muted"
        >
          {groupHintMessage}，已忽略该视图的分组设置。
        </p>
      ) : null}
      {sorted.map((obj) => {
        const id = schema.getId(obj);
        const title = schema.getTitle(obj);
        const leading = schema.renderTitleLeading?.(obj, ctx) ?? null;
        const badges = schema.renderTitleBadges?.(obj, ctx) ?? null;
        const titleAffix = schema.renderFieldAffix?.('title', obj, ctx) ?? null;
        return (
          <div
            key={id}
            data-feed-item={id}
            data-object-row={id}
            className="flex min-h-14 w-full items-center gap-3 border-b border-line/70 px-3 py-2 transition-colors last:border-b-0 hover:bg-surface-muted/40"
          >
            {leading ? (
              <span data-feed-title-leading className="flex shrink-0 items-center">
                {leading}
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => onOpen(obj)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-left focus-visible:outline-none focus-visible:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-muted">
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-1">
                  {titleAffix ? (
                    <span
                      data-field-key={titleKey}
                      data-field-affix="true"
                      className="truncate text-body font-medium text-ink"
                      title={title}
                    >
                      {titleAffix}
                    </span>
                  ) : titleDef ? (
                    <FieldCell schema={schema} def={titleDef} obj={obj} ctx={ctx} size="title" align="inherit" />
                  ) : (
                    <span className="truncate text-body font-medium text-ink">{title}</span>
                  )}
                  {badges ? (
                    <span data-feed-title-badges className="flex shrink-0 items-center">
                      {badges}
                    </span>
                  ) : null}
                </span>
                {metaFields.length > 0 ? (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    {metaFields.map((def) => (
                      <HookedFieldCell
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
              <HookedFieldCell
                schema={schema}
                def={dateDef}
                obj={obj}
                ctx={ctx}
                size="meta"
                align="inherit"
                className="shrink-0 tabular-nums"
              />
            </button>
          </div>
        );
      })}
    </div>
  );
}
