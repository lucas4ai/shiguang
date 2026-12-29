import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUE_REMINDER_DEFAULTS,
  DUE_REMINDER_LABELS,
  DUE_REMINDER_LOG_SCOPE,
  DUE_REMINDER_SPEC_LABELS,
  REMINDER_SEEN_META_KEY,
  classifyReminderIdentity,
  collectDueReminders,
  formatDueReminderText,
  markReminderSeen,
  reminderFromRef,
  reminderLogId,
  toReminderActivityLog,
  SPEC_URNS,
  type DueReminder,
  type ShiguangObject,
} from './index';

/**
 * ADR-015 §1.2 rules, boundary by boundary. Every assertion pins an instant in
 * UTC+8 so the fixtures read like local wall-clock time.
 */

const TZ = 480; // UTC+8
const NOW = new Date('2026-12-25T10:00:00+08:00');
const ISO = (local: string) => new Date(local).toISOString();

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  overrides: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: overrides.object_id ?? 'obj_1',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

function collect(
  objects: ShiguangObject[],
  options: {
    now?: Date;
    seen?: Record<string, string> | null;
    silenceWindowHours?: number;
    billDueHour?: number;
  } = {}
): DueReminder[] {
  return collectDueReminders({
    now: options.now ?? NOW,
    objects,
    seen: options.seen ?? {},
    options: { tzOffsetMinutes: TZ, ...(options.silenceWindowHours !== undefined
      ? { silenceWindowHours: options.silenceWindowHours }
      : {}), ...(options.billDueHour !== undefined ? { billDueHour: options.billDueHour } : {}) },
  });
}

/* -------------------------------------------------------------------------- */
/* reminder_at: fires / does not fire yet / too old                           */
/* -------------------------------------------------------------------------- */

test('reminder_at exactly now fires with minutesLate 0', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '交周报',
    status: 'open',
    reminder_at: ISO('2026-12-25T10:00:00+08:00'),
  });
  const due = collect([obj]);
  assert.equal(due.length, 1);
  assert.deepEqual(due[0], {
    object_id: 'obj_1',
    spec_urn: SPEC_URNS.TODO,
    title: '交周报',
    reminder_at: ISO('2026-12-25T10:00:00+08:00'),
    kind: 'reminder_at',
    label: DUE_REMINDER_LABELS.reminder_at,
    minutesLate: 0,
  });
});

test('reminder_at in the future does not fire yet', () => {
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '聚餐',
    status: 'scheduled',
    start_at: ISO('2026-12-25T19:00:00+08:00'),
    reminder_at: ISO('2026-12-25T18:00:00+08:00'),
  });
  assert.deepEqual(collect([obj]), []);
});

test('reminder_at reported minutesLate in whole minutes (3h late)', () => {
  const obj = makeObj(SPEC_URNS.IDEA, {
    title: '记一个点子',
    reminder_at: ISO('2026-12-25T07:00:00+08:00'),
  });
  const due = collect([obj]);
  assert.equal(due.length, 1);
  assert.equal(due[0]!.minutesLate, 180);
});

test('silence window: exactly 24h late still fires, 24h + 1min is dropped', () => {
  const atEdge = makeObj(SPEC_URNS.NOTE, {
    title: '边界笔记',
    status: 'draft',
    reminder_at: ISO('2026-12-24T10:00:00+08:00'),
  });
  assert.equal(collect([atEdge]).length, 1);
  assert.equal(collect([atEdge])[0]!.minutesLate, 24 * 60);

  const tooOld = makeObj(SPEC_URNS.NOTE, {
    title: '过期笔记',
    status: 'draft',
    reminder_at: ISO('2026-12-24T09:59:00+08:00'),
  });
  assert.deepEqual(collect([tooOld]), []);
});

test('silence window is an option (custom window decides the boundary)', () => {
  const obj = makeObj(SPEC_URNS.TASK, {
    title: '调研',
    status: 'queued',
    reminder_at: ISO('2026-12-25T07:00:00+08:00'),
  });
  assert.equal(collect([obj], { silenceWindowHours: 2 }).length, 0);
  assert.equal(collect([obj], { silenceWindowHours: 4 }).length, 1);
  assert.equal(collect([obj], { silenceWindowHours: 0 }).length, 0);
});

