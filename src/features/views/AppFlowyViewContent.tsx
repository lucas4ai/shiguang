/**
 * AppFlowy 风格六视图渲染器（item 126）。
 *
 * 全部复用本项目既有共享视图组件与设计 token：
 * - Grid → `ObjectTable`（隐藏列配置入口，由视图设置统一管）
 * - Gallery → `CardView`（封面图 + 标题 + 摘要 + 标签）
 * - List → 紧凑单列行
 * - Feed → `ObjectTimeline` + 按日分组
 * - Board → `Board` + 按分组字段分列
 * - Timeline → 日期轴 × 分组泳道网格
 */
import { useMemo, type ReactNode } from 'react';
import { CalendarDays, FileText } from 'lucide-react';
import type { BlobRecord, ShiguangObject } from '@shiguang/core';
import { DATA_CARD } from '../../design/dataView';
import { Board, type BoardColumn } from '../../components/shared/Board';
import { CardView } from '../../components/shared/CardView';
import { EmptyState } from '../../components/shared/EmptyState';
import {
  ObjectTable,
  TagChips,
  type ObjectTableColumn,
} from '../../components/shared/ObjectTable';
import { ObjectTimeline } from '../../components/shared/ObjectTimeline';
import { formatShortTime, getObjectTitle } from '../../utils/format';
import type { ObjectFilterField } from '../../components/shared/useObjectFilters';
import {
  applyAppFlowyView,
  dateBucketOf,
  defaultFieldValueGetter,
  groupAppFlowyByDate,
  groupAppFlowyObjects,
  orderedVisibleFields,
  type AppFlowyView,
  type FieldValueGetter,
} from './appFlowyViewModel';

export interface AppFlowyViewContentProps {
  specUrn: string;
  label: string;
  view: AppFlowyView;
  objects: readonly ShiguangObject[];
  fields: readonly ObjectFilterField[];
  /** 对象页既有富表格列（可选）；传入后按视图字段显隐/顺序裁剪。 */
  columns?: readonly ObjectTableColumn[];
  blobsById?: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  animationKey?: string;
}

function resolveCover(
  obj: ShiguangObject,
  blobsById?: Record<string, BlobRecord>
): BlobRecord | undefined {
  if (!blobsById) return undefined;
  const payload = obj.payload ?? {};
  const refs: string[] = [];
  if (typeof payload.cover_ref === 'string' && payload.cover_ref) refs.push(payload.cover_ref);
  if (Array.isArray(payload.media_refs)) {
    for (const ref of payload.media_refs) if (typeof ref === 'string') refs.push(ref);
  }
  for (const ref of refs) {
    const blob = blobsById[ref];
    if (blob?.data_url && blob.mime_type.startsWith('image/')) return blob;
  }
  return undefined;
}

