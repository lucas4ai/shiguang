/**
 * Daily sweep (每日结算, ADR-012): the ONE place where time-derived object
 * state advances by itself, once a day.
 *
 * Design stance — **conservative first**: a sweep may only write what the
 * object's own timestamps already prove has happened (a scheduled event whose
 * end time + grace has passed, a contact whose celebration reminder can be
 * derived). Anything that needs a human judgement (did you actually attend?
 * did you pay?) is surfaced as a notice, never written.
 *
 * Pure functions only: no DOM, no repository, no `Date.now()` default — the
 * caller passes `now`, so every rule is unit-testable and replayable.
 * `packages/core` has zero runtime dependencies.
 */
import { deriveContactReminderAt } from './contact-reminder';
import { deriveRecurrenceReminderAt, hasRecurrenceRule } from './recurrence';
import { SPEC_URNS, type ShiguangObject } from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Defaults. Every number is an option so tests can pin them. */
export const DAILY_SWEEP_DEFAULTS = {
  /** Hours after an event's end before it is archived as done. */
  graceHours: 6,
  /** Hours a todo may be past `due_at` before it counts as overdue. */
  todoOverdueGraceHours: 24,
  /** Days past due before a still-unpaid bill additionally asks 是否标记已付. */
  billLongOverdueDays: 30,
  /** Days after capture an unread clip counts as backlog. */
  clipStaleDays: 7,
} as const;

/** Why a patch was produced (also used for per-object ActivityLog copy). */
export type DailySweepPatchReason =
  | 'event_ended'
  | 'todo_overdue_autocomplete'
  | 'contact_reminder_derived'
  | 'recurrence_reminder_derived';

export type DailySweepNoticeKind = 'todo_overdue' | 'bill_due' | 'bill_due_long' | 'clip_unread';

export interface DailySweepOp {
  /** Object-relative path, e.g. `payload.status`. */
  path: string;
  value: unknown;
}

export interface DailySweepPatch {
  object_id: string;
  spec_urn: string;
  reason: DailySweepPatchReason;
  /** Field ops to land, written by the caller with `actor_kind: 'system'`. */
  ops: DailySweepOp[];
}

export interface DailySweepNotice {
  kind: DailySweepNoticeKind;
  /** Ready-to-render Chinese copy (aggregated for count-style notices). */
  text: string;
  object_ids: string[];
  count: number;
}

export interface DailySweepOptions {
  /** Hours of grace after the end instant (default 6). */
  graceHours?: number;
  /** Hours past `due_at` before a todo counts as overdue (default 24). */
  todoOverdueGraceHours?: number;
  /** Days past due before an unpaid bill asks 是否标记已付 (default 30). */
  billLongOverdueDays?: number;
  /** Days after capture an unread clip counts as backlog (default 7). */
  clipStaleDays?: number;
  /**
   * Opt-in only (default false): auto-complete todos that are overdue by more
   * than `todoOverdueGraceHours`. Off by default — a missed deadline is not a
   * finished task (ADR-012 §2.2).
   */
  autoCompleteOverdueTodos?: boolean;
  /**
   * Timestamp of the previous sweep. Same-local-day + object touched since
   * then ⇒ no second advance for that object today (idempotency guard).
   */
  lastSweepAt?: string | null;
  /** Local timezone offset in minutes (default: caller's machine). */
  tzOffsetMinutes?: number;
}

export interface DailySweepInput {
  now: Date;
  objects: readonly ShiguangObject[];
  options?: DailySweepOptions;
}

