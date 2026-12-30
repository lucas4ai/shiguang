import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAILY_SWEEP_DEFAULTS,
  eventEndMs,
  hasDailySweepWork,
  localDayStartMs,
  parseDateOnlyDayStart,
  sweepDaily,
  SPEC_URNS,
  type DailySweepNotice,
  type DailySweepPatch,
  type ShiguangObject,
} from './index';

const TZ = 480; // UTC+8 so every fixture reads as local time without surprises.
const NOW = new Date('2026-12-25T10:00:00+08:00');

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

function sweep(objects: ShiguangObject[], options: Parameters<typeof sweepDaily>[0]['options'] = {}) {
  return sweepDaily({ now: NOW, objects, options: { tzOffsetMinutes: TZ, ...options } });
}

function patchesOf(result: { patches: DailySweepPatch[] }): DailySweepPatch[] {
  return result.patches;
}

function noticeKinds(result: { notices: DailySweepNotice[] }): string[] {
  return result.notices.map((n) => n.kind);
}

/* -------------------------------------------------------------------------- */
/* a. event                                                                    */
/* -------------------------------------------------------------------------- */

test('event: scheduled and well past end + grace → status done + reviewed_at', () => {
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '周会',
    status: 'scheduled',
    start_at: '2026-12-24T09:00:00+08:00',
    end_at: '2026-12-24T10:00:00+08:00',
  });
  const result = sweep([obj]);
  assert.equal(result.patches.length, 1);
  const patch = patchesOf(result)[0]!;
  assert.equal(patch.object_id, obj.object_id);
  assert.equal(patch.reason, 'event_ended');
  assert.deepEqual(patch.ops, [
    { path: 'payload.status', value: 'done' },
    { path: 'payload.reviewed_at', value: NOW.toISOString() },
  ]);
  assert.deepEqual(result.notices, []);
  assert.deepEqual(result.skipped, []);
});

test('event: inside the grace window is left scheduled (boundary: exactly at end+grace)', () => {
  // end 2026-12-24T22:00+08:00 + 6h = 2026-12-25T04:00+08:00 < now(10:00) → fires.
  const justFired = makeObj(SPEC_URNS.EVENT, {
    title: '夜间发布',
    status: 'scheduled',
    start_at: '2026-12-24T21:00:00+08:00',
    end_at: '2026-12-24T22:00:00+08:00',
  });
  assert.equal(sweep([justFired]).patches.length, 1);

  // end 2026-12-25T05:00+08:00 + 6h = 11:00 > now(10:00) → still inside grace.
  const inGrace = makeObj(SPEC_URNS.EVENT, {
    title: '晨会',
    status: 'scheduled',
    start_at: '2026-12-25T04:00:00+08:00',
    end_at: '2026-12-25T05:00:00+08:00',
  });
  const result = sweep([inGrace]);
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.notices, []);
});

test('event: cross-day grace — yesterday ends at 23:00, swept next morning', () => {
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '跨夜值班',
    status: 'scheduled',
    start_at: '2026-12-24T22:00:00+08:00',
    end_at: '2026-12-24T23:00:00+08:00',
  });
  assert.deepEqual(noticeKinds(sweep([obj])), []);
  assert.equal(sweep([obj]).patches.length, 1);
});

test('event: end_at is used as-is; an unparseable end_at falls back to start_at + 2h', () => {
  // Garbage `end_at` must not silently disable archiving.
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '坏结束时间',
    status: 'scheduled',
    start_at: '2026-12-25T01:00:00+08:00',
    end_at: 'not-a-timestamp',
  });
  // 01:00 + 2h = 03:00 + 6h = 09:00 < now(10:00) → archived.
  assert.equal(sweep([obj]).patches.length, 1);

  // No usable time at all → never touched.
  const timeless = makeObj(SPEC_URNS.EVENT, { title: '无时间', status: 'scheduled' });
  assert.deepEqual(sweep([timeless]).patches, []);
});

test('event: reviewed_at human-locked writes only the status op', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '只锁回看时间',
      status: 'scheduled',
      start_at: '2026-12-20T09:00:00+08:00',
      end_at: '2026-12-20T10:00:00+08:00',
    },
    {
      field_locks: {
        'payload.reviewed_at': {
          locked_by: 'human',
          hlc: '0000000001000-00000-devA',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      },
    }
  );
  assert.deepEqual(patchesOf(sweep([obj]))[0]!.ops, [
    { path: 'payload.status', value: 'done' },
  ]);
});

