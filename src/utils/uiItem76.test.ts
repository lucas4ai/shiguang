import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 76 回归锁定（移动端体验修复 + 两端共用样式精简）：
 * 1. 日历当日清单 Sheet 不遮挡底部 Tab、支持下滑关闭、明细不分组、无对象类型标签；
 * 2. 日历去掉大标题、月/周分段缩小紧凑；
 * 3. 周视图完整 7 天、00:00–24:00 可滚到底不被截断、删底部说明；
 * 4. 非「记录」页签移动端右下「+」悬浮输入，记录页保留底部输入；
 * 5. 移动端一屏宽不横滑；
 * 6. 看板移动端纵向堆叠/仅看板区域横滑；
 * 7. 推荐词胶囊与输入框留明显间隔；
 * 8. 设置页移动端单列、大触控目标；
 * 9. 设置页精简冗长说明；
 * 10. 带框标签 / chip / pill / 小按钮共享 padding 收窄；
 * 11. 当日清单两端一致不分组无类型标签。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const sheet = read('src/components/shared/MobileSheet.tsx');
const dock = read('src/components/shared/MobileComposerDock.tsx');
const calendar = read('src/components/calendar/Calendar.tsx');
const weekGrid = read('src/components/calendar/WeekGrid.tsx');
const globalCalendar = read('src/features/GlobalCalendarView.tsx');
const scopeComposer = read('src/components/shared/ScopeComposer.tsx');
const captureComposer = read('src/features/CaptureComposer.tsx');
const settings = read('src/features/SettingsView.tsx');
const idea = read('src/features/idea/IdeaView.tsx');
const tokens = read('src/design/designTokens.ts');

