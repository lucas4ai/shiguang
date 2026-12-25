import type {
  ActivityLog,
  ActorKind,
  ProcessingRun,
  RawEntry,
  ShiguangObject,
  SyncOp,
} from './types';

/**
 * Unified operation timeline (B.1): merges raw inputs, AI runs, sync ops and
 * search activity logs into one reverse-chronological view with field-level
 * old→new reconstruction. Pure functions so sorting/diffing are unit-testable.
 *
 * Timeline entries are NOT fed into the inverted index (留痕不用于检索，但可基于记录查找).
 */

export type TimelineKind = 'raw' | 'run' | 'op' | 'search' | 'system';

export interface FieldChange {
  path: string;
  old_value: unknown;
  new_value: unknown;
}

export interface TimelineEntry {
  id: string;
  kind: TimelineKind;
  at: string;
  actor_kind: ActorKind;
  summary: string;
  /** Full verbatim raw input / search term for expandable details. */
  raw_text?: string;
  /** Involved object ids (titles rendered by the view). */
  object_ids: string[];
  spec_urn?: string;
  field_changes?: FieldChange[];
  details?: string;
}

function parseValue(json: string | null | undefined): unknown {
  if (json === undefined || json === null || json === '') return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return json;
  }
}

function splitPath(path: string): string[] {
  return path.split('.').filter(Boolean);
}

export function getPathValue(root: Record<string, unknown>, path: string): unknown {
  let current: unknown = root;
  for (const segment of splitPath(path)) {
    if (current === null || typeof current !== 'object') return undefined;
    const container = current as Record<string, unknown> | unknown[];
    if (Array.isArray(container)) {
      const idx = Number(segment);
      current = Number.isInteger(idx) ? container[idx] : undefined;
    } else {
      current = (container as Record<string, unknown>)[segment];
    }
  }
  return current;
}

function setPathValue(root: Record<string, unknown>, path: string, value: unknown): void {
  const parts = splitPath(path);
  if (parts.length === 0) return;
  let current: Record<string, unknown> = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    const next = current[key];
    if (next === null || typeof next !== 'object' || Array.isArray(next)) {
      const created: Record<string, unknown> = {};
      current[key] = created;
      current = created;
    } else {
      current = next as Record<string, unknown>;
    }
  }
  current[parts[parts.length - 1]] = value;
}

/**
 * Walks SyncOps newest-first starting from the current object state to
 * reconstruct each op's old→new field change purely from the op log.
 */
export function deriveFieldChanges(
  ops: readonly SyncOp[],
  objectsById: Record<string, ShiguangObject>
): Map<string, FieldChange[]> {
  void objectsById;
  const chronological = [...ops].sort(
    (a, b) => a.hlc.localeCompare(b.hlc) || a.created_at.localeCompare(b.created_at)
  );
  const snapshots = new Map<string, Record<string, unknown>>();
  const changes = new Map<string, FieldChange[]>();

  for (const op of chronological) {
    let snap = snapshots.get(op.object_id);
    if (!snap) {
      snap = {};
      snapshots.set(op.object_id, snap);
    }
    const oldValue = getPathValue(snap, op.path);
    const newValue =
      op.op_type === 'delete_soft' || op.op_type === 'purge'
        ? op.created_at
        : op.op_type === 'restore'
          ? null
          : parseValue(op.value_json);
    changes.set(op.op_id, [{ path: op.path, old_value: oldValue, new_value: newValue }]);
    setPathValue(snap, op.path, newValue);
  }
  return changes;
}

