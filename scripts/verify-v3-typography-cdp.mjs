/**
 * Item 147 验收基线 · 脚本 5：字体统一实测（verify-v3-typography-cdp.mjs）。
 *
 * 冻结断言（design.md §21 + 审计 §5 目标口径，规则见 contract.TYPOGRAPHY_RULES）：
 *  - 共享 styleScan 遍历全部可见表面（记录页 / 对象总览 / 9 对象六视图+页头 / 右栏抽屉 /
 *    AI composer 桌面+手机 / 日历月/周/右栏 / 设置页桌面+手机 / Markdown 内容页含代码块+katex /
 *    浮层菜单+popover / 移动 Tab+Sheet+搜索框），采集 fontSize/fontFamily/fontWeight/
 *    lineHeight/letterSpacing（KaTeX 内部排版节点由专用 KATEX_PROBE 覆盖，不进全站字阶/行高扫描）；
 *  - 字号 ⊆ {11,12,14,16,18,20}；字重 ⊆ {400,500,600}（品牌 700 白名单）；
 *    字距仅 uppercase 分组标题 0.02em；行高 ⊆ 登记表（12→17、11→14、14→24、16→24、18→24、
 *    20→28 + 登记例外：日历行高、Markdown 标题/代码、tag mark 11/11）；
 *  - tag 11/14（移动不覆盖行高）；AI 输入框桌面 14/24、手机 16/24（full/bottom 一致）；
 *  - 同角色：卡片/列表/表格标题 14/500、总览卡标题 14/500（不再 16/500）、
 *    按钮 28 高 12/17/500、32/34 高 14/24/500、占位符 == 实值字号；
 *  - 笔记阅读页主标题 `.doc-title` 存在且 computed 18/600/24（Item 164）；
 *  - katex 绝对档（∈ 6 档，无 em 相对字号 → 14.84 判违规）。
 *
 * 用法：node scripts/verify-v3-typography-cdp.mjs [--fail-baseline]
 */
import { createHarness, step } from './acceptance/harness.mjs';
import { OBJECTS } from './acceptance/contract.mjs';
import {
  SCAN_EXPR,
  COMPOSER_PROBE,
  KATEX_PROBE,
  PLACEHOLDER_PROBE,
  analyzeScan,
  tagViolations,
  roleViolations,
} from './acceptance/styleScan.mjs';

const h = await createHarness({
  key: 'typography',
  accKey: 'acc147-typography',
  outDir: 'docs/design/ui-item147-baseline-shots/typography',
});
const { browser, report } = h;

const byKey = Object.fromEntries(OBJECTS.map((o) => [o.key, o]));
const scans = {};
const surfaces = [];
report.writeExtra('scansSummary', {});
report.writeExtra('violations', {});

async function scanSurface(name, note) {
  try {
    const scan = await browser.evaluate(`(${SCAN_EXPR})({ surface: ${JSON.stringify(name)} })`);
    scans[name] = scan;
    surfaces.push(name);
    report.writeExtra('scansSummary', {
      ...report.extra.scansSummary,
      [name]: { elementCount: scan.elementCount, items: scan.items.length, fontFamilies: scan.fontFamilies, note: note ?? '' },
    });
    report.check('surfaces', `${name}：表面可达且采集到文本元素`, scan.elementCount > 0, `elements=${scan.elementCount} items=${scan.items.length}`);
    return scan;
  } catch (err) {
    report.fail('surfaces', `${name}：扫描`, err.message);
    return null;
  }
}

async function closeAnyDialog() {
  await browser.pressKey('Escape');
  await h.sleep(260);
  await browser.evaluate(`(() => { for (const b of __ga('[aria-label="关闭"], [aria-label="关闭详情"], [aria-label="关闭新增视图"]')) b.click(); return true; })()`);
  await h.sleep(220);
}

const ensureView = async (type, name) => {
  const existing = await browser.evaluate(`(() => { const t = __qa('[data-dataview-tab]').find((e) => e.getAttribute('data-view-type') === ${JSON.stringify(type)}); return t ? t.getAttribute('data-dataview-tab') : null; })()`);
  if (existing) {
    await browser.clickViewTab(existing);
    return { ok: true, id: existing };
  }
  const created = await browser.createViewType(type, name ?? `验收${type}`);
  return created;
};

