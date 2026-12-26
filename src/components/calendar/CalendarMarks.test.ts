/**
 * CalendarMarks tests (P1-8 / C6): bill badge aggregation rules and the
 * reminder dot predicate — both pure-data, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { buildBillDayMap, hasReminderAt, activeBillsOnDueDay } from './CalendarMarks';
import { billAmountOf } from '../../features/bill/billUtils';

function makeBill(id: string, payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.BILL,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, amount: 100, currency: 'CNY', billing_cycle: 'monthly', status: 'unpaid', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  } as ShiguangObject;
}

function makeTodo(id: string, payload: Record<string, unknown>): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: id, status: 'open', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
  } as ShiguangObject;
}

test('buildBillDayMap buckets active unpaid bills by due date, amount desc', () => {
  const now = new Date(2026, 11, 25);
  const small = makeBill('b1', { amount: 30, due_at: '2027-01-05' });
  const big = makeBill('b2', { amount: 145, due_at: '2027-01-05' });
  const paid = makeBill('b3', { amount: 999, due_at: '2027-01-05', status: 'paid' });
  const other = makeBill('b4', { amount: 50, due_at: '2027-01-06' });
  const map = buildBillDayMap([small, big, paid, other], now);
  assert.deepEqual([...map.keys()], ['2027-01-05', '2027-01-06']);
  // Largest amount first, paid bill excluded.
  assert.deepEqual(map.get('2027-01-05')!.map((o) => o.object_id), ['b2', 'b1']);
  assert.equal(billAmountOf(map.get('2027-01-05')![0]), 145);
});

test('activeBillsOnDueDay treats an unpaid bill past its due date as still shown', () => {
  const now = new Date(2027, 0, 10);
  const overdue = makeBill('b1', { due_at: '2027-01-01' });
  const future = makeBill('b2', { due_at: '2027-02-01' });
  const cancelled = makeBill('b3', { due_at: '2027-01-01', status: 'cancelled' });
  const shown = activeBillsOnDueDay([overdue, future, cancelled], now);
  assert.deepEqual(shown.map((o) => o.object_id), ['b1', 'b2']);
});

test('hasReminderAt detects objects carrying reminder_at', () => {
  const withReminder = makeTodo('t1', { reminder_at: '2026-12-30T09:00:00+08:00' });
  const without = makeTodo('t2', {});
  assert.equal(hasReminderAt([withReminder]), true);
  assert.equal(hasReminderAt([without]), false);
  assert.equal(hasReminderAt([]), false);
});
