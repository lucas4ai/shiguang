/**
 * 待办快捷筛选条（Item 105 能力迁入统一工具栏 · Item 134）。
 *
 * 状态 chips（含计数） + 优先级下拉 + 已生效条件 chips + 清空：全部写入 DataView 的视图级
 * `view.filter`（与筛选项字段同源），不再维护独立过滤状态。
 */
import { X } from 'lucide-react';
import { FilterSelect } from '../../components/shared/FilterSelect';
import {
  describeCondition,
  isConditionActive,
  type ObjectFilterCondition,
  type ObjectFilterField,
} from '../../components/shared/useObjectFilters';
import type { DataViewFilterApi } from '../../components/dataview/DataView';
import { buildFilterGroup } from '../../components/dataview/dataViewModel';
import type { TodoStatusFilter } from './todoUtils';

export interface TodoQuickCounts {
  all: number;
  active: number;
  in_progress: number;
  done: number;
  cancelled: number;
}

export interface TodoQuickFiltersProps {
  api: DataViewFilterApi;
  counts: TodoQuickCounts;
  fields: ObjectFilterField[];
}

const STATUS_QUICK_OPTIONS: ReadonlyArray<{ value: TodoStatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '未完成' },
  { value: 'in_progress', label: '进行中' },
  { value: 'done', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

const PRIORITY_QUICK_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'all', label: '全部优先级' },
  { value: 'high', label: '高优先级' },
  { value: 'medium', label: '中优先级' },
  { value: 'low', label: '低优先级' },
];

function isStatusCond(cond: ObjectFilterCondition): boolean {
  return cond.field === 'status' && (cond.op === 'eq' || cond.op === 'ne');
}

function statusFilterOf(conditions: ObjectFilterCondition[]): TodoStatusFilter {
  const active = conditions.filter((cond) => isStatusCond(cond) && isConditionActive(cond));
  if (active.length === 0) return 'all';
  if (active.length === 1) {
    const cond = active[0]!;
    if (cond.op === 'eq') {
      if (cond.value === 'in_progress') return 'in_progress';
      if (cond.value === 'done') return 'done';
      if (cond.value === 'cancelled') return 'cancelled';
      return 'all';
    }
    return 'all';
  }
  if (
    active.length === 2 &&
    active.every((cond) => cond.op === 'ne') &&
    active.some((cond) => cond.value === 'done') &&
    active.some((cond) => cond.value === 'cancelled')
  ) {
    return 'active';
  }
  return 'all';
}

export function TodoQuickFilters({ api, counts, fields }: TodoQuickFiltersProps) {
  const statusFilter = statusFilterOf(api.conditions);
  const priorityCond = api.conditions.find(
    (cond) => cond.field === 'priority' && cond.op === 'eq' && isConditionActive(cond)
  );
  const priorityValue = priorityCond?.value ?? 'all';

  const applyStatus = (value: TodoStatusFilter) => {
    const others = api.conditions.filter((cond) => !isStatusCond(cond));
    let statusConds: ObjectFilterCondition[] = [];
    if (value === 'all') statusConds = [];
    else if (value === 'active') {
      statusConds = [
        { id: 'quick_status_active_ne_done', field: 'status', op: 'ne', value: 'done' },
        { id: 'quick_status_active_ne_cancelled', field: 'status', op: 'ne', value: 'cancelled' },
      ];
    } else {
      statusConds = [{ id: `quick_status_${value}`, field: 'status', op: 'eq', value }];
    }
    api.setFilter(buildFilterGroup('and', [...others, ...statusConds], api.query));
  };

  const countOf = (value: TodoStatusFilter): number => {
    if (value === 'all') return counts.all;
    if (value === 'active') return counts.active;
    if (value === 'in_progress') return counts.in_progress;
    if (value === 'done') return counts.done;
    return counts.cancelled;
  };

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
    <div data-todo-quick-filters className="flex flex-wrap items-center gap-1 sm:gap-1.5">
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
              data-todo-quick-status={option.value}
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
          name="todo-priority-quick"
          value={priorityValue}
          options={[...PRIORITY_QUICK_OPTIONS]}
          onChange={(value) => api.setQuickEq('priority', value === 'all' ? null : value)}
          ariaLabel="按优先级快速筛选"
        />
      </div>
      {activeConditions.map((cond) => {
        const text = describeCondition(cond, fields);
        return (
          <span
            key={cond.id}
            data-todo-filter-chip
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
          data-todo-filter-clear
          onClick={api.clearFilters}
          className="inline-flex h-7 shrink-0 items-center rounded-md px-2 text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          清空筛选
        </button>
      ) : null}
    </div>
  );
}
