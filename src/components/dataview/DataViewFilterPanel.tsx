/**
 * DataView 筛选面板（design.md §24.6 · Item 134）。
 * 条件组（全部满足 / 任一满足）+ 条件行（字段 / 操作符 / 值）+ 添加条件；
 * 派生筛选项（如「已逾期」）只在这里出现；写入视图级 `view.filter`。
 */
import { Plus, Trash2 } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { ViewConfig } from '../../utils/viewConfig';
import {
  ValueControl,
  conditionNeedsValue,
  operatorLabel,
  operatorsForField,
  type ObjectFilterCondition,
  type ObjectFilterField,
  type ObjectFilterOperator,
} from '../shared/useObjectFilters';
import { buildFilterFields, buildFilterGroup, filterDefsOf } from './dataViewModel';
import type { ObjectViewSchema } from './types';
import type { ViewConfigPatch } from './useDataViewPrefs';

export interface DataViewFilterPanelProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  rows: readonly T[];
  view: ViewConfig;
  onViewChange: (patch: ViewConfigPatch) => void;
}

const selectClass =
  'h-8 min-w-0 rounded-md border border-line bg-surface px-2 text-body text-ink-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50';

function nextConditionId(): string {
  return `fc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function DataViewFilterPanel<T extends ShiguangObject>({
  schema,
  rows,
  view,
  onViewChange,
}: DataViewFilterPanelProps<T>) {
  const fields = buildFilterFields(schema, rows);
  const fieldMap = new Map(fields.map((f) => [f.key, f] as const));
  const filter = view.filter;
  const combinator = filter?.combinator ?? 'and';
  const conditions = filter?.conditions ?? [];
  const derivedKeys = new Set((schema.filterOnlyFields ?? []).map((f) => f.key));
  const dataFieldList = fields.filter((f) => !derivedKeys.has(f.key));
  const derivedFieldList = fields.filter((f) => derivedKeys.has(f.key));

  const apply = (next: ObjectFilterCondition[], nextCombinator: 'and' | 'or' = combinator) => {
    onViewChange({ filter: buildFilterGroup(nextCombinator, next, filter?.query) });
  };

  const updateCondition = (index: number, patch: Partial<ObjectFilterCondition>) => {
    apply(conditions.map((cond, i) => (i === index ? { ...cond, ...patch } : cond)));
  };

  const changeField = (index: number, nextKey: string) => {
    const field = fieldMap.get(nextKey);
    if (!field) return;
    const allowed = operatorsForField(field);
    updateCondition(index, { field: nextKey, op: allowed[0] as ObjectFilterOperator, value: '' });
  };

  const addCondition = () => {
    const first = fields[0];
    if (!first) return;
    const allowed = operatorsForField(first);
    apply([
      ...conditions,
      {
        id: nextConditionId(),
        field: first.key,
        op: allowed[0] as ObjectFilterOperator,
        value: '',
      },
    ]);
  };

  const removeCondition = (index: number) => apply(conditions.filter((_, i) => i !== index));

  return (
    <div data-dataview-filter-panel className="flex w-[300px] flex-col">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="text-body font-medium text-ink">筛选</span>
        <div
          role="group"
          aria-label="条件组合方式"
          className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface p-0.5"
        >
          {(
            [
              { value: 'and', label: '全部满足' },
              { value: 'or', label: '任一满足' },
            ] as const
          ).map((option) => {
            const active = combinator === option.value;
            return (
              <button
                key={option.value}
                type="button"
                data-filter-combinator={option.value}
                aria-pressed={active}
                onClick={() => apply(conditions, option.value)}
                className={`inline-flex h-6 items-center rounded px-1.5 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  active
                    ? 'bg-surface-2 text-ink shadow-[var(--sg-shadow-card)]'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </header>
      <div className="flex flex-col gap-1.5 p-2">
        {conditions.length === 0 ? (
          <p className="px-1 py-2 text-meta text-ink-muted">暂无筛选条件。</p>
        ) : null}
        {conditions.map((cond, index) => {
          const field = fieldMap.get(cond.field);
          if (!field) return null;
          const allowed = operatorsForField(field);
          return (
            <div
              key={cond.id}
              data-filter-row={index}
              className="flex flex-col gap-1 rounded-md border border-line/70 p-1.5"
            >
              <div className="flex items-center gap-1">
                <select
                  data-filter-field={index}
                  aria-label={`筛选字段 ${index + 1}`}
                  value={cond.field}
                  onChange={(event) => changeField(index, event.target.value)}
                  className={`${selectClass} flex-1`}
                >
                  <optgroup label="字段">
                    {dataFieldList.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </optgroup>
                  {derivedFieldList.length > 0 ? (
                    <optgroup label="派生筛选">
                      {derivedFieldList.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                </select>
                <button
                  type="button"
                  data-filter-remove={index}
                  aria-label={`删除筛选「${field.label}」`}
                  onClick={() => removeCondition(index)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex items-center gap-1">
                <select
                  data-filter-op={index}
                  aria-label={`筛选操作 ${index + 1}`}
                  value={cond.op}
                  onChange={(event) =>
                    updateCondition(index, { op: event.target.value as ObjectFilterOperator })
                  }
                  className={`${selectClass} flex-1`}
                >
                  {allowed.map((op) => (
                    <option key={op} value={op}>
                      {operatorLabel(op)}
                    </option>
                  ))}
                </select>
                {conditionNeedsValue(cond.op) ? (
                  <div className="min-w-0 flex-1">
                    <ValueControl
                      field={field as ObjectFilterField}
                      cond={cond}
                      onChange={(value) => updateCondition(index, { value })}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          data-filter-add
          onClick={addCondition}
          className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-dashed border-line-strong text-label font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          添加条件
        </button>
        <p className="px-1 text-meta text-ink-muted">
          派生字段（{filterDefsOf(schema)
            .filter((d) => d.kind === 'derived')
            .map((d) => d.def.label)
            .join('、') || '无'}
          ）仅用于筛选，不会作为数据列。关键词在工具栏搜索框输入。
        </p>
      </div>
    </div>
  );
}