export interface DailySweepResult {
  patches: DailySweepPatch[];
  notices: DailySweepNotice[];
  /**
   * Objects deliberately left untouched, encoded as `<object_id>:<reason>`
   * (`human_lock` | `touched_since_last_sweep`). Kept for the ActivityLog and
   * for debugging why a rule did not fire.
   */
  skipped: string[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Start of the local calendar day containing `ms` (epoch ms, UTC based). */
export function localDayStartMs(ms: number, tzOffsetMinutes: number): number {
  const shifted = ms + tzOffsetMinutes * 60_000;
  return Math.floor(shifted / DAY_MS) * DAY_MS - tzOffsetMinutes * 60_000;
}

function parseIsoMs(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Date-only `YYYY-MM-DD` (bill `due_at`) → local-midnight epoch ms.
 * Returns null for anything that is not a real calendar date.
 */
export function parseDateOnlyDayStart(raw: unknown, tzOffsetMinutes: number): number | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return utc - tzOffsetMinutes * 60_000;
}

function isoNow(now: Date): string {
  return now.toISOString();
}

function isLive(obj: ShiguangObject): boolean {
  return !obj.deleted_at && !obj.purged_at;
}

function isHumanLocked(obj: ShiguangObject, path: string): boolean {
  return obj.field_locks?.[path]?.locked_by === 'human';
}

function titleOf(obj: ShiguangObject): string {
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : obj.object_id;
}

/**
 * Event end instant: explicit `end_at`, else `start_at + 2h` (an unscheduled
 * end is treated as a two-hour block, ADR-012 §2.1).
 */
export function eventEndMs(payload: Record<string, unknown>): number | null {
  const end = parseIsoMs(payload?.end_at);
  if (end !== null) return end;
  const start = parseIsoMs(payload?.start_at);
  if (start === null) return null;
  return start + 2 * HOUR_MS;
}

interface SweepContext {
  nowMs: number;
  nowIso: string;
  tzOffsetMinutes: number;
  todayStartMs: number;
  graceHours: number;
  todoOverdueGraceHours: number;
  billLongOverdueDays: number;
  clipStaleDays: number;
  autoCompleteOverdueTodos: boolean;
  /** True when `lastSweepAt` falls on today's local calendar day. */
  lastSweepToday: boolean;
  lastSweepMs: number | null;
}

function buildContext(now: Date, options: DailySweepOptions): SweepContext {
  const tzOffsetMinutes =
    typeof options.tzOffsetMinutes === 'number'
      ? options.tzOffsetMinutes
      : -now.getTimezoneOffset();
  const lastSweepMs = parseIsoMs(options.lastSweepAt ?? null);
  const nowMs = now.getTime();
  return {
    nowMs,
    nowIso: isoNow(now),
    tzOffsetMinutes,
    todayStartMs: localDayStartMs(nowMs, tzOffsetMinutes),
    graceHours: options.graceHours ?? DAILY_SWEEP_DEFAULTS.graceHours,
    todoOverdueGraceHours:
      options.todoOverdueGraceHours ?? DAILY_SWEEP_DEFAULTS.todoOverdueGraceHours,
    billLongOverdueDays: options.billLongOverdueDays ?? DAILY_SWEEP_DEFAULTS.billLongOverdueDays,
    clipStaleDays: options.clipStaleDays ?? DAILY_SWEEP_DEFAULTS.clipStaleDays,
    autoCompleteOverdueTodos: options.autoCompleteOverdueTodos === true,
    lastSweepToday:
      lastSweepMs !== null && localDayStartMs(lastSweepMs, tzOffsetMinutes) === localDayStartMs(nowMs, tzOffsetMinutes),
    lastSweepMs,
  };
}

/**
 * Idempotency guard: an object that was already written after today's earlier
 * sweep (by that sweep or by the user) is left alone — "宁可不动".
 */
function touchedSinceLastSweep(obj: ShiguangObject, ctx: SweepContext): boolean {
  if (!ctx.lastSweepToday || ctx.lastSweepMs === null) return false;
  const updatedMs = parseIsoMs(obj.updated_at);
  if (updatedMs === null) return false;
  return updatedMs >= ctx.lastSweepMs;
}

function fmtMonthDay(ms: number, tzOffsetMinutes: number): string {
  const shifted = new Date(ms + tzOffsetMinutes * 60_000);
  return `${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/**
 * Runs every rule once over `objects` and returns the derived patches,
 * the human-facing notices and the objects that were skipped.
 *
 * Deterministic: objects are processed in `object_id` order, so two runs over
 * the same input return byte-identical results.
 */
export function sweepDaily(input: DailySweepInput): DailySweepResult {
  const ctx = buildContext(input.now, input.options ?? {});
  const patches: DailySweepPatch[] = [];
  const notices: DailySweepNotice[] = [];
  const skipped: string[] = [];

  const dueTodos: ShiguangObject[] = [];
  const staleClips: ShiguangObject[] = [];

  const objects = [...input.objects].sort((a, b) => a.object_id.localeCompare(b.object_id));

  for (const obj of objects) {
    if (!isLive(obj)) {
      skipped.push(`${obj.object_id}:deleted`);
      continue;
    }
    const payload = (obj.payload ?? {}) as Record<string, unknown>;
    const guard = touchedSinceLastSweep(obj, ctx);

    switch (obj.spec_urn) {
      // ---- a. event: scheduled + end passed (+ grace) → done ---------------
      case SPEC_URNS.EVENT: {
        // ADR-023：长期循环日程（生日/纪念日/节假日循环）永远有「下一次」，不归档。
        if (hasRecurrenceRule(payload)) break;
        if (payload.status !== 'scheduled') break;
        const endMs = eventEndMs(payload);
        if (endMs === null) break;
        if (endMs + ctx.graceHours * HOUR_MS > ctx.nowMs) break;
        if (guard) {
          skipped.push(`${obj.object_id}:touched_since_last_sweep`);
          break;
        }
        if (isHumanLocked(obj, 'payload.status')) {
          skipped.push(`${obj.object_id}:human_lock`);
          break;
        }
        const ops: DailySweepOp[] = [{ path: 'payload.status', value: 'done' }];
        if (!isHumanLocked(obj, 'payload.reviewed_at')) {
          ops.push({ path: 'payload.reviewed_at', value: ctx.nowIso });
        }
        patches.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          reason: 'event_ended',
          ops,
        });
        break;
      }

      // ---- b. todo overdue: notice by default, done only when opted in ----
      case SPEC_URNS.TODO: {
        const status = payload.status;
        if (status !== 'open' && status !== 'in_progress') break;
        const dueMs = parseIsoMs(payload.due_at);
        if (dueMs === null) break;
        if (dueMs + ctx.todoOverdueGraceHours * HOUR_MS > ctx.nowMs) break;
        dueTodos.push(obj);
        if (!ctx.autoCompleteOverdueTodos) break;
        if (guard) {
          skipped.push(`${obj.object_id}:touched_since_last_sweep`);
          break;
        }
        if (isHumanLocked(obj, 'payload.status')) {
          skipped.push(`${obj.object_id}:human_lock`);
          break;
        }
        patches.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          reason: 'todo_overdue_autocomplete',
          // `cancelled_at: null` is intentionally NOT written: the sweep only
          // lands non-null values (a null clear would need allowNullClear).
          ops: [
            { path: 'payload.status', value: 'done' },
            { path: 'payload.completed_at', value: ctx.nowIso },
          ],
        });
        break;
      }

      // ---- c. bill: notice only — NEVER auto-paid (ADR-012 §2.3) ----------
      case SPEC_URNS.BILL: {
        const status = payload.status;
        if (status !== undefined && status !== null && status !== 'unpaid') break;
        const dueDayStart = parseDateOnlyDayStart(payload.due_at, ctx.tzOffsetMinutes);
        if (dueDayStart === null) break;
        if (dueDayStart >= ctx.todayStartMs) break;
        const daysPast = Math.round((ctx.todayStartMs - dueDayStart) / DAY_MS);
        const title = titleOf(obj);
        if (daysPast > ctx.billLongOverdueDays) {
          notices.push({
            kind: 'bill_due_long',
            text: `「${title}」已逾期 ${daysPast} 天仍未付，是否标记已付？`,
            object_ids: [obj.object_id],
            count: 1,
          });
        } else {
          notices.push({
            kind: 'bill_due',
            text: `账单「${title}」已过到期日（${fmtMonthDay(dueDayStart, ctx.tzOffsetMinutes)}）`,
            object_ids: [obj.object_id],
            count: 1,
          });
        }
        break;
      }

      // ---- d. contact: re-derive reminder_at (birthday / anniversaries) ---
      case SPEC_URNS.CONTACT: {
        const derived = deriveContactReminderAt(payload, input.now, ctx.tzOffsetMinutes);
        const current = typeof payload.reminder_at === 'string' && payload.reminder_at
          ? payload.reminder_at
          : null;
        if (derived === current) break;
        if (guard) {
          skipped.push(`${obj.object_id}:touched_since_last_sweep`);
          break;
        }
        if (isHumanLocked(obj, 'payload.reminder_at')) {
          skipped.push(`${obj.object_id}:human_lock`);
          break;
        }
        patches.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          reason: 'contact_reminder_derived',
          ops: [{ path: 'payload.reminder_at', value: derived }],
        });
        break;
      }

      // ---- e. clip: notice only, no field change -------------------------
      case SPEC_URNS.CLIP: {
        const reviewedAt = payload.reviewed_at;
        if (typeof reviewedAt === 'string' && reviewedAt.trim()) break;
        const progress = payload.progress;
        if (typeof progress === 'number' && progress > 0) break;
        const capturedMs = parseIsoMs(payload.captured_at) ?? parseIsoMs(obj.created_at);
        if (capturedMs === null) break;
        if (capturedMs + ctx.clipStaleDays * DAY_MS > ctx.nowMs) break;
        staleClips.push(obj);
        break;
      }

      default:
        break;
    }

    // ---- f. recurrence_rule: re-derive reminder_at (ADR-023) --------------
    // 与 contact 生日同一范式：纯函数派生 + 尊重 human field lock + 幂等。
    // `deriveRecurrenceReminderAt` 用 24h grace（与 due-reminders 静默窗口对齐）：
    // 刚过去不到一天的 occurrence 仍保留（补播机会），超过 → 推到下一次。
    if (
      (obj.spec_urn === SPEC_URNS.TODO || obj.spec_urn === SPEC_URNS.EVENT) &&
      hasRecurrenceRule(payload)
    ) {
      const derived = deriveRecurrenceReminderAt(payload, input.now, ctx.tzOffsetMinutes);
      const current =
        typeof payload.reminder_at === 'string' && payload.reminder_at.trim()
          ? payload.reminder_at
          : null;
      // 日程（无 end_at 区间时）：start_at 也钉到下一次触发，列表/详情的时间就是
      // 「下一次发生」；有 end_at 的区间日程不动 start_at。
      const endAt = typeof payload.end_at === 'string' ? payload.end_at.trim() : '';
      const currentStart =
        typeof payload.start_at === 'string' && payload.start_at.trim() ? payload.start_at : null;
      const syncStart =
        obj.spec_urn === SPEC_URNS.EVENT && endAt.length === 0 && derived !== null && derived !== currentStart;
      if ((derived !== null && derived !== current) || syncStart) {
        if (guard) {
          skipped.push(`${obj.object_id}:touched_since_last_sweep`);
        } else if (isHumanLocked(obj, 'payload.reminder_at')) {
          skipped.push(`${obj.object_id}:human_lock`);
        } else {
          const ops: DailySweepOp[] = [];
          if (derived !== null && derived !== current) {
            ops.push({ path: 'payload.reminder_at', value: derived });
          }
          if (syncStart && derived !== null && !isHumanLocked(obj, 'payload.start_at')) {
            ops.push({ path: 'payload.start_at', value: derived });
          }
          if (ops.length > 0) {
            patches.push({
              object_id: obj.object_id,
              spec_urn: obj.spec_urn,
              reason: 'recurrence_reminder_derived',
              ops,
            });
          }
        }
      }
    }
  }

  if (dueTodos.length > 0) {
    notices.push({
      kind: 'todo_overdue',
      text:
        dueTodos.length === 1
          ? `待办「${titleOf(dueTodos[0]!)}」已逾期`
          : `${dueTodos.length} 个待办已逾期`,
      object_ids: dueTodos.map((obj) => obj.object_id),
      count: dueTodos.length,
    });
  }

  if (staleClips.length > 0) {
    notices.push({
      kind: 'clip_unread',
      text:
        staleClips.length === 1
          ? `剪藏「${titleOf(staleClips[0]!)}」保存超过 ${ctx.clipStaleDays} 天仍待读`
          : `${staleClips.length} 条剪藏待读`,
      object_ids: staleClips.map((obj) => obj.object_id),
      count: staleClips.length,
    });
  }

  return { patches, notices, skipped };
}

/** True when the sweep has anything to report (patch or notice). */
export function hasDailySweepWork(result: Pick<DailySweepResult, 'patches' | 'notices'>): boolean {
  return result.patches.length > 0 || result.notices.length > 0;
}

export const DAILY_SWEEP_PATCH_LABELS: Record<DailySweepPatchReason, string> = {
  event_ended: '日程已结束，自动归档',
  todo_overdue_autocomplete: '待办逾期，自动完成',
  contact_reminder_derived: '生日/纪念日提醒已重算',
  recurrence_reminder_derived: '循环提醒已重算到下一次',
};
