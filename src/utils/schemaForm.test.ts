import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS } from '@shiguang/core';
import { buildSchemaFormModel } from './schemaForm';

test('bill reminder_at is edited as datetime (not date) so the clock time survives', () => {
  const model = buildSchemaFormModel(SPEC_URNS.BILL);
  const reminder = model.fields.find((f) => f.key === 'reminder_at');
  const due = model.fields.find((f) => f.key === 'due_at');
  assert.ok(reminder, 'bill reminder_at field exists');
  assert.equal(reminder!.kind, 'datetime');
  assert.equal(reminder!.label, '到期/续费提醒');
  // 扣款日仍然是无时区的日期选择器
  assert.equal(due!.kind, 'date');
  assert.equal(due!.label, '下次扣款日');
});

test('todo reminder_at / due_at use datetime while plain date format fields stay date', () => {
  const todo = buildSchemaFormModel(SPEC_URNS.TODO);
  const kinds = Object.fromEntries(todo.fields.map((f) => [f.key, f.kind]));
  assert.equal(kinds.reminder_at, 'datetime');
  assert.equal(kinds.due_at, 'datetime');
  assert.equal(kinds.started_at, 'datetime');
  const idea = buildSchemaFormModel(SPEC_URNS.IDEA);
  assert.equal(idea.fields.find((f) => f.key === 'reminder_at')?.kind, 'datetime');
});

test('event / contact fields map to datetime / date / enum labels', () => {
  const event = buildSchemaFormModel(SPEC_URNS.EVENT);
  const eventKinds = Object.fromEntries(event.fields.map((f) => [f.key, f.kind]));
  assert.equal(eventKinds.start_at, 'datetime');
  assert.equal(eventKinds.end_at, 'datetime');
  assert.equal(eventKinds.reminder_at, 'datetime');
  assert.equal(eventKinds.status, 'enum');
  assert.ok(event.fields.find((f) => f.key === 'status')?.enumOptions?.some((o) => o.value === 'scheduled' && o.label === '已安排'));

  const contact = buildSchemaFormModel(SPEC_URNS.CONTACT);
  const contactKinds = Object.fromEntries(contact.fields.map((f) => [f.key, f.kind]));
  assert.equal(contactKinds.birthday, 'date');
  assert.equal(contactKinds.reminder_at, 'datetime');
  assert.equal(contactKinds.anniversaries, 'json');
  assert.ok(contact.fields.find((f) => f.key === 'status')?.enumOptions?.some((o) => o.value === 'active' && o.label === '活跃'));
});
