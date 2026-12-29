import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R14 回归锁定：移动端 Apple HIG 适配（<768px，390×844 主基准）。
 *
 * 锁定的是「手机端专属」的源码级不变量；桌面端（≥768）行为由既有
 * R9/R10/R12/R13 测试继续覆盖。所有移动端样式只在 `@media (max-width: 767px)`
 * 内生效，桌面 token / 布局零改动。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const css = read('src/index.css');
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
const mobileMore = read('src/components/MobileMorePage.tsx');

test('R14: 手机断点字号收口到 iOS 惯用值（正文 15/17、辅助 13、大字标题 34），桌面 token 不变', () => {
  const mediaIdx = css.indexOf('R14 移动端 Apple HIG 适配');
  assert.ok(mediaIdx > 0, 'index.css 缺少 R14 移动端适配区段');
  const tail = css.slice(mediaIdx);
  assert.match(tail, /@media \(max-width: 767px\)/);
  assert.match(tail, /--text-meta:\s*13px/);
  assert.match(tail, /--text-body:\s*15px/);
  assert.match(tail, /--text-strong:\s*17px/);
  assert.match(tail, /--text-hero:\s*34px/);
  assert.match(tail, /--sg-text-meta:\s*13px/);
  assert.match(tail, /--sg-text-display:\s*28px/);
  // 输入控件 ≥17px 防 iOS 聚焦自动放大
  assert.match(tail, /input:not\(\[type='checkbox'\]\)[\s\S]{0,200}font-size:\s*17px/);
  // 桌面 @theme 原值仍是 12/13/15/22/28
  const theme = css.slice(css.indexOf('@theme'), css.indexOf('/* R9 Apple HIG 语义色'));
  assert.match(theme, /--text-meta:\s*12px/);
  assert.match(theme, /--text-body:\s*13px/);
  assert.match(theme, /--text-display:\s*22px/);
  // 大字标题工具类 + 底部 Sheet + iOS 开关
  assert.match(tail, /\.sg-large-title\s*\{/);
  assert.match(css, /\.sg-mobile-sheet\s*\{/);
  assert.match(css, /\.sg-mobile-sheet__handle\s*\{/);
  assert.match(css, /\[data-settings-root\] input\[type='checkbox'\]\s*\{[\s\S]*?width:\s*51px/);
  assert.match(css, /\[data-settings-root\] label:has\(> input\[type='checkbox'\]\)/);
});

test('R14: 导航 — 底部 5 项内（记录 / 待办 / 日历 / 检索 / 更多），更多页补齐待确认入口', () => {
  assert.match(read('src/utils/mobileNav.ts'), /MOBILE_TAB_IDS = \['capture', 'todo', 'calendar', 'search'\]/);
  assert.match(mobileMore, /'pending'/);
  assert.match(mobileMore, /data-mobile-more/);
});

test('R14: 底部 Sheet 共享基座（Drag 指示条 + 安全区 + portal + Esc/点外关闭）', () => {
  assert.match(sheet, /createPortal/);
  assert.match(sheet, /sg-mobile-sheet__handle/);
  assert.match(sheet, /role="dialog"/);
  assert.match(sheet, /aria-modal="true"/);
  assert.match(sheet, /event\.key !== 'Escape'/);
  assert.match(sheet, /data-mobile-sheet-root/);
  // 筛选 / 检索类型选择 / 日历当日清单全部复用 MobileSheet
  assert.match(listTools, /<MobileSheet/);
  assert.match(listTools, /data-list-tools-reset/);
  assert.match(listTools, /data-list-tools-apply/);
  assert.match(listTools, /<Popover/); // 桌面弹层仍保留
  assert.match(search, /<MobileSheet/);
  assert.match(search, /data-search-filter-trigger/);
  assert.match(search, /data-search-filter-sheet/);
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-day-sheet/);
});

test('R14: 页面标题 iOS Large Title — 对象页 / 首页 / 设置 / 日历 / 检索均为手机端单一标题来源', () => {
  assert.match(shell, /data-mobile-page-title/);
  assert.match(shell, /sg-large-title/);
  assert.match(shell, /md:hidden/);
  assert.match(home, /data-mobile-page-title/);
  assert.match(settings, /data-settings-root/);
  assert.match(settings, /sg-large-title/);
  assert.match(calendarPage, /sg-large-title/);
  assert.match(search, /sg-large-title/);
});

test('R14: 对象列表信息克制 — 待办分组卡片 + 标签（≤2）；笔记只留标题 / 摘要一行 / 时间', () => {
  assert.match(todo, /renderMobileTodoRow/);
  assert.match(todo, /data-todo-mobile-group/);
  assert.match(todo, /TagChips tags=\{tags\} max=\{2\}/);
  const noteMobile = notes.slice(notes.indexOf('const mobileNoteCards'), notes.indexOf('return (\n    <ObjectPageShell'));
  assert.match(noteMobile, /getObjectTitle\(obj\)/);
  assert.match(noteMobile, /meta\.preview/);
  assert.match(noteMobile, /formatShortTime\(meta\.updatedAt\)/);
  assert.ok(!/StatusCell/.test(noteMobile), '移动端笔记行不再堆状态');
  assert.ok(!/CategoryChip/.test(noteMobile), '移动端笔记行不再堆分类');
  assert.ok(!/TagChips/.test(noteMobile), '移动端笔记行不再堆标签');
});

test('R14: 检索页手机端 — 类型筛选进 Sheet + 结果 / 推荐行精简（摘要一行、隐藏次级元信息）', () => {
  assert.match(search, /data-search-filter-trigger/);
  assert.match(search, /line-clamp-1 md:line-clamp-2/);
  assert.match(search, /hidden[^"]*md:inline-flex/);
  assert.match(search, /data-search-filter-option/);
});

test('R14: 日历手机端 — 默认月历 + 紧凑格（色点）+ 点日期底部 Sheet 看当日清单', () => {
  assert.match(calendarPage, /return 'month'/);
  assert.match(calendar, /data-calendar-compact/);
  assert.match(calendar, /source\.renderDot/);
  assert.match(calendarPage, /renderDot:/);
  assert.match(calendar, /data-calendar-day-sheet/);
  assert.ok(!/min-h-\[76px\][\s\S]{0,80}data-calendar-compact/.test(calendar));
});

test('R14: 灵感图谱手机端降级为精简列表；新建对象手机端为底部 sheet', () => {
  assert.match(idea, /useMobileViewport/);
  assert.match(idea, /data-idea-graph-mobile-fallback/);
  assert.match(idea, /renderMobileIdeaCards/);
  assert.match(modal, /h-\[92dvh\]/);
  assert.match(modal, /sg-mobile-sheet__handle/);
  assert.match(modal, /env\(safe-area-inset-bottom/);
});

test('R14: 详情页手机端精简 meta（分类 / 别名 / 创建时间等次要信息收进桌面）', () => {
  const workspace = read('src/features/ObjectWorkspace.tsx');
  assert.match(workspace, /hidden items-center gap-1 md:inline-flex/);
  assert.match(workspace, /hidden md:inline">创建于/);
  assert.match(workspace, /hidden md:inline">最近编辑/);
});
