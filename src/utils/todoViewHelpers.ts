import { normalizeTodoStatus, type ShiguangObject, type SubtaskItem, type TodoStatus } from '@shiguang/core';
import { formatLocalIsoString } from './format';

export type TodoStatusFilter = 'all' | 'active' | 'in_progress' | 'done' | 'cancelled';
export type TodoSortKey = 'priority' | 'due' | 'updated';
export type TodoGroupKey = 'overdue' | 'today' | 'tomorrow' | 'future' | 'none' | 'done' | 'cancelled';
export type TodoPriority = 'urgent' | 'high' | 'normal' | 'low';

export interface TodoGroup {
  key: TodoGroupKey;
  label: string;
  items: ShiguangObject[];
}

export interface TodoCounts {
  all: number;
  active: number;
  in_progress: number;
  done: number;
  cancelled: number;
  completionRate: number;
}

export const PRIORITY_WEIGHT: Record<TodoPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

export const PRIORITY_OPTIONS: Array<{ value: TodoPriority; label: string; shortLabel: string }> = [
  { value: 'urgent', label: '紧急', shortLabel: '紧急' },
  { value: 'high', label: '高优先级', shortLabel: '高' },
  { value: 'normal', label: '常规', shortLabel: '常规' },
  { value: 'low', label: '低优先级', shortLabel: '低' },
];

export const GROUP_ORDER: Array<{ key: TodoGroupKey; label: string }> = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'tomorrow', label: '明天' },
  { key: 'future', label: '即将到来' },
  { key: 'none', label: '随时' },
  { key: 'done', label: '已完成' },
  { key: 'cancelled', label: '已取消' },
];

const DAY_MS = 24 * 3600 * 1000;

export function getTodoStatus(obj: ShiguangObject): TodoStatus {
  return normalizeTodoStatus(obj.payload.status);
}

export function getTodoPriority(obj: ShiguangObject): TodoPriority {
  const raw = obj.payload.priority;
  if (raw === 'urgent' || raw === 'high' || raw === 'normal' || raw === 'low') return raw;
  return 'normal';
}

export function getTodoDueTimestamp(obj: ShiguangObject): number {
  const raw = obj.payload.due_at;
  if (typeof raw !== 'string' || !raw) return Number.POSITIVE_INFINITY;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

export function matchesTodoFilter(status: TodoStatus, filter: TodoStatusFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return status === 'open' || status === 'in_progress';
  return status === filter;
}

export function sortTodos(list: ShiguangObject[], sortBy: TodoSortKey): ShiguangObject[] {
  const next = [...list];
  next.sort((a, b) => {
    if (sortBy === 'priority') {
      const pa = PRIORITY_WEIGHT[getTodoPriority(a)] ?? 9;
      const pb = PRIORITY_WEIGHT[getTodoPriority(b)] ?? 9;
      if (pa !== pb) return pa - pb;
      return getTodoDueTimestamp(a) - getTodoDueTimestamp(b) || b.updated_at.localeCompare(a.updated_at);
    }
    if (sortBy === 'due') {
      const da = getTodoDueTimestamp(a);
      const db = getTodoDueTimestamp(b);
      if (da !== db) return da - db;
      const pa = PRIORITY_WEIGHT[getTodoPriority(a)] ?? 9;
      const pb = PRIORITY_WEIGHT[getTodoPriority(b)] ?? 9;
      return pa - pb || b.updated_at.localeCompare(a.updated_at);
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
  return next;
}

export function getSubtaskSummary(obj: ShiguangObject): { done: number; total: number } {
  const subtasks = Array.isArray(obj.payload.subtasks)
    ? (obj.payload.subtasks as SubtaskItem[])
    : [];
  return {
    done: subtasks.filter((st) => st?.done).length,
    total: subtasks.length,
  };
}

export function computeTodoCounts(todos: ShiguangObject[]): TodoCounts {
  let active = 0;
  let in_progress = 0;
  let done = 0;
  let cancelled = 0;
  for (const obj of todos) {
    const status = getTodoStatus(obj);
    if (status === 'open' || status === 'in_progress') active += 1;
    if (status === 'in_progress') in_progress += 1;
    if (status === 'done') done += 1;
    if (status === 'cancelled') cancelled += 1;
  }
  const denominator = todos.length - cancelled;
  const completionRate = denominator > 0 ? Math.round((done / denominator) * 100) : 0;
  return { all: todos.length, active, in_progress, done, cancelled, completionRate };
}

/** Things 3 style time buckets, keeping cancelled todos out of active overdue buckets. */
export function getTodoGroupKey(obj: ShiguangObject, now: Date): TodoGroupKey {
  const status = getTodoStatus(obj);
  if (status === 'done') return 'done';
  if (status === 'cancelled') return 'cancelled';
  const dueRaw = obj.payload.due_at;
  if (typeof dueRaw !== 'string' || !dueRaw) return 'none';
  const due = new Date(dueRaw).getTime();
  if (Number.isNaN(due)) return 'none';
  if (due < now.getTime()) return 'overdue';
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueDate = new Date(due);
  const startDue = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
  const dayDiff = Math.round((startDue - startToday) / DAY_MS);
  if (dayDiff <= 0) return 'today';
  if (dayDiff === 1) return 'tomorrow';
  return 'future';
}

export function buildTodoGroups(list: ShiguangObject[], now: Date): TodoGroup[] {
  const buckets = new Map<TodoGroupKey, ShiguangObject[]>();
  for (const obj of list) {
    const key = getTodoGroupKey(obj, now);
    const bucket = buckets.get(key) ?? [];
    bucket.push(obj);
    buckets.set(key, bucket);
  }
  return GROUP_ORDER.filter((g) => (buckets.get(g.key)?.length ?? 0) > 0).map((g) => ({
    key: g.key,
    label: g.label,
    items: buckets.get(g.key)!,
  }));
}

/** Build an ISO timestamp at 18:00 local time with the browser's current timezone offset. */
export function buildDuePresetISO(daysFromNow: number, now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() + daysFromNow);
  d.setHours(18, 0, 0, 0);
  return formatLocalIsoString(d);
}

/** Next Monday at 18:00 local time (if today is Monday, jumps 7 days ahead). */
export function buildNextMondayISO(now: Date = new Date()): string {
  const day = now.getDay(); // 0 = Sun, 1 = Mon, ...
  const daysUntilNextMon = day === 0 ? 1 : 8 - day;
  return buildDuePresetISO(daysUntilNextMon, now);
}

/** Human-readable short label for a chosen quick-add due date. */
export function formatQuickDueLabel(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDue = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = Math.round((startDue - startToday) / DAY_MS);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  const month = date.getMonth() + 1;
  const day = date.getDate();
  return `${month}月${day}日`;
}