export function formatFieldValue(value: unknown, max = 120): string {
  if (value === undefined || value === null) return '—';
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (!text) return '""';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export function titleOfObject(objectId: string, objectsById: Record<string, ShiguangObject>): string {
  const obj = objectsById[objectId];
  if (!obj) return objectId;
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : objectId;
}

const KIND_ORDER: Record<TimelineKind, number> = { op: 0, run: 1, raw: 2, search: 3, system: 4 };

export interface TimelineInput {
  rawEntries: readonly RawEntry[];
  processingRuns: readonly ProcessingRun[];
  syncOps: readonly SyncOp[];
  activityLogs: readonly ActivityLog[];
  objectsById: Record<string, ShiguangObject>;
  fieldChanges?: Map<string, FieldChange[]>;
}

/** Merges all four activity stores into a deterministic reverse-chronological timeline. */
export function buildTimelineEntries(input: TimelineInput): TimelineEntry[] {
  const {
    rawEntries,
    processingRuns,
    syncOps,
    activityLogs,
    objectsById,
    fieldChanges = deriveFieldChanges(syncOps, objectsById),
  } = input;
  const entries: TimelineEntry[] = [];

  for (const raw of rawEntries) {
    const text = raw.content_text?.trim() || '（纯多媒体附件输入）';
    entries.push({
      id: `raw:${raw.raw_id}`,
      kind: 'raw',
      at: raw.captured_at,
      actor_kind: 'human',
      summary: `输入『${formatFieldValue(text, 48)}』`,
      raw_text: raw.content_text ?? '',
      object_ids: [],
      details: `${raw.modality} · ${raw.source_device}${raw.blob_ids.length ? ` · ${raw.blob_ids.length} 个附件` : ''}`,
    });
  }

  for (const run of processingRuns) {
    const titles = run.outputs.map((out) => titleOfObject(out.object_id, objectsById));
    const status = run.status === 'succeeded' ? '完成' : run.status === 'failed' ? '失败' : run.status;
    entries.push({
      id: `run:${run.run_id}`,
      kind: 'run',
      at: run.created_at,
      actor_kind: 'ai',
      summary: `AI 分流（${status}）${titles.length ? ` → ${titles.join('、')}` : run.error_message ? `：${formatFieldValue(run.error_message, 60)}` : '（无输出）'}`,
      object_ids: run.outputs.map((out) => out.object_id),
      spec_urn: run.outputs[0]?.spec_urn,
      details: `${run.provider} · ${run.model_name} · ${run.prompt_version}`,
    });
  }

  for (const op of syncOps) {
    const change = fieldChanges.get(op.op_id) ?? [];
    const title = titleOfObject(op.object_id, objectsById);
    const newValue = change[0]?.new_value;
    const verb =
      op.op_type === 'delete_soft'
        ? '软删除'
        : op.op_type === 'purge'
          ? '彻底抹除'
          : op.op_type === 'restore'
            ? '恢复'
            : op.op_type === 'add'
              ? '追加'
              : op.op_type === 'remove'
                ? '移除'
                : '修改';
    entries.push({
      id: `op:${op.op_id}`,
      kind: 'op',
      at: op.created_at || op.hlc,
      actor_kind: op.actor_kind,
      summary:
        verb === '修改' || verb === '追加' || verb === '移除'
          ? `${verb} ${title} 的 ${op.path} → ${formatFieldValue(newValue, 48)}`
          : `${verb} ${title}`,
      object_ids: [op.object_id],
      spec_urn: op.spec_urn || objectsById[op.object_id]?.spec_urn,
      field_changes: change,
      details: `${op.op_type} · ${op.merge_hint ?? 'lww'} · ${op.hlc}`,
    });
  }

  for (const log of activityLogs) {
    // `system` rows explain an automatic derived write (ADR-012 daily sweep);
    // they are NOT searches, so they never claim a hit count or an AI trigger.
    const isSystem = log.kind === 'system';
    entries.push({
      id: `log:${log.log_id}`,
      kind: isSystem ? 'system' : 'search',
      at: log.created_at,
      actor_kind: log.actor_kind,
      summary: isSystem
        ? `${formatFieldValue(log.text, 96)}${
            log.object_ids && log.object_ids.length > 0
              ? `（${log.object_ids.length} 个对象）`
              : ''
          }`
        : `检索『${formatFieldValue(log.text, 48)}』命中 ${log.hit_count} 条${log.triggered_ai ? ' → 触发 AI 创建' : ''}`,
      raw_text: isSystem ? undefined : log.text,
      object_ids: log.object_ids ?? [],
      spec_urn: log.spec_urn,
      details: isSystem ? `系统自动·${log.scope}` : `范围：${log.scope}`,
    });
  }

  return entries.sort(
    (a, b) =>
      b.at.localeCompare(a.at) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.id.localeCompare(b.id)
  );
}

export interface TimelineFilter {
  actor?: 'all' | 'human' | 'ai' | 'system';
  specUrn?: string;
  range?: 'today' | '7d' | 'all';
  keyword?: string;
  now?: number;
}

/** Local-only filter over timeline entries (timeline is never indexed). */
export function filterTimelineEntries(
  entries: readonly TimelineEntry[],
  filter: TimelineFilter = {}
): TimelineEntry[] {
  const { actor = 'all', specUrn = 'all', range = 'all', keyword = '', now = Date.now() } = filter;
  const since =
    range === 'today'
      ? new Date().setHours(0, 0, 0, 0)
      : range === '7d'
        ? now - 7 * 24 * 3600 * 1000
        : 0;
  const needle = keyword.trim().toLowerCase();

  return entries.filter((entry) => {
    if (actor !== 'all' && entry.actor_kind !== actor) return false;
    if (specUrn !== 'all' && entry.spec_urn !== specUrn) return false;
    if (since > 0 && Date.parse(entry.at) < since) return false;
    if (!needle) return true;
    const haystack = [
      entry.summary,
      entry.raw_text ?? '',
      entry.details ?? '',
      ...(entry.field_changes ?? []).flatMap((c) => [c.path, JSON.stringify(c.old_value ?? ''), JSON.stringify(c.new_value ?? '')]),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}
