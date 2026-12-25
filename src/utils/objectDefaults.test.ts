import assert from 'node:assert/strict';
import test from 'node:test';
import { SPEC_URNS } from '@shiguang/core';
import { applySpecCreationDefaults } from './objectDefaults';

test('applySpecCreationDefaults 为 todo 补齐全部 schema 字段（可空字段显式 null）', () => {
  const payload = applySpecCreationDefaults(SPEC_URNS.TODO, { title: 'OpenAI' });
  assert.equal(payload.status, 'open');
  assert.equal(payload.priority, 'normal');
  for (const key of [
    'started_at',
    'due_at',
    'reminder_at',
    'completed_at',
    'cancelled_at',
    'recurrence',
    'location',
  ]) {
    assert.equal(key in payload, true, `${key} 应出现在 payload 中`);
    assert.equal(payload[key], null, `${key} 应为 null`);
  }
  assert.deepEqual(payload.subtasks, []);
  assert.equal(payload.notes, '');
});

test('applySpecCreationDefaults 为 bill 补齐默认值与可空字段', () => {
  const payload = applySpecCreationDefaults(SPEC_URNS.BILL, {
    title: 'OpenAI 会员',
    amount: 145.005,
  });
  assert.equal(payload.amount, 145.01);
  assert.equal(payload.currency, 'CNY');
  assert.equal(payload.billing_cycle, 'one_time');
  assert.equal(payload.status, 'unpaid');
  assert.equal(payload.next_due_at, null);
  assert.equal(payload.reminder_at, null);
  assert.equal(payload.category, '');
  assert.equal(payload.account, '');
  assert.equal(payload.auto_renew, false);
  assert.equal(payload.notes, '');
});

test('applySpecCreationDefaults 保留 AI 已给出的值（含显式 null）', () => {
  const payload = applySpecCreationDefaults(SPEC_URNS.BILL, {
    title: 'iCloud',
    amount: 68,
    currency: 'USD',
    billing_cycle: 'monthly',
    status: 'paid',
    next_due_at: '2027-01-20',
    reminder_at: null,
    auto_renew: true,
  });
  assert.equal(payload.currency, 'USD');
  assert.equal(payload.billing_cycle, 'monthly');
  assert.equal(payload.status, 'paid');
  assert.equal(payload.next_due_at, '2027-01-20');
  assert.equal(payload.reminder_at, null);
  assert.equal(payload.auto_renew, true);

  const todo = applySpecCreationDefaults(SPEC_URNS.TODO, {
    title: '提交周报',
    status: 'done',
    priority: 'high',
    due_at: '2026-12-31T18:00:00+08:00',
  });
  assert.equal(todo.status, 'done');
  assert.equal(todo.priority, 'high');
  assert.equal(todo.due_at, '2026-12-31T18:00:00+08:00');
});

test('applySpecCreationDefaults 为 media / idea / task / clip 补齐可选字段', () => {
  const media = applySpecCreationDefaults(SPEC_URNS.MEDIA, { title: '白板' });
  assert.equal(media.media_kind, 'photo');
  assert.equal(media.caption, '');
  assert.deepEqual(media.media_refs, []);
  assert.equal(media.captured_at, null);
  assert.equal(media.duration_s, null);

  const idea = applySpecCreationDefaults(SPEC_URNS.IDEA, { title: '灵感', body: '原话' });
  assert.equal(idea.maturity, 'spark');
  assert.deepEqual(idea.linked_object_ids, []);
  assert.equal(idea.source_trigger, null);

  const task = applySpecCreationDefaults(SPEC_URNS.TASK, { title: '跑一下' });
  assert.equal(task.state, 'queued');
  assert.equal(task.permission_scope, 'local_read');
  assert.deepEqual(task.artifacts, []);
  assert.deepEqual(task.logs, []);
  assert.equal(task.estimate_minutes, null);

  const clip = applySpecCreationDefaults(SPEC_URNS.CLIP, {
    title: '文章',
    source_url: 'https://example.com',
  });
  assert.equal(clip.snapshot_md, '');
  assert.equal(clip.site_name, '');
  assert.deepEqual(clip.highlights, []);
  assert.equal(clip.reading_progress, null);
});

test('applySpecCreationDefaults 不动未知 / 自定义 spec（forward-compatibility）', () => {
  const custom = { title: '抹茶拿铁', steps: ['摇匀'] };
  assert.deepEqual(
    applySpecCreationDefaults('urn:shiguang:object:custom:recipe:1', custom),
    custom
  );
  assert.deepEqual(applySpecCreationDefaults('urn:community:object:recipe:9', custom), custom);
});

test('applySpecCreationDefaults 不修改入参对象', () => {
  const input = { title: 'OpenAI' };
  applySpecCreationDefaults(SPEC_URNS.TODO, input);
  assert.deepEqual(input, { title: 'OpenAI' });
});
