import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 125（Owner 日历打磨，design.md §10.10）回归锁定：
 * A. 移除工具栏右上角对象图例排（右侧只留统计计数；类型筛选仍在面板内分组 / 格子类型图标）；
 * B. 留白与边界：月历 hairline surface 卡 + 卡内 12px 内边距 + 格内 padding + 格子间距 4px；
 * C. 面板展开不压缩网格：面板槽位绝对定位叠加（right:0，宽 0↔320），舞台 relative + overflow-hidden，
 *    无 md:flex-row 挤压；gridShift 只做最小左移（上限 面板宽 + 12px 间距），关闭回 0；
 * D. 矮/窄视口不重叠：格内图标行是布局成员（shrink-0，不再 absolute 压文字），
 *    中部 stack flex-1 min-h-0；矮视口分档收紧 padding → 隐藏农历（<=620）→ 隐藏图标（<=520）；
 * E. 数字档位（v2.1）：日期数字 18/600、农历 12/400、星期 12/600、休/班 12/600、计数 12/400、
 *    面板标题 16/600、分组标题 12/600、对象标题 14/500、元数据 12/400 tabular、空态 14/400；
 * F. 一页不滚动 / 移动端与周视图不劣化（周列锚点 data-calendar-week-col）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const calendar = read('src/components/calendar/Calendar.tsx');
const page = read('src/features/GlobalCalendarView.tsx');
const panel = read('src/features/calendar/CalendarDayPanel.tsx');
const groups = read('src/features/calendar/CalendarCellGroups.tsx');
const weekGrid = read('src/components/calendar/WeekGrid.tsx');

