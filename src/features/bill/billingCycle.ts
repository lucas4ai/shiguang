/**
 * Billing cycle date math for the bill object (ADR-005 定稿 §1).
 *
 * Pure date helpers only — no React, no storage — so they unit-test directly
 * in Node. Bill due dates are stored timezone-less (`YYYY-MM-DD`, schema
 * `format: 'date'`); every parse/format here keeps that contract:
 * - `parseBillDate` reads date-only strings as LOCAL dates (no UTC shift);
 * - `addBillingCycle` clamps the day into the target month, and anchors on
 *   month-end (last day of month → last day of target month) so the sequence
 *   1/31 → 2/28 → 3/31 never drifts down to 3/28;
 * - `toDueDateKey` formats back to `YYYY-MM-DD`.
 */
import type { BillingCycle } from '@shiguang/core';

const DATE_ONLY_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Parses a bill date. Date-only strings (`YYYY-MM-DD`, the storage format)
 * become local-midnight dates so day math never shifts across time zones.
 */
export function parseBillDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  const dateOnly = DATE_ONLY_RE.exec(raw);
  if (dateOnly) {
    const date = new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3])
    );
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Formats a local date back to the storage key `YYYY-MM-DD`. */
export function toDueDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function isLastDayOfMonth(date: Date): boolean {
  const probe = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return date.getDate() === probe.getDate();
}

/**
 * Advances a date by `months`, clamping the day into the target month. A
 * month-end anchor (e.g. Jan 31) stays on the target month's last day, which
 * fixes the 1/31 → 2/28 → 3/28 drift: the next cycle lands on 3/31 again.
 */
function addMonthsClamped(base: Date, months: number): Date {
  if (isLastDayOfMonth(base)) {
    return new Date(base.getFullYear(), base.getMonth() + months + 1, 0);
  }
  const day = base.getDate();
  const target = new Date(base.getFullYear(), base.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, lastDay));
  return target;
}

/** Advances a date by one billing cycle; returns null for one_time. */
export function addBillingCycle(
  base: Date,
  cycle: BillingCycle | string | null | undefined
): Date | null {
  switch (cycle) {
    case 'monthly':
      return addMonthsClamped(base, 1);
    case 'quarterly':
      return addMonthsClamped(base, 3);
    case 'yearly':
      return addMonthsClamped(base, 12);
    default:
      return null;
  }
}

/** Advances a concrete anchor date by a cycle (`YYYY-MM-DD` in, same out). */
export function computeNextDueAt(
  billingCycle: BillingCycle | string | null | undefined,
  anchor: Date | string | null | undefined
): string | null {
  const parsed = parseBillDate(anchor);
  if (!parsed) return null;
  const next = addBillingCycle(parsed, billingCycle);
  return next ? toDueDateKey(next) : null;
}

/**
 * Next occurrence of a monthly billing day, today included when the day has
 * not passed yet. Day is clamped to the month length. Returns a `YYYY-MM-DD`
 * key (the bill storage format).
 */
export function nextMonthlyDue(dayOfMonth: number, now: Date = new Date()): string | null {
  const day = Math.min(Math.max(1, Math.floor(dayOfMonth)), 31);
  const build = (year: number, month: number) => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(day, lastDay));
  };
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let candidate = build(now.getFullYear(), now.getMonth());
  if (candidate.getTime() < todayStart) {
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    candidate = build(nextMonth.getFullYear(), nextMonth.getMonth());
  }
  return toDueDateKey(candidate);
}

/** Formats a Date as ISO 8601 with the LOCAL timezone offset (e.g. `2027-01-20T09:00:00+08:00`). */
export function toLocalOffsetIso(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const offset = `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours()
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}${offset}`;
}

/** Formats an ISO timestamp as local wall clock `YYYY-MM-DD HH:mm`. */
export function formatReminderLocal(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(
    parsed.getDate()
  )} ${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`;
}

/** Default reminder wall clock when the user does not name a time: due day 09:00 local. */
export const BILL_REMINDER_HOUR = 9;

export interface BillReminderPlan {
  /** ISO 8601 with local offset, e.g. `2027-01-20T09:00:00+08:00`. */
  reminderAt: string;
  /** Local wall clock `YYYY-MM-DD HH:mm` (for messages / confirmation copy). */
  localText: string;
  /** Local date key `YYYY-MM-DD` the reminder lands on. */
  dateKey: string;
}

/**
 * Plans a bill payment reminder from the bill's next due date (`YYYY-MM-DD`
 * local, or any parseable date string):
 * - default: the due day at 09:00 local time;
 * - `daysBefore`: that many days earlier, same wall clock;
 * - `atTime`: explicit `HH:mm` overrides the default hour.
 *
 * Returns null when the bill has no parseable due date.
 */
export function planBillReminder(
  nextDueAt: unknown,
  options: { daysBefore?: number; atTime?: { hour: number; minute: number } } = {}
): BillReminderPlan | null {
  const parsed = parseBillDate(nextDueAt);
  if (!parsed) return null;
  const hour = options.atTime?.hour ?? BILL_REMINDER_HOUR;
  const minute = options.atTime?.minute ?? 0;
  const daysBefore = Math.max(0, Math.floor(options.daysBefore ?? 0));
  const date = new Date(
    parsed.getFullYear(),
    parsed.getMonth(),
    parsed.getDate() - daysBefore,
    hour,
    minute,
    0
  );
  if (Number.isNaN(date.getTime())) return null;
  const reminderAt = toLocalOffsetIso(date);
  return { reminderAt, localText: formatReminderLocal(reminderAt), dateKey: toDueDateKey(date) };
}

export const BillingCycleHelper = {
  parseBillDate,
  toDueDateKey,
  isLastDayOfMonth,
  addBillingCycle,
  computeNextDueAt,
  nextMonthlyDue,
  planBillReminder,
};