test('event: graceHours option is honoured (0 = archive the instant the event ends)', () => {
  // end 2026-12-25T08:00+08:00 → 2h before now: default grace(6h) keeps it,
  // a grace of 0 or 1h archives it.
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '刚结束',
    status: 'scheduled',
    start_at: '2026-12-25T07:00:00+08:00',
    end_at: '2026-12-25T08:00:00+08:00',
  });
  assert.deepEqual(sweep([obj]).patches, []);
  assert.equal(sweep([obj], { graceHours: 0 }).patches.length, 1);
  assert.equal(sweep([obj], { graceHours: 1 }).patches.length, 1);
});

test('event: missing end_at falls back to start_at + 2h', () => {
  const obj = makeObj(SPEC_URNS.EVENT, {
    title: '无结束时间',
    status: 'scheduled',
    start_at: '2026-12-25T06:00:00+08:00',
  });
  assert.equal(eventEndMs(obj.payload)!.toString(), new Date('2026-12-25T08:00:00+08:00').getTime().toString());
  // 08:00 + 6h = 14:00 > now(10:00) → not yet.
  assert.deepEqual(sweep([obj]).patches, []);

  const earlier = makeObj(SPEC_URNS.EVENT, {
    title: '无结束时间(早)',
    status: 'scheduled',
    start_at: '2026-12-25T01:00:00+08:00',
  });
  // 01:00 + 2h = 03:00 + 6h = 09:00 < now(10:00) → archived.
  assert.equal(sweep([earlier]).patches.length, 1);
});

test('event: not scheduled (in_progress / done / cancelled) is never touched', () => {
  for (const status of ['in_progress', 'done', 'cancelled']) {
    const obj = makeObj(SPEC_URNS.EVENT, {
      title: status,
      status,
      start_at: '2026-12-20T09:00:00+08:00',
      end_at: '2026-12-20T10:00:00+08:00',
    });
    assert.deepEqual(sweep([obj]).patches, [], `status=${status}`);
  }
});

test('event: a human-locked status field is skipped, not overwritten', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '锁定状态',
      status: 'scheduled',
      start_at: '2026-12-20T09:00:00+08:00',
      end_at: '2026-12-20T10:00:00+08:00',
    },
    {
      object_id: 'obj_locked',
      field_locks: {
        'payload.status': { locked_by: 'human', hlc: '0000000001000-00000-devA', updated_at: '2026-12-01T00:00:00.000Z' },
      },
    }
  );
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.skipped, ['obj_locked:human_lock']);
});

test('event: soft-deleted objects are never swept', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    { title: '已删', status: 'scheduled', start_at: '2026-12-20T09:00:00+08:00' },
    { deleted_at: '2026-12-21T00:00:00.000Z' }
  );
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.skipped, ['obj_1:deleted']);
});

/* -------------------------------------------------------------------------- */
/* b. todo                                                                     */
/* -------------------------------------------------------------------------- */

test('todo: overdue produces a notice but never changes status by default', () => {
  const a = makeObj(
    SPEC_URNS.TODO,
    { title: '交房租', status: 'open', due_at: '2026-12-20T09:00:00+08:00' },
    { object_id: 'obj_a' }
  );
  const b = makeObj(
    SPEC_URNS.TODO,
    { title: '整理照片', status: 'in_progress', due_at: '2026-12-18T09:00:00+08:00' },
    { object_id: 'obj_b' }
  );
  const result = sweep([a, b]);
  assert.deepEqual(result.patches, []);
  assert.equal(result.notices.length, 1);
  const notice = result.notices[0]!;
  assert.equal(notice.kind, 'todo_overdue');
  assert.equal(notice.count, 2);
  assert.equal(notice.text, '2 个待办已逾期');
  assert.deepEqual(notice.object_ids, ['obj_a', 'obj_b']);
});

test('todo: a single overdue todo gets a named notice', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '交房租',
    status: 'open',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const notice = sweep([obj]).notices[0]!;
  assert.equal(notice.text, '待办「交房租」已逾期');
  assert.equal(notice.count, 1);
});

test('todo: 24h grace boundary — due 25h ago fires, due 23h ago does not', () => {
  const justOver = makeObj(
    SPEC_URNS.TODO,
    { title: '逾期25h', status: 'open', due_at: '2026-12-24T09:00:00+08:00' },
    { object_id: 'obj_over' }
  );
  const justUnder = makeObj(
    SPEC_URNS.TODO,
    { title: '逾期23h', status: 'open', due_at: '2026-12-24T11:00:00+08:00' },
    { object_id: 'obj_under' }
  );
  assert.deepEqual(
    sweep([justOver]).notices.map((n) => n.object_ids),
    [['obj_over']]
  );
  assert.deepEqual(sweep([justUnder]).notices, []);
});

