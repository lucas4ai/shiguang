import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { buildObjectFieldConfig } from './objectFieldConfig';
import {
  buildObjectFilterFields,
  objectFilterValue,
  todoOverdueState,
} from './objectFilterFields';

function makeObj(
  specUrn: string,
  payload: Record<string, unknown>,
  tags: string[] = []
): ShiguangObject {
  return {
    object_id: 'o1',
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: 'x',
    created_at: '2026-12-01T00:00:00+08:00',
    updated_at: '2026-12-01T00:00:00+08:00',
  } as ShiguangObject;
}

test('buildObjectFilterFields derives from data-level field config (labels/order/visibility)', () => {
  const config = buildObjectFieldConfig(SPEC_URNS.TODO, null);
  // 改显示名 + 隐藏 priority，筛选字段应跟随配置。
  config.priority = { ...config.priority!, visible: false };
  config.due_at = { ...config.due_at!, label: '截止日' };
  const fields = buildObjectFilterFields(
    SPEC_URNS.TODO,
    config,
    [makeObj(SPEC_URNS.TODO, { title: 'x', status: 'open' }, ['工作'])]
  );
  const labels = fields.map((field) => field.label);
  assert.ok(!labels.includes('优先级'), '隐藏字段不出现在筛选里');
  assert.ok(fields.some((field) => field.key === 'due_at' && field.label === '截止日'));
  assert.ok(fields.some((field) => field.key === 'tags' && field.type === 'tags'));
  assert.ok(fields.some((field) => field.key === 'overdue' && field.label === '已逾期'));
  assert.ok(fields.find((field) => field.key === 'overdue')!.options.length >= 2);
  // 状态筛选含「未完成 active」聚合项。
  assert.ok(fields.find((field) => field.key === 'status')!.options.some((opt) => opt.value === 'active'));
});

test('derived fields map to real data values (todo overdue / bill status / clip review / task state)', () => {
  const now = new Date('2026-12-29T10:00:00+08:00');
  const overdueTodo = makeObj(SPEC_URNS.TODO, {
    title: 't',
    status: 'open',
    due_at: '2026-12-20T09:00:00+08:00',
  });
  assert.equal(todoOverdueState(overdueTodo, now), 'overdue');
  assert.equal(objectFilterValue(SPEC_URNS.TODO, overdueTodo, 'overdue', now), 'overdue');
  assert.equal(
    objectFilterValue(SPEC_URNS.TODO, makeObj(SPEC_URNS.TODO, { title: 't', status: 'open', due_at: null }), 'overdue', now),
    'none'
  );

  const overdueBill = makeObj(SPEC_URNS.BILL, { title: 'b', status: 'unpaid', due_at: '2026-12-01' });
  assert.equal(objectFilterValue(SPEC_URNS.BILL, overdueBill, 'status', now), 'overdue');

  const reviewedClip = makeObj(SPEC_URNS.CLIP, { title: 'c', reviewed_at: '2026-12-01T00:00:00+08:00' });
  assert.equal(objectFilterValue(SPEC_URNS.CLIP, reviewedClip, 'review', now), 'reviewed');
  assert.equal(objectFilterValue(SPEC_URNS.CLIP, makeObj(SPEC_URNS.CLIP, { title: 'c' }), 'review', now), 'unreviewed');

  const task = makeObj(SPEC_URNS.TASK, { title: 'k', status: 'running', permission_scope: 'confirm' });
  assert.equal(objectFilterValue(SPEC_URNS.TASK, task, 'state', now), 'running');
  assert.equal(objectFilterValue(SPEC_URNS.TASK, task, 'permission', now), 'confirm');
});

test('task filter exposes state (not a duplicate status) + derived permission', () => {
  const config = buildObjectFieldConfig(SPEC_URNS.TASK, null);
  const fields = buildObjectFilterFields(SPEC_URNS.TASK, config, []);
  assert.ok(fields.some((field) => field.key === 'state' && field.type === 'enum'));
  assert.ok(!fields.some((field) => field.key === 'status'), '不同时出现 status/state 两个同义字段');
  assert.ok(fields.some((field) => field.key === 'permission' && field.type === 'enum'));
});

test('filter field list has no field absent from config (no ghost fields)', () => {
  const config = buildObjectFieldConfig(SPEC_URNS.NOTE, null);
  const fields = buildObjectFilterFields(SPEC_URNS.NOTE, config, []);
  const allowed = new Set(Object.keys(config));
  const derived = new Set<string>(['tags']); // 信封标签字段（所有列表都有标签列）
  for (const field of fields) {
    assert.ok(allowed.has(field.key) || derived.has(field.key), `unexpected field ${field.key}`);
  }
});
