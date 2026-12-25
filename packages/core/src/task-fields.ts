/**
 * Task (任务) v1 payload helpers.
 *
 * A task is an asynchronous, permission-controlled execution unit:
 * `content` describes what to do (execution target, crdt), `status` tracks the
 * Linear-style workflow (queued → awaiting_approval → running → completed/failed),
 * `permission_scope` declares the capability boundary, and `logs` /
 * `artifacts` make execution traceable (GitHub Issues style).
 *
 * Unknown payload fields keep passing through untouched.
 */

export type TaskState = 'queued' | 'awaiting_approval' | 'running' | 'completed' | 'failed';

export const TASK_STATES: readonly TaskState[] = [
  'queued',
  'awaiting_approval',
  'running',
  'completed',
  'failed',
];

/** Chinese labels, kept in sync with `STATUS_SEMANTICS` in the design layer. */
export const TASK_STATE_LABELS: Record<TaskState, string> = {
  queued: '排队中',
  awaiting_approval: '待授权',
  running: '执行中',
  completed: '已完成',
  failed: '失败',
};

export type TaskPermissionScope = 'local_read' | 'local_write' | 'network' | 'exec';

export const TASK_PERMISSION_SCOPES: readonly TaskPermissionScope[] = [
  'local_read',
  'local_write',
  'network',
  'exec',
];

/** Chinese labels, kept in sync with `PERMISSION_LABELS` in `src/utils/format.ts`. */
export const TASK_PERMISSION_LABELS: Record<TaskPermissionScope, string> = {
  local_read: '本地读取',
  local_write: '本地写入',
  network: '网络请求',
  exec: '受控执行',
};

import type { TaskArtifactItem } from './types';

export function isTaskState(value: unknown): value is TaskState {
  return typeof value === 'string' && (TASK_STATES as readonly string[]).includes(value);
}

/** Normalizes an arbitrary payload value into a valid task state. */
export function normalizeTaskState(value: unknown, fallback: TaskState = 'queued'): TaskState {
  return isTaskState(value) ? value : fallback;
}

export function isTaskPermissionScope(value: unknown): value is TaskPermissionScope {
  return typeof value === 'string' && (TASK_PERMISSION_SCOPES as readonly string[]).includes(value);
}

/** Returns null when the scope is absent or unrecognized (never invents permissions). */
export function normalizeTaskPermissionScope(value: unknown): TaskPermissionScope | null {
  return isTaskPermissionScope(value) ? value : null;
}

/** Typed helper for the task v1 payload. All non-required fields are optional. */
export interface TaskPayload extends Record<string, unknown> {
  title: string;
  /** 执行目标（merge 规则 crdt）。 */
  content: string;
  /** 任务状态（merge 规则 lww）。 */
  status: TaskState;
  permission_scope?: TaskPermissionScope;
  summary?: string;
  artifacts?: TaskArtifactItem[];
  logs?: string[];
  completed_at?: string | null;
  reminder_at?: string | null;
  /** v1.1: 发起人（谁请求执行该任务，可选）。 */
  requested_by?: string | null;
  /** v1.1: 预估时长（分钟，可选）。 */
  estimate_minutes?: number | null;
}

/** Resolves the workflow status of a task object, defaulting to `queued`. */
export function taskStateOf(obj: { payload: Record<string, unknown> }): TaskState {
  return normalizeTaskState(obj.payload.status);
}

export function taskPermissionScopeOf(obj: {
  payload: Record<string, unknown>;
}): TaskPermissionScope | null {
  return normalizeTaskPermissionScope(obj.payload.permission_scope);
}

/** Defensive artifact reader: only well-formed items with a name survive. */
export function taskArtifactsOf(obj: { payload: Record<string, unknown> }): TaskArtifactItem[] {
  const raw = obj.payload.artifacts;
  if (!Array.isArray(raw)) return [];
  const result: TaskArtifactItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.name !== 'string' || !record.name.trim()) continue;
    const artifact: TaskArtifactItem = {
      name: record.name,
      kind: typeof record.kind === 'string' ? record.kind : '',
    };
    if (typeof record.blob_id === 'string' && record.blob_id) artifact.blob_id = record.blob_id;
    if (typeof record.object_id === 'string' && record.object_id) artifact.object_id = record.object_id;
    result.push(artifact);
  }
  return result;
}

/** Defensive log reader: only non-empty string lines survive. */
export function taskLogsOf(obj: { payload: Record<string, unknown> }): string[] {
  const raw = obj.payload.logs;
  if (!Array.isArray(raw)) return [];
  return raw.filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
}

/** Appends a log line (trimmed, non-empty) following the `append` merge rule. */
export function appendTaskLog(current: unknown, addition: string): string[] {
  const base = Array.isArray(current)
    ? current.filter((line): line is string => typeof line === 'string' && line.trim().length > 0)
    : [];
  const line = addition.trim();
  if (!line) return base;
  return [...base, line];
}

/** Appends a task artifact, deduplicating by exact JSON shape. */
export function appendTaskArtifact(current: unknown, item: TaskArtifactItem): TaskArtifactItem[] {
  const base = taskArtifactsOf({ payload: { artifacts: current } });
  const next: TaskArtifactItem = {
    name: item.name,
    kind: typeof item.kind === 'string' ? item.kind : '',
    ...(typeof item.blob_id === 'string' && item.blob_id ? { blob_id: item.blob_id } : {}),
    ...(typeof item.object_id === 'string' && item.object_id ? { object_id: item.object_id } : {}),
  };
  const serialized = JSON.stringify(next);
  if (base.some((existing) => JSON.stringify(existing) === serialized)) return base;
  return [...base, next];
}

/** Stamp used by the existing `handleApproveTask` (HH:MM local time). */
export function buildTaskLogLine(message: string, now: Date = new Date()): string {
  const stamp = now.toTimeString().slice(0, 5);
  return `${stamp} ${message.trim()}`;
}

/** Splits a leading `HH:MM` / `HH:MM:SS` / `YYYY-MM-DD HH:MM` timestamp from a log line. */
export function splitTaskLogTimestamp(line: string): { timestamp: string | null; message: string } {
  const match = /^(\d{1,2}:\d{2}(?::\d{2})?|\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}(?::\d{2})?)\s+([\s\S]*)$/.exec(
    line.trim()
  );
  return match
    ? { timestamp: match[1], message: match[2] }
    : { timestamp: null, message: line.trim() };
}

/**
 * Resolves a Chinese or raw enum state word for scope commands.
 * Returns null when the word does not clearly identify a state.
 */
export function resolveTaskStateWord(word: string): TaskState | null {
  const compact = word.replace(/\s+/g, '').replace(/^[「『]|[」』]$/g, '');
  if (!compact) return null;
  if (/^(排队中|排队|等待中|待排队|待执行|queued)$/i.test(compact)) return 'queued';
  if (/^(待授权|等待授权|需要授权|授权|awaiting_?approval|approval)$/i.test(compact)) {
    return 'awaiting_approval';
  }
  if (/^(执行中|运行中|进行中|已启动|running|in_?progress)$/i.test(compact)) return 'running';
  if (/^(已完成|完成|做完|成功|completed|done)$/i.test(compact)) return 'completed';
  if (/^(失败|已失败|出错|报错|failed|error)$/i.test(compact)) return 'failed';
  return null;
}
