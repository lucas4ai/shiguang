import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, tickHLC, type ShiguangObject } from '@shiguang/core';
import { IndexedDBRepository } from '../adapters/indexeddb-repo';
import { installIndexedDBMock } from '../adapters/indexeddb-mock';
import { rollbackUndoBatch } from './undoBatch';
import {
  DAILY_SWEEP_INTERVAL_MS,
  DAILY_SWEEP_LAST_AT_KEY,
  DAILY_SWEEP_LAST_SUMMARY_KEY,
  buildDailySweepSummary,
  dailySweepSpecLabel,
  formatDailySweepSummaryText,
  hasDailySweepReport,
  runDailySweep,
  shouldRunSweep,
  type DailySweepSummary,
} from './dailySweep';

const NOW = new Date('2026-12-25T10:00:00+08:00');

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  overrides: Partial<ShiguangObject> = {}
): ShiguangObject {
  const objectId = overrides.object_id ?? 'obj_1';
  return {
    object_id: objectId,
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

function makeClock(deviceId = 'dev_sweep') {
  let last: string | null = null;
  return () => {
    last = tickHLC(last, deviceId, NOW.getTime());
    return last;
  };
}

async function seed(repo: IndexedDBRepository, objects: ShiguangObject[]) {
  for (const obj of objects) await repo.putObject(obj);
}

function fixtureObjects(): ShiguangObject[] {
  return [
    makeObj(
      SPEC_URNS.EVENT,
      {
        title: '昨天周会',
        status: 'scheduled',
        start_at: '2026-12-24T09:00:00+08:00',
        end_at: '2026-12-24T10:00:00+08:00',
      },
      { object_id: 'obj_event' }
    ),
    makeObj(
      SPEC_URNS.CONTACT,
      { title: '张三', birthday: '1990-03-05' },
      { object_id: 'obj_contact' }
    ),
    makeObj(
      SPEC_URNS.TODO,
      { title: '交房租', status: 'open', due_at: '2026-12-20T09:00:00+08:00' },
      { object_id: 'obj_todo' }
    ),
    makeObj(
      SPEC_URNS.BILL,
      { title: 'Netflix', amount: 68, status: 'unpaid', due_at: '2026-12-18' },
      { object_id: 'obj_bill' }
    ),
    makeObj(
      SPEC_URNS.CLIP,
      {
        title: '长文',
        source_url: 'https://example.com/a',
        captured_at: '2026-12-01T00:00:00.000Z',
        progress: 0,
      },
      { object_id: 'obj_clip' }
    ),
  ];
}

/* -------------------------------------------------------------------------- */
/* shouldRunSweep                                                             */
/* -------------------------------------------------------------------------- */

test('shouldRunSweep: runs when no sweep was ever recorded', () => {
  assert.equal(shouldRunSweep(null, NOW), true);
  assert.equal(shouldRunSweep(undefined, NOW), true);
  assert.equal(shouldRunSweep('', NOW), true);
  assert.equal(shouldRunSweep('not-a-date', NOW), true);
});

test('shouldRunSweep: 20h window — just over runs, just under does not', () => {
  assert.equal(DAILY_SWEEP_INTERVAL_MS, 20 * 3_600_000);
  const inside = new Date(NOW.getTime() - 19 * 3_600_000).toISOString();
  const justOver = new Date(NOW.getTime() - 20 * 3_600_000 - 1).toISOString();
  const exactly = new Date(NOW.getTime() - 20 * 3_600_000).toISOString();
  const longAgo = new Date(NOW.getTime() - 26 * 3_600_000).toISOString();
  assert.equal(shouldRunSweep(inside, NOW), false);
  assert.equal(shouldRunSweep(exactly, NOW), false);
  assert.equal(shouldRunSweep(justOver, NOW), true);
  assert.equal(shouldRunSweep(longAgo, NOW), true);
});

test('shouldRunSweep: a future timestamp (clock skew) never disables the sweep', () => {
  const future = new Date(NOW.getTime() + 4 * 3_600_000).toISOString();
  assert.equal(shouldRunSweep(future, NOW), true);
});

test('shouldRunSweep: interval is overridable (manual「立即扫描」bypasses the window)', () => {
  const twoSecondsAgo = new Date(NOW.getTime() - 2000).toISOString();
  assert.equal(shouldRunSweep(twoSecondsAgo, NOW), false);
  assert.equal(shouldRunSweep(twoSecondsAgo, NOW, 1000), true);
});

/* -------------------------------------------------------------------------- */
/* runDailySweep                                                              */
/* -------------------------------------------------------------------------- */

test('runDailySweep: lands system patches, writes ActivityLog + meta, keeps one UndoBatch', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await seed(repo, fixtureObjects());
  const before = fixtureObjects().length;

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
    trigger: 'scheduled',
  });

  // Two patches: event archived + contact reminder derived.
  assert.equal(run.result.patches.length, 2);
  assert.equal(run.landed.length, 2);
  assert.deepEqual(
    run.landed.map((patch) => patch.reason).sort(),
    ['contact_reminder_derived', 'event_ended']
  );

  // Ops are system writes.
  for (const patch of run.landed) {
    assert.ok(patch.ops.length > 0);
    for (const op of patch.ops) {
      assert.equal(op.actor_kind, 'system');
      assert.equal(op.reason, 'daily_sweep');
    }
  }

  const event = await repo.getObject('obj_event');
  assert.equal(event?.payload.status, 'done');
  assert.equal(typeof event?.payload.reviewed_at, 'string');
  const contact = await repo.getObject('obj_contact');
  // 生日提醒落在下一个生日当天本地 09:00（偏移后缀随机器时区，墙钟语义不变）。
  assert.match(String(contact?.payload.reminder_at ?? ''), /^2027-03-05T09:00:00[+-]\d{2}:\d{2}$/);

  // Notices for todo / bill / clip; no field writes for them.
  assert.deepEqual(run.result.notices.map((notice) => notice.kind).sort(), [
    'bill_due',
    'clip_unread',
    'todo_overdue',
  ]);
  const todo = await repo.getObject('obj_todo');
  assert.equal(todo?.payload.status, 'open');
  const bill = await repo.getObject('obj_bill');
  assert.equal(bill?.payload.status, 'unpaid');

  // Object count unchanged (the sweep never creates objects).
  assert.equal((await repo.listObjects()).length, before);

  // One UndoBatch covers exactly the two written objects.
  assert.ok(run.batch);
  assert.deepEqual(Array.from(run.batch!.objects.keys()).sort(), ['obj_contact', 'obj_event']);

  // Audit trail: one ActivityLog per landed patch, kind 'system'.
  const logs = await repo.listActivityLogs();
  assert.equal(logs.length, 2);
  for (const log of logs) {
    assert.equal(log.kind, 'system');
    assert.equal(log.actor_kind, 'system');
    assert.equal(log.scope, 'daily_sweep');
    assert.match(log.text, /每日结算/);
  }

  // Meta bookkeeping.
  assert.equal(await repo.getMeta<string>(DAILY_SWEEP_LAST_AT_KEY), NOW.toISOString());
  const summary = await repo.getMeta<DailySweepSummary>(DAILY_SWEEP_LAST_SUMMARY_KEY);
  assert.ok(summary);
  assert.equal(summary!.trigger, 'scheduled');
  assert.equal(summary!.patchCount, 2);
  assert.equal(summary!.archivedEvents, 1);
  assert.equal(summary!.derivedContactReminders, 1);
  assert.equal(summary!.overdueTodos, 1);
  assert.equal(summary!.dueBills, 1);
  assert.equal(summary!.staleClips, 1);
  assert.match(summary!.text, /^今日结算：已归档 1 个日程/);
});

