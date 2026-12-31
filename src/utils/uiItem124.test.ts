import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Item 124（Owner 反馈）：日历右侧面板改为**点击才展开** + 选中日期改**圆形标识**回归锁定：
 * A. 默认不展开：selectedKey 初始 null（无默认选中今天）、面板槽位 0 宽且条件渲染 CalendarDayPanel；
 * B. 关闭路径：面板头部关闭按钮 / 点主视图空白（交互区豁免）/ Esc；关闭清除选中态 + 类型筛选 + 详情；
 *    切月后选中日不在当前月 → 面板关闭；「今天」按钮仍可回跳并选中；
 * C. 圆形选中标识：日期数字 28px 圆形（选中 = 实心 accent；今天未选中 = accent-soft 柔圆）、
 *    取消整格圆角描边方框、hover 轻圆底、focus 2px accent 50% 环（语义 token，不写死色值）；
 * D. 键盘可达：日期格原生 button（Enter/Space 选中 + aria-pressed）；
 * E. 移动端保持既有当日底部 Sheet（不新增常驻面板）。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const calendar = read('src/components/calendar/Calendar.tsx');
const page = read('src/features/GlobalCalendarView.tsx');
const panel = read('src/features/calendar/CalendarDayPanel.tsx');

test('124-A1: 默认不展开 — selectedKey 初始 null（无默认选中今天），面板槽位 0 宽 + 条件挂载', () => {
  assert.match(page, /const \[selectedKey, setSelectedKey\] = useState<string \| null>\(null\)/);
  assert.ok(
    !/useState<string \| null>\(todayKey\)/.test(page),
    '不得再默认选中今天（today 不再自动选中）'
  );
  // 面板槽位：默认 0 宽，展开时才 320px（平滑让位，不遮住被点日期 / 不出现横向滚动）。
  assert.match(page, /data-calendar-panel-slot/);
  assert.match(page, /data-open=\{desktopPanelOpen \? 'true' : 'false'\}/);
  assert.match(page, /\{selectedKey && selectedDayInfo && \(\s*<CalendarDayPanel/);
  assert.match(page, /const desktopPanelOpen = !isMobile && selectedKey !== null;/);
  // Item 125 方案 A（Owner 验收让位收缩）：槽位仍是 flex 成员 —— 闭合 0 宽，展开让位 320px + 12px 间距。
  assert.match(css, /\.sg-calendar__panel-slot\s*\{[^}]*flex:\s*0 0 0;[^}]*width:\s*0;[^}]*overflow:\s*hidden;/s);
  assert.match(
    css,
    /\.sg-calendar__panel-slot\[data-open='true'\]\s*\{[^}]*flex-basis:\s*var\(--sg-calendar-day-panel-w\);[^}]*width:\s*var\(--sg-calendar-day-panel-w\);[^}]*margin-left:\s*var\(--sg-space-3\);/s
  );
  assert.match(css, /\.sg-calendar__panel-slot\s*\{[^}]*transition:\s*flex-basis 180ms ease/s);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.sg-calendar__panel-slot\s*\{\s*transition:\s*none;/);
  // Item 125 方案 A：双栏让位舞台（面板让位收缩，7 列全可见零遮挡）。
  assert.match(page, /data-calendar-stage\s+className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-0"/);
});

