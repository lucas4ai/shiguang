import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_TODO_BOARD_PREFS,
  TODO_BOARD_PREF_STORAGE_KEY,
  TODO_BOARD_STATUSES,
  groupTodoBoardItems,
  isDefaultTodoBoardPrefs,
  loadTodoBoardPrefs,
  moveBoardStatus,
  normalizeTodoBoardPrefs,
  parseTodoBoardPrefs,
  saveTodoBoardPrefs,
  setBoardDensity,
  setBoardWipLimit,
  toggleBoardCardField,
  toggleBoardStatusCollapsed,
  toggleBoardStatusHidden,
  visibleBoardStatuses,
} from '../features/todo/todoBoardPrefs';
import { columnAlignOf, type ObjectTableColumn } from '../components/shared/objectTableModel';
import { groupRowsByField } from '../components/dataview/dataViewModel';

/**
 * Item 105 回归锁定（Owner 反馈 4 / 5）：
 * - 待办看板独立配置 `shiguang_board_todo`（列显隐/顺序/折叠/WIP/卡片字段/密度），
 *   与表格偏好 `shiguang_columns_todo` 互不影响；
 * - 看板列宽自适应 + 无双重横向滚动；卡片信息层级统一、描述 1 行截断；
 * - 看板卡片 checkbox 沿用 ObjectCheckbox（可视 16px）+ 视觉间距 6px；
 * - 待办 composer 贴底（无多余 pb）+ 输入字号统一到 body 档；
 * - 一行可见快捷筛选（状态 chips + 优先级下拉 + 生效条件 chips）与折叠筛选入口共存；
 * - 表格列对齐：主列/长文本左对齐、数值/日期右对齐、其余居中，表头与单元格一致；
 * - 列间常驻 hairline 边界 + hover/拖拽加强；
 * - lww / 内部 key 不再出现在表单；新建对象弹窗统一 body 字号 + 一行式新建输入框。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const todoView = read('src/features/todo/TodoView.tsx');
const dataViewBoard = read('src/components/dataview/DataViewBoard.tsx');
const dataViewModelSrc = read('src/components/dataview/dataViewModel.ts');
const todoQuickFilters = read('src/features/todo/TodoQuickFilters.tsx');
const dataViewToolbar = read('src/components/dataview/DataViewToolbar.tsx');
const boardPrefsSrc = read('src/features/todo/todoBoardPrefs.ts');
const boardConfig = read('src/components/todo/TodoBoardConfigControl.tsx');
const boardCard = read('src/components/todo/TodoBoardCard.tsx');
const quickAdd = read('src/components/todo/TodoQuickAdd.tsx');
const board = read('src/components/shared/Board.tsx');
const dataView = read('src/design/dataView.ts');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const tableModel = read('src/components/shared/objectTableModel.ts');
const app = read('src/App.tsx');
const composer = read('src/features/CaptureComposer.tsx');
const dock = read('src/components/shared/MobileComposerDock.tsx');
const modal = read('src/features/ObjectFormModal.tsx');
const schemaEditor = read('src/components/SchemaFieldEditor.tsx');
const payloadForm = read('src/components/SchemaPayloadForm.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const schemaForm = read('src/utils/schemaForm.ts');

const col = (key: string, label: string): ObjectTableColumn => ({ key, label, render: () => null });

test('105-1: 看板偏好与表格偏好隔离，默认值/归一化/持久化键正确', () => {
  assert.equal(TODO_BOARD_PREF_STORAGE_KEY, 'shiguang_board_todo');
  assert.notEqual(TODO_BOARD_PREF_STORAGE_KEY, 'shiguang_columns_todo');
  assert.deepEqual(DEFAULT_TODO_BOARD_PREFS.columns, [...TODO_BOARD_STATUSES]);
  assert.deepEqual(DEFAULT_TODO_BOARD_PREFS.hiddenColumns, []);
  assert.deepEqual(DEFAULT_TODO_BOARD_PREFS.collapsedColumns, []);
  assert.deepEqual(DEFAULT_TODO_BOARD_PREFS.wipLimit, {});
  assert.deepEqual(DEFAULT_TODO_BOARD_PREFS.cardFields, {
    priority: true,
    due: true,
    subtasks: true,
    tags: true,
    description: true,
  });
  assert.equal(DEFAULT_TODO_BOARD_PREFS.density, 'comfortable');
  assert.ok(isDefaultTodoBoardPrefs(DEFAULT_TODO_BOARD_PREFS));

  const normalized = normalizeTodoBoardPrefs({
    columns: ['done', 'bogus', 'done'],
    hiddenColumns: ['cancelled'],
    collapsedColumns: ['open', 'nope'],
    wipLimit: { open: 3, done: 0, bogus: 5, cancelled: 120 },
    cardFields: { priority: false, tags: false, extra: true },
    density: 'compact',
  });
  assert.deepEqual(normalized.columns, ['done', 'open', 'in_progress', 'cancelled']);
  assert.deepEqual(normalized.hiddenColumns, ['cancelled']);
  assert.deepEqual(normalized.collapsedColumns, ['open']);
  assert.deepEqual(normalized.wipLimit, { open: 3 });
  assert.equal(normalized.cardFields.priority, false);
  assert.equal(normalized.cardFields.tags, false);
  assert.equal(normalized.cardFields.due, true);
  assert.equal(normalized.density, 'compact');

  // 非法输入回退默认；全部隐藏会复位为可见（至少一列）
  assert.ok(isDefaultTodoBoardPrefs(parseTodoBoardPrefs('not-json')));
  const allHidden = normalizeTodoBoardPrefs({ hiddenColumns: [...TODO_BOARD_STATUSES] });
  assert.deepEqual(allHidden.hiddenColumns, []);
  assert.equal(visibleBoardStatuses(allHidden).length, 4);
});

test('105-2: 看板偏好操作 —— 列顺序 / 显隐（至少留一列）/ 折叠 / WIP / 卡片字段 / 密度', () => {
  const moved = moveBoardStatus(DEFAULT_TODO_BOARD_PREFS, 'in_progress', -1);
  assert.ok(moved);
  assert.deepEqual(moved!.columns, ['in_progress', 'open', 'done', 'cancelled']);
  assert.equal(moveBoardStatus(DEFAULT_TODO_BOARD_PREFS, 'open', -1), null);
  assert.equal(moveBoardStatus(DEFAULT_TODO_BOARD_PREFS, 'cancelled', 1), null);

  let hidden = toggleBoardStatusHidden(DEFAULT_TODO_BOARD_PREFS, 'done');
  assert.deepEqual(hidden.hiddenColumns, ['done']);
  assert.deepEqual(visibleBoardStatuses(hidden), ['open', 'in_progress', 'cancelled']);
  hidden = toggleBoardStatusHidden(hidden, 'open');
  hidden = toggleBoardStatusHidden(hidden, 'in_progress');
  const locked = toggleBoardStatusHidden(hidden, 'cancelled');
  assert.deepEqual(locked.hiddenColumns, hidden.hiddenColumns, '最后一列不可再隐藏');
  assert.equal(visibleBoardStatuses(locked).length, 1);

  const collapsed = toggleBoardStatusCollapsed(DEFAULT_TODO_BOARD_PREFS, 'done');
  assert.deepEqual(collapsed.collapsedColumns, ['done']);
  assert.deepEqual(
    toggleBoardStatusCollapsed(collapsed, 'done').collapsedColumns,
    []
  );

  const wip = setBoardWipLimit(DEFAULT_TODO_BOARD_PREFS, 'in_progress', 3);
  assert.equal(wip.wipLimit.in_progress, 3);
  assert.equal(setBoardWipLimit(wip, 'in_progress', null).wipLimit.in_progress, undefined);
  assert.equal(setBoardWipLimit(wip, 'done', 0).wipLimit.done, undefined);

  const fields = toggleBoardCardField(DEFAULT_TODO_BOARD_PREFS, 'description');
  assert.equal(fields.cardFields.description, false);
  assert.equal(isDefaultTodoBoardPrefs(fields), false);
  assert.equal(setBoardDensity(DEFAULT_TODO_BOARD_PREFS, 'compact').density, 'compact');
  assert.equal(isDefaultTodoBoardPrefs(setBoardDensity(fields, 'compact')), false);
});

test('105-3: 看板分组稳定 —— 列顺序按偏好、同列内保持输入顺序不变', () => {
  const items = [
    { id: 'a', status: 'done' as const },
    { id: 'b', status: 'open' as const },
    { id: 'c', status: 'done' as const },
    { id: 'd', status: 'open' as const },
  ];
  const grouped = groupTodoBoardItems(items, (item) => item.status, ['open', 'done']);
  assert.deepEqual(
    grouped.map((g) => [g.status, g.items.map((i) => i.id)]),
    [
      ['open', ['b', 'd']],
      ['done', ['a', 'c']],
    ]
  );
  // Item 134：待办看板由 DataViewBoard 按 schema 字段分组（列顺序取 options / rows 稳定顺序）
  assert.match(dataViewBoard, /groupRowsByField\(schema, rows, groupField, \{ keepEmpty: true \}\)/);
  const groups = groupRowsByField(
    { specUrn: 'urn:test', label: '待办', getId: (o: { id: string }) => o.id, getTitle: (o: { id: string }) => o.id, getUpdatedAt: () => '', fields: [{ key: 'status', label: '状态', kind: 'status', options: [{ value: 'open', label: '未开始' }, { value: 'done', label: '已完成' }] }] } as never,
    items as unknown as never,
    'status'
  );
  const groupPairs = (groups as unknown as Array<{ value: string; items: Array<{ id: string }> }>).map((g) => [g.value, g.items.map((i) => i.id)]);
  assert.deepEqual(groupPairs, [['open', ['b', 'd']], ['done', ['a', 'c']]]);
});

test('105-4: localStorage 读写使用独立键 shiguang_board_todo（不写 shiguang_columns_todo）', () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as {
    window?: { localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void } };
  };
  const previous = g.window;
  g.window = {
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
    },
  };
  try {
    const changed = setBoardDensity(toggleBoardCardField(DEFAULT_TODO_BOARD_PREFS, 'tags'), 'compact');
    saveTodoBoardPrefs(changed);
    assert.ok(store.has('shiguang_board_todo'));
    assert.ok(!store.has('shiguang_columns_todo'));
    const loaded = loadTodoBoardPrefs();
    assert.equal(loaded.density, 'compact');
    assert.equal(loaded.cardFields.tags, false);
  } finally {
    if (previous === undefined) delete g.window;
    else g.window = previous;
  }
  // 配置控件与表格设置独立：各自独立 trigger / panel / storage 模型
  assert.match(boardConfig, /data-board-config-trigger/);
  assert.match(boardConfig, /data-board-config-panel/);
  assert.match(boardConfig, /data-board-config-section="columns"/);
  assert.match(boardConfig, /data-board-config-section="card-fields"/);
  assert.match(boardConfig, /data-board-config-section="density"/);
  assert.match(boardConfig, /<Popover/);
  assert.match(boardConfig, /<MobileSheet/);
  assert.match(boardConfig, /data-board-config-wip=/);
  assert.match(boardConfig, /data-board-config-density=/);
  assert.match(boardConfig, /data-board-config-reset/);
  // Item 134：旧 BoardConfig 控件由 DataView 工具栏接管；旧看板偏好键作为内置 board 视图种子并入 v2
  assert.ok(!todoView.includes('TodoBoardConfigControl'), '待办页不再引用旧看板配置控件');
  assert.ok(!todoView.includes('viewMode'), '待办页不再自写视图切换代理状态');
  assert.match(boardPrefsSrc, /shiguang_board_todo/);
  assert.ok(!/['"]shiguang_columns_todo['"]/.test(boardPrefsSrc), '看板偏好不得复用表格偏好键');
  assert.match(dataViewModelSrc, /`shiguang_board_\$\{suffix\}`/);
  assert.match(dataViewModelSrc, /legacyStorageKeySuffixes/);
  assert.match(dataViewModelSrc, /collapsedColumns/);
});

test('105-5: 看板布局规整 —— 无负外边距双滚动、列自适应宽度、可折叠 + 紧凑密度 opt-in', () => {
  assert.ok(
    !/scroll: 'flex items-start[^']*-mx-1/.test(dataView),
    '看板画布不再用 -mx-1 撑破内容区（避免双滚动条）'
  );
  assert.match(dataView, /scroll: 'flex items-start gap-3 overflow-x-auto/);
  assert.match(dataView, /baseCompact:/);
  // Item 134：DataViewBoard 列宽 280–320（V3_VIEW.board token）+ 可折叠（view.collapsedColumns）
  assert.match(dataViewBoard, /V3_VIEW\.board\.columnMinWidth/);
  assert.match(dataViewBoard, /V3_VIEW\.board\.columnMaxWidth/);
  assert.match(dataViewBoard, /data-board-collapse=\{col\.value\}/);
  assert.match(dataViewBoard, /onViewChange\(\{ collapsedColumns:/);
  assert.match(dataViewBoard, /data-board-column-count/);
  assert.match(dataViewBoard, /data-board-empty-column/);
  // 旧共享 Board 能力保留（阶段 3 前不删）
  assert.match(board, /cardDensity\?: 'comfortable' \| 'compact'/);
  assert.match(board, /compact \? DATA_CARD\.baseCompact : DATA_CARD\.base/);
  assert.match(board, /collapsed\?: boolean;/);
  assert.match(board, /data-board-column-toggle=/);
});

test('105-6: 看板卡片层级统一 + checkbox 间距 6px 不变量 + 描述 1 行截断', () => {
  assert.match(boardCard, /cardFields\?: TodoBoardCardFields/);
  assert.match(boardCard, /density\?: TodoBoardDensity/);
  assert.match(boardCard, /data-object-frame=\{obj\.object_id\}/);
  // 勾选框 + 标题同一行：桌面 gap 6px；手机 gap 4px + 20px 占位 2px 内缩 = 视觉 6px
  assert.match(boardCard, /className="flex items-start gap-1 sm:gap-1\.5"/);
  assert.match(boardCard, /<ObjectCheckbox/);
  // 元信息一行（优先级 / 截止 / 子任务进度）
  assert.match(boardCard, /<BoardCardMeta className="flex-nowrap">/);
  // 标签单独一行（最多 2 个 + 折叠计数）
  assert.match(boardCard, /data-board-card-tags/);
  assert.match(boardCard, /<TagList tags=\{tags\} max=\{2\} \/>/);
  // 描述（notes）有则 1 行截断
  assert.match(boardCard, /const description =\s*\n?\s*typeof obj\.payload\?\.notes === 'string'/);
  assert.match(boardCard, /data-board-card-desc[\s\S]{0,120}truncate/);
  // 卡片显示字段均受看板配置控制
  for (const field of ['priority', 'due', 'subtasks', 'tags', 'description']) {
    assert.ok(boardCard.includes(`cardFields.${field}`), `cardFields.${field} 控制卡片字段`);
  }
  // Item 134：DataViewBoard 卡片字段来自 schema（≤4，排除标题与分组字段，全部 fieldDisplay）
  assert.match(dataViewBoard, /\.filter\(\(f\) => f\.key !== titleKey && f\.key !== groupField\)/);
  assert.match(dataViewBoard, /\.slice\(0, 4\)/);
  assert.match(dataViewBoard, /<FieldCell/);
});

test('105-7: 待办 composer 贴底 + 输入字号统一 body 档（桌面 13 / 手机 16）', () => {
  // Item 114（P0-6）：待办不再用 desktopClassName 特例，全部对象页共用 dock 默认 `pb-0`
  // （唯一来源：底部留白由 main 的 `py-4` 提供 → dock.bottom = innerHeight - 16）。
  assert.match(app, /<MobileComposerDock active=\{view === paneView\}>/);
  assert.ok(!/desktopClassName="shrink-0 pb-0"/.test(app), '待办不再保留 dock 贴底特例');
  assert.match(dock, /desktopClassName\?: string/);
  assert.match(dock, /return desktop \? <div className="shrink-0 pb-0">\{children\}<\/div> : null/);
  assert.ok(!/pb-28/.test(todoView) && !/sticky/.test(todoView));
  // bottom 变体输入与镜像层同档：手机 16（CSS 强制 + text-strong）/ 桌面 body 14；
  // Item 123：正文基准 14px —— full 变体 AI/多模态输入区正文 14/400（text-body；手机仍由 CSS 兜 16）。
  assert.equal(
    (composer.match(/isBottom \? 'py-0\.5 sm:py-1 text-strong sm:text-body' : 'text-body'/g) ?? [])
      .length,
    2,
    'textarea 与镜像层共用 text-strong sm:text-body（bottom）/ text-body（full 14px）'
  );
  assert.ok(!/: 'text-strong'/g.test(composer), 'full 变体输入区不再固定 16px（桌面 14px / 手机 CSS 16px）');
});

test('105-8: 快捷筛选一行可见 —— 状态 chips + 优先级下拉 + 生效 chips + 快速清空（迁入统一工具栏）', () => {
  // Item 134：快捷条由 TodoQuickFilters 渲染，经 DataView.toolbarExtras 注入统一工具栏固定区
  assert.match(todoQuickFilters, /data-todo-quick-filters/);
  assert.match(todoQuickFilters, /data-todo-quick-status=\{option\.value\}/);
  assert.match(todoQuickFilters, /aria-pressed=\{active\}/);
  assert.match(todoQuickFilters, /api\.setFilter\(buildFilterGroup\('and'/);
  assert.match(todoQuickFilters, /name="todo-priority-quick"/);
  assert.match(todoQuickFilters, /api\.setQuickEq\('priority'/);
  assert.match(todoQuickFilters, /STATUS_QUICK_OPTIONS/);
  assert.match(todoQuickFilters, /data-todo-filter-chip/);
  assert.match(todoQuickFilters, /data-todo-filter-clear/);
  assert.match(todoQuickFilters, /api\.clearFilters/);
  assert.match(todoView, /toolbarExtras=\{toolbarExtras\}/);
  assert.match(todoView, /<TodoQuickFilters api=\{api\} counts=\{counts\} fields=\{filterFields\} \/>/);
  // 统一工具栏：筛选/排序面板 + 生效计数徽标（替代旧 ListTools）
  assert.match(dataViewToolbar, /data-dataview-toolbar-btn="filter"/);
  assert.match(dataViewToolbar, /data-dataview-toolbar-btn="sort"/);
  assert.match(dataViewToolbar, /data-dataview-filter-count/);
  assert.match(dataViewToolbar, /data-dataview-sort-count/);
  assert.match(dataViewToolbar, /toolbarExtras/);
  assert.match(read('src/components/dataview/DataViewFilterPanel.tsx'), /data-dataview-filter-panel/);
});

test('105-9: lww / 内部技术键不再展示；新建弹窗与表单字号统一 body 档', () => {
  assert.ok(!/model\.mergeHints/.test(payloadForm), '新建/编辑表单不再渲染 merge hint 徽标');
  assert.ok(!/mergeHints\[field\.key\]/.test(workspace), '详情字段不再渲染 merge hint 徽标');
  assert.ok(
    !/font-mono">\{field\.key\}/.test(workspace),
    '详情字段不再展示内部 key'
  );
  assert.match(payloadForm, /Item 105：merge hint/);
  assert.match(modal, /data-object-form-ai-input[\s\S]{0,220}text-body text-ink/);
  assert.match(schemaEditor, /const inputClass =[\s\S]{0,160}text-body text-ink|const inputClass =[\s\S]{0,80}text-body text-ink/);
  assert.ok(!/text-title text-ink/.test(modal), '弹窗输入不再另起大号档');
  // 缺失中文标签的内部 key 补齐（列表内不再出现裸英文 key）
  for (const key of [
    'recurrence_rule',
    'duration_s',
    'requested_by',
    'estimate_minutes',
    'runtime',
    'approval_reasons',
    'error_message',
    'is_self',
    'nicknames',
  ]) {
    assert.match(schemaForm, new RegExp(`${key}: '[^']+'`), `${key} 需有中文标签`);
  }
  // 结构化循环规则默认不打扰用户（归入 META_KEYS）
  assert.match(read('src/utils/objectFieldConfig.ts'), /'reminder_at', 'recurrence_rule'\]/);
});

test('105-10: 待办页内联新建输入按 §26.1 移除；顶部「新建待办」→ 表单弹窗；底部 composer 为唯一创建入口', () => {
  // 旧内联输入组件保留文件以便回退，但待办页不再引用 / 不再渲染
  assert.match(quickAdd, /<QuickAddShell/);
  assert.ok(!/<TodoQuickAdd/.test(todoView), '待办页不再渲染 TodoQuickAdd');
  assert.ok(!todoView.includes('data-todo-quick-add'), '待办页无内联新建锚点');
  assert.ok(!todoView.includes('onQuickCreate)'), '待办页不再走内联快速创建分支');
  assert.match(todoView, /import '\.\/scopeHandler'/);
  assert.match(todoView, /<ObjectPage/);
  assert.match(read('src/features/ObjectPage.tsx'), /data-object-create/);
  assert.match(read('src/features/ObjectPage.tsx'), /onClick=\{onCreate\}/);
  // App 仍提供 legacy onQuickCreate prop 兼容，但顶栏新建打开既有对象表单弹窗
  assert.match(app, /onCreate=\{\(\) => setObjectForm\(\{ initialSpecUrn: SPEC_URNS\.TODO \}\)\}/);
  assert.match(app, /onQuickCreate=\{async \(payload, tags\) => \{/);
  assert.match(app, /handleCreateObject\(SPEC_URNS\.TODO, payload, tags, \{ navigate: false \}\)/);
});

test('105-11: 表格列对齐 —— 文本/枚举左对齐、数值/日期右对齐（+tabular-nums）、操作列居中（Item 123 规则矩阵），表头与单元格一致', () => {
  assert.equal(columnAlignOf(col('title', '标题')), 'left');
  assert.equal(columnAlignOf(col('content', '正文')), 'left');
  assert.equal(columnAlignOf(col('summary', '摘要')), 'left');
  // Item 123（design.md §4.3）：枚举/状态/优先级/标签/重复规则统一左对齐（不再居中）
  assert.equal(columnAlignOf(col('status', '状态')), 'left');
  assert.equal(columnAlignOf(col('priority', '优先级')), 'left');
  assert.equal(columnAlignOf(col('tags', '标签')), 'left');
  assert.equal(columnAlignOf(col('recurrence', '循环')), 'left');
  // 操作列是唯一居中列类型
  assert.equal(columnAlignOf(col('actions', '操作')), 'center');
  assert.equal(columnAlignOf(col('due_at', '截止')), 'right');
  assert.equal(columnAlignOf(col('amount', '金额')), 'right');
  assert.equal(columnAlignOf(col('subtasks', '子任务')), 'right');
  assert.equal(columnAlignOf(col('updated_at', '更新时间')), 'right');
  assert.equal(columnAlignOf({ ...col('notes', '备注'), align: 'center' }), 'center', '显式 align 优先');
  assert.match(tableModel, /export function columnAlignOf/);
  assert.match(tableModel, /export function isNumericOrDateColumn/);
  // 表头与单元格共用 columnAlignOf 结果
  assert.match(objectTable, /const align = columnAlignOf\(col\)/);
  assert.match(objectTable, /const headerAlign = columnAlignOf\(col\)/);
  assert.match(objectTable, /data-column-align=\{headerAlign\}/);
  assert.match(objectTable, /align === 'right'\s*\?\s*'text-right tabular-nums'/);
  assert.match(objectTable, /headerAlign === 'right'/);
});

test('105-12: 列宽界限可视化 —— 常驻列间 hairline + hover/拖拽加强', () => {
  // Item 115（P1-2）：border-line/40（≈4.8% 不透明度，近透明）提升为 border-line（12%）
  assert.match(objectTable, /border-r border-line last:border-r-0/);
  assert.match(objectTable, /hover:border-r-line-strong/);
  assert.match(objectTable, /group-hover\/th:bg-line-strong/);
  assert.match(objectTable, /resizingKey === column\.id\s*\?\s*'h-full bg-accent-solid'/);
  assert.match(objectTable, /'h-full bg-transparent group-hover\/th:bg-line-strong/);
  assert.match(objectTable, /role="separator"/);
});