test('a garbage reminder_at is ignored instead of guessing', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '坏时间',
    status: 'open',
    reminder_at: 'not-a-timestamp',
  });
  assert.deepEqual(collect([obj]), []);
  const blank = makeObj(SPEC_URNS.TODO, { title: '空白', status: 'open', reminder_at: '   ' });
  assert.deepEqual(collect([blank]), []);
});

/* -------------------------------------------------------------------------- */
/* lifecycle skips                                                            */
/* -------------------------------------------------------------------------- */

test('soft-deleted and purged objects never ring', () => {
  const deleted = makeObj(
    SPEC_URNS.TODO,
    { title: '已删待办', status: 'open', reminder_at: ISO('2026-12-25T09:00:00+08:00') },
    { deleted_at: ISO('2026-12-25T09:30:00+08:00') }
  );
  const purged = makeObj(
    SPEC_URNS.TODO,
    { title: '已清理待办', status: 'open', reminder_at: ISO('2026-12-25T09:00:00+08:00') },
    { purged_at: ISO('2026-12-25T09:30:00+08:00'), object_id: 'obj_purged' }
  );
  assert.deepEqual(collect([deleted, purged]), []);
});

test('terminal statuses are skipped (done / completed / failed / cancelled / paid / archived)', () => {
  const statuses = ['done', 'completed', 'failed', 'cancelled', 'paid', 'archived'];
  const objects = statuses.map((status, index) =>
    makeObj(
      SPEC_URNS.TODO,
      { title: `状态 ${status}`, status, reminder_at: ISO('2026-12-25T09:00:00+08:00') },
      { object_id: `obj_${status}` === 'obj_1' ? 'obj_1' : `obj_${status}${index}` }
    )
  );
  assert.deepEqual(collect(objects), []);
  // open / in_progress / draft / queued / scheduled / absent all still ring.
  const alive = ['open', 'in_progress', 'draft', 'queued', 'scheduled'].map((status, index) =>
    makeObj(
      SPEC_URNS.TODO,
      { title: `状态 ${status}`, status, reminder_at: ISO('2026-12-25T09:00:00+08:00') },
      { object_id: `obj_${status}${index}` }
    )
  );
  assert.equal(collect(alive).length, alive.length);
  const noStatus = makeObj(SPEC_URNS.IDEA, {
    title: '无状态',
    reminder_at: ISO('2026-12-25T09:00:00+08:00'),
  });
  assert.equal(collect([noStatus]).length, 1);
});

/* -------------------------------------------------------------------------- */
/* bill due_at fallback                                                       */
/* -------------------------------------------------------------------------- */

test('bill due_at today fires at local 09:00 with no reminder_at', () => {
  const bill = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    amount: 3200,
    status: 'unpaid',
    due_at: '2026-12-25',
  });
  const due = collect([bill]);
  assert.equal(due.length, 1);
  assert.deepEqual(due[0], {
    object_id: 'obj_1',
    spec_urn: SPEC_URNS.BILL,
    title: '房租',
    reminder_at: '2026-12-25',
    kind: 'due_at',
    label: DUE_REMINDER_LABELS.due_at,
    minutesLate: 60,
  });
});

test('bill due_at today before 09:00 local does not fire yet', () => {
  const bill = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    status: 'unpaid',
    due_at: '2026-12-25',
  });
  assert.deepEqual(collect([bill], { now: new Date('2026-12-25T08:59:00+08:00') }), []);
  assert.equal(collect([bill], { now: new Date('2026-12-25T09:00:00+08:00') }).length, 1);
});

test('bill due_at fires only on the due day itself (yesterday / tomorrow are silent)', () => {
  const yesterday = makeObj(SPEC_URNS.BILL, {
    title: '昨天的账单',
    status: 'unpaid',
    due_at: '2026-12-24',
  });
  const tomorrow = makeObj(SPEC_URNS.BILL, {
    title: '明天的账单',
    status: 'unpaid',
    due_at: '2026-12-26',
    object_id: 'obj_2',
  });
  assert.deepEqual(collect([yesterday, tomorrow]), []);
});

