/**
 * 任务快捷筛选条（既有任务状态 / 权限筛选能力迁入统一工具栏 · Item 135）。
 *
 * 状态 chips（全部 + 5 态，带计数）+ 权限下拉 + 已生效条件 chips + 清空：全部写入
 * DataView 的视图级 `view.filter`（与筛选项字段同源），不再维护独立过滤状态。
 */
import { X } from 'lucide-react';
import {
  TASK_PERMISSION_LABELS,
  TASK_PERMISSION_SCOPES,
  TASK_STATES,
  TASK_STATE_LABELS,
  type TaskState,
} from '@shiguang/core';
import { FilterSelect } from '../../components/shared/FilterSelect';
import {
  describeCondition,
  isConditionActive,
  type ObjectFilterCondition,
  type ObjectFilterField,
} from '../../components/shared/useObjectFilters';
import type { DataViewFilterApi } from '../../components/dataview/DataView';
import { buildFilterGroup } from '../../components/dataview/dataViewModel';
import type { TaskStateFilter } from './taskUtils';

export type TaskQuickCounts = Record<TaskStateFilter, number>;

export interface TaskQuickFiltersProps {
  api: DataViewFilterApi;
  counts: TaskQuickCounts;
  fields: ObjectFilterField[];
}

const STATUS_QUICK_OPTIONS: ReadonlyArray<{ value: TaskStateFilter; label: string }> = [
  { value: 'all', label: '全部' },
  ...TASK_STATES.map((state) => ({ value: state as TaskStateFilter, label: TASK_STATE_LABELS[state] })),
];

const PERMISSION_QUICK_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'all', label: '全部权限' },
  ...TASK_PERMISSION_SCOPES.map((scope) => ({ value: scope, label: TASK_PERMISSION_LABELS[scope] })),
];

function isStatusCond(cond: ObjectFilterCondition): boolean {
  return cond.field === 'status' && cond.op === 'eq';
}

function statusFilterOf(conditions: ObjectFilterCondition[]): TaskStateFilter {
  const active = conditions.filter((cond) => isStatusCond(cond) && isConditionActive(cond));
  if (active.length !== 1) return 'all';
  const value = active[0]!.value;
  return (TASK_STATES as readonly string[]).includes(value) ? (value as TaskState) : 'all';
}

export function TaskQuickFilters({ api, counts, fields }: TaskQuickFiltersProps) {
  const statusFilter = statusFilterOf(api.conditions);
  const permissionCond = api.conditions.find(
    (cond) => cond.field === 'permission_scope' && cond.op === 'eq' && isConditionActive(cond)
  );
  const permissionValue = permissionCond?.value ?? 'all';

  const applyStatus = (value: TaskStateFilter) => {
    const others = api.conditions.filter((cond) => !isStatusCond(cond));
    const statusConds: ObjectFilterCondition[] =
      value === 'all' ? [] : [{ id: `quick_status_${value}`, field: 'status', op: 'eq', value }];
    api.setFilter(buildFilterGroup(api.combinator, [...others, ...statusConds], api.query));
  };

  const countOf = (value: TaskStateFilter): number => counts[value] ?? 0;
  const activeConditions = api.conditions.filter(isConditionActive);

  const removeCondition = (cond: ObjectFilterCondition) => {
    api.setFilter(
      buildFilterGroup(
        api.combinator,
        api.conditions.filter((entry) => entry.id !== cond.id),
        api.query
      )
    );
  };

  return (
    <div data-task-quick-filters className="flex flex-wrap items-center gap-1 sm:gap-1.5">
      <div
        role="group"
        aria-label="按状态快速筛选"
        className="flex shrink-0 items-center gap-1 sm:gap-1.5"
      >
        {STATUS_QUICK_OPTIONS.map((option) => {
          const active = statusFilter === option.value;
          return (
            <button
              key={option.value}
              type="button"
              data-task-quick-status={option.value}
              aria-pressed={active}
              onClick={() => applyStatus(option.value)}
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                active
                  ? 'border-accent/60 bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {option.label}
              <span className="tabular-nums text-ink-muted">{countOf(option.value)}</span>
            </button>
          );
        })}
      </div>
      <div className="w-28 shrink-0">
        <FilterSelect
          name="task-permission-quick"
          value={permissionValue}
          options={[...PERMISSION_QUICK_OPTIONS]}
          onChange={(value) => api.setQuickEq('permission_scope', value === 'all' ? null : value)}
          ariaLabel="按权限快速筛选"
        />
      </div>
      {activeConditions.map((cond) => {
        const text = describeCondition(cond, fields);
        return (
          <span
            key={cond.id}
            data-task-filter-chip
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-line bg-surface-2 pl-2 pr-1 text-label font-medium text-ink-secondary"
          >
            {text}
            <button
              type="button"
              aria-label={`移除筛选「${text}」`}
              onClick={() => removeCondition(cond)}
              className="inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        );
      })}
      {api.activeCount > 0 ? (
        <button
          type="button"
          data-task-filter-clear
          onClick={api.clearFilters}
          className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          清空筛选
        </button>
      ) : null}
    </div>
  );
}