test('todo: exactly at due_at + 24h is treated as overdue-inclusive', () => {
  // now 2026-12-25T10:00 → due 2026-12-24T10:00 is exactly 24h ago.
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '卡边界',
    status: 'open',
    due_at: '2026-12-24T10:00:00+08:00',
  });
  assert.equal(sweep([obj]).notices.length, 1);
});

test('todo: done / cancelled / no due_at produce nothing', () => {
  const done = makeObj(
    SPEC_URNS.TODO,
    { title: 'done', status: 'done', due_at: '2026-12-01T09:00:00+08:00' },
    { object_id: 'obj_done' }
  );
  const cancelled = makeObj(
    SPEC_URNS.TODO,
    { title: 'cancelled', status: 'cancelled', due_at: '2026-12-01T09:00:00+08:00' },
    { object_id: 'obj_cancelled' }
  );
  const noDue = makeObj(
    SPEC_URNS.TODO,
    { title: 'no due', status: 'open' },
    { object_id: 'obj_no_due' }
  );
  const result = sweep([done, cancelled, noDue]);
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.notices, []);
});

test('todo: autoCompleteOverdueTodos=true writes done + completed_at', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '逾期自动完成',
    status: 'open',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  const result = sweep([obj], { autoCompleteOverdueTodos: true });
  assert.equal(result.patches.length, 1);
  const patch = patchesOf(result)[0]!;
  assert.equal(patch.reason, 'todo_overdue_autocomplete');
  assert.deepEqual(patch.ops, [
    { path: 'payload.status', value: 'done' },
    { path: 'payload.completed_at', value: NOW.toISOString() },
  ]);
  // The notice still fires: the user must learn about the automatic write.
  assert.equal(result.notices[0]!.kind, 'todo_overdue');
});

test('todo: autoCompleteOverdueTodos is strict — only `true` enables it', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '逾期',
    status: 'open',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  // Simulate a caller passing a truthy non-boolean through JSON.
  const result = sweep([obj], { autoCompleteOverdueTodos: 'yes' as unknown as boolean });
  assert.deepEqual(result.patches, []);
});

/* -------------------------------------------------------------------------- */
/* c. bill                                                                     */
/* -------------------------------------------------------------------------- */

test('bill: past due unpaid only produces a notice — status is never written', () => {
  const obj = makeObj(SPEC_URNS.BILL, {
    title: 'Netflix',
    amount: 68,
    status: 'unpaid',
    due_at: '2026-12-20',
  });
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  assert.equal(result.notices.length, 1);
  const notice = result.notices[0]!;
  assert.equal(notice.kind, 'bill_due');
  assert.match(notice.text, /Netflix/);
  assert.match(notice.text, /12-20/);
  assert.doesNotMatch(notice.text, /标记已付/);
});

test('bill: long overdue (>30d) asks 是否标记已付 and still never auto-pays', () => {
  const obj = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    amount: 3000,
    status: 'unpaid',
    due_at: '2026-11-01',
  });
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  const notice = result.notices[0]!;
  assert.equal(notice.kind, 'bill_due_long');
  assert.match(notice.text, /逾期 54 天/);
  assert.match(notice.text, /是否标记已付/);
});

test('bill: paid / cancelled / due today / future / no due_at are silent', () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ['paid', { title: 'paid', amount: 1, status: 'paid', due_at: '2026-12-01' }],
    ['cancelled', { title: 'cancelled', amount: 1, status: 'cancelled', due_at: '2026-12-01' }],
    ['due today', { title: 'today', amount: 1, status: 'unpaid', due_at: '2026-12-25' }],
    ['future', { title: 'future', amount: 1, status: 'unpaid', due_at: '2026-12-31' }],
    ['no due', { title: 'none', amount: 1, status: 'unpaid' }],
    ['legacy no status', { title: 'legacy', amount: 1, due_at: '2026-12-31' }],
  ];
  for (const [label, payload] of cases) {
    const result = sweep([makeObj(SPEC_URNS.BILL, payload, { object_id: `obj_${label}` })]);
    assert.deepEqual(result.patches, [], label);
    assert.deepEqual(result.notices, [], label);
  }
});

test('bill: a legacy bill without status still counts as unpaid when overdue', () => {
  const obj = makeObj(SPEC_URNS.BILL, { title: '旧账单', amount: 1, due_at: '2026-12-01' });
  assert.equal(sweep([obj]).notices[0]!.kind, 'bill_due');
});

