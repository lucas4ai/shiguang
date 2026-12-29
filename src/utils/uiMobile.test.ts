import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R14/R15 回归锁定：移动端 Apple HIG 适配 + R15「再收紧一档」。
 *
 * 锁定手机端专属的源码级不变量；桌面端（≥768）行为由既有 R9/R10/R12/R13
 * 测试继续覆盖。所有移动端样式只在 `@media (max-width: 767px)` 内生效。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
const app = read('src/App.tsx');
const listTools = read('src/components/shared/ListTools.tsx');
const search = read('src/features/SearchView.tsx');
const calendar = read('src/components/calendar/Calendar.tsx');
const calendarPage = read('src/features/GlobalCalendarView.tsx');
const shell = read('src/components/shared/ObjectPageShell.tsx');
const home = read('src/features/home/HomeDigestPanel.tsx');
const settings = read('src/features/SettingsView.tsx');
const todo = read('src/features/TodoView.tsx');
const notes = read('src/features/NotesView.tsx');
const idea = read('src/features/idea/IdeaView.tsx');
const modal = read('src/features/ObjectFormModal.tsx');
const sheet = read('src/components/shared/MobileSheet.tsx');
const tabBar = read('src/components/MobileTabBar.tsx');

test('R15: 手机断点字号再收紧（辅助 12 / 正文 14 / 行标题 15 / 输入 16 / Large Title 28），桌面 token 不变', () => {
  const mediaIdx = css.indexOf('R14/R15 移动端 Apple HIG 适配');
  assert.ok(mediaIdx > 0, 'index.css 缺少 R14/R15 移动端适配区段');
  const tail = css.slice(mediaIdx);
  assert.match(tail, /@media \(max-width: 767px\)/);
  assert.match(tail, /--text-meta:\s*12px/);
  assert.match(tail, /--text-body:\s*14px/);
  assert.match(tail, /--text-title:\s*15px/);
  assert.match(tail, /--text-strong:\s*16px/);
  assert.match(tail, /--text-hero:\s*28px/);
  assert.match(tail, /--sg-text-body:\s*14px/);
  assert.match(tail, /--sg-text-display:\s*24px/);
  // 输入控件 ≥16px 防 iOS 聚焦自动放大
  assert.match(tail, /input:not\(\[type='checkbox'\]\)[\s\S]{0,220}font-size:\s*16px/);
  // 桌面 @theme 原值仍是 12/13/15/22/28
  const theme = css.slice(css.indexOf('@theme'), css.indexOf('/* R9 Apple HIG 语义色'));
  assert.match(theme, /--text-meta:\s*12px/);
  assert.match(theme, /--text-body:\s*13px/);
  assert.match(theme, /--text-display:\s*22px/);
  // 大字标题 28/34 + 收起态 20/26；Sheet 圆角 16 / 高度 82dvh / 拖拽条 32×4
  assert.match(tail, /\.sg-large-title\s*\{[\s\S]*?font-size:\s*28px/);
  assert.match(tail, /\.sg-large-title--compact\s*\{[\s\S]*?font-size:\s*20px/);
  assert.match(css, /\.sg-mobile-sheet\s*\{[\s\S]*?max-height:\s*82dvh/);
  assert.match(css, /\.sg-mobile-sheet\s*\{[\s\S]*?border-radius:\s*16px 16px 0 0/);
  assert.match(css, /\.sg-mobile-sheet__handle\s*\{[\s\S]*?width:\s*32px;[\s\S]*?height:\s*4px/);
  // iOS 开关紧凑档 44×26 + 设置卡片 10px 圆角 / 开关行 40 高
  assert.match(css, /\[data-settings-root\] input\[type='checkbox'\]\s*\{[\s\S]*?width:\s*44px;[\s\S]*?height:\s*26px/);
  assert.match(css, /\[data-settings-root\] section\[data-settings-group\] > section[\s\S]{0,200}border-radius:\s*10px/);
  assert.match(css, /label:has\(> input\[type='checkbox'\]\)[\s\S]{0,260}min-height:\s*40px/);
});

test('R15: 触摸目标 ≥40×40（Tab Bar / 发送等关键操作 ≥44）；列表行 44–48；卡片内边距 6–12', () => {
  const touchIdx = css.indexOf('触摸目标与间距（R15 再收紧一档）');
  assert.ok(touchIdx > 0, '缺少 R15 触摸目标区段');
  const touch = css.slice(touchIdx, touchIdx + 1400);
  assert.match(touch, /min-height:\s*40px/);
  assert.match(touch, /\[data-mobile-tabbar\] button\s*\{\s*min-height:\s*44px/);
  assert.match(touch, /\[data-object-row\],[\s\S]*?min-height:\s*44px/);
  // Tab Bar 高度 48 + 固定浮层偏移同步 3rem
  assert.match(tabBar, /data-mobile-tabbar/);
  assert.match(tabBar, /min-h-12/);
  assert.match(css, /\.sg-toast-host\s*\{\s*bottom:\s*calc\(3rem \+/);
  assert.match(css, /\.sg-fixed-bottom\s*\{\s*bottom:\s*calc\(3rem \+/);
  // 发送键保留 44；Sheet 应用键 / 弹窗提交键保留 44
  assert.match(css, /aria-label='发送'[\s\S]{0,220}width:\s*44px/);
  assert.match(css, /\[role='dialog'\] button\[data-list-tools-apply\],[\s\S]{0,220}\[role='dialog'\] button\[type='submit'\][\s\S]{0,40}min-height:\s*44px/);
  // 工具条按钮 40
  assert.match(css, /\.sg-composer-shell \.sg-reveal-toolbar button:not\(\[role='menuitem'\]\)\s*\{[\s\S]*?min-height:\s*40px/);
});

test('R15: 导航 — 底部 4 项「记录 / 检索 / 日历 / 对象」，对象 Tab 进入对象类型总览（含待确认 / 历史 / 回收站 / 设置 / 快捷键）', () => {
  assert.match(read('src/utils/mobileNav.ts'), /MOBILE_TAB_IDS = \['capture', 'search', 'calendar', 'objects'\]/);
  assert.ok(!fs.existsSync(path.join(root, 'src/components/MobileMorePage.tsx')), '旧「更多」页已移除，入口并入对象总览页');
  assert.ok(!app.includes('MobileMorePage'), 'App 不再挂载 MobileMorePage');
  assert.match(tabBar, /data-mobile-tabbar/);
  assert.match(tabBar, /min-h-12/);
  assert.match(tabBar, /min-w-11/);
  assert.match(tabBar, /nestedUnderObjects/);
  assert.match(tabBar, /entry\.id === 'objects' && nestedUnderObjects/);
  // 对象总览页（手机）：对象类型行 + 收件箱 + 工具
  const overview = app.slice(app.indexOf('data-mobile-objects-overview'), app.indexOf('data-desktop-objects-browser'));
  assert.match(overview, /data-mobile-object-type=/);
  assert.match(overview, /data-mobile-objects-tool="pending"/);
  assert.match(overview, /待确认/);
  assert.match(overview, /data-mobile-objects-tool=/);
  assert.match(overview, /历史/);
  assert.match(overview, /回收站/);
  assert.match(overview, /设置/);
  assert.match(overview, /快捷键/);
  assert.match(overview, /navigateView\(child\.id as NavView\)/);
  assert.match(overview, /sg-large-title/);
  // 桌面端对象浏览器仍原样保留在 md:block 容器
  assert.match(app, /data-desktop-objects-browser className="hidden space-y-3 sm:space-y-5 md:block"/);
});

test('R15: 底部 Sheet 共享基座（Drag 指示条 + 安全区 + portal + Esc/点外关闭），筛选 / 检索类型 / 日历清单复用', () => {
  assert.match(sheet, /createPortal/);
  assert.match(sheet, /sg-mobile-sheet__handle/);
  assert.match(sheet, /role="dialog"/);
  assert.match(sheet, /aria-modal="true"/);
  assert.match(sheet, /event\.key !== 'Escape'/);
  assert.match(listTools, /<MobileSheet/);
  assert.match(listTools, /data-list-tools-reset/);
  assert.match(listTools, /data-list-tools-apply/);
  assert.match(listTools, /<Popover/);
  assert.match(search, /<MobileSheet/);
  assert.match(search, /data-search-filter-trigger/);
  assert.match(search, /data-search-filter-sheet/);
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-day-sheet/);
});

test('R14/R15: 页面标题 iOS Large Title — 对象页滚动收起为紧凑标题；首页 / 设置 / 日历 / 检索 / 对象总览同源', () => {
  assert.match(shell, /data-mobile-page-title/);
  assert.match(shell, /titleCollapsed/);
  assert.match(shell, /sg-large-title--compact/);
  assert.match(shell, /onScroll=\{\(event\) => \{/);
  assert.match(shell, /scrollTop > 8/);
  assert.match(home, /data-mobile-page-title/);
  assert.match(home, /sg-large-title/);
  assert.match(settings, /data-settings-root/);
  assert.match(settings, /sg-large-title/);
  assert.match(calendarPage, /sg-large-title/);
  assert.match(search, /sg-large-title/);
});

test('R15: 对象列表信息克制 + 密集 — 待办分组行 48 + 标签（≤2）；笔记只留标题 / 摘要一行 / 时间（52）', () => {
  assert.match(todo, /renderMobileTodoRow/);
  assert.match(todo, /min-h-12/);
  assert.match(todo, /data-todo-mobile-group/);
  assert.match(todo, /TagChips tags=\{tags\} max=\{2\}/);
  assert.match(todo, /space-y-2 md:hidden/);
  const noteMobile = notes.slice(notes.indexOf('const mobileNoteCards'), notes.indexOf('return (\n    <ObjectPageShell'));
  assert.match(noteMobile, /getObjectTitle\(obj\)/);
  assert.match(noteMobile, /meta\.preview/);
  assert.match(noteMobile, /formatShortTime\(meta\.updatedAt\)/);
  assert.match(noteMobile, /min-h-\[52px\]/);
  assert.ok(!/StatusCell/.test(noteMobile), '移动端笔记行不再堆状态');
  assert.ok(!/CategoryChip/.test(noteMobile), '移动端笔记行不再堆分类');
  assert.ok(!/TagChips/.test(noteMobile), '移动端笔记行不再堆标签');
  assert.match(idea, /min-h-\[52px\]/);
});

test('R14/R15: 检索页手机端 — 类型筛选进 Sheet + 结果 / 推荐行精简（摘要一行、隐藏次级元信息）', () => {
  assert.match(search, /data-search-filter-trigger/);
  assert.match(search, /line-clamp-1 md:line-clamp-2/);
  assert.match(search, /hidden[^"]*md:inline-flex/);
  assert.match(search, /data-search-filter-option/);
  assert.match(search, /pb-44/);
});

test('R14/R15: 日历手机端 — 默认月历 + 紧凑格 46px（色点）+ 点日期底部 Sheet 看当日清单', () => {
  assert.match(calendarPage, /return 'month'/);
  assert.match(calendar, /data-calendar-compact/);
  assert.match(calendar, /min-h-\[46px\]/);
  assert.match(calendar, /source\.renderDot/);
  assert.match(calendarPage, /renderDot:/);
  assert.match(calendar, /data-calendar-day-sheet/);
});

test('R14/R15: 灵感图谱手机端降级为精简列表；新建对象手机端为底部 sheet', () => {
  assert.match(idea, /useMobileViewport/);
  assert.match(idea, /data-idea-graph-mobile-fallback/);
  assert.match(idea, /renderMobileIdeaCards/);
  assert.match(modal, /h-\[90dvh\]/);
  assert.match(modal, /rounded-t-2xl/);
  assert.match(modal, /sg-mobile-sheet__handle/);
  assert.match(modal, /env\(safe-area-inset-bottom/);
});

test('R14: 详情页手机端精简 meta（分类 / 别名 / 创建时间等次要信息收进桌面）', () => {
  const workspace = read('src/features/ObjectWorkspace.tsx');
  assert.match(workspace, /hidden items-center gap-1 md:inline-flex/);
  assert.match(workspace, /hidden md:inline">创建于/);
  assert.match(workspace, /hidden md:inline">最近编辑/);
  const scaffold = read('src/components/shared/DetailScaffold.tsx');
  assert.match(scaffold, /min-h-10/);
  assert.match(scaffold, /max-md:pb-5 max-md:pt-1\.5/);
});
