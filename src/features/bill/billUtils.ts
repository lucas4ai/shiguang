/**
 * Bill domain helpers (ADR-005 定稿 §0/§1).
 *
 * Storage contract after the arbitration:
 * - payload keeps 11 properties; `paid_at` / `merchant` / `recurrence` are cut
 *   (paid_at is replaced by the OpLog trail), `billing_cycle=custom` is gone;
 * - `status` only stores unpaid / paid / cancelled — `overdue` is derived
 *   from `due_at` at render time and never persisted;
 * - `due_at` is a timezone-less `YYYY-MM-DD` string;
 * - `mark_paid` anchors the next due date on the PREVIOUS `due_at`
 *   (never on the payment moment) and is written as one atomic batch.
 */
import type { ShiguangObject } from '@shiguang/core';
import {
  addBillingCycle,
  parseBillDate,
  toDueDateKey,
} from './billingCycle';

const DAY_MS = 24 * 3600 * 1000;
/** Safety bound for the catch-up loop on long-overdue recurring bills. */
const MAX_CATCH_UP_STEPS = 600;

/** Bill status incl. the DERIVED (never stored) overdue state. */
export type BillViewStatus = 'unpaid' | 'paid' | 'cancelled' | 'overdue';

export interface BillDueMeta {
  text: string;
  overdue: boolean;
  soon: boolean;
  dayDiff: number;
}

function startOfDayMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Relative due-date copy for bill `due_at` (date-granular). */
export function formatBillDueMeta(iso: string, now: Date = new Date()): BillDueMeta | null {
  const date = parseBillDate(iso);
  if (!date) return null;
  const dayDiff = Math.round((startOfDayMs(date) - startOfDayMs(now)) / DAY_MS);
  const md = `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  if (dayDiff < 0) {
    return { text: `已逾期 ${Math.abs(dayDiff)} 天`, overdue: true, soon: false, dayDiff };
  }
  if (dayDiff === 0) return { text: '今天扣款', overdue: false, soon: true, dayDiff };
  if (dayDiff === 1) return { text: '明天扣款', overdue: false, soon: true, dayDiff };
  if (dayDiff <= 7) return { text: `${dayDiff} 天后`, overdue: false, soon: true, dayDiff };
  return { text: md, overdue: false, soon: false, dayDiff };
}

/**
 * Derived bill status: stored `status` is unpaid/paid/cancelled only;
 * anything whose next due date has already passed renders as `overdue`
 * (a "paid" recurring bill whose next cycle came due is overdue again).
 */
export function billStatusOf(obj: ShiguangObject, now: Date = new Date()): BillViewStatus {
  const raw = obj.payload?.status;
  if (raw === 'cancelled') return 'cancelled';
  const due = parseBillDate(obj.payload?.due_at);
  if (raw === 'paid') {
    // one_time bills clear due_at when paid; recurring bills keep the
    // next cycle date — once it passes the bill is due again.
    if (!due) return 'paid';
    return startOfDayMs(due) < startOfDayMs(now) ? 'overdue' : 'paid';
  }
  if (due && startOfDayMs(due) < startOfDayMs(now)) return 'overdue';
  return 'unpaid';
}

export function billAmountOf(obj: ShiguangObject): number {
  const raw = obj.payload?.amount;
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isFinite(num) ? num : 0;
}

export function billCurrencyOf(obj: ShiguangObject): string {
  const raw = obj.payload?.currency;
  return typeof raw === 'string' && raw.trim() ? raw.trim().toUpperCase() : 'CNY';
}

export function formatMoney(amount: number, currency = 'CNY'): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const symbol = currency === 'CNY' ? '¥' : `${currency} `;
  const formatted = value.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${symbol}${formatted}`;
}

export type BillSortKey = 'due_asc' | 'amount_desc' | 'title_asc';

/** Sorts bills by the chosen key (default = due date ascending, ADR-005 主维度）。 */
export function sortBillsBy(bills: ShiguangObject[], sortBy: BillSortKey): ShiguangObject[] {
  if (sortBy === 'due_asc') return sortBillsByDue(bills);
  const base = [...bills];
  if (sortBy === 'amount_desc') {
    return base.sort(
      (a, b) => billAmountOf(b) - billAmountOf(a) || String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''), 'zh-CN')
    );
  }
  return base.sort(
    (a, b) =>
      String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''), 'zh-CN') ||
      (parseBillDate(a.payload?.due_at)?.getTime() ?? 0) - (parseBillDate(b.payload?.due_at)?.getTime() ?? 0)
  );
}

