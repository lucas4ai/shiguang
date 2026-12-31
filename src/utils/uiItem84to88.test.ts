import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeTodoPriority, TODO_PRIORITIES } from '@shiguang/core';
import {
  isColumnSortable,
  isLongContentColumn,
  tableSortValue,
  type ObjectTableColumn,
} from '../components/shared/objectTableModel';

/**
 * Items 84–88 回归锁定（Owner 一批交互统一与简化改造）：
 * 84. 笔记/剪藏整页路由；其余对象共享右侧侧边栏（PC drawer / 移动端 MobileSheet）。
 * 85. 所有字段可点击排序，仅「很长的内容」类字段除外。
 * 86. 筛选回到工具条 Popover（不再占右侧侧边栏）；清理侧边栏冗余说明文字。
 * 87. 设置页精简（去掉空卡片 / 未实现卡片，低频项收进高级折叠）。
 * 88. 待办优先级三档旗标识（高/中/低，默认中档，旧值平滑映射）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const app = read('src/App.tsx');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');
const scaffold = read('src/components/shared/DetailScaffold.tsx');
const listTools = read('src/components/shared/ListTools.tsx');
const tableConfig = read('src/components/shared/TableConfigControl.tsx');
const filters = read('src/components/shared/useObjectFilters.tsx');
const settings = read('src/features/SettingsView.tsx');
const priority = read('src/components/shared/PriorityFlag.tsx');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const todoSchema = read('src/features/todo/todoSchema.ts');
const dvFieldCells = read('src/components/dataview/DataViewFieldCells.tsx');

test('84: 笔记/剪藏走整页；其余对象统一右侧侧边栏（PC drawer / 移动端共享 MobileSheet）', () => {
  assert.match(app, /isFullPageDetailSpec[\s\S]{0,220}SPEC_URNS\.NOTE \|\| specUrn === SPEC_URNS\.CLIP/);
  assert.match(app, /if \(selectedObject && view === paneView && paneView === 'note'\) \{[\s\S]{0,400}<ObjectWorkspace/);
  assert.match(app, /<ObjectDetailDrawer/);
  assert.match(app, /<IdeaDetailView[\s\S]{0,400}onBack=\{closeObjectDetail\}/);
  assert.match(app, /<TaskDetailView[\s\S]{0,400}onBack=\{closeObjectDetail\}/);
  assert.match(app, /<MediaDetail[\s\S]{0,300}onBack=\{closeObjectDetail\}|<DetailScaffold[\s\S]{0,200}onBack=\{closeObjectDetail\}[\s\S]{0,400}<MediaDetail/);
  // Media / Idea / Task 视图本身不再内嵌详情，统一由抽屉承载
  assert.match(app, /selectedObject=\{null\}\s+onBackToList=\{closeObjectDetail\}/);
  assert.match(drawer, /role="dialog"/);
  assert.match(drawer, /data-object-detail-drawer/);
  assert.match(drawer, /<MobileSheet/);
  assert.match(drawer, /dataAttributes=\{\{ 'data-object-detail-sheet': '' \}\}/);
  assert.match(drawer, /DetailPresentationProvider value="drawer"/);
  // 同一套详情容器：DetailScaffold 在抽屉模式显示「关闭」并把滚动权留给自身
  assert.match(scaffold, /data-detail-close=\{inDrawer \? 'true' : undefined\}/);
  assert.match(scaffold, /inDrawer \? '关闭' : backLabel/);
  // 移动端底部 Sheet 遵循 item 82 裁剪：仍走共享 MobileSheet（root overflow hidden）
  const css = read('src/index.css');
  assert.match(css, /\.sg-mobile-sheet-root\s*\{[\s\S]{0,500}overflow:\s*hidden;/);
  assert.match(css, /\.sg-mobile-sheet\.sg-detail-sheet\s*\{/);
});

test('85: 所有字段可点击排序，仅很长的内容类字段除外', () => {
  const col = (key: string, label: string): ObjectTableColumn => ({ key, label, render: () => null });
  assert.equal(isColumnSortable(col('status', '状态')), true);
  assert.equal(isColumnSortable(col('priority', '优先级')), true);
  assert.equal(isColumnSortable(col('tags', '标签')), true);
  assert.equal(isColumnSortable(col('amount', '金额')), true);
  assert.equal(isColumnSortable(col('content', '正文')), false);
  assert.equal(isColumnSortable(col('summary', '摘要')), false);
  assert.equal(isColumnSortable(col('excerpt', '摘录')), false);
  assert.equal(isColumnSortable(col('ocr_text', 'OCR / 转写文本')), false);
  assert.equal(isLongContentColumn(col('content', '内容')), true);
  assert.equal(isLongContentColumn(col('title', '标题')), false);
  // payload 同名字段兜底排序值（含优先级三档权重）
  assert.equal(tableSortValue({ key: 'priority', label: '优先级', render: () => null }, { payload: { priority: 'high' } } as never), 0);
  assert.equal(tableSortValue({ key: 'priority', label: '优先级', render: () => null }, { payload: { priority: 'normal' } } as never), 1);
  assert.equal(tableSortValue({ key: 'priority', label: '优先级', render: () => null }, { payload: { priority: 'low' } } as never), 2);
  assert.equal(tableSortValue({ key: 'amount', label: '金额', render: () => null }, { payload: { amount: 12 } } as never), 12);
  // 表头按钮对可排序列统一渲染
  assert.match(objectTable, /const sortable = column\.getCanSort\(\)/);
  assert.match(objectTable, /data-sort-button=\{column\.id\}/);
  // 表格设置面板去掉冗余提示
  assert.ok(!tableConfig.includes('点击表头排序'));
});

test('86: 筛选入口回到工具条 Popover（不再占右侧侧边栏）+ 侧边栏文案精简', () => {
  assert.ok(!listTools.includes('dock="right"'), '筛选不再 dock 到右侧侧边栏');
  assert.match(listTools, /side="bottom"/);
  assert.match(listTools, /align="end"/);
  assert.match(listTools, /data-list-tools-popover/);
  assert.match(listTools, /className="sg-popover flex w-72 flex-col"/);
  assert.ok(!filters.includes('还没有筛选条件。添加后可即时生效。'));
  assert.match(filters, /暂无筛选条件/);
  // 详情侧边栏清理冗余说明
  assert.ok(!read('src/features/ObjectWorkspace.tsx').includes('未上传时按姓名首字生成文字头像'));
  assert.ok(!read('src/features/ObjectWorkspace.tsx').includes('改动失焦即写入人工 SyncOp'));
  assert.ok(!read('src/components/task/TaskDetailView.tsx').includes('执行完成后可在这里追溯'));
  assert.ok(!read('src/components/idea/IdeaDetailView.tsx').includes('火花 → 孵化中 → 可立项'));
  assert.ok(!read('src/components/ObjectMetaPanel.tsx').includes('人工编辑某个字段后会自动加锁'));
});

test('87: 设置页内容简化（空卡片/未实现卡片移除，低频项收进高级折叠）', () => {
  assert.ok(!settings.includes('data-reminder-notes'), '移除只有标题的「到点提醒」空卡片');
  assert.ok(!settings.includes('多端同步（本版本未实现）</h3>'), '移除未实现的同步大卡片');
  assert.match(settings, /data-sync-channel/);
  // 检索语义 / 外部服务 / OCR 收进「高级」折叠（Item 114：顶部新增外观组，共四组）
  assert.equal((settings.match(/data-settings-group="/g) ?? []).length, 4);
  assert.match(settings, /data-settings-group="appearance"/);
  assert.match(settings, /data-settings-group="data"/);
  assert.match(settings, /data-settings-group="automation"/);
  assert.match(settings, /data-settings-group="advanced"/);
  const advancedIdx = settings.indexOf('data-settings-advanced');
  assert.ok(settings.indexOf('>检索与语义召回</h3>') > advancedIdx, '检索语义在高级折叠内');
  assert.ok(settings.indexOf('<ExternalServicesPanel') > advancedIdx, '外部服务在高级折叠内');
  assert.ok(settings.indexOf('<OcrPanel') > advancedIdx, 'OCR 在高级折叠内');
  assert.ok(!settings.includes('本地存储与无损导出'));
  assert.match(settings, /数据与存储/);
});

test('88: 待办优先级三档旗标识（高/中/低，默认中档，旧值平滑映射）', () => {
  assert.deepEqual([...TODO_PRIORITIES], ['high', 'medium', 'low']);
  assert.equal(normalizeTodoPriority('urgent'), 'high', '旧 urgent → 高');
  assert.equal(normalizeTodoPriority('high'), 'high');
  assert.equal(normalizeTodoPriority('normal'), 'medium', '旧 normal → 中');
  assert.equal(normalizeTodoPriority(undefined), 'medium', '缺省 → 中档');
  assert.equal(normalizeTodoPriority('low'), 'low');
  assert.match(read('packages/core/src/types.ts'), /export type TodoPriority = 'low' \| 'medium' \| 'high';/);
  assert.match(read('src/utils/format.ts'), /high: '高',\s*medium: '中',\s*low: '低'/);
  assert.match(priority, /PriorityFlagBadge/);
  assert.match(priority, /PriorityFlagPicker/);
  assert.match(priority, /import \{ Flag \} from 'lucide-react'/);
  // 列表行 / 卡片 / 表格字段 / 详情 / 新建编辑入口统一用旗标识
  assert.match(objectTable, /PriorityFlagBadge/);
  // Item 134：待办表格/看板优先级旗标由 kind='priority' 的 fieldDisplay 渲染（Flag + 中文标签，高/中/低）
  assert.match(todoSchema, /key: 'priority'[\s\S]{0,120}kind: 'priority'/);
  assert.match(dvFieldCells, /kind === 'priority'/);
  assert.match(dvFieldCells, /Flag/);
  assert.match(todoSchema, /value: 'high', label: '高'/);
  assert.match(read('src/components/todo/TodoRow.tsx'), /PriorityFlagBadge/);
  assert.match(read('src/components/todo/TodoBoardCard.tsx'), /PriorityFlagBadge/);
  assert.match(read('src/components/ObjectCard.tsx'), /PriorityFlagBadge/);
  assert.match(read('src/features/ObjectWorkspace.tsx'), /<PriorityFlagPicker/);
  assert.match(read('src/components/SchemaFieldEditor.tsx'), /<PriorityFlagPicker/);
  // 默认中档
  assert.match(read('src/utils/schemaForm.ts'), /priority: 'medium'/);
  assert.match(read('src/utils/objectDefaults.ts'), /fillDefault\(next, 'priority', 'medium'\)/);
  assert.match(read('server/ai/triage.ts'), /'medium'/);
  assert.match(read('server/ai/prompt.ts'), /"medium"/);
});
