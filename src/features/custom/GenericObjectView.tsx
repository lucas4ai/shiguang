import { useMemo, useState } from 'react';
import { Boxes, LayoutGrid, Plus, Table2 } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import {
  CountLine,
  EmptyState,
  HeaderStrip,
  MetaChip,
  ObjectPageHeader,
  SearchInput,
  SortSelect,
  StatusBadge,
  TagRow,
  ViewSwitcher,
} from '../../components/shared';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, type SortOption } from '../../components/shared/SortSelect';
import { MOTION, useObjectView, type ObjectViewOption } from '../../design';
import { buildSchemaFormModel, type SchemaField } from '../../utils/schemaForm';
import { TYPE_SCALE } from '../../utils/typography';

type GenericViewId = 'list' | 'table';

const VIEWS: readonly ObjectViewOption<GenericViewId>[] = [
  { id: 'list', label: '列表', icon: LayoutGrid },
  { id: 'table', label: '表格', icon: Table2 },
];

export interface GenericObjectViewProps {
  specUrn: string;
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  onGoCapture?: () => void;
}

/** 按配方字段生成的排序选项：date/datetime → 时间，money/number → 数值，其余 → 标题。 */
function sortOptionsFor(fields: SchemaField[]): Array<SortOption<string>> {
  const options: Array<SortOption<string>> = [{ value: 'updated_desc', label: '最近更新' }];
  const dateField = fields.find((f) => f.kind === 'date' || f.kind === 'datetime');
  if (dateField) options.push({ value: `field:${dateField.key}`, label: `按${dateField.label}` });
  const numberField = fields.find((f) => f.kind === 'money' || f.kind === 'number');
  if (numberField) options.push({ value: `field:${numberField.key}`, label: `按${numberField.label}` });
  options.push({ value: 'title_asc', label: '标题 A→Z' });
  return options;
}

function emptyValueText(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item)).filter(Boolean);
    return items.length > 0 ? items.join('、') : '—';
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function displayFieldValue(field: SchemaField, value: unknown): string {
  if (field.enumOptions && !Array.isArray(value)) {
    const hit = field.enumOptions.find((opt) => opt.value === String(value));
    if (hit && typeof value !== 'boolean') return hit.label;
    if (typeof value === 'boolean') return value ? '是' : '否';
  }
  return emptyValueText(value);
}

/**
 * 通用对象页（ADR-005 §4）：自定义对象无需写代码即可获得
 * 列表 / 表格两视图 + 顶部新建 + 空状态；详情由宿主复用 ObjectWorkspace。
 */
