import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SELECT_COLUMN_ID,
  SELECT_COLUMN_WIDTH,
  columnOrderWithSelection,
  compareTableValues,
  defaultColumnWidths,
  defaultPrefs,
  isColumnSortable,
  loadColumnPrefs,
  moveColumn,
  moveColumnTo,
  nextMultiSort,
  nextSortDirection,
  normalizeSortRules,
  normalizeColumnOrder,
  normalizeColumnWidths,
  orderObjectTableColumns,
  pruneRowSelection,
  resetColumnWidth,
  resizeColumnWidths,
  selectedRowsFrom,
  tableSortValue,
  visibilityFromPrefs,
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
  // Item 134：待办页改由 DataView 渲染（无自写勾选框）；单一 checkbox 组件不变量仍在
  const todo = readFileSync(new URL('../../features/todo/TodoView.tsx', import.meta.url), 'utf8');
  assert.ok(todo.includes('<ObjectPage'));
  assert.ok(!todo.includes('sg-todo-check'));
  const sub = readFileSync(new URL('../todo/SubtaskList.tsx', import.meta.url), 'utf8');
  assert.ok(sub.includes('<ObjectCheckbox'));
});

const sumWidths = (widths: Record<string, number>, keys?: string[]) =>
  (keys ?? Object.keys(widths)).reduce((acc, key) => acc + (widths[key] ?? 0), 0);

test('R12 defaultColumnWidths: 可见列恒和 100、主列 30 / 其余均分、selectable 缩到 96.8', () => {
  const widths = defaultColumnWidths(taskColumns, ['logs'], false);
  assert.deepEqual(Object.keys(widths), ['title', 'status', 'permission', 'artifacts', 'updated']);
  assert.equal(widths.title, 30);
  assert.ok(Math.abs(sumWidths(widths) - 100) < 0.011);
  for (const key of ['status', 'permission', 'artifacts', 'updated']) {
    assert.ok(Math.abs((widths[key] ?? 0) - 17.5) < 0.02, `${key} ≈ 17.5%`);
  }
  const withSelect = defaultColumnWidths(taskColumns, ['logs'], true);
  assert.ok(Math.abs(sumWidths(withSelect) - (100 - SELECT_COLUMN_WIDTH)) < 0.011);
  assert.ok((withSelect.title ?? 0) < 30, '数据列等比缩小让位给选择列');
});

test('R12 normalizeColumnWidths: 补齐缺失、过滤非法、尊重最小宽度、隐藏列宽度保留', () => {
  // 缺 widths → 默认
  const defaults = normalizeColumnWidths(taskColumns, ['logs'], undefined, false);
  assert.ok(Math.abs(sumWidths(defaults) - 100) < 0.011);
  // 非法/过小值被钳制到最小宽度（数据列 8，主列 18）
  const weird = normalizeColumnWidths(
    taskColumns,
    ['logs'],
    { title: 1, status: 0.5, permission: 400, artifacts: -5, logs: 22 },
    false
  );
  assert.ok((weird.title ?? 0) >= 18 - 0.011, '主列 ≥ 18%');
  assert.ok((weird.status ?? 0) >= 8 - 0.011, '数据列 ≥ 8%');
  assert.equal(weird.logs, 22, '隐藏列宽度原样保留');
  assert.ok(Math.abs(sumWidths(weird, ['title', 'status', 'permission', 'artifacts', 'updated']) - 100) < 0.011);
  // 窄表多列：最小宽度之和 > 100 时按比例缩放，仍恒和 100（不产生横滚）
  const manyCols: ObjectTableColumn[] = Array.from({ length: 16 }, (_, i) => ({
    key: `c${i}`,
    label: i === 0 ? '标题' : `列${i}`,
    render: () => null,
  }));
  const squeezed = normalizeColumnWidths(manyCols, [], undefined, false);
  assert.ok(Object.values(squeezed).every((w) => w > 0));
  assert.ok(Math.abs(sumWidths(squeezed) - 100) < 0.011);
});

