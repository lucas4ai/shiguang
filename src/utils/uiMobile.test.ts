import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R14/R15/R16 回归锁定：移动端 Apple HIG 适配 + 多轮「再收紧一档」。
 *
 * R16（Owner 二次反馈）：对象类型页不再显示页内对象名标题（改由底部「对象」Tab 显示当前对象名并高亮）、
 * 视图切换器紧凑分段（轨道 36 / 段高 32 / 热区 40）、工具按钮视觉 36 + 热区 40、标签 chip / 卡片 / 列表行 /
 * 日历格 / Sheet 头部底部再收、Composer 更矮更贴底（16px 输入）；关键可点目标统一 ≥40px。
 * 桌面端（≥768）行为由既有 R9/R10/R12/R13 测试继续覆盖。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const search = read('src/features/SearchView.tsx');
const calendar = read('src/components/calendar/Calendar.tsx');
const calendarPage = read('src/features/GlobalCalendarView.tsx');
const home = read('src/features/home/RecordPage.tsx');
const settings = read('src/features/SettingsView.tsx');
const todo = read('src/features/todo/TodoView.tsx');
const dvTable = read('src/components/dataview/DataViewTable.tsx');
const notes = read('src/features/note/NotesView.tsx');
const noteSchemaSrc = read('src/features/note/noteSchema.ts');
const ideaSchemaSrc = read('src/features/idea/ideaSchema.ts');
const idea = read('src/features/idea/IdeaView.tsx');
const modal = read('src/features/ObjectFormModal.tsx');
const sheet = read('src/components/shared/MobileSheet.tsx');
const tabBar = read('src/components/MobileTabBar.tsx');
const underlineTabs = read('src/components/UnderlineTabBar.tsx');
const composer = read('src/features/CaptureComposer.tsx');