// ══ 桌面 1440×900 ═════════════════════════════════════════════════════════════
await browser.setViewport(1440, 900, false);
await browser.navigate('typo-desktop');

// 1) 记录页 + 桌面 composer
await browser.openNavItem('capture', '记录');
await scanSurface('home:desktop', '记录页桌面（含 AI composer）');
await browser.shot('typo-home-desktop', '记录页桌面');
const composerDesktopHome = await browser.evaluate(COMPOSER_PROBE);
report.writeExtra('composer', { homeDesktop: composerDesktopHome });

// 2) 对象总览（记录页「最近活动 · 查看全部 →」）
const overviewReached = await browser.openObjectsOverview();
report.check('surfaces', 'overview:desktop：对象总览页可达', overviewReached === true, `reached=${overviewReached}`);
await scanSurface('overview:desktop', '对象总览桌面');
await browser.shot('typo-overview-desktop', '对象总览桌面（卡标题 14/500）');

// 3) 9 对象 + 自定义默认视图 / 页头 / 抽屉
for (const object of OBJECTS) {
  const opened = await browser.openObject(object);
  if (opened !== 'clicked') {
    report.fail('surfaces', `object:${object.key}:default 打开`, `nav ${opened}`);
    continue;
  }
  await scanSurface(`object:${object.key}:default`, `${object.label} 默认视图 + 页头`);
}

// 4) 待办六视图（table/board/gallery/list/feed/timeline）
await browser.openObject(byKey.todo);
if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) await ensureView('table', '验收table');
for (const type of ['table', 'board', 'gallery', 'list', 'feed', 'timeline']) {
  const view = await ensureView(type, `验收${type}`);
  if (!view.ok) {
    report.fail('surfaces', `todo:${type}:desktop 视图可用`, view.reason ?? 'create failed');
    continue;
  }
  await scanSurface(`todo:${type}:desktop`, `待办 ${type} 视图`);
  if (type === 'table') {
    await browser.shot('typo-todo-table-desktop', '待办表格桌面');
    const composerTodo = await browser.evaluate(COMPOSER_PROBE);
    report.writeExtra('composer', { ...report.extra.composer, todoDesktop: composerTodo });
  }
  if (type === 'gallery') await browser.shot('typo-todo-gallery-desktop', '待办画廊桌面');
}

// 5) 浮层：字段配置面板 + 视图标签菜单
await browser.clickViewTab('table');
await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 380 });
await scanSurface('overlays:field-config:desktop', '字段配置 popover');
await browser.shot('typo-overlays-field-config', '字段配置 popover');
await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 240 });
const firstTab = await browser.evaluate(`(() => { const t = __qa('[data-dataview-tab]').find((e) => e.getAttribute('data-active') === 'true') || __qa('[data-dataview-tab]')[0]; return t ? t.getAttribute('data-dataview-tab') : null; })()`);
if (firstTab) {
  await browser.clickSelector(`[data-dataview-tab-more="${firstTab}"]`, { settle: 320 });
  await scanSurface('overlays:tab-menu:desktop', '视图标签菜单');
  await browser.shot('typo-overlays-tab-menu', '视图标签菜单');
  await closeAnyDialog();
}

// 6) 右栏抽屉（待办首行）
await browser.openObject(byKey.todo);
await ensureView('table', '验收table');
await browser.clickViewTab('table');
await browser.evaluate(`(() => { const row = __q('[data-dataview-row]'); if (row) row.click(); return true; })()`);
await h.sleep(900);
await scanSurface('drawer:todo:desktop', '待办详情右栏抽屉');
await browser.shot('typo-drawer-todo', '待办详情右栏抽屉');
const drawerOpen = await browser.evaluate(`(() => { const p = __g('[data-detail-panel], [data-object-workspace], [data-object-detail]') || __g('[role="dialog"]'); return Boolean(p && __vis(p)); })()`);
report.check('surfaces', 'drawer:todo:desktop：详情抽屉打开', drawerOpen === true, `open=${drawerOpen}`);
await closeAnyDialog();