test('runDailySweep: running twice the same day produces no second patch (idempotent)', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await seed(repo, fixtureObjects());
  const nextHlc = makeClock();

  const first = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc,
    now: NOW,
  });
  assert.equal(first.result.patches.length, 2);

  const opsAfterFirst = (await repo.listOps()).length;
  const logsAfterFirst = (await repo.listActivityLogs()).length;

  const second = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc,
    now: new Date(NOW.getTime() + 60_000),
  });
  assert.deepEqual(second.result.patches, []);
  assert.equal(second.landed.length, 0);
  assert.equal(second.batch, null);
  // Nothing new was written: no ops, no log lines.
  assert.equal((await repo.listOps()).length, opsAfterFirst);
  assert.equal((await repo.listActivityLogs()).length, logsAfterFirst);
});

test('runDailySweep: the same day after the 20h window still advances nothing for touched objects', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await seed(repo, fixtureObjects());
  const nextHlc = makeClock();

  await runDailySweep({ repository: repo, deviceId: 'dev_sweep', nextHlc, now: NOW });
  // 23h later on the NEXT local day: the objects were touched by the first
  // (previous-day) sweep, so the per-object guard no longer applies but the
  // fields are already correct → still no patch.
  const later = new Date(NOW.getTime() + 23 * 3_600_000);
  assert.equal(shouldRunSweep(NOW.toISOString(), later), true);
  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc,
    now: later,
  });
  assert.deepEqual(run.result.patches, []);
});

