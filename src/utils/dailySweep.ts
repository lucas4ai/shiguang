/**
 * Client executor for the daily sweep (每日结算, ADR-012).
 *
 * `packages/core/src/daily-sweep.ts` decides WHAT may advance; this module
 * decides WHEN, lands the patches through the existing write primitives
 * (`applySyncOp` + `appendOp`, `actor_kind: 'system'`), records the audit trail
 * (`ActivityLog`, `meta.daily_sweep_last_at` / `_last_summary`) and puts the
 * whole batch inside ONE `UndoBatch` — so the toast「拒绝」can revert the entire
 * sweep in one action.
 *
 * Nothing here is time-triggered by itself: App boots the一次 run and the
 * settings page has a manual「立即扫描」 button.
 */
import {
  DAILY_SWEEP_PATCH_LABELS,
  SPEC_URNS,
  applySyncOp,
  hasDailySweepWork,
  localDayStartMs,
  sweepDaily,
  type ActivityLog,
  type DailySweepPatch,
  type DailySweepResult,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import type { AppRepository } from '../adapters/repository';
import { randomId } from './crypto';
import {
  createUndoBatch,
  finalizeUndoBatch,
  recordUndoObjectBefore,
  type UndoBatch,
} from './undoBatch';

/** At most one automatic sweep per ~day; a 20h window tolerates clock drift. */
export const DAILY_SWEEP_INTERVAL_MS = 20 * 3_600_000;

/** meta keys (repository `getMeta` / `setMeta`, same store as `ai_settings`). */
export const DAILY_SWEEP_LAST_AT_KEY = 'daily_sweep_last_at';
export const DAILY_SWEEP_LAST_SUMMARY_KEY = 'daily_sweep_last_summary';
export const DAILY_SWEEP_ENABLED_KEY = 'daily_sweep_enabled';

/**
 * `shouldRunSweep` — the only scheduling rule: never run twice within
 * `DAILY_SWEEP_INTERVAL_MS` (default 20h), run when nothing was ever recorded.
 * A timestamp in the future (clock moved backwards) is treated as "run now" so
 * a skewed clock cannot permanently disable the sweep; the per-object
 * same-day guard in `sweepDaily` still prevents double advances.
 */
export function shouldRunSweep(
  lastSweepAt: string | null | undefined,
  now: Date = new Date(),
  intervalMs: number = DAILY_SWEEP_INTERVAL_MS
): boolean {
  if (!lastSweepAt) return true;
  const last = Date.parse(lastSweepAt);
  if (!Number.isFinite(last)) return true;
  const diff = now.getTime() - last;
  if (diff < 0) return true;
  return diff > intervalMs;
}

/** Counters kept in `meta.daily_sweep_last_summary` for the settings block. */
export interface DailySweepSummary {
  /** ISO timestamp of the run. */
  at: string;
  /** 'scheduled' (boot auto run) or 'manual' (settings「立即扫描」). */
  trigger: 'scheduled' | 'manual';
  patchCount: number;
  archivedEvents: number;
  completedTodos: number;
  derivedContactReminders: number;
  overdueTodos: number;
  dueBills: number;
  longOverdueBills: number;
  staleClips: number;
  /** Objects deliberately left untouched (`<object_id>:<reason>`). */
  skipped: string[];
  /** Notice copy lines, in kernel order. */
  notices: string[];
  /** One-line Chinese summary (toast headline + settings「上次摘要」). */
  text: string;
}

export function buildDailySweepSummary(
  result: Pick<DailySweepResult, 'patches' | 'notices' | 'skipped'>,
  at: Date,
  trigger: 'scheduled' | 'manual'
): DailySweepSummary {
  const countReason = (reason: DailySweepPatch['reason']) =>
    result.patches.filter((patch) => patch.reason === reason).length;
  const archivedEvents = countReason('event_ended');
  const completedTodos = countReason('todo_overdue_autocomplete');
  const derivedContactReminders = countReason('contact_reminder_derived');
  const noticeCount = (kind: string) =>
    result.notices
      .filter((notice) => notice.kind === kind)
      .reduce((total, notice) => total + notice.count, 0);

  const summary: Omit<DailySweepSummary, 'text'> = {
    at: at.toISOString(),
    trigger,
    patchCount: result.patches.length,
    archivedEvents,
    completedTodos,
    derivedContactReminders,
    overdueTodos: noticeCount('todo_overdue'),
    dueBills: noticeCount('bill_due') + noticeCount('bill_due_long'),
    longOverdueBills: noticeCount('bill_due_long'),
    staleClips: noticeCount('clip_unread'),
    skipped: [...result.skipped],
    notices: result.notices.map((notice) => notice.text),
  };
  return { ...summary, text: formatDailySweepSummaryText(summary) };
}

/** `今日结算：已归档 2 个日程 · 3 个待办已逾期 · 1 个账单已逾期` */
export function formatDailySweepSummaryText(
  summary: Pick<
    DailySweepSummary,
    | 'archivedEvents'
    | 'completedTodos'
    | 'derivedContactReminders'
    | 'overdueTodos'
    | 'dueBills'
    | 'staleClips'
  >
): string {
  const parts: string[] = [];
  if (summary.archivedEvents > 0) parts.push(`已归档 ${summary.archivedEvents} 个日程`);
  if (summary.completedTodos > 0) parts.push(`已完成 ${summary.completedTodos} 个逾期待办`);
  if (summary.derivedContactReminders > 0) {
    parts.push(`已更新 ${summary.derivedContactReminders} 个生日提醒`);
  }
  if (summary.overdueTodos > 0) parts.push(`${summary.overdueTodos} 个待办已逾期`);
  if (summary.dueBills > 0) parts.push(`${summary.dueBills} 个账单已过到期日`);
  if (summary.staleClips > 0) parts.push(`${summary.staleClips} 条剪藏待读`);
  if (parts.length === 0) return '今日结算：没有需要推进的时间状态。';
  return `今日结算：${parts.join(' · ')}`;
}

/** One landed patch, kept for the toast lines. */
export interface DailySweepLandedPatch {
  object_id: string;
  spec_urn: string;
  reason: DailySweepPatch['reason'];
  ops: SyncOp[];
}

export interface RunDailySweepOptions {
  repository: AppRepository;
  deviceId: string;
  nextHlc: () => string;
  now?: Date;
  trigger?: 'scheduled' | 'manual';
  /** Opt-in auto-completion of overdue todos (default off, ADR-012 §2.2). */
  autoCompleteOverdueTodos?: boolean;
}

export interface RunDailySweepResult {
  result: DailySweepResult;
  summary: DailySweepSummary;
  /** Landed patches (empty when the sweep only produced notices). */
  landed: DailySweepLandedPatch[];
  /** 30s undo handle covering the whole sweep (null when nothing was written). */
  batch: UndoBatch | null;
}

function buildSystemOp(input: {
  object: ShiguangObject;
  path: string;
  value: unknown;
  hlc: string;
  deviceId: string;
  createdAt: string;
}): SyncOp {
  return {
    op_id: randomId('op'),
    object_id: input.object.object_id,
    spec_urn: input.object.spec_urn,
    hlc: input.hlc,
    device_id: input.deviceId,
    app_id: 'shiguang-web',
    actor_kind: 'system',
    op_type: 'set',
    path: input.path,
    merge_hint: 'lww',
    value_json: JSON.stringify(input.value ?? null),
    created_at: input.createdAt,
    reason: 'daily_sweep',
  };
}

/**
 * Runs one sweep now: read objects → pure kernel → land patches as system ops
 * (one `UndoBatch`) → audit `ActivityLog` → persist `meta.daily_sweep_last_at`
 * and `meta.daily_sweep_last_summary`.
 *
 * Never throws for data reasons: a missing / deleted / concurrent object is
 * skipped, and a failed meta write leaves the objects themselves intact.
 */
export async function runDailySweep(
  options: RunDailySweepOptions
): Promise<RunDailySweepResult> {
  const { repository, deviceId, nextHlc } = options;
  const now = options.now ?? new Date();
  const trigger = options.trigger ?? 'scheduled';
  const createdAt = now.toISOString();

  const [objects, lastSweepAt] = await Promise.all([
    repository.listObjects(),
    repository
      .getMeta<string>(DAILY_SWEEP_LAST_AT_KEY)
      .catch(() => null),
  ]);

  const result = sweepDaily({
    now,
    objects,
    options: {
      lastSweepAt,
      ...(options.autoCompleteOverdueTodos === true ? { autoCompleteOverdueTodos: true } : {}),
      tzOffsetMinutes: -now.getTimezoneOffset(),
    },
  });

  const landed: DailySweepLandedPatch[] = [];
  let batch: UndoBatch | null = null;

  if (result.patches.length > 0) {
    batch = createUndoBatch({ id: randomId('undo'), text: '', blobs: [], nowMs: now.getTime() });
    for (const patch of result.patches) {
      const live = await repository.getObject(patch.object_id);
      if (!live || live.deleted_at || live.purged_at) continue;
      if (live.spec_urn !== patch.spec_urn) continue;
      await recordUndoObjectBefore(repository, batch, live.object_id);

      let updated = live;
      const ops: SyncOp[] = [];
      for (const op of patch.ops) {
        const hlc = nextHlc();
        const syncOp = buildSystemOp({
          object: live,
          path: op.path,
          value: op.value,
          hlc,
          deviceId,
          createdAt,
        });
        const applied = applySyncOp(updated, syncOp);
        if (!applied.applied) continue;
        updated = applied.object;
        ops.push(syncOp);
      }
      if (ops.length === 0) continue;
      await repository.putObject(updated);
      for (const op of ops) await repository.appendOp(op);
      landed.push({
        object_id: patch.object_id,
        spec_urn: patch.spec_urn,
        reason: patch.reason,
        ops,
      });

      const log: ActivityLog = {
        log_id: randomId('log'),
        kind: 'system',
        created_at: createdAt,
        actor_kind: 'system',
        text: `每日结算：${DAILY_SWEEP_PATCH_LABELS[patch.reason]}「${titleOfObject(updated)}」`,
        scope: 'daily_sweep',
        spec_urn: patch.spec_urn,
        hit_count: ops.length,
        object_ids: [patch.object_id],
      };
      await repository.putActivityLog(log).catch(() => undefined);
    }
    // A batch with no landed object (all skipped) must not be offered for undo.
    if (batch.objects.size === 0) batch = null;
    else await finalizeUndoBatch(repository, batch);
  }

  const summary = buildDailySweepSummary(result, now, trigger);

  // Notice-only sweeps still leave one audit row — but only once per local day,
  // so re-opening the app five times does not stack five identical rows
  // (ADR-012 §4: 一天一次).
  const alreadySweptToday =
    typeof lastSweepAt === 'string' &&
    Number.isFinite(Date.parse(lastSweepAt)) &&
    localDayStartMs(Date.parse(lastSweepAt), -now.getTimezoneOffset()) ===
      localDayStartMs(now.getTime(), -now.getTimezoneOffset());
  if (landed.length === 0 && result.notices.length > 0 && !alreadySweptToday) {
    await repository
      .putActivityLog({
        log_id: randomId('log'),
        kind: 'system',
        created_at: createdAt,
        actor_kind: 'system',
        text: summary.text,
        scope: 'daily_sweep',
        hit_count: result.notices.length,
        object_ids: Array.from(new Set(result.notices.flatMap((notice) => notice.object_ids))),
      })
      .catch(() => undefined);
  }

  await repository.setMeta(DAILY_SWEEP_LAST_AT_KEY, createdAt).catch(() => undefined);
  await repository.setMeta(DAILY_SWEEP_LAST_SUMMARY_KEY, summary).catch(() => undefined);

  return { result, summary, landed, batch };
}

/** Title helper mirrored from `packages/core` (kept local: pure, no import cycle). */
function titleOfObject(obj: ShiguangObject): string {
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : obj.object_id;
}

/** True when the sweep produced anything worth telling the user about. */
export function hasDailySweepReport(result: RunDailySweepResult): boolean {
  return hasDailySweepWork(result.result) && (result.landed.length > 0 || result.result.notices.length > 0);
}

/** Object type label for one landed patch (toast grouping). */
export function dailySweepSpecLabel(specUrn: string): string {
  switch (specUrn) {
    case SPEC_URNS.EVENT:
      return '日程';
    case SPEC_URNS.TODO:
      return '待办';
    case SPEC_URNS.CONTACT:
      return '联系人';
    case SPEC_URNS.BILL:
      return '账单';
    case SPEC_URNS.CLIP:
      return '剪藏';
    default:
      return '对象';
  }
}
