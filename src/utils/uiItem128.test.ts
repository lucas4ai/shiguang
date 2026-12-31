import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 128（Owner 反馈：主界面日历大小不协调 + 右栏与其他右栏不一样，design.md §10.11）回归锁定：
 * A. 规范先行落库：design.md **§10.11** + §10.8 / §10.9 / §10.10 指向 + object-ui-contract §12.6；
 * B. 舞台比例：页面容器 `md:mx-auto md:max-w-[1120px]`（工具栏与边界卡左右对齐）+ 根内联
 *    `--sg-calendar-rows`（5/6）+ 网格 / 卡片 / 面板 `max-height` 封顶（高度由内容决定，5/6 行同格高 120）；
 * C. 格内层级：日期圆 28px/18·600 不变、图标按钮 24px / 图标 16px / 图标行 24px（`CELL_TYPE_ICON_W = 24`）、
 *    `max-width:1023px` 收紧与窄格规则不劣化；
 * D. 右栏统一到 §10.8：宽度 `min(var(--sg-detail-drawer-w), 40vw)`（与对象侧栏共享宽度偏好 + 同一
 *    `useDetailPanelWidth` / `DetailPanelResizeHandle`）、外壳 `rounded-xl + hairline + surface + --sg-shadow-popover`、
 *    `DetailScaffold`（44px 顶栏 + 左置「✕ 关闭」）+ `DetailPanelBody`（16 / 24）+ `DetailPanelSection`
 *    （12/17/600 大写分组标题）+ 条目 14/500 + meta 12/400 tabular、滚动容器上下 padding 0；
 * E. 不变项：7 列全可见零遮挡 / 无横向滚动 / 一页不滚动 / 窄格（<72px）规则 / 手机紧凑月历 Sheet。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const calendar = read('src/components/calendar/Calendar.tsx');
const page = read('src/features/GlobalCalendarView.tsx');
const panel = read('src/features/calendar/CalendarDayPanel.tsx');
const groups = read('src/features/calendar/CalendarCellGroups.tsx');
const adapter = read('src/components/calendar/calendarAdapter.ts');
const scaffold = read('src/components/shared/DetailScaffold.tsx');
const design = read('docs/design/design.md');
const contract = read('docs/object-ui-contract.md');