test('R12 loadColumnPrefs 兼容旧 {order, hidden} 数据并读取可选 widths', () => {
  const stored = new Map<string, string>([
    [
      'shiguang_columns_task',
      JSON.stringify({ order: ['title', 'status'], hidden: [], widths: { title: 44, status: 56, ghost: 99 } }),
    ],
    ['shiguang_columns_legacy', JSON.stringify({ order: ['status', 'title'], hidden: [] })],
  ]);
  const g = globalThis as unknown as {
    window?: { localStorage: { getItem: (key: string) => string | null } };
  };
  const previous = g.window;
  g.window = { localStorage: { getItem: (key) => stored.get(key) ?? null } };
  try {
    const prefs = loadColumnPrefs('shiguang_columns_task', taskColumns);
    assert.deepEqual(prefs.widths, { title: 44, status: 56 });
    const legacy = loadColumnPrefs('shiguang_columns_legacy', taskColumns);
    assert.equal(legacy.widths, undefined, '旧偏好没有 widths 字段');
    assert.deepEqual(legacy.order.slice(0, 2), ['title', 'status']);
  } finally {
    if (previous === undefined) delete g.window;
    else g.window = previous;
  }
});

test('R12 resizeColumnWidths: 邻列转移、最小宽度保护、边界返回 null、恒和 total', () => {
  const order = defaultPrefs(taskColumns).order;
  void order;
  const base = normalizeColumnWidths(taskColumns, ['logs'], undefined, false);
  // 主列 +5% → 从右侧相邻列（status）扣除
  const grown = resizeColumnWidths(taskColumns, ['logs'], base, false, 'title', 5);
  assert.ok(grown);
  assert.ok(Math.abs((grown!.title ?? 0) - ((base.title ?? 0) + 5)) < 0.011);
  assert.ok((grown!.status ?? 0) < (base.status ?? 0));
  assert.ok(Math.abs(sumWidths(grown!, ['title', 'status', 'permission', 'artifacts', 'updated']) - 100) < 0.011);
  // 超大增量被邻列最小宽度钳制，仍恒和 100
  const maxed = resizeColumnWidths(taskColumns, ['logs'], grown, false, 'title', 80);
  assert.ok(maxed);
  assert.ok((maxed!.status ?? 0) >= 8 - 0.011);
  assert.ok(Math.abs(sumWidths(maxed!, ['title', 'status', 'permission', 'artifacts', 'updated']) - 100) < 0.011);
  // 已在最小宽度继续缩小 → null
  assert.equal(resizeColumnWidths(taskColumns, ['logs'], { ...base, status: 8 }, false, 'status', -10), null);
  // 零增量 / 未知 key → null
  assert.equal(resizeColumnWidths(taskColumns, ['logs'], base, false, 'title', 0), null);
  assert.equal(resizeColumnWidths(taskColumns, ['logs'], base, false, 'ghost', 5), null);
  // 只有一列可见数据列 → 无转移对象 → null
  assert.equal(
    resizeColumnWidths(taskColumns, ['status', 'permission', 'artifacts', 'logs', 'updated'], base, false, 'title', 3),
    null
  );
  // selectable：数据列恒和 96.8
  const selBase = normalizeColumnWidths(taskColumns, ['logs'], undefined, true);
  const selResized = resizeColumnWidths(taskColumns, ['logs'], selBase, true, 'title', 4);
  assert.ok(selResized);
  assert.ok(
    Math.abs(sumWidths(selResized!, ['title', 'status', 'permission', 'artifacts', 'updated']) - (100 - SELECT_COLUMN_WIDTH)) < 0.011
  );
});

