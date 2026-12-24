import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { BillingCycleHelper } from './billingCycle';
import {
  billStatusOf,
  buildBillPaidPatch,
  buildQuickBillPayload,
  formatMoney,
  fuzzyMatchBillTitle,
} from './billUtils';
import { computeBillStats, formatMoneyByCurrency } from './billStats';

function makeBill(payload: Record<string, unknown>): ShiguangObject {
  const now = '2026-12-24T00:00:00.000Z';
  return {
    object_id: `obj_bill_${Math.random().toString(36).slice(2, 8)}`,
    spec_urn: SPEC_URNS.BILL,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { currency: 'CNY', billing_cycle: 'monthly', status: 'unpaid', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
  };
}

function makeOp(objectId: string, path: string, valueJson: string, createdAt: string) {
  return {
    op_id: `op_${Math.random().toString(36).slice(2, 8)}`,
    object_id: objectId,
    spec_urn: SPEC_URNS.BILL,
    hlc: '0000000002000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human' as const,
    op_type: 'set' as const,
    path,
    merge_hint: 'lww' as const,
    value_json: valueJson,
    created_at: createdAt,
  };
}

test('parseBillDate reads date-only strings as local dates (no timezone shift)', () => {
  const date = BillingCycleHelper.parseBillDate('2027-01-15');
  assert.ok(date);
  assert.equal(date.getFullYear(), 2027);
  assert.equal(date.getMonth(), 0);
  assert.equal(date.getDate(), 15);
  assert.equal(BillingCycleHelper.parseBillDate(''), null);
  assert.equal(BillingCycleHelper.parseBillDate('garbage'), null);
});

test('mark_paid anchors on the previous next_due_at with month-end semantics', () => {
  // 1/31（月末）→ 2/28 → 3/31：月末锚定修复 1/31→2/28→3/28 漂移。
  const jan31 = makeBill({ next_due_at: '2026-01-31', billing_cycle: 'monthly' });
  const patchJan = buildBillPaidPatch(jan31, new Date(2026, 0, 31));
  assert.equal(patchJan.status, 'paid');
  assert.equal(patchJan.next_due_at, '2026-02-28');
  const feb28 = makeBill({ next_due_at: '2026-02-28', billing_cycle: 'monthly' });
  const patchFeb = buildBillPaidPatch(feb28, new Date(2026, 1, 28));
  assert.equal(patchFeb.next_due_at, '2026-03-31');

  // 普通月中日期按天推进。
  const jan15 = makeBill({ next_due_at: '2026-01-15', billing_cycle: 'monthly' });
  assert.equal(buildBillPaidPatch(jan15, new Date(2026, 0, 15)).next_due_at, '2026-02-15');

  // 季度/年化。
  const quarterly = makeBill({ next_due_at: '2026-01-31', billing_cycle: 'quarterly' });
  assert.equal(buildBillPaidPatch(quarterly, new Date(2026, 0, 31)).next_due_at, '2026-04-30');
  const yearly = makeBill({ next_due_at: '2026-01-31', billing_cycle: 'yearly' });
  assert.equal(buildBillPaidPatch(yearly, new Date(2026, 0, 31)).next_due_at, '2027-01-31');
});

test('mark_paid catches up missed cycles and clears due date for one_time bills', () => {
  // 逾期两个月后补记：从上次扣款日追平到未来。
  const overdue = makeBill({ next_due_at: '2026-01-15', billing_cycle: 'monthly' });
  const patch = buildBillPaidPatch(overdue, new Date(2026, 2, 20)); // 3/20 补记
  assert.ok(patch.next_due_at);
  const next = BillingCycleHelper.parseBillDate(patch.next_due_at)!;
  assert.ok(next.getTime() > new Date(2026, 2, 20).getTime(), '下次扣款日必须晚于今天');
  assert.equal(patch.next_due_at, '2026-04-15');

  // 一次性账单：清空 next_due_at。
  const oneTime = makeBill({ next_due_at: '2026-01-10', billing_cycle: 'one_time' });
  const onePatch = buildBillPaidPatch(oneTime, new Date(2026, 0, 10));
  assert.equal(onePatch.next_due_at, null);
  assert.equal(onePatch.status, 'paid');

  // 无锚点（新账单直接标记已付）：从今天推进一个周期。
  const noAnchor = makeBill({ next_due_at: null, billing_cycle: 'monthly' });
  const noAnchorPatch = buildBillPaidPatch(noAnchor, new Date(2026, 0, 10));
  assert.equal(noAnchorPatch.next_due_at, '2026-02-10');
});

test('billStatusOf derives overdue from next_due_at without persisting it', () => {
  const today = new Date(2026, 11, 24);
  const overdueUnpaid = makeBill({ next_due_at: '2026-12-20', status: 'unpaid' });
  assert.equal(billStatusOf(overdueUnpaid, today), 'overdue');
  // 已付的周期性账单，下一个扣款日又过了 → 再次逾期（派生，不落库）。
  const stalePaid = makeBill({ next_due_at: '2026-12-20', status: 'paid' });
  assert.equal(billStatusOf(stalePaid, today), 'overdue');
  const paidFuture = makeBill({ next_due_at: '2026-12-30', status: 'paid' });
  assert.equal(billStatusOf(paidFuture, today), 'paid');
  const cancelled = makeBill({ next_due_at: '2026-12-20', status: 'cancelled' });
  assert.equal(billStatusOf(cancelled, today), 'cancelled');
  const unpaidFuture = makeBill({ next_due_at: '2026-12-30', status: 'unpaid' });
  assert.equal(billStatusOf(unpaidFuture, today), 'unpaid');
  // 一次性已付（无下次扣款）保持已付。
  const paidOneTime = makeBill({ next_due_at: null, status: 'paid' });
  assert.equal(billStatusOf(paidOneTime, today), 'paid');
});

test('bill stats group by currency and derive month-paid from the op trail', () => {
  const billA = makeBill({ title: 'iCloud', amount: 68, billing_cycle: 'monthly', status: 'paid' });
  const billB = makeBill({ title: 'VPS', amount: 5, currency: 'USD', billing_cycle: 'monthly', status: 'unpaid', next_due_at: '2026-12-26' });
  const billC = makeBill({ title: '旧订阅', amount: 30, status: 'cancelled' });
  const bills = [billA, billB, billC];

  const ops = [
    makeOp(billA.object_id, 'payload.status', '"paid"', '2026-12-10T00:00:00.000Z'),
  ];
  const stats = computeBillStats(bills, ops, new Date(2026, 11, 24));

  // 本月已付：按币种分组，CNY 68，美元不计入（未支付）。
  assert.equal(stats.monthPaidCount, 1);
  assert.equal(stats.monthPaidByCurrency['CNY'], 68);
  assert.equal(stats.monthPaidByCurrency['USD'], undefined);

  // 未来 7 天待扣：USD 5（billB），不与 CNY 相加。
  assert.equal(stats.upcoming7Count, 1);
  assert.equal(stats.upcoming7ByCurrency['USD'], 5);
  assert.equal(stats.upcoming7ByCurrency['CNY'], undefined);

  // 年化：iCloud 68*12=816 CNY；VPS 5*12=60 USD；取消的订阅不计。
  assert.equal(stats.annualSubscriptionByCurrency['CNY'], 816);
  assert.equal(stats.annualSubscriptionByCurrency['USD'], 60);

  // 渲染禁止跨币种相加：两行分别展示。
  assert.equal(formatMoneyByCurrency(stats.upcoming7ByCurrency, formatMoney), 'USD 5.00');
});

test('bill stats count a bill created already-paid within the month (creation trail)', () => {
  const bill = makeBill({ title: '一次性', amount: 99, status: 'paid' });
  const ops = [
    makeOp(bill.object_id, 'payload', JSON.stringify({ title: '一次性', amount: 99, status: 'paid' }), '2026-12-05T00:00:00.000Z'),
  ];
  const stats = computeBillStats([bill], ops, new Date(2026, 11, 24));
  assert.equal(stats.monthPaidCount, 1);
  assert.equal(stats.monthPaidByCurrency['CNY'], 99);
  // 上个月的支付痕迹不计入本月。
  const statsPrev = computeBillStats([bill], [makeOp(bill.object_id, 'payload.status', '"paid"', '2026-11-05T00:00:00.000Z')], new Date(2026, 11, 24));
  assert.equal(statsPrev.monthPaidCount, 0);
});

test('quick bill payload follows the 11-field storage contract', () => {
  const payload = buildQuickBillPayload('  房租  ', 1234.567);
  assert.equal(payload.title, '房租');
  assert.equal(payload.amount, 1234.57);
  assert.equal(payload.currency, 'CNY');
  assert.equal(payload.billing_cycle, 'one_time');
  assert.equal(payload.next_due_at, null);
  assert.equal(payload.status, 'unpaid');
  assert.equal('paid_at' in payload, false);
  assert.equal('merchant' in payload, false);
  assert.equal('recurrence' in payload, false);
});

test('fuzzy matching still resolves quoted and partial bill titles', () => {
  const bills = [
    makeBill({ title: 'iCloud 家庭版', amount: 68 }),
    makeBill({ title: 'VPS', amount: 5 }),
  ];
  assert.equal(fuzzyMatchBillTitle(bills, '「iCloud 家庭版」')?.payload.title, 'iCloud 家庭版');
  assert.equal(fuzzyMatchBillTitle(bills, 'icloud')?.payload.title, 'iCloud 家庭版');
  assert.equal(fuzzyMatchBillTitle(bills, '不存在的账单'), null);
});

test('planBillReminder derives the due day 09:00 local, supports 提前 N 天 and explicit clock', async () => {
  const { planBillReminder, formatReminderLocal } = await import('./billingCycle');
  const due = planBillReminder('2027-01-20');
  assert.ok(due);
  assert.match(due!.reminderAt, /^2027-01-20T09:00:00[+-]\d{2}:\d{2}$/);
  assert.equal(due!.localText, '2027-01-20 09:00');
  assert.equal(due!.dateKey, '2027-01-20');

  const early = planBillReminder('2027-01-20', { daysBefore: 3 });
  assert.match(early!.reminderAt, /^2027-01-17T09:00:00[+-]\d{2}:\d{2}$/);

  const evening = planBillReminder('2027-01-20', { atTime: { hour: 20, minute: 30 } });
  assert.match(evening!.reminderAt, /^2027-01-20T20:30:00[+-]\d{2}:\d{2}$/);

  // 跨月回退：2 月 1 日提前 3 天 → 1 月 29 日
  const crossMonth = planBillReminder('2027-02-01', { daysBefore: 3 });
  assert.equal(crossMonth!.dateKey, '2027-01-29');

  // 无扣款日 / 非法值 → null（不瞎猜）
  assert.equal(planBillReminder(null), null);
  assert.equal(planBillReminder(undefined), null);
  assert.equal(planBillReminder(''), null);
  assert.equal(planBillReminder('not-a-date'), null);
  assert.equal(formatReminderLocal(due!.reminderAt), '2027-01-20 09:00');
});