test('runDailySweep: notice-only sweep still records meta + one audit row', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj(SPEC_URNS.BILL, {
      title: '房租',
      amount: 3000,
      status: 'unpaid',
      due_at: '2026-12-01',
    })
  );

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
    trigger: 'manual',
  });
  assert.deepEqual(run.result.patches, []);
  assert.equal(run.batch, null);
  assert.equal(run.result.notices.length, 1);

  const logs = await repo.listActivityLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.kind, 'system');
  assert.match(logs[0]!.text, /^今日结算：1 个账单已过到期日/);
  assert.deepEqual(logs[0]!.object_ids, ['obj_1']);

  const summary = await repo.getMeta<DailySweepSummary>(DAILY_SWEEP_LAST_SUMMARY_KEY);
  assert.equal(summary?.trigger, 'manual');
  assert.equal(await repo.getMeta<string>(DAILY_SWEEP_LAST_AT_KEY), NOW.toISOString());
});

test('runDailySweep: an untouched workspace writes meta but no log row', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.equal(hasDailySweepReport(run), false);
  assert.deepEqual(await repo.listActivityLogs(), []);
  assert.equal(await repo.getMeta<string>(DAILY_SWEEP_LAST_AT_KEY), NOW.toISOString());
});

test('runDailySweep: rejecting the batch restores every swept object', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await seed(repo, fixtureObjects());

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.ok(run.batch);
  assert.equal((await repo.getObject('obj_event'))?.payload.status, 'done');

  const rollback = await rollbackUndoBatch(repo, run.batch!, {
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
  });
  assert.deepEqual(rollback.restoredIds.sort(), ['obj_contact', 'obj_event']);
  assert.deepEqual(rollback.skippedIds, []);

  const event = await repo.getObject('obj_event');
  assert.equal(event?.payload.status, 'scheduled');
  assert.equal(event?.payload.reviewed_at, undefined);
  const contact = await repo.getObject('obj_contact');
  assert.equal(contact?.payload.reminder_at, undefined);
});

test('runDailySweep: autoCompleteOverdueTodos is off unless explicitly requested', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj(SPEC_URNS.TODO, {
      title: '逾期三个月',
      status: 'open',
      due_at: '2026-09-01T09:00:00+08:00',
    })
  );

  const passive = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.deepEqual(passive.result.patches, []);
  assert.equal((await repo.getObject('obj_1'))?.payload.status, 'open');
});

test('runDailySweep: autoCompleteOverdueTodos=true lands done + completed_at via system ops', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj(SPEC_URNS.TODO, {
      title: '逾期三个月',
      status: 'open',
      due_at: '2026-09-01T09:00:00+08:00',
    })
  );

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
    autoCompleteOverdueTodos: true,
  });
  assert.equal(run.result.patches.length, 1);
  assert.equal(run.result.patches[0]!.reason, 'todo_overdue_autocomplete');
  const todo = await repo.getObject('obj_1');
  assert.equal(todo?.payload.status, 'done');
  assert.equal(todo?.payload.completed_at, NOW.toISOString());
});