test('bill due_at respects a custom billDueHour', () => {
  const bill = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    status: 'unpaid',
    due_at: '2026-12-25',
  });
  assert.deepEqual(collect([bill], { now: new Date('2026-12-25T08:00:00+08:00') }), []);
  assert.equal(collect([bill], { now: new Date('2026-12-25T08:00:00+08:00'), billDueHour: 8 }).length, 1);
});

test('a paid or cancelled bill does not ring at all', () => {
  const paid = makeObj(SPEC_URNS.BILL, {
    title: '已付房租',
    status: 'paid',
    due_at: '2026-12-25',
  });
  const cancelled = makeObj(SPEC_URNS.BILL, {
    title: '取消账单',
    status: 'cancelled',
    due_at: '2026-12-25',
    object_id: 'obj_2',
  });
  assert.deepEqual(collect([paid, cancelled]), []);
});

test('bill with an explicit reminder_at uses that reminder, not the due_at default', () => {
  const bill = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    status: 'unpaid',
    due_at: '2026-12-25',
    reminder_at: ISO('2026-12-25T09:30:00+08:00'),
  });
  const due = collect([bill]);
  assert.equal(due.length, 1);
  assert.equal(due[0]!.kind, 'reminder_at');
  assert.equal(due[0]!.reminder_at, ISO('2026-12-25T09:30:00+08:00'));

  // …and once that explicit reminder is out of the silence window, the bill
  // does not fall back to its due_at default (one bill, one reminder).
  const late = collect([bill], { now: new Date('2026-12-26T10:00:00+08:00') });
  assert.deepEqual(late, []);
});

test('a malformed bill due_at is ignored (no guessing)', () => {
  const bill = makeObj(SPEC_URNS.BILL, {
    title: '坏日期',
    status: 'unpaid',
    due_at: '2026-02-30',
  });
  assert.deepEqual(collect([bill]), []);
});

/* -------------------------------------------------------------------------- */
/* idempotency + ordering                                                     */
/* -------------------------------------------------------------------------- */

test('the same reminder_at rings once: seen map suppresses the repeat', () => {
  const obj = makeObj(SPEC_URNS.CONTACT, {
    title: '张三',
    status: 'active',
    reminder_at: ISO('2026-12-25T09:00:00+08:00'),
  });
  const first = collect([obj]);
  assert.equal(first.length, 1);
  const seen = markReminderSeen({}, first);
  assert.deepEqual(seen, { obj_1: ISO('2026-12-25T09:00:00+08:00') });
  assert.deepEqual(collect([obj], { seen }), []);
});

test('a moved reminder_at rings again (identity, not just object_id)', () => {
  const before = makeObj(SPEC_URNS.TODO, {
    title: '改期待办',
    status: 'open',
    reminder_at: ISO('2026-12-25T09:00:00+08:00'),
  });
  const seen = markReminderSeen({}, collect([before]));
  assert.deepEqual(collect([before], { seen }), []);

  const moved = makeObj(SPEC_URNS.TODO, {
    title: '改期待办',
    status: 'open',
    reminder_at: ISO('2026-12-25T09:30:00+08:00'),
  });
  const again = collect([moved], { seen });
  assert.equal(again.length, 1);
  assert.equal(again[0]!.reminder_at, ISO('2026-12-25T09:30:00+08:00'));
});

test('bill due_at identity is the date string, so it cannot collide with an ISO reminder', () => {
  const seen = { obj_1: '2026-12-25' };
  const withIso = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    status: 'unpaid',
    reminder_at: ISO('2026-12-25T09:00:00+08:00'),
  });
  assert.equal(collect([withIso], { seen }).length, 1);
  const withDue = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    status: 'unpaid',
    due_at: '2026-12-25',
  });
  assert.deepEqual(collect([withDue], { seen }), []);
  assert.equal(classifyReminderIdentity('2026-12-25'), 'due_at');
  assert.equal(classifyReminderIdentity(ISO('2026-12-25T09:00:00+08:00')), 'reminder_at');
});

