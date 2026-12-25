/**
 * Pure helpers shared by the task list / board views and task scope handlers.
 * No React imports — everything here is unit-testable.
 */
import {
  SPEC_URNS,
  TASK_PERMISSION_LABELS,
  TASK_PERMISSION_SCOPES,
  TASK_STATES,
  TASK_STATE_LABELS,
  normalizeTaskState,
  type ShiguangObject,
  type TaskPermissionScope,
  type TaskState,
} from '@shiguang/core';
import { getObjectTitle } from '../../utils/format';

export type TaskStateFilter = 'all' | TaskState;
export type TaskPermissionFilter = 'all' | TaskPermissionScope;
export type TaskSortKey = 'updated' | 'created' | 'status';

export const TASK_STATE_FILTERS: ReadonlyArray<{ id: TaskStateFilter; label: string }> = [
  { id: 'all', label: '全部' },
  ...TASK_STATES.map((status) => ({ id: status as TaskStateFilter, label: TASK_STATE_LABELS[status] })),
];

export const TASK_BOARD_COLUMNS: ReadonlyArray<{ status: TaskState; label: string }> = TASK_STATES.map(
  (status) => ({ status: status, label: TASK_STATE_LABELS[status] })
);

export const TASK_PERMISSION_FILTERS: ReadonlyArray<{ id: TaskPermissionFilter; label: string }> = [
  { id: 'all', label: '全部权限' },
  ...TASK_PERMISSION_SCOPES.map((scope) => ({
    id: scope as TaskPermissionFilter,
    label: TASK_PERMISSION_LABELS[scope],
  })),
];

/** Linear-like workflow priority: actionable states first, terminal states last. */
export const TASK_STATE_ORDER: Record<TaskState, number> = {
  awaiting_approval: 0,
  running: 1,
  queued: 2,
  failed: 3,
  completed: 4,
};

export function isTaskObject(obj: ShiguangObject): boolean {
  return obj.spec_urn === SPEC_URNS.TASK && !obj.deleted_at;
}

export function taskStateOfObject(obj: ShiguangObject): TaskState {
  return normalizeTaskState(obj.payload.status);
}

export function taskPermissionOfObject(obj: ShiguangObject): TaskPermissionScope | null {
  const raw = obj.payload.permission_scope;
  return typeof raw === 'string' && (TASK_PERMISSION_SCOPES as readonly string[]).includes(raw)
    ? (raw as TaskPermissionScope)
    : null;
}

export function taskStateCounts(list: readonly ShiguangObject[]): Record<TaskStateFilter, number> {
  const counts: Record<TaskStateFilter, number> = {
    all: 0,
    queued: 0,
    awaiting_approval: 0,
    running: 0,
    completed: 0,
    failed: 0,
  };
  for (const obj of list) {
    counts.all += 1;
    counts[taskStateOfObject(obj)] += 1;
  }
  return counts;
}

export function taskPermissionCounts(
  list: readonly ShiguangObject[]
): Record<TaskPermissionFilter, number> {
  const counts: Record<TaskPermissionFilter, number> = {
    all: list.length,
    local_read: 0,
    local_write: 0,
    network: 0,
    exec: 0,
  };
  for (const obj of list) {
    const scope = taskPermissionOfObject(obj);
    if (scope) counts[scope] += 1;
  }
  return counts;
}

export function matchesTaskStateFilter(obj: ShiguangObject, filter: TaskStateFilter): boolean {
  return filter === 'all' || taskStateOfObject(obj) === filter;
}

export function matchesTaskPermissionFilter(
  obj: ShiguangObject,
  filter: TaskPermissionFilter
): boolean {
  return filter === 'all' || taskPermissionOfObject(obj) === filter;
}

/** Returns a new sorted list without mutating the input. */
export function sortTasks(list: readonly ShiguangObject[], sort: TaskSortKey): ShiguangObject[] {
  const next = [...list];
  next.sort((a, b) => {
    if (sort === 'created') return b.created_at.localeCompare(a.created_at);
    if (sort === 'status') {
      const da = TASK_STATE_ORDER[taskStateOfObject(a)] - TASK_STATE_ORDER[taskStateOfObject(b)];
      if (da !== 0) return da;
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
  return next;
}

const PUNCTUATION_RE = /[\s，。！？、：；·…—（）()【】\[\]{}「」『』"'`~!@#$%^&*+=|\\/<>?]/gu;

/** Normalizes a title for fuzzy comparison: lowercase + punctuation/space stripped. */
export function normalizeTaskTitle(raw: string): string {
  return raw.toLowerCase().replace(PUNCTUATION_RE, '');
}

const NON_TITLE_TOKENS = new Set(['它', '这个', '该任务', '该对象', '这条任务', '任务']);

/** Finds a task in scope by exact title first, then fuzzy substring match. */
export function fuzzyMatchTaskTitle<T extends ShiguangObject>(
  objects: readonly T[],
  rawTitle: string
): T | null {
  const cleaned = rawTitle
    .trim()
    .replace(/^[「『“]*/, '')
    .replace(/[」』”]*$/, '')
    .trim();
  if (!cleaned || NON_TITLE_TOKENS.has(cleaned)) return null;
  const tasks = objects.filter(isTaskObject);
  const needle = normalizeTaskTitle(cleaned);
  if (!needle) return null;
  const byUpdated = (a: T, b: T) => b.updated_at.localeCompare(a.updated_at);

  const exact = tasks.filter((o) => normalizeTaskTitle(getObjectTitle(o)) === needle);
  if (exact.length > 0) return [...exact].sort(byUpdated)[0];

  const contains = tasks.filter((o) => normalizeTaskTitle(getObjectTitle(o)).includes(needle));
  if (contains.length > 0) return [...contains].sort(byUpdated)[0];

  const reverse = tasks.filter((o) => needle.includes(normalizeTaskTitle(getObjectTitle(o))));
  if (reverse.length > 0) return [...reverse].sort(byUpdated)[0];
  return null;
}

/** Derives a create payload for a task from a natural-language capture. */
export function buildTaskCreatePayload(
  title: string,
  content: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    title,
    content: content.trim() || title,
    status: 'queued',
    permission_scope: 'local_read',
    summary: '',
    artifacts: [],
    logs: [],
    ...extra,
  };
}
