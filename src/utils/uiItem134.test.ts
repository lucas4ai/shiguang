import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { V3_VIEW } from '../design/v3Tokens';
import { VIEW_CONFIG_LIMITS, VIEWS_V2_META_KEY } from './viewConfig';
import { VIEWS_V1_META_KEY } from './viewConfigMigration';

/**
 * Item 134（v3.0 阶段 2 · DataView 基座 + 待办试点）验收回归：
 * A. DataView 全套文件契约（外壳 / 六视图 / 面板 / 字段单元 / 持久化）；
 * B. 数据呈现唯一出口 fieldDisplay（零 raw 值路径，组件不直接读 obj.payload）；
 * C. 四类拖拽 + 实时落位指示 + 键盘可达 + 触控/自动滚动（复用阶段 1 原语）；
 * D. 视图偏好持久化（data_views_v2 + shiguang_view_<urn> + v1 迁移 + 旧偏好种子）；
 * E. ObjectPage 通用壳 + todoSchema + TodoView 瘦身（无内联输入 / 无旧 AppFlowy / 无旧配置控件）；
 * F. 紧凑度量与设计规范一致（表头 34 / 行 36 / padding 12×6 / 6 档字阶 / 控件 28·32 / 面板 300）；
 * G. 规范同步 + 验收文档 + 截图 + metrics 全绿；零新依赖。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel: string) => fs.existsSync(path.join(root, rel));

const design = read('docs/design/design.md');
const arch = read('docs/design/architecture-v3.md');
const acceptance = read('docs/design/ui-item134-acceptance.md');
const metrics = JSON.parse(read('docs/design/ui-item134-shots/metrics.json')) as {
  checks: Record<string, boolean>;
  failedChecks: string[];
  shots: Array<{ name: string; note: string }>;
  views: Record<string, { rawMatches: unknown[] }>;
};
const pkg = JSON.parse(read('package.json')) as { dependencies: Record<string, string> };

const DATAVIEW_FILES = [
  'DataView.tsx',
  'DataViewTabs.tsx',
  'DataViewToolbar.tsx',
  'DataViewTable.tsx',
  'DataViewBoard.tsx',
  'DataViewGallery.tsx',
  'DataViewList.tsx',
  'DataViewFeed.tsx',
  'DataViewTimeline.tsx',
  'DataViewFieldConfig.tsx',
  'DataViewSortPanel.tsx',
  'DataViewFilterPanel.tsx',
  'DataViewEmpty.tsx',
  'DataViewFieldCells.tsx',
  'useDataViewPrefs.ts',
  'dataViewModel.ts',
  'types.ts',
  'DragHandle.tsx',
  'DropIndicator.tsx',
  'useDataViewDrag.tsx',
  'index.ts',
];

test('134-A: DataView 全套文件落库 + 外壳协调（Tabs/Toolbar/六视图/空态/唯一滚动区）', () => {
  for (const file of DATAVIEW_FILES) {
    assert.ok(exists(`src/components/dataview/${file}`), `缺少 src/components/dataview/${file}`);
  }
  const dataView = read('src/components/dataview/DataView.tsx');
  assert.match(dataView, /useDataViewPrefs/);
  assert.match(dataView, /applyViewFilter/);
  assert.match(dataView, /applyViewSort/);
  for (const comp of [
    'DataViewTabs',
    'DataViewToolbar',
    'DataViewTable',
    'DataViewBoard',
    'DataViewGallery',
    'DataViewList',
    'DataViewFeed',
    'DataViewTimeline',
    'DataViewEmpty',
    'DataViewSkeleton',
  ]) {
    assert.match(dataView, new RegExp(`<${comp}\\b|\\b${comp}\\b`), `DataView 未接线 ${comp}`);
  }
  // 唯一滚动容器（布局铁律：页头/标签条/工具栏固定，只有内容区滚动）
  assert.match(dataView, /data-object-content/);
  assert.match(dataView, /overflow-y-auto/);
  assert.match(dataView, /data-dataview-view=\{view\.type\}/);
  // 视图切换滚回顶部
  assert.match(dataView, /bodyRef\.current\.scrollTop = 0/);
  // toolbarExtras 注入（不接管 composer）
  assert.match(dataView, /toolbarExtras\?: \(api: DataViewFilterApi\) => ReactNode/);
  assert.ok(!dataView.includes('ScopeComposer'));
  // 索引导出
  const index = read('src/components/dataview/index.ts');
  for (const name of ['DataView', 'DataViewTabs', 'DataViewTable', 'DataViewBoard', 'useDataViewPrefs', 'FieldCell']) {
    assert.match(index, new RegExp(name));
  }
});

test('134-B: 数据呈现唯一出口 fieldDisplay — 组件零 payload 直读、枚举中文/日期短格式/标签胶囊/子任务计数', () => {
  for (const file of DATAVIEW_FILES.filter((f) => f.endsWith('.tsx'))) {
    const src = read(`src/components/dataview/${file}`);
    assert.ok(!/\.payload\b/.test(src), `${file} 不得直接读取 obj.payload（必须经 fieldDisplay/fieldValueOf）`);
    assert.ok(!src.includes('dangerouslySetInnerHTML'), `${file} 不得直出 HTML`);
  }
  const cells = read('src/components/dataview/DataViewFieldCells.tsx');
  assert.match(cells, /displayOf\(schema, def, obj, ctx\)/);
  assert.match(cells, /kind === 'priority'/);
  assert.match(cells, /kind === 'status' \|\| kind === 'enum'/);
  assert.match(cells, /STATUS_TONE_CLASS/);
  assert.match(cells, /TagChips|chips/);
  assert.match(cells, /tabular-nums/);
  assert.match(cells, /data-field-kind=\{def\.kind\}/);
  // 表格/看板/画廊/列表/动态/时间线都走 FieldCell 或 displayOf
  for (const file of ['DataViewTable.tsx', 'DataViewBoard.tsx', 'DataViewGallery.tsx', 'DataViewList.tsx', 'DataViewFeed.tsx', 'DataViewTimeline.tsx']) {
    const src = read(`src/components/dataview/${file}`);
    assert.ok(src.includes('<FieldCell') || src.includes('displayOf('), `${file} 字段展示未走 fieldDisplay 出口`);
  }
  // todoSchema 字段 options 中文 + 派生只进筛选
  const schema = read('src/features/todo/todoSchema.ts');
  for (const label of ['未开始', '进行中', '已完成', '已取消', '高', '中', '低']) {
    assert.ok(schema.includes(`label: '${label}'`), `todoSchema 缺少中文选项 ${label}`);
  }
  assert.match(schema, /key: 'overdue'[\s\S]{0,120}kind: 'derived'/);
  assert.match(schema, /boardField: 'status'/);
  assert.match(schema, /timelineField: 'due_at'/);
  assert.match(schema, /feedField: 'updated_at'/);
  // 空态文案指向底部输入框（§24.9 / §26.1），无内联输入
  const empty = read('src/components/dataview/DataViewEmpty.tsx');
  assert.match(read('src/components/dataview/DataView.tsx'), /在下方输入框写一句/);
  assert.match(read('src/components/dataview/DataView.tsx'), /没有符合条件的记录/);
  assert.match(read('src/components/dataview/DataView.tsx'), /当前时间范围没有记录/);
  assert.match(empty, /data-dataview-empty=\{variant\}/);
});

test('134-C: 四类拖拽 — 列重排 / 列宽 / 行排序 / 看板跨列 + 实时指示 + 键盘 + 统一原语', () => {
  const table = read('src/components/dataview/DataViewTable.tsx');
  const board = read('src/components/dataview/DataViewBoard.tsx');
  const list = read('src/components/dataview/DataViewList.tsx');
  const fieldConfig = read('src/components/dataview/DataViewFieldConfig.tsx');
  for (const src of [table, board, list, fieldConfig]) {
    assert.match(src, /<DragHandle/);
    assert.match(src, /<DropIndicator/);
    assert.match(src, /useDataViewDrag\(/);
    assert.match(src, /handleHandleKeyDown/);
    assert.match(src, /liveRegion/);
  }
  // ① 列重排（表头手柄 + 竖线指示 + 标题锁定）
  assert.match(table, /axis: 'x'/);
  assert.match(table, /dataAttributes=\{\{ 'data-col-drop': 'true' \}\}/);
  assert.match(table, /reorderKeysByBoundary/);
  assert.match(table, /data-drag-row/);
  assert.match(table, /data-column-key=\{def\.key\}/);
  assert.match(table, /\[titleKey\]/);
  // ② 列宽拖拽（8px 手柄 + 竖线 + px tooltip + 双击/Enter 自适应 + 键盘 ±8/Shift 32）
  assert.match(table, /data-col-resize-handle=\{def\.key\}/);
  assert.match(table, /cursor-col-resize/);
  assert.match(table, /'data-col-resize-indicator': resize\.key/);
  assert.match(table, /data-col-resize-tooltip/);
  assert.match(table, /onDoubleClick=\{\(event\) => \{[\s\S]{0,200}autoFitColumnWidth/);
  assert.match(table, /event\.shiftKey \? 32 : 8/);
  assert.match(table, /autoFitColumnWidth/);
  // ③ 行顺序（手柄起拖 + 横线 + manualOrder + 有排序时禁用）
  assert.match(table, /axis: 'y'/);
  assert.match(table, /updateManualOrderForMove/);
  assert.match(table, /dataAttributes=\{\{ 'data-row-drop': 'true' \}\}/);
  assert.match(table, /canReorderRows[\s\S]{0,160}\(view\.sort\?\.length \?\? 0\) === 0/);
  assert.match(list, /updateManualOrderForMove/);
  assert.match(list, /data-list-row/);
  // ④ 看板跨列（写回字段 + 目标列高亮 + 插入线 + 跟手浮层 + 列内 manualOrder + 分批 + 键盘 ←→↑↓）
  assert.match(board, /onMutate \?\? schema\.writeField/);
  assert.match(board, /targetBorder/);
  assert.match(board, /data-board-target/);
  assert.match(board, /dataAttributes=\{\{ 'data-board-drop': col\.value \}\}/);
  assert.match(board, /data-drag-overlay/);
  assert.match(board, /updateManualOrderForMove/);
  assert.match(board, /data-board-collapse=\{col\.value\}/);
  assert.match(board, /data-board-more=\{col\.value\}/);
  assert.match(board, /显示更多/);
  assert.match(board, /ArrowUp' \|\| event\.key === 'ArrowDown'/);
  assert.match(board, /data-board-empty-column/);
  assert.match(board, /sg-drag-source/);
  // 阶段 1 统一手势参数未被复制改写（复用 useDataViewDrag 的 6px / 220ms / Esc / 自动滚动）
  const dragHook = read('src/components/dataview/useDataViewDrag.tsx');
  assert.match(dragHook, /threshold: 6/);
  assert.match(dragHook, /longPressMs: 220/);
  assert.match(dragHook, /autoscrollZone: 40/);
  assert.match(dragHook, /aria-live="polite"/);
  // 字段配置拖拽（面板项间横线）
  assert.match(fieldConfig, /'data-field-drop': 'true'/);
  assert.match(fieldConfig, /stepFieldKey/);
});

test('134-D: 视图偏好 — data_views_v2 + 当前视图键 + v1 迁移 + 旧偏好种子 + 删除守卫（Item 146 校准：所有视图可删，至少留 1）', () => {
  const prefs = read('src/components/dataview/useDataViewPrefs.ts');
  assert.match(prefs, /readViewsV2\(repository, \{/);
  assert.match(prefs, /legacyColumns: legacyColumnsOrder/);
  assert.match(prefs, /converge/);
  assert.match(prefs, /migrateViewsV2\(schemaNow, list, seed/);
  assert.match(prefs, /VIEWS_V2_META_KEY/);
  assert.match(prefs, /repository\.setMeta\(VIEWS_V2_META_KEY, snapshot\)/);
  assert.match(prefs, /getObjectViewStorageKey/);
  assert.match(prefs, /legacyStorageKeySuffixes/);
  // Item 146：删除只看数量不看 id 前缀（默认视图亦可删，至少保留 1 个）
  assert.ok(!/isBuiltinViewId\(id\)\) return/.test(prefs), '不得再用 isBuiltinViewId 禁止删除');
  assert.match(prefs, /viewDeleteGuard\(current, id\)/);
  assert.match(prefs, /ensureDefaultViews\(schemaNow, current, seed/);
  assert.match(prefs, /defaultViewIdForSchema/);
  assert.match(prefs, /schedulePersist/);
  assert.match(prefs, /patch\.sort && patch\.sort\.length > 0\) delete merged\.manualOrder/);
  const model = read('src/components/dataview/dataViewModel.ts');
  assert.match(model, /BUILTIN_VIEW_TYPES/);
  assert.match(model, /id: 'table'/);
  assert.match(model, /id: 'board'/);
  assert.match(model, /id: 'timeline'/);
  assert.match(model, /defaultViewsForSchema/);
  assert.match(model, /migrateViewsV2/);
  assert.match(model, /VIEW_DELETE_GUARD_MESSAGE = '至少保留 1 个视图'/);
  assert.match(model, /shiguang_columns_\$\{/);
  assert.match(model, /shiguang_board_\$\{/);
  assert.match(model, /sanitizeViewForSchema/);
  assert.match(model, /VIEW_CONFIG_LIMITS\.maxManualOrder/);
  // 键名常量同源（阶段 1）
  assert.equal(VIEWS_V2_META_KEY, 'data_views_v2');
  assert.equal(VIEWS_V1_META_KEY, 'appflowy_views_v1');
  assert.ok(exists('src/utils/viewConfigMigration.ts'));
  // 视图标签条：6 类型 + 重命名 + 复制 + 删除 + 溢出 + 新增面板
  const tabs = read('src/components/dataview/DataViewTabs.tsx');
  assert.match(tabs, /role="tab"/);
  assert.match(tabs, /aria-selected=\{active\}/);
  assert.match(tabs, /tabIndex=\{active \? 0 : -1\}/);
  assert.match(tabs, /data-dataview-tab-rename/);
  assert.match(tabs, /data-tab-action="rename"/);
  assert.match(tabs, /data-tab-action="duplicate"/);
  assert.match(tabs, /data-tab-action="delete"/);
  // Item 154：删除守卫走 viewDeleteGuard（不再按 id 前缀「内置视图不可删除」）；仅剩 1 个时禁用 + 可见文案
  assert.ok(!tabs.includes('isBuiltinViewId'), '删除不得再用 isBuiltinViewId 禁用');
  assert.match(tabs, /viewDeleteGuard\(views, menuView\.id\)/);
  assert.match(tabs, /disabled=\{!deleteGuard\.allowed\}/);
  assert.match(tabs, /data-tab-delete-hint/);
  assert.match(tabs, /data-dataview-views-menu/);
  assert.match(tabs, /data-dataview-create-panel/);
  assert.match(tabs, /BUILTIN_VIEW_TYPES\.map/);
  assert.match(tabs, /viewTypeAvailability\(schema, type\)/);
  assert.match(tabs, /maxWidth: V3_VIEW\.tabMaxWidth/);
});

test('134-E: ObjectPage 通用壳 + TodoView 试点瘦身（无内联输入 / 无旧 AppFlowy / 无旧配置控件 / 不接管 composer）', () => {
  const page = read('src/features/ObjectPage.tsx');
  assert.match(page, /<DataView/);
  assert.match(page, /data-object-page-header/);
  assert.match(page, /text-hero font-semibold/);
  assert.match(page, /data-page-count/);
  assert.match(page, /data-object-create/);
  assert.match(page, /DENSITY\.button\.primary/);
  assert.match(page, /flex h-full min-h-0 min-w-0 flex-col/);
  assert.ok(!page.includes('ScopeComposer'), 'ObjectPage 不接管底部 composer');
  assert.ok(!page.includes('<textarea'), 'ObjectPage 无内联输入');

  const todo = read('src/features/todo/TodoView.tsx');
  assert.match(todo, /import \{ ObjectPage \} from '\.\.\/ObjectPage'/);
  assert.match(todo, /createTodoSchema\(\{ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded \}\)/);
  assert.match(todo, /<ObjectPage/);
  assert.match(todo, /schema=\{schema\}/);
  assert.match(todo, /rows=\{todos\}/);
  assert.match(todo, /toolbarExtras=\{toolbarExtras\}/);
  assert.match(todo, /createLabel="新建待办"/);
  assert.match(todo, /TodoQuickFilters/);
  assert.match(todo, /focusBottomComposer/);
  assert.ok(!/<TodoQuickAdd/.test(todo), '待办页不再渲染内联输入');
  assert.ok(!/<QuickAddShell/.test(todo) && !/from '[^']*QuickAddShell'/.test(todo));
  assert.ok(!todo.includes('AppFlowyView'));
  assert.ok(!todo.includes('TodoBoardConfigControl'));
  assert.ok(!todo.includes('TableConfigControl'));
  assert.ok(!todo.includes('ObjectTable'));
  assert.ok(!todo.includes('useObjectFilters'));
  // 兼容 re-export 保持 App import 路径稳定
  const shim = read('src/features/TodoView.tsx');
  assert.match(shim, /export \{ TodoView/);
  // 快捷筛选条（统一工具栏固定区）
  const qf = read('src/features/todo/TodoQuickFilters.tsx');
  assert.match(qf, /data-todo-quick-filters/);
  assert.match(qf, /data-todo-quick-status=\{option\.value\}/);
  assert.match(qf, /aria-pressed=\{active\}/);
  assert.match(qf, /name="todo-priority-quick"/);
  assert.match(qf, /api\.clearFilters/);
  // Item 164：旧实现死文件已删除（Owner 批准）
  for (const old of [
    'src/components/todo/TodoQuickAdd.tsx',
    'src/components/todo/TodoBoardConfigControl.tsx',
    'src/components/shared/ObjectTable.tsx',
    'src/features/views/AppFlowyViewContent.tsx',
  ]) {
    assert.ok(!exists(old), `Item 164：旧文件应已删除：${old}`);
  }
});

test('134-F: 紧密度量 + 六档字阶 + 控件 28/32 + 面板 300，无样式漂移', () => {
  assert.deepEqual(V3_VIEW.table, { headerHeight: 34, rowHeight: 36, compactRowHeight: 32, cellX: 12, cellY: 6 });
  assert.equal(V3_VIEW.toolbarControlHeight, 28);
  assert.equal(V3_VIEW.searchHeight, 32);
  assert.equal(V3_VIEW.panelWidth, 300);
  const table = read('src/components/dataview/DataViewTable.tsx');
  assert.match(table, /V3_VIEW\.table\.headerHeight/);
  assert.match(table, /V3_VIEW\.table\.compactRowHeight/);
  assert.match(table, /V3_VIEW\.table\.cellX/);
  assert.match(table, /V3_VIEW\.table\.cellY/);
  assert.match(table, /data-header-height=\{headerHeight\}/);
  assert.match(table, /data-row-height=\{rowHeight\}/);
  assert.match(table, /data-density=\{view\.density\}/);
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.match(toolbar, /height: V3_VIEW\.searchHeight/);
  assert.match(toolbar, /button[\s\S]{0,400}h-7|\binline-flex h-7 shrink-0 items-center/);
  assert.match(toolbar, /data-dataview-toolbar-btn="filter"/);
  assert.match(toolbar, /data-dataview-toolbar-btn="sort"/);
  assert.match(toolbar, /data-dataview-toolbar-btn="fields"/);
  assert.match(toolbar, /data-dataview-density=\{option\.value\}/);
  assert.match(toolbar, /data-dataview-card-size=\{size\}/);
  assert.match(toolbar, /minHeight: V3_VIEW\.toolbarHeight/);
  const panels = [
    read('src/components/dataview/DataViewFieldConfig.tsx'),
    read('src/components/dataview/DataViewSortPanel.tsx'),
    read('src/components/dataview/DataViewFilterPanel.tsx'),
  ];
  for (const src of panels) assert.match(src, /w-\[300px\]/);
  const config = read('src/components/dataview/DataViewFieldConfig.tsx');
  assert.match(config, /view\.type === 'table' \|\| view\.type === 'list'/);
  assert.match(config, /data-field-visible=\{def\.key\}/);
  assert.match(config, /data-field-width=\{def\.key\}/);
  assert.match(config, /data-field-reset/);
  const sort = read('src/components/dataview/DataViewSortPanel.tsx');
  assert.match(sort, /VIEW_CONFIG_LIMITS\.maxSortRules/);
  assert.match(sort, /data-sort-direction=\{index\}/);
  assert.match(sort, /aria-label=\{`排序方向/);
  assert.match(sort, /data-sort-add/);
  // 面板 Esc / 点击外部关闭
  assert.match(toolbar, /event\.key === 'Escape'/);
  assert.match(toolbar, /window\.addEventListener\('mousedown', onDown\)/);
  // 字阶：dataview 组件只用 6 档语义 token（零任意 px / 无 13·15 / 无 dark:text-slate-950）
  for (const file of DATAVIEW_FILES.filter((f) => f.endsWith('.tsx'))) {
    const src = read(`src/components/dataview/${file}`);
    assert.ok(!/text-\[[0-9]+(px|rem)\]/.test(src), `${file} 存在任意字号字面量`);
    assert.ok(!/text-(2xs|3xs)\b/.test(src), `${file} 使用已删除装饰字号档`);
    assert.ok(!/dark:text-slate-950/.test(src), `${file} 存在暗色对比度反模式（R31 P1-1）`);
    assert.ok(!/tabular-nums text-label|text-label tabular-nums/.test(src), `${file} 表格数字列不得用 12px`);
  }
  assert.equal(VIEW_CONFIG_LIMITS.maxSortRules, 3);
  assert.equal(VIEW_CONFIG_LIMITS.columnMinWidth, 56);
  assert.equal(VIEW_CONFIG_LIMITS.columnMaxWidth, 480);
});

test('134-G: 规范同步 + 验收文档 + 截图 / metrics 全绿 + 零新依赖', () => {
  // 规范同步
  assert.match(design, /### 24\.12 Item 134 落地记录/);
  assert.match(design, /内置视图 id（Item 134 落库）/);
  assert.match(design, /旧键短名兼容（Item 134 落库）/);
  assert.match(design, /排序 \/ 筛选落库（Item 134 落库）/);
  assert.match(arch, /已完成（Item 134 落库）/);
  assert.match(arch, /legacyStorageKeySuffixes/);
  // 验收文档
  assert.match(acceptance, /Item 134/);
  assert.match(acceptance, /data_views_v2/);
  assert.match(acceptance, /verify-item134-cdp/);
  assert.match(acceptance, /四类拖拽/);
  assert.match(acceptance, /遗留/);
  // metrics 全绿
  assert.deepEqual(metrics.failedChecks, []);
  const failed = Object.entries(metrics.checks).filter(([, v]) => !v).map(([k]) => k);
  assert.deepEqual(failed, [], `metrics 未通过项：${failed.join(', ')}`);
  assert.ok(Object.keys(metrics.checks).length >= 40, 'metrics 断言数量不足');
  assert.ok(metrics.shots.length >= 14, '截图数量不足');
  for (const id of ['table', 'board', 'gallery', 'list', 'feed', 'timeline']) {
    assert.deepEqual(metrics.views[id]?.rawMatches, [], `${id} 视图存在 raw 值`);
  }
  for (const shot of metrics.shots) {
    assert.ok(exists(`docs/design/ui-item134-shots/${shot.name}.png`), `缺少截图 ${shot.name}.png`);
  }
  // 六视图截图 + 深浅 + 拖拽 + 面板 + 手机
  assert.ok(exists('docs/design/ui-item134-shots/pc-1440-light-view-table.png'));
  assert.ok(exists('docs/design/ui-item134-shots/pc-1440-dark-table.png'));
  assert.ok(exists('docs/design/ui-item134-shots/pc-drag-01-column-reorder-indicator.png'));
  assert.ok(exists('docs/design/ui-item134-shots/mobile-390-light-table-cards.png'));
  // 零新依赖
  for (const dep of ['@tanstack/react-table', '@dnd-kit/core', 'lucide-react', 'react']) {
    assert.ok(dep in pkg.dependencies, `缺少既有依赖 ${dep}`);
  }
  for (const banned of ['ag-grid-community', 'react-data-grid', 'vitest', '@testing-library/react', 'zustand', 'framer-motion']) {
    assert.ok(!(banned in pkg.dependencies), `禁止新增依赖 ${banned}`);
  }
  // CDP 脚本存在且覆盖关键段
  const cdp = read('scripts/verify-item134-cdp.mjs');
  assert.match(cdp, /appflowy_views_v1/);
  assert.match(cdp, /data-col-drop/);
  assert.match(cdp, /data-col-resize-indicator/);
  assert.match(cdp, /data-row-drop/);
  assert.match(cdp, /data-board-drop/);
  assert.match(cdp, /data-drop-target/);
  assert.match(cdp, /data-dataview-table-cards/);
});
