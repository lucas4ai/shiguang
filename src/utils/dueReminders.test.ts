import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  SPEC_URNS,
  collectDueReminders,
  type ActivityLog,
  type DueReminder,
  type ReminderSeenMap,
  type ShiguangObject,
} from '@shiguang/core';
import { createApp } from '../../server/ai/app';
import { ServerRepository } from '../../server/repo/engine';
import { PersistentStore } from '../../server/repo/store';
import { HttpRepository } from '../adapters/http-repo';
import type { AppRepository } from '../adapters/repository';
import {
  DUE_REMINDER_TOAST_COOLDOWN_MS,
  REMINDER_SEEN_META_KEY,
  buildDueReminderToast,
  dueReminderSpecLabel,
  formatDueReminderToastMessage,
  loadDueReminders,
  runDueReminderPass,
  shouldRunReminderPass,
  toDueReminderAckItems,
} from './dueReminders';

/**
 * Runner tests (ADR-015 §5): the pure kernel is covered in
 * `packages/core/src/due-reminders.test.ts`; here we assert the client
 * pipeline — read → ActivityLog → toast → ack — over (a) the real HTTP
 * repository against a real Express server and (b) a stub repository for the
 * IndexedDB escape-hatch path.
 */

const NOW = new Date('2026-12-25T10:00:00+08:00');
const ISO = (local: string) => new Date(local).toISOString();
/** 用户本地时区偏移（+08:00 → 480）：账单 due_at 的本地日界随它计算，服务器在 UTC 也一致。 */
const USER_TZ_OFFSET = 480;

