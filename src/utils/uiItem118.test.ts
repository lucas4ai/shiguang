import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calendarDayInfo } from '@shiguang/core';
import { buildMonthGrid, dayKeyOf } from '../features/todo/todoDates';
import {
  COMPACT_CELL_TYPE_BUDGET,
  dayKeysBetween,
  sliceCompactTypeGroups,
  visibleMonthCellCount,
} from '../components/calendar/calendarAdapter';
import { daySummaryParts } from '../features/calendar/calendarEntry';
import { weekTitleOf } from '../features/GlobalCalendarView';

/**
 * Item 118（Owner 日历模块设计规范）：日历重构回归锁定：
 * A. 纯函数：7×5–6 行可见格数、跨月日期区间、面板公历/农历摘要、周视图标题；
 * B. 页面结构：左主右辅双栏（顶部工具栏 + 常驻 320px 当日详情面板，不再点击才弹抽屉）；
 *    默认选中今天、点日期立即切换面板、点条目进面板二级详情；
 * C. 日期格信息量：右上角休/班角标 + 居中日期数字（16/600）+ 农历/节日（11/400）+ 底部只放对象
 *    类型图标（无说明文字 / 计数文案，溢出折叠为 `+` 图标，悬浮仍可预览）；
 * D. 排版与尺寸走语义 token / 日历专属 CSS（design.md v1.1 字阶与行高）；
 * E. 移动端降级：格子只放图标 + 底部 Sheet，仍保持一页。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const calendar = read('src/components/calendar/Calendar.tsx');
const groups = read('src/features/calendar/CalendarCellGroups.tsx');
const page = read('src/features/GlobalCalendarView.tsx');
const panel = read('src/features/calendar/CalendarDayPanel.tsx');
const weekGrid = read('src/components/calendar/WeekGrid.tsx');

test('118-A1: visibleMonthCellCount — 7 列 × 5–6 行（12 月 5 行 / 1 月 5 行 / 3 月 6 行）', () => {
  const dec = buildMonthGrid(2026, 11);
  assert.equal(visibleMonthCellCount(dec, 11), 35, '2026-12 是 5 行月');
  assert.equal(dayKeyOf(dec[0]), '2026-11-30');
  assert.equal(dayKeyOf(dec[34]), '2027-01-03');
  const jan = buildMonthGrid(2027, 0);
  assert.equal(visibleMonthCellCount(jan, 0), 35, '2027-01 是 5 行月');
  const feb = buildMonthGrid(2027, 1);
  assert.equal(visibleMonthCellCount(feb, 1), 35, '周一起始的 28 天月补足 5 行（不少于 5 行）');
  const mar = buildMonthGrid(2026, 2);
  assert.equal(visibleMonthCellCount(mar, 2), 42, '2026-03 是 6 行月');
  // 行数只可能是 5 或 6
  for (let month = 0; month < 12; month += 1) {
    const cells = buildMonthGrid(2027, month);
    const rows = visibleMonthCellCount(cells, month) / 7;
    assert.ok(rows === 5 || rows === 6, `2027-${month + 1} rows=${rows}`);
  }
});

test('118-A2: dayKeysBetween — 跨月/跨年日期区间（周视图统计计数用）', () => {
  assert.deepEqual(dayKeysBetween('2026-12-28', '2027-01-03'), [
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ]);
  assert.equal(dayKeysBetween('2026-12-30', '2026-12-30').length, 1);
  assert.deepEqual(dayKeysBetween('2026-12-30', '2026-12-01'), [], '倒序区间返回空');
});

test('118-A3: weekTitleOf — 周视图标题（同月简写 / 跨年全院名）', () => {
  assert.equal(weekTitleOf({ year: 2026, month: 11, day: 9 }), '2026 年 12 月 7–13 日');
  assert.equal(
    weekTitleOf({ year: 2026, month: 11, day: 30 }),
    '2026 年 12 月 28 日 – 2027 年 1 月 3 日'
  );
});

test('118-A4: daySummaryParts — 面板摘要「农历冬月二十 · 元旦」（节假日优先、去重）', () => {
  assert.deepEqual(daySummaryParts(calendarDayInfo('2026-12-28')), ['农历冬月二十']);
  assert.deepEqual(daySummaryParts(calendarDayInfo('2026-12-25')), ['农历冬月十七', '圣诞节']);
  assert.deepEqual(daySummaryParts(calendarDayInfo('2026-12-22')), ['农历冬月十四', '冬至']);
  assert.deepEqual(daySummaryParts(calendarDayInfo('2027-01-01')), ['农历冬月廿四', '元旦']);
  // 合法节假日 / 调休徽标来自 core calendarDayInfo（12-22 冬至、01-01 元旦休）
  assert.equal(calendarDayInfo('2027-01-01').dayOffBadge, '休');
  assert.equal(calendarDayInfo('2026-12-22').dayOffBadge, null);
});

test('118-B1: 页面左主右辅双栏 — 顶部工具栏 + 常驻当日详情面板（不再点击才出抽屉）', () => {
  assert.match(page, /data-calendar-toolbar/, '顶部工具栏');
  assert.match(page, /data-calendar-title/, '年月标题（16/600 单行）');
  assert.match(page, /data-calendar-nav-prev/, '上一月 / 上一周');
  assert.match(page, /data-calendar-nav-next/, '下一月 / 下一周');
  assert.match(page, /data-calendar-today-btn/, '今天');
  assert.match(page, /data-calendar-tier/, '月 / 周视图切换');
  assert.match(page, /data-calendar-count/, '统计计数（tabular-nums）');
  // Item 125（Owner 验收方案 A）：左主右辅让位舞台 —— 面板槽位 flex 让位（0 ↔ 320px + 12px 间距），
  // 月历/周视图 flex-1 同步收缩（7 列全可见、零遮挡）；关闭后网格恢复原宽。
  assert.match(page, /data-calendar-stage\s+className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0"/);
  // 右侧面板槽位（Item 124：点击才展开）：默认 0 宽，条件渲染 CalendarDayPanel（selectedKey 存在才挂载）
  assert.match(page, /\{!isMobile && \(\s*<div[\s\S]{0,240}sg-calendar__panel-slot/);
  assert.match(page, /\{selectedKey && selectedDayInfo && \(\s*<CalendarDayPanel/);
  assert.ok(!page.includes('closeSidebar'), '不再有侧边栏关闭状态');
  assert.ok(!page.includes('onDocClick'), '不再有 document 级点击监听（改为主视图 onClick，见 uiItem124）');
  // Item 124：无可选中的默认值（默认不展开、无默认选中今天）+ 点日期立即切换面板内容
  assert.match(page, /const \[selectedKey, setSelectedKey\] = useState<string \| null>\(null\)/);
  assert.match(page, /<Calendar[\s\S]{0,400}hideNav/);
  assert.match(page, /selectedKey=\{isMobile \? dayPanel : selectedKey\}/);
  // 月历自带导航 / 周视图自带导航均隐藏，统一由工具栏承接
  assert.match(page, /hideHeader/);
  assert.match(weekGrid, /hideHeader = false/);
  assert.match(weekGrid, /\{!hideHeader && \(/);
});

test('118-B2: 面板两级（列表 → 详情）+ 空状态 + 类型筛选回退，复用既有详情渲染', () => {
  assert.match(panel, /data-calendar-detail-panel/);
  assert.match(panel, /data-calendar-detail-level=\{detailMode \? 'detail' : 'list'\}/);
  assert.match(panel, /data-calendar-detail-header/);
  assert.match(panel, /data-calendar-detail-list/);
  assert.match(panel, /data-calendar-detail-empty/);
  assert.match(panel, /'data-calendar-day-type-panel': specUrn/);
  assert.match(panel, /data-calendar-day-type-clear/);
  assert.match(panel, /当日全部/);
  // 二级详情：DetailScaffold drawer 语境 + 返回当日列表（主视图始终留日历）
  assert.match(panel, /<DetailPresentationProvider value="drawer" drawerBackLabel=/);
  assert.match(panel, /onBack: onBackToList/);
  assert.match(panel, /<ChevronRight/);
  // 对象条目：按对象类型分组（复用 groupEntriesBySpec + CELL_SPEC_ORDER）
  assert.match(panel, /groupEntriesBySpec\(filtered, CELL_SPEC_ORDER\)/);
  assert.match(panel, /'data-calendar-detail-group': group\.specUrn/);
  assert.match(panel, /data-calendar-detail-entry=\{obj\.object_id\}/);
  // App 注入的既有详情渲染链路未改（renderDetail={renderObjectDetail}）
  assert.match(page, /renderDetail=\{renderObjectDetail\}/);
});

test('118-C1: 日期格信息量 — 右上角休/班角标 + 居中日期数字 + 农历/节日 + 底部只放图标', () => {
  // 桌面格：整格热区 + 右上角角标槽位 + 居中信息栈 + 底部图标槽位（绝对定位，不占布局高度）
  assert.match(calendar, /data-calendar-dayoff-slot/);
  assert.match(calendar, /sg-calendar__daynum/);
  assert.match(calendar, /source\.renderDateBadge\?\.\(key, cell\)/);
  // Item 125：底部图标行是布局成员（shrink-0，.sg-calendar__cell-icons 固定 20px 高），不再绝对定位 →
  // 与中部日期数字/农历天然不重叠（矮视口由 flex 收缩 + 阈值隐藏）。
  assert.match(calendar, /data-calendar-cell-icons/);
  assert.match(calendar, /sg-calendar__cell-icons relative z-\[2\] flex w-full min-w-0 shrink-0 items-center justify-center overflow-hidden/);
  assert.ok(!calendar.includes('absolute inset-x-0 bottom-1.5'), '图标行不再 absolute 压在文字上（Item 125 重叠 bug 修复）');
  // 新格结构下不再渲染 chip / 全天条 / `+N` 溢出文案
  const newCell = calendar.slice(calendar.indexOf('source.renderDateLabel ? ('), calendar.indexOf(') : ('));
  assert.ok(!newCell.includes('renderChip'), '新格不渲染对象 chip 文字');
  assert.ok(!newCell.includes('renderDayTop'), '新格不渲染全天条');
  assert.ok(!newCell.includes('+{hidden}'), '新格不渲染 +N 计数文案');
  // 桌面格：选中态 = 日期数字圆形标识（Item 124）+ 非本月弱化（整格 opacity-45）
  assert.match(calendar, /data-calendar-selected=\{isSelected \? 'true' : undefined\}/);
  assert.match(calendar, /data-calendar-daynum/);
  // Item 123：实心 accent 圆前景 = on-primary 白字（Linear 深色不再用暗字覆盖，dark:text-slate-950 已清除）
  assert.match(calendar, /isSelected\s*\?\s*'bg-accent-solid text-white'/);
  assert.ok(!/dark:text-slate-950/.test(calendar), '日历选中圆不再保留深色暗字覆盖（Item 123 on-primary）');
  assert.match(calendar, /sg-calendar__daynum inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full/);
  assert.match(calendar, /isToday\s*\?\s*'bg-accent-soft text-accent'/);
  assert.match(calendar, /inMonth \? '' : 'opacity-45'/);
  // 顶部页面：日期格只接 renderCellContent（图标组），不再注入 renderDayTop 全天条
  assert.match(page, /renderCellContent: \(dayKey, _date, _items, ctx\) => \(\s*<CalendarCellGroups/);
  assert.ok(!page.includes('renderDayTop'), '页面不再注入全天条');
  // 桌面标签组件：只输出农历/节日名（不再内联休/班徽标），休/班由右上角角标单独渲染
  const labelFn = page.slice(page.indexOf('function CalendarCellDateLabel('), page.indexOf('function CalendarCellDayOffBadge('));
  assert.ok(!labelFn.includes('data-calendar-dayoff'), '桌面农历标签不内联休/班徽标');
  assert.match(page, /function CalendarCellDayOffBadge\(\{ info \}: \{ info: CalendarDayInfo \}\)/);
  assert.match(page, /data-calendar-dayoff=\{info\.dayOffBadge\}/);
});

test('118-C2: 对象图标组只渲染图标（无说明文字 / 计数文案），溢出折叠为 `+` 图标，悬浮仍可预览', () => {
  // 桌面图标组：无 count 数字、无 `+{hiddenCount}` 文案；溢出用 lucide Plus 图标
  const desktopGroups = groups.slice(groups.indexOf('export function CalendarCellGroups('));
  assert.ok(!desktopGroups.includes('{entries.length > 1 ?'), '桌面类型图标不渲染计数文案');
  assert.doesNotMatch(desktopGroups, /\+\{hiddenCount\}/, '桌面溢出不再渲染 +n 文案');
  assert.match(groups, /<Plus className="h-3 w-3 shrink-0"/);
  // 悬浮预览（item 104 能力）：仍走共享 Popover + PreviewEntryRow
  assert.match(groups, /<Popover/);
  assert.match(groups, /data-calendar-cell-popover/);
  assert.match(groups, /data-calendar-cell-entry=\{entry\.obj\.object_id\}/);
  // 数量提示只在 title / aria-label
  assert.match(groups, /title=\{`\$\{specLabel\} · \$\{entries\.length\} 条`\}/);
  assert.match(groups, /title=\{`\$\{specLabel\} · \$\{count\} 条`\}/);
  // 不换行撑破格子：桌面 flex-nowrap；紧凑格按 48px 预算收纳（只图标，无计数宽度）
  assert.match(groups, /flex min-w-0 flex-nowrap items-center justify-center gap-0\.5/);
  assert.equal(COMPACT_CELL_TYPE_BUDGET, 48);
  const six = [1, 2, 3, 4, 5, 6].map((n) => ({
    specUrn: `urn:shiguang:object:t${n}:1`,
    entries: [{ obj: { spec_urn: `urn:shiguang:object:t${n}:1` } }],
  }));
  const sliced = sliceCompactTypeGroups(six as never);
  assert.equal(sliced.visible.length, 2, '12px×2 + gap + `+` 图标 = 40px ≤ 48px');
  assert.equal(sliced.hiddenCount, 4);
});

test('118-D1: 排版与尺寸 — 面板宽度同源对象侧栏（Item 128：400px 共享）与日历专属 CSS 字阶/行高（语义 token）', () => {
  // Item 128：面板宽度与对象侧栏共享 `--sg-detail-drawer-w`（<1024 按 40vw 夹持），不再写死 320px。
  assert.match(css, /\.sg-calendar\s*\{[^}]*--sg-calendar-day-panel-w:\s*min\(var\(--sg-detail-drawer-w\), 40vw\)/s);
  assert.match(css, /\.sg-calendar__panel\s*\{[^}]*width:\s*var\(--sg-calendar-day-panel-w\);[^}]*flex:\s*0 0 var\(--sg-calendar-day-panel-w\)/s);
  assert.match(panel, /sg-calendar__panel relative flex min-h-0 flex-col overflow-hidden/);
  // 页面标题 16/600/1.35；星期表头 12/600/1.4（字距 0，--sg-text-label = Item 117 12/17）
  assert.match(css, /\.sg-calendar__page-title\s*\{[^}]*font-size:\s*var\(--sg-text-strong\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.35/s);
  assert.match(css, /\.sg-calendar__weekday\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.4;[^}]*letter-spacing:\s*0/s);
  // Item 125（design.md §10.10 / v2.1 字阶）：日期数字 18/600/1.2（--sg-text-display）；农历/节日 12/400/1.35；
  // 休/班角标 12/600/1.1（nowrap）。
  assert.match(css, /\.sg-calendar__daynum\s*\{[^}]*font-size:\s*var\(--sg-text-display\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.2/s);
  assert.match(css, /\.sg-calendar__lunar\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.35/s);
  assert.match(css, /\.sg-calendar__dayoff\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.1;[^}]*white-space:\s*nowrap/s);
  // 面板：标题 16/600/1.4；分组标题 12/600/1.4；对象主标题 13/500/1.5 两行截断；元数据 12/400/1.5；空态 13/400
  assert.match(css, /\.sg-calendar__panel-title\s*\{[^}]*font-size:\s*var\(--sg-text-strong\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.4/s);
  assert.match(css, /\.sg-calendar__panel-meta\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.45/s);
  assert.match(css, /\.sg-calendar__group-title\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*600;[^}]*line-height:\s*1\.4/s);
  assert.match(css, /\.sg-calendar__entry-title\s*\{[^}]*font-size:\s*var\(--fs-14\);[^}]*font-weight:\s*500;[^}]*line-height:\s*1\.5/s);
  assert.match(css, /\.sg-calendar__entry-meta\s*\{[^}]*font-size:\s*var\(--sg-text-label\);[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.5/s);
  assert.match(css, /\.sg-calendar__empty\s*\{[^}]*font-size:\s*var\(--fs-14\);[^}]*font-weight:\s*400/s);
  // Item 117 新 token 存在（日历引用的是语义 token，不写死字号档）
  for (const token of ['--sg-text-strong', '--sg-text-body', '--sg-text-label']) {
    assert.ok(css.includes(token), `缺少语义 token ${token}`);
  }
  assert.match(css, /\n\s*--fs-11:\s*11px;/);
  // Item 117 收敛：日历模块不再留旧行高工具类（leading-4 / leading-5）与 10/17/22/28 旧档类
  for (const file of [calendar, groups, page, panel, weekGrid]) {
    assert.ok(!/\bleading-4\b/.test(file), '日历模块不得再写 leading-4（新字号档自带行高）');
    assert.ok(!/\bleading-5\b/.test(file), '日历模块不得再写 leading-5');
    assert.ok(!/\btext-(display|hero|section|brand)\b/.test(file), '日历模块不得使用大标题档');
  }
  // 手机紧凑格休/班角标也用日历专属 11/600 角标类（不回到 12px 文案档）
  assert.match(page, /sg-calendar__dayoff shrink-0 rounded-sm/);
  // 对象主标题两行截断 + 元数据 tabular-nums
  assert.match(panel, /sg-calendar__entry-title line-clamp-2/);
  assert.match(css, /\.sg-calendar__entry-meta\s*\{[^}]*font-variant-numeric:\s*tabular-nums/s);
  // 星期表头固定高 32–38px（h-8 / md:h-9 = 32 / 36，含 border-box）且与网格同列对齐
  assert.match(calendar, /sg-calendar__weekday inline-flex h-full items-center justify-center whitespace-nowrap text-ink-muted/);
  assert.match(calendar, /grid h-8 shrink-0 grid-cols-7 gap-0 border-b border-line text-center md:h-9 md:gap-1/);
});

test('118-E1: 一页视图 / 移动端降级 — 月历按 5–6 行自适应占满（minmax(0,1fr)），手机仍底部 Sheet', () => {
  // 5 行月与 6 行月都占满内容区：显式 gridTemplateRows repeat(rows, minmax(0,1fr))，无第二滚动条
  assert.match(calendar, /style=\{\{ gridTemplateRows: `repeat\(\$\{rows\}, minmax\(0, 1fr\)\)` \}\}/);
  assert.match(calendar, /data-calendar-rows=\{rows\}/);
  assert.ok(!calendar.includes('auto-rows-fr grid-cols-7 grid-rows-6'), '不再固定 6 行');
  // 页面 / 面板均为 flex 列内滚动（只有面板列表滚动，页面不滚）
  assert.match(page, /className="flex min-h-0 flex-1 flex-col gap-2 sg-calendar md:mx-auto md:w-full md:max-w-\[1120px\] md:gap-3"/);
  assert.match(panel, /scrollAttributes=\{\{ 'data-calendar-detail-list': '' \}\}/);
  // 移动端：紧凑月历仍走底部 MobileSheet（未改为桌面面板），格子内仍只有图标（无计数文案）
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-compact/);
  assert.match(page, /\{!isMobile && \(\s*<div[\s\S]{0,240}sg-calendar__panel-slot/);
  assert.match(page, /data-calendar-mobile-agenda/);
  // 日期表头单行不换行
  assert.match(calendar, /whitespace-nowrap/);
});