export default function GenericObjectView({
  specUrn,
  objects,
  onSelect,
  onCreate,
  onGoCapture,
}: GenericObjectViewProps) {
  const { viewId, setViewId, animationKey } = useObjectView<GenericViewId>(specUrn, VIEWS);
  const model = useMemo(() => buildSchemaFormModel(specUrn), [specUrn]);
  const title = model.spec?.title ?? '自定义对象';
  // D-6 信息密度：自定义配方描述收敛为一行短描述，完整说明进 tooltip。
  const specDescriptionShort = model.spec?.description
    ? model.spec.description.length > 16
      ? `${model.spec.description.slice(0, 15)}…`
      : model.spec.description
    : undefined;
  const fields = model.fields;
  const previewFields = useMemo(
    () => fields.filter((field) => field.key !== 'title').slice(0, 3),
    [fields]
  );
  const list = useMemo(
    () => objects.filter((obj) => obj.spec_urn === specUrn && !obj.deleted_at),
    [objects, specUrn]
  );

  // P2-3 / P2-5：任意新配方即刻有页内搜索与统一排序（键 `shiguang_sort_<specUrn>`）。
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<string>(() => readSortValue(sortOptionsFor(fields), specUrn));
  const sortOptions = useMemo(() => sortOptionsFor(fields), [fields]);

  const sortedList = useMemo(() => {
    const next = [...list];
    if (sortBy === 'title_asc') {
      return next.sort((a, b) =>
        String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''), 'zh-CN')
      );
    }
    if (sortBy.startsWith('field:')) {
      const key = sortBy.slice('field:'.length);
      const numeric = fields.find((f) => f.key === key && (f.kind === 'money' || f.kind === 'number'));
      return next.sort((a, b) => {
        const va = a.payload?.[key];
        const vb = b.payload?.[key];
        if (numeric) return Number(vb ?? 0) - Number(va ?? 0);
        return String(vb ?? '').localeCompare(String(va ?? ''), 'zh-CN');
      });
    }
    return next.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }, [list, sortBy, fields]);

  const visible = useMemo(
    () =>
      [
        ...filterByQuery(sortedList, searchQuery, (obj) =>
          [
            String(obj.payload?.title ?? ''),
            ...fields.map((field) => {
              const value = obj.payload?.[field.key];
              return Array.isArray(value) ? value.join(' ') : String(value ?? '');
            }),
            ...(Array.isArray(obj.tags) ? obj.tags : []),
          ].join(' ')
        ),
      ],
    [sortedList, searchQuery, fields]
  );

  // P2-5：按配方字段自动生成筛选 facets —— enum 字段一组下拉（最多 2 组）。
  const enumFacets = useMemo(
    () =>
      fields
        .filter((field) => field.enumOptions && field.enumOptions.length > 0)
        .slice(0, 2)
        .map((field) => ({ key: field.key, label: field.label, options: field.enumOptions ?? [] })),
    [fields]
  );
  const [facetValues, setFacetValues] = useState<Record<string, string>>({});
  const facetedList = useMemo(() => {
    let result = visible;
    for (const facet of enumFacets) {
      const selected = facetValues[facet.key];
      if (!selected || selected === 'all') continue;
      result = result.filter((obj) => String(obj.payload?.[facet.key] ?? '') === selected);
    }
    return [...result];
  }, [visible, enumFacets, facetValues]);

  // money / number 字段 → S1.5 计数摘要（求和，只有非零事实才渲染）。
  const summaryField = useMemo(
    () => fields.find((field) => field.kind === 'money' || field.kind === 'number'),
    [fields]
  );
  const summaryTotal = useMemo(() => {
    if (!summaryField) return null;
    const total = visible.reduce((sum, obj) => {
      const v = Number(obj.payload?.[summaryField.key]);
      return Number.isFinite(v) ? sum + v : sum;
    }, 0);
    return total;
  }, [visible, summaryField]);

  const facetFilters = enumFacets.length > 0 && (
    <div className="flex flex-wrap items-center gap-2">
      {enumFacets.map((facet) => (
        <select
          key={facet.key}
          aria-label={`按${facet.label}筛选`}
          value={facetValues[facet.key] ?? 'all'}
          onChange={(e) =>
            setFacetValues((prev) => ({ ...prev, [facet.key]: e.target.value }))
          }
          className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
        >
          <option value="all">全部{facet.label}</option>
          {facet.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ))}
      {Object.values(facetValues).some((v) => v && v !== 'all') && (
        <button
          type="button"
          onClick={() => setFacetValues({})}
          className="text-xs text-accent hover:underline"
        >
          清除筛选
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-3 sm:space-y-5">
      <ObjectPageHeader
        icon={Boxes}
        title={title}
        description={specDescriptionShort ?? model.spec?.description}
        descriptionTitle={model.spec?.description ?? '按自定义配方生成的通用对象视图，支持列表 / 表格与字段编辑。'}
        meta={`${list.length} 条${title} · ${fields.length} 个字段`}
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              aria-label={`新建${title}`}
              title={`新建${title}`}
              className="sg-page-cta inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建{title}</span>
            </button>
          ) : undefined
        }
      />

      {/* S1.5 摘要槽：自定义配方只有计数事实（P2-5 会按字段类型补齐筛选/排序/搜索槽）。 */}
      <HeaderStrip
        name="custom"
        stats={[
          { label: `全部${title}`, value: list.length, hint: `${fields.length} 个字段` },
          ...(summaryField && summaryTotal !== null && summaryTotal !== 0
            ? [{ label: `${summaryField.label}合计`, value: String(summaryTotal), hint: '当前显示合计' }]
            : []),
        ]}
      />

      <ViewSwitcher
        views={VIEWS}
        activeId={viewId}
        onChange={setViewId}
        ariaLabel={`${title}视图切换`}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <CountLine total={list.length} shown={facetedList.length} unit="条" name="custom" />
        <div className="flex items-center gap-2">
          <SearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            ariaLabel={`在${title}中搜索`}
            name="custom"
            resultAnnouncement={`${title}：${visible.length} 条`}
            onClear={() => setSearchQuery('')}
          />
          <SortSelect
            options={sortOptions}
            value={sortBy}
            onChange={setSortBy}
            ariaLabel={`${title}排序方式`}
            specUrn={specUrn}
          />
        </div>
      </div>

      {facetFilters}

      <div key={animationKey} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {list.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={`还没有${title}`}
            description={`点击「新建${title}」或在底部输入框输入名称回车，即可创建第一条${title}。`}
            action={
              <>
                {onCreate && (
                  <button
                    type="button"
                    onClick={onCreate}
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    新建{title}
                  </button>
                )}
                {onGoCapture && (
                  <button
                    type="button"
                    onClick={onGoCapture}
                    className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    去记录
                  </button>
                )}
              </>
            }
          />
        ) : viewId === 'table' ? (
          <>
          {/* 手机端：表格改为卡片行（≤md 不横向挤宽）。 */}
          <div className="space-y-2 md:hidden" data-custom-table-cards>
            {facetedList.map((obj) => (
              <button
                key={obj.object_id}
                type="button"
                data-object-row={obj.object_id}
                onClick={() => onSelect(obj)}
                className="w-full rounded-lg border border-line bg-surface px-3.5 py-3 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
              >
                <span className="block truncate text-sm font-medium text-ink">
                  {displayFieldValue(
                    fields.find((field) => field.key === 'title') ?? fields[0],
                    obj.payload?.[(fields.find((field) => field.key === 'title') ?? fields[0])?.key ?? 'title']
                  ) || '未命名'}
                </span>
                <span className="mt-1.5 block space-y-1">
                  {fields
                    .filter((field) => field.key !== 'title')
                    .map((field) => {
                      const value = obj.payload?.[field.key];
                      return (
                        <span key={field.key} className="flex items-baseline justify-between gap-3 text-xs">
                          <span className="shrink-0 text-ink-muted">{field.label}</span>
                          <span className="min-w-0 truncate text-right text-ink-secondary">
                            {displayFieldValue(field, value) || '—'}
                          </span>
                        </span>
                      );
                    })}
                  {(obj.tags ?? []).length > 0 && (
                    <span className="block pt-1">
                      <TagRow tags={obj.tags ?? []} max={3} />
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-line bg-surface md:block">
            <table className="w-full min-w-max text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-surface-muted/60">
                  {fields.map((field) => (
                    <th
                      key={field.key}
                      scope="col"
                      className="whitespace-nowrap px-3 py-2 text-[11px] font-semibold text-ink-muted"
                    >
                      {field.label}
                    </th>
                  ))}
                  <th scope="col" className="whitespace-nowrap px-3 py-2 text-[11px] font-semibold text-ink-muted">
                    标签
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {facetedList.map((obj) => (
                  <tr
                    key={obj.object_id}
                    data-object-row={obj.object_id}
                    tabIndex={0}
                    onClick={() => onSelect(obj)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSelect(obj);
                    }}
                    className="cursor-pointer transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
                  >
                    {fields.map((field) => {
                      const value = obj.payload?.[field.key];
                      const numeric = field.kind === 'number' || field.kind === 'money';
                      return (
                        <td
                          key={field.key}
                          className={`whitespace-nowrap px-3 py-2 ${
                            field.key === 'title' ? 'font-medium text-ink' : 'text-ink-secondary'
                          } ${numeric ? 'tabular-nums text-right' : ''}`}
                        >
                          {field.key === 'title'
                            ? displayFieldValue(field, value) || '未命名'
                            : displayFieldValue(field, value)}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap px-3 py-2">
                      <TagRow tags={obj.tags ?? []} max={3} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <div className="overflow-hidden rounded-lg border border-line bg-surface py-1">
            <div className="divide-y divide-line/60">
              {facetedList.map((obj) => {
                const statusRaw = obj.payload?.status;
                return (
                  <button
                    key={obj.object_id}
                    type="button"
                    data-object-row={obj.object_id}
                    onClick={() => onSelect(obj)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        {typeof statusRaw === 'string' && statusRaw && (
                          <StatusBadge specUrn={specUrn} status={statusRaw} />
                        )}
                        <span className={`truncate ${TYPE_SCALE.cardTitle} text-ink`}>
                          {String(obj.payload?.title ?? '未命名')}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        {previewFields.map((field) => {
                          const value = obj.payload?.[field.key];
                          if (value === undefined || value === null || value === '') return null;
                          return (
                            <MetaChip key={field.key} tone="muted">
                              {field.label}：{displayFieldValue(field, value)}
                            </MetaChip>
                          );
                        })}
                        <TagRow tags={obj.tags ?? []} max={3} />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
