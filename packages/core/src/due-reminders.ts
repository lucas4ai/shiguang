/**
 * Due reminders (提醒到点触发, ADR-015): the missing runtime half of
 * `payload.reminder_at`.
 *
 * Every object type could already *store* a reminder (`reminder_at` on todo /
 * note / idea / task / clip / bill / event / contact, plus the date-only
 * `due_at` of a bill), but nothing ever read them back — a reminder was data
 * that never rang. This module is the pure, replayable decision kernel:
 *
 *   `collectDueReminders({ now, objects, seen })` → which reminders are due
 *
 * Hard constraints (identical in spirit to `daily-sweep.ts`):
 *
 * - **Pure**: no DOM, no repository, no `Date.now()` default. The caller passes
 *   `now`, so every rule is unit-testable and replayable. `packages/core` has
 *   zero runtime dependencies.
 * - **Read-only**: a reminder never writes an object field (ADR-015 §4). The
 *   only side effect of "ringing" is an `ActivityLog` row + an in-app toast.
 * - **Idempotent**: the `seen` map (`object_id -> reminder identity`) is the
 *   only memory; the same reminder value never rings twice.
 * - **Silent window**: a reminder older than 24h is NOT replayed as a burst
 *   ("补爆"); it is left to the daily sweep / the user. Anything older than a
 *   day is noise, not a nudge.
 */
import { localDayStartMs, parseDateOnlyDayStart } from './daily-sweep';
import { SPEC_URNS, type ActivityLog, type ShiguangObject } from './types';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/** meta key holding the idempotency map (server + IndexedDB both use it). */
export const REMINDER_SEEN_META_KEY = 'reminder_seen_v1';

/** Defaults; every number is an option so tests can pin them. */
export const DUE_REMINDER_DEFAULTS = {
  /** A `reminder_at` older than this is not replayed (no "补爆"). */
  silenceWindowHours: 24,
  /** Local hour at which the bill `due_at` default fires. */
  billDueHour: 9,
  /** Hard cap on the `seen` map (one small JSON row, not a growing log). */
  maxSeenEntries: 1000,
} as const;

/** ActivityLog scope for every reminder row (timeline filter / debugging). */
export const DUE_REMINDER_LOG_SCOPE = 'due_reminder';

/**
 * Statuses that mean "this object is already over": a reminder on a finished
 * task / paid bill / archived note is noise, not a nudge.
 *
 * `archived` is included even though the task list for ADR-015 only names
 * done / completed / cancelled / paid: an archived contact or note is equally
 * finished, and the stricter reading would make old contacts ring forever.
 */
export const TERMINAL_REMINDER_STATUSES: readonly string[] = [
  'done',
  'completed',
  'failed',
  'cancelled',
  'paid',
  'archived',
];

/** Chinese labels for the built-in specs (custom recipes fall back to 对象). */
export const DUE_REMINDER_SPEC_LABELS: Record<string, string> = {
  [SPEC_URNS.TODO]: '待办',
  [SPEC_URNS.NOTE]: '笔记',
  [SPEC_URNS.MEDIA]: '视觉',
  [SPEC_URNS.IDEA]: '灵感',
  [SPEC_URNS.TASK]: '任务',
  [SPEC_URNS.CLIP]: '剪藏',
  [SPEC_URNS.BILL]: '账单',
  [SPEC_URNS.EVENT]: '日程',
  [SPEC_URNS.CONTACT]: '联系人',
};

/** Why a reminder fired. */
export type DueReminderKind = 'reminder_at' | 'due_at';

export const DUE_REMINDER_LABELS: Record<DueReminderKind, string> = {
  reminder_at: '已到提醒时间',
  due_at: '今日到期',
};

/** `object_id -> reminder identity` (the `reminder_at` value that rang). */
export type ReminderSeenMap = Record<string, string>;

