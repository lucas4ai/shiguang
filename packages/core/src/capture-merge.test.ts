import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCaptureUpdateOps, SCHEMA_OWNED_FIELDS } from './capture-merge';
import type { ShiguangObject } from './types';

function makeTodo(overrides: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: 'obj_todo_01',
    spec_urn: 'urn:shiguang:object:todo:1',
    schema_version: '1.0.0',
    raw_entry_ids: ['raw_1'],
    tags: ['同步内核'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: '补齐 OpLog 快照压缩与同步协议说明',
      status: 'open',
      priority: 'normal',
      notes: '结合周四架构评审白板图',
      subtasks: [{ id: 's1', text: '定义检查点阈值', done: false }],
    },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const BASE_INPUT = {
  hlc: '0000000002000-00000-devB',
  deviceId: 'devB',
  createdAt: '2026-01-02T00:00:00.000Z',
  opIdPrefix: 'op_upd',
};

test('Append fills blank fields and unions list fields without touching user text', () => {
  const target = makeTodo();
  const result = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'append',
    incomingPayload: {
      title: '补齐 OpLog 快照压缩与同步协议说明',
      notes: 'AI 想改写的备注',
      subtasks: [{ id: 's2', text: '输出同步协议文档', done: false }],
      status: 'in_progress',
    },
    incomingTags: ['协议文档'],
  });

  assert.equal(result.object.payload.notes, '结合周四架构评审白板图');
  assert.equal((result.object.payload.subtasks as unknown[]).length, 2);
  assert.equal(result.object.payload.status, 'open');
  assert.deepEqual(result.object.tags, ['同步内核', '协议文档']);
  assert.equal(result.object.field_locks['payload.notes'], undefined);
});

test('Reparse updates a long title to the AI short title with LWW', () => {
  const target = makeTodo({
    payload: {
      title: '接下来的一周，我会好好学习英语，每天至少半个小时，20点时候提示我学习',
      status: 'open',
    },
  });
  const result = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'append',
    incomingPayload: {
      title: '英语学习',
      started_at: '2026-01-02T10:00:00+08:00',
      due_at: '2026-01-09T10:00:00+08:00',
      reminder_at: '2026-01-02T20:00:00+08:00',
    },
  });

  assert.equal(result.object.payload.title, '英语学习');
  assert.equal(result.object.payload.started_at, '2026-01-02T10:00:00+08:00');
  assert.equal(result.object.payload.due_at, '2026-01-09T10:00:00+08:00');
  assert.equal(result.object.payload.reminder_at, '2026-01-02T20:00:00+08:00');
});

test('A human-locked title is never overwritten by an AI reparse', () => {
  const target = makeTodo({
    field_locks: {
      'payload.title': {
        locked_by: 'human',
        hlc: '0000000001500-00000-devA',
        updated_at: '2026-01-01T00:10:00.000Z',
      },
    },
  });
  const result = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'append',
    incomingPayload: { title: 'AI 短标题' },
  });

  assert.equal(result.object.payload.title, '补齐 OpLog 快照压缩与同步协议说明');
  assert.ok(result.skippedFields.includes('title'));
});

test('Human-locked fields are skipped by an AI capture update', () => {
  const target = makeTodo({
    field_locks: {
      'payload.notes': {
        locked_by: 'human',
        hlc: '0000000001500-00000-devA',
        updated_at: '2026-01-01T00:10:00.000Z',
      },
    },
  });
  const result = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'supersede',
    incomingPayload: { notes: 'AI 想改写的备注', priority: 'high' },
  });

  assert.equal(result.object.payload.notes, '结合周四架构评审白板图');
  assert.equal(result.object.payload.priority, 'high');
  assert.ok(result.skippedFields.includes('notes'));
});

test('Supersede drops incoming nulls by default, but allowNullClear lets an object-scope update clear them', () => {
  const target = makeTodo({
    spec_urn: 'urn:shiguang:object:bill:1',
    payload: {
      title: 'OpenAI 会员订阅',
      amount: 145,
      auto_renew: true,
      reminder_at: '2027-12-25T09:00:00+08:00',
    },
  });

  // 默认（通用 capture 路径）：null 不落库，不会误删已有字段。
  const guarded = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'supersede',
    incomingPayload: { auto_renew: false, reminder_at: null },
  });
  assert.equal(guarded.object.payload.auto_renew, false);
  assert.equal(guarded.object.payload.reminder_at, '2027-12-25T09:00:00+08:00');

  // allowNullClear（object 作用域局部更新）：显式 null 清空已有非空字段并落 set op。
  const cleared = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'supersede',
    allowNullClear: true,
    incomingPayload: { auto_renew: false, reminder_at: null, notes: null },
  });
  assert.equal(cleared.object.payload.auto_renew, false);
  assert.equal(cleared.object.payload.reminder_at, null);
  assert.equal(cleared.object.payload.amount, 145);
  const reminderOp = cleared.ops.find((op) => op.path === 'payload.reminder_at');
  assert.ok(reminderOp);
  assert.equal(reminderOp?.op_type, 'set');
  assert.equal(reminderOp?.value_json, 'null');
  // target 本来没有 notes：null 不新建字段、不产生 op。
  assert.equal(cleared.ops.some((op) => op.path === 'payload.notes'), false);
  // 已为 null 的字段：no-op。
  const again = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target: cleared.object,
    action: 'supersede',
    allowNullClear: true,
    incomingPayload: { reminder_at: null },
  });
  assert.equal(again.ops.length, 0);
});

test('Schema-owned fields are never written by an AI update', () => {
  const target = makeTodo({
    spec_urn: 'urn:shiguang:object:note:1',
    payload: {
      title: '笔记',
      source_url: 'https://example.com/original',
      media_kind: 'photo',
      content: '正文',
    },
  });
  const result = buildCaptureUpdateOps({
    ...BASE_INPUT,
    target,
    action: 'supersede',
    incomingPayload: {
      source_url: 'https://evil.example.com',
      media_kind: 'audio',
      content: '新的正文',
    },
  });

  assert.equal(result.object.payload.source_url, 'https://example.com/original');
  assert.equal(result.object.payload.media_kind, 'photo');
  assert.equal(result.object.payload.content, '新的正文');
  assert.ok(result.skippedFields.includes('source_url'));
  assert.ok(SCHEMA_OWNED_FIELDS.has('media_kind'));
});
