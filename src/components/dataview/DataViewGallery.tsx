/**
 * DataView 画廊视图（design.md §24.3 / §24.8 / §24.8.1 · Item 134 / 152）。
 * 封面 + 标题 14/500（2 行截断）+ 摘要 14/400（2 行截断）+ 标签胶囊 + meta 12/400；
 * 卡片 padding 12；尺寸 S/M/L → 列数（S 4 / M 3 / L 2）；字段值一律走 fieldDisplay。
 * Item 152：消费 `view.groupBy` + `view.collapsedGroups`（分节网格 + 分组头 32px + 折叠 button
 * `aria-expanded`，折叠隐藏组内卡片并写回 `collapsedGroups` 持久化；`captured_month` → 月份分组节
 * `[data-gallery-month-group]`）；消费 schema 展示 hook `renderCover`（null 回退首字）与
 * `renderTitleLeading` / `renderTitleBadges` / `renderFieldAffix`（affix 非 null 替换纯文本，
 * 保留 data-field-key 锚点）。
 */
import { useCallback, useMemo, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import type { ViewConfig } from '../../utils/viewConfig';
import { V3_VIEW } from '../../design/v3Tokens';
import { FieldCell } from './DataViewFieldCells';
import { displayOf, groupRowsByField, resolveViewFields, titleKeyOf } from './dataViewModel';
import type { ObjectViewSchema, ViewFieldDef } from './types';
import { useDataViewPrefs, type ViewConfigPatch } from './useDataViewPrefs';

export interface DataViewGalleryProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: T[];
  view: ViewConfig;
  ctx: FieldDisplayContext;
  onOpen: (obj: T) => void;
  /**
   * Item 152：分组折叠写回入口。DataView 尚未传入时，画廊回退到 `useDataViewPrefs`
   * （模块级缓存 + 订阅，与 DataView 同一份 `data_views_v2` 状态并持久化）。
   */
  onViewChange?: (patch: ViewConfigPatch) => void;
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
  onViewChange,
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

  // 分组折叠写回：优先使用外层传入的 onViewChange；缺省自持持久化（共享 prefs 缓存）。
  const prefs = useDataViewPrefs(schema);
  const changeView = onViewChange ?? ((patch: ViewConfigPatch) => prefs.updateView(view.id, patch));

  const groups = useMemo(() => {
    if (!view.groupBy) return null;
    const buckets = groupRowsByField(schema, rows, view.groupBy, {
      keepEmpty: false,
      collapsedGroups: view.collapsedGroups ?? [],
    });
    return buckets.length > 0 ? buckets : null;
  }, [schema, rows, view.groupBy, view.collapsedGroups]);

  const toggleGroup = (value: string) => {
    const set = new Set(view.collapsedGroups ?? []);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    changeView({ collapsedGroups: [...set] });
  };

  const affixOf = useCallback(
    (fieldKey: string, obj: T): ReactNode | null =>
      schema.renderFieldAffix ? schema.renderFieldAffix(fieldKey, obj, ctx) ?? null : null,
    [schema, ctx]
  );

  const renderFieldValue = (obj: T, def: ViewFieldDef<T>) => {
    const affix = affixOf(def.key, obj);
    if (affix !== null) {
      return (
        <span
          data-field-key={def.key}
          data-field-kind={def.kind}
          data-field-affix={def.key === titleKey ? 'title' : def.key}
          className="inline-flex min-w-0 max-w-full items-center text-meta text-ink-muted"
        >
          {affix}
        </span>
      );
    }
    return (
      <FieldCell schema={schema} def={def} obj={obj} ctx={ctx} size="meta" align="inherit" />
    );
  };

  const gridClass = `grid gap-3 ${GRID_BY_SIZE[view.cardSize] ?? GRID_BY_SIZE.m}`;

  const renderCard = (obj: T) => {
    const id = schema.getId(obj);
    const title = schema.getTitle(obj);
    const initial = [...title.trim()][0] ?? '·';
    const summaryDisplay = summaryDef ? displayOf(schema, summaryDef, obj, ctx) : null;
    const cover = schema.renderCover ? schema.renderCover(obj) : null;
    const titleAffix = titleDef ? affixOf(titleDef.key, obj) : null;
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
            className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-surface-2 text-display font-semibold text-ink-muted"
          >
            {cover ?? <span>{initial}</span>}
          </div>
          {titleDef ? (
            <span className="flex min-w-0 items-center gap-1.5">
              {schema.renderTitleLeading ? schema.renderTitleLeading(obj, ctx) : null}
              <span className="min-w-0 flex-1">
                {titleAffix !== null ? (
                  <span
                    data-field-key={titleDef.key}
                    data-field-kind={titleDef.kind}
                    data-field-affix="title"
                    className="inline-flex min-w-0 max-w-full items-center text-body font-medium text-ink"
                  >
                    {titleAffix}
                  </span>
                ) : (
                  <span className="line-clamp-2 block text-body font-medium text-ink" title={title}>
                    {displayOf(schema, titleDef, obj, ctx).text}
                  </span>
                )}
              </span>
              {schema.renderTitleBadges ? schema.renderTitleBadges(obj, ctx) : null}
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
              <span key={def.key} className="inline-flex min-w-0 max-w-full items-center">
                {renderFieldValue(obj, def)}
              </span>
            ))}
          </span>
        </button>
      </article>
    );
  };

  return (
    <div
      data-dataview-gallery
      data-card-size={view.cardSize}
      data-grouped={groups ? 'true' : undefined}
      className={groups ? 'flex min-w-0 flex-col gap-4' : gridClass}
    >
      {groups
        ? groups.map((group) => {
            const collapsed = group.collapsed === true;
            const isMonthGroup = view.groupBy === 'captured_month';
            return (
              <section
                key={`grp_${group.value}`}
                data-dataview-group-section={group.value}
                {...(isMonthGroup ? { 'data-gallery-month-group': group.value } : {})}
                className="min-w-0"
              >
                <div
                  data-dataview-group-header={group.value}
                  style={{ height: V3_VIEW.groupRowHeight }}
                  className="mb-2 flex items-center rounded-md bg-surface-3 pr-3"
                >
                  <button
                    type="button"
                    data-group-toggle
                    aria-expanded={!collapsed}
                    aria-label={`${collapsed ? '展开' : '折叠'}分组「${group.label}」`}
                    onClick={() => toggleGroup(group.value)}
                    className="flex h-full w-full items-center gap-1.5 px-3 text-left text-meta font-semibold text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
                  >
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                        collapsed ? '-rotate-90' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate">{group.label}</span>
                    <span className="ml-1.5 shrink-0 tabular-nums font-normal">
                      {' '}
                      {group.count}
                    </span>
                  </button>
                </div>
                {!collapsed ? <div className={gridClass}>{group.rows.map(renderCard)}</div> : null}
              </section>
            );
          })
        : rows.map(renderCard)}
    </div>
  );
}
