/**
 * Contact daily celebration reminder derivation (ADR-005 §7.4).
 *
 * `birthday` and `anniversaries[].date` are date-only `YYYY-MM-DD` values that
 * repeat every year by MM-DD. The derived `reminder_at` is the next future
 * occurrence at 09:00 local time, formatted as ISO 8601 with the caller's
 * timezone offset. Pure function — no DOM/Date local-timezone dependence.
 */
import type { Anniversary } from './types';

export interface ContactCelebration {
  /** '生日' for birthday, or the anniversary label. */
  label: string;
  /** Date-only `YYYY-MM-DD` of the next occurrence (year filled in). */
  date: string;
  /** ISO 8601 local 09:00 with timezone offset for that occurrence. */
  reminderAt: string;
  /** Whole local-day distance from today (0 = today). */
  daysUntil: number;
}

interface MonthDay {
  label: string;
  month: number;
  day: number;
}

interface ParsedDate {
  year: number;
  month: number;
  day: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatOffsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(Math.round(offsetMinutes));
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Resolves a month/day in a given year. Feb 29 is clamped to Feb 28 in
 * non-leap years (ADR-005 §7.4). Returns null for impossible month/day pairs.
 */
function resolveDate(year: number, month: number, day: number): ParsedDate | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let resolvedDay = day;
  if (month === 2 && day === 29 && !isLeapYear(year)) resolvedDay = 28;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (resolvedDay > daysInMonth) return null;
  return { year, month, day: resolvedDay };
}

function parseDateOnly(raw: unknown): { month: number; day: number } | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw.trim());
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // Reject dates that cannot exist in any year (e.g. 02-30, 04-31).
  if (month !== 2 || day !== 29) {
    const max = new Date(Date.UTC(2024, month, 0)).getUTCDate();
    if (day > max) return null;
  }
  return { month, day };
}

function collectMonthDays(payload: Record<string, unknown>): MonthDay[] {
  const result: MonthDay[] = [];
  const birthday = parseDateOnly(payload.birthday);
  if (birthday) result.push({ label: '生日', month: birthday.month, day: birthday.day });
  const anniversaries = Array.isArray(payload.anniversaries)
    ? (payload.anniversaries as unknown[])
    : [];
  for (const item of anniversaries) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Partial<Anniversary>;
    const parsed = parseDateOnly(record.date);
    if (!parsed) continue;
    const label =
      typeof record.label === 'string' && record.label.trim() ? record.label.trim() : '纪念日';
    result.push({ label, month: parsed.month, day: parsed.day });
  }
  return result;
}

function localParts(now: Date, offsetMinutes: number) {
  const shifted = new Date(now.getTime() + offsetMinutes * 60_000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function occurrenceEpoch(date: ParsedDate, offsetMinutes: number): number {
  return Date.UTC(date.year, date.month - 1, date.day, 9, 0, 0) - offsetMinutes * 60_000;
}

function formatOccurrence(date: ParsedDate, offsetMinutes: number): string {
  return `${date.year}-${pad2(date.month)}-${pad2(date.day)}T09:00:00${formatOffsetSuffix(offsetMinutes)}`;
}

function nextOccurrence(
  item: MonthDay,
  now: Date,
  offsetMinutes: number
): { date: ParsedDate; reminderAt: string; daysUntil: number } | null {
  const today = localParts(now, offsetMinutes);
  for (let deltaYear = 0; deltaYear <= 8; deltaYear += 1) {
    const year = today.year + deltaYear;
    const date = resolveDate(year, item.month, item.day);
    if (!date) continue;
    const epoch = occurrenceEpoch(date, offsetMinutes);
    if (epoch <= now.getTime()) continue;
    const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
    const whenUtc = Date.UTC(date.year, date.month - 1, date.day);
    const daysUntil = Math.round((whenUtc - todayUtc) / 86_400_000);
    return { date, reminderAt: formatOccurrence(date, offsetMinutes), daysUntil };
  }
  return null;
}

/**
 * Next future contact celebration at local 09:00 (ISO 8601 with offset), or
 * null when the contact has no valid birthday / anniversary.
 */
export function deriveContactReminderAt(
  payload: Record<string, unknown>,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset()
): string | null {
  const items = collectMonthDays(payload ?? {});
  if (items.length === 0) return null;
  let best: { epoch: number; reminderAt: string } | null = null;
  for (const item of items) {
    const occurrence = nextOccurrence(item, now, tzOffsetMinutes);
    if (!occurrence) continue;
    const epoch = occurrenceEpoch(occurrence.date, tzOffsetMinutes);
    if (!best || epoch < best.epoch) {
      best = { epoch, reminderAt: occurrence.reminderAt };
    }
  }
  return best?.reminderAt ?? null;
}

/**
 * Lists the next occurrence of each birthday / anniversary whose next local
 * 09:00 falls within `windowDays` from today (inclusive; 0 = today). Sorted
 * by soonest first. Used by ContactView's upcoming banner and countdown chips.
 */
export function listUpcomingContactCelebrations(
  payload: Record<string, unknown>,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset(),
  windowDays: number = 7
): ContactCelebration[] {
  const items = collectMonthDays(payload ?? {});
  if (items.length === 0) return [];
  const result: ContactCelebration[] = [];
  for (const item of items) {
    const occurrence = nextOccurrence(item, now, tzOffsetMinutes);
    if (!occurrence) continue;
    if (occurrence.daysUntil < 0 || occurrence.daysUntil > windowDays) continue;
    result.push({
      label: item.label,
      date: `${occurrence.date.year}-${pad2(occurrence.date.month)}-${pad2(occurrence.date.day)}`,
      reminderAt: occurrence.reminderAt,
      daysUntil: occurrence.daysUntil,
    });
  }
  result.sort((a, b) =>
    a.reminderAt === b.reminderAt
      ? a.label.localeCompare(b.label)
      : a.reminderAt.localeCompare(b.reminderAt)
  );
  return result;
}
