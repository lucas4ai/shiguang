/**
 * Calendar marks (P1-8 / C6): bill due badges and reminder dots rendered
 * inside shared-calendar cells or on the week grid's all-day strip.
 *
 * Visual grammar (calendar-design §4): the bill badge is a rounded-6 pill
 * with a 1px line border and ink text — it never competes with event blocks;
 * max one badge per cell (total + `+N` when several bills share a day).
 * The reminder dot is a 3px dot at the cell's top-right with a title.
 */
import { useMemo } from 'react';
import { Wallet } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import { dayKeyOf } from '../../features/todo/todoDates';
import { billAmountOf, billStatusOf, formatMoney } from '../../features/bill/billUtils';
import { parseBillDate } from '../../features/bill/billingCycle';
import { formatMoneyCompact } from './calendarAdapter';

/** The bills that still need money on their due day (unpaid + not cancelled). */
export function activeBillsOnDueDay(
  bills: readonly ShiguangObject[],
  now: Date = new Date()
): ShiguangObject[] {
  return bills.filter((obj) => {
    if (obj.spec_urn !== 'urn:shiguang:object:bill:1') return false;
    if (obj.deleted_at) return false;
    if (!obj.payload?.due_at || typeof obj.payload.due_at !== 'string') return false;
    const status = billStatusOf(obj, now);
    return status === 'unpaid' || status === 'overdue';
  });
}

/**
 * One pass over active bills → Map<dayKey, bills[]> sorted by amount desc
 * (the day's badge shows the largest amount + `+N`).
 */
export function buildBillDayMap(
  bills: readonly ShiguangObject[],
  now: Date = new Date()
): Map<string, ShiguangObject[]> {
  const map = new Map<string, ShiguangObject[]>();
  for (const obj of activeBillsOnDueDay(bills, now)) {
    const date = parseBillDate(obj.payload.due_at);
    if (!date) continue;
    const key = dayKeyOf(date);
    const bucket = map.get(key) ?? [];
    bucket.push(obj);
    map.set(key, bucket);
  }
  for (const bucket of map.values()) {
    bucket.sort((a, b) => billAmountOf(b) - billAmountOf(a));
  }
  return map;
}

export interface BillBadgeProps {
  /** The day's active bills (from `buildBillDayMap`), largest amount first. */
  bills: readonly ShiguangObject[];
  onSelect?: (obj: ShiguangObject) => void;
}

/**
 * The per-cell bill due badge: `¥145 到期` for the largest bill of the day,
 * `+N` appended when more bills share the day. Max one badge per cell.
 */
export function BillDueBadge({ bills, onSelect }: BillBadgeProps) {
  const first = bills[0];
  if (!first) return null;
  const currency =
    typeof first.payload?.currency === 'string' && first.payload.currency.trim()
      ? first.payload.currency.trim().toUpperCase()
      : 'CNY';
  const rest = bills.length - 1;
  const total = bills.reduce((sum, obj) => sum + billAmountOf(obj), 0);
  const title = rest > 0
    ? `${bills.length} 笔账单到期，共 ${formatMoney(total, currency)}`
    : `${String(first.payload?.title ?? '账单')} · ${formatMoney(billAmountOf(first), currency)}`;
  // Item 141（§25.6 / §22.8）：金额缩写（整数不带小数 `¥1,280`；≥1 万 `¥1.2 万`），
  // 窄列不再截成 `¥1,280.0…`；「到期 / X 笔账单」语义保留在 title + aria-label。
  const amountText = formatMoneyCompact(billAmountOf(first), currency);
  return (
    <button
      type="button"
      data-calendar-bill-badge={first.object_id}
      onClick={() => onSelect?.(first)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.currentTarget.focus();
        onSelect?.(first);
      }}
      title={title}
      aria-label={title}
      className="sg-bill-badge mt-auto inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-md border border-line bg-surface px-1 py-0.5 text-left text-label font-medium text-ink-secondary tabular-nums transition-colors hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <Wallet className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {amountText}
        {rest > 0 ? ` +${rest}` : ''}
      </span>
    </button>
  );
}

export interface ReminderDotProps {
  /** The day's objects carrying reminder_at (already bucketed). */
  items: readonly ShiguangObject[];
}

/** True when any object carries a reminder_at on its local day. */
export function hasReminderAt(items: readonly ShiguangObject[]): boolean {
  return items.some((obj) => typeof obj.payload?.reminder_at === 'string' && obj.payload.reminder_at);
}

/** The 3px top-right dot marking a day with a reminder (`title` explains). */
export function ReminderDot({ items }: ReminderDotProps) {
  if (!hasReminderAt(items)) return null;
  const count = items.filter((obj) => typeof obj.payload?.reminder_at === 'string' && obj.payload.reminder_at).length;
  return (
    <span
      aria-hidden="true"
      title={`这一天有 ${count} 个提醒`}
      className="h-[3px] w-[3px] shrink-0 rounded-full bg-ink-muted"
    />
  );
}

/** Hook-shaped helper: one buildBillDayMap per render data change. */
export function useBillDayMap(bills: readonly ShiguangObject[], now: Date): Map<string, ShiguangObject[]> {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildBillDayMap(bills, now), [bills]);
}