test('bill: an unparseable due_at is ignored (no notice, no guess)', () => {
  for (const dueAt of ['十二月底', '2026-13-01', '2026-02-30', '2026-12-20T09:00:00+08:00']) {
    const obj = makeObj(SPEC_URNS.BILL, {
      title: '坏到期日',
      amount: 1,
      status: 'unpaid',
      due_at: dueAt,
    });
    assert.deepEqual(sweep([obj]).notices, [], `due_at=${dueAt}`);
  }
});

test('bill: billLongOverdueDays option moves the 是否标记已付 threshold', () => {
  const obj = makeObj(SPEC_URNS.BILL, {
    title: '房租',
    amount: 3000,
    status: 'unpaid',
    due_at: '2026-11-25',
  });
  // 30 days past due: default threshold (>30) → short notice.
  assert.equal(sweep([obj]).notices[0]!.kind, 'bill_due');
  assert.equal(sweep([obj], { billLongOverdueDays: 29 }).notices[0]!.kind, 'bill_due_long');
});

test('bill: exactly 30 days past due stays in the short notice, 31 switches over', () => {
  const day30 = makeObj(
    SPEC_URNS.BILL,
    { title: '30天', amount: 1, status: 'unpaid', due_at: '2026-11-25' },
    { object_id: 'obj_30' }
  );
  const day31 = makeObj(
    SPEC_URNS.BILL,
    { title: '31天', amount: 1, status: 'unpaid', due_at: '2026-11-24' },
    { object_id: 'obj_31' }
  );
  assert.equal(sweep([day30]).notices[0]!.kind, 'bill_due');
  assert.equal(sweep([day31]).notices[0]!.kind, 'bill_due_long');
});

/* -------------------------------------------------------------------------- */
/* d. contact                                                                  */
/* -------------------------------------------------------------------------- */

test('contact: birthday derives reminder_at when it differs from the stored value', () => {
  const obj = makeObj(SPEC_URNS.CONTACT, { title: '张三', birthday: '1990-03-05' });
  const result = sweep([obj]);
  assert.equal(result.patches.length, 1);
  const patch = patchesOf(result)[0]!;
  assert.equal(patch.reason, 'contact_reminder_derived');
  assert.deepEqual(patch.ops, [{ path: 'payload.reminder_at', value: '2027-03-05T09:00:00+08:00' }]);
});

test('contact: an already-correct reminder_at produces no patch (idempotent)', () => {
  const obj = makeObj(SPEC_URNS.CONTACT, {
    title: '张三',
    birthday: '1990-03-05',
    reminder_at: '2027-03-05T09:00:00+08:00',
  });
  assert.deepEqual(sweep([obj]).patches, []);
});

test('contact: a stale reminder_at (already passed) is re-derived to the next year', () => {
  const obj = makeObj(SPEC_URNS.CONTACT, {
    title: '张三',
    birthday: '1990-03-05',
    reminder_at: '2026-03-05T09:00:00+08:00',
  });
  assert.deepEqual(patchesOf(sweep([obj]))[0]!.ops, [
    { path: 'payload.reminder_at', value: '2027-03-05T09:00:00+08:00' },
  ]);
});

test('contact: anniversaries are considered and no birthday/anniversary means no patch', () => {
  const withAnniversary = makeObj(
    SPEC_URNS.CONTACT,
    { title: '李四', anniversaries: [{ label: '结婚纪念日', date: '2018-01-02' }] },
    { object_id: 'obj_anniv' }
  );
  const patch = patchesOf(sweep([withAnniversary]))[0]!;
  assert.deepEqual(patch.ops, [
    { path: 'payload.reminder_at', value: '2027-01-02T09:00:00+08:00' },
  ]);

  const bare = makeObj(SPEC_URNS.CONTACT, { title: '王五' }, { object_id: 'obj_bare' });
  assert.deepEqual(sweep([bare]).patches, []);
});

test('contact: a human-locked reminder_at is respected', () => {
  const obj = makeObj(
    SPEC_URNS.CONTACT,
    { title: '张三', birthday: '1990-03-05' },
    {
      object_id: 'obj_lock_contact',
      field_locks: {
        'payload.reminder_at': {
          locked_by: 'human',
          hlc: '0000000001000-00000-devA',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      },
    }
  );
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.skipped, ['obj_lock_contact:human_lock']);
});

/* -------------------------------------------------------------------------- */
/* e. clip                                                                     */
/* -------------------------------------------------------------------------- */