test('results are ordered by trigger instant ascending, ties by object_id', () => {
  const late = makeObj(
    SPEC_URNS.TODO,
    { title: '晚一点', status: 'open', reminder_at: ISO('2026-12-25T09:30:00+08:00') },
    { object_id: 'obj_c' }
  );
  const early = makeObj(
    SPEC_URNS.EVENT,
    { title: '早一点', status: 'scheduled', reminder_at: ISO('2026-12-25T08:00:00+08:00') },
    { object_id: 'obj_a' }
  );
  const sameInstantB = makeObj(
    SPEC_URNS.NOTE,
    { title: '同刻 B', status: 'draft', reminder_at: ISO('2026-12-25T09:00:00+08:00') },
    { object_id: 'obj_b2' }
  );
  const sameInstantA = makeObj(
    SPEC_URNS.NOTE,
    { title: '同刻 A', status: 'draft', reminder_at: ISO('2026-12-25T09:00:00+08:00') },
    { object_id: 'obj_b1' }
  );
  const due = collect([late, early, sameInstantB, sameInstantA]);
  assert.deepEqual(
    due.map((r) => r.object_id),
    ['obj_a', 'obj_b1', 'obj_b2', 'obj_c']
  );
  assert.deepEqual(
    due.map((r) => r.minutesLate),
    [120, 60, 60, 30]
  );
});

test('collectDueReminders is deterministic: same input twice → same output', () => {
  const objects = [
    makeObj(SPEC_URNS.TODO, {
      title: 'A',
      status: 'open',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    }),
    makeObj(
      SPEC_URNS.BILL,
      { title: 'B', status: 'unpaid', due_at: '2026-12-25' },
      { object_id: 'obj_bill' }
    ),
  ];
  assert.deepEqual(collect(objects), collect(objects));
});

test('an invalid clock yields no reminders instead of throwing', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: 'A',
    status: 'open',
    reminder_at: ISO('2026-12-25T09:00:00+08:00'),
  });
  assert.deepEqual(collectDueReminders({ now: new Date('nope'), objects: [obj] }), []);
});

/* -------------------------------------------------------------------------- */
/* seen map bookkeeping                                                       */
/* -------------------------------------------------------------------------- */

test('markReminderSeen returns a new map and never mutates the input', () => {
  const seen = { obj_1: 'a' };
  const next = markReminderSeen(seen, [{ object_id: 'obj_2', reminder_at: 'b' }]);
  assert.deepEqual(seen, { obj_1: 'a' });
  assert.deepEqual(next, { obj_1: 'a', obj_2: 'b' });
  assert.notEqual(next, seen);
});

test('markReminderSeen tolerates a null map and empty / malformed entries', () => {
  assert.deepEqual(markReminderSeen(null, []), {});
  assert.deepEqual(
    markReminderSeen(undefined, [
      { object_id: '', reminder_at: 'x' },
      { object_id: 'obj_1', reminder_at: '   ' },
      { object_id: 'obj_2', reminder_at: 'iso' },
    ]),
    { obj_2: 'iso' }
  );
});

test('seen map is capped at 1000 entries, dropping the oldest insertion first', () => {
  const many: Record<string, string> = {};
  for (let i = 0; i < DUE_REMINDER_DEFAULTS.maxSeenEntries; i += 1) {
    many[`obj_${i}`] = `at_${i}`;
  }
  const next = markReminderSeen(many, [{ object_id: 'obj_new', reminder_at: 'at_new' }]);
  const keys = Object.keys(next);
  assert.equal(keys.length, DUE_REMINDER_DEFAULTS.maxSeenEntries);
  assert.equal(next.obj_new, 'at_new');
  assert.equal(next.obj_0, undefined);
  assert.equal(next.obj_1, 'at_1');

  // Re-marking an existing key refreshes its position instead of duplicating it.
  const refreshed = markReminderSeen(next, [{ object_id: 'obj_1', reminder_at: 'at_1b' }]);
  const refreshedKeys = Object.keys(refreshed);
  assert.equal(refreshedKeys.length, DUE_REMINDER_DEFAULTS.maxSeenEntries);
  assert.equal(refreshed.obj_1, 'at_1b');
  assert.equal(refreshedKeys[refreshedKeys.length - 1], 'obj_1');
  assert.equal(refreshed.obj_2, 'at_2');
});

