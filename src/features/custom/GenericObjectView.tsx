import { useMemo } from 'react';
import { Boxes, LayoutGrid, Plus, Table2 } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import {
  CountLine,
  EmptyState,
  HeaderStrip,
  MetaChip,
  ObjectPageHeader,
  StatusBadge,
  TagRow,
  ViewSwitcher,
} from '../../components/shared';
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
  const fields = model.fields;
  const previewFields = useMemo(
    () => fields.filter((field) => field.key !== 'title').slice(0, 3),
    [fields]
  );
  const list = useMemo(
    () => objects.filter((obj) => obj.spec_urn === specUrn && !obj.deleted_at),
    [objects, specUrn]
  );

  return (
    <div className="space-y-5">
      <ObjectPageHeader
        icon={Boxes}
        title={title}
        description={model.spec?.description ?? '按自定义配方生成的通用对象视图，支持列表 / 表格与字段编辑。'}
        meta={`${list.length} 条${title} · ${fields.length} 个字段`}
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={onCreate}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-accent-hover dark:text-slate-950"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              新建{title}
            </button>
          ) : undefined
        }
      />

      {/* S1.5 摘要槽：自定义配方只有计数事实（P2-5 会按字段类型补齐筛选/排序/搜索槽）。 */}
      <HeaderStrip
        name="custom"
        stats={[{ label: `全部${title}`, value: list.length, hint: `${fields.length} 个字段` }]}
      />

      <ViewSwitcher
        views={VIEWS}
        activeId={viewId}
        onChange={setViewId}
        ariaLabel={`${title}视图切换`}
      />

      <CountLine total={list.length} shown={list.length} unit="条" name="custom" />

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
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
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
                {list.map((obj) => (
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
        ) : (
          <div className="overflow-hidden rounded-lg border border-line bg-surface py-1">
            <div className="divide-y divide-line/60">
              {list.map((obj) => {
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