test('124-B1: 关闭路径 — 关闭按钮 / 点主视图空白（交互区豁免）/ Esc，关闭清除选中态', () => {
  // 统一关闭入口：清空选中日 + 类型筛选 + 二级详情。
  assert.match(
    page,
    /const closePanel = useCallback\(\(\) => \{\s*setSelectedKey\(null\);\s*setPanelSpec\(null\);\s*setDetailId\(null\);\s*\}, \[\]\)/
  );
  // 面板头部关闭按钮（列表层级）。
  assert.match(panel, /onClose: \(\) => void;/);
  assert.match(panel, /data-calendar-detail-close/);
  assert.match(panel, /'aria-label': '关闭当日详情'/);
  // Item 128：列表层级由 DetailScaffold 顶栏「✕ 关闭」承接（onBack = onClose）。
  assert.match(panel, /onBack=\{onClose\}/);
  assert.match(page, /onClose=\{closePanel\}/);
  // 点主视图空白区域：交互区（日期格 / 按钮 / 链接 / role=button / 当日清单）豁免。
  assert.match(page, /const handleMainClick = useCallback/);
  assert.match(page, /data-calendar-main/);
  assert.match(page, /onClick=\{handleMainClick\}/);
  assert.match(
    page,
    /target\.closest\('\[data-calendar-cell\], button, a, \[role="button"\], \[data-calendar-day-panel\]'\)/
  );
  // Esc 关闭（document 级 keydown；二级详情内的 Esc 由 DetailScaffold 处理 → 返回列表）。
  assert.match(page, /const onKeyDown = \(event: KeyboardEvent\) => \{/);
  assert.match(page, /if \(event\.key !== 'Escape' \|\| event\.defaultPrevented\) return;/);
  assert.match(page, /if \(!selectedKey \|\| detailId\) return;/);
  assert.match(page, /event\.preventDefault\(\);\s*closePanel\(\);/);
  assert.match(page, /document\.addEventListener\('keydown', onKeyDown\)/);
  assert.match(page, /document\.querySelectorAll\('\[role="dialog"\]'\)/);
  // 自身状态回调（Calendar onSelectedKeyChange）桌面清空 → closePanel（不再回落今天）。
  assert.match(page, /if \(!key\) \{\s*closePanel\(\);\s*return;\s*\}/);
  assert.ok(!page.includes('onDocClick'), '不用 document 级点击监听（编辑失焦先提交不丢数据）');
  assert.ok(!page.includes('closeSidebar'));
});

test('124-B2: 跨月切换 → 选中日不在当前月时面板关闭；今天按钮仍可回跳并选中；切档位无选中日不改光标', () => {
  // 切月 effect：只保留同月选中日，否则清除选中态（面板关闭）。
  assert.match(
    page,
    /const inCurrentMonth = selectedKey\.slice\(0, 7\) === `\$\{monthCursor\.year\}-\$\{pad2\(monthCursor\.month \+ 1\)\}`;/
  );
  assert.match(page, /if \(inCurrentMonth\) return;\s*setSelectedKey\(null\);\s*setPanelSpec\(null\);\s*setDetailId\(null\);/);
  // 「今天」按钮 → 回跳今天所在月份/周并选中今天（面板弹出）。
  assert.match(page, /const goToday = useCallback\(\(\) => \{[\s\S]{0,320}selectDay\(todayKey, null\);[\s\S]{0,120}if \(isMobile\) setDayPanel\(todayKey\);/);
  // 切档位：无选中日不光标偏移（保持当前月/周）。
  assert.match(page, /const switchTier = useCallback\([\s\S]{0,300}if \(!selectedKey\) return;/);
  // 周视图事件块点击 → 锚定该对象日期并弹出面板二级详情（Item 125 移除图例排后唯一入口）。
  assert.match(page, /const anchorDayOf = useCallback/);
  assert.match(page, /selectDay\(anchorDayOf\(obj\), null\);[\s\S]{0,80}setDetailId\(entry\.obj\.object_id\);/);
  assert.ok(!page.includes('CalendarLegend'), 'Item 125: 右上角对象图例排已移除');
});

test('124-C1: 选中日期圆形标识 28px（实心 accent 圆）+ 今天未选中柔圆 + 取消整格描边方框', () => {
  // 日期数字：28px 圆（h-7 w-7 = 28）居中包住数字；选中 = 实心 accent 圆 + 对比前景。
  assert.match(
    calendar,
    /sg-calendar__daynum inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full/
  );
  assert.match(calendar, /data-calendar-daynum\b/);
  assert.match(calendar, /data-calendar-daynum-state=\{isSelected \? 'selected' : isToday \? 'today' : 'idle'\}/);
  // Item 123：实心 accent 圆前景 = on-primary 白字（dark:text-slate-950 已清除）
  assert.match(calendar, /isSelected\s*\?\s*'bg-accent-solid text-white'/);
  assert.ok(!/dark:text-slate-950/.test(calendar), '选中圆不再保留深色暗字覆盖（Item 123 on-primary）');
  // 今天（未选中）弱化区分：accent-soft 柔圆 + accent 文字（与选中实心圆不冲突）。
  assert.match(calendar, /isToday\s*\?\s*'bg-accent-soft text-accent'/);
  // 悬浮：轻微圆底（hover 落在日期数字圆上，不再整格换底）。
  assert.match(calendar, /group-hover:bg-surface-muted/);
  assert.match(calendar, /sg-calendar__cell group relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-transparent/);
  // 整格圆角描边方框选中态已移除。
  assert.ok(!calendar.includes("'border-accent bg-accent-soft/60'"), '选中态不再是整格 border+accent-soft 方框');
  assert.ok(!calendar.includes("'border-accent/40 bg-accent-soft/20'"), '今天也不再画整格边框');
  // 日期格数据属性（选中态可验收）保留。
  assert.match(calendar, /data-calendar-selected=\{isSelected \? 'true' : undefined\}/);
});

test('124-C2: focus / hover 视觉走语义 token（focus 2px accent 50% 环，不写死色值）', () => {
  assert.match(
    css,
    /\.sg-calendar \[data-calendar-date\]:focus-visible ~ span \.sg-calendar__daynum\s*\{\s*box-shadow:\s*var\(--sg-shadow-focus\);/
  );
  // 焦点环 token 未变：2px accent 50%。
  assert.match(css, /--sg-focus-ring:\s*color-mix\(in srgb, var\(--sg-accent\) 50%, transparent\);/);
  assert.match(css, /--sg-shadow-focus:\s*0 0 0 var\(--sg-focus-ring-width\) var\(--sg-focus-ring\);/);
  // 日历专属段不写死说明色值（配色随 item 123 的 --sg-* 主题 token 自动跟随）。
  const daynumBlock = calendar.slice(calendar.indexOf('data-calendar-daynum-state'), calendar.indexOf('{source.renderDateLabel(key, cell)}'));
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(daynumBlock), '日期圆标识不写死 hex 色值');
  assert.match(daynumBlock, /bg-accent-solid/);
  assert.match(daynumBlock, /bg-accent-soft/);
});

test('124-D1: 键盘可达 — 日期格原生 button（Enter/Space 选中、aria-pressed 正确）', () => {
  // 桌面日期热区：原生 button + aria-pressed + 焦点环移除整格内嵌（由圆形焦点环承接）。
  assert.match(
    calendar,
    /<button\s+type="button"\s+onClick=\{\(\) => selectDay\(isMobile && isSelected \? null : key, null\)\}\s+aria-pressed=\{isSelected\}/
  );
  // Item 141：aria-label 升级为 §25.3 / §29.5 规范的 `<日期> <周X> · N 项`（同一 helper 覆盖桌面/手机/回落格）。
  assert.match(
    calendar,
    /function dateCellAriaLabel\(dayKey: string, date: Date, count: number\): string \{\s*return `\$\{dayKey\} \$\{weekdayLabel\(date\)\} · \$\{count\} 项`;/
  );
  assert.match(calendar, /aria-label=\{dateCellAriaLabel\(key, cell,/);
  assert.match(calendar, /className="absolute inset-0 z-0 rounded-lg transition-colors focus-visible:outline-none"/);
  // 手机紧凑格同样带 aria-pressed / data-calendar-selected（原生 button 支持 Enter/Space）。
  assert.match(calendar, /data-calendar-selected=\{isSelected \? 'true' : undefined\}\s+data-calendar-daynum-state/);
  assert.match(calendar, /aria-pressed=\{isSelected\}/g);
});

test('124-E1: 移动端保持既有当日底部 Sheet（不新增常驻面板）；议程默认跟随今天', () => {
  // 面板槽位仅桌面（!isMobile）挂载 → 手机无右侧面板。
  assert.match(page, /\{!isMobile && \(\s*<div[\s\S]{0,240}sg-calendar__panel-slot/);
  assert.match(calendar, /<MobileSheet/);
  assert.match(calendar, /data-calendar-day-sheet/);
  // 手机当日议程：dayPanel ?? selectedKey ?? todayKey（默认仍跟今天）。
  assert.match(page, /const agendaKey = dayPanel \?\? selectedKey \?\? todayKey;/);
  // 手机紧凑格选中 / 今天同样是圆形标识（20px 正圆；今天带休/班角标时改用 accent 数字以免挤格）。
  assert.match(calendar, /isSelected\s*\?\s*'h-5 w-5 bg-accent-solid text-white'/);
  assert.match(calendar, /isToday && !badgeNode\s*\?\s*'h-5 w-5 bg-accent-soft text-accent'/);
});
