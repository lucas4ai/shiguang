import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 79 回归锁定（Owner 三条要求）：
 * 1. 表格右侧不再有配置控件；表格配置（排序 / 列显隐与重排 / 字段配置 / 恢复默认）
 *    与「筛选」同层级，放在对象页工具条里，PC 用 Popover、移动端用 MobileSheet；
 * 2. 表格只呈现字段数据：移除表内分组行/分组标题/状态词等非字段文字，
 *    状态只由对应字段列（如「状态」列）呈现；
 * 3. 全量排查所有表格视图：9 类对象页 + 自定义配方统一走 ObjectTable / ObjectPageShell，
 *    不再出现右侧配置控件或表内分组行。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const objectTable = read('src/components/shared/ObjectTable.tsx');
const tableConfig = read('src/components/shared/TableConfigControl.tsx');
const pageShell = read('src/components/shared/ObjectPageShell.tsx');

// 全部 10 个对象页（待办 / 任务 / 笔记 / 灵感 / 账单 / 日程 / 联系人 / 剪藏 / 视觉 / 自定义配方）实现文件——已全部迁入 ObjectPage + DataView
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

test('79-1: 表格配置归位到工具条（与筛选同层级），表格右缘不再有配置控件/侧栏', () => {
  // 右侧配置控件 / 侧栏 / 竖条入口全部移除
  assert.ok(!objectTable.includes('TableSidePanel'), 'ObjectTable 不再内置右侧配置侧栏');
  assert.ok(!objectTable.includes('data-table-side-panel'), '不再有右侧侧栏锚点');
  assert.ok(!objectTable.includes('data-table-side-toggle'), '不再有表格右缘入口');
  assert.ok(!objectTable.includes('data-table-side-collapse'), '不再有右侧收起按钮');
  assert.ok(!objectTable.includes('PanelRightOpen') && !objectTable.includes('PanelRightClose'), '不再使用右侧面板图标');
  assert.ok(!objectTable.includes('sg-table-rail-label'), '不再有右侧竖排 rail 标签');
  assert.ok(!objectTable.includes('flex min-w-0 items-stretch'), '表格不再与侧栏同 flex 行');
  // 配置入口与筛选并列在工具条（ObjectPageShell 紧邻 ListTools tools）
  assert.match(pageShell, /<TableConfigProvider>/);
  assert.ok(
    pageShell.indexOf('<TableConfigControl') > pageShell.indexOf('{tools}'),
    'ObjectPageShell 在筛选控件同一层级渲染 TableConfigControl'
  );
  assert.ok(
    pageShell.indexOf('<TableConfigControl') < pageShell.indexOf('{create}'),
    '配置入口位于筛选与新建按钮之间同一工具条行'
  );
  // 配置能力保留：排序 / 列显隐与重排 / 编辑对象字段 / 恢复默认，PC + 移动端一致可用
  assert.match(tableConfig, /data-table-config-trigger/);
  assert.match(tableConfig, /data-table-config-panel/);
  assert.match(tableConfig, /data-table-config-section="sort"/);
  assert.match(tableConfig, /data-table-config-section="columns"/);
  assert.match(tableConfig, /data-clear-sorting/);
  assert.match(tableConfig, /data-open-field-config/);
  assert.match(tableConfig, /data-table-columns-reset/);
  assert.match(tableConfig, /<Popover/, '桌面端走共享 Popover 弹层');
  assert.match(tableConfig, /<MobileSheet/, '移动端走 MobileSheet');
  assert.match(tableConfig, /CONTROL_TOKENS\.trigger/, '与筛选触发按钮同套控件 token');
});

