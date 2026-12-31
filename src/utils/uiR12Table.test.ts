import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R12 回归锁定（Owner 2026-12-29「shiguang 的表格组件可以使用开源的表格组件进行优化一下」）：
 * - 唯一新增运行时依赖是 @tanstack/react-table（exact 版本 / MIT / headless），不引重型 DataGrid；
 * - ObjectTable 的列/行模型由 TanStack Table 驱动（排序 / 列可见性 / 列宽 / 行展开 / 行选择）；
 * - 既有 R10 弹层基座、空态占位、ObjectCheckbox 复用与 9 类对象页调用约束不退化。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const objectTable = read('src/components/shared/ObjectTable.tsx');
const model = read('src/components/shared/objectTableModel.ts');
const checkbox = read('src/components/shared/ObjectCheckbox.tsx');
const notesView = read('src/features/note/NotesView.tsx');
const pkg = JSON.parse(read('package.json')) as {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

test('R12: 表格依赖仅 @tanstack/react-table（exact 8.21.3），不引重型 DataGrid / 样式库', () => {
  assert.equal(pkg.dependencies?.['@tanstack/react-table'], '8.21.3', '锁定 v8 精确版本');
  const allDeps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  for (const forbidden of [
    'ag-grid-community',
    'ag-grid-react',
    '@mui/x-data-grid',
    '@mui/material',
    'react-data-grid',
    'antd',
    '@tanstack/react-query',
    '@tanstack/react-store',
  ]) {
    assert.ok(!allDeps.includes(forbidden), `不应引入 ${forbidden}`);
  }
  // 依赖说明（AGENTS.md）记录表格依赖例外范围与理由。
  const agents = read('AGENTS.md');
  assert.match(agents, /@tanstack\/react-table/, 'AGENTS.md 记录表格依赖例外');
});

test('R12: ObjectTable 由 TanStack Table v8 驱动（core / sorted / expanded / flexRender）', () => {
  assert.match(objectTable, /from '@tanstack\/react-table'/, '从 @tanstack/react-table 引入');
  assert.match(objectTable, /useReactTable</, '使用 useReactTable 泛型实例');
  assert.match(objectTable, /getCoreRowModel\(\)/);
  assert.match(objectTable, /getSortedRowModel\(\)/);
  assert.match(objectTable, /getExpandedRowModel\(\)/);
  assert.match(objectTable, /flexRender\(cell\.column\.columnDef\.cell,\s*cell\.getContext\(\)\)/, '单元格走 flexRender');
  assert.match(objectTable, /table\.getVisibleLeafColumns\(\)/, '可见列来自 TanStack 列可见性状态');
  assert.match(objectTable, /table\.getRowModel\(\)\.rows/, '行模型来自 TanStack（含排序）');
  assert.ok(!objectTable.includes('rowGroup'), 'Item 79：表格内不再插入分组行（只呈现字段数据）');
  assert.ok(!objectTable.includes('data-table-group-row'), '不再渲染分组标题行');
  assert.match(objectTable, /columnVisibility,/, 'columnVisibility 受控状态');
  assert.match(objectTable, /columnOrder,/, 'columnOrder 受控状态');
  assert.match(objectTable, /columnSizing: normalizedWidths/, 'columnSizing 用百分比权重');
  assert.match(objectTable, /rowSelection,/, 'rowSelection 受控状态');
  assert.match(objectTable, /expanded: expandedState/, 'expanded 受调用方 isExpanded 派生');
  assert.match(objectTable, /getRowId: \(row\) => rowKeyRef\.current\(row\)/);
  assert.match(objectTable, /enableMultiSort: true/, 'R13 多级排序（Shift 点击追加次级排序）');
  assert.match(objectTable, /getRowCanExpand: \(\) => typeof renderExpanded === 'function'/);
});

test('R12: 表头排序三态 + aria-sort + 排序指示 icon，可排序列渲染按钮', () => {
  assert.match(objectTable, /aria-sort=\{ariaSort\}/, 'th 挂 aria-sort');
  assert.match(objectTable, /'ascending'/, 'asc → ascending');
  assert.match(objectTable, /'descending'/, 'desc → descending');
  assert.match(objectTable, /nextMultiSort\(/, '三态 / 多级排序走纯函数');
  assert.match(objectTable, /aria-label=\{`按\$\{col\.label\}排序/, '排序按钮有 aria-label');
  assert.match(objectTable, /function SortIndicator/, '排序指示 icon 组件');
  assert.match(objectTable, /ChevronsUpDown/, '未排序弱化指示');
  assert.match(objectTable, /sortUndefined: 'last'/, '空值恒排末尾（asc/desc 均然）');
  assert.match(objectTable, /compareTableValues\(/, '中文/数字自然序比较器');
  assert.match(model, /new Intl\.Collator\('zh-Hans-CN',\s*\{\s*numeric: true,\s*sensitivity: 'base'\s*\}\)/);
  // 不可排序列保持纯表头文本
  assert.match(objectTable, /const sortable = column\.getCanSort\(\)/);
  assert.match(model, /!isLongContentColumn\(col\)/, '所有字段可排序，仅长内容字段除外');
});

test('R12: 列宽可调（拖拽 + 键盘）与恒和 100% 不横滚约束', () => {
  assert.match(objectTable, /table className="w-full table-fixed text-left"/, '保持 table-fixed');
  assert.match(objectTable, /<col key=\{column\.id\} style=\{\{ width: `\$\{width\}%` \}\} \/>/, 'col 宽度只写百分比');
  assert.match(objectTable, /role="separator"/, '列宽手柄可聚焦语义');
  assert.match(objectTable, /aria-orientation="vertical"/);
  assert.match(objectTable, /aria-label=\{`调整\$\{col\.label\}列宽`\}/);
  assert.match(objectTable, /data-column-resize=\{column\.id\}/, '列宽手柄测试钩子');
  assert.match(objectTable, /onPointerDown=\{\(e\) => onResizePointerDown\(e, column\.id\)\}/);
  assert.match(objectTable, /setPointerCapture\(e\.pointerId\)/, '拖拽用 pointer capture');
  assert.match(objectTable, /e\.key === 'ArrowLeft'[\s\S]{0,80}ArrowRight|ArrowLeft' && e\.key !== 'ArrowRight'/, '键盘 ←/→ 调宽');
  assert.match(objectTable, /e\.shiftKey \? 4 : 1\.5/, 'Shift 加速步进');
  assert.match(model, /SELECT_COLUMN_WIDTH = 3\.2/);
  assert.match(model, /MIN_DATA_COLUMN_WIDTH = 8/);
  assert.match(model, /MIN_PRIMARY_COLUMN_WIDTH = 18/);
  assert.match(model, /function distributeToTotal/, '归一化总和 100 的兜底分配');
  assert.match(model, /function resizeColumnWidths/, '邻列转移的列宽调整纯函数');
  // 主列恒首位（7afbe66 修复保留）
  assert.match(model, /export function normalizeColumnOrder/);
  assert.match(model, /export function moveColumn/);
});

test('R12: 行选择 opt-in（全选 / 半选 / 单行）复用 ObjectCheckbox，不新增原生 checkbox', () => {
  assert.match(objectTable, /selectable\?: boolean/);
  assert.match(objectTable, /selectionResetKey\?: string \| number/);
  assert.match(objectTable, /enableRowSelection: selectable/);
  assert.match(objectTable, /table\.toggleAllRowsSelected\(next\)/, '全选走 TanStack');
  assert.match(objectTable, /table\.getIsAllRowsSelected\(\)/);
  assert.match(objectTable, /table\.getIsSomeRowsSelected\(\)/, '半选态');
  assert.match(objectTable, /indeterminate=\{someSelected\}/, '全选框半选');
  assert.match(objectTable, /row\.toggleSelected\(next\)/, '单行选择');
  assert.match(objectTable, /ariaLabel=\{`选择「\$\{rowLabel\(row\.original\)\}」`\}/);
  assert.match(objectTable, /data-selected=\{selected \? 'true' : undefined\}/);
  assert.match(objectTable, /aria-selected=\{selectable \? selected : undefined\}/);
  assert.match(objectTable, /pruneRowSelection\(/, '行减少时剪枝选择');
  assert.match(model, /export function pruneRowSelection/);
  assert.match(model, /export function selectedRowsFrom/);
  // ObjectCheckbox 增加 indeterminate；Item 89 v4 可见方框 12→16px（20px 占位 + 手机 40px 热区 ::after 溢出不挤压内容）；无原生 input
  assert.match(checkbox, /indeterminate\?: boolean/);
  assert.match(checkbox, /aria-checked=\{mixed \? 'mixed' : checked\}/);
  assert.match(checkbox, /<Minus/, '半选横线');
  assert.match(checkbox, /inline-flex h-4 w-4 items-center justify-center rounded-\[3px\] border/, '可见方框 16px（Item 89 v4）');
  assert.match(checkbox, /inline-flex h-5 w-5 shrink-0/, '热区仍 20/16px');
  assert.ok(!/<input/.test(checkbox), '不使用原生 checkbox');
  // Item 106：笔记表格去掉左侧行选择键（选择键是待办「checkbox=完成」专属语义），
  // ObjectTable 的 opt-in 行选择能力保留供待办等对象使用。
  assert.ok(!/\bselectable\b/.test(notesView), 'NotesView 表格不再启用 selectable（Item 106）');
  assert.ok(!notesView.includes('data-table-selection-bar'), '笔记不再有批量选择条');
  assert.ok(!notesView.includes('onSelectionChange'), '笔记不再接线选择回调');
  assert.ok(!notesView.includes('rowSelection'), '笔记不再维护 rowSelection 状态');
});

test('R12: 既有不变量保留（R10 弹层/容器/空态、截断 title、展开行、列配置持久化）', () => {
  // Item 79：列配置/排序入口在工具条（与筛选同层级），表格右侧不再有配置控件。
  const tableConfig = read('src/components/shared/TableConfigControl.tsx');
  assert.ok(!objectTable.includes('data-table-side-panel'));
  assert.ok(!objectTable.includes('data-table-side-toggle'));
  assert.ok(!objectTable.includes('data-table-side-collapse'));
  assert.match(tableConfig, /data-table-config-trigger/);
  assert.match(tableConfig, /data-table-config-panel/);
  assert.match(tableConfig, /data-clear-sorting/);
  assert.ok(!/absolute right-2 top-1 z-10/.test(objectTable), '旧绝对定位控件已移除');
  assert.match(objectTable, /relative hidden min-w-0 overflow-hidden rounded-xl/);
  assert.match(objectTable, /colSpan=\{safeColumns\.length\}[\s\S]{0,140}py-6/, '空态占位保留');
  assert.ok(!/sg-todo-check/.test(objectTable));
  // 展开行 DOM 钩子 + 调用方 isExpanded 驱动
  assert.match(objectTable, /data-subtask-expanded-row=\{rowKeyValue\}/);
  assert.match(objectTable, /row\.getIsExpanded\(\)/);
  // 截断 + title 全文
  assert.match(objectTable, /max-w-0 overflow-hidden/);
  assert.match(objectTable, /col\.cellTitle\?\.\(obj\)/);
  assert.match(objectTable, /title=\{title\}/);
  // 行可达性 + data-object-row
  assert.match(objectTable, /data-object-row=\{rowKeyValue\}/);
  assert.match(objectTable, /tabIndex=\{0\}/);
  // 列配置持久化键与旧数据兼容
  assert.match(model, /COLUMN_CONFIG_PREFIX = 'shiguang_columns_'/);
  assert.match(model, /Array\.isArray\(parsed\.order\)/);
  assert.match(model, /Array\.isArray\(parsed\.hidden\)/);
  assert.match(model, /parseStoredWidths/, 'widths 为可选附加字段');
  // Item 134：待办迁移 DataView（单一表格渲染；旧列偏好键 shiguang_columns_todo 作为内置 table 视图种子并入）
  const todo = read('src/features/todo/TodoView.tsx');
  assert.ok(!todo.includes('rowGroup'), '待办页不再传 rowGroup 分组行');
  assert.match(read('src/components/dataview/dataViewModel.ts'), /`shiguang_columns_\$\{suffix\}`/);
  assert.match(read('src/components/dataview/dataViewModel.ts'), /legacyStorageKeySuffixes/);
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.equal((dvTable.match(/<table\b/g) ?? []).length, 1, 'DataViewTable 单表实现');
  assert.match(todo, /rows=\{todos\}/, '待办页只渲染排序/筛选后的纯数据行');
  // Item 135/136/137：全部对象页（10 页）已迁入 DataView（统一表格实现 DataViewTable；
  // 旧列偏好键 shiguang_columns_* 作为内置 table 视图种子并入 data_views_v2）
  for (const [file, schemaFile] of [
    ['src/features/task/TaskView.tsx', 'src/features/task/taskSchema.ts'],
    ['src/features/note/NotesView.tsx', 'src/features/note/noteSchema.ts'],
    ['src/features/idea/IdeaView.tsx', 'src/features/idea/ideaSchema.ts'],
    ['src/features/bill/BillView.tsx', 'src/features/bill/billSchema.ts'],
    ['src/features/event/EventView.tsx', 'src/features/event/eventSchema.ts'],
    ['src/features/contact/ContactView.tsx', 'src/features/contact/contactSchema.ts'],
    ['src/features/clip/ClipView.tsx', 'src/features/clip/clipSchema.ts'],
    ['src/features/media/MediaView.tsx', 'src/features/media/mediaSchema.ts'],
    ['src/features/custom/GenericObjectView.tsx', 'src/features/custom/customSchema.ts'],
  ] as const) {
    const src = read(file);
    assert.match(src, /<ObjectPage/, `${file} 使用 v3 通用对象页壳`);
    assert.ok(!src.includes('<ObjectTable'), `${file} 不再直接渲染旧 ObjectTable`);
    assert.match(read(schemaFile), /ObjectViewSchema/, `${schemaFile} 提供对象 schema`);
  }
  assert.match(read('src/features/todo/todoSchema.ts'), /ObjectViewSchema/, 'todoSchema 提供对象 schema');
  // 模型模块无 any 逃逸
  assert.ok(!/\bany\b/.test(model), 'objectTableModel 不使用 any');
});
