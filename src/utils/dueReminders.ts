/**
 * Client runner for due reminders (ADR-015).
 *
 * `packages/core/src/due-reminders.ts` decides WHAT is due; `server/repo` is
 * the authoritative reader/writer; this module is the thin browser side:
 *
 * - `loadDueReminders` reads the server-computed list (falling back to the pure
 *   kernel over the local object list when the repository has no dedicated
 *   implementation, i.e. the IndexedDB escape hatch);
 * - `runDueReminderPass` is the once-per-pass pipeline: read → write one
 *   `ActivityLog` row per reminder → hand a toast payload to the caller → ack;
 * - `shouldRunReminderPass` + `DUE_REMINDER_TOAST_COOLDOWN_MS` keep the toast
 *   from repeating within 30s (App also holds a re-entrancy ref).
 *
 * Hard rule (ADR-015 §4): **no object field is written**. A reminder only
 * produces timeline rows + an in-app toast.
 */
import {
  collectDueReminders,
  formatDueReminderText,
  reminderLogId,
  toReminderActivityLog,
  type DueReminder,
  type ReminderSeenMap,
  type ShiguangObject,
} from '@shiguang/core';
import type { AppRepository } from '../adapters/repository';

/** meta key (server + IndexedDB) holding the `object_id -> reminder_at` map. */
export const REMINDER_SEEN_META_KEY = 'reminder_seen_v1';

/** A second pass within this window is a no-op (the toast would be a duplicate). */
export const DUE_REMINDER_TOAST_COOLDOWN_MS = 30_000;

export interface DueReminderLine {
  /** Object type label (`待办` / `账单` / …) for the toast line. */
  specLabel: string;
  /** `提醒：待办「交周报」已到提醒时间（已过 1 小时）`. */
  text: string;
  objectId: string;
}

export interface DueReminderToastPayload {
  /** Headline (`到点提醒：2 条`). */
  message: string;
  /** One line per reminder, each carrying its own object id. */
  lines: DueReminderLine[];
}

export interface LoadDueRemindersOptions {
  now?: Date;
  /** Client local offset in minutes east of UTC (default: `-now.getTimezoneOffset()`). */
  tzOffsetMinutes?: number;
}

/**
 * Reads the due list.
 *
 * Preferred path: `repository.listDueReminders()` — the server owns the seen
 * map and the objects, so every tab sees the same answer. Fallback (repository
 * without the method, e.g. the IndexedDB escape hatch): run the pure kernel
 * over `listObjects()` + the same meta key locally.
 */
export async function loadDueReminders(
  repository: AppRepository,
  options: LoadDueRemindersOptions = {}
): Promise<{ reminders: DueReminder[]; seen: ReminderSeenMap }> {
  const now = options.now ?? new Date();
  // The client's local offset rides along so the SERVER (possibly UTC in
  // Docker) evaluates bill `due_at` day boundaries in the user's timezone.
  const tzOffsetMinutes =
    typeof options.tzOffsetMinutes === 'number' && Number.isFinite(options.tzOffsetMinutes)
      ? Math.round(options.tzOffsetMinutes)
      : -now.getTimezoneOffset();
  if (typeof repository.listDueReminders === 'function') {
    const result = await repository.listDueReminders(now, tzOffsetMinutes);
    return { reminders: result?.reminders ?? [], seen: result?.seen ?? {} };
  }
  const [objects, seen] = await Promise.all([
    repository.listObjects(),
    repository.getMeta<ReminderSeenMap>(REMINDER_SEEN_META_KEY).catch(() => null),
  ]);
  const reminders = collectDueReminders({
    now,
    objects: objects as ShiguangObject[],
    seen: seen ?? {},
    options: { tzOffsetMinutes },
  });
  return { reminders, seen: seen ?? {} };
}

/** `待办` / `账单` / … for the toast chip; unknown specs collapse to `对象`. */
export function dueReminderSpecLabel(specUrn: string): string {
  switch (specUrn) {
    case 'urn:shiguang:object:todo:1':
      return '待办';
    case 'urn:shiguang:object:note:1':
      return '笔记';
    case 'urn:shiguang:object:media:1':
      return '视觉';
    case 'urn:shiguang:object:idea:1':
      return '灵感';
    case 'urn:shiguang:object:task:1':
      return '任务';
    case 'urn:shiguang:object:clip:1':
      return '剪藏';
    case 'urn:shiguang:object:bill:1':
      return '账单';
    case 'urn:shiguang:object:event:1':
      return '日程';
    case 'urn:shiguang:object:contact:1':
      return '联系人';
    default:
      return '对象';
  }
}

/** `到点提醒：2 条` / `到点提醒：待办「交周报」已到提醒时间`. */
export function formatDueReminderToastMessage(reminders: readonly DueReminder[]): string {
  if (reminders.length === 0) return '';
  if (reminders.length === 1) return formatDueReminderText(reminders[0]!);
  return `到点提醒：${reminders.length} 条`;
}