test('128-A1: 规范先行 —— design.md §10.11 + §10.8/§10.9/§10.10 指向 + object-ui-contract §12.6', () => {
  assert.match(design, /### 10\.11 日历舞台比例与右栏统一（Item 128）/);
  // 被取代的旧值在规范里显式标注（320px 面板 / 1254×752 网格）。
  assert.match(design, /--sg-calendar-day-panel-w: min\(var\(--sg-detail-drawer-w\), 40vw\)/);
  assert.match(design, /Item 128 起外壳与排版完整并入本节/);
  assert.match(design, /calc\(var\(--sg-calendar-rows\) \* 124px \+ 64px\)/);
  assert.match(contract, /Item 128/);
  assert.match(contract, /主界面日历比例协调/);
  assert.match(contract, /\u4e0e\u5bf9\u8c61\u4fa7\u680f\u5171\u4eab\u5bbd\u5ea6/);
});

test('128-B1: 舞台限宽居中 —— 页面容器 md:max-w-[1120px] md:mx-auto，工具栏与边界卡左右对齐', () => {
  assert.match(
    page,
    /className="flex min-h-0 flex-1 flex-col gap-2 sg-calendar md:mx-auto md:w-full md:max-w-\[1120px\] md:gap-3"/
  );
  // 工具栏与舞台（边界卡）都在同一限宽容器内 → 左右边自动对齐（不再各自撑满 1280）。
  assert.match(page, /data-global-calendar[\s\S]{0,400}data-calendar-toolbar/);
  assert.match(page, /data-calendar-toolbar[\s\S]{0,4000}data-calendar-stage/);
  // 外层页面 padding 未改（未在日历页新写 px-/py- 外层留白）。
  assert.ok(!page.includes('px-4 sm:px-6 lg:px-8 py-4'), '页面留白沿用 App 外层（不改全局 padding）');
});

test('128-B2: 高度由内容决定 —— 根内联 --sg-calendar-rows（5/6）+ 网格/卡/面板 max-height 封顶', () => {
  assert.match(page, /const monthRows = Math\.max\(1, Math\.floor\(visibleMonthCells\.length \/ 7\)\);/);
  assert.match(page, /style=\{\{ '--sg-calendar-rows': monthRows \} as CSSProperties\}/);
  // 5 / 6 行单元格同高 120：网格 high = rows*124 - 4（行距 120 + 间距 4）；卡/面板 = rows*124 + 64（+表头 36 + 间隙 6 + 内边距 24 + 边框 2）。
  assert.match(
    css,
    /@media \(min-width: 768px\)\s*\{\s*\.sg-calendar \[data-calendar-month-grid\]\s*\{\s*max-height:\s*calc\(var\(--sg-calendar-rows, 6\) \* 124px - 4px\);/
  );
  assert.match(
    css,
    /\.sg-calendar \[data-calendar-surface\],\s*\.sg-calendar__panel\s*\{\s*max-height:\s*calc\(var\(--sg-calendar-rows, 6\) \* 124px \+ 64px\);/
  );
  // 卡仍 flex-1 min-h-0：视口高度不足时按可用高度收缩（1440×700 / 1024×640 仍一页不滚动）。
  assert.match(calendar, /data-calendar-surface\s+className="flex min-h-0 flex-1 flex-col gap-2 md:gap-1\.5/);
  // 行仍 minmax(0,1fr) 自适应（不写死像素行高）——矮视口自然压缩。
  assert.match(calendar, /style=\{\{ gridTemplateRows: `repeat\(\$\{rows\}, minmax\(0, 1fr\)\)` \}\}/);
});

test('128-C1: 格内层级 —— 图标按钮 24px / 图标 16px / 图标行 24px（日期圆 28px · 18/600 不变）', () => {
  assert.match(adapter, /export const CELL_TYPE_ICON_W = 24;/);
  assert.match(adapter, /export const CELL_TYPE_ICON_W_COMPACT = 16;/);
  // 桌面按钮 h-6 w-6（24）+ 图标 h-4 w-4（16）；<1024 仍收紧 16 / 12（max-lg）。
  assert.match(groups, /inline-flex h-6 w-6 min-w-0 items-center justify-center rounded-md/);
  assert.match(groups, /max-lg:h-4 max-lg:w-4/);
  assert.match(groups, /<Icon className={`h-4 w-4 shrink-0 max-lg:h-3 max-lg:w-3 \$\{visual\.accent\}`}/);
  assert.match(groups, /<Plus className="h-3\.5 w-3\.5 shrink-0 max-lg:h-3 max-lg:w-3"/);
  assert.match(css, /\.sg-calendar__cell-icons\s*\{\s*height:\s*24px;/);
  // 日期圆 / 农历 / 角标档位不变。
  assert.match(calendar, /sg-calendar__daynum inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full/);
  assert.match(css, /\.sg-calendar__daynum\s*\{[^}]*font-size:\s*var\(--sg-text-display\);[^}]*font-weight:\s*600;/s);
});

test('128-D1: 右栏宽度与对象侧栏共享（--sg-detail-drawer-w + min(·, 40vw) + 同一宽度模型）', () => {
  assert.match(css, /\.sg-calendar\s*\{[^}]*--sg-calendar-day-panel-w:\s*min\(var\(--sg-detail-drawer-w\), 40vw\);/s);
  assert.match(css, /:root\s*\{[^}]*--sg-detail-drawer-w:\s*400px/s);
  assert.ok(!/--sg-calendar-day-panel-w:\s*320px/.test(css), '旧固定 320px 已移除');
  assert.match(css, /\.sg-calendar__panel\s*\{[^}]*width:\s*var\(--sg-calendar-day-panel-w\);[^}]*flex:\s*0 0 var\(--sg-calendar-day-panel-w\)/s);
  // 页面挂共享宽度 hook；面板挂同一 DetailPanelResizeHandle（左缘 8px 拖拽 / 键盘 ←→ / 双击复原 400）。
  assert.match(page, /useDetailPanelWidth\(\)/);
  assert.match(page, /onPanelWidthChange=\{setPanelWidth\}/);
  assert.match(page, /onPanelWidthReset=\{resetPanelWidth\}/);
  assert.match(panel, /<DetailPanelResizeHandle/);
  assert.match(panel, /panelWidth: number;/);
});

test('128-D2: 右栏外壳与排版统一到 §10.8（DetailScaffold 44px 顶栏 + DetailPanelBody/Section）', () => {
  // 外壳：rounded-xl + hairline + surface + 浮层投影（与对象抽屉同源 --sg-shadow-popover）。
  assert.match(
    panel,
    /sg-calendar__panel relative flex min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-\[var\(--sg-shadow-popover\)\]/
  );
  // 一级（当日列表）复用 DetailScaffold + DetailPanelBody + DetailPanelSection（不再自写头部/分组样式）。
  assert.match(panel, /<DetailScaffold[\s\S]{0,420}backLabel="关闭"[\s\S]{0,120}onBack=\{onClose\}/);
  assert.match(panel, /<DetailPanelBody>/);
  assert.match(panel, /<DetailPanelSection/);
  assert.match(panel, /data-calendar-detail-close/);
  assert.match(panel, /'aria-label': '关闭当日详情'/);
  assert.match(panel, /scrollAttributes=\{\{ 'data-calendar-detail-list': '' \}\}/);
  // 标题 16/600（detail token）+ 摘要 12/17 + 休/班 badge 内联（保留日历自有语义类）。
  assert.match(panel, /sg-detail-panel__title sg-calendar__panel-title/);
  assert.match(panel, /sg-detail-panel__meta sg-calendar__panel-meta/);
  assert.match(panel, /sg-calendar__entry-title line-clamp-2/);
  assert.match(panel, /sg-calendar__entry-meta mt-0\.5 block truncate text-ink-muted/);
  assert.match(panel, /className="sg-calendar__empty py-8 text-center text-ink-muted"/);
  // 条目行：hover 整行浅底 + 圆角 4 + hairline 行分隔（与对象侧栏字段行同源）。
  assert.match(panel, /sg-calendar__entry-row -mx-2 flex min-h-8 w-\[calc\(100%\+16px\)\]/);
  assert.match(panel, /rounded-\[4px\].*hover:bg-surface-muted\/60/);
  assert.match(panel, /divide-y divide-line\/60/);
  // 类型筛选条：分组头样式 + sg-detail-btn--ghost「当日全部」。
  assert.match(panel, /data-calendar-day-type-clear[\s\S]{0,140}sg-detail-btn sg-detail-btn--ghost/);
  // 共享面板骨架 CSS：日历右栏与对象抽屉同值（44px 顶栏 / 关闭按钮 / 滚动区去上下补白）。
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-scaffold-header\],\s*\[data-calendar-detail-panel\] \[data-detail-scaffold-header\]\s*\{\s*min-height: 44px;/);
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-scroll\],\s*\[data-calendar-detail-panel\] \[data-detail-scroll\]\s*\{\s*padding-top: 0;\s*padding-bottom: 0;/);
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-close\],\s*\[data-calendar-detail-panel\] \[data-detail-close\]\s*\{/);
  // 二级详情仍走同一 DetailScaffold 语境（返回回到当日列表）。
  assert.match(panel, /<DetailPresentationProvider value="drawer" drawerBackLabel=/);
  // 共享原语支持 data-* 透传（不改默认行为）。
  assert.match(scaffold, /headerAttributes\?: Record<string, string \| undefined>;/);
  assert.match(scaffold, /closeAttributes\?: Record<string, string \| undefined>;/);
  assert.match(scaffold, /scrollAttributes\?: Record<string, string \| undefined>;/);
});

test('128-E1: 不变项 —— 7 列让位收缩零遮挡 / 窄格规则 / 手机紧凑月历 Sheet 不劣化', () => {
  // 让位舞台与槽位不变（仍 flex 成员，展开宽度改用 --sg-calendar-day-panel-w）。
  assert.match(page, /data-calendar-stage\s+className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0"/);
  assert.match(page, /data-calendar-main\s+className="flex min-h-0 min-w-0 flex-1 flex-col"/);
  assert.match(css, /\.sg-calendar__panel-slot\[data-open='true'\]\s*\{[^}]*flex-basis:\s*var\(--sg-calendar-day-panel-w\);[^}]*width:\s*var\(--sg-calendar-day-panel-w\);[^}]*margin-left:\s*var\(--sg-space-3\);/s);
  // 窄格（<72px）规则保留：角标进流 + 隐藏农历 + 栈去横向 padding + 按实测宽度收纳图标。
  assert.match(calendar, /const NARROW_CELL_CONTENT_PX = 72;/);
  assert.match(css, /\.sg-calendar \[data-calendar-cell-narrow='true'\] \.sg-calendar__lunar\s*\{\s*display:\s*none;/);
  assert.match(calendar, /const gridRef = useRef<HTMLDivElement \| null>\(null\);/);
  assert.match(calendar, /new ResizeObserver\(measure\)/);
  // 无图例；手机不渲染面板槽位；紧凑月历 + MobileSheet 保留。
  assert.ok(!page.includes('data-calendar-legend'));
  assert.match(page, /\{!isMobile && \(\s*<div[\s\S]{0,240}sg-calendar__panel-slot/);
  assert.match(calendar, /data-calendar-compact/);
  assert.match(calendar, /<MobileSheet/);
  // 一页不滚动（桌面 main overflow-hidden 由 App 外层持有；面板列表内部滚动）。
  assert.match(panel, /<DetailScaffold/);
});