export interface DueReminder {
  object_id: string;
  spec_urn: string;
  title: string;
  /**
   * The reminder identity that triggered this row — the idempotency key.
   * For `kind: 'reminder_at'` it is the object's `reminder_at` value verbatim;
   * for `kind: 'due_at'` it is the bill's date-only `due_at`. Two different
   * shapes, so they can never collide in `seen`.
   */
  reminder_at: string;
  kind: DueReminderKind;
  /** Ready-to-render Chinese reason (`已到提醒时间` / `今日到期`). */
  label: string;
  /** Whole minutes past the trigger instant (0 = fires exactly now). */
  minutesLate: number;
}

export interface DueReminderOptions {
  /** Hours a `reminder_at` may be past due and still ring (default 24). */
  silenceWindowHours?: number;
  /** Local timezone offset in minutes (default: caller's machine). */
  tzOffsetMinutes?: number;
  /** Local hour the bill `due_at` default fires at (default 9). */
  billDueHour?: number;
}

export interface CollectDueRemindersInput {
  now: Date;
  objects: readonly ShiguangObject[];
  /** Previous ack state (`object_id -> reminder_at`); empty on a first run. */
  seen?: ReminderSeenMap | null;
  options?: DueReminderOptions;
}

function parseIsoMs(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? ms : null;
}

function nonEmptyString(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

function isTerminalStatus(status: unknown): boolean {
  if (typeof status !== 'string') return false;
  return TERMINAL_REMINDER_STATUSES.includes(status.trim());
}

function titleOf(obj: ShiguangObject): string {
  const title = (obj.payload as Record<string, unknown> | undefined)?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : obj.object_id;
}

/** Date-only `YYYY-MM-DD` (bill `due_at`) → `'due_at'`, everything else → `'reminder_at'`. */
export function classifyReminderIdentity(identity: string): DueReminderKind {
  return /^\d{4}-\d{1,2}-\d{1,2}$/.test(identity.trim()) ? 'due_at' : 'reminder_at';
}

function minutesLateFrom(atMs: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - atMs) / MINUTE_MS));
}

/**
 * Collects every reminder that is due at `now`, newest-first irrelevant:
 * the result is ordered by trigger instant ascending (earliest missed
 * reminder first), ties broken by `object_id` so the output is deterministic.
 *
 * Rules (ADR-015 §1.2):
 *
 * | source | fires when |
 * | --- | --- |
 * | `reminder_at` | non-empty, `<= now`, and `>= now - silenceWindowHours` (24h), and not already in `seen` |
 * | bill `due_at` | date-only, no `reminder_at`, **today's** local date, `now >= today 09:00`, not already in `seen` |
 *
 * Objects are skipped when `deleted_at` / `purged_at` is set, or when their
 * `payload.status` is terminal (`done` / `completed` / `failed` / `cancelled` /
 * `paid` / `archived`) — an unpaid bill (`status` absent or `unpaid`) still rings.
 */