test('125-A1: 工具栏右上角对象图例排已移除，右侧只留统计计数（12/400 tabular）', () => {
  assert.ok(!page.includes('CalendarLegend'), '图例组件已移除');
  assert.ok(!page.includes('buildLegendRanges'), '图例聚合纯函数已移除');
  assert.ok(!page.includes('LEGEND_SPECS'), '图例类型顺序常量已移除');
  assert.ok(!page.includes('data-calendar-legend'), '不再渲染 [data-calendar-legend]');
  assert.ok(!page.includes('legendRanges'), '不再计算图例范围条目');
  // 工具栏右侧：只剩统计计数（12/400 tabular-nums，md 以上显示）。
  assert.match(
    page,
    /data-calendar-count\s+className="hidden shrink-0 text-label tabular-nums text-ink-muted md:inline"/
  );
  // 工具栏仍保留：年月标题 + 上下月/周 + 今天 + 月/周切换。
  for (const marker of [
    'data-calendar-title',
    'data-calendar-nav-prev',
    'data-calendar-nav-next',
    'data-calendar-today-btn',
    'data-calendar-tier',
  ]) {
    assert.ok(page.includes(marker), `工具栏保留 ${marker}`);
  }
  // 类型筛选回退保留：面板内按类型分组 + 类型筛选条「当日全部」+ 格子类型图标入口。
  assert.match(panel, /groupEntriesBySpec\(filtered, CELL_SPEC_ORDER\)/);
  assert.match(panel, /data-calendar-day-type-clear/);
  assert.match(page, /renderCellContent: \(dayKey\) => \(/);
});

test('125-B1: 留白与边界 — 月历 hairline surface 卡 + 卡内 12px 内边距 + 格内 padding + 格子间距', () => {
  // 星期表头 + 月网格收进边界卡片（桌面）：hairline 边框 + surface 底 + 圆角 xl(16) + p-3(12px)。
  assert.match(
    calendar,
    /data-calendar-surface\s+className="flex min-h-0 flex-1 flex-col gap-2 md:gap-1\.5 md:overflow-hidden md:rounded-xl md:border md:border-line md:bg-surface md:p-3"/
  );
  // 格内 padding 走日历专属类（不贴边）：默认 6px，窄（<1024）/矮（<=700）收紧到 4px。
  assert.match(calendar, /sg-calendar__cell group relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg/);
  assert.match(css, /\.sg-calendar__cell\s*\{\s*padding:\s*var\(--sg-space-1-5\);/);
  assert.match(css, /@media \(max-width: 1023px\)\s*\{\s*\.sg-calendar__cell\s*\{\s*padding:\s*var\(--sg-space-1\);/);
  assert.match(css, /@media \(max-height: 700px\)\s*\{\s*\.sg-calendar__cell\s*\{\s*padding:\s*var\(--sg-space-1\);/);
  // 格子间距 4px（gap-1）+ 工具栏↔舞台 12px（md:gap-3）+ 网格↔面板 12px（PANEL_GAP_PX）。
  assert.match(calendar, /data-calendar-month-grid[\s\S]{0,200}grid min-h-0 flex-1 grid-cols-7 gap-1/);
  assert.match(page, /className="flex min-h-0 flex-1 flex-col gap-2 sg-calendar md:gap-3"/);
  assert.match(page, /const PANEL_GAP_PX = 12;/);
  // 角标不再贴边（right-1.5 top-1.5 与格内 padding 对齐）。
  assert.match(calendar, /className="absolute right-1\.5 top-1\.5 z-\[1\] flex items-center justify-end gap-1"/);
});

test('125-C1: 面板展开不压缩网格 — 槽位绝对定位叠加（不参与布局），网格宽高不变', () => {
  // 舞台：relative + overflow-hidden（平移裁切在舞台内，不产生页面横向滚动），无双栏挤压。
  assert.match(
    page,
    /data-calendar-stage\s+className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden gap-2 md:gap-0"/
  );
  assert.ok(!page.includes('md:flex-row'), '面板不再作为双栏 flex 成员挤压网格');
  // 槽位：绝对定位贴右 + 宽 0 ↔ 320px（只做滑出显隐）。
  assert.match(css, /\.sg-calendar__panel-slot\s*\{[^}]*position:\s*absolute;[^}]*top:\s*0;[^}]*right:\s*0;[^}]*bottom:\s*0;[^}]*width:\s*0;[^}]*overflow:\s*hidden/s);
  assert.match(css, /\.sg-calendar__panel-slot\[data-open='true'\]\s*\{\s*width:\s*var\(--sg-calendar-day-panel-w\);/);
  assert.match(css, /--sg-calendar-day-panel-w:\s*320px/);
  // 网格本体仍是 1fr 舞台内单栏（full width），不因面板出现改变。
  assert.match(page, /const desktopPanelOpen = !isMobile && selectedKey !== null;/);
  assert.match(page, /\{!isMobile && \(\s*<div[\s\S]{0,240}sg-calendar__panel-slot/);
});

test('125-C2: 被选日期被面板遮住时网格向左平移最小距离，关闭回原位（--sg-calendar-main-shift）', () => {
  // 平移层：main 带 CSS 变量 + transform 过渡；reduced-motion 关闭过渡。
  assert.match(page, /style=\{\{ '--sg-calendar-main-shift': `\$\{gridShift\}px` \} as CSSProperties\}/);
  assert.match(page, /className="sg-calendar__main flex min-h-0 min-w-0 flex-1 flex-col"/);
  assert.match(css, /\.sg-calendar__main\s*\{\s*transform:\s*translateX\(calc\(-1 \* var\(--sg-calendar-main-shift, 0px\)\)\);/);
  assert.match(css, /\.sg-calendar__main\s*\{[^}]*transition:\s*transform 180ms ease;/s);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.sg-calendar__panel-slot\s*\{\s*transition:\s*none;\s*\}\s*\.sg-calendar__main\s*\{\s*transition:\s*none;/);
  // 位移计算：以被选日期格为锚点，limit = 舞台宽 - (面板宽 + 12px)，clamp 在 [0, overlayW]。
  assert.match(page, /\[data-calendar-cell="\$\{selectedKey\}"\], \[data-calendar-week-col="\$\{selectedKey\}"\]/);
  assert.match(page, /const overlayW = panelW \+ PANEL_GAP_PX;/);
  assert.match(page, /const limit = stageRect\.width - overlayW;/);
  assert.match(page, /const next = Math\.max\(0, Math\.min\(overlayW, Math\.ceil\(anchorRight - limit\)\)\);/);
  // 面板关闭 / 无选中日 / 选左侧日期 → 平移回 0（关闭后网格回原位）。
  assert.match(page, /if \(!desktopPanelOpen \|\| !selectedKey \|\| isMobile\) \{\s*reset\(\);\s*return;\s*\}/);
  assert.match(page, /shiftRef\.current = 0;\s*setGridShift\(0\);/);
  // 周视图列同步提供锚点（周档位点击事件块后同样可平移）。
  assert.match(weekGrid, /data-calendar-week-col=\{col\.dayKey\}/);
});

test('125-D1: 矮/窄视口不重叠 — 图标行是布局成员（shrink-0），中部可压缩（flex-1 min-h-0）', () => {
  // 中部居中栈（日期数字 + 农历）：flex-1 min-h-0 可压缩 + overflow-hidden。
  assert.match(
    calendar,
    /data-calendar-cell-stack\s+className="sg-calendar__cell-stack pointer-events-none relative z-\[1\] flex min-h-0 min-w-0 max-w-full flex-1 flex-col items-center justify-center gap-0\.5 overflow-hidden px-1"/
  );
  // 底部图标行（固定 20px）：shrink-0 布局成员，无对象时也占位（保证日期对齐）。
  assert.match(
    calendar,
    /data-calendar-cell-icons\s+className="sg-calendar__cell-icons relative z-\[2\] flex w-full min-w-0 shrink-0 items-center justify-center overflow-hidden px-0\.5"/
  );
  assert.match(calendar, /\{source\.renderCellContent\?\.\(key, cell, items\)\}/);
  assert.ok(!calendar.includes('absolute inset-x-0 bottom-1.5'), '图标行不得再绝对定位压在文字上');
  assert.match(css, /\.sg-calendar__cell-icons\s*\{\s*height:\s*20px;/);
  // 最小高度阈值：<=620 隐藏农历；<=520 隐藏图标行（极端矮视口只留日期数字）。
  assert.match(css, /@media \(max-height: 620px\)\s*\{\s*\.sg-calendar__lunar\s*\{\s*display:\s*none;/);
  assert.match(css, /@media \(max-height: 520px\)\s*\{\s*\.sg-calendar__cell-icons\s*\{\s*display:\s*none;/);
  // 窄视口图标收紧（max-lg 16px 按钮 / 12px 图标 + 零间距），保证 768px 宽格内 4+`+` 仍完整。
  assert.match(groups, /max-lg:h-4 max-lg:w-4/);
  assert.match(groups, /className="flex min-w-0 flex-nowrap items-center justify-center gap-0\.5 max-lg:gap-0"/);
});

test('125-E1: 数字档位（v2.1 字阶）— 日期数字 18/600、农历 12/400、休/班 12/600、计数 12/400', () => {
  assert.match(css, /\.sg-calendar__daynum\s*\{[^}]*font-size:\s*var\(--sg-text-display\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.2/s);
  assert.match(css, /\.sg-calendar__lunar\s*\{[^}]*display:\s*block;[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.35/s);
  assert.match(css, /\.sg-calendar__dayoff\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.1;[^}]*white-space:\s*nowrap/s);
  assert.match(css, /\.sg-calendar__weekday\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.4/s);
  assert.match(css, /\.sg-calendar__page-title\s*\{[^}]*font-size:\s*var\(--sg-text-strong\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.35/s);
  // v1.1 的 13px body 档不再用于日历主标题类（14 用 --fs-14，v2.1 收档后仍是 14）。
  assert.match(css, /\.sg-calendar__entry-title\s*\{[^}]*font-size:\s*var\(--fs-14\);[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.5/s);
  assert.match(css, /\.sg-calendar__empty\s*\{[^}]*font-size:\s*var\(--fs-14\);[^}]*font-weight:\s*400/s);
  // 面板：标题 16/600/1.4、分组标题 12/600、元数据 12/400 tabular。
  assert.match(css, /\.sg-calendar__panel-title\s*\{[^}]*font-size:\s*var\(--sg-text-strong\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.4/s);
  assert.match(css, /\.sg-calendar__panel-meta\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.45/s);
  assert.match(css, /\.sg-calendar__group-title\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.4/s);
  assert.match(css, /\.sg-calendar__entry-meta\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.5;[^}]*font-variant-numeric:\s*tabular-nums/s);
  // 不再在日历专属段写死 11/13/15 字号字面量（统一走 token）。
  const calendarCss = css.slice(css.indexOf('.sg-calendar {'), css.indexOf('.sg-meta {'));
  for (const literal of ['font-size: 11px', 'font-size: 13px', 'font-size: 15px']) {
    assert.ok(!calendarCss.includes(literal), `日历 CSS 不得写死 ${literal}`);
  }
});

test('125-F1: 一页不滚动 / 移动端与周视图不劣化', () => {
  // 月网格仍是 minmax(0,1fr) 等行高、5–6 行占满（内容区不滚）。
  assert.match(calendar, /style=\{\{ gridTemplateRows: `repeat\(\$\{rows\}, minmax\(0, 1fr\)\)` \}\}/);
  assert.match(calendar, /data-calendar-rows=\{rows\}/);
  // 手机紧凑月历分支保留（无桌面卡片内边距：md: 前缀），底部 Sheet 不变。
  assert.match(calendar, /data-calendar-compact/);
  assert.match(calendar, /<MobileSheet/);
  assert.match(page, /data-calendar-mobile-agenda/);
  // 手机不渲染面板槽位（!isMobile 条件不变）。
  assert.match(page, /\{!isMobile && \(\s*<div[\s\S]{0,240}sg-calendar__panel-slot/);
  // 周视图：事件块仍走面板二级详情；周格列锚点已加。
  assert.match(page, /const openWeekObject = useCallback/);
  assert.match(weekGrid, /data-calendar-week-col=\{col\.dayKey\}/);
});