test('clip: captured >7d ago, progress 0/null and unreviewed → aggregated notice, no patch', () => {
  const a = makeObj(
    SPEC_URNS.CLIP,
    {
      title: '长文A',
      source_url: 'https://example.com/a',
      captured_at: '2026-12-10T00:00:00.000Z',
      progress: 0,
      reviewed_at: null,
    },
    { object_id: 'obj_clip_a' }
  );
  const b = makeObj(
    SPEC_URNS.CLIP,
    {
      title: '长文B',
      source_url: 'https://example.com/b',
      captured_at: '2026-12-01T00:00:00.000Z',
      progress: null,
    },
    { object_id: 'obj_clip_b' }
  );
  const result = sweep([a, b]);
  assert.deepEqual(result.patches, []);
  assert.equal(result.notices.length, 1);
  const notice = result.notices[0]!;
  assert.equal(notice.kind, 'clip_unread');
  assert.equal(notice.count, 2);
  assert.equal(notice.text, '2 条剪藏待读');
});

test('clip: fresh / partially read / reviewed / no captured_at fallback cases', () => {
  const fresh = makeObj(
    SPEC_URNS.CLIP,
    { title: '新剪藏', source_url: 'https://example.com/new', captured_at: '2026-12-24T00:00:00.000Z' },
    { object_id: 'obj_fresh' }
  );
  const inProgress = makeObj(
    SPEC_URNS.CLIP,
    {
      title: '读到一半',
      source_url: 'https://example.com/half',
      captured_at: '2026-12-01T00:00:00.000Z',
      progress: 0.4,
    },
    { object_id: 'obj_half' }
  );
  const reviewed = makeObj(
    SPEC_URNS.CLIP,
    {
      title: '已回看',
      source_url: 'https://example.com/done',
      captured_at: '2026-12-01T00:00:00.000Z',
      reviewed_at: '2026-12-02T00:00:00.000Z',
    },
    { object_id: 'obj_reviewed' }
  );
  const result = sweep([fresh, inProgress, reviewed]);
  assert.deepEqual(result.notices, []);
  assert.deepEqual(result.patches, []);
});

test('clip: a single stale clip gets a named notice', () => {
  const obj = makeObj(SPEC_URNS.CLIP, {
    title: 'Rust async 深潜',
    source_url: 'https://example.com/rust',
    captured_at: '2026-12-01T00:00:00.000Z',
  });
  const notice = sweep([obj]).notices[0]!;
  assert.equal(notice.text, '剪藏「Rust async 深潜」保存超过 7 天仍待读');
});

test('clip: envelope created_at is the fallback when captured_at is absent', () => {
  const obj = makeObj(
    SPEC_URNS.CLIP,
    { title: '旧剪藏', source_url: 'https://example.com/old' },
    { created_at: '2026-11-01T00:00:00.000Z' }
  );
  assert.equal(sweep([obj]).notices[0]!.kind, 'clip_unread');
});

test('clip: clipStaleDays option moves the backlog threshold', () => {
  // captured 2026-12-19T00:00Z → ~6.4 days before now(2026-12-25T02:00Z).
  const obj = makeObj(SPEC_URNS.CLIP, {
    title: '六天前',
    source_url: 'https://example.com/six',
    captured_at: '2026-12-19T00:00:00.000Z',
  });
  assert.deepEqual(sweep([obj]).notices, []);
  const notice = sweep([obj], { clipStaleDays: 6 }).notices[0]!;
  assert.equal(notice.kind, 'clip_unread');
  assert.equal(notice.text, '剪藏「六天前」保存超过 6 天仍待读');
});

test('clip: progress 0 vs a non-number progress are both treated as unread', () => {
  const zero = makeObj(
    SPEC_URNS.CLIP,
    {
      title: '0',
      source_url: 'https://example.com/0',
      captured_at: '2026-12-01T00:00:00.000Z',
      progress: 0,
    },
    { object_id: 'obj_zero' }
  );
  const junk = makeObj(
    SPEC_URNS.CLIP,
    {
      title: 'junk',
      source_url: 'https://example.com/j',
      captured_at: '2026-12-01T00:00:00.000Z',
      progress: 'half',
    },
    { object_id: 'obj_junk' }
  );
  assert.equal(sweep([zero, junk]).notices[0]!.count, 2);
});

test('clip: a blank reviewed_at string does not count as reviewed', () => {
  const obj = makeObj(SPEC_URNS.CLIP, {
    title: '空白回看',
    source_url: 'https://example.com/blank',
    captured_at: '2026-12-01T00:00:00.000Z',
    reviewed_at: '   ',
  });
  assert.equal(sweep([obj]).notices[0]!.kind, 'clip_unread');
});