test('runDailySweep: a concurrently deleted object is skipped, not resurrected', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const event = makeObj(SPEC_URNS.EVENT, {
    title: '被删的会',
    status: 'scheduled',
    start_at: '2026-12-20T09:00:00+08:00',
    end_at: '2026-12-20T10:00:00+08:00',
  });
  await repo.putObject(event);

  // Simulate the delete landing between listObjects() and the patch write.
  const originalGetObject = repo.getObject.bind(repo);
  let firstCall = true;
  repo.getObject = async (objectId: string) => {
    if (firstCall) {
      firstCall = false;
      return { ...event, deleted_at: '2026-12-25T09:00:00.000Z' };
    }
    return originalGetObject(objectId);
  };

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.equal(run.landed.length, 0);
  assert.equal(run.batch, null);
});

/* -------------------------------------------------------------------------- */
/* summary helpers                                                            */
/* -------------------------------------------------------------------------- */

test('dailySweepSpecLabel: every builtin spec has a Chinese label, unknown falls back', () => {
  assert.equal(dailySweepSpecLabel(SPEC_URNS.EVENT), '日程');
  assert.equal(dailySweepSpecLabel(SPEC_URNS.TODO), '待办');
  assert.equal(dailySweepSpecLabel(SPEC_URNS.CONTACT), '联系人');
  assert.equal(dailySweepSpecLabel(SPEC_URNS.BILL), '账单');
  assert.equal(dailySweepSpecLabel(SPEC_URNS.CLIP), '剪藏');
  assert.equal(dailySweepSpecLabel(SPEC_URNS.NOTE), '对象');
  assert.equal(dailySweepSpecLabel('urn:shiguang:object:custom:foo:1'), '对象');
});

test('hasDailySweepReport: true for notices only, patches only and both; false when empty', async () => {
  installIndexedDBMock();

  const noticeOnlyRepo = new IndexedDBRepository();
  await noticeOnlyRepo.putObject(
    makeObj(SPEC_URNS.BILL, {
      title: '水电',
      amount: 120,
      status: 'unpaid',
      due_at: '2026-12-01',
    })
  );
  const noticeOnly = await runDailySweep({
    repository: noticeOnlyRepo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.equal(noticeOnly.landed.length, 0);
  assert.equal(hasDailySweepReport(noticeOnly), true);

  const patchOnlyRepo = new IndexedDBRepository();
  await patchOnlyRepo.putObject(
    makeObj(SPEC_URNS.EVENT, {
      title: '早上会',
      status: 'scheduled',
      start_at: '2026-12-24T09:00:00+08:00',
      end_at: '2026-12-24T10:00:00+08:00',
    })
  );
  const patchOnly = await runDailySweep({
    repository: patchOnlyRepo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.equal(patchOnly.landed.length, 1);
  assert.equal(patchOnly.result.notices.length, 0);
  assert.equal(hasDailySweepReport(patchOnly), true);

  const emptyRepo = new IndexedDBRepository();
  const empty = await runDailySweep({
    repository: emptyRepo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.equal(hasDailySweepReport(empty), false);
});

test('runDailySweep: notice-only sweep run twice the same day records only one audit row', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj(SPEC_URNS.CLIP, {
      title: '待读',
      source_url: 'https://example.com/a',
      captured_at: '2026-12-01T00:00:00.000Z',
    })
  );

  await runDailySweep({ repository: repo, deviceId: 'dev_sweep', nextHlc: makeClock(), now: NOW });
  await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: new Date(NOW.getTime() + 3_600_000),
  });
  assert.equal((await repo.listActivityLogs()).length, 1);
  // …but meta is refreshed to the latest run.
  assert.equal(
    await repo.getMeta<string>(DAILY_SWEEP_LAST_AT_KEY),
    new Date(NOW.getTime() + 3_600_000).toISOString()
  );
});

test('runDailySweep: a patch whose live object changed spec_urn is skipped and yields no batch', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const event = makeObj(SPEC_URNS.EVENT, {
    title: '换类型的会',
    status: 'scheduled',
    start_at: '2026-12-20T09:00:00+08:00',
    end_at: '2026-12-20T10:00:00+08:00',
  });
  await repo.putObject(event);

  // The object was re-typed between listObjects() and the write.
  const originalGetObject = repo.getObject.bind(repo);
  let firstCall = true;
  repo.getObject = async (objectId: string) => {
    if (firstCall) {
      firstCall = false;
      return { ...event, spec_urn: SPEC_URNS.NOTE };
    }
    return originalGetObject(objectId);
  };

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  assert.equal(run.result.patches.length, 1);
  assert.equal(run.landed.length, 0);
  assert.equal(run.batch, null);
  assert.equal((await repo.listOps()).length, 0);
  assert.equal((await repo.getObject('obj_1'))?.payload.status, 'scheduled');
});

test('runDailySweep: system ops carry app id, lww hint and the exact patched path', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj(SPEC_URNS.CONTACT, { title: '张三', birthday: '1990-03-05' })
  );

  const run = await runDailySweep({
    repository: repo,
    deviceId: 'dev_sweep',
    nextHlc: makeClock(),
    now: NOW,
  });
  const ops = await repo.listOps();
  assert.equal(ops.length, 1);
  assert.equal(ops[0]!.path, 'payload.reminder_at');
  assert.equal(ops[0]!.app_id, 'shiguang-web');
  assert.equal(ops[0]!.merge_hint, 'lww');
  assert.equal(ops[0]!.op_type, 'set');
  assert.equal(ops[0]!.device_id, 'dev_sweep');
  // 生日提醒 = 下一个生日当天本地 09:00（偏移后缀随机器时区，墙钟语义不变）。
  assert.match(JSON.parse(ops[0]!.value_json ?? 'null'), /^2027-03-05T09:00:00[+-]\d{2}:\d{2}$/);
  assert.equal(run.batch?.text, '');
});

