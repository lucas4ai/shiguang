import test from 'node:test';
import assert from 'node:assert/strict';
import { orderObjectTableColumns, type ObjectTableColumn } from './ObjectTable';

test('orderObjectTableColumns moves 标题/名称/姓名 first and keeps custom primary first', () => {
  const cols: ObjectTableColumn[] = [
    { label: '状态', render: () => null },
    { label: '标题', render: () => null },
    { label: '截止', render: () => null },
  ];
  assert.deepEqual(orderObjectTableColumns(cols).map((c) => c.label), ['标题', '状态', '截止']);
  const custom: ObjectTableColumn[] = [
    { label: '状态', render: () => null },
    { label: '名称', render: () => null },
  ];
  assert.deepEqual(orderObjectTableColumns(custom).map((c) => c.label), ['名称', '状态']);
});

test('ObjectCheckbox is the single checkbox (no legacy sg-todo-check in table)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('./ObjectTable.tsx', import.meta.url), 'utf8');
  assert.ok(src.includes("from './ObjectCheckbox'"), 'ObjectTable reuses ObjectCheckbox for column config');
  assert.ok(!src.includes('sg-todo-check'));
  const todo = readFileSync(new URL('../../features/TodoView.tsx', import.meta.url), 'utf8');
  assert.ok(todo.includes('<ObjectCheckbox'));
  assert.ok(!todo.includes('sg-todo-check'));
  const sub = readFileSync(new URL('../todo/SubtaskList.tsx', import.meta.url), 'utf8');
  assert.ok(sub.includes('<ObjectCheckbox'));
});