// 7) 笔记内容页：Markdown + code + katex
await browser.openObject(byKey.note);
const noteRowClicked = await browser.evaluate(`(() => {
  const row = __q('[data-object-row="acc_note_pinned"]') || __q('[data-list-row]') || __qa('[data-dataview-row]')[0];
  if (!row) return false;
  // Item 161 口径校准：跳过行首拖拽手柄 / 勾选 / 行选择等交互控件，点主按钮（含标题文本）。
  // 仍覆盖笔记内容页正文/标题与 katex 断言（点手柄不会打开详情→空扫描，非实现缺陷）。
  const isControl = (b) =>
    Boolean(b.closest('[data-drag-handle]')) ||
    b.matches('[data-drag-handle]') ||
    Boolean(b.closest('[data-row-select], [data-title-check], [role="checkbox"]')) ||
    b.getAttribute('role') === 'checkbox';
  const buttons = [...row.querySelectorAll('button')].filter((b) => !isControl(b));
  const btn = buttons.find((b) => (b.textContent || '').trim().length > 0) || buttons[0] || row;
  btn.click();
  return true;
})()`);
await h.sleep(1100);
await scanSurface('note-content:desktop', '笔记内容页（Markdown 含 code/katex）');
const katexProbe = await browser.evaluate(KATEX_PROBE);
report.writeExtra('katex', katexProbe);
await browser.shot('typo-note-content-desktop', '笔记内容页 Markdown + katex');
report.check('surfaces', 'note-content:desktop：笔记内容页可达', noteRowClicked === true && katexProbe.found === true, `clicked=${noteRowClicked} katex=${JSON.stringify(katexProbe.items?.slice(0, 2) ?? [])}`);
// Item 164（§21.3.1 / §21.4）：笔记阅读页主标题 `.doc-title` 存在且 computed 18/600/24
const docTitleProbe = await browser.evaluate(`(() => {
  const el = __q('[data-detail-note-header] .doc-title') || __q('.doc-title');
  if (!el) return { found: false, count: __qa('.doc-title').length };
  const cs = getComputedStyle(el);
  return {
    found: true,
    count: __qa('.doc-title').length,
    tag: el.tagName,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    lineHeight: cs.lineHeight,
    text: String(el.value ?? el.textContent ?? '').trim().slice(0, 32),
  };
})()`);
report.writeExtra('docTitle', docTitleProbe);
report.check(
  'roles',
  'note-content:desktop：笔记阅读页主标题 .doc-title 存在且 computed 18/600/24',
  docTitleProbe.found === true &&
    docTitleProbe.fontSize === '18px' &&
    docTitleProbe.fontWeight === '600' &&
    Math.abs(parseFloat(docTitleProbe.lineHeight) - 24) <= 0.6,
  JSON.stringify(docTitleProbe)
);

// 8) 日历：月 / 周 / 右栏
await browser.openNavItem('calendar', '日历');
await scanSurface('calendar:month:desktop', '日历月视图');
await browser.shot('typo-calendar-month-desktop', '日历月视图');
const weekClicked = await browser.evaluate(`(() => {
  const tabs = __qa('[data-calendar-tier] button[role="tab"]');
  const week = tabs.find((t) => (t.textContent || '').trim() === '周');
  if (!week) return false;
  week.click();
  return true;
})()`);
await h.sleep(1300);
await scanSurface('calendar:week:desktop', '日历周视图');
await browser.shot('typo-calendar-week-desktop', '日历周视图');
// 回到月视图点击日期格打开右栏（周视图无日期格）
await browser.evaluate(`(() => { const t = __qa('[data-calendar-tier] button[role="tab"]').find((x) => (x.textContent || '').trim() === '月'); if (t) t.click(); return true; })()`);
await h.sleep(800);
const panelClicked = await browser.evaluate(`(() => {
  const entry = __q('[data-calendar-cell-entry]');
  if (entry) { entry.click(); return 'entry'; }
  const today = __qa('button').find((b) => (b.textContent || '').trim() === '今天');
  if (today) { today.click(); return 'today'; }
  return false;
})()`);
await h.sleep(1000);
await scanSurface('calendar:panel:desktop', '日历右栏当日详情');
const calPanel = await browser.evaluate(`Boolean(__g('[data-calendar-detail-panel], [data-calendar-day-panel]'))`);
report.check('surfaces', 'calendar:panel:desktop：日历右栏打开', calPanel === true, `weekClicked=${weekClicked} panelClicked=${panelClicked} panel=${calPanel}`);
await browser.shot('typo-calendar-panel-desktop', '日历右栏当日详情');