const dirs: string[] = [];
let counter = 0;

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  overrides: Partial<ShiguangObject> = {}
): ShiguangObject {
  counter += 1;
  return {
    object_id: overrides.object_id ?? `obj_${counter}`,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `0000000001000-0000${String(counter).padStart(2, '0')}-devA`,
    created_at: '2026-11-01T00:00:00.000Z',
    updated_at: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

interface Harness {
  repo: ServerRepository;
  http: HttpRepository;
  close: () => Promise<void>;
}

async function startHarness(): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-due-reminders-'));
  dirs.push(dir);
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
  const server = http.createServer(createApp({ repository: repo }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const httpRepo = new HttpRepository({
    baseUrl: `http://127.0.0.1:${address.port}`,
    seedOnEmpty: false,
    migrateFromIndexedDb: false,
  });
  return {
    repo,
    http: httpRepo,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
}

/** Minimal repository stub for the fallback (no server method) path. */
function stubRepository(input: {
  objects: ShiguangObject[];
  seen?: ReminderSeenMap;
  failAck?: boolean;
}): {
  repository: AppRepository;
  logs: ActivityLog[];
  meta: Map<string, unknown>;
  ackCalls: Array<Array<{ object_id: string; reminder_at: string }>>;
} {
  const logs: ActivityLog[] = [];
  const meta = new Map<string, unknown>();
  if (input.seen) meta.set(REMINDER_SEEN_META_KEY, input.seen);
  const ackCalls: Array<Array<{ object_id: string; reminder_at: string }>> = [];
  const repository = {
    listObjects: async () => input.objects,
    getMeta: async <T>(key: string) => (meta.get(key) as T | undefined) ?? null,
    setMeta: async <T>(key: string, value: T) => {
      if (input.failAck) throw new Error('meta write failed');
      meta.set(key, value);
    },
    putActivityLog: async (log: ActivityLog) => {
      logs.push(log);
    },
    listActivityLogs: async () => logs,
    ackDueReminders: async (items: ReadonlyArray<{ object_id: string; reminder_at: string }>) => {
      if (input.failAck) throw new Error('ack failed');
      ackCalls.push(items.map((item) => ({ ...item })));
    },
  } as unknown as AppRepository;
  return { repository, logs, meta, ackCalls };
}

/* -------------------------------------------------------------------------- */
/* scheduling guards                                                          */
/* -------------------------------------------------------------------------- */

test('shouldRunReminderPass allows the first pass and enforces the 30s cooldown', () => {
  const nowMs = NOW.getTime();
  assert.equal(shouldRunReminderPass(null, nowMs), true);
  assert.equal(shouldRunReminderPass(undefined, nowMs), true);
  assert.equal(shouldRunReminderPass(nowMs - DUE_REMINDER_TOAST_COOLDOWN_MS + 1, nowMs), false);
  assert.equal(shouldRunReminderPass(nowMs - DUE_REMINDER_TOAST_COOLDOWN_MS, nowMs), true);
  // 时钟回拨（上次时间在未来）视为「现在就跑」，不能永久静音。
  assert.equal(shouldRunReminderPass(nowMs + 60_000, nowMs), true);
  // 非法上次时间不影响运行。
  assert.equal(shouldRunReminderPass(Number.NaN, nowMs), true);
  assert.equal(DUE_REMINDER_TOAST_COOLDOWN_MS, 30_000);
});

/* -------------------------------------------------------------------------- */
/* toast payload                                                              */
/* -------------------------------------------------------------------------- */

test('buildDueReminderToast returns null when nothing is due', () => {
  assert.equal(buildDueReminderToast([]), null);
  assert.equal(formatDueReminderToastMessage([]), '');
});

test('buildDueReminderToast produces a headline and one line per object', () => {
  const reminders: DueReminder[] = [
    {
      object_id: 'obj_todo',
      spec_urn: SPEC_URNS.TODO,
      title: '交周报',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
      kind: 'reminder_at',
      label: '已到提醒时间',
      minutesLate: 60,
    },
    {
      object_id: 'obj_bill',
      spec_urn: SPEC_URNS.BILL,
      title: '房租',
      reminder_at: '2026-12-25',
      kind: 'due_at',
      label: '今日到期',
      minutesLate: 60,
    },
  ];
  const toast = buildDueReminderToast(reminders)!;
  assert.equal(toast.message, '到点提醒：2 条');
  assert.deepEqual(
    toast.lines.map((line) => line.specLabel),
    ['待办', '账单']
  );
  assert.deepEqual(
    toast.lines.map((line) => line.objectId),
    ['obj_todo', 'obj_bill']
  );
  assert.equal(toast.lines[0]!.text, '提醒：待办「交周报」已到提醒时间（已过 1 小时）');
  assert.equal(toast.lines[1]!.text, '提醒：账单「房租」今日到期（已过 1 小时）');

  // 单条时标题直接是正文（不出现「1 条」，信息量更大）。
  assert.equal(
    formatDueReminderToastMessage([reminders[0]!]),
    '提醒：待办「交周报」已到提醒时间（已过 1 小时）'
  );
});

test('dueReminderSpecLabel covers every built-in spec and falls back to 对象', () => {
  assert.equal(dueReminderSpecLabel(SPEC_URNS.EVENT), '日程');
  assert.equal(dueReminderSpecLabel(SPEC_URNS.CONTACT), '联系人');
  assert.equal(dueReminderSpecLabel(SPEC_URNS.CLIP), '剪藏');
  assert.equal(dueReminderSpecLabel(SPEC_URNS.MEDIA), '视觉');
  assert.equal(dueReminderSpecLabel('urn:shiguang:object:custom:x'), '对象');
  assert.equal(dueReminderSpecLabel(''), '对象');
});

test('toDueReminderAckItems drops malformed entries', () => {
  const items = toDueReminderAckItems([
    {
      object_id: 'a',
      spec_urn: SPEC_URNS.TODO,
      title: 'A',
      reminder_at: 'at',
      kind: 'reminder_at',
      label: '',
      minutesLate: 0,
    },
    {
      object_id: '',
      spec_urn: SPEC_URNS.TODO,
      title: 'B',
      reminder_at: 'at',
      kind: 'reminder_at',
      label: '',
      minutesLate: 0,
    },
  ]);
  assert.deepEqual(items, [{ object_id: 'a', reminder_at: 'at' }]);
});

/* -------------------------------------------------------------------------- */
/* end-to-end over the real HTTP repository                                    */
/* -------------------------------------------------------------------------- */

test('http repository: due list is read-only and ack makes it empty', async () => {
  const harness = await startHarness();
  try {
    const todo = makeObj(SPEC_URNS.TODO, {
      title: '交周报',
      status: 'open',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    });
    const bill = makeObj(SPEC_URNS.BILL, {
      title: '房租',
      amount: 3200,
      status: 'unpaid',
      due_at: '2026-12-25',
      billing_cycle: 'monthly',
      category: '住房',
      account: '银行卡',
      currency: 'CNY',
    });
    await harness.http.putObject(todo);
    await harness.http.putObject(bill);

    const first = await harness.http.listDueReminders(NOW, USER_TZ_OFFSET);
    assert.deepEqual(
      first.reminders.map((r) => r.object_id).sort(),
      [todo.object_id, bill.object_id].sort()
    );
    assert.deepEqual(first.seen, {});
    // 只读：查两次结果完全一致，seen 不会被顺手写掉。
    const second = await harness.http.listDueReminders(NOW, USER_TZ_OFFSET);
    assert.deepEqual(second, first);

    // 未经 ack 的查询也不写 ActivityLog。
    assert.deepEqual(await harness.http.listActivityLogs(), []);

    await runDueReminderPass({ repository: harness.http, now: NOW, tzOffsetMinutes: USER_TZ_OFFSET });
    const afterAck = await harness.http.listDueReminders(NOW, USER_TZ_OFFSET);
    assert.deepEqual(afterAck.reminders, []);
    assert.equal(Object.keys(afterAck.seen).length, 2);

    // 每条提醒一行 system ActivityLog，文案统一为「提醒：…」。
    const logs = await harness.http.listActivityLogs();
    assert.equal(logs.length, 2);
    assert.ok(logs.every((log) => log.kind === 'system' && log.actor_kind === 'system'));
    assert.ok(logs.every((log) => log.text.startsWith('提醒：')));
    assert.deepEqual(
      logs.map((log) => log.object_ids?.[0]).sort(),
      [todo.object_id, bill.object_id].sort()
    );

    // 对象字段零改动（D3：提醒不自动改对象）。
    for (const objectId of [todo.object_id, bill.object_id]) {
      const stored = await harness.http.getObject(objectId);
      assert.equal(stored?.payload.reminder_at, objectId === todo.object_id ? todo.payload.reminder_at : undefined);
      assert.equal(stored?.updated_at, '2026-11-01T00:00:00.000Z');
    }
  } finally {
    await harness.close();
  }
});

test('http repository: ack swallows nothing — second pass logs nothing new', async () => {
  const harness = await startHarness();
  try {
    const event = makeObj(SPEC_URNS.EVENT, {
      title: '聚餐',
      status: 'scheduled',
      start_at: ISO('2026-12-25T19:00:00+08:00'),
      reminder_at: ISO('2026-12-25T09:30:00+08:00'),
    });
    await harness.http.putObject(event);

    const firstPass = await runDueReminderPass({ repository: harness.http, now: NOW, tzOffsetMinutes: USER_TZ_OFFSET });
    assert.equal(firstPass.reminders.length, 1);
    assert.equal(firstPass.logged, 1);
    assert.equal(firstPass.acked, true);
    assert.ok(firstPass.toast);
    assert.equal(firstPass.toast!.lines[0]!.text, '提醒：日程「聚餐」已到提醒时间（已过 30 分钟）');

    const secondPass = await runDueReminderPass({ repository: harness.http, now: NOW, tzOffsetMinutes: USER_TZ_OFFSET });
    assert.deepEqual(secondPass.reminders, []);
    assert.equal(secondPass.toast, null);
    assert.equal(secondPass.logged, 0);
    assert.equal((await harness.http.listActivityLogs()).length, 1);
  } finally {
    await harness.close();
  }
});

/* -------------------------------------------------------------------------- */
/* fallback path (IndexedDB escape hatch: no server method)                      */
/* -------------------------------------------------------------------------- */

test('loadDueReminders falls back to the pure kernel without a server method', async () => {
  const objects = [
    makeObj(SPEC_URNS.NOTE, {
      title: '回看笔记',
      status: 'draft',
      reminder_at: ISO('2026-12-25T08:00:00+08:00'),
    }),
  ];
  const stub = stubRepository({ objects });
  const result = await loadDueReminders(stub.repository, { now: NOW });
  assert.equal(result.reminders.length, 1);
  assert.deepEqual(result.seen, {});
  // 与纯函数结果一致（同一 now / 时区）。
  assert.deepEqual(
    result.reminders,
    collectDueReminders({
      now: NOW,
      objects,
      seen: {},
      options: { tzOffsetMinutes: -NOW.getTimezoneOffset() },
    })
  );
});

test('runDueReminderPass writes logs then acks through the repository', async () => {
  const objects = [
    makeObj(SPEC_URNS.IDEA, {
      title: '记一个点子',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    }),
  ];
  const stub = stubRepository({ objects });
  const result = await runDueReminderPass({ repository: stub.repository, now: NOW });
  assert.equal(result.logged, 1);
  assert.equal(result.acked, true);
  assert.equal(stub.logs.length, 1);
  assert.equal(stub.logs[0]!.scope, 'due_reminder');
  assert.deepEqual(stub.ackCalls, [
    [{ object_id: objects[0]!.object_id, reminder_at: ISO('2026-12-25T09:00:00+08:00') }],
  ]);
});

test('mirror the seen map locally when the repository can only ack via meta', async () => {
  const objects = [
    makeObj(SPEC_URNS.CLIP, {
      title: '待读剪藏',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    }),
  ];
  const stub = stubRepository({ objects, seen: { obj_other: 'kept' } });
  // 去掉 server 方法，强制走 meta 镜像分支。
  delete (stub.repository as { ackDueReminders?: unknown }).ackDueReminders;
  const result = await runDueReminderPass({ repository: stub.repository, now: NOW, ackLocally: true });
  assert.equal(result.acked, true);
  assert.deepEqual(stub.meta.get(REMINDER_SEEN_META_KEY), {
    obj_other: 'kept',
    [objects[0]!.object_id]: ISO('2026-12-25T09:00:00+08:00'),
  });
});

test('a failing ack keeps the reminder pending (it re-rings next pass)', async () => {
  const objects = [
    makeObj(SPEC_URNS.TASK, {
      title: '调研',
      status: 'queued',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    }),
  ];
  const stub = stubRepository({ objects, failAck: true });
  const result = await runDueReminderPass({ repository: stub.repository, now: NOW });
  assert.equal(result.reminders.length, 1);
  assert.equal(result.acked, false);
  assert.ok(result.toast);

  const retry = stubRepository({ objects });
  assert.equal((await runDueReminderPass({ repository: retry.repository, now: NOW })).reminders.length, 1);
});

test('an activity-log failure does not block the toast or the ack', async () => {
  const objects = [
    makeObj(SPEC_URNS.CONTACT, {
      title: '张三',
      status: 'active',
      reminder_at: ISO('2026-12-25T09:00:00+08:00'),
    }),
  ];
  const stub = stubRepository({ objects });
  const broken = {
    ...stub.repository,
    putActivityLog: async () => {
      throw new Error('timeline down');
    },
  } as unknown as AppRepository;
  const result = await runDueReminderPass({ repository: broken, now: NOW });
  assert.equal(result.logged, 0);
  assert.equal(result.acked, true);
  assert.ok(result.toast);
});

test('nothing due → no logs, no ack, no toast', async () => {
  const stub = stubRepository({ objects: [] });
  const result = await runDueReminderPass({ repository: stub.repository, now: NOW });
  assert.deepEqual(result, { reminders: [], toast: null, logged: 0, acked: true });
  assert.deepEqual(stub.logs, []);
  assert.deepEqual(stub.ackCalls, []);
});
