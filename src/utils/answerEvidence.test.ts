import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnswerEvidenceRows } from './answerEvidence';

test('buildAnswerEvidenceRows：值从 payload 取，「字段名: 值」格式，≤40 字截断', () => {
  const payload = {
    due_at: '2026-12-28',
    amount: 20,
    status: 'unpaid',
    notes: '一'.repeat(60),
  };
  const rows = buildAnswerEvidenceRows(['due_at', 'amount', 'status', 'notes'], payload);
  assert.deepEqual(
    rows.map((r) => r.field),
    ['due_at', 'amount', 'status', 'notes']
  );
  assert.equal(rows[0]!.value, '2026-12-28');
  assert.equal(rows[1]!.value, '20');
  assert.equal(rows[2]!.value, 'unpaid');
  assert.equal(rows[3]!.value.length, 40);
  assert.ok(rows[3]!.value.endsWith('…'));
});

test('buildAnswerEvidenceRows：payload 缺字段 / 空值 → 只列字段名，不编造值', () => {
  const rows = buildAnswerEvidenceRows(['due_at', 'missing_field'], { due_at: null });
  assert.equal(rows[0]!.value, '');
  assert.equal(rows[1]!.field, 'missing_field');
  assert.equal(rows[1]!.value, '');
  // payload 为 null（对象已删除 / 不在列表）时同样只列字段名。
  assert.deepEqual(buildAnswerEvidenceRows(['title'], null), [{ field: 'title', value: '' }]);
});

test('buildAnswerEvidenceRows：去空白、去重、字段名截断；复杂值压平为 JSON', () => {
  const rows = buildAnswerEvidenceRows(
    ['  due_at  ', 'due_at', `${'k'.repeat(60)}`, 'subtasks'],
    { due_at: '2026-12-28', subtasks: [{ id: 'a', text: 'b' }] }
  );
  assert.deepEqual(
    rows.map((r) => r.field),
    ['due_at', 'k'.repeat(40), 'subtasks']
  );
  assert.equal(rows[0]!.value, '2026-12-28');
  assert.equal(rows[2]!.value, '[ { "id": "a", "text": "b" } ]');
  assert.equal(rows.length, 3);
});