/* -------------------------------------------------------------------------- */
/* idempotency + determinism                                                  */
/* -------------------------------------------------------------------------- */

test('idempotency: lastSweepAt today + object touched since → skipped, no patch', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '今天早上已扫过',
      status: 'scheduled',
      start_at: '2026-12-20T09:00:00+08:00',
      end_at: '2026-12-20T10:00:00+08:00',
    },
    { object_id: 'obj_seen', updated_at: '2026-12-25T08:00:00+08:00' }
  );
  const result = sweep([obj], { lastSweepAt: '2026-12-25T07:00:00+08:00' });
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.skipped, ['obj_seen:touched_since_last_sweep']);
});

test('idempotency: lastSweepAt yesterday does not block today (one advance per day)', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '昨天扫过',
      status: 'scheduled',
      start_at: '2026-12-20T09:00:00+08:00',
      end_at: '2026-12-20T10:00:00+08:00',
    },
    { object_id: 'obj_prev_day', updated_at: '2026-12-25T08:00:00+08:00' }
  );
  // Last sweep 2026-12-24 07:00 (+08) → different local day, so today's run may advance.
  const result = sweep([obj], { lastSweepAt: '2026-12-24T07:00:00+08:00' });
  assert.equal(result.patches.length, 1);
});

test('idempotency: lastSweepAt today + object untouched since still advances', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '扫描后才到点',
      status: 'scheduled',
      start_at: '2026-12-20T09:00:00+08:00',
      end_at: '2026-12-20T10:00:00+08:00',
    },
    { object_id: 'obj_untouched', updated_at: '2026-12-20T10:00:00+08:00' }
  );
  const result = sweep([obj], { lastSweepAt: '2026-12-25T07:00:00+08:00' });
  assert.equal(result.patches.length, 1);
});

test('idempotency: running the same sweep twice with the resulting lastSweepAt yields nothing', () => {
  const event = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '会',
      status: 'scheduled',
      start_at: '2026-12-24T09:00:00+08:00',
      end_at: '2026-12-24T10:00:00+08:00',
    },
    { object_id: 'obj_ev' }
  );
  const contact = makeObj(SPEC_URNS.CONTACT, { title: '张三', birthday: '1990-03-05' }, { object_id: 'obj_ct' });

  const first = sweep([event, contact]);
  assert.equal(first.patches.length, 2);

  // Simulate the caller landing the patches and recording lastSweepAt.
  const applied: ShiguangObject[] = [
    { ...event, payload: { ...event.payload, status: 'done', reviewed_at: NOW.toISOString() }, updated_at: NOW.toISOString() },
    {
      ...contact,
      payload: { ...contact.payload, reminder_at: '2027-03-05T09:00:00+08:00' },
      updated_at: NOW.toISOString(),
    },
  ];
  const second = sweep(applied, { lastSweepAt: NOW.toISOString() });
  assert.deepEqual(second.patches, []);
});

test('determinism: identical inputs produce identical output ordering', () => {
  const objs = [
    makeObj(SPEC_URNS.BILL, { title: 'b', amount: 1, status: 'unpaid', due_at: '2026-12-01' }, { object_id: 'obj_b' }),
    makeObj(SPEC_URNS.BILL, { title: 'a', amount: 1, status: 'unpaid', due_at: '2026-12-02' }, { object_id: 'obj_a' }),
  ];
  const first = sweep(objs);
  const second = sweep([...objs].reverse());
  assert.deepEqual(first, second);
  assert.deepEqual(first.notices.map((n) => n.object_ids), [['obj_a'], ['obj_b']]);
});

test('idempotency: a purged object is skipped exactly like a deleted one', () => {
  const obj = makeObj(
    SPEC_URNS.EVENT,
    { title: '已清理', status: 'scheduled', start_at: '2026-12-20T09:00:00+08:00' },
    { object_id: 'obj_purged', purged_at: '2026-12-21T00:00:00.000Z' }
  );
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  assert.deepEqual(result.skipped, ['obj_purged:deleted']);
});