test('seen map cap is an option too', () => {
  const next = markReminderSeen(
    { obj_1: 'a', obj_2: 'b', obj_3: 'c' },
    [{ object_id: 'obj_4', reminder_at: 'd' }],
    3
  );
  assert.deepEqual(Object.keys(next), ['obj_2', 'obj_3', 'obj_4']);
});

/* -------------------------------------------------------------------------- */
/* copy + ActivityLog                                                         */
/* -------------------------------------------------------------------------- */

test('formatDueReminderText speaks minutes under an hour and hours above', () => {
  const base = {
    spec_urn: SPEC_URNS.BILL,
    title: '房租',
    kind: 'due_at' as const,
  };
  assert.equal(
    formatDueReminderText({ ...base, minutesLate: 0 }),
    '提醒：账单「房租」今日到期'
  );
  assert.equal(
    formatDueReminderText({ ...base, minutesLate: 30 }),
    '提醒：账单「房租」今日到期（已过 30 分钟）'
  );
  assert.equal(
    formatDueReminderText({ ...base, minutesLate: 180 }),
    '提醒：账单「房租」今日到期（已过 3 小时）'
  );
  assert.equal(DUE_REMINDER_SPEC_LABELS[SPEC_URNS.EVENT], '日程');
  assert.equal(
    formatDueReminderText({
      spec_urn: 'urn:shiguang:object:custom:recipe',
      title: '自定义',
      kind: 'reminder_at',
      minutesLate: 0,
    }),
    '提醒：对象「自定义」已到提醒时间'
  );
});

test('toReminderActivityLog writes a system row with deterministic id', () => {
  const reminder: DueReminder = {
    object_id: 'obj_1',
    spec_urn: SPEC_URNS.TODO,
    title: '交周报',
    reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    kind: 'reminder_at',
    label: DUE_REMINDER_LABELS.reminder_at,
    minutesLate: 60,
  };
  const log = toReminderActivityLog(reminder, NOW);
  assert.equal(log.kind, 'system');
  assert.equal(log.actor_kind, 'system');
  assert.equal(log.scope, DUE_REMINDER_LOG_SCOPE);
  assert.equal(log.spec_urn, SPEC_URNS.TODO);
  assert.equal(log.created_at, NOW.toISOString());
  assert.deepEqual(log.object_ids, ['obj_1']);
  assert.equal(log.text, '提醒：待办「交周报」已到提醒时间（已过 1 小时）');
  assert.equal(log.log_id, reminderLogId(reminder));
  // Same reminder → same id (client + server ack write one row, not two).
  assert.equal(toReminderActivityLog(reminder, new Date()).log_id, log.log_id);
  assert.equal(REMINDER_SEEN_META_KEY, 'reminder_seen_v1');
});

test('reminderFromRef rebuilds an ack-only reference', () => {
  const iso = reminderFromRef(
    { object_id: 'obj_1', reminder_at: ISO('2026-12-25T09:00:00+08:00'), spec_urn: SPEC_URNS.TODO },
    NOW,
    TZ
  );
  assert.equal(iso.kind, 'reminder_at');
  assert.equal(iso.minutesLate, 60);
  assert.equal(iso.label, DUE_REMINDER_LABELS.reminder_at);

  const bill = reminderFromRef(
    { object_id: 'obj_2', reminder_at: '2026-12-25', title: '房租' },
    NOW,
    TZ
  );
  assert.equal(bill.kind, 'due_at');
  assert.equal(bill.minutesLate, 60);
  assert.equal(bill.title, '房租');
  assert.equal(formatDueReminderText(bill), '提醒：对象「房租」今日到期（已过 1 小时）');

  const garbage = reminderFromRef({ object_id: 'obj_3', reminder_at: 'nope' }, NOW, TZ);
  assert.equal(garbage.minutesLate, 0);
  assert.equal(garbage.title, 'obj_3');
});