// 9) 设置页桌面
await browser.openNavItem('settings', '设置');
await scanSurface('settings:desktop', '设置页桌面');
await browser.shot('typo-settings-desktop', '设置页桌面');

// ══ 移动端 390×844 ════════════════════════════════════════════════════════════
await browser.setViewport(390, 844, true);
await browser.navigate('typo-mobile');
await browser.evaluate(`(async () => { const tab = __g('[data-mobile-tab="capture"]'); if (tab) { tab.click(); await __sleep(700); } return true; })()`);
await h.sleep(400);
await scanSurface('home:mobile', '记录页移动（含底部 Tab + composer）');
await browser.shot('typo-home-mobile', '记录页移动 390');
const composerMobileHome = await browser.evaluate(COMPOSER_PROBE);
report.writeExtra('composer', { ...report.extra.composer, homeMobile: composerMobileHome });

// 移动对象页：待办卡片 + composer + 抽屉 Sheet
const mobileOpened = await browser.openObjectMobile(byKey.todo);
if (mobileOpened === 'clicked') {
  await scanSurface('todo:mobile', '待办移动卡片 + 工具条 + 底部 composer');
  await browser.shot('typo-todo-mobile', '待办移动 390（卡片）');
  // 移动对象页 composer = FAB → 底部 Sheet（bottom 变体）
  const fabClicked = await browser.evaluate(`(() => { const f = __g('[data-mobile-composer-fab]'); if (!f) return false; f.click(); return true; })()`);
  await h.sleep(700);
  if (fabClicked) {
    await scanSurface('composer-sheet:mobile', '移动 AI 输入 Sheet（bottom 变体）');
    const composerMobileTodo = await browser.evaluate(COMPOSER_PROBE);
    report.writeExtra('composer', { ...report.extra.composer, todoMobile: composerMobileTodo });
    await browser.shot('typo-mobile-composer-sheet', '移动 AI 输入 Sheet');
    await browser.evaluate(`(() => { const b = __g('[aria-label="关闭 AI 输入"]'); if (b) b.click(); return true; })()`);
    await h.sleep(400);
  } else {
    report.fail('surfaces', 'composer-sheet:mobile：打开移动 AI 输入 FAB', 'fab missing');
  }
  const cardClicked = await browser.evaluate(`(() => {
    const row = __q('[data-dataview-table-cards] [data-object-row]') || __q('[data-dataview-table-cards] button');
    if (!row) return false;
    (row.querySelector('button') || row).click();
    return true;
  })()`);
  await h.sleep(950);
  await scanSurface('sheet:todo:mobile', '移动详情 Sheet');
  await browser.shot('typo-mobile-sheet', '移动详情 Sheet');
  await closeAnyDialog();
} else {
  report.fail('surfaces', 'todo:mobile 打开', `nav ${mobileOpened}`);
}

// 笔记移动（列表/画廊 tag）
await browser.openObjectMobile(byKey.note);
await scanSurface('note:mobile', '笔记移动列表（tag 行高）');

// 移动设置页
await browser.evaluate(`(async () => { const tab = __g('[data-mobile-tab="objects"]'); if (tab) { tab.click(); await __sleep(500); } const tool = __g('[data-mobile-objects-tool="settings"]'); if (tool) tool.click(); await __sleep(800); return true; })()`);
await h.sleep(400);
await scanSurface('settings:mobile', '设置页移动');
await browser.shot('typo-settings-mobile', '设置页移动 390');

// 移动搜索框
await browser.evaluate(`(async () => { const tab = __g('[data-mobile-tab="search"]'); if (tab) { tab.click(); await __sleep(700); } return true; })()`);
await h.sleep(500);
await scanSurface('search:mobile', '移动检索页 + 搜索框');