test('mixed workspace: patches and notices coexist without influencing each other', () => {
  const result = sweep([
    makeObj(
      SPEC_URNS.EVENT,
      {
        title: '结束的会',
        status: 'scheduled',
        start_at: '2026-12-24T09:00:00+08:00',
        end_at: '2026-12-24T10:00:00+08:00',
      },
      { object_id: 'obj_ev' }
    ),
    makeObj(
      SPEC_URNS.TODO,
      { title: '逾期', status: 'open', due_at: '2026-12-01T09:00:00+08:00' },
      { object_id: 'obj_td' }
    ),
    makeObj(
      SPEC_URNS.NOTE,
      { title: '笔记', content: 'x', status: 'draft' },
      { object_id: 'obj_note' }
    ),
  ]);
  assert.deepEqual(patchesOf(result).map((p) => p.object_id), ['obj_ev']);
  assert.deepEqual(noticeKinds(result), ['todo_overdue']);
  // A note has no time rule: neither patched, noticed, nor marked skipped.
  assert.deepEqual(result.skipped, []);
});

test('patches are ordered by object_id, independent of input order', () => {
  const event = (id: string) =>
    makeObj(
      SPEC_URNS.EVENT,
      {
        title: id,
        status: 'scheduled',
        start_at: '2026-12-24T09:00:00+08:00',
        end_at: '2026-12-24T10:00:00+08:00',
      },
      { object_id: id }
    );
  assert.deepEqual(
    patchesOf(sweep([event('obj_c'), event('obj_a'), event('obj_b')])).map((p) => p.object_id),
    ['obj_a', 'obj_b', 'obj_c']
  );
});

test('empty workspace → empty result and hasDailySweepWork=false', () => {
  const result = sweep([]);
  assert.deepEqual(result, { patches: [], notices: [], skipped: [] });
  assert.equal(hasDailySweepWork(result), false);
});

/* -------------------------------------------------------------------------- */
/* helpers                                                                     */
/* -------------------------------------------------------------------------- */

test('localDayStartMs / parseDateOnlyDayStart agree on the local calendar day', () => {
  assert.equal(
    localDayStartMs(new Date('2026-12-25T10:00:00+08:00').getTime(), TZ),
    new Date('2026-12-25T00:00:00+08:00').getTime()
  );
  assert.equal(
    parseDateOnlyDayStart('2026-12-25', TZ),
    new Date('2026-12-25T00:00:00+08:00').getTime()
  );
  assert.equal(parseDateOnlyDayStart('2026-12-25T09:00:00+08:00', TZ), null);
  assert.equal(parseDateOnlyDayStart('2026-02-30', TZ), null);
  assert.equal(parseDateOnlyDayStart(null, TZ), null);
});

test('hasDailySweepWork is true when only notices or only patches exist', () => {
  const noticeOnly = makeObj(SPEC_URNS.BILL, {
    title: 'b',
    amount: 1,
    status: 'unpaid',
    due_at: '2026-12-01',
  });
  assert.equal(hasDailySweepWork(sweep([noticeOnly])), true);
  assert.equal(DAILY_SWEEP_DEFAULTS.graceHours, 6);
  assert.equal(DAILY_SWEEP_DEFAULTS.todoOverdueGraceHours, 24);
  assert.equal(DAILY_SWEEP_DEFAULTS.billLongOverdueDays, 30);
  assert.equal(DAILY_SWEEP_DEFAULTS.clipStaleDays, 7);
});

/* -------------------------------------------------------------------------- */
/* f. recurrence_rule (ADR-023)                                                */
/* -------------------------------------------------------------------------- */

const OWNER_RULE = {
  freq: 'holiday',
  holidayAnchor: 'before',
  offsetDays: 2,
  dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
  time: { hour: 14, minute: 30 },
};

test('recurrence: holiday rule derives reminder_at to 假期前2天 14:30', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '国债逆回购',
    status: 'open',
    recurrence_rule: OWNER_RULE,
    reminder_at: null,
  });
  const result = sweep([obj]);
  assert.equal(result.patches.length, 1);
  const patch = result.patches[0]!;
  assert.equal(patch.reason, 'recurrence_reminder_derived');
  // NOW = 2026-12-25 → 元旦 2027-01-01 前 2 天 = 2026-12-30 14:30
  assert.deepEqual(patch.ops, [
    { path: 'payload.reminder_at', value: '2026-12-30T14:30:00+08:00' },
  ]);
});

test('recurrence: an already-correct reminder_at produces no patch (idempotent)', () => {
  const obj = makeObj(SPEC_URNS.TODO, {
    title: '国债逆回购',
    status: 'open',
    recurrence_rule: OWNER_RULE,
    reminder_at: '2026-12-30T14:30:00+08:00',
  });
  assert.deepEqual(sweep([obj]).patches, []);
});