function summaryOf(obj: ShiguangObject, getFieldValue: FieldValueGetter): string {
  for (const key of ['preview', 'summary', 'description', 'body', 'content', 'url']) {
    const text = getFieldValue(obj, key).trim();
    if (text) {
      return text
        .replace(/```[\s\S]*?```/g, '')
        .replace(/^#+\s*/gm, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
    }
  }
  return '';
}

export function AppFlowyViewContent({
  specUrn,
  label,
  view,
  objects,
  fields,
  columns,
  blobsById,
  onSelect,
  animationKey,
}: AppFlowyViewContentProps) {
  const getFieldValue = useMemo(() => defaultFieldValueGetter(specUrn), [specUrn]);
  const processed = useMemo(
    () => applyAppFlowyView(objects, view, fields, getFieldValue),
    [objects, view, fields, getFieldValue]
  );
  const visibleFields = useMemo(
    () => orderedVisibleFields(fields, view.settings),
    [fields, view.settings]
  );
  const compact = view.settings.cardSize === 'compact';

  const tableColumns = useMemo<readonly ObjectTableColumn[]>(() => {
    const order = view.settings.fieldOrder;
    const hidden = new Set(view.settings.hiddenFields);
    if (columns && columns.length > 0) {
      const resolved = columns.filter(
        (col) => col.primary || col.label === '标题' || !hidden.has(col.key ?? col.label)
      );
      return [...resolved].sort((a, b) => {
        const ia = order.indexOf(a.key ?? a.label);
        const ib = order.indexOf(b.key ?? b.label);
        return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
      });
    }
    return visibleFields.map((field, index) => ({
      key: field.key,
      label: field.label,
      primary: index === 0,
      render: (obj: ShiguangObject) => {
        const value = getFieldValue(obj, field.key);
        return <span className="block truncate" title={value || undefined}>{value || '—'}</span>;
      },
      sortValue: (obj: ShiguangObject) => getFieldValue(obj, field.key),
    }));
  }, [columns, view.settings.fieldOrder, view.settings.hiddenFields, visibleFields, getFieldValue]);

  if (processed.length === 0) {
    return (
      <div key={animationKey} className="min-w-0 sg-object-view-enter">
        <EmptyState
          icon={FileText}
          title={objects.length === 0 ? `还没有${label}` : '没有符合当前视图条件的记录'}
          description={
            objects.length === 0
              ? '点「新建」或说一句话。'
              : '调整搜索、排序或筛选条件后再试试。'
          }
        />
      </div>
    );
  }

  const renderCompactCard = (obj: ShiguangObject): ReactNode => {
    const title = getObjectTitle(obj);
    const longFields = new Set(['content', 'body', 'description', 'summary', 'preview', 'key_points', 'aliases', 'text']);
    const metaValues = visibleFields
      .slice(1)
      .filter((field) => !longFields.has(field.key))
      .slice(0, 2)
      .map((field) => ({ label: field.label, value: getFieldValue(obj, field.key).slice(0, 40) }))
      .filter((entry) => entry.value);
    return (
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-title font-semibold text-ink" title={title}>
            {title}
          </span>
          <span className="shrink-0 text-meta tabular-nums text-ink-muted">
            {formatShortTime(getFieldValue(obj, 'updated_at'))}
          </span>
        </div>
        {metaValues.length > 0 && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-ink-secondary">
            {metaValues.map((entry) => (
              <span key={entry.label} className="min-w-0 truncate" title={`${entry.label}: ${entry.value}`}>
                {entry.label} {entry.value}
              </span>
            ))}
          </div>
        )}
        {(obj.tags ?? []).length > 0 && <TagChips tags={obj.tags ?? []} max={3} />}
      </div>
    );
  };

  if (view.type === 'grid') {
    return (
      <div key={animationKey} className="min-w-0 sg-object-view-enter">
        <ObjectTable
          specUrn={specUrn}
          name={`appflowy-${view.id}`}
          columns={tableColumns}
          rows={processed}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
          configurable={false}
        />
      </div>
    );
  }

  if (view.type === 'gallery') {
    return (
      <CardView
        key={animationKey}
        ariaLabel={`${label}画廊视图`}
        items={processed}
        getId={(obj) => obj.object_id}
        getLabel={(obj) => `打开${label}「${getObjectTitle(obj)}」`}
        onOpen={onSelect}
        gridClass={
          compact
            ? 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5'
            : 'grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3'
        }
        dataAttributes={{ 'data-appflowy-gallery': view.id }}
        renderCard={(obj) => {
          const cover = resolveCover(obj, blobsById);
          const title = getObjectTitle(obj);
          const summary = summaryOf(obj, getFieldValue);
          const longFields = new Set(['content', 'body', 'description', 'summary', 'key_points', 'aliases', 'text']);
          const meta = visibleFields
            .slice(1)
            .filter((field) => !longFields.has(field.key))
            .slice(0, 2)
            .map((field) => ({ label: field.label, value: getFieldValue(obj, field.key).slice(0, 40) }))
            .filter((entry) => entry.value);
          return (
            <div className="flex min-h-0 flex-1 flex-col gap-1.5">
              {cover?.data_url && (
                <div className="-mx-3 -mt-3 h-24 shrink-0 overflow-hidden border-b border-line bg-surface-muted">
                  <img
                    src={cover.data_url}
                    alt={cover.filename || title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              )}
              <div className="flex items-center justify-between gap-2 text-meta tabular-nums text-ink-muted">
                <span className="truncate">{meta[0] ? `${meta[0].label} ${meta[0].value}` : label}</span>
                <span className="shrink-0">{formatShortTime(getFieldValue(obj, 'updated_at'))}</span>
              </div>
              <h3 className="line-clamp-2 text-title font-semibold text-ink" title={title}>
                {title}
              </h3>
              {summary && (
                <p className={`${compact ? 'line-clamp-1' : 'line-clamp-2'} text-body text-ink-secondary`}>
                  {summary}
                </p>
              )}
              {meta.length > 1 && (
                <p className="truncate text-meta text-ink-muted">
                  {meta.slice(1).map((entry) => `${entry.label} ${entry.value}`).join(' · ')}
                </p>
              )}
              <div className="mt-auto flex items-center justify-between gap-1 pt-1">
                {(obj.tags ?? []).length > 0 ? <TagChips tags={obj.tags ?? []} max={3} /> : <span />}
              </div>
            </div>
          );
        }}
      />
    );
  }

  if (view.type === 'list') {
    return (
      <div
        key={animationKey}
        role="list"
        aria-label={`${label}列表视图`}
        data-appflowy-list={view.id}
        className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]"
      >
        {processed.map((obj) => {
          const title = getObjectTitle(obj);
          const longFields = new Set(['content', 'body', 'description', 'key_points', 'aliases', 'text']);
          const meta = visibleFields
            .slice(1)
            .filter((field) => !longFields.has(field.key))
            .slice(0, 3)
            .map((field) => ({ label: field.label, value: getFieldValue(obj, field.key).slice(0, 40) }))
            .filter((entry) => entry.value);
          return (
            <button
              key={obj.object_id}
              type="button"
              role="listitem"
              data-object-row={obj.object_id}
              onClick={() => onSelect(obj)}
              className={`flex w-full items-center gap-3 text-left transition-colors hover:bg-surface-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50 ${compact ? 'px-3 py-1.5' : 'px-4 py-2.5'}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-title font-medium text-ink" title={title}>
                  {title}
                </span>
                {!compact && meta.length > 0 && (
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-ink-secondary">
                    {meta.map((entry) => (
                      <span key={entry.label} className="max-w-[200px] truncate">
                        {entry.label} {entry.value}
                      </span>
                    ))}
                  </span>
                )}
              </span>
              {(obj.tags ?? []).length > 0 && !compact && <TagChips tags={obj.tags ?? []} max={2} />}
              <span className="shrink-0 text-meta tabular-nums text-ink-muted">
                {formatShortTime(getFieldValue(obj, 'updated_at'))}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (view.type === 'feed') {
    const groups = groupAppFlowyByDate(processed, view.settings.dateField, false, getFieldValue);
    return (
      <div key={animationKey} className="min-w-0 sg-object-view-enter" data-appflowy-feed={view.id}>
        <ObjectTimeline
          className="space-y-5"
          layout="column"
          groups={groups}
          getItemKey={(obj) => obj.object_id}
          renderItem={(obj) => {
            const title = getObjectTitle(obj);
            const summary = summaryOf(obj, getFieldValue);
            return (
              <button
                type="button"
                data-object-row={obj.object_id}
                onClick={() => onSelect(obj)}
                className={`${DATA_CARD.base} ${DATA_CARD.interactive} flex w-full min-w-0 flex-col gap-1 text-left`}
              >
                <span className="flex items-center gap-1.5 text-meta tabular-nums text-ink-muted">
                  <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {formatShortTime(getFieldValue(obj, view.settings.dateField))}
                  <span className="text-ink-secondary">· {label}</span>
                </span>
                <span className="line-clamp-1 text-title font-semibold text-ink">{title}</span>
                {summary && <span className="line-clamp-2 text-body text-ink-secondary">{summary}</span>}
                {(obj.tags ?? []).length > 0 && <TagChips tags={obj.tags ?? []} max={4} />}
              </button>
            );
          }}
        />
      </div>
    );
  }

  if (view.type === 'board') {
    const groups = groupAppFlowyObjects(processed, view.settings.groupBy, fields, getFieldValue);
    const columns: BoardColumn<ShiguangObject>[] = groups.map((group) => ({
      id: group.key,
      label: group.label,
      ariaLabel: group.label,
      items: group.items,
      aside: <span className="text-meta tabular-nums text-ink-muted">{group.items.length}</span>,
    }));
    return (
      <div key={animationKey} className="min-w-0 sg-object-view-enter" data-appflowy-board={view.id}>
        <Board
          ariaLabel={`${label}看板视图`}
          columns={columns}
          getId={(obj) => obj.object_id}
          onOpen={onSelect}
          layout="scroll"
          cardDensity={compact ? 'compact' : 'comfortable'}
          renderCard={renderCompactCard}
        />
      </div>
    );
  }

  // Timeline：日期轴（列）× 分组泳道（行）。
  const dayGroups = groupAppFlowyByDate(processed, view.settings.dateField, false, getFieldValue);
  const byMonth = dayGroups.filter((g) => g.key !== '未设置日期').length > 14;
  const axis = byMonth
    ? groupAppFlowyByDate(processed, view.settings.dateField, true, getFieldValue)
    : dayGroups;
  const lanes = groupAppFlowyObjects(processed, view.settings.groupBy, fields, getFieldValue);
  const cellOf = new Map<string, ShiguangObject[]>();
  for (const obj of processed) {
    const bucket = dateBucketOf(obj, view.settings.dateField, byMonth, getFieldValue);
    const lane = getFieldValue(obj, view.settings.groupBy).trim() || '__empty__';
    const key = `${lane}::${bucket}`;
    const list = cellOf.get(key);
    if (list) list.push(obj);
    else cellOf.set(key, [obj]);
  }

  return (
    <div
      key={animationKey}
      data-appflowy-timeline={view.id}
      aria-label={`${label}时间线泳道视图`}
      className="min-w-0 overflow-x-auto rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] sg-object-view-enter"
    >
      <div className="inline-flex min-w-full flex-col">
        <div className="flex border-b border-line bg-surface-muted/60">
          <div className="sticky left-0 z-10 w-32 shrink-0 border-r border-line bg-surface-muted/95 px-2 py-1.5 text-label font-semibold text-ink-muted">
            分组 / 日期
          </div>
          {axis.map((col) => (
            <div
              key={col.key}
              className="min-w-[168px] flex-1 border-r border-line/60 px-2 py-1.5 text-label font-medium tabular-nums text-ink-secondary last:border-r-0"
            >
              {col.label}
              <span className="ml-1 text-meta text-ink-muted">{col.items.length}</span>
            </div>
          ))}
        </div>
        {lanes.map((lane) => (
          <div key={lane.key} className="flex border-b border-line/60 last:border-b-0" data-appflowy-timeline-lane={lane.key}>
            <div className="sticky left-0 z-10 flex w-32 shrink-0 flex-col gap-0.5 border-r border-line bg-surface-muted/50 px-2 py-1.5">
              <span className="truncate text-label font-medium text-ink" title={lane.label}>
                {lane.label}
              </span>
              <span className="text-meta tabular-nums text-ink-muted">{lane.items.length} 项</span>
            </div>
            {axis.map((col) => {
              const items = cellOf.get(`${lane.key}::${col.key}`) ?? [];
              return (
                <div key={col.key} className="min-w-[168px] flex-1 space-y-1 border-r border-line/60 p-1 last:border-r-0">
                  {items.map((obj) => (
                    <button
                      key={obj.object_id}
                      type="button"
                      data-object-row={obj.object_id}
                      onClick={() => onSelect(obj)}
                      title={getObjectTitle(obj)}
                      className={`block w-full truncate rounded-md border border-line bg-surface text-left text-meta text-ink transition-colors hover:border-accent/50 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${compact ? 'px-1.5 py-0.5' : 'px-2 py-1'}`}
                    >
                      {getObjectTitle(obj)}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
