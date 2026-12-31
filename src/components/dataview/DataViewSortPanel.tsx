/**
 * DataView 排序面板（design.md §24.6 · Item 134）。
 * 最多 3 级排序：字段下拉 + 方向切换（↑/↓，aria-label）+ 删除；「+ 添加排序」超 3 级禁用；
 * 写入视图级 `view.sort`（设置排序会清除 manualOrder，面板给出提示）。
 */
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { ViewConfig, ViewSortRule } from '../../utils/viewConfig';
import { VIEW_CONFIG_LIMITS } from '../../utils/viewConfig';
import { dataFieldsOf } from './dataViewModel';
import type { ObjectViewSchema } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';

export interface DataViewSortPanelProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  view: ViewConfig;
  onViewChange: (patch: ViewConfigPatch) => void;
}

const selectClass =
  'h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-body text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

export function DataViewSortPanel<T extends ShiguangObject>({
  schema,
  view,
  onViewChange,
}: DataViewSortPanelProps<T>) {
  const fields = dataFieldsOf(schema);
  const rules = view.sort ?? [];
  const hadManualOrder = (view.manualOrder?.length ?? 0) > 0;

  const apply = (next: ViewSortRule[]) => onViewChange({ sort: next });

  const updateRule = (index: number, patch: Partial<ViewSortRule>) => {
    apply(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  };

  const addRule = () => {
    if (rules.length >= VIEW_CONFIG_LIMITS.maxSortRules) return;
    const unused = fields.find((f) => !rules.some((r) => r.field === f.key));
    if (!unused) return;
    apply([...rules, { field: unused.key, direction: 'asc' }]);
  };

  const removeRule = (index: number) => apply(rules.filter((_, i) => i !== index));

  return (
    <div data-dataview-sort-panel className="flex w-[300px] flex-col">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="text-body font-medium text-ink">排序</span>
        <span className="text-meta tabular-nums text-ink-muted">
          {rules.length}/{VIEW_CONFIG_LIMITS.maxSortRules}
        </span>
      </header>
      <div className="flex flex-col gap-1 p-2">
        {rules.length === 0 ? (
          <p className="px-1 py-2 text-meta text-ink-muted">暂无排序规则（未排序时可按拖拽顺序排列）。</p>
        ) : null}
        {rules.map((rule, index) => {
          const def = fields.find((f) => f.key === rule.field);
          return (
            <div
              key={`${rule.field}_${index}`}
              data-sort-row={index}
              className="flex items-center gap-1"
              style={{ minHeight: 32 }}
            >
              <select
                data-sort-field={index}
                aria-label={`排序字段 ${index + 1}`}
                value={rule.field}
                onChange={(event) => updateRule(index, { field: event.target.value })}
                className={selectClass}
              >
                {fields.map((field) => (
                  <option key={field.key} value={field.key}>
                    {field.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-sort-direction={index}
                data-direction={rule.direction}
                aria-label={`排序方向：${rule.direction === 'asc' ? '升序' : '降序'}（点击切换）`}
                onClick={() =>
                  updateRule(index, { direction: rule.direction === 'asc' ? 'desc' : 'asc' })
                }
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 text-meta font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                {rule.direction === 'asc' ? (
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {rule.direction === 'asc' ? '升序' : '降序'}
              </button>
              <button
                type="button"
                data-sort-remove={index}
                aria-label={`删除排序「${def?.label ?? rule.field}」`}
                onClick={() => removeRule(index)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          data-sort-add
          onClick={addRule}
          disabled={rules.length >= VIEW_CONFIG_LIMITS.maxSortRules}
          title={
            rules.length >= VIEW_CONFIG_LIMITS.maxSortRules
              ? '最多 3 级排序'
              : '添加一级排序'
          }
          className="mt-1 inline-flex h-8 items-center justify-center gap-1 rounded-md border border-dashed border-line-strong text-label font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          添加排序
        </button>
        {rules.length > 0 ? (
          <p className="px-1 text-meta text-ink-muted">
            已启用排序规则{hadManualOrder ? '，手动拖拽顺序已清除' : '，手动拖拽排序暂停'}。
          </p>
        ) : null}
      </div>
    </div>
  );
}