export const BILL_SORT_OPTIONS: ReadonlyArray<{ value: BillSortKey; label: string }> = [
  { value: 'due_asc', label: '按到期日' },
  { value: 'amount_desc', label: '按金额' },
  { value: 'title_asc', label: '标题 A→Z' },
];

export function sortBillsByDue(bills: ShiguangObject[]): ShiguangObject[] {
  const ts = (obj: ShiguangObject) =>
    parseBillDate(obj.payload?.due_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
  return [...bills].sort((a, b) => {
    const diff = ts(a) - ts(b);
    if (diff !== 0) return diff;
    return String(a.payload?.title ?? '').localeCompare(String(b.payload?.title ?? ''));
  });
}

/**
 * Patch written by「标记已付」(ADR-005 定稿 §1.4): anchored on the previous
 * `due_at`, never on the payment moment. Recurring bills advance until
 * the result lies strictly after today (catch-up for late payments);
 * one_time bills clear the due date. The caller writes this patch in ONE
 * atomic batch together with `status: 'paid'`.
 */
export function buildBillPaidPatch(
  obj: ShiguangObject,
  now: Date = new Date()
): { due_at: string | null; status: 'paid' } {
  const cycle = typeof obj.payload?.billing_cycle === 'string' ? obj.payload.billing_cycle : 'one_time';
  if (cycle !== 'monthly' && cycle !== 'quarterly' && cycle !== 'yearly') {
    return { due_at: null, status: 'paid' };
  }
  const todayStart = startOfDayMs(now);
  const prevDue = parseBillDate(obj.payload?.due_at);
  // Paid before the due date → the upcoming charge is settled; next is the
  // following cycle. Paid late → catch up from the missed anchor.
  let anchor = prevDue ?? new Date(todayStart);
  let next = addBillingCycle(anchor, cycle);
  let guard = 0;
  while (next && startOfDayMs(next) <= todayStart && guard < MAX_CATCH_UP_STEPS) {
    anchor = next;
    next = addBillingCycle(anchor, cycle);
    guard += 1;
  }
  return { due_at: next ? toDueDateKey(next) : null, status: 'paid' };
}

export function buildQuickBillPayload(
  title: string,
  amount: number
): Record<string, unknown> {
  return {
    title: title.trim() || '未命名账单',
    amount: Number.isFinite(amount)
      ? Math.max(0, Math.round(amount * 100) / 100)
      : 0,
    currency: 'CNY',
    billing_cycle: 'one_time',
    due_at: null,
    status: 'unpaid',
    category: '',
    account: '',
    auto_renew: false,
    reminder_at: null,
    notes: '',
  };
}

export function fuzzyMatchBillTitle(bills: ShiguangObject[], raw: string): ShiguangObject | null {
  const needle = raw.replace(/[「『"'《》]/g, '').trim().toLowerCase();
  if (!needle) return null;
  const titleOf = (obj: ShiguangObject) => String(obj.payload?.title ?? '').trim().toLowerCase();
  return (
    bills.find((o) => titleOf(o) === needle) ??
    bills.find((o) => titleOf(o).startsWith(needle)) ??
    bills.find((o) => titleOf(o).includes(needle)) ??
    bills.find((o) => needle.includes(titleOf(o)) && titleOf(o).length > 0) ??
    null
  );
}

/**
 * Multi-match variant for batch commands（「把两条 X 都标记为已付」）：
 * whitespace/punctuation-normalized comparison so「OpenAI会员续费」matches
 * both「OpenAI会员续费」and「OpenAI 会员续费」.
 */
export function fuzzyMatchBillTitles(bills: ShiguangObject[], raw: string): ShiguangObject[] {
  const norm = (s: string) =>
    s
      .replace(/[「『"'《》]/g, '')
      .replace(/[\s，。,.、]/g, '')
      .toLowerCase();
  const needle = norm(raw);
  if (!needle) return [];
  const titleOf = (obj: ShiguangObject) => norm(String(obj.payload?.title ?? ''));
  const exact = bills.filter((o) => titleOf(o) === needle);
  if (exact.length > 0) return exact;
  if (needle.length < 2) return [];
  const partial = bills.filter((o) => {
    const t = titleOf(o);
    if (!t) return false;
    return t.includes(needle) || (t.length >= 2 && needle.includes(t));
  });
  return partial;
}
