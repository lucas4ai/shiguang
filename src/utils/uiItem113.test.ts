import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calendarDayInfo } from '@shiguang/core';
import { compactCalendarLabel } from '../features/calendar/calendarEntry';

/**
 * Item 113（R29 P0-3 手机紧凑月历补齐信息 + P2-2 日历侧栏点主视图口径）回归锁定：
 * A. 手机紧凑格文案压缩（≤2 字）+ 来源优先级（节气/节日/法定假 > 农历）沿用 calendarDayInfo；
 * B. 紧凑格结构契约：整格日期热区（≥44px 格高）、日期 + 农历/节日文案 + 休/班角标 + 类型图标行；
 * C. 类型聚合交互：点类型图标 → 该类型当日全部条目 Sheet、点 `+` → 当日全部、可返回当日全部；
 * D. Item 118 校准：「常驻当日面板」取代「点击才出侧栏」——面板常驻（不点主视图关闭），
 *    点任意日期立即切换面板当日内容（默认选中今天），移动端继续 MobileSheet 点遮罩关闭。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const calendar = read('src/components/calendar/Calendar.tsx');
const groups = read('src/features/calendar/CalendarCellGroups.tsx');
const page = read('src/features/GlobalCalendarView.tsx');
const adapter = read('src/components/calendar/calendarAdapter.ts');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');

test('113-A1: compactCalendarLabel compresses labels to ≤2 chars without losing priority', () => {
  assert.equal(compactCalendarLabel('圣诞节'), '圣诞');
  assert.equal(compactCalendarLabel('端午节'), '端午');
  assert.equal(compactCalendarLabel('清明节'), '清明');
  assert.equal(compactCalendarLabel('平安夜'), '平安');
  assert.equal(compactCalendarLabel('万圣节'), '万圣');
  assert.equal(compactCalendarLabel('闰六月'), '闰六');
  // ≤2 字原样保留：农历日 / 节气 / 节假日 / 调休
  assert.equal(compactCalendarLabel('二十'), '二十');
  assert.equal(compactCalendarLabel('冬月'), '冬月');
  assert.equal(compactCalendarLabel('冬至'), '冬至');
  assert.equal(compactCalendarLabel('元旦'), '元旦');
  assert.equal(compactCalendarLabel('春节'), '春节');
  assert.equal(compactCalendarLabel('休'), '休');
  assert.equal(compactCalendarLabel('班'), '班');
  assert.equal(compactCalendarLabel('  '), '');
});

test('113-A2: 12-22 冬至 / 12-25 圣诞节 / 01-01 元旦+休 / 12-28 农历 来自 calendarDayInfo', () => {
  const winter = calendarDayInfo('2026-12-22');
  assert.equal(winter.primaryLabel, '冬至');
  assert.equal(compactCalendarLabel(winter.primaryLabel), '冬至');
  const xmas = calendarDayInfo('2026-12-25');
  assert.equal(xmas.primaryLabel, '圣诞节');
  assert.equal(compactCalendarLabel(xmas.primaryLabel), '圣诞');
  const newYear = calendarDayInfo('2026-01-01');
  assert.equal(newYear.primaryLabel, '元旦');
  assert.equal(newYear.dayOffBadge, '休');
  const lunarDay = calendarDayInfo('2026-12-28');
  assert.equal(lunarDay.primaryLabel, '二十');
  assert.equal(lunarDay.dayOffBadge, null);
});

test('113-B1: 紧凑格保持 44px 格高 + 整格日期热区（≥44px），不再用 3px 色点作为主表达', () => {
  assert.match(calendar, /data-calendar-compact/);
  assert.match(calendar, /min-h-\[44px\]/);
  // 行 1（h-5）日期数字 + 区间文案 + 休/班角标；行 2（h-5）类型图标行 → 内容 40px ≤ 44px 格高。
  assert.match(calendar, /flex h-5 max-w-full items-center justify-center gap-px/);
  assert.match(calendar, /relative z-\[2\] flex h-5 min-w-0 max-w-full items-center justify-center/);
  // 日期热区：整格绝对定位按钮（≥44px），CSS 不再钉死 30px 宽高 / ::after 外扩。
  assert.match(calendar, /data-calendar-date=\{key\}[\s\S]{0,300}absolute inset-0 z-0 rounded-lg/);
  assert.doesNotMatch(css, /main \.sg-calendar \[data-calendar-date\]\s*\{[\s\S]*?min-width:\s*30px/);
  assert.doesNotMatch(css, /main \.sg-calendar \[data-calendar-date\]::after/);
  assert.match(css, /main \.sg-calendar \[data-calendar-compact\] \[data-calendar-date\]\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*0/);
  // Item 117：元信息/农历文案走 meta 档（11/16）；数量/`+n` 走 text-2xs 装饰例外（纯数字）。
  assert.match(page, /truncate text-meta/);
  assert.doesNotMatch(calendar, /\[data-calendar-compact\][\s\S]{0,2400}text-\[1[01]px\]/);
});

test('113-B2: 紧凑格渲染农历/节气/节日文案 + 休/班角标（与桌面同源 data 属性，便于验收采集）', () => {
  assert.match(calendar, /renderCompactDateLabel/);
  assert.match(calendar, /renderCompactBadge/);
  assert.match(page, /function CalendarCellDateLabelCompact/);
  assert.match(page, /compactCalendarLabel\(info\.primaryLabel\)/);
  assert.match(page, /data-calendar-lunar-label=\{info\.date\}/);
  assert.match(page, /data-calendar-primary-tone=\{info\.primaryTone\}/);
  assert.match(page, /function CalendarCellDayOffBadgeCompact/);
  assert.match(page, /data-calendar-dayoff=\{info\.dayOffBadge\}/);
  // 主标签优先级沿用 core calendarDayInfo（节气/节日/法定假 > 农历）。
  assert.match(page, /import \{[\s\S]{0,200}calendarDayInfo[\s\S]{0,80}\} from '@shiguang\/core'/);
});

test('113-C1: 紧凑格类型图标聚合复用桌面 CalendarCellGroups 聚合/溢出逻辑（Item 118：只图标 + `+`）', () => {
  assert.match(adapter, /export function sliceCompactTypeGroups/);
  assert.match(adapter, /COMPACT_CELL_TYPE_BUDGET/);
  assert.match(groups, /export function CalendarCellGroupsCompact/);
  assert.match(groups, /sliceCompactTypeGroups\(groups\)/);
  assert.match(groups, /data-calendar-type-group=\{`\$\{dayKey\}::\$\{group\.specUrn\}`\}/);
  assert.match(groups, /data-calendar-spec=\{group\.specUrn\}/);
  assert.match(groups, /data-calendar-group-count=\{count\}/);
  assert.match(groups, /data-calendar-overflow=\{dayKey\}/);
  assert.doesNotMatch(groups, /\stext-2xs(?=\s|")/);
  assert.match(page, /renderCompactCellContent/);
  assert.match(page, /CalendarCellGroupsCompact/);
  // 手机紧凑类型行不渲染桌面悬浮 Popover（避免移动端 hover 依赖）。
  const compact = groups.slice(groups.indexOf('export function CalendarCellGroupsCompact'));
  assert.doesNotMatch(compact.slice(0, compact.indexOf('export function CalendarCellGroups(')), /<Popover/);
  // Item 118：格内只渲染对象类型图标，不带任何对象说明文字 / 计数文案；数量只在 title / aria-label；
  // 溢出折叠为 `+` 图标（lucide Plus），不再显示 `+n` / 计数数字。
  assert.doesNotMatch(compact, /\{count > 1 \?/, '紧凑格不再渲染计数文案');
  assert.ok(!compact.includes('sg-text-2xs'), '紧凑格不再使用数字徽标类');
  assert.match(compact, /<Plus className="h-3 w-3 shrink-0"/);
  assert.doesNotMatch(compact, /\+\{hiddenCount\}/);
  assert.match(compact, /title=\{`\$\{specLabel\} · \$\{count\} 条`\}/);
});

test('113-C2: 点类型图标 → 该类型当日全部条目 Sheet（可返回当日全部）；点 +n → 当日全部', () => {
  // Calendar：类型选择与 selectedKey 联动，手机 Sheet 携带 specUrn / clearSpec。
  assert.match(calendar, /const \[mobileSpec, setMobileSpec\] = useState<string \| null>\(null\)/);
  assert.match(calendar, /openType: \(specUrn\) => selectDay\(key, specUrn\)/);
  assert.match(calendar, /openDay: \(\) => selectDay\(key, null\)/);
  assert.match(calendar, /specUrn: mobileSpec/);
  assert.match(calendar, /clearSpec: \(\) => setMobileSpec\(null\)/);
  assert.match(calendar, /ariaLabel=\{mobileSpec \? `\$\{mobileSpecLabel\} 清单` : '当日清单'\}/);
  // GlobalCalendarView：按类型过滤当日全部条目 + 当日全部按钮。
  assert.match(page, /const specUrn = ctx\?\.specUrn \?\? null/);
  assert.match(page, /\.filter\(\(entry\) => !specUrn \|\| entry\.obj\.spec_urn === specUrn\)/);
  assert.match(page, /data-calendar-day-type-panel=\{specUrn\}/);
  assert.match(page, /data-calendar-day-type-clear/);
  assert.match(page, /onClick=\{\(\) => ctx\?\.clearSpec\(\)\}/);
  assert.match(page, /specLabelOf: \(specUrn\) => getSpecLabel\(specUrn\)/);
});

test('113-D1: 校准 Item 118 / 124 — 右侧当日详情面板点击才滑出，点日期立即切换当日内容，点主视图空白关闭', () => {
  // 对象抽屉原口径仍在（未改动）。
  assert.match(drawer, /if \(\s*target\.closest\('main'\) &&/);
  assert.match(drawer, /button, a, input, select, textarea, label, \[role="button"\], \[role="checkbox"\], \[data-object-row\]/);
  // Item 124：无 document 级点击监听（onDocClick 已移除）；关闭走主视图容器 onClick（交互区豁免）。
  assert.ok(!page.includes('onDocClick'), '不用 document 级点击监听（避免与日期格 / 类型图标竞争）');
  assert.ok(!page.includes('closeSidebar'), '旧侧边栏关闭入口已移除');
  assert.match(read('src/features/calendar/CalendarDayPanel.tsx'), /data-calendar-detail-panel/);
  assert.match(page, /data-calendar-main[\s\S]{0,360}onClick=\{handleMainClick\}/);
  // 面板默认不展开（选中日 null）+ 点击日期才挂载。
  assert.match(page, /const \[selectedKey, setSelectedKey\] = useState<string \| null>\(null\)/);
  assert.match(page, /\{selectedKey && selectedDayInfo && \(\s*<CalendarDayPanel/);
  assert.match(page, /onOpenType=\{openTypePanel\}/);
  assert.match(page, /openTypePanel = useCallback/);
  assert.match(page, /openDayPanel = useCallback/);
  assert.match(page, /onSelectedKeyChange=\{handleSelectedKeyChange\}/);
  // 移动端继续 MobileSheet 点遮罩关闭。
  assert.match(calendar, /onClose=\{\(\) => selectDay\(null, null\)\}/);
});

test('113-D2: 面板二级详情沿用既有表单编辑失焦先提交（renderObjectDetail 注入未变）', () => {
  // 面板常驻 + 二级详情复用 App 注入的既有详情组件（未改动表单提交链路）。
  assert.match(page, /renderDetail=\{renderObjectDetail\}/);
  assert.match(
    read('src/features/calendar/CalendarDayPanel.tsx'),
    /renderDetail\(detailObj, \{/
  );
});