// 移动日历
await browser.evaluate(`(async () => { const tab = __g('[data-mobile-tab="calendar"]'); if (tab) { tab.click(); await __sleep(800); } return true; })()`);
await h.sleep(500);
await scanSurface('calendar:mobile', '移动日历');

// 占位符 vs 实值（桌面表格：待办 / 账单 / 日程）
await browser.setViewport(1440, 900, false);
await browser.navigate('typo-placeholder');
const placeholderMismatches = {};
for (const key of ['todo', 'bill', 'event']) {
  await browser.openObject(byKey[key]);
  const tableOk = await browser.evaluate(`(() => { const t = __qa('[data-dataview-tab]').find((e) => e.getAttribute('data-view-type') === 'table'); if (t) { t.click(); return true; } return false; })()`);
  if (!tableOk) {
    report.fail('roles', `${byKey[key].label}：占位符字号表（前置 table 视图）`, 'table view missing');
    continue;
  }
  // 展开全部字段
  await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 340 });
  for (let i = 0; i < 40; i += 1) {
    const clicked = await browser.evaluate(`(() => { const cb = __qa('[data-field-visible]').find((el) => !el.disabled && !el.checked); if (!cb) return false; cb.click(); return true; })()`);
    if (!clicked) break;
    await h.sleep(110);
  }
  await browser.clickSelector('[data-dataview-toolbar-btn="fields"]', { settle: 240 });
  const probe = await browser.evaluate(PLACEHOLDER_PROBE);
  placeholderMismatches[key] = probe;
}
report.writeExtra('placeholder', placeholderMismatches);

// ══ 断言汇总 ═══════════════════════════════════════════════════════════════════
const desktopSurfaces = surfaces.filter((s) => !s.includes(':mobile'));
const mobileSurfaces = surfaces.filter((s) => s.includes(':mobile'));
const desktopScans = Object.fromEntries(desktopSurfaces.map((s) => [s, scans[s]]));
const mobileScans = Object.fromEntries(mobileSurfaces.map((s) => [s, scans[s]]));
const allScans = Object.fromEntries(surfaces.map((s) => [s, scans[s]]));

const analyses = surfaces.map((s) => analyzeScan(s, scans[s]));
const flat = (k) => analyses.flatMap((a) => a[k].map((v) => ({ ...v, surface: a.surface })));
const badSize = flat('badSize');
const badWeight = flat('badWeight');
const badSpacing = flat('badSpacing');
const badLineHeight = flat('badLineHeight');
report.writeExtra('violations', { badSize, badWeight, badSpacing, badLineHeight });
report.writeExtra('katexExempt', { elements: analyses.reduce((s, a) => s + (a.katexExempt ?? 0), 0), note: 'KaTeX 内部节点不进全站字阶/行高扫描；绝对档由 KATEX_PROBE 断言' });

const fmt = (list, n = 8) =>
  list.slice(0, n).map((v) => `${v.surface}｜${v.samples?.[0] ?? ''}（${v.cls || v.selector}｜${v.fontSize}/${v.lineHeight}/${v.fontWeight}/${v.letterSpacing}｜${v.sourceGuess}）`).join(' ; ') + (list.length > n ? ` … 共 ${list.length} 组` : '');

report.check('typography', '字号集合 ⊆ {11,12,14,16,18,20}', badSize.length === 0, badSize.length ? fmt(badSize) : `scanned ${surfaces.length} surfaces`);
report.check('typography', '字重集合 ⊆ {400,500,600}（品牌 700 白名单）', badWeight.length === 0, badWeight.length ? fmt(badWeight) : 'ok');
report.check('typography', '字距仅大写微标签 0.02em（其余 0）', badSpacing.length === 0, badSpacing.length ? fmt(badSpacing) : 'ok');
report.check('typography', '行高 ⊆ 规范登记表（含日历/Markdown/tag mark 登记例外）', badLineHeight.length === 0, badLineHeight.length ? fmt(badLineHeight, 10) : 'ok');

const tagBadDesktop = desktopSurfaces.flatMap((s) => tagViolations(s, scans[s]));
const tagBadMobile = mobileSurfaces.flatMap((s) => tagViolations(s, scans[s]));
report.check('typography', 'tag 11/14（桌面）', tagBadDesktop.length === 0, tagBadDesktop.length ? fmt(tagBadDesktop, 6) : 'ok');
report.check('typography', 'tag 11/14（手机不被断点覆盖行高）', tagBadMobile.length === 0, tagBadMobile.length ? fmt(tagBadMobile, 6) : 'ok');

