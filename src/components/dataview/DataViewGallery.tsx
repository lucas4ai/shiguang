/**
 * DataView 画廊视图（design.md §24.3 / §24.8 · Item 134）。
 * 封面 + 标题 14/500（2 行截断）+ 摘要 14/400（2 行截断）+ 标签胶囊 + meta 12/400；
 * 卡片 padding 12；尺寸 S/M/L → 列数（S 4 / M 3 / L 2）；字段值一律走 fieldDisplay。
 */
import { useMemo } from 'react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewConfig } from '../../utils/viewConfig';
import { V3_VIEW } from '../../design/v3Tokens';
import { FieldCell } from './DataViewFieldCells';
import { displayOf, resolveViewFields, titleKeyOf } from './dataViewModel';
import type { ObjectViewSchema } from './types';

export interface DataViewGalleryProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onOpen: (obj: T) => void;
}

const GRID_BY_SIZE: Record<string, string> = {
  s: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5',
  m: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
  l: 'grid-cols-1 lg:grid-cols-2 xl:grid-cols-3',
};

export function DataViewGallery<T extends ShiguangObject>({
  schema,
  rows,
  view,
  ctx,
  onOpen,
}: DataViewGalleryProps<T>) {
  const resolved = useMemo(() => resolveViewFields(schema, view), [schema, view]);
  const titleKey = titleKeyOf(schema);
  const visible = resolved.visible;
  const titleDef = visible.find((f) => f.key === titleKey) ?? visible[0] ?? null;
  const summaryDef =
    visible.find((f) => f.key !== titleKey && f.kind === 'longtext') ??
    visible.find((f) => f.key !== titleKey && f.kind === 'text') ??
    null;
  const tagsDef = visible.find((f) => f.kind === 'tags') ?? null;
  const metaDefs = visible
    .filter((f) => f.key !== titleKey && f.key !== summaryDef?.key && f.kind !== 'tags')
    .slice(0, 2);

  return (
    <div
      data-dataview-gallery
      data-card-size={view.cardSize}
      className={`grid gap-3 ${GRID_BY_SIZE[view.cardSize] ?? GRID_BY_SIZE.m}`}
    >
      {rows.map((obj) => {
        const id = schema.getId(obj);
        const title = schema.getTitle(obj);
        const initial = [...title.trim()][0] ?? '·';
        const summaryDisplay = summaryDef ? displayOf(schema, summaryDef, obj, ctx) : null;
        const cover = schema.renderCover ? schema.renderCover(obj) : null;
        return (
          <article
            key={id}
            data-gallery-card={id}
            data-object-row={id}
            style={{ padding: V3_VIEW.galleryPadding }}
            className="group flex min-w-0 cursor-pointer flex-col gap-2 rounded-lg border border-line bg-surface text-left transition-colors hover:border-line-strong focus-within:ring-2 focus-within:ring-accent/50"
          >
            <button
              type="button"
              onClick={() => onOpen(obj)}
              className="flex min-w-0 flex-col gap-2 text-left focus-visible:outline-none"
              aria-label={`打开「${title}」`}
            >
              <div
                aria-hidden="true"
                className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-surface-2 text-display font-semibold text-ink-muted"
              >
                {cover ?? <span>{initial}</span>}
              </div>
              {titleDef ? (
                <span className="line-clamp-2 block text-body font-medium text-ink" title={title}>
                  {displayOf(schema, titleDef, obj, ctx).text}
                </span>
              ) : null}
              {summaryDisplay && !summaryDisplay.isPlaceholder ? (
                <span
                  className="line-clamp-2 block text-body text-ink-secondary"
                  title={summaryDisplay.title}
                >
                  {summaryDisplay.text}
                </span>
              ) : null}
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {tagsDef ? (
                  <FieldCell schema={schema} def={tagsDef} obj={obj} ctx={ctx} size="meta" align="inherit" />
                ) : null}
                {metaDefs.map((def) => (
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
            </button>
          </article>
        );
      })}
    </div>
  );
}
