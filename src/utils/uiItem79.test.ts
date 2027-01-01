import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 79 回归锁定（Owner 三条要求）——Item 164 校准（旧 ObjectTable / ObjectPageShell / ListTools /
 * TableConfigControl 已删，统一收敛到 DataView）：
 * 1. 表格右侧不再有配置控件；字段配置 / 排序 / 筛选统一在工具条（DataViewToolbar popover）；
 * 2. 表格只呈现字段数据（状态只由对应字段列呈现；分组是用户显式 groupBy，不是旧「按状态拆表」）；
 * 3. 全部 10 个对象页统一 ObjectPage + DataViewTable 单一表格实现，无旧实现残留。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel: string) => fs.existsSync(path.join(root, rel));

const OBJECT_VIEWS = [
  'src/features/todo/TodoView.tsx',
  'src/features/task/TaskView.tsx',
  'src/features/note/NotesView.tsx',
  'src/features/idea/IdeaView.tsx',
  'src/features/clip/ClipView.tsx',
  'src/features/bill/BillView.tsx',
  'src/features/event/EventView.tsx',
  'src/features/contact/ContactView.tsx',
  'src/features/media/MediaView.tsx',
  'src/features/custom/GenericObjectView.tsx',
];

test('79-1: 字段配置归位到工具条（DataViewToolbar popover），表格右缘不再有配置控件/侧栏', () => {
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  const fieldConfig = read('src/components/dataview/DataViewFieldConfig.tsx');
  assert.ok(!dvTable.includes('TableSidePanel'), 'DataViewTable 无右侧配置侧栏');
  assert.ok(!dvTable.includes('data-table-side-panel') && !dvTable.includes('data-table-side-toggle'));
  assert.match(toolbar, /data-dataview-toolbar-btn="fields"/);
  assert.match(toolbar, /<DataViewFieldConfig/);
  assert.match(fieldConfig, /data-dataview-field-config/);
  // Item 164：旧实现已删
  for (const dead of [
    'src/components/shared/ObjectTable.tsx',
    'src/components/shared/ObjectPageShell.tsx',
    'src/components/shared/ListTools.tsx',
    'src/components/shared/TableConfigControl.tsx',
  ]) {
    assert.ok(!exists(dead), `${dead} 已由 Item 164 删除`);
  }
});

test('79-2: 表格只呈现字段数据（状态由字段列呈现；无旧按状态拆表）', () => {
  const todoImpl = read('src/features/todo/TodoView.tsx');
  assert.ok(!todoImpl.includes('rowGroup'), '待办表格不再传 rowGroup');
  assert.ok(!todoImpl.includes('buildTodoGroups'), '待办表格视图不再按状态/时间分组渲染标题');
  assert.match(read('src/components/dataview/DataViewTable.tsx'), /data-dataview-row/);
  assert.match(read('src/features/todo/todoSchema.ts'), /key: 'status'[\s\S]{0,80}kind: 'status'/);
  for (const [file, schemaFile] of [
    ['src/features/bill/BillView.tsx', 'src/features/bill/billSchema.ts'],
    ['src/features/event/EventView.tsx', 'src/features/event/eventSchema.ts'],
    ['src/features/contact/ContactView.tsx', 'src/features/contact/contactSchema.ts'],
  ] as const) {
    const src = read(file);
    assert.match(src, /<ObjectPage/, `${file} 使用 v3 通用对象页壳`);
    assert.ok(!src.includes('rowGroup'), `${file} 不再传 rowGroup`);
    assert.ok(!src.includes('data-event-mobile-group'), `${file} 手机降级卡片由 DataView 统一渲染（无分组标题）`);
    assert.match(read(schemaFile), /key: 'status'[\s\S]{0,160}kind: 'status'/, `${schemaFile} 状态字段走 fieldDisplay 中文映射`);
  }
  assert.match(read('src/features/todo/todoSchema.ts'), /key: 'status',[\s\S]{0,140}kind: 'status'/);
});

test('79-3: 全量表格视图排查 — 10 个对象页统一走 ObjectPage + DataView + 统一表格实现，无残留', () => {
  const v3Views = [
    ['src/features/todo/TodoView.tsx', '待办'],
    ['src/features/task/TaskView.tsx', '任务'],
    ['src/features/note/NotesView.tsx', '笔记'],
    ['src/features/idea/IdeaView.tsx', '灵感'],
    ['src/features/bill/BillView.tsx', '账单'],
    ['src/features/event/EventView.tsx', '日程'],
    ['src/features/contact/ContactView.tsx', '联系人'],
    ['src/features/clip/ClipView.tsx', '剪藏'],
    ['src/features/media/MediaView.tsx', '视觉'],
    ['src/features/custom/GenericObjectView.tsx', '自定义配方'],
  ] as const;
  for (const [file, label] of v3Views) {
    const src = read(file);
    assert.match(src, /<ObjectPage/, `${label}使用 v3 通用对象页壳`);
    assert.match(src, /schema=\{/, `${label}传递 schema 给 ObjectPage`);
    for (const banned of [
      'AppFlowyView',
      'TableConfigControl',
      '<ObjectPageShell',
      'ListTools',
      '<ObjectTable',
      'ObjectQuickAdd',
      'TableSidePanel',
      'data-table-side-toggle',
      'rowGroup',
    ]) {
      assert.ok(!src.includes(banned), `${label}页不应再引用旧实现 ${banned}`);
    }
  }
  assert.deepEqual([...new Set(v3Views.map(([file]) => file))].sort(), [...OBJECT_VIEWS].sort());
  assert.match(read('src/features/ObjectPage.tsx'), /<DataView/);
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.equal((dvTable.match(/<table\b/g) ?? []).length, 1, 'DataViewTable 单一表格实现');
  assert.match(dvTable, /data-dataview-row/);
  for (const shim of ['src/features/TodoView.tsx', 'src/features/NotesView.tsx']) {
    const src = read(shim);
    assert.ok(!src.includes('<ObjectTable') && !src.includes('ObjectPageShell'), `${shim} 仅兼容再导出`);
  }
  // Item 164：旧共享文件已物理删除
  for (const legacy of [
    'src/components/shared/ObjectTable.tsx',
    'src/components/shared/ObjectPageShell.tsx',
    'src/components/shared/Board.tsx',
    'src/components/shared/CardView.tsx',
    'src/components/shared/ObjectQuickAdd.tsx',
    'src/components/shared/QuickAddShell.tsx',
    'src/features/views/AppFlowyViewContent.tsx',
    'src/features/views/AppFlowyViewControls.tsx',
  ]) {
    assert.ok(!exists(legacy), `${legacy} 已由 Item 164 删除`);
  }
  const history = read('src/features/HistoryView.tsx');
  assert.ok(!history.includes('TableSidePanel') && !history.includes('data-table-config'), '历史日志表格无配置残留');
  const markdown = read('src/components/MarkdownRenderer.tsx');
  assert.ok(!markdown.includes('TableSidePanel') && !markdown.includes('data-table-config'), 'Markdown 表格无配置残留');
});
