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
  assert.equal(payload.due_at, null);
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
    due_at: '2027-01-20',
    reminder_at: null,
    auto_renew: true,
  });
  assert.equal(payload.currency, 'USD');
  assert.equal(payload.billing_cycle, 'monthly');
  assert.equal(payload.status, 'paid');
  assert.equal(payload.due_at, '2027-01-20');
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

  const idea = applySpecCreationDefaults(SPEC_URNS.IDEA, { title: '灵感', content: '原话' });
  assert.equal(idea.status, 'spark');
  assert.equal(idea.trigger_context, '');
  assert.equal(idea.pinned_at, null);

  const task = applySpecCreationDefaults(SPEC_URNS.TASK, { title: '跑一下' });
  assert.equal(task.status, 'queued');
  assert.equal(task.permission_scope, 'local_read');
  assert.deepEqual(task.artifacts, []);
  assert.deepEqual(task.logs, []);
  assert.equal(task.estimate_minutes, null);

  const clip = applySpecCreationDefaults(SPEC_URNS.CLIP, {
    title: '文章',
    source_url: 'https://example.com',
  });
  assert.equal(clip.content, '');
  assert.equal(clip.site_name, '');
  assert.deepEqual(clip.key_points, []);
  assert.equal(clip.progress, null);
});

test('applySpecCreationDefaults 为 event / contact 补齐默认值与可空字段', () => {
  const event = applySpecCreationDefaults(SPEC_URNS.EVENT, {
    title: '开会',
    start_at: '2027-01-20T15:00:00+08:00',
  });
  assert.equal(event.status, 'scheduled');
  assert.equal(event.priority, 'normal');
  assert.equal(event.all_day, false);
  assert.equal(event.content, '');
  for (const key of ['end_at', 'location', 'reminder_at', 'recurrence', 'captured_at', 'reviewed_at']) {
    assert.equal(key in event, true, `${key} 应出现`);
    assert.equal(event[key], null, `${key} 应为 null`);
  }
  assert.deepEqual(event.key_points, []);
  assert.deepEqual(event.media_refs, []);
  // 保留 AI 已给值
  const customEvent = applySpecCreationDefaults(SPEC_URNS.EVENT, {
    title: '体检',
    start_at: '2027-02-01T00:00:00+08:00',
    all_day: true,
    status: 'done',
    priority: 'high',
  });
  assert.equal(customEvent.all_day, true);
  assert.equal(customEvent.status, 'done');
  assert.equal(customEvent.priority, 'high');

  const contact = applySpecCreationDefaults(SPEC_URNS.CONTACT, { title: '张三' });
  assert.equal(contact.status, 'active');
  assert.equal(contact.summary, '');
  assert.equal(contact.content, '');
  assert.equal(contact.category, '');
  for (const key of ['phone', 'email', 'organization', 'location', 'birthday', 'reminder_at']) {
    assert.equal(key in contact, true, `${key} 应出现`);
    assert.equal(contact[key], null, `${key} 应为 null`);
  }
  assert.deepEqual(contact.anniversaries, []);
  assert.deepEqual(contact.media_refs, []);
  assert.deepEqual(contact.key_points, []);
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

test('applySpecCreationDefaults 只产出 schema 已声明字段（配合 cropPayloadToSpec 不误裁默认值）', async () => {
  const { getSpec } = await import('@shiguang/core');
  for (const urn of Object.values(SPEC_URNS)) {
    const filled = applySpecCreationDefaults(urn, { title: 'x' });
    const declared = new Set(Object.keys(getSpec(urn)?.payload_schema.properties ?? {}));
    const outside = Object.keys(filled).filter((key) => !declared.has(key));
    assert.deepEqual(outside, [], `${urn} 默认值出现了 schema 外字段：${outside.join('、')}`);
  }
});