export function collectDueReminders(input: CollectDueRemindersInput): DueReminder[] {
  const nowMs = input.now instanceof Date ? input.now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMs)) return [];

  const options = input.options ?? {};
  const silenceHours = options.silenceWindowHours ?? DUE_REMINDER_DEFAULTS.silenceWindowHours;
  const windowStartMs = nowMs - Math.max(0, silenceHours) * HOUR_MS;
  const tzOffsetMinutes =
    typeof options.tzOffsetMinutes === 'number'
      ? options.tzOffsetMinutes
      : -input.now.getTimezoneOffset();
  const billDueHour = options.billDueHour ?? DUE_REMINDER_DEFAULTS.billDueHour;
  const todayStartMs = localDayStartMs(nowMs, tzOffsetMinutes);
  const seen = input.seen ?? {};

  const hits: Array<{ atMs: number; reminder: DueReminder }> = [];

  for (const obj of input.objects ?? []) {
    if (!obj || typeof obj.object_id !== 'string' || !obj.object_id) continue;
    if (obj.deleted_at || obj.purged_at) continue;
    const payload = (obj.payload ?? {}) as Record<string, unknown>;
    if (isTerminalStatus(payload.status)) continue;

    const title = titleOf(obj);
    const reminderRaw = nonEmptyString(payload.reminder_at);
    const reminderMs = reminderRaw ? parseIsoMs(reminderRaw) : null;

    if (reminderRaw && reminderMs !== null) {
      const inWindow = reminderMs <= nowMs && reminderMs >= windowStartMs;
      if (inWindow && seen[obj.object_id] !== reminderRaw) {
        hits.push({
          atMs: reminderMs,
          reminder: {
            object_id: obj.object_id,
            spec_urn: obj.spec_urn,
            title,
            reminder_at: reminderRaw,
            kind: 'reminder_at',
            label: DUE_REMINDER_LABELS.reminder_at,
            minutesLate: minutesLateFrom(reminderMs, nowMs),
          },
        });
      }
      // An explicit reminder_at always wins: the bill `due_at` default is a
      // fallback for bills that have no reminder of their own.
      continue;
    }

    if (obj.spec_urn !== SPEC_URNS.BILL) continue;
    const dueStartMs = parseDateOnlyDayStart(payload.due_at, tzOffsetMinutes);
    if (dueStartMs === null) continue;
    // Same local day only (仅当天一次): yesterday's / tomorrow's due date
    // never rings — a missed due date belongs to the daily sweep notice.
    if (dueStartMs !== todayStartMs) continue;
    const triggerMs = todayStartMs + billDueHour * HOUR_MS;
    if (nowMs < triggerMs) continue;
    const identity = nonEmptyString(payload.due_at);
    if (!identity) continue;
    if (seen[obj.object_id] === identity) continue;
    hits.push({
      atMs: triggerMs,
      reminder: {
        object_id: obj.object_id,
        spec_urn: obj.spec_urn,
        title,
        reminder_at: identity,
        kind: 'due_at',
        label: DUE_REMINDER_LABELS.due_at,
        minutesLate: minutesLateFrom(triggerMs, nowMs),
      },
    });
  }

  hits.sort((a, b) => a.atMs - b.atMs || a.reminder.object_id.localeCompare(b.reminder.object_id));
  return hits.map((hit) => hit.reminder);
}

/**
 * Returns a **new** `seen` map with every reminder marked as rung.
 *
 * Re-marking an object re-inserts it at the end (oldest-inserted entries drop
 * first when the map exceeds `maxSeenEntries`), so the cap behaves like a
 * 1000-slot LRU-ish window instead of random eviction.
 */
export function markReminderSeen(
  seen: ReminderSeenMap | null | undefined,
  reminders: ReadonlyArray<Pick<DueReminder, 'object_id' | 'reminder_at'>>,
  maxEntries: number = DUE_REMINDER_DEFAULTS.maxSeenEntries
): ReminderSeenMap {
  const next: ReminderSeenMap = { ...(seen ?? {}) };
  for (const reminder of reminders ?? []) {
    if (!reminder || typeof reminder.object_id !== 'string' || !reminder.object_id) continue;
    const identity = nonEmptyString(reminder.reminder_at);
    if (!identity) continue;
    delete next[reminder.object_id];
    next[reminder.object_id] = identity;
  }
  const keys = Object.keys(next);
  const cap = Math.max(0, maxEntries);
  if (keys.length > cap) {
    for (const key of keys.slice(0, keys.length - cap)) delete next[key];
  }
  return next;
}

function formatLateness(minutesLate: number | undefined): string {
  if (typeof minutesLate !== 'number' || !Number.isFinite(minutesLate) || minutesLate < 1) return '';
  if (minutesLate < 60) return `（已过 ${Math.floor(minutesLate)} 分钟）`;
  return `（已过 ${Math.floor(minutesLate / 60)} 小时）`;
}

