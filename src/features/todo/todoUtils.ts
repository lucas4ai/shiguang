/**
 * Pure helpers shared by the todo list / board / calendar views and the
 * todo scope handlers. No React imports — everything here is unit-testable.
 */
import {
  SPEC_URNS,
  normalizeTodoStatus,
  type ShiguangObject,
  type SubtaskItem,
  type TodoStatus,
} from '@shiguang/core';

export type TodoStatusFilter = 'all' | 'active' | 'in_progress' | 'done' | 'cancelled';
export type TodoSortKey = 'priority' | 'due' | 'updated';
export type TodoGroupKey = 'overdue' | 'today' | 'tomorrow' | 'future' | 'none' | 'done';

export const PRIORITY_WEIGHT: Record<string, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

export const PRIORITY_LABELS_LOCAL: Record<string, string> = {
  low: '低',
  normal: '常规',
  high: '高',
  urgent: '紧急',
};

export const BOARD_COLUMNS: Array<{ status: TodoStatus; label: string }> = [
  { status: 'open', label: '未开始' },
  { status: 'in_progress', label: '进行中' },
  { status: 'done', label: '已完成' },
  { status: 'cancelled', label: '已取消' },
];

export const GROUP_ORDER: Array<{ key: TodoGroupKey; label: string }> = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'tomorrow', label: '明天' },
  { key: 'future', label: '未来' },
  { key: 'none', label: '无日期' },
  { key: 'done', label: '已完成' },
];

const DAY_MS = 24 * 3600 * 1000;

export function todoStatusOf(obj: ShiguangObject): TodoStatus {
  return normalizeTodoStatus(obj.payload.status);
}

export function todoPriorityOf(obj: ShiguangObject): string {
  const raw = obj.payload.priority;
  return typeof raw === 'string' && raw ? raw : 'normal';
}

export function matchesTodoFilter(status: TodoStatus, filter: TodoStatusFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return status === 'open' || status === 'in_progress';
  return status === filter;
}

export function dueTimestampOf(obj: ShiguangObject): number {
  const raw = obj.payload.due_at;
  if (typeof raw !== 'string' || !raw) return Number.POSITIVE_INFINITY;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

/** Calendar anchor: due_at first, reminder_at as fallback. */
export function calendarTimestampOf(obj: ShiguangObject): number | null {
  const due = obj.payload.due_at;
  if (typeof due === 'string' && due) {
    const t = new Date(due).getTime();
    if (!Number.isNaN(t)) return t;
  }
  const reminder = obj.payload.reminder_at;
  if (typeof reminder === 'string' && reminder) {
    const t = new Date(reminder).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return null;
}

export function sortTodos(list: ShiguangObject[], sortBy: TodoSortKey): ShiguangObject[] {
  const next = [...list];
  next.sort((a, b) => {
    if (sortBy === 'priority') {
      const pa = PRIORITY_WEIGHT[todoPriorityOf(a)] ?? 9;
      const pb = PRIORITY_WEIGHT[todoPriorityOf(b)] ?? 9;
      if (pa !== pb) return pa - pb;
      return dueTimestampOf(a) - dueTimestampOf(b) || b.updated_at.localeCompare(a.updated_at);
    }
    if (sortBy === 'due') {
      const da = dueTimestampOf(a);
      const db = dueTimestampOf(b);
      if (da !== db) return da - db;
      const pa = PRIORITY_WEIGHT[todoPriorityOf(a)] ?? 9;
      const pb = PRIORITY_WEIGHT[todoPriorityOf(b)] ?? 9;
      return pa - pb || b.updated_at.localeCompare(a.updated_at);
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
  return next;
}

export function subtaskSummaryOf(obj: ShiguangObject): { done: number; total: number } {
  const subtasks = Array.isArray(obj.payload.subtasks)
    ? (obj.payload.subtasks as SubtaskItem[])
    : [];
  return {
    done: subtasks.filter((st) => st?.done).length,
    total: subtasks.length,
  };
}

/** Things 3 style time buckets, evaluated against the due timestamp. */
export function todoGroupOf(obj: ShiguangObject, now: Date): TodoGroupKey {
  const status = todoStatusOf(obj);
  if (status === 'done') return 'done';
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

export function buildTodoGroups(
  list: ShiguangObject[],
  now: Date
): Array<{ key: TodoGroupKey; label: string; items: ShiguangObject[] }> {
  const buckets = new Map<TodoGroupKey, ShiguangObject[]>();
  for (const obj of list) {
    const key = todoGroupOf(obj, now);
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

/**
 * Status word resolution shared by the scope handlers:
 * 已完成/完成/做完 → done, 进行中/开始 → in_progress, 取消 → cancelled,
 * 未开始/重开/重新打开 → open.
 */
export function resolveTodoStatusWord(word: string): TodoStatus | null {
  const compact = word.replace(/\s+/g, '');
  if (/^(已完成|完成|做完|搞完|done)$/u.test(compact)) return 'done';
  if (/^(进行中|开始|做中|in_progress|inprogress)$/u.test(compact)) return 'in_progress';
  if (/^(取消|已取消|不做了|cancelled)$/u.test(compact)) return 'cancelled';
  if (/^(未开始|待办|重新打开|重开|再开|open)$/u.test(compact)) return 'open';
  return null;
}

const PUNCTUATION_RE = /[\s，。！？、：；·…—（）()【】\[\]{}"'`~!@#$%^&*+=|\\/<>?，。]/gu;

/** Normalizes a title for fuzzy comparison: lowercase + punctuation/space stripped. */
export function normalizeTitle(raw: string): string {
  return raw.toLowerCase().replace(PUNCTUATION_RE, '');
}

export interface TodoTitleMatch<T extends ShiguangObject> {
  obj: T;
  score: number;
}

/**
 * Fuzzy-matches a user-supplied title against scoped objects.
 * Exact normalized match (3) beats title-contains-query (2) beats
 * query-contains-title (1). Ties prefer the longer needle match, then
 * the most recently updated object.
 */
export function fuzzyMatchTodoTitle<T extends ShiguangObject>(
  objects: readonly T[],
  rawTitle: string
): TodoTitleMatch<T> | null {
  const needle = normalizeTitle(rawTitle);
  if (!needle) return null;
  let best: TodoTitleMatch<T> | null = null;
  for (const obj of objects) {
    const title = typeof obj.payload.title === 'string' ? obj.payload.title : '';
    if (!title.trim()) continue;
    const hay = normalizeTitle(title);
    if (!hay) continue;
    let score = 0;
    if (hay === needle) score = 3;
    else if (hay.includes(needle)) score = 2;
    else if (needle.includes(hay)) score = 1;
    if (score === 0) continue;
    if (
      !best ||
      score > best.score ||
      (score === best.score && (needle.length > title.length || obj.updated_at > best.obj.updated_at))
    ) {
      best = { obj, score };
    }
  }
  return best;
}

/** Derives a create payload for a todo from a natural-language capture. */
export function buildTodoCreatePayload(
  title: string,
  dueIso: string | null,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    title,
    status: 'open',
    priority: 'normal',
    started_at: null,
    due_at: dueIso,
    reminder_at: null,
    notes: '',
    subtasks: [],
    ...extra,
  };
}

export function isTodoObject(obj: ShiguangObject): boolean {
  return obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at;
}
