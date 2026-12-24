import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS } from '@shiguang/core';
import { buildSchemaFormModel } from './schemaForm';

test('bill reminder_at is edited as datetime (not date) so the clock time survives', () => {
  const model = buildSchemaFormModel(SPEC_URNS.BILL);
  const reminder = model.fields.find((f) => f.key === 'reminder_at');
  const due = model.fields.find((f) => f.key === 'next_due_at');
  assert.ok(reminder, 'bill reminder_at field exists');
  assert.equal(reminder!.kind, 'datetime');
  assert.equal(reminder!.label, '提醒时间');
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