const rolesDesktop = roleViolations(desktopSurfaces, desktopScans);
report.writeExtra('violations', { ...report.extra.violations, ...rolesDesktop });
report.check('roles', '卡片/列表/看板标题 14/500', rolesDesktop.cardTitle.length === 0, rolesDesktop.cardTitle.length ? fmt(rolesDesktop.cardTitle, 6) : 'ok');
report.check('roles', '表格主列标题 14/500', rolesDesktop.tableTitle.length === 0, rolesDesktop.tableTitle.length ? fmt(rolesDesktop.tableTitle, 6) : 'ok');
report.check('roles', '对象总览卡标题 14/500（卡内不出现 16）', rolesDesktop.overviewBad.length === 0, rolesDesktop.overviewBad.length ? fmt(rolesDesktop.overviewBad, 6) : 'ok');
report.check('roles', '按钮档位：28 高 = 12/17/500；32/34 高 = 14/24/500', rolesDesktop.buttonBad.length === 0, rolesDesktop.buttonBad.length ? fmt(rolesDesktop.buttonBad, 8) : 'ok');

const composerChecks = report.extra.composer ?? {};
const near = (a, b, tol = 0.6) => Math.abs(a - b) <= tol;
report.check('composer', 'AI 输入框：桌面 14/24（记录页 full + 对象页 bottom）',
  Boolean(composerChecks.homeDesktop?.found) &&
    Boolean(composerChecks.todoDesktop?.found) &&
    near(composerChecks.homeDesktop.fontSize, 14) && near(composerChecks.homeDesktop.lineHeight ?? 0, 24) &&
    near(composerChecks.todoDesktop.fontSize, 14) && near(composerChecks.todoDesktop.lineHeight ?? 0, 24),
  JSON.stringify({ home: composerChecks.homeDesktop, todo: composerChecks.todoDesktop }));
report.check('composer', 'AI 输入框：手机 16/24（记录页 full + 对象页 bottom）',
  Boolean(composerChecks.homeMobile?.found) &&
    Boolean(composerChecks.todoMobile?.found) &&
    near(composerChecks.homeMobile.fontSize, 16) && near(composerChecks.homeMobile.lineHeight ?? 0, 24) &&
    near(composerChecks.todoMobile.fontSize, 16) && near(composerChecks.todoMobile.lineHeight ?? 0, 24),
  JSON.stringify({ home: composerChecks.homeMobile, todo: composerChecks.todoMobile }));
report.check('composer', 'AI 输入框 placeholder 字号 == 实值字号',
  Boolean(composerChecks.homeDesktop?.found) &&
    near(composerChecks.homeDesktop.placeholderFontSize, composerChecks.homeDesktop.fontSize) &&
    Boolean(composerChecks.homeMobile?.found) &&
    near(composerChecks.homeMobile.placeholderFontSize, composerChecks.homeMobile.fontSize),
  JSON.stringify({ desktop: composerChecks.homeDesktop, mobile: composerChecks.homeMobile }));

const phMismatch = Object.entries(placeholderMismatches).flatMap(([k, v]) => (v?.mismatch ?? []).map((m) => ({ object: k, ...m })));
report.check('roles', '占位符「—」字号/行高 == 同列实值（待办/账单/日程）', phMismatch.length === 0, phMismatch.length ? JSON.stringify(phMismatch.slice(0, 5)) : 'ok');

const katexBad = (katexProbe.items ?? []).filter((k) => ![11, 12, 14, 16, 18, 20].some((s) => near(k.fontSize, s, 0.3)));
report.check('typography', 'katex 绝对档 ∈ 六档（无 em 相对字号）', katexProbe.found === true && katexBad.length === 0, JSON.stringify({ found: katexProbe.found, items: katexProbe.items, bad: katexBad }));

await browser.shot('typo-final', '字体扫描收尾');
const summary = await h.finish();
process.exitCode = summary.fail > 0 && !h.failBaseline ? 1 : 0;
