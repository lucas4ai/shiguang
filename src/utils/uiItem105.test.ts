import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { groupRowsByField } from '../components/dataview/dataViewModel';
import { defaultAlignOf } from './fieldDisplay';
import { getCellAlign } from '../components/dataview/DataViewFieldCells';

/**
 * Item 105 回归锁定（Owner 反馈 4 / 5）——Item 164 校准：
 * - 业务不变量保留：看板分组稳定、DataViewBoard 画布/空列/折叠/卡片字段（≤4，全部 fieldDisplay）、
 *   待办 composer 贴底、一行快捷筛选、lww / 内部 key 不再展示、待办页无内联新建输入、
 *   表格列对齐矩阵（fieldDisplay 单一出口）；
 * - 死实现专属断言（旧 `todoBoardPrefs` / `TodoBoardConfigControl` / `TodoBoardCard` / `Board` /
 *   `ObjectTable` / `objectTableModel` / `TodoQuickAdd` / `QuickAddShell`）随 Item 164 死文件清理删除，
 *   对应纯函数/行为由 DataView 单测与 `verify-v3-*` 验收覆盖。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const todoView = read('src/features/todo/TodoView.tsx');
const dataViewBoard = read('src/components/dataview/DataViewBoard.tsx');
const dataViewModelSrc = read('src/components/dataview/dataViewModel.ts');
const todoQuickFilters = read('src/features/todo/TodoQuickFilters.tsx');
const dataViewToolbar = read('src/components/dataview/DataViewToolbar.tsx');
const app = read('src/App.tsx');
const composer = read('src/features/CaptureComposer.tsx');
const dock = read('src/components/shared/MobileComposerDock.tsx');
const modal = read('src/features/ObjectFormModal.tsx');
const schemaEditor = read('src/components/SchemaFieldEditor.tsx');
const payloadForm = read('src/components/SchemaPayloadForm.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const schemaForm = read('src/utils/schemaForm.ts');

test('105-3: 看板分组稳定 —— 列顺序按字段 options、同列内保持输入顺序不变', () => {
  const items = [
    { id: 'a', status: 'done' as const },
    { id: 'b', status: 'open' as const },
    { id: 'c', status: 'done' as const },
    { id: 'd', status: 'open' as const },
  ];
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

test('105-5: 看板布局规整 —— 无负外边距双滚动、列自适应宽度、可折叠', () => {
  // Item 134：DataViewBoard 列宽 280–320（V3_VIEW.board token）+ 可折叠（view.collapsedColumns）
  assert.match(dataViewBoard, /V3_VIEW\.board\.columnMinWidth/);
  assert.match(dataViewBoard, /V3_VIEW\.board\.columnMaxWidth/);
  assert.match(dataViewBoard, /data-board-collapse=\{col\.value\}/);
  assert.match(dataViewBoard, /onViewChange\(\{ collapsedColumns:/);
  assert.match(dataViewBoard, /data-board-column-count/);
  assert.match(dataViewBoard, /data-board-empty-column/);
  const dataView = read('src/design/dataView.ts');
  assert.ok(
    !/scroll: 'flex items-start[^']*-mx-1/.test(dataView),
    '看板画布不再用 -mx-1 撑破内容区（避免双滚动条）'
  );
  assert.match(dataView, /baseCompact:/);
});

test('105-6: 看板卡片字段来自 schema（≤4，排除标题与分组字段，全部 fieldDisplay）', () => {
  assert.match(dataViewBoard, /\.filter\(\(f\) => f\.key !== titleKey && f\.key !== groupField\)/);
  assert.match(dataViewBoard, /\.slice\(0, 4\)/);
  assert.match(dataViewBoard, /<FieldCell/);
});

test('105-7: 待办 composer 贴底 + 输入字号统一 body 档（桌面 14 / 手机 16）', () => {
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
  // 统一工具栏：筛选/排序面板 + 生效计数徽标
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

test('105-10: 待办页内联新建输入按 §26.1 移除；旧内联组件已删（Item 164）；顶部新建 → 表单弹窗', () => {
  assert.ok(!todoView.includes('data-todo-quick-add'), '待办页无内联新建锚点');
  assert.ok(!todoView.includes('onQuickCreate'), '待办页不再走内联快速创建分支');
  assert.match(todoView, /import '\.\/scopeHandler'/);
  assert.match(todoView, /<ObjectPage/);
  assert.match(read('src/features/ObjectPage.tsx'), /data-object-create/);
  assert.match(read('src/features/ObjectPage.tsx'), /onClick=\{onCreate\}/);
  assert.match(app, /onCreate=\{\(\) => setObjectForm\(\{ initialSpecUrn: SPEC_URNS\.TODO \}\)\}/);
  // Item 164：旧内联新建组件与 prop 已清（App 不再传 onQuickCreate）
  assert.ok(!app.includes('onQuickCreate'), 'App 不再传 onQuickCreate');
  for (const dead of [
    'src/components/todo/TodoQuickAdd.tsx',
    'src/components/shared/ObjectQuickAdd.tsx',
    'src/components/shared/QuickAddShell.tsx',
  ]) {
    assert.equal(fs.existsSync(path.join(root, dead)), false, `${dead} 已删除`);
  }
});

test('105-11: 表格列对齐矩阵（fieldDisplay 单一出口）— 文本/枚举左、数值/日期右 tabular、bool/操作居中', () => {
  assert.equal(defaultAlignOf('text'), 'left');
  assert.equal(defaultAlignOf('longtext'), 'left');
  assert.equal(defaultAlignOf('enum'), 'left');
  assert.equal(defaultAlignOf('status'), 'left');
  assert.equal(defaultAlignOf('priority'), 'left');
  assert.equal(defaultAlignOf('tags'), 'left');
  assert.equal(defaultAlignOf('number'), 'right');
  assert.equal(defaultAlignOf('money'), 'right');
  assert.equal(defaultAlignOf('date'), 'right');
  assert.equal(defaultAlignOf('datetime'), 'right');
  assert.equal(defaultAlignOf('subtasks'), 'right');
  const align = (kind: string, def: Record<string, unknown> = {}) =>
    getCellAlign({ key: 'x', label: 'x', kind, ...def } as never).align;
  assert.equal(align('bool'), 'center');
  assert.equal(align('text', { key: 'actions' }), 'center');
  assert.equal(align('text', { align: 'center' }), 'center', '显式 align 优先');
  const right = getCellAlign({ key: 'amount', label: '金额', kind: 'money' } as never);
  assert.equal(right.align, 'right');
  assert.match(right.rootClass, /tabular-nums/);
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.match(dvTable, /data-column-align=\{alignInfo\.align\}/, '表头与单元格共用 getCellAlign');
  assert.match(dvTable, /const alignInfo = getCellAlign\(def\)/);
  assert.match(dataViewModelSrc, /export function groupRowsByField/);
});