test('R15/R16（Item 117 校准）: 手机断点与桌面同一套字号阶梯（meta 11 / label 12 / body 13 / title 14 / input 16 / hero 20），仅输入 16px 平台例外', () => {
  const mediaIdx = css.indexOf('Item 117 手机断点');
  assert.ok(mediaIdx > 0, 'index.css 缺少 Item 117 手机断点区段');
  const tail = css.slice(mediaIdx);
  assert.match(tail, /@media \(max-width: 767px\)/);
  // 手机断点不再覆盖 --text-*（全站同规范）
  assert.ok(!/--text-(meta|label|body|title|strong|hero|display|section|reading|ui|brand):\s*\d+px/.test(tail.slice(0, tail.indexOf('底部 Tab Bar'))), '手机断点不得覆盖语义字号数值');
  assert.match(css, /:root\s*\{[\s\S]*?--sg-text-display:\s*var\(--text-display\)/, ':root 别名同源（手机不重复数值）');
  assert.match(tail, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(tail, /\.sg-composer-shell \.sg-composer-textarea[\s\S]{0,80}font-size:\s*var\(--sg-text-strong\)/);
  const theme = css.slice(css.indexOf('@theme'), css.indexOf('/* docs/design/design.md v1.1 §8'));
  assert.match(theme, /--text-meta:\s*12px/);
  assert.match(theme, /--text-label:\s*12px/);
  assert.match(theme, /--text-body:\s*14px/);
  assert.match(theme, /--text-display:\s*18px/);
  assert.match(theme, /--text-hero:\s*20px/);
  assert.match(tail, /\.sg-large-title\s*\{[\s\S]*?font-size:\s*var\(--sg-text-hero\)/);
  // R16 Sheet：顶圆角 14 / 78dvh / 拖拽条 28×3
  assert.match(css, /\.sg-mobile-sheet\s*\{[\s\S]*?max-height:\s*78dvh/);
  assert.match(css, /\.sg-mobile-sheet\s*\{[\s\S]*?border-radius:\s*14px 14px 0 0/);
  assert.match(css, /\.sg-mobile-sheet__handle\s*\{[\s\S]*?width:\s*28px;[\s\S]*?height:\s*3px/);
  // iOS 开关 44×26 + 设置卡片 8/10 padding + 开关行 36 高
  assert.match(css, /\[data-settings-root\] input\[type='checkbox'\]\s*\{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*26px/);
  assert.match(css, /\[data-settings-root\] section\[data-settings-group\] > section[\s\S]{0,200}padding:\s*var\(--sg-card-pad\)/);
  assert.match(css, /label:has\(> input\[type='checkbox'\]\)[\s\S]{0,260}min-height:\s*44px/);
});

test('R16: 关键可点目标统一 ≥40（视觉 32–36 用伪元素扩热区）；Tab Bar 40、列表行 44–48、Composer 贴底 6px', () => {
  const touchIdx = css.indexOf('触摸目标与间距（R15 再收紧一档）');
  assert.ok(touchIdx > 0, '缺少 R15 触摸目标区段');
  const touch = css.slice(touchIdx, touchIdx + 1400);
  assert.match(touch, /min-height:\s*40px/);
  assert.match(touch, /\[data-object-row\],[\s\S]*?min-height:\s*44px/);
  const r16 = css.slice(css.indexOf('R16 移动端原生小屏尺寸再收一轮'));
  assert.ok(r16.length > 0, '缺少 R16 移动端区段');
  // Tab Bar 40 高 + 图标 18 + 浮层偏移 2.625rem
  assert.match(r16, /\[data-mobile-tabbar\] button\s*\{\s*min-height:\s*40px/);
  assert.match(r16, /\.sg-tab-icon\s*\{[\s\S]*?width:\s*var\(--sg-icon-lg\);\s*height:\s*var\(--sg-icon-lg\)/);
  assert.match(r16, /\.sg-toast-host\s*\{\s*bottom:\s*calc\(2\.625rem \+/);
  assert.match(r16, /\.sg-fixed-bottom\s*\{\s*bottom:\s*calc\(2\.625rem \+/);
  // Composer 与 Tab Bar 间隙 6px
  assert.match(r16, /\.sg-safe-bottom\s*\{\s*padding-bottom:\s*0\.25rem/);
  // 紧凑分段控件：轨道 36（padding 2 + 段 32）+ 热区 40
  assert.match(underlineTabs, /sg-segment /);
  assert.match(underlineTabs, /sg-segment__item /);
  assert.match(r16, /\.sg-segment \.sg-segment__item\s*\{[\s\S]*?height:\s*32px;[\s\S]*?min-height:\s*32px;[\s\S]*?min-width:\s*40px/);
  assert.match(r16, /\.sg-segment \.sg-segment__item::after\s*\{[\s\S]*?inset:\s*-4px -1px/);
  // 工具按钮视觉 36 + 热区 40
  assert.match(r16, /\[data-object-toolbar\] button:not\(\[role='tab'\]\)[\s\S]{0,320}height:\s*36px;/);
  assert.match(r16, /\[data-object-toolbar\] button:not\(\[role='tab'\]\)::after[\s\S]{0,320}inset:\s*-2px/);
  // Composer：圆角 12、输入区 2.5rem、底部条 64、图标按钮 36 + 热区 40
  assert.match(r16, /\.sg-composer-shell\s*\{\s*border-radius:\s*12px/);
  assert.match(r16, /\.sg-composer-shell\[data-variant='full'\] \.sg-composer-textarea\s*\{[\s\S]*?height:\s*2\.5rem/);
  assert.match(r16, /\[data-variant='bottom'\] \.sg-composer-card\s*\{[\s\S]*?min-height:\s*64px/);
  assert.match(r16, /\.sg-composer-icon-btn\s*\{[\s\S]*?width:\s*34px;[\s\S]*?height:\s*34px[\s\S]*?border-radius:\s*9px/);
  assert.match(r16, /\.sg-composer-icon-btn::after\s*\{[\s\S]*?inset:\s*-3px/);
  assert.match(composer, /px-2\.5 sm:px-5 pt-0\.5 pb-0/);
});

test('R16: 导航 — 底部 4 项「记录 / 检索 / 日历 / 对象」；对象 Tab 显示当前对象名并保持高亮，返回总览恢复「对象」', () => {
  assert.match(read('src/utils/mobileNav.ts'), /MOBILE_TAB_IDS = \['capture', 'search', 'calendar', 'objects'\]/);
  assert.ok(!fs.existsSync(path.join(root, 'src/components/MobileMorePage.tsx')), '旧「更多」页已移除');
  assert.ok(!app.includes('MobileMorePage'), 'App 不再挂载 MobileMorePage');
  assert.match(tabBar, /data-mobile-tabbar/);
  assert.match(tabBar, /min-h-10/);
  assert.match(tabBar, /sg-tab-icon/);
  assert.match(tabBar, /activeObjectChild/);
  assert.match(tabBar, /objectsItem\?\.children\?\.find\(\(child\) => child\.id === activeId\)/);
  assert.match(tabBar, /const label = showChild \? activeObjectChild\.label : entry\.label/);
  assert.match(tabBar, /data-mobile-tab-label=\{label\}/);
  // 对象总览页（手机）：对象类型行 + 收件箱 + 工具；桌面对象浏览器原样保留
  const overview = app.slice(app.indexOf('data-mobile-objects-overview'), app.indexOf('data-desktop-objects-browser'));
  assert.match(overview, /data-mobile-object-type=/);
  assert.match(overview, /data-mobile-objects-tool="pending"/);
  assert.match(overview, /待确认/);
  assert.match(overview, /历史/);
  assert.match(overview, /回收站/);
  assert.match(overview, /设置/);
  assert.match(overview, /快捷键/);
  assert.match(app, /const mobileRowClass =\s*\n?\s*'flex min-h-10 w-full items-center/);
  assert.match(app, /data-desktop-objects-browser className="hidden space-y-3 sm:space-y-5 md:block"/);
});

test('R16: 对象类型页不再渲染页内对象名标题（只有紧凑固定工具栏）', () => {
  // Item 164：旧 ObjectPageShell 已删；对象页统一 ObjectPage + DataView（无对象名标题 / 无 Large Title）
  const objectPage = read('src/features/ObjectPage.tsx');
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.ok(!objectPage.includes('data-mobile-page-title'), 'ObjectPage 无手机对象名标题');
  assert.ok(!objectPage.includes('sg-large-title'), 'ObjectPage 不使用 Large Title');
  assert.ok(!dvTable.includes('data-mobile-page-title') && !dvTable.includes('titleCollapsed'));
  assert.ok(!calendarPage.includes('sg-large-title'), '日历页移除「日历」大字标题（R19）');
  assert.match(objectPage, /data-object-page-header/);
  assert.match(objectPage, /data-object-create/);
  // 非对象类型页（首页 / 设置 / 日历 / 检索 / 对象总览）保留 Large Title
  assert.match(home, /data-mobile-page-title/);
  assert.match(home, /sg-large-title/);
  assert.match(settings, /sg-large-title/);
  assert.match(search, /sg-large-title/);
});

test('R15/R16: 底部 Sheet 共享基座（Drag 指示条 + 安全区 + portal + Esc/点外关闭），筛选 / 检索类型 / 日历清单复用', () => {
  assert.match(sheet, /createPortal/);
  assert.match(sheet, /sg-mobile-sheet__handle/);
  assert.match(sheet, /role="dialog"/);
  assert.match(sheet, /aria-modal="true"/);
  assert.match(sheet, /event\.key !== 'Escape'/);
  // Item 164：旧 ListTools 已删；移动 Sheet 基座由日历 / 搜索 / 详情抽屉复用
  assert.match(read('src/components/shared/ObjectDetailDrawer.tsx'), /MobileSheet|ObjectDetail/);
  assert.match(search, /<MobileSheet/);
  assert.match(search, /data-search-filter-trigger/);
  assert.match(search, /data-search-filter-sheet/);
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-day-sheet/);
});

test('R16: 对象列表更密 — 待办 44 行卡片 + 标签（≤2）；笔记 / 灵感 48 行只留标题 / 摘要一行 / 时间', () => {
  // Item 134：待办手机卡片降级迁入 DataViewTable <md 分支（min-h-11 行 + 同一 fieldDisplay 出口）
  assert.match(dvTable, /data-dataview-table-cards/);
  assert.match(dvTable, /min-h-11/);
  assert.ok(!todo.includes('data-todo-mobile-group'), 'Item 79：手机降级的表格视图不再叠加分组标题（已完成等状态由行内字段体现）');
  assert.match(read('src/components/dataview/DataViewFieldCells.tsx'), /maxShown|chips/);
  assert.match(dvTable, /rounded-xl border border-line bg-surface md:hidden/, '手机降级为纯数据卡片列表（无分组标题）');
  // Item 135：笔记 / 灵感手机卡片降级统一由 DataViewTable <md 分支产出（标题 + 非空字段 ≤4）
  assert.match(notes, /<ObjectPage/, '笔记使用 v3 通用对象页壳');
  assert.match(dvTable, /const cardMeta = metaFields[\s\S]{0,240}\.slice\(0, 4\)/, '手机卡片：标题 + 非空 meta ≤4');
  assert.match(noteSchemaSrc, /key: 'summary'[\s\S]{0,120}kind: 'longtext'/, '笔记摘要字段供卡片降级');
  assert.match(ideaSchemaSrc, /key: 'content'[\s\S]{0,120}kind: 'longtext'/, '灵感摘要字段供卡片降级');
  assert.match(idea, /<ObjectPage/, '灵感使用 v3 通用对象页壳');
  // 标签 chip 内边距收紧（Item 150：断点不得覆盖 tag 行高，全站 11/14；已删 0.95rem）
  assert.match(css, /\.sg-tag\s*\{[^}]*padding:\s*0 0\.32rem;/);
  assert.ok(!/\.sg-tag\s*\{[^}]*line-height:\s*0\.95rem/.test(css), '移动断点不得覆盖 .sg-tag 行高（§21.1.1 fs-11 例外登记）');
});

test('R16: 检索页手机端 — 类型筛选进 Sheet + 结果 / 推荐行精简 + 间距收紧（pb-16 悬浮入口）', () => {
  assert.match(search, /data-search-filter-trigger/);
  assert.match(search, /line-clamp-1 md:line-clamp-2/);
  assert.match(search, /hidden[^"]*md:inline-flex/);
  assert.match(search, /data-search-filter-option/);
  assert.match(search, /pb-16/);
  assert.match(search, /gap-2 sm:grid-cols-2/);
});

test('R16: 日历手机端 — 默认月历 + 紧凑格 44px（Item 113：农历/节日/休班 + 类型图标）+ 点日期底部 Sheet 看当日清单', () => {
  assert.match(calendarPage, /return 'month'/);
  assert.match(calendar, /data-calendar-compact/);
  assert.match(calendar, /min-h-\[44px\]/);
  assert.match(calendar, /source\.renderDot/);
  assert.match(calendarPage, /renderDot:/);
  assert.match(calendar, /data-calendar-day-sheet/);
  // Item 113：手机紧凑月历补齐农历/节气/节假日 + 类型图标聚合（旧 3px 色点降为缺省回落）。
  assert.match(calendar, /source\.renderCompactDateLabel/);
  assert.match(calendar, /source\.renderCompactCellContent/);
  assert.match(calendarPage, /renderCompactCellContent:/);
  assert.match(calendarPage, /CalendarCellGroupsCompact/);
});

test('R16: 灵感图谱手机端降级为精简列表；新建对象手机端为紧凑底部 sheet（88dvh / 顶圆角 14）', () => {
  assert.match(idea, /useMobileViewport/);
  assert.match(idea, /data-idea-graph-mobile-fallback/);
  // Item 135：图谱例外视图移动端降级为精简列表（标题 + 成熟度 + 时间，走 fieldDisplay）
  assert.match(idea, /fieldDisplay\(statusFieldDef, ideaMaturityOf\(obj\)\)/);
  assert.match(idea, /data-idea-graph-mobile-fallback[\s\S]{0,900}data-object-row=/);
  assert.match(idea, /lazy\(\(\) =>/, '图谱仍按需懒加载（不进首屏 bundle）');
  assert.match(modal, /h-\[88dvh\]/);
  assert.match(modal, /rounded-t-xl/);
  assert.match(modal, /sg-mobile-sheet__handle/);
  assert.match(modal, /env\(safe-area-inset-bottom/);
});

test('R14/R16: 详情页手机端精简 meta，返回栏 / 滚动区再收紧', () => {
  const workspace = read('src/features/ObjectWorkspace.tsx');
  assert.match(workspace, /hidden items-center gap-1 md:inline-flex/);
  assert.match(workspace, /hidden md:inline">创建于/);
  assert.match(workspace, /hidden md:inline">最近编辑/);
  const scaffold = read('src/components/shared/DetailScaffold.tsx');
  assert.match(scaffold, /pb-1 sm:gap-3 sm:pb-2\.5/);
  assert.match(scaffold, /max-md:pb-4 max-md:pt-1/);
});