test('recurrence: a human-locked reminder_at is never overwritten', () => {
  const obj = makeObj(
    SPEC_URNS.TODO,
    { title: '国债逆回购', status: 'open', recurrence_rule: OWNER_RULE, reminder_at: null },
    { field_locks: { 'payload.reminder_at': { locked_by: 'human', hlc: '0000000001200-00000-devA', updated_at: '2026-12-01T00:00:00.000Z' } } }
  );
  const result = sweep([obj]);
  assert.deepEqual(result.patches, []);
  assert.ok(result.skipped.includes('obj_1:human_lock'));
});

test('recurrence: stale reminder_at rolls to the next occurrence; lunar rule derives its date', () => {
  const stale = makeObj(SPEC_URNS.TODO, {
    title: '国债逆回购',
    status: 'open',
    recurrence_rule: OWNER_RULE,
    reminder_at: '2026-12-30T14:30:00+08:00',
  });
  // NOW = 2026-12-25 … 换成 12-31 后：12-30 已过超 24h → 推到春节前2天 2027-02-03
  const later = sweepDaily({
    now: new Date('2026-12-31T15:00:00+08:00'),
    objects: [stale],
    options: { tzOffsetMinutes: TZ },
  });
  assert.deepEqual(later.patches[0]!.ops, [
    { path: 'payload.reminder_at', value: '2027-02-03T14:30:00+08:00' },
  ]);

  const lunar = makeObj(
    SPEC_URNS.TODO,
    {
      title: '妈妈农历生日',
      status: 'open',
      recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } },
      reminder_at: null,
    },
    { object_id: 'obj_2' }
  );
  const lunarResult = sweep([lunar]);
  assert.deepEqual(lunarResult.patches[0]!.ops, [
    { path: 'payload.reminder_at', value: '2027-09-15T09:00:00+08:00' },
  ]);
});

test('recurrence: events and todos both derive; objects without a rule are untouched', () => {
  const event = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '每周复盘',
      status: 'scheduled',
      start_at: '2026-12-25T09:00:00+08:00',
      recurrence_rule: { freq: 'weekly', byWeekday: [1], time: { hour: 10, minute: 0 } },
      reminder_at: null,
    },
    { object_id: 'obj_ev' }
  );
  const plain = makeObj(SPEC_URNS.TODO, { title: '普通待办', status: 'open' }, { object_id: 'obj_plain' });
  const result = sweep([event, plain]);
  assert.equal(result.patches.length, 1);
  assert.equal(result.patches[0]!.object_id, 'obj_ev');
  // 日程：reminder_at 与 start_at 一起钉到下一次触发（列表/详情显示「下一次发生」）
  assert.deepEqual(result.patches[0]!.ops, [
    { path: 'payload.reminder_at', value: '2026-12-28T10:00:00+08:00' },
    { path: 'payload.start_at', value: '2026-12-28T10:00:00+08:00' },
  ]);
});

test('recurrence: 长期循环日程不会被 event_ended 归档（永远有下一次）', () => {
  const event = makeObj(SPEC_URNS.EVENT, {
    title: '妈妈农历生日',
    status: 'scheduled',
    start_at: '2025-10-06T09:00:00+08:00', // 早就过去的 start_at
    end_at: null,
    recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } },
    reminder_at: null,
  });
  const result = sweep([event]);
  assert.ok(!result.patches.some((p) => p.reason === 'event_ended'), '循环日程不应被归档');
  assert.equal(result.patches[0]!.reason, 'recurrence_reminder_derived');
  assert.deepEqual(result.patches[0]!.ops, [
    { path: 'payload.reminder_at', value: '2027-09-15T09:00:00+08:00' },
    { path: 'payload.start_at', value: '2027-09-15T09:00:00+08:00' },
  ]);
});

test('recurrence: event 的 start_at 已被人工锁定时只派生 reminder_at', () => {
  const event = makeObj(
    SPEC_URNS.EVENT,
    {
      title: '每周复盘',
      status: 'scheduled',
      start_at: '2026-12-21T10:00:00+08:00',
      end_at: null,
      recurrence_rule: { freq: 'weekly', byWeekday: [1], time: { hour: 10, minute: 0 } },
      reminder_at: null,
    },
    {
      field_locks: {
        'payload.start_at': {
          locked_by: 'human',
          hlc: '0000000001200-00000-devA',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      },
    }
  );
  const result = sweep([event]);
  assert.deepEqual(result.patches[0]!.ops, [
    { path: 'payload.reminder_at', value: '2026-12-28T10:00:00+08:00' },
  ]);
});
