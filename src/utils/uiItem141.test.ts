import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatMoneyCompact,
  isCalendarDayMoveKey,
  moveCalendarDayKey,
} from '../components/calendar/calendarAdapter';
import { weekInitialScrollMinute, WEEK_WORK_START_MIN } from '../features/event/weekLayout';

/**
 * Item 141（v3.0 阶段 5 · 日历交互补齐）回归锁定：
 * A. 规范先行：design.md §25.3 键盘明细（Home/End 行首尾、PageUp/PageDown 换月、焦点与选中日同步、
 *    面板 Tab 陷阱、Esc 层级、关闭归还焦点）与 §25.6 周视图公式 + §29.3 同步；
 * B. 右键 = 点击（阻止浏览器原生菜单）：日期格 / 类型图标 / 溢出 `+` / 周视图事件块 / 全天条 /
 *    账单 chip / 面板条目 / 组内条目；
 * C. 键盘可达：日期格纯函数导航（±1 / ±7 / Home/End / PageUp/PageDown）+ Calendar 方向键处理 +
 *    aria-label `<日期> <周X> · N 项` + aria-pressed；Esc 不再在网格内私自清空（层级由页面统一）；
 *    面板内 Tab 焦点陷阱 + 关闭后焦点归还触发元素；
 * D. 周视图 P1-4：首屏工作时段滚动（今天在周内 → max(08:00, now−1h)；否则 08:00）+ 月/周切换保留
 *    scrollTop；事件块两行（标题 + 时间·地点）+ title 全文 + 窄列收纳；账单金额缩写 `¥1,280`；
 * E. 右栏与 §23 同源复核（共享 DetailScaffold / DetailPanelBody / Section / ResizeHandle / 宽度偏好 /
 *    投影 token）；图例 0 残留。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const calendar = read('src/components/calendar/Calendar.tsx');
const page = read('src/features/GlobalCalendarView.tsx');
const panel = read('src/features/calendar/CalendarDayPanel.tsx');
const groups = read('src/features/calendar/CalendarCellGroups.tsx');
const marks = read('src/components/calendar/CalendarMarks.tsx');
const weekGrid = read('src/components/calendar/WeekGrid.tsx');
const design = read('docs/design/design.md');

test('141-A1: 规范先行 —— design.md §25.3 / §25.6 / §29.3 已补齐键盘、右键与周视图口径', () => {
  assert.match(design, /Item 141（v3\.0 阶段 5 日历交互补齐）/);
  assert.match(design, /`Home` \/ `End` 行首（周一）\/ 行尾（周日）/);
  assert.match(design, /`PageUp` \/ `PageDown` 上一月 \/ 下一月/);
  assert.match(design, /焦点与选中日同步/);
  assert.match(design, /面板内 `Tab` 首尾循环（焦点陷阱）/);
  assert.match(design, /Esc 层级\*\* \| 任意 \| 可见弹层/);
  assert.match(design, /右键类型图标 \/ `\+` 溢出/);
  assert.match(design, /右键周视图事件块 \/ 全天条 \/ 账单 chip/);
  assert.match(design, /max\(08:00, 当前时刻 − 1h\)/);
  assert.match(design, /切换月\/周保留 `scrollTop`/);
  assert.match(design, /`line-clamp-2`（14\/500）折两行/);
  assert.match(design, /可见文案只放金额缩写 `¥1,280`/);
  assert.match(design, /日历（§25\.3） \| 日期格 `Tab` \/ `Enter`·`Space` 打开面板/);
});

test('141-B1: 右键日期格 = 点击（聚焦 + 选中 + 展开面板）且阻止浏览器原生菜单', () => {
  const matches = calendar.match(/onContextMenu=\{\(e\) => \{\s*e\.preventDefault\(\);\s*e\.currentTarget\.focus\(\);\s*selectDay\(key, null\);\s*\}\}/g) ?? [];
  assert.ok(matches.length >= 3, `桌面 / 手机 / 回落日期格均挂 onContextMenu（实际 ${matches.length}）`);
  assert.match(calendar, /aria-pressed=\{isSelected\}\s+onContextMenu=/);
});

test('141-B2: 右键类型图标 / 溢出 `+` / 周视图事件块 / 面板条目均 = 点击且 preventDefault', () => {
  // 类型图标（桌面 + 手机紧凑）与 `+` 溢出（桌面 + 手机紧凑）
  assert.match(groups, /onClick=\{\(\) => \{\s*setOpen\(false\);\s*onOpenType\(dayKey, specUrn\);\s*\}\}\s+onContextMenu=\{\(e\) => \{[\s\S]{0,180}e\.preventDefault\(\);[\s\S]{0,120}onOpenType\(dayKey, specUrn\);/);
  assert.match(groups, /onOpenDay\(dayKey\);\s*\}\}\s+onContextMenu=\{\(e\) => \{[\s\S]{0,160}e\.preventDefault\(\);[\s\S]{0,100}onOpenDay\(dayKey\);/);
  // 组内预览条目
  assert.match(groups, /onClick=\{onSelect\}\s+onContextMenu=\{\(e\) => \{[\s\S]{0,120}e\.preventDefault\(\);[\s\S]{0,80}onSelect\(\);/);
  // 周视图事件块 / 全天条
  assert.match(weekGrid, /data-calendar-week-block=\{obj\.object_id\}[\s\S]{0,260}onContextMenu=\{\(e\) => \{[\s\S]{0,180}e\.preventDefault\(\);[\s\S]{0,120}onSelect\(obj\);/);
  assert.match(weekGrid, /data-calendar-all-day=\{obj\.object_id\}[\s\S]{0,260}onContextMenu=\{\(e\) => \{[\s\S]{0,160}e\.preventDefault\(\);[\s\S]{0,100}onSelect\(obj\);/);
  // 账单 chip
  assert.match(marks, /data-calendar-bill-badge=\{first\.object_id\}[\s\S]{0,260}onContextMenu=\{\(e\) => \{[\s\S]{0,140}e\.preventDefault\(\);[\s\S]{0,90}onSelect\?\.\(first\);/);
  // 面板条目
  assert.match(panel, /onClick=\{onOpen\}\s+onContextMenu=\{\(e\) => \{[\s\S]{0,150}e\.preventDefault\(\);[\s\S]{0,100}onOpen\(\);/);
  // 手机当日议程条目
  assert.match(page, /data-calendar-entry-kind=\{kind\}\s+onClick=\{\(\) => onSelect\(obj\)\}\s+onContextMenu=\{\(e\) => \{[\s\S]{0,150}e\.preventDefault\(\);[\s\S]{0,100}onSelect\(obj\);/);
});

test('141-C1: 日期格纯函数导航 — ←/→ ±1 日、↑/↓ ±7 日、Home/End 行首尾、PageUp/PageDown 换月夹月末', () => {
  assert.equal(moveCalendarDayKey('2026-12-28', 'ArrowLeft'), '2026-12-27');
  assert.equal(moveCalendarDayKey('2026-12-31', 'ArrowRight'), '2027-01-01');
  assert.equal(moveCalendarDayKey('2026-12-28', 'ArrowUp'), '2026-12-21');
  assert.equal(moveCalendarDayKey('2026-12-28', 'ArrowDown'), '2027-01-04');
  // 2026-12-31 是周四：行首周一 12-28，行尾周日 2027-01-03
  assert.equal(moveCalendarDayKey('2026-12-31', 'Home'), '2026-12-28');
  assert.equal(moveCalendarDayKey('2026-12-31', 'End'), '2027-01-03');
  // PageUp/PageDown：同日；1-31 → 2 月末夹到 28（2027 非闰年）
  assert.equal(moveCalendarDayKey('2027-01-15', 'PageUp'), '2026-12-15');
  assert.equal(moveCalendarDayKey('2027-01-15', 'PageDown'), '2027-02-15');
  assert.equal(moveCalendarDayKey('2027-01-31', 'PageDown'), '2027-02-28');
  assert.equal(moveCalendarDayKey('2027-03-31', 'PageUp'), '2027-02-28');
  assert.equal(isCalendarDayMoveKey('ArrowRight'), true);
  assert.equal(isCalendarDayMoveKey('Enter'), false);
});

test('141-C2: Calendar 方向键网格导航 — 焦点移动 + 跨月翻页保持焦点 + 面板展开时焦点与选中日同步', () => {
  // 方向键不再被当成换月（旧行为移除），改为按日期格焦点导航。
  assert.ok(!/if \(event\.key === 'ArrowLeft'\) \{\s*event\.preventDefault\(\);\s*shiftMonth\(-1\);/.test(calendar));
  assert.match(calendar, /const shellRef = useRef<HTMLDivElement \| null>\(null\);/);
  assert.match(calendar, /const pendingFocusRef = useRef<string \| null>\(null\);/);
  assert.match(calendar, /if \(!isCalendarDayMoveKey\(event\.key\)\) return;/);
  assert.match(calendar, /const nextKey = moveCalendarDayKey\(fromKey, event\.key\);/);
  assert.match(calendar, /if \(selectedKey && selectedKey !== nextKey\) selectDay\(nextKey, null\);/);
  assert.match(calendar, /pendingFocusRef\.current = nextKey;\s*onCursorChange\(\{ year: y, month: \(m \?\? 1\) - 1 \}\);/);
  assert.match(calendar, /useEffect\(\(\) => \{\s*const pending = pendingFocusRef\.current;[\s\S]{0,240}btn\.focus\(\{ preventScroll: true \}\);/);
  // 网格内不再私自处理 Esc（层级：弹层 > 二级详情 > 面板 > 日历）。
  const gridHandler = calendar.slice(calendar.indexOf('const handleGridKeyDown'), calendar.indexOf('const selectedItems'));
  assert.ok(!gridHandler.includes("event.key === 'Escape'"), 'Esc 由页面层级统一处理，网格不再私自清空选中');
});

test('141-C3: aria-label / aria-pressed / 焦点环 — 日期格可及性对齐 §25.3 / §29.5', () => {
  assert.match(
    calendar,
    /function dateCellAriaLabel\(dayKey: string, date: Date, count: number\): string \{\s*return `\$\{dayKey\} \$\{weekdayLabel\(date\)\} · \$\{count\} 项`;/
  );
  assert.match(calendar, /aria-label=\{dateCellAriaLabel\(key, cell,/);
  assert.match(calendar, /aria-pressed=\{isSelected\}/);
  // 焦点环：2px accent 50%（日期数字圆）—— 语义 token 不变。
  assert.match(
    css,
    /\.sg-calendar \[data-calendar-date\]:focus-visible ~ span \.sg-calendar__daynum\s*\{\s*box-shadow:\s*var\(--sg-shadow-focus\);/
  );
  assert.match(css, /--sg-focus-ring:\s*color-mix\(in srgb, var\(--sg-accent\) 50%, transparent\);/);
  // 工具条：档位 tablist/tab + aria-selected；上一/下一 aria-label；类型图标 aria-label 保留。
  assert.match(page, /role="tablist"[\s\S]{0,260}aria-label="日历档位"/);
  assert.match(page, /role="tab"\s+aria-selected=\{tier === t\.id\}/);
  assert.match(groups, /aria-label=\{`\$\{specLabel\} \$\{entries\.length\} 条，点击查看当天全部；悬浮预览`\}/);
});

test('141-C4: Esc 层级与焦点归还 — 关闭面板后焦点回到触发元素；面板内 Tab 焦点陷阱', () => {
  // 触发元素记录（面板内切换不覆盖；弹层内条目不算）。
  assert.match(page, /const triggerRef = useRef<HTMLElement \| null>\(null\);/);
  assert.match(page, /if \(!active\.closest\('\[data-calendar-detail-panel\]'\) && !active\.closest\('\[role="dialog"\]'\)\) \{\s*triggerRef\.current = active;/);
  assert.match(page, /requestAnimationFrame\(\(\) => \{\s*if \(trigger\.isConnected\) trigger\.focus\(\{ preventScroll: true \}\);/);
  // 点空白关闭不回收焦点。
  assert.match(page, /skipTriggerRestoreRef\.current = true;\s*closePanel\(\);/);
  // Esc：页面级 handler 判定 defaultPrevented + 可见弹层 + 二级详情。
  assert.match(page, /if \(event\.key !== 'Escape' \|\| event\.defaultPrevented\) return;/);
  assert.match(page, /if \(!selectedKey \|\| detailId\) return;/);
  assert.match(page, /document\.querySelectorAll\('\[role="dialog"\]'\)/);
  // 面板内 Tab 首尾循环。
  assert.match(panel, /const handlePanelKeyDown = \(event: ReactKeyboardEvent<HTMLElement>\) => \{/);
  assert.match(panel, /if \(event\.key !== 'Tab' \|\| event\.defaultPrevented\) return;/);
  assert.match(panel, /if \(active === last\) \{\s*event\.preventDefault\(\);\s*first\.focus\(\);/);
  assert.match(panel, /if \(active === first \|\| !active \|\| !root\.contains\(active\)\) \{\s*event\.preventDefault\(\);\s*last\.focus\(\);/);
  assert.match(panel, /<aside\s+ref=\{panelRef\}\s+onKeyDown=\{handlePanelKeyDown\}/);
});

test('141-D1: 周视图首屏滚动公式与 scrollTop 保留（月↔周切换）', () => {
  assert.equal(WEEK_WORK_START_MIN, 480);
  assert.equal(weekInitialScrollMinute(600, false), 480, '今天不在周内 → 08:00');
  assert.equal(weekInitialScrollMinute(600, true), 540, '今天在周内 10:00 → 09:00（当前时刻 −1h）');
  assert.equal(weekInitialScrollMinute(60, true), 480, '深夜（00:06）不早于 08:00');
  assert.equal(weekInitialScrollMinute(20 * 60, true), 19 * 60);
  // 页面：周视图滚动容器保存 scrollTop（月↔周切换保留）；首次进入定位到时间轴 + 工作时段分钟数。
  assert.match(page, /const weekScrollRef = useRef<HTMLDivElement \| null>\(null\);/);
  assert.match(page, /const weekScrollTopRef = useRef<number \| null>\(null\);/);
  assert.match(page, /const saved = weekScrollTopRef\.current;\s*if \(saved !== null\) \{\s*el\.scrollTop = saved;\s*return;/);
  assert.match(page, /const axisTop =\s*axis\.getBoundingClientRect\(\)\.top - el\.getBoundingClientRect\(\)\.top \+ el\.scrollTop;/);
  assert.match(page, /const minutes = weekInitialScrollMinute\(nowMinutes, todayInWeek\);\s*el\.scrollTop = axisTop \+ \(minutes \/ 60\) \* WEEK_HOUR_PX;/);
  assert.match(page, /weekScrollTopRef\.current = e\.currentTarget\.scrollTop;/);
  // WeekGrid 暴露时间轴锚点（用于计算 scrollTop）。
  assert.match(weekGrid, /<div className="flex" data-week-time-axis>/);
});

test('141-D2: 事件块两行可读（标题 + 时间·地点）+ title 全文 + 窄列收纳 + 2 行标题', () => {
  assert.match(weekGrid, /const WEEK_NARROW_COL_PX = 120;/);
  assert.match(weekGrid, /const location = typeof obj\.payload\?\.location === 'string' \? obj\.payload\.location\.trim\(\) : '';/);
  assert.match(weekGrid, /const metaText = location \? `\$\{timeText\} · \$\{location\}` : timeText;/);
  assert.match(weekGrid, /const fullTitle = \[title, timeText, location\]\.filter\(Boolean\)\.join\(' · '\);/);
  assert.match(weekGrid, /title=\{fullTitle\}/);
  assert.match(weekGrid, /aria-label=\{`\$\{title\}，\$\{metaText\}`\}/);
  // 1.5h+ 块允许标题折 2 行；短块保持「标题 + 时间·地点」两行。
  assert.match(weekGrid, /const allowTwoLineTitle = heightPx >= 64;/);
  assert.match(weekGrid, /allowTwoLineTitle \? 'line-clamp-2 break-words' : 'truncate'/);
  assert.match(weekGrid, /\{metaText\}/);
  // 标题 14/500（§25.6）+ meta 12/400 tabular（CSS 日历专属段）。
  assert.match(weekGrid, /sg-week-block__title min-w-0 flex-1/);
  assert.match(css, /\.sg-week-block__title\s*\{\s*font-size:\s*var\(--fs-14\);\s*font-weight:\s*500;/);
  assert.match(css, /\.sg-week-block--compact \.sg-week-block__title/);
  // 窄列：去掉行内图标、收紧内边距；列宽由 ResizeObserver 实测。
  assert.match(weekGrid, /const \[colPx, setColPx\] = useState\(0\);/);
  assert.match(weekGrid, /new ResizeObserver\(measure\)/);
  assert.match(weekGrid, /const narrowWeek = colPx > 0 && colPx < WEEK_NARROW_COL_PX;/);
  assert.match(weekGrid, /narrow \? 'px-0\.5 py-px' : 'px-1 py-px'/);
  assert.match(weekGrid, /data-week-day-col=\{col\.dayKey\}/);
  assert.match(weekGrid, /\{!narrow &&[\s\S]{0,120}<CalendarDays/);
});

test('141-D3: 全天行账单金额缩写（¥1,280 / ¥12.50 / ¥1.2 万，外币带币种前缀）', () => {
  assert.equal(formatMoneyCompact(1280), '¥1,280');
  assert.equal(formatMoneyCompact(4200), '¥4,200');
  assert.equal(formatMoneyCompact(12.5), '¥12.50');
  assert.equal(formatMoneyCompact(12000), '¥1.2 万');
  assert.equal(formatMoneyCompact(20000), '¥2 万');
  assert.equal(formatMoneyCompact(1280, 'USD'), 'USD 1,280');
  assert.equal(formatMoneyCompact(Number.NaN), '¥0');
  // 账单 chip 可见文案 = 缩写金额（+N），不再拼「到期」被截成 `¥1,280.0…`。
  assert.match(marks, /import \{ formatMoneyCompact \} from '\.\/calendarAdapter';/);
  assert.match(marks, /const amountText = formatMoneyCompact\(billAmountOf\(first\), currency\);/);
  assert.match(marks, /\{amountText\}\s*\{rest > 0 \? ` \+\$\{rest\}` : ''\}/);
  assert.match(marks, /title=\{title\}\s+aria-label=\{title\}/);
});

test('141-E1: 右栏与 §23 同源复核 — 共享骨架 / 宽度偏好 / 44 顶栏 / 投影 token / 图例 0 残留', () => {
  assert.match(panel, /<DetailScaffold[\s\S]{0,420}backLabel="关闭"[\s\S]{0,120}onBack=\{onClose\}/);
  assert.match(panel, /<DetailPanelBody>/);
  assert.match(panel, /<DetailPanelSection/);
  assert.match(panel, /<DetailPanelResizeHandle/);
  assert.match(panel, /sg-calendar__panel relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-\[var\(--sg-shadow-popover\)\]/);
  assert.match(css, /\.sg-calendar\s*\{[^}]*--sg-calendar-day-panel-w:\s*min\(var\(--sg-detail-drawer-w\), 40vw\);/s);
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-scaffold-header\],\s*\[data-calendar-detail-panel\] \[data-detail-scaffold-header\]\s*\{\s*min-height: 44px;/);
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-close\],\s*\[data-calendar-detail-panel\] \[data-detail-close\]/);
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-scroll\],\s*\[data-calendar-detail-panel\] \[data-detail-scroll\]/);
  // 图例 0 残留（不回归）。
  assert.ok(!page.includes('data-calendar-legend'));
  assert.ok(!page.includes('CalendarLegend'));
  assert.ok(!calendar.includes('data-calendar-legend'));
});
