import test from 'node:test';
import assert from 'node:assert/strict';
import { routeCapture, type RouteTarget } from './capture-router';
import type { ShiguangObject } from './types';

function makeObj(overrides: Partial<ShiguangObject>): ShiguangObject {
  return {
    object_id: 'obj_x',
    spec_urn: 'urn:shiguang:object:todo:1',
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '' },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const TODO = makeObj({
  object_id: 'obj_todo_01',
  tags: ['同步内核', '协议文档'],
  payload: {
    title: '补齐 OpLog 快照压缩与同步协议说明',
    notes: '结合周四架构评审白板图，先完成本地 object_snapshots 检查点策略，再整理 WebDAV 加密增量包结构。',
  },
});

const NOTE = makeObj({
  object_id: 'obj_note_01',
  spec_urn: 'urn:shiguang:object:note:1',
  tags: ['设计原则'],
  payload: {
    title: '拾光 PC 工作台界面秩序与留白笔记',
    summary: '以单层 hairline 边框和安静的灰阶行内元数据取代喧闹的卡片嵌套与彩色胶囊标签。',
  },
});

test('A clearly related input routes to append on the best candidate', () => {
  const route = routeCapture({ text: '明天提醒我交 WebDAV 加密增量包的文档' }, [TODO, NOTE]);
  assert.equal(route.decision, 'append');
  assert.equal(route.candidates[0].object_id, 'obj_todo_01');
});

test('An unrelated input stays a new object', () => {
  const route = routeCapture({ text: '今天下午去咖啡馆买杯咖啡' }, [TODO, NOTE]);
  assert.equal(route.decision, 'new');
  assert.equal(route.candidates.length, 0);
});

test('A loosely related input asks the user to confirm', () => {
  const route = routeCapture({ text: '那个同步协议的事情最近怎么样' }, [TODO, NOTE]);
  assert.equal(route.decision, 'confirm');
  assert.ok(route.candidates.length > 0);
});

test('Semantic similarity appends even when lexical overlap is thin', () => {
  const input = { text: '下午和负责人碰一下那个同步协议的方案', embedding: [0.9, 0.1] };
  const targets: RouteTarget[] = [
    { ...TODO, embedding: [0.85, 0.15] },
    { ...NOTE, embedding: [0.05, 0.95] },
  ];
  const route = routeCapture(input, [TODO, NOTE], { targets });
  assert.equal(route.decision, 'append');
  assert.equal(route.candidates[0].object_id, 'obj_todo_01');
});

test('Deleted objects are never routed into', () => {
  const deleted = { ...TODO, deleted_at: '2026-01-02T00:00:00.000Z' };
  const route = routeCapture({ text: 'WebDAV 加密增量包' }, [deleted]);
  assert.equal(route.decision, 'new');
  assert.equal(route.candidates.length, 0);
});
