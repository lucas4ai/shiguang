import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '../../packages/core/src/index';
import { createApp } from '../ai/app';
import { ServerRepository } from './engine';
import { PersistentStore } from './store';

/**
 * `/api/repo/reminders/*` HTTP contract (ADR-015 §3): read-only due query,
 * idempotent ack, and the two 400 shapes. Real Express app + real JSON store.
 */

const ISO = (local: string) => new Date(local).toISOString();
const NOW_ISO = ISO('2026-12-25T10:00:00+08:00');
/** 用户本地时区偏移（+08:00 → 480）：bill due_at 的本地日界由它决定，UTC 服务器上也一致。 */
const USER_TZ_OFFSET = 480;

const dirs: string[] = [];

interface TestServer {
  base: string;
  repo: ServerRepository;
  close: () => Promise<void>;
}

async function start(): Promise<TestServer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-reminders-'));
  dirs.push(dir);
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
  const server = http.createServer(createApp({ repository: repo }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    base: `http://127.0.0.1:${addr.port}`,
    repo,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
}

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

async function call(
  base: string,
  method: string,
  route: string,
  body?: unknown
): Promise<{ status: number; data: any }> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${base}${route}`, init);
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

function todoObject(id: string, reminderAt: string): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.2.1',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: `待办 ${id}`, status: 'open', reminder_at: reminderAt },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
}

function billObject(id: string, dueAt: string): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.BILL,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: `账单 ${id}`,
      amount: 99.5,
      status: 'unpaid',
      due_at: dueAt,
      billing_cycle: 'one_time',
      category: '其他',
      account: '现金',
      currency: 'CNY',
    },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
}

const dueRoute = (now: string = NOW_ISO) =>
  `/api/repo/reminders/due?now=${encodeURIComponent(now)}&tz_offset_minutes=${USER_TZ_OFFSET}`;

test('GET /reminders/due is read-only and reports every due reminder', async () => {
  const srv = await start();
  try {
    await call(srv.base, 'POST', '/api/repo/objects', todoObject('obj_todo', ISO('2026-12-25T09:00:00+08:00')));
    await call(srv.base, 'POST', '/api/repo/objects', billObject('obj_bill', '2026-12-25'));
    await call(srv.base, 'POST', '/api/repo/objects', todoObject('obj_future', ISO('2026-12-25T18:00:00+08:00')));

    const first = await call(srv.base, 'GET', dueRoute());
    assert.equal(first.status, 200);
    assert.equal(first.data.reminders.length, 2);
    assert.deepEqual(first.data.seen, {});
    assert.deepEqual(
      first.data.reminders.map((r: { object_id: string }) => r.object_id).sort(),
      ['obj_bill', 'obj_todo']
    );
    const kinds = first.data.reminders.map((r: { kind: string }) => r.kind).sort();
    assert.deepEqual(kinds, ['due_at', 'reminder_at']);
    assert.ok(first.data.reminders.every((r: { minutesLate: number }) => r.minutesLate >= 0));

    // 只读：再查一次结果一致，且没有写 anything（seen 仍为空、对象未改、无日志）。
    const second = await call(srv.base, 'GET', dueRoute());
    assert.deepEqual(second.data, first.data);
    assert.deepEqual(await call(srv.base, 'GET', '/api/repo/activity-logs'), { status: 200, data: [] });
    const stored = await call(srv.base, 'GET', '/api/repo/objects/obj_todo');
    assert.equal(stored.data.payload.reminder_at, ISO('2026-12-25T09:00:00+08:00'));
    assert.equal(stored.data.updated_at, '2026-12-01T00:00:00.000Z');
    assert.deepEqual(await call(srv.base, 'GET', '/api/repo/meta/reminder_seen_v1'), {
      status: 200,
      data: { value: null },
    });
  } finally {
    await srv.close();
  }
});

test('POST /reminders/ack is idempotent: the same query is empty afterwards', async () => {
  const srv = await start();
  try {
    await call(srv.base, 'POST', '/api/repo/objects', todoObject('obj_todo', ISO('2026-12-25T09:00:00+08:00')));
    const due = await call(srv.base, 'GET', dueRoute());
    const items = due.data.reminders.map((r: { object_id: string; reminder_at: string }) => ({
      object_id: r.object_id,
      reminder_at: r.reminder_at,
    }));

    // `now` 随 ack 一起上送（客户端弹 toast 的同一时刻），让服务端权威日志
    // 行的「已过 N 分钟」与客户端行逐字节一致。
    const ack = await call(srv.base, 'POST', '/api/repo/reminders/ack', { items, now: NOW_ISO });
    assert.equal(ack.status, 200);
    assert.deepEqual(ack.data, { ok: true });

    const after = await call(srv.base, 'GET', dueRoute());
    assert.deepEqual(after.data.reminders, []);
    assert.deepEqual(after.data.seen, { obj_todo: ISO('2026-12-25T09:00:00+08:00') });
    assert.deepEqual(await call(srv.base, 'GET', '/api/repo/meta/reminder_seen_v1'), {
      status: 200,
      data: { value: { obj_todo: ISO('2026-12-25T09:00:00+08:00') } },
    });

    // ack 写一条 kind:'system' 的审计行，文案以「提醒：」开头。
    const logs = await call(srv.base, 'GET', '/api/repo/activity-logs');
    assert.equal(logs.data.length, 1);
    assert.equal(logs.data[0].kind, 'system');
    assert.equal(logs.data[0].actor_kind, 'system');
    assert.equal(logs.data[0].scope, 'due_reminder');
    assert.equal(logs.data[0].text, '提醒：待办「待办 obj_todo」已到提醒时间（已过 1 小时）');
    assert.deepEqual(logs.data[0].object_ids, ['obj_todo']);

    // 重复 ack 是幂等的：日志行 id 稳定，不会堆叠第二条。
    await call(srv.base, 'POST', '/api/repo/reminders/ack', { items, now: NOW_ISO });
    assert.equal((await call(srv.base, 'GET', '/api/repo/activity-logs')).data.length, 1);

    // 对象字段零改动（D3：提醒不改对象）。
    const stored = await call(srv.base, 'GET', '/api/repo/objects/obj_todo');
    assert.equal(stored.data.updated_at, '2026-12-01T00:00:00.000Z');
    assert.equal(stored.data.payload.status, 'open');
  } finally {
    await srv.close();
  }
});

test('POST /reminders/ack with an empty list is a no-op success', async () => {
  const srv = await start();
  try {
    const ack = await call(srv.base, 'POST', '/api/repo/reminders/ack', { items: [] });
    assert.equal(ack.status, 200);
    assert.deepEqual(ack.data, { ok: true });
    assert.deepEqual(await call(srv.base, 'GET', '/api/repo/activity-logs'), { status: 200, data: [] });
  } finally {
    await srv.close();
  }
});

test('reminder routes reject malformed input with 400 invalid_request', async () => {
  const srv = await start();
  try {
    const badNow = await call(srv.base, 'GET', dueRoute('not-a-date'));
    assert.equal(badNow.status, 400);
    assert.equal(badNow.data.code, 'invalid_request');

    const noBody = await call(srv.base, 'POST', '/api/repo/reminders/ack');
    assert.equal(noBody.status, 400);
    assert.equal(noBody.data.code, 'invalid_request');

    const notArray = await call(srv.base, 'POST', '/api/repo/reminders/ack', { items: 'nope' });
    assert.equal(notArray.status, 400);
    assert.equal(notArray.data.code, 'invalid_request');

    const badItem = await call(srv.base, 'POST', '/api/repo/reminders/ack', {
      items: [{ object_id: 'obj_1' }],
    });
    assert.equal(badItem.status, 400);
    assert.equal(badItem.data.code, 'invalid_request');

    const blankId = await call(srv.base, 'POST', '/api/repo/reminders/ack', {
      items: [{ object_id: '   ', reminder_at: ISO('2026-12-25T09:00:00+08:00') }],
    });
    assert.equal(blankId.status, 400);
    assert.equal(blankId.data.code, 'invalid_request');

    const notObject = await call(srv.base, 'POST', '/api/repo/reminders/ack', {
      items: ['nope'],
    });
    assert.equal(notObject.status, 400);
    assert.equal(notObject.data.code, 'invalid_request');

    const tooMany = await call(srv.base, 'POST', '/api/repo/reminders/ack', {
      items: Array.from({ length: 501 }, (_, i) => ({
        object_id: `obj_${i}`,
        reminder_at: ISO('2026-12-25T09:00:00+08:00'),
      })),
    });
    assert.equal(tooMany.status, 400);
    assert.equal(tooMany.data.code, 'invalid_request');

    // 非法入参零写入。
    assert.deepEqual(await call(srv.base, 'GET', '/api/repo/meta/reminder_seen_v1'), {
      status: 200,
      data: { value: null },
    });
    assert.deepEqual(await call(srv.base, 'GET', '/api/repo/activity-logs'), { status: 200, data: [] });
  } finally {
    await srv.close();
  }
});

test('GET /reminders/due defaults to the server clock when now is omitted', async () => {
  const srv = await start();
  try {
    const past = ISO('2020-01-01T00:00:00+08:00');
    const future = ISO('2099-01-01T00:00:00+08:00');
    await call(srv.base, 'POST', '/api/repo/objects', todoObject('obj_past', past));
    await call(srv.base, 'POST', '/api/repo/objects', todoObject('obj_future', future));
    const res = await call(srv.base, 'GET', '/api/repo/reminders/due');
    assert.equal(res.status, 200);
    // 2020 的提醒远超 24h 静默窗口，2099 的还没到 —— 都不该响。
    assert.deepEqual(res.data.reminders, []);
  } finally {
    await srv.close();
  }
});