/** `提醒：账单「房租」今日到期（已过 3 小时）` — the ONE copy for toast + log. */
export function formatDueReminderText(
  reminder: Pick<DueReminder, 'spec_urn' | 'title' | 'kind' | 'minutesLate'> & {
    label?: string;
  }
): string {
  const specLabel = DUE_REMINDER_SPEC_LABELS[reminder.spec_urn] ?? '对象';
  const label = reminder.label ?? DUE_REMINDER_LABELS[reminder.kind] ?? DUE_REMINDER_LABELS.reminder_at;
  return `提醒：${specLabel}「${reminder.title}」${label}${formatLateness(reminder.minutesLate)}`;
}

/** Short deterministic hash (base36) used only to keep log ids compact. */
function stableKeyPart(raw: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + code, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(36)}${h2.toString(36)}`;
}

/**
 * Deterministic ActivityLog id for one reminder.
 *
 * Deterministic on purpose: the ack path is the only writer, but the browser
 * runner and the server both write the same row (the client for immediate
 * timeline feedback, the server as the authoritative ack). A stable id makes
 * that a harmless overwrite instead of a duplicate log line.
 */
export function reminderLogId(reminder: Pick<DueReminder, 'object_id' | 'reminder_at'>): string {
  const objectId = nonEmptyString(reminder.object_id) || 'unknown';
  return `log_reminder_${objectId}_${stableKeyPart(nonEmptyString(reminder.reminder_at))}`;
}

/**
 * Builds the audit row for one rung reminder: `kind: 'system'`,
 * `actor_kind: 'system'`, copy「提醒：…」 (ADR-015 §3). Timeline renders it as a
 * system line; it never enters the inverted index.
 */
export function toReminderActivityLog(reminder: DueReminder, now: Date): ActivityLog {
  const createdMs = now instanceof Date ? now.getTime() : Number.NaN;
  const createdAt = Number.isFinite(createdMs) ? now.toISOString() : new Date(0).toISOString();
  return {
    log_id: reminderLogId(reminder),
    kind: 'system',
    created_at: createdAt,
    actor_kind: 'system',
    text: formatDueReminderText(reminder),
    scope: DUE_REMINDER_LOG_SCOPE,
    spec_urn: reminder.spec_urn,
    hit_count: 1,
    object_ids: [reminder.object_id],
  };
}

/**
 * Rebuilds a minimal reminder row for an ack-only reference (the client acks
 * `{ object_id, reminder_at }` pairs without resending the whole object).
 * `kind` is derived from the identity shape; the title falls back to the id.
 */
export function reminderFromRef(
  ref: Pick<DueReminder, 'object_id' | 'reminder_at'> & {
    spec_urn?: string;
    title?: string;
  },
  now: Date,
  tzOffsetMinutes?: number
): DueReminder {
  const kind = classifyReminderIdentity(ref.reminder_at);
  const nowMs = now instanceof Date ? now.getTime() : Number.NaN;
  const tz =
    typeof tzOffsetMinutes === 'number'
      ? tzOffsetMinutes
      : Number.isFinite(nowMs)
        ? -now.getTimezoneOffset()
        : 0;
  const triggerMs =
    kind === 'due_at'
      ? (() => {
          const dayStart = parseDateOnlyDayStart(ref.reminder_at, tz);
          return dayStart === null ? null : dayStart + DUE_REMINDER_DEFAULTS.billDueHour * HOUR_MS;
        })()
      : parseIsoMs(ref.reminder_at);
  return {
    object_id: ref.object_id,
    spec_urn: ref.spec_urn ?? '',
    title: nonEmptyString(ref.title) || ref.object_id,
    reminder_at: ref.reminder_at,
    kind,
    label: DUE_REMINDER_LABELS[kind],
    minutesLate:
      triggerMs === null || !Number.isFinite(nowMs) ? 0 : minutesLateFrom(triggerMs, nowMs),
  };
}