test('Item 95 resetColumnWidth: 恢复单列默认宽度、保持恒和、无自定义/未知列返回 null', () => {
  const visibleKeys = ['title', 'status', 'permission', 'artifacts', 'updated'];
  const base = normalizeColumnWidths(taskColumns, ['logs'], undefined, false);
  const grown = resizeColumnWidths(taskColumns, ['logs'], base, false, 'title', 12);
  assert.ok(grown);
  // 隐藏列 widths 保留其它列自定义值时，重置主列不应清掉别人的值。
  const mixed = { ...grown!, logs: 22 };
  const reset = resetColumnWidth(taskColumns, ['logs'], mixed, false, 'title');
  assert.ok(reset);
  assert.ok(Math.abs((reset!.title ?? 0) - (base.title ?? 0)) < 0.011, '主列回到默认 30%');
  assert.equal(reset!.logs, 22, '隐藏列已存宽度不动');
  assert.ok(Math.abs(sumWidths(reset!, visibleKeys) - 100) < 0.011, '重置后仍恒和 100');
  // 重置后预置宽度表包含全部可见列，再重置另一列同样回到该列默认值。
  const other = resetColumnWidth(taskColumns, ['logs'], reset!, false, 'status');
  assert.ok(other, 'status 已有存储值 → 可重置');
  assert.ok(Math.abs((other!.status ?? 0) - (base.status ?? 0)) < 0.011, 'status 回到默认');
  assert.ok(Math.abs(sumWidths(other!, visibleKeys) - 100) < 0.011);
  // 未存宽度的列 / 未知列 / 无存储 → null。
  assert.equal(resetColumnWidth(taskColumns, ['logs'], { title: 40 }, false, 'status'), null);
  assert.equal(resetColumnWidth(taskColumns, ['logs'], undefined, false, 'title'), null);
  assert.equal(resetColumnWidth(taskColumns, ['logs'], mixed, false, 'ghost'), null);
  // 隐藏列不可重置（不参与可见归一化）。
  assert.equal(resetColumnWidth(taskColumns, ['logs'], mixed, false, 'logs'), null);
  // selectable：重置后数据列仍恒和 96.8%。
  const sel = normalizeColumnWidths(taskColumns, ['logs'], undefined, true);
  const selGrown = resizeColumnWidths(taskColumns, ['logs'], sel, true, 'title', 6);
  assert.ok(selGrown);
  const selReset = resetColumnWidth(taskColumns, ['logs'], selGrown!, true, 'title');
  assert.ok(selReset);
  assert.ok(
    Math.abs(sumWidths(selReset!, visibleKeys) - (100 - SELECT_COLUMN_WIDTH)) < 0.011
  );
});

test('Item 95: 列宽与排序/列重排/持久化共存（同一 prefs.widths）', () => {
  const sortableCols: ObjectTableColumn[] = taskColumns.map((col) => ({
    ...col,
    cellTitle: () => col.label,
  }));
  const base = normalizeColumnWidths(sortableCols, ['logs'], undefined, false);
  const resized = resizeColumnWidths(sortableCols, ['logs'], base, false, 'status', 3);
  assert.ok(resized);
  // 列重排不动 widths。
  const reordered = moveColumnTo(sortableCols, defaultPrefs(sortableCols).order, 'updated', 'status', 'before');
  assert.ok(reordered);
  assert.deepEqual(reordered!.filter((k) => k !== 'updated' && k !== 'status'), ['title', 'permission', 'artifacts', 'logs']);
  // 排序规则与 widths 可同时序列化到同一 prefs，并被 loadColumnPrefs 回读。
  const stored = JSON.stringify({
    order: reordered,
    hidden: ['logs'],
    widths: resized,
    sorting: normalizeSortRules(sortableCols, [{ id: 'status', desc: true }]),
  });
  const original = globalThis.window;
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: { getItem: () => stored },
  };
  try {
    const prefs = loadColumnPrefs('shiguang_columns_task', sortableCols);
    assert.deepEqual(prefs.widths, resized, '列宽持久化回读');
    assert.deepEqual(prefs.sorting, [{ id: 'status', desc: true }], '排序持久化回读');
    assert.deepEqual(prefs.order.slice(0, 2), ['title', 'updated'], '列重排持久化回读');
    // 归一化后仍恒和 100。
    const normalized = normalizeColumnWidths(sortableCols, prefs.hidden, prefs.widths, false);
    assert.ok(Math.abs(sumWidths(normalized) - 100) < 0.011);
  } finally {
    (globalThis as unknown as { window: unknown }).window = original;
  }
});

