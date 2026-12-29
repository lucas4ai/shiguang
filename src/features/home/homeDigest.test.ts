import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type DueReminder, type ShiguangObject } from '@shiguang/core';
import { buildHomeDigestRows } from './homeDigestRows';

// 2026-01-10 12:00 local time.
const NOW = new Date(2026, 0, 10, 12, 0, 0, 0);

function localIso(y: number, m: number, d: number, h = 18): string {
  return new Date(y, m - 1, d, h, 0, 0, 0).toISOString();
}

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  objectId: string
): ShiguangObject {
  return {
    object_id: objectId,
    spec_urn: specUrn,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: 'hlc',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function makeTodo(objectId: string, payload: Record<string, unknown>): ShiguangObject {
  return makeObj(SPEC_URNS.TODO, { title: objectId, ...payload }, objectId);
}

function makeReminder(
  objectId: string,
  reminderAt: string,
  overrides: Partial<DueReminder> = {}
): DueReminder {
  return {
    object_id: objectId,
    spec_urn: SPEC_URNS.TODO,
    title: objectId,
    reminder_at: reminderAt,
    kind: 'reminder_at',
    label: '已到提醒时间',
    minutesLate: 5,
    ...overrides,
  };
}

test('取消（cancelled）的逾期待办不再出现在「今天要处理的」，也不再提示「完成」', () => {
  const objects = [makeTodo('cancelled-overdue', { status: 'cancelled', due_at: localIso(2026, 1, 5) })];
  const rows = buildHomeDigestRows([], objects, NOW);
  assert.deepEqual(rows, []);
});

test('取消（cancelled）的今日待办同样不提示完成；活跃待办仍正常提示', () => {
  const objects = [
    makeTodo('cancelled-today', { status: 'cancelled', due_at: localIso(2026, 1, 10) }),
    makeTodo('open-overdue', { status: 'open', due_at: localIso(2026, 1, 5) }),
    makeTodo('in-progress-today', { status: 'in_progress', due_at: localIso(2026, 1, 10) }),
  ];
  const rows = buildHomeDigestRows([], objects, NOW);
  assert.deepEqual(
    rows.map((r) => [r.objectId, r.action]),
    [
      ['open-overdue', 'complete'],
      ['in-progress-today', 'complete'],
    ]
  );
});

test('已完成的待办不进「今天要处理的」（避免与取消语义混用）', () => {
  const objects = [
    makeTodo('done-overdue', { status: 'done', due_at: localIso(2026, 1, 5), completed_at: NOW.toISOString() }),
  ];
  assert.deepEqual(buildHomeDigestRows([], objects, NOW), []);
});

test('取消是独立终态：done 与 cancelled 都不在待办分组里混进逾期/今天', () => {
  // 见 features/todo/todoDates.test.ts 的分组断言；这里只锁首页面板口径。
  const cancelled = makeTodo('c1', { status: 'cancelled', due_at: localIso(2026, 1, 5) });
  const done = makeTodo('d1', { status: 'done', due_at: localIso(2026, 1, 5) });
  assert.equal(buildHomeDigestRows([], [cancelled, done], NOW).length, 0);
});

test('提醒快照里的待办若已取消，也不再显示提醒行 / 完成按钮', () => {
  const objects = [makeTodo('cancelled-rem', { status: 'cancelled', reminder_at: localIso(2026, 1, 10, 9) })];
  const reminders = [makeReminder('cancelled-rem', localIso(2026, 1, 10, 9))];
  assert.deepEqual(buildHomeDigestRows(reminders, objects, NOW), []);
});

test('提醒快照里的待办仍活跃时照常显示（并给「完成」主动作）', () => {
  const objects = [makeTodo('open-rem', { status: 'open', reminder_at: localIso(2026, 1, 10, 9) })];
  const reminders = [makeReminder('open-rem', localIso(2026, 1, 10, 9))];
  const rows = buildHomeDigestRows(reminders, objects, NOW);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.objectId, 'open-rem');
  assert.equal(rows[0]!.action, 'complete');
});

test('已取消 / 已付账单不补进「今天要处理的」', () => {
  const objects = [
    makeObj(SPEC_URNS.BILL, { title: '取消的订阅', amount: 10, due_at: '2026-01-12', status: 'cancelled' }, 'b-cancel'),
    makeObj(SPEC_URNS.BILL, { title: '已付房租', amount: 10, due_at: '2026-01-12', status: 'paid' }, 'b-paid'),
    makeObj(SPEC_URNS.BILL, { title: '未付账单', amount: 10, due_at: '2026-01-12', status: 'unpaid' }, 'b-unpaid'),
  ];
  const rows = buildHomeDigestRows([], objects, NOW);
  assert.deepEqual(
    rows.map((r) => [r.objectId, r.action]),
    [['b-unpaid', 'pay']]
  );
});