test('formatDailySweepSummaryText: composes the toast headline in a stable order', () => {
  assert.equal(
    formatDailySweepSummaryText({
      archivedEvents: 2,
      completedTodos: 0,
      derivedContactReminders: 1,
      overdueTodos: 3,
      dueBills: 1,
      staleClips: 0,
    }),
    '今日结算：已归档 2 个日程 · 已更新 1 个生日提醒 · 3 个待办已逾期 · 1 个账单已过到期日'
  );
  assert.equal(
    formatDailySweepSummaryText({
      archivedEvents: 0,
      completedTodos: 0,
      derivedContactReminders: 0,
      overdueTodos: 0,
      dueBills: 0,
      staleClips: 0,
    }),
    '今日结算：没有需要推进的时间状态。'
  );
});

test('buildDailySweepSummary: keeps skipped reasons and notice copy for the settings block', () => {
  const summary = buildDailySweepSummary(
    {
      patches: [
        {
          object_id: 'obj_a',
          spec_urn: SPEC_URNS.EVENT,
          reason: 'event_ended',
          ops: [{ path: 'payload.status', value: 'done' }],
        },
      ],
      notices: [
        {
          kind: 'todo_overdue',
          text: '2 个待办已逾期',
          object_ids: ['obj_b', 'obj_c'],
          count: 2,
        },
        {
          kind: 'bill_due_long',
          text: '「房租」已逾期 54 天仍未付，是否标记已付？',
          object_ids: ['obj_d'],
          count: 1,
        },
      ],
      skipped: ['obj_e:touched_since_last_sweep'],
    },
    NOW,
    'manual'
  );
  assert.equal(summary.at, NOW.toISOString());
  assert.equal(summary.trigger, 'manual');
  assert.equal(summary.patchCount, 1);
  assert.equal(summary.overdueTodos, 2);
  assert.equal(summary.dueBills, 1);
  assert.equal(summary.longOverdueBills, 1);
  assert.deepEqual(summary.skipped, ['obj_e:touched_since_last_sweep']);
  assert.equal(summary.notices.length, 2);
  assert.equal(
    summary.text,
    '今日结算：已归档 1 个日程 · 2 个待办已逾期 · 1 个账单已过到期日'
  );
});