test('79-2: 表格只呈现字段数据 — 移除表内分组行/分组标题/状态文字', () => {
  assert.ok(!objectTable.includes('rowGroup'), 'ObjectTable 不再支持表内分组行');
  assert.ok(!objectTable.includes('ObjectTableRowGroup'), '移除分组行类型');
  assert.ok(!objectTable.includes('data-table-group-row'), '不再渲染表内分组标题行');
  assert.ok(!objectTable.includes('scope="rowgroup"'), '不再渲染 rowgroup 表头');
  // 待办 / 日程：取消 rowGroup 传入，桌面表格直接渲染排序后的纯数据行
  // Item 136：账单 / 日程 / 联系人迁移 DataView（ObjectPage 薄壳）；旧行内表格/手机卡片不再渲染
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
  // 状态只由字段列呈现（schema status 字段 → fieldDisplay 色点 + 中文标签）
  assert.match(read('src/features/todo/todoSchema.ts'), /key: 'status',[\s\S]{0,140}kind: 'status'/);
});

test('79-3: 全量表格视图排查 — 9 类对象页 + 视觉 + 自定义配方统一走 ObjectPage + DataView + 统一表格实现，无残留', () => {
  // Item 134/135/136/137：全部对象页（待办 / 任务 / 笔记 / 灵感 / 账单 / 日程 / 联系人 / 剪藏 / 视觉 / 自定义配方）
  // 已迁至 v3 统一对象页壳 ObjectPage + DataView；旧 AppFlowy 六视图 / 旧配置控件 / 内联新建输入均无对象页引用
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
    assert.ok(!src.includes('AppFlowyView'), `${label}页不再引用旧 AppFlowy 六视图入口`);
    assert.ok(!src.includes('TableConfigControl'), `${label}页不再引用旧 TableConfigControl`);
    assert.ok(!src.includes('<ObjectPageShell'), `${label}页不再渲染旧 ObjectPageShell`);
    assert.ok(!src.includes('ListTools'), `${label}页不再引用旧 ListTools`);
    assert.ok(!src.includes('<ObjectTable'), `${label}页不直接渲染旧 ObjectTable`);
    assert.ok(!src.includes('ObjectQuickAdd'), `${label}页不再渲染内联新建输入`);
    assert.ok(!src.includes('TableSidePanel'), `${label}页不再使用右侧配置侧栏`);
    assert.ok(!src.includes('data-table-side-toggle'), `${label}页不再有右缘配置入口`);
    assert.ok(!src.includes('rowGroup'), `${label}页不再传表内分组行`);
  }
  // 列表与 OBJECT_VIEWS（10 个对象页实现文件）一一对应
  assert.deepEqual([...new Set(v3Views.map(([file]) => file))].sort(), [...OBJECT_VIEWS].sort());
  assert.match(read('src/features/ObjectPage.tsx'), /<DataView/);
  // 统一表格实现：DataViewTable 单表（对象页不再各自拼表）
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.equal((dvTable.match(/<table\b/g) ?? []).length, 1, 'DataViewTable 单一表格实现');
  assert.match(dvTable, /data-dataview-row/);
  // 兼容导出 shim（旧路径仅再导出新实现）
  for (const shim of ['src/features/TodoView.tsx', 'src/features/NotesView.tsx']) {
    const src = read(shim);
    assert.ok(!src.includes('<ObjectTable') && !src.includes('ObjectPageShell'), `${shim} 仅兼容再导出`);
  }
  // 旧共享文件保留（留给收尾 item 物理清理），但无对象页引用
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
    assert.ok(fs.existsSync(path.join(root, legacy)), `${legacy} 旧文件保留（留给收尾 item）`);
  }
  // 其余原生 <table>（历史日志 / Markdown 正文）均属于数据展示，不挂表格配置控件、无表内分组行
  const history = read('src/features/HistoryView.tsx');
  assert.ok(!history.includes('TableSidePanel') && !history.includes('data-table-config'), '历史日志表格无配置残留');
  const markdown = read('src/components/MarkdownRenderer.tsx');
  assert.ok(!markdown.includes('TableSidePanel') && !markdown.includes('data-table-config'), 'Markdown 表格无配置残留');
});