test('R12 nextSortDirection cycles asc → desc → none', () => {
  assert.equal(nextSortDirection(false), 'asc');
  assert.equal(nextSortDirection('asc'), 'desc');
  assert.equal(nextSortDirection('desc'), false);
});

test('R12 tableSortValue / isColumnSortable / compareTableValues', () => {
  const titleCol: ObjectTableColumn = {
    key: 'title',
    label: '标题',
    render: () => null,
    cellTitle: () => '标题',
  };
  assert.equal(isColumnSortable(titleCol), true, 'cellTitle 兜底可排序');
  assert.equal(isColumnSortable({ label: '状态', render: () => null }), true, '所有字段默认可排序');
  assert.equal(isColumnSortable({ key: 'content', label: '正文', render: () => null }), false, '长内容字段除外');
  assert.equal(isColumnSortable({ label: '摘要', render: () => null }), false, '摘要类长内容字段除外');
  assert.equal(isColumnSortable({ label: '标签', render: () => null, sortable: false }), false, '显式 sortable:false 除外');

  const explicit: ObjectTableColumn = {
    key: 'amount',
    label: '金额',
    render: () => null,
    sortValue: (obj) => (obj.payload?.amount as number | undefined) ?? null,
  };
  assert.equal(isColumnSortable(explicit), true);
  assert.equal(
    tableSortValue(explicit, { payload: { amount: 12.5 } } as never),
    12.5
  );
  assert.equal(tableSortValue(explicit, { payload: {} } as never), undefined, '空值归一化为 undefined');
  assert.equal(
    tableSortValue({ key: 'note', label: '备注', render: () => null, sortValue: () => '   ' }, {} as never),
    undefined,
    '空白字符串视为空值'
  );
  assert.equal(
    tableSortValue({ key: 'n', label: '数量', render: () => null, sortValue: () => Number.NaN }, {} as never),
    undefined,
    'NaN 视为空值'
  );

  assert.ok(compareTableValues(2, 10) < 0, '数字按数值而非字符串比较');
  assert.ok(compareTableValues('北京', '上海') < 0, '中文按拼音序');
  assert.ok(compareTableValues('item2', 'item10') < 0, '数字自然序');
});

test('R12 visibilityFromPrefs / columnOrderWithSelection', () => {
  const visibility = visibilityFromPrefs(taskColumns, ['title', 'logs']);
  assert.equal(visibility.title, true, '主列强制可见');
  assert.equal(visibility.logs, false);
  assert.equal(visibility.status, true);
  const noPrimary: ObjectTableColumn[] = [
    { key: 'a', label: 'A', render: () => null },
    { key: 'b', label: 'B', render: () => null },
  ];
  const allHidden = visibilityFromPrefs(noPrimary, ['a', 'b']);
  assert.equal(allHidden.a, true, '全隐藏兜底首列可见');
  assert.equal(allHidden.b, false);

  const prefs = defaultPrefs(taskColumns);
  assert.deepEqual(columnOrderWithSelection(taskColumns, prefs.order, true).slice(0, 2), [
    SELECT_COLUMN_ID,
    'title',
  ]);
  assert.deepEqual(columnOrderWithSelection(taskColumns, prefs.order, false)[0], 'title');
});

test('R12 pruneRowSelection / selectedRowsFrom', () => {
  const rows = [
    { object_id: 'a' },
    { object_id: 'b' },
    { object_id: 'c' },
  ];
  const pruned = pruneRowSelection({ a: true, b: true, ghost: true, c: false }, ['a', 'c']);
  assert.deepEqual(pruned, { a: true });
  assert.deepEqual(
    selectedRowsFrom(rows, { a: true, c: true }, (row) => row.object_id).map((r) => r.object_id),
    ['a', 'c']
  );
  const stable = pruneRowSelection({ a: true }, ['a', 'b']);
  assert.deepEqual(stable, { a: true });
});