test('76-1/11: 当日清单 Sheet 停在底部 Tab 之上 + 下滑跟手关闭 + 保留关闭/遮罩；扁平明细只显示标题+状态/时间', () => {
  assert.match(css, /\.sg-mobile-sheet-root\s*\{\s*bottom:\s*var\(--sg-mobile-tabbar-h/);
  assert.match(css, /--sg-mobile-tabbar-h:\s*calc\(2\.5625rem \+ env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(css, /\.sg-mobile-sheet\s*\{\s*position:\s*relative/);
  assert.match(sheet, /addEventListener\('touchmove', onTouchMove, \{ passive: false \}\)/);
  assert.match(sheet, /event\.preventDefault\(\)/);
  assert.match(sheet, /translateY\(\$\{dragY\}px\)/);
  assert.match(sheet, /offsetRef\.current > threshold \|\| d\.velocity > 0\.55/);
  assert.match(sheet, /setOffset\(0\);/, '未过阈值回弹');
  assert.match(sheet, /onClick=\{onClose\}/, '遮罩点击关闭');
  assert.match(sheet, /onCloseRef\.current\(\)/, 'Esc / 隐藏页签关闭');
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-day-sheet/);
  assert.match(calendar, />\s*关闭\s*</, '保留右上「关闭」');

  // 不分组、只显示标题 + 状态/时间，对象类型标签/胶囊已移除（两端共用 source.renderDayPanel）；
  // Item 113：条目统一由 model.entriesForDay(key)（已按触发时刻稳定排序）提供，仍为扁平列表。
  assert.match(globalCalendar, /model\s*\n?\s*\.entriesForDay\(key\)/);
  assert.ok(!globalCalendar.includes('sortedGroups'), '不再按对象类型分组');
  assert.ok(!globalCalendar.includes('getSpecLabel(urn)} · {list.length}'), '不再有「日程 · 2」分组标题');
  const dayRow = globalCalendar.slice(globalCalendar.indexOf('function DayItemRow'), globalCalendar.indexOf('/** 全 app 日历视图'));
  assert.ok(!/shrink-0 text-meta leading-4 font-medium/.test(dayRow), '明细行不再显示对象类型标签');
  assert.ok(!dayRow.includes('{label && ('), '明细行不再显示字段标签胶囊');
  assert.ok(!/<span className="shrink-0 rounded border border-line bg-surface-muted px-1 text-meta leading-4 text-ink-secondary tabular-nums">\s*\{label\}/.test(globalCalendar), '明细行不再显示字段标签胶囊');
  assert.match(globalCalendar, /data-calendar-day-panel/);
});

test('76-2: 日历去掉大字标题；月/周分段缩小紧凑', () => {
  assert.ok(!globalCalendar.includes('data-mobile-page-title'), '日历页不再渲染 Large Title');
  assert.ok(!/>日历</.test(globalCalendar), '日历页不再有「日历」大字标题');
  assert.match(globalCalendar, /data-calendar-tier/);
  assert.match(css, /main \[data-calendar-tier\] button\s*\{[\s\S]*?height:\s*30px;[\s\S]*?min-height:\s*30px/);
});

test('76-3: 周视图完整 7 天自适应 + 00:00–24:00 可滚到底 + 删除底部说明', () => {
  assert.match(globalCalendar, /const dayCount = 7;/);
  assert.ok(!globalCalendar.includes('narrowDayCount'), '不再窄屏降级为 3 列');
  assert.equal((weekGrid.match(/repeat\(\$\{dayCount\}, minmax\(0, 1fr\)\)/g) ?? []).length, 3);
  assert.match(weekGrid, /24 \* WEEK_HOUR_PX \+ WEEK_MIN_BLOCK_PX/, '末尾小时块不被 24h 容器裁切');
  assert.match(weekGrid, /pb-4 sg-calendar md:pb-0/, '滚动到底留出底部安全间距');
  assert.ok(!weekGrid.includes('在底部输入框说一句'), '删除底部说明文字');
  assert.ok(!weekGrid.includes('Plus'), '不再引用 Plus 图标');
});

test('76-4: 非「记录」页签移动端右下「+」悬浮输入；记录页保留底部输入', () => {
  assert.match(dock, /data-mobile-composer-fab/);
  assert.match(dock, /useMobileViewport/);
  assert.match(dock, /<Plus /);
  assert.match(dock, /<MobileSheet/);
  assert.match(dock, /textarea\?\.focus\(\{ preventScroll: true \}\)/, '展开后自动聚焦输入');
  assert.match(dock, /return desktop \? <div className="shrink-0 pb-0">\{children\}<\/div> : null/, '桌面 dock 默认与 main 同源（Item 114 统一 16px）');
  assert.equal((app.match(/<MobileComposerDock/g) ?? []).length, 6, '对象详情 / 待办 / 类型页 / 对象总览 / 日历 / 检索均接入');
  assert.match(app, /<MobileComposerDock active=\{view === 'calendar'\} desktop=\{false\}>/);
  assert.match(app, /<MobileComposerDock active=\{view === 'objects'\} desktop=\{false\}>/);
  assert.match(app, /<MobileComposerDock active=\{view === 'search'\}>/);
  assert.match(scopeComposer, /isFixed = isSearch && !isMobileViewport/, '手机端 search 不常驻 fixed 输入框');
  // 记录页原底部 ScopeComposer 保持不变
  assert.match(app, /<ScopeComposer\s+scope=\{\{ kind: 'home' \}\}\s+mentionCandidates=\{mentionCandidates\}\s+draftHandleRef=\{draftHandleRef\}\s+visionAvailable=\{visionAvailable !== false\}\s+active=\{view === 'capture'\}/);
});

test('76-5/6: 移动端一屏宽不横滑；看板纵向堆叠或仅局部横向滑动', () => {
  assert.match(css, /\.sg-app-shell,\s*main,\s*\[data-settings-root\],\s*\[data-mobile-objects-overview\],\s*\[data-global-calendar\]\s*\{\s*max-width:\s*100%;\s*overflow-x:\s*clip;/);
  // Item 135：灵感看板迁入 DataViewBoard（列在自身横滑画布内滚动，页面主体不横滑）
  assert.match(idea, /<ObjectPage/, '灵感使用 v3 通用对象页壳');
  assert.match(read('src/components/dataview/DataViewBoard.tsx'), /overflow-x-auto/, '看板横滑限制在看板画布自身');
  const dataView = read('src/design/dataView.ts');
  assert.match(dataView, /scroll: 'flex items-start gap-3 overflow-x-auto/, '看板横滑限制在看板画布自身');
});

test('76-7/8: 推荐词胶囊与输入框留明显间隔；设置页单列、触控目标 ≥44', () => {
  assert.match(captureComposer, /sg-composer-suggestions mb-2/);
  assert.match(css, /\.sg-composer-suggestions\s*\{[\s\S]*?padding-top:\s*0;[\s\S]*?margin-top:\s*0;[\s\S]*?margin-bottom:\s*10px;/);
  assert.ok(!/\.sg-composer-suggestions\s*\{[\s\S]*?margin-top:\s*-7px/.test(css), '不再负 margin 贴住输入框');
  assert.match(css, /\[data-settings-root\] \[data-settings-actions\] \{\s*flex-direction:\s*column;/);
  // Item 162 口径校准（design.md §28.2 / §28.3 · 修 R31 P1-3）：设置按钮热区 40（token）、主操作 44；
  // 开关 label 只包开关（width auto / margin-left auto / 行高 44），不再 row-reverse + width:100%。
  assert.match(css, /\[data-settings-root\] section\[data-settings-group\] button\s*\{\s*min-height:\s*var\(--sg-settings-btn-min-h-mobile\);/);
  assert.match(css, /\[data-settings-root\] label:has\(> input\[type='checkbox'\]\)[\s\S]{0,320}width:\s*auto;[\s\S]{0,120}margin-left:\s*auto;[\s\S]{0,80}min-height:\s*44px/);
  assert.ok(!/\[data-settings-root\] label:has\(> input\[type='checkbox'\]\)\s*\{[^}]*flex-direction:\s*row-reverse/.test(css), '§28.3：移动开关 label 规则已删 row-reverse');
});

test('76-9: 设置页两端精简冗余说明文字', () => {
  assert.ok(!settings.includes('数据 · 自动化 · 高级，日常只需第一组'));
  assert.ok(!settings.includes('BAAI/bge-m3'));
  assert.ok(!settings.includes('手动重建走后端权威'));
  assert.ok(!settings.includes('检索派生索引（search_docs / 倒排 / 文档分词）'));
  assert.ok(!settings.includes('页面开着时每分钟检查一次'));
  assert.ok(!settings.includes('不申请系统通知权限'));
  const daily = read('src/features/settings/DailySweepPanel.tsx');
  assert.ok(!daily.includes('账单永远不会被自动标记已付'));
  const debug = read('src/features/settings/AiDebugLogPanel.tsx');
  assert.ok(!debug.includes('记录你每次输入'));
  const prefs = read('src/features/settings/PreferenceLearningPanel.tsx');
  assert.ok(!prefs.includes('避免跨会话污染'));
});

test('76-10: 带框标签 / chip / pill / 小按钮共享 padding 收窄（两端一致）', () => {
  // Item 150（§21.1.1 硬规则 4）：标签走 --text-tag 11/14/500，移动断点不得覆盖行高，仅 padding 收紧。
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?padding:\s*0 0\.32rem;[\s\S]*?font-size:\s*var\(--text-tag\);[\s\S]*?line-height:\s*var\(--text-tag--line-height\)/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.sg-tag\s*\{[^}]*padding:\s*0 0\.32rem;/);
  assert.match(read('src/components/shared/MetaChip.tsx'), /\$\{RADIUS\.pill\} border px-1\.5 /);
  // Item 119：主操作按钮 13/500 · 桌面 34px（--control-height-lg）· 左右 12px
  assert.match(tokens, /'sg-page-cta inline-flex h-11 sm:h-\[var\(--control-height-lg\)\] shrink-0 items-center justify-center gap-1\.5 rounded-md bg-accent-solid px-3 text-body font-medium /);
  assert.match(captureComposer, /rounded-lg border border-line bg-transparent px-2 py-0\.5/);
  assert.match(calendar, /rounded-md border border-line px-2 py-0\.5/);
  assert.match(weekGrid, /rounded-md border border-line px-2 py-0\.5/);
});

test('76-PC-1/2 + Item79: 表格配置面板归位工具条（与筛选同级）+ 对象类型级统一作用域；表格只呈现字段数据、无分组行', () => {
  const objectTable = read('src/components/shared/ObjectTable.tsx');
  const tableConfig = read('src/components/shared/TableConfigControl.tsx');
  const pageShell = read('src/components/shared/ObjectPageShell.tsx');
  const todo = read('src/features/todo/TodoView.tsx');
  const todoSchema = read('src/features/todo/todoSchema.ts');
  const generic = read('src/features/custom/GenericObjectView.tsx');

  // 面板：工具条配置弹层/Sheet（紧凑宽、统一 6px padding / 8px 间距、按钮式操作、无侧栏 rail）
  assert.match(objectTable, /useTableConfigRegistration\(configDescriptor\)/, 'ObjectTable 把配置入口注册到工具条');
  assert.ok(!objectTable.includes('TableSidePanel'), '表格右侧配置侧栏已移除');
  assert.ok(!objectTable.includes('data-table-side-panel'));
  assert.ok(!objectTable.includes('data-table-side-toggle'));
  assert.ok(pageShell.indexOf('<TableConfigControl') > pageShell.indexOf('{tools}'), '配置入口与筛选同级在工具条');
  assert.match(tableConfig, /className="sg-popover flex w-56 flex-col"/);
  assert.match(tableConfig, /className="flex shrink-0 items-center justify-between gap-1 border-b border-line\/70 px-2 py-1\.5"/);
  assert.match(tableConfig, /className="min-h-0 flex-1 overflow-y-auto p-1\.5"/);
  assert.match(tableConfig, /h-7 w-full items-center gap-1\.5 rounded-md border border-line bg-surface px-2/, '字段/重置操作改为紧凑按钮');
  assert.ok(!objectTable.includes('sg-table-rail-label'), '不再使用竖排文字 rail');
  assert.match(tableConfig, /data-table-config-section="sort"/);
  assert.match(tableConfig, /data-table-config-section="columns"/);

  // Item 79：表格只呈现字段数据，表内不再有分组标题/状态词等非字段文字
  assert.ok(!objectTable.includes('data-table-group-row'), '不再渲染表内分组行');
  assert.ok(!objectTable.includes('rowGroup'), 'ObjectTable 不再支持 rowGroup 分组行');
  // Item 134/136：待办/账单/日程/联系人迁移 DataView（单一表格渲染 `data-dataview-table-grid`；字段由 schema 统一描述）
  assert.match(todo, /<ObjectPage/);
  assert.match(read('src/components/dataview/DataViewTable.tsx'), /data-dataview-table-grid/);
  assert.ok(!todo.includes('rowGroup'), '待办表不再传 rowGroup');
  assert.match(todo, /rows=\{todos\}/);
  assert.match(todoSchema, /fields: TODO_FIELDS|key: 'status'/);
  assert.ok(!todo.includes('SectionGroup'), '待办桌面端不再按分组拆表');
  for (const [file, rowsExpr] of [
    ['src/features/bill/BillView.tsx', 'rows={bills}'],
    ['src/features/event/EventView.tsx', 'rows={events}'],
    ['src/features/contact/ContactView.tsx', 'rows={contacts}'],
  ] as const) {
    const src = read(file);
    assert.match(src, /<ObjectPage/, `${file} 使用 v3 通用对象页壳`);
    assert.ok(src.includes(rowsExpr), `${file} 行数据交 DataView 统一渲染`);
    assert.ok(!src.includes('rowGroup'), `${file} 不再传 rowGroup`);
    assert.ok(!src.includes('SectionGroup'), `${file} 不再按分组拆表`);
  }

  // 统一作用域：同一对象类型共用一份列/排序配置；自定义配方按 specUrn 各自独立
  // Item 134/135/136/137：全部对象页（10 页）统一走 ObjectPage + DataView（单一表格实现 DataViewTable，列偏好落 data_views_v2）
  assert.equal((read('src/components/dataview/DataViewTable.tsx').match(/<table\b/g) ?? []).length, 1, 'DataViewTable 单表实现');
  for (const file of [
    'src/features/todo/TodoView.tsx',
    'src/features/task/TaskView.tsx',
    'src/features/note/NotesView.tsx',
    'src/features/idea/IdeaView.tsx',
    'src/features/bill/BillView.tsx',
    'src/features/event/EventView.tsx',
    'src/features/contact/ContactView.tsx',
    'src/features/clip/ClipView.tsx',
    'src/features/media/MediaView.tsx',
    'src/features/custom/GenericObjectView.tsx',
  ]) {
    const src = read(file);
    assert.match(src, /<ObjectPage/, `${file} 使用 v3 通用对象页壳`);
    assert.ok(!src.includes('<ObjectTable'), `${file} 不再直接渲染旧 ObjectTable`);
    assert.ok(!src.includes('ObjectQuickAdd'), `${file} 不再渲染内联新建输入`);
  }
  assert.match(generic, /buildCustomSchema\(/, '自定义对象 schema 由配方动态生成');
  assert.match(read('src/components/dataview/useDataViewPrefs.ts'), /VIEWS_V2_META_KEY/);
});

test('76-PC-3: 设置页仅保留必要标签/状态，说明性长文案进一步清理（两端）', () => {
  assert.ok(!settings.includes('页面打开时到点弹只读提醒'));
  assert.ok(!settings.includes('单点部署，同一服务的设备共享同一份数据'));
  assert.ok(!settings.includes('复用服务端 GEMINI_API_KEY'));
  assert.ok(!read('src/features/settings/DailySweepPanel.tsx').includes('每天最多一次'));
  assert.ok(!read('src/features/ocr/OcrPanel.tsx').includes('图片已就绪，点「识别文字」'));
  assert.ok(!read('src/features/settings/PreferenceLearningPanel.tsx').includes('手写偏好没有反馈依据，置信度'));
  assert.ok(!read('src/features/custom/IntentRulePanel.tsx').includes('注入 AI 意图分析'));
});

test('76-PC-4: 元数据面板点击非元数据区域关闭 + Esc 关闭（两端一致）', () => {
  // ref 挂在外层 drawer 根节点：backdrop 是容器子节点，不再被焦点陷阱 inert 掉导致点击失效
  assert.match(app, /ref=\{metaDrawerRef\}[\s\S]{0,240}data-object-meta-drawer/);
  assert.match(app, /data-object-meta-drawer[\s\S]{0,400}onClick=\{\(\) => setMetaOpen\(false\)\}/);
  assert.match(app, /useFocusTrap\(metaDrawerRef,\s*\{\s*active: metaOpen,\s*onEscape: \(\) => setMetaOpen\(false\)/);
  // 移动端共用同一 drawer（无独立分支），两端一致
  assert.equal((app.match(/data-object-meta-drawer/g) ?? []).length, 1);
});
