import { useMemo, useState } from 'react';
import { Boxes, LayoutGrid, Plus, Table2 } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import {
  CardView,
  EmptyState,
  ListTools,
  ObjectPageShell,
  objectCountText,
  ObjectTable,
  TagChips,
  type ObjectTableColumn,
  SearchInput,
  SortSelect,
  ObjectQuickAdd,
} from '../../components/shared';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { ViewSwitcher } from '../../components/shared/ViewSwitcher';
import { filterByQuery } from '../../components/shared/SearchInput';
import { readSortValue, type SortOption } from '../../components/shared/SortSelect';
import { DENSITY, MOTION, type ObjectViewOption } from '../../design';
import { buildSchemaFormModel, type SchemaField } from '../../utils/schemaForm';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { applyFieldConfigToFields } from '../../utils/objectFieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

type GenericViewMode = 'table' | 'card';

const GENERIC_VIEWS: readonly ObjectViewOption<GenericViewMode>[] = [
  { id: 'table', label: '表格', icon: Table2 },
  { id: 'card', label: '卡片', icon: LayoutGrid },
];

export interface GenericObjectViewProps {
  specUrn: string;
  objects: ShiguangObject[];
  onSelect: (obj: ShiguangObject) => void;
  onCreate?: () => void;
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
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
  onQuickCreate,
  onGoCapture,
}: GenericObjectViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={specUrn}
      onCreate={onQuickCreate}
      onOpenAdvanced={onCreate ? () => onCreate() : undefined}
      focusSignal={quickAddSignal}
    />
  ) : null;
  const handleCreateClick = () => {
    if (onQuickCreate) {
      setQuickAddSignal((value) => value + 1);
      return;
    }
    onCreate?.();
  };
  const model = useMemo(() => buildSchemaFormModel(specUrn), [specUrn]);
  const title = model.spec?.title ?? '自定义对象';
  // R13 数据级字段配置：显示名 / 可见性 / 顺序统一从对象类型配置读取（卡片与表格同源）。
  const { config: filterFieldConfig } = useObjectFieldConfig(specUrn);
  const fields = useMemo<SchemaField[]>(
    () => applyFieldConfigToFields<SchemaField>(filterFieldConfig, model.fields),
    [filterFieldConfig, model.fields]
  );
  const list = useMemo(
    () => objects.filter((obj) => obj.spec_urn === specUrn && !obj.deleted_at),
    [objects, specUrn]
  );

  // P2-3 / P2-5：任意新配方即刻有页内搜索与统一排序（键 `shiguang_sort_<specUrn>`）。
  const [searchQuery, setSearchQuery] = useState('');
  const titleField = fields.find((field) => field.key === 'title') ?? fields[0];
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

  const filterFields = useMemo(
    () => buildObjectFilterFields(specUrn, filterFieldConfig, list),
    [filterFieldConfig, list]
  );
  const af = useAppFlowyViewIntegration(specUrn, GENERIC_VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const filter = useObjectFilters(specUrn, filterFields);
  const facetedList = useMemo(
    () =>
      visible.filter((obj) =>
        filter.matches(obj, (o, key) => objectFilterValue(specUrn, o, key))
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, filter.matches]
  );

  const customColumns: ReadonlyArray<ObjectTableColumn> = [
    ...fields.map((field, idx) => {
      const label = field.label;
      const valueText = (obj: ShiguangObject) => displayFieldValue(field, obj.payload?.[field.key]);
      return {
        key: field.key,
        label,
        primary: field.key === 'title' || idx === 0,
        sortValue: (obj: ShiguangObject) => {
          const value = obj.payload?.[field.key];
          if (field.kind === 'number' || field.kind === 'money') {
            return typeof value === 'number' ? value : Number(value) || 0;
          }
          return displayFieldValue(field, value);
        },
        secondary: idx >= 4 && field.key !== 'title',
        // Item 115 (P1-2)：数值 / 日期字段统一右对齐 + tabular-nums（与内置对象页一致）。
        align:
          field.kind === 'number' || field.kind === 'money' || field.kind === 'date' || field.kind === 'datetime'
            ? ('right' as const)
            : undefined,
        cellTitle: (obj: ShiguangObject) => {
          const text = valueText(obj);
          return text && text !== '—' ? text : undefined;
        },
        render: (obj: ShiguangObject) => {
          const numeric =
            field.kind === 'number' ||
            field.kind === 'money' ||
            field.kind === 'date' ||
            field.kind === 'datetime';
          return (
            <span
              className={`${
                field.key === 'title' ? 'font-medium text-ink' : 'text-ink-secondary'
              } ${numeric ? 'tabular-nums' : ''}`}
            >
              {field.key === 'title' ? valueText(obj) || '未命名' : valueText(obj)}
            </span>
          );
        },
      };
    }),
    {
      key: 'tags',
      label: '标签',
      secondary: true,
      sortValue: (obj: ShiguangObject) => (obj.tags ?? []).join(' '),
      render: (obj: ShiguangObject) => <TagChips tags={obj.tags ?? []} max={3} />,
    },
  ];

  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={Boxes}
      label={title}
      count={objectCountText(facetedList.length, list.length)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewId}
          onChange={setViewId}
          ariaLabel={`${title}视图切换`}
          inline
          rightSlot={
            <AppFlowyViewActions
              specUrn={specUrn}
              fields={filterFields}
              activeViewId={viewId}
              label={title}
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={specUrn}
            view={af.customView}
            fields={filterFields}
            label={title}
          />
        ) : (
          <>
        <ListTools
          name="custom"
          search={
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel={`在${title}中搜索`}
              name="custom"
              resultAnnouncement={`${title}：${visible.length} 条`}
              onClear={() => setSearchQuery('')}
            />
          }
          sort={
            <SortSelect
              options={sortOptions}
              value={sortBy}
              onChange={setSortBy}
              ariaLabel={`${title}排序方式`}
              specUrn={specUrn}
            />
          }
          activeCount={filter.activeCount}
            onReset={filter.clearFilters}
          extra={filter.filterNodes}
        />
        </>
        )
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={handleCreateClick}
            aria-label={`新建${title}`}
            title={`新建${title}`}
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">{`新建${title}`}</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={specUrn}
          label={title}
          view={af.customView}
          objects={list}
          fields={filterFields}
          columns={customColumns}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

      {list.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={`还没有${title}`}
          description={`点「新建${title}」或说一句话。`}
          action={
            onGoCapture ? (
              <button
                type="button"
                onClick={onGoCapture}
                className="text-label text-ink-muted underline-offset-2 hover:text-ink hover:underline"
              >
                去记录
              </button>
            ) : undefined
          }
        />
      ) : viewId === 'card' ? (
        <CardView
          key={`${animationKey}::${facetedList.length}`}
          ariaLabel={`${title}卡片`}
          items={facetedList}
          getId={(obj) => obj.object_id}
          getLabel={(obj) =>
            `打开${title}「${
              displayFieldValue(titleField, obj.payload?.[titleField?.key ?? 'title']) || '未命名'
            }」`
          }
          getTitle={(obj) =>
            displayFieldValue(titleField, obj.payload?.[titleField?.key ?? 'title']) || '未命名'
          }
          fields={fields
            .filter((field) => field.key !== (titleField?.key ?? 'title'))
            .map((field) => ({
              key: field.key,
              label: field.label,
              render: (obj: ShiguangObject) => displayFieldValue(field, obj.payload?.[field.key]),
            }))}
          maxFields={4}
          getTags={(obj) => obj.tags ?? []}
          onOpen={onSelect}
          specUrn={specUrn}
          dataAttributes={{ 'data-custom-card-grid': '' }}
          className={MOTION.viewEnterClass}
        />
      ) : (
        <div key={`${animationKey}::${facetedList.length}`} className={`min-w-0 ${MOTION.viewEnterClass}`}>
          {/* 手机端：表格隐藏，改卡片行（<md）。 */}
          <div className="space-y-2 md:hidden" data-custom-table-cards>
            {facetedList.map((obj) => (
              <button
                key={obj.object_id}
                type="button"
                data-object-row={obj.object_id}
                onClick={() => onSelect(obj)}
                className="w-full rounded-lg border border-line bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
              >
                <span className="block truncate text-body font-medium text-ink">
                  {displayFieldValue(titleField, obj.payload?.[titleField?.key ?? 'title']) || '未命名'}
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5">
                  {fields
                    .filter((field) => field.key !== (titleField?.key ?? 'title'))
                    .slice(0, 2)
                    .map((field) => (
                      <span key={field.key} className="text-meta text-ink-muted">
                        {field.label}：{displayFieldValue(field, obj.payload?.[field.key])}
                      </span>
                    ))}
                  <TagChips tags={obj.tags ?? []} max={2} />
                </span>
              </button>
            ))}
          </div>
          <ObjectTable
        specUrn={specUrn}
            name="custom"
            configStorageKey={`shiguang_columns_custom_${specUrn.replace(/[^a-z0-9]+/gi, '_')}`}
            columns={customColumns}
            rows={facetedList}
            rowKey={(obj) => obj.object_id}
            onRowOpen={onSelect}
            emptyText="没有匹配的记录"
          />
        </div>
      )}
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