test('R13 moveColumnTo: drag column before/after target, primary stays first', () => {
  const order = normalizeColumnOrder(taskColumns, taskColumns.map((c) => c.key ?? c.label));
  const moved = moveColumnTo(taskColumns, order, 'logs', 'status', 'before');
  assert.deepEqual(moved, ['title', 'logs', 'status', 'permission', 'artifacts', 'updated']);
  const after = moveColumnTo(taskColumns, order, 'logs', 'artifacts', 'after');
  assert.deepEqual(after, ['title', 'status', 'permission', 'artifacts', 'logs', 'updated']);
  // 主列不可拖动，拖到主列前无效
  assert.equal(moveColumnTo(taskColumns, order, 'title', 'status', 'before'), null);
  assert.equal(moveColumnTo(taskColumns, order, 'status', 'status', 'before'), null);
  assert.equal(moveColumnTo(taskColumns, order, 'status', 'title', 'before'), null);
});

test('R13 nextMultiSort: click single-cycle, shift-click adds/toggles secondary sorting', () => {
  let rules = nextMultiSort([], 'updated');
  assert.deepEqual(rules, [{ id: 'updated', desc: false }]);
  rules = nextMultiSort(rules, 'updated');
  assert.deepEqual(rules, [{ id: 'updated', desc: true }]);
  rules = nextMultiSort(rules, 'updated');
  assert.deepEqual(rules, []);
  // 多级：主排序 + 次级排序
  let multi = nextMultiSort([{ id: 'status', desc: false }], 'updated', true);
  assert.deepEqual(multi, [{ id: 'status', desc: false }, { id: 'updated', desc: false }]);
  multi = nextMultiSort(multi, 'updated', true);
  assert.deepEqual(multi, [{ id: 'status', desc: false }, { id: 'updated', desc: true }]);
  multi = nextMultiSort(multi, 'updated', true);
  assert.deepEqual(multi, [{ id: 'status', desc: false }]);
  // 非追加点击会替换成单选
  assert.deepEqual(nextMultiSort(multi, 'logs'), [{ id: 'logs', desc: false }]);
});

test('R13 normalizeSortRules drops unknown/unsortable/duplicate rules', () => {
  const cols: ObjectTableColumn[] = [
    { key: 'title', label: '标题', render: () => null, cellTitle: () => 'x' },
    { key: 'created', label: '创建时间', render: () => null },
    { key: 'content', label: '正文', render: () => null },
  ];
  const rules = normalizeSortRules(cols, [
    { id: 'title', desc: true },
    { id: 'title', desc: false },
    { id: 'created', desc: false },
    { id: 'content', desc: false },
    { id: 'ghost', desc: false },
    'bad',
  ]);
  assert.deepEqual(rules, [
    { id: 'title', desc: true },
    { id: 'created', desc: false },
  ]);
});

test('R13 loadColumnPrefs reads persisted multi-sort', () => {
  const stored = JSON.stringify({
    order: ['title', 'status', 'permission', 'artifacts', 'logs', 'updated'],
    hidden: [],
    sorting: [{ id: 'status', desc: true }, { id: 'updated', desc: false }],
  });
  const original = globalThis.window;
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: { getItem: () => stored },
  };
  try {
    const sortableCols: ObjectTableColumn[] = taskColumns.map((col) => ({
      ...col,
      cellTitle: () => col.label,
    }));
    const prefs = loadColumnPrefs('k', sortableCols);
    assert.deepEqual(prefs.sorting, [{ id: 'status', desc: true }, { id: 'updated', desc: false }]);
  } finally {
    (globalThis as unknown as { window: unknown }).window = original;
  }
});
