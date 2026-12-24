/**
 * Bill header stats (ADR-005 定稿 §0/§5): page-header three lines —
 * 本月已付 / 未来 7 天待扣 / 订阅年化.
 *
 * Per-currency grouping is mandatory: amounts in different currencies are
 * never added together (the old module hard-coded ¥ and summed everything).
 * 「本月已付」is derived from the OpLog trail (the arbitration removed
 * `paid_at` from the payload): ops that set `payload.status` to `"paid"` or
 * created a bill whose payload already said `"paid"` during the current
 * month, mapped to the live bill's current amount + currency.
 */
import type { ShiguangObject, SyncOp } from '@shiguang/core';
import { parseBillDate } from './billingCycle';
import { billAmountOf, billCurrencyOf, billStatusOf } from './billUtils';

const DAY_MS = 24 * 3600 * 1000;

export interface BillStats {
  /** 本月已付合计（按币种分组，禁止跨币种相加）。 */
  monthPaidByCurrency: Record<string, number>;
  monthPaidCount: number;
  /** 未来 7 天（含今天）待扣款合计（按币种分组）。 */
  upcoming7ByCurrency: Record<string, number>;
  upcoming7Count: number;
  /** 订阅年化成本：monthly*12 + quarterly*4 + yearly（按币种分组）。 */
  annualSubscriptionByCurrency: Record<string, number>;
  /** 逾期（派生状态）笔数与金额，供待扣横幅使用。 */
  overdueCount: number;
  overdueByCurrency: Record<string, number>;
}

function startOfDayMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function addCurrency(map: Record<string, number>, currency: string, amount: number): void {
  map[currency] = (map[currency] ?? 0) + amount;
}

/**
 * Collects object ids whose latest stored "paid" evidence falls inside the
 * current month: either an op writing `payload.status = "paid"`, or a
 * creation op (`payload` path) whose payload already carried status "paid"
 * (e.g. a one-time bill recorded as settled at creation).
 */
function collectMonthPaidIds(ops: readonly SyncOp[], monthStart: Date): Set<string> {
  const monthEndMs = new Date(
    monthStart.getFullYear(),
    monthStart.getMonth() + 1,
    1
  ).getTime();
  const paidIds = new Set<string>();
  // ops arrive hlc-desc; a bill may be marked paid several times, so scan all.
  for (const op of ops) {
    if (op.path !== 'payload.status' && op.path !== 'payload') continue;
    if (op.op_type !== 'set') continue;
    const at = new Date(op.created_at).getTime();
    if (!Number.isFinite(at) || at < monthStart.getTime() || at >= monthEndMs) continue;
    if (op.path === 'payload.status') {
      if (op.value_json === '"paid"') paidIds.add(op.object_id);
      continue;
    }
    // whole-payload op: parse lazily, only for bill objects
    try {
      const payload = JSON.parse(String(op.value_json ?? '')) as { status?: unknown };
      if (payload?.status === 'paid') paidIds.add(op.object_id);
    } catch {
      // malformed op payload: ignore
    }
  }
  return paidIds;
}

export function computeBillStats(
  bills: readonly ShiguangObject[],
  ops: readonly SyncOp[],
  now: Date = new Date()
): BillStats {
  const live = bills.filter((o) => !o.deleted_at);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthPaidIds = collectMonthPaidIds(ops, monthStart);

  const monthPaidByCurrency: Record<string, number> = {};
  let monthPaidCount = 0;
  for (const obj of live) {
    if (!monthPaidIds.has(obj.object_id)) continue;
    if (obj.payload?.status === 'cancelled') continue;
    addCurrency(monthPaidByCurrency, billCurrencyOf(obj), billAmountOf(obj));
    monthPaidCount += 1;
  }

  const todayStart = startOfDayMs(now);
  const horizon = todayStart + 7 * DAY_MS;
  const upcoming7ByCurrency: Record<string, number> = {};
  const annualSubscriptionByCurrency: Record<string, number> = {};
  const overdueByCurrency: Record<string, number> = {};
  let upcoming7Count = 0;
  let overdueCount = 0;
  for (const obj of live) {
    if (obj.payload?.status === 'cancelled') continue;
    const status = billStatusOf(obj, now);
    if (status === 'overdue') {
      overdueCount += 1;
      addCurrency(overdueByCurrency, billCurrencyOf(obj), billAmountOf(obj));
    }
    const due = parseBillDate(obj.payload?.next_due_at);
    if (due) {
      const dueDay = startOfDayMs(due);
      // [today start, today + 7 days) → today through the next 6 days.
      if (dueDay >= todayStart && dueDay < horizon) {
        upcoming7Count += 1;
        addCurrency(upcoming7ByCurrency, billCurrencyOf(obj), billAmountOf(obj));
      }
    }
    const cycle = obj.payload?.billing_cycle;
    const amount = billAmountOf(obj);
    const currency = billCurrencyOf(obj);
    if (cycle === 'monthly') addCurrency(annualSubscriptionByCurrency, currency, amount * 12);
    else if (cycle === 'quarterly') addCurrency(annualSubscriptionByCurrency, currency, amount * 4);
    else if (cycle === 'yearly') addCurrency(annualSubscriptionByCurrency, currency, amount);
  }

  return {
    monthPaidByCurrency,
    monthPaidCount,
    upcoming7ByCurrency,
    upcoming7Count,
    annualSubscriptionByCurrency,
    overdueCount,
    overdueByCurrency,
  };
}

/** Deterministic currency ordering: CNY first, then alphabetical. */
function orderedCurrencies(map: Record<string, number>): string[] {
  return Object.keys(map)
    .filter((currency) => Number.isFinite(map[currency]) && map[currency] > 0)
    .sort((a, b) => (a === 'CNY' ? -1 : b === 'CNY' ? 1 : a.localeCompare(b)));
}

/** Renders a per-currency money map, e.g. `¥1,234.00 · USD 56.00` or `—`. */
export function formatMoneyByCurrency(
  map: Record<string, number>,
  formatMoney: (amount: number, currency: string) => string
): string {
  const currencies = orderedCurrencies(map);
  if (currencies.length === 0) return '—';
  return currencies.map((currency) => formatMoney(map[currency], currency)).join(' · ');
}