/** Toast payload for a non-empty due list (null when nothing is due). */
export function buildDueReminderToast(
  reminders: readonly DueReminder[]
): DueReminderToastPayload | null {
  if (reminders.length === 0) return null;
  return {
    message: formatDueReminderToastMessage(reminders),
    lines: reminders.map((reminder) => ({
      specLabel: dueReminderSpecLabel(reminder.spec_urn),
      text: formatDueReminderText(reminder),
      objectId: reminder.object_id,
    })),
  };
}

/**
 * Cooldown guard: a pass may run when it is the first one, or when the last
 * pass started at least `cooldownMs` ago. A future timestamp (clock moved
 * backwards) is treated as "run now" so a skewed clock cannot mute reminders.
 */
export function shouldRunReminderPass(
  lastRunMs: number | null | undefined,
  nowMs: number,
  cooldownMs: number = DUE_REMINDER_TOAST_COOLDOWN_MS
): boolean {
  if (typeof lastRunMs !== 'number' || !Number.isFinite(lastRunMs)) return true;
  const diff = nowMs - lastRunMs;
  if (diff < 0) return true;
  return diff >= cooldownMs;
}

export interface DueReminderAckItem {
  object_id: string;
  reminder_at: string;
}

/** Signature of the optional repository ack (kept for the stub typing). */
export type AckDueReminders = AppRepository['ackDueReminders'];

/** The ack payload for a due list (empty when nothing is due). */
export function toDueReminderAckItems(reminders: readonly DueReminder[]): DueReminderAckItem[] {
  return reminders
    .filter((reminder) => Boolean(reminder.object_id) && Boolean(reminder.reminder_at))
    .map((reminder) => ({ object_id: reminder.object_id, reminder_at: reminder.reminder_at }));
}

export interface RunDueReminderPassOptions {
  repository: AppRepository;
  now?: Date;
  /** Client local offset in minutes east of UTC (default: `-now.getTimezoneOffset()`). */
  tzOffsetMinutes?: number;
  /** Mirrors the seen map into meta on the fallback (no-op on the server path). */
  ackLocally?: boolean;
}

export interface RunDueReminderPassResult {
  reminders: DueReminder[];
  toast: DueReminderToastPayload | null;
  /** How many ActivityLog rows were written (one per reminder). */
  logged: number;
  /** True once the reminders were acked (or there was nothing to ack). */
  acked: boolean;
}

/**
 * One reminder pass: read → ActivityLog per reminder → toast payload → ack.
 *
 * Ordering matters: the ActivityLog rows are written before the ack, so a
 * failed ack re-rings the same reminder (the toast may repeat) instead of
 * silently losing it. Nothing here throws for data reasons.
 */
export async function runDueReminderPass(
  options: RunDueReminderPassOptions
): Promise<RunDueReminderPassResult> {
  const { repository } = options;
  const now = options.now ?? new Date();
  const tzOffsetMinutes =
    typeof options.tzOffsetMinutes === 'number' && Number.isFinite(options.tzOffsetMinutes)
      ? Math.round(options.tzOffsetMinutes)
      : -now.getTimezoneOffset();
  const { reminders } = await loadDueReminders(repository, { now, tzOffsetMinutes });
  if (reminders.length === 0) return { reminders: [], toast: null, logged: 0, acked: true };

  let logged = 0;
  for (const reminder of reminders) {
    try {
      await repository.putActivityLog(toReminderActivityLog(reminder, now));
      logged += 1;
    } catch {
      // 时间线是旁路数据：写失败不阻断提醒本身。
    }
  }

  const items = toDueReminderAckItems(reminders);
  let acked = items.length === 0;
  if (items.length > 0) {
    try {
      if (typeof repository.ackDueReminders === 'function') {
        await repository.ackDueReminders(items, now, tzOffsetMinutes);
        acked = true;
      } else if (options.ackLocally) {
        const previous = await repository
          .getMeta<ReminderSeenMap>(REMINDER_SEEN_META_KEY)
          .catch(() => null);
        const next: ReminderSeenMap = { ...(previous ?? {}) };
        for (const item of items) next[item.object_id] = item.reminder_at;
        await repository.setMeta(REMINDER_SEEN_META_KEY, next);
        acked = true;
      }
    } catch {
      // ack 失败：保留未 ack 状态，下次（或下一个可见时）会再提醒一次。
    }
  }

  return { reminders, toast: buildDueReminderToast(reminders), logged, acked };
}

/** Deterministic log id for one reminder (shared with the server ack path). */
export function dueReminderLogId(reminder: DueReminder): string {
  return reminderLogId(reminder);
}
