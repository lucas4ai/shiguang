import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultPrefs,
  loadColumnPrefs,
  moveColumn,
  normalizeColumnOrder,
  orderObjectTableColumns,
  type ObjectTableColumn,
} from './ObjectTable';

const taskColumns: ObjectTableColumn[] = [
  { key: 'status', label: '状态', render: () => null },
  { key: 'title', label: '标题', render: () => null },
  { key: 'permission', label: '权限', render: () => null },
  { key: 'artifacts', label: '产物', render: () => null },
  { key: 'logs', label: '日志', secondary: true, render: () => null },
  { key: 'updated', label: '更新时间', render: () => null },
];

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

test('defaultPrefs and normalizeColumnOrder keep primary first', () => {
  const prefs = defaultPrefs(taskColumns);
  assert.deepEqual(prefs.order, [
    'title',
    'status',
    'permission',
    'artifacts',
    'logs',
    'updated',
  ]);
  assert.deepEqual(prefs.hidden, ['logs']);

  assert.deepEqual(
    normalizeColumnOrder(taskColumns, [
      'status',
      'title',
      'permission',
      'artifacts',
      'logs',
      'updated',
    ]),
    ['title', 'status', 'permission', 'artifacts', 'logs', 'updated']
  );

  const noPrimary: ObjectTableColumn[] = [
    { key: 'a', label: 'A', render: () => null },
    { key: 'b', label: 'B', render: () => null },
  ];
  assert.deepEqual(normalizeColumnOrder(noPrimary, ['b', 'a']), ['b', 'a']);
});

test('loadColumnPrefs normalizes legacy stored order with primary not first', () => {
  const stored = new Map<string, string>([
    [
      'shiguang_columns_task',
      JSON.stringify({
        order: ['status', 'title', 'permission', 'artifacts', 'logs', 'updated'],
        hidden: ['logs'],
      }),
    ],
  ]);
  const g = globalThis as unknown as {
    window?: { localStorage: { getItem: (key: string) => string | null } };
  };
  const previous = g.window;
  g.window = { localStorage: { getItem: (key) => stored.get(key) ?? null } };
  try {
    const prefs = loadColumnPrefs('shiguang_columns_task', taskColumns);
    assert.deepEqual(prefs.order, [
      'title',
      'status',
      'permission',
      'artifacts',
      'logs',
      'updated',
    ]);
    assert.deepEqual(prefs.hidden, ['logs']);
  } finally {
    if (previous === undefined) delete g.window;
    else g.window = previous;
  }
});

test('moveColumn keeps primary fixed and moves other columns within bounds', () => {
  const order = defaultPrefs(taskColumns).order;
  assert.equal(moveColumn(taskColumns, order, 'title', -1), null);
  assert.equal(moveColumn(taskColumns, order, 'title', 1), null);
  assert.equal(moveColumn(taskColumns, order, 'status', -1), null);
  assert.equal(moveColumn(taskColumns, order, 'updated', 1), null);
  assert.deepEqual(moveColumn(taskColumns, order, 'status', 1), [
    'title',
    'permission',
    'status',
    'artifacts',
    'logs',
    'updated',
  ]);
  assert.deepEqual(moveColumn(taskColumns, order, 'permission', -1), [
    'title',
    'permission',
    'status',
    'artifacts',
    'logs',
    'updated',
  ]);
  assert.deepEqual(moveColumn(taskColumns, order, 'updated', -1), [
    'title',
    'status',
    'permission',
    'artifacts',
    'updated',
    'logs',
  ]);
  assert.deepEqual(moveColumn(taskColumns, order, 'logs', -1), [
    'title',
    'status',
    'permission',
    'logs',
    'artifacts',
    'updated',
  ]);
});

test('moveColumn respects bounds without a primary column', () => {
  const cols: ObjectTableColumn[] = [
    { key: 'a', label: 'A', render: () => null },
    { key: 'b', label: 'B', render: () => null },
    { key: 'c', label: 'C', render: () => null },
  ];
  assert.equal(moveColumn(cols, ['a', 'b', 'c'], 'a', -1), null);
  assert.equal(moveColumn(cols, ['a', 'b', 'c'], 'c', 1), null);
  assert.deepEqual(moveColumn(cols, ['a', 'b', 'c'], 'a', 1), ['b', 'a', 'c']);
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
