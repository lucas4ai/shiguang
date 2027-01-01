/**
 * Item 164 阶段 8 收尾验收实测（shiguang v3.0 · 无依赖 CDP 脚本）。
 *
 * 覆盖（Owner 拍板 4 项 + 阶段 8 文档/规范收尾）：
 *  A. 行选择列缺省关闭（§24.6.1 #1）：桌面待办表格默认无选择列 → 开关开启出现 → 刷新持久化 → 关闭恢复；
 *     移动卡片同样遵循并持久化（`data-row-select-mobile`）。
 *  B. 笔记阅读页主标题 `.doc-title` 存在且 computed 18/600/24（§21.3.1 / §21.4）。
 *  C. 手机 390×844 推荐 chips：视觉高 24（§22.5）、热区 ≥44（伪元素外扩）、单行横滑 + 右缘 24px 渐隐。
 *  D. 旧组件死文件清理（Item 164）：清单文件物理删除且 `src/**`（非测试）无 import / JSX 引用。
 *  E. 1024×640 周视图 + 400 面板：<1280 面板改覆盖层（slot position absolute），周列宽 ≥64（修 R31 P1-4 残留）。
 *  F. 清理后各页可渲染（记录 / 对象总览 / 检索 / 日历 / 设置 + 10 对象页；无 ErrorBoundary）。
 *
 * 自包含：独立端口 + 隔离 `SHIGUANG_DATA_DIR`（TEMP 可指向 E:\ora-temp）；不触碰 3000 预览与 `~/.shiguang/data`。
 * 用法：pnpm build 后 `TEMP=E:/ora-temp node scripts/verify-item164-cdp.mjs --out docs/design/ui-item164-shots`
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHarness, step } from './acceptance/harness.mjs';
import { OBJECTS } from './acceptance/contract.mjs';

const h = await createHarness({
  key: 'item164',
  accKey: 'acc164',
  outDir: 'docs/design/ui-item164-shots',
});
const { browser, report } = h;
const sleep = h.sleep;
const byKey = Object.fromEntries(OBJECTS.map((o) => [o.key, o]));

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));

// ── 公共探针 ───────────────────────────────────────────────────────────────
const PAGE_HELPERS = `
  const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
  const pseudoExpand = (el) => {
    let l = 0, r = 0, t = 0, b = 0;
    for (const pseudo of ['::after', '::before']) {
      const p = getComputedStyle(el, pseudo);
      if (!p || p.content === 'none') continue;
      const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
      const top = px(p.top), bottom = px(p.bottom), left = px(p.left), right = px(p.right);
      if (top < 0) t = Math.max(t, -top);
      if (bottom < 0) b = Math.max(b, -bottom);
      if (left < 0) l = Math.max(l, -left);
      if (right < 0) r = Math.max(r, -right);
    }
    return { l, r, t, b };
  };
  const hitOf = (el) => {
    const rect = el.getBoundingClientRect();
    const e = pseudoExpand(el);
    return { w: Math.round(rect.width + e.l + e.r), h: Math.round(rect.height + e.t + e.b), rectH: Math.round(rect.height), rectW: Math.round(rect.width), expand: e };
  };
`;

const selectionProbe = () =>
  browser.evaluate(`(() => {
    const toggle = __q('[data-selection-toggle]');
    return {
      selectionCol: Boolean(__q('[data-selection-col]')),
      selectAll: Boolean(__q('[data-select-all]')),
      rowCheckboxes: __qa('[data-row-select]').length,
      mobileCheckboxes: __qa('[data-row-select-mobile]').length,
      toggle: Boolean(toggle),
      pressed: toggle ? toggle.getAttribute('aria-pressed') : null,
    };
  })()`);

const openTodoDesktop = async (tag) => {
  await browser.navigate(tag);
  await browser.openObject(byKey.todo);
  if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) {
    await browser.createViewType('table', '收尾验收表格');
  }
  await browser.clickViewTab('table');
  await sleep(450);
};

const openTodoMobile = async (tag) => {
  await browser.navigate(tag);
  await browser.openObjectMobile(byKey.todo);
  await sleep(600);
};

// ══ A. 行选择列缺省关闭 + 开关 + 持久化（桌面）══════════════════════════════
await browser.setViewport(1440, 900, false);
await openTodoDesktop('item164-selection');
const selDefault = await selectionProbe();
await step(report, 'item164:selection', '桌面待办表格：行选择列缺省关闭（无选择列 / 无行复选框 / 开关 aria-pressed=false）', async () => ({
  ok: selDefault.toggle && !selDefault.selectionCol && !selDefault.selectAll && selDefault.rowCheckboxes === 0 && selDefault.pressed === 'false',
  detail: JSON.stringify(selDefault),
}));
await browser.shot('sel-default-off', '待办表格默认无选择列（Item 164）');
await browser.clickSelector('[data-selection-toggle]', { settle: 320 });
const selOn = await selectionProbe();
await step(report, 'item164:selection', '开关开启后出现选择列（表头全选 + 行复选框 + aria-pressed=true）', async () => ({
  ok: selOn.selectionCol && selOn.selectAll && selOn.rowCheckboxes >= 3 && selOn.pressed === 'true',
  detail: JSON.stringify(selOn),
}));
await browser.shot('sel-toggle-on', '开关开启后出现选择列（Item 164）');
await browser.navigate('item164-selection-persist');
await browser.openObject(byKey.todo);
if (!(await browser.evaluate(`Boolean(__q('[data-dataview-tab="table"]'))`))) await browser.createViewType('table', '收尾验收表格');
await browser.clickViewTab('table');
await sleep(450);
const selPersisted = await selectionProbe();
await step(report, 'item164:selection', '选择列开关刷新后保持（data_views_v2 持久化，aria-pressed=true）', async () => ({
  ok: selPersisted.selectionCol && selPersisted.selectAll && selPersisted.rowCheckboxes >= 3 && selPersisted.pressed === 'true',
  detail: JSON.stringify(selPersisted),
}));
await browser.clickSelector('[data-selection-toggle]', { settle: 320 });
const selOff = await selectionProbe();
await step(report, 'item164:selection', '关闭开关恢复默认（无选择列，aria-pressed=false）', async () => ({
  ok: !selOff.selectionCol && !selOff.selectAll && selOff.rowCheckboxes === 0 && selOff.pressed === 'false',
  detail: JSON.stringify(selOff),
}));

// 移动卡片行选择同遵循并持久化
await browser.setViewport(390, 844, true);
await openTodoMobile('item164-selection-mobile');
const mobDefault = await selectionProbe();
await step(report, 'item164:selection', '移动 390：待办卡片行选择默认关闭（无 data-row-select-mobile）', async () => ({
  ok: mobDefault.toggle && mobDefault.mobileCheckboxes === 0 && mobDefault.pressed === 'false',
  detail: JSON.stringify(mobDefault),
}));
await browser.clickSelector('[data-selection-toggle]', { settle: 360 });
const mobOn = await selectionProbe();
await step(report, 'item164:selection', '移动 390：开启后卡片出现行复选框（data-row-select-mobile ≥1）', async () => ({
  ok: mobOn.mobileCheckboxes >= 1 && mobOn.pressed === 'true',
  detail: JSON.stringify(mobOn),
}));
await browser.shot('sel-mobile-on', '移动卡片开启行选择（Item 164）');
await openTodoMobile('item164-selection-mobile-persist');
const mobPersisted = await selectionProbe();
await step(report, 'item164:selection', '移动 390：行选择开启态刷新后保持（同视图 data_views_v2 持久化）', async () => ({
  ok: mobPersisted.mobileCheckboxes >= 1 && mobPersisted.pressed === 'true',
  detail: JSON.stringify(mobPersisted),
}));
await browser.clickSelector('[data-selection-toggle]', { settle: 360 });

// ══ C. 手机 390×844 推荐 chips（视觉 24 / 热区 ≥44 / 横滑 + 右缘渐隐）══════
await browser.navigate('item164-chips');
await browser.evaluate(`(async () => { const tab = __g('[data-mobile-tab="capture"]'); if (tab) { tab.click(); await __sleep(700); } return true; })()`);
await sleep(500);
const chipsProbe = await browser.evaluate(`(() => {
  ${PAGE_HELPERS}
  const sug = document.querySelector('.sg-composer-suggestions');
  const chips = sug ? [...sug.querySelectorAll('button')].map((b) => hitOf(b)) : [];
  const cs = sug ? getComputedStyle(sug) : null;
  return sug ? {
    overflowX: cs.overflowX,
    scrollW: sug.scrollWidth,
    clientW: sug.clientWidth,
    mask: (cs.maskImage || cs.webkitMaskImage || 'none'),
    fadeRight: sug.getAttribute('data-chips-fade-right'),
    count: chips.length,
    visualH: chips.length ? Math.min(...chips.map((c) => c.rectH)) : null,
    maxVisualH: chips.length ? Math.max(...chips.map((c) => c.rectH)) : null,
    minHitH: chips.length ? Math.min(...chips.map((c) => c.h)) : null,
    expand: chips.length ? chips[0].expand : null,
  } : null;
})()`);
report.writeExtra('chips', chipsProbe);
await step(report, 'item164:chips', '手机 390：推荐 chips 视觉高 24（所有 chip h === 24）', async () => ({
  ok: Boolean(chipsProbe) && chipsProbe.count > 0 && chipsProbe.visualH === 24 && chipsProbe.maxVisualH === 24,
  detail: JSON.stringify({ count: chipsProbe?.count, visualH: chipsProbe?.visualH, maxVisualH: chipsProbe?.maxVisualH }),
}));
await step(report, 'item164:chips', '手机 390：chip 热区 ≥44（伪元素外扩 10px，§22.5 40 下限之上）', async () => ({
  ok: Boolean(chipsProbe) && chipsProbe.minHitH >= 44,
  detail: JSON.stringify({ minHitH: chipsProbe?.minHitH, expand: chipsProbe?.expand }),
}));
await step(report, 'item164:chips', '手机 390：单行横滑 + 右缘 24px 渐隐（overflow-x auto / scrollW>clientW / mask / fade-right）', async () => ({
  ok:
    Boolean(chipsProbe) &&
    chipsProbe.overflowX === 'auto' &&
    chipsProbe.scrollW > chipsProbe.clientW &&
    chipsProbe.mask !== 'none' &&
    chipsProbe.fadeRight === 'true',
  detail: JSON.stringify({ overflowX: chipsProbe?.overflowX, sw: chipsProbe?.scrollW, cw: chipsProbe?.clientW, fadeRight: chipsProbe?.fadeRight, mask: (chipsProbe?.mask || '').slice(0, 70) }),
}));
await browser.shot('chips-mobile-24', '手机 390 推荐 chips 视觉 24 + 热区 44 + 右缘渐隐（Item 164）');

// ══ B. 笔记阅读页主标题 .doc-title 18/600/24 + F. 各页可渲染（桌面）══════════
await browser.setViewport(1440, 900, false);
await browser.navigate('item164-note');
await browser.openObject(byKey.note);
await sleep(600);
const noteRowClicked = await browser.evaluate(`(() => {
  const row = __q('[data-object-row="acc_note_pinned"]') || __q('[data-list-row]') || __qa('[data-dataview-row]')[0];
  if (!row) return false;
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
await sleep(1000);
const docTitle = await browser.evaluate(`(() => {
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
report.writeExtra('docTitle', docTitle);
await step(report, 'item164:doc-title', '笔记阅读页主标题 .doc-title 存在且 computed 18/600/24', async () => ({
  ok:
    noteRowClicked === true &&
    docTitle.found === true &&
    docTitle.fontSize === '18px' &&
    docTitle.fontWeight === '600' &&
    Math.abs(parseFloat(docTitle.lineHeight) - 24) <= 0.6,
  detail: JSON.stringify({ noteRowClicked, ...docTitle }),
}));
await browser.shot('note-doc-title-18', '笔记阅读页主标题 .doc-title 18/600/24（Item 164）');

// 清理后各页可渲染（记录 / 对象总览 / 检索 / 日历 / 设置 + 10 对象页）
const renderProbe = () =>
  browser.evaluate(`(() => ({
    boundary: Boolean(__q('[data-app-error-boundary]') || __g('[data-app-error-boundary]')),
    mainVisible: (() => { const m = __g('main'); return Boolean(m && m.getBoundingClientRect().width > 200); })(),
    dataview: Boolean(__q('[data-dataview]')),
    calendar: Boolean(__q('[data-global-calendar]')),
    settings: Boolean(__q('[data-settings-root]')),
    overview: Boolean(__q('[data-overview-card], [data-object-overview-grid]')),
    search: Boolean(__q('[data-search-view], [data-search-input], main')),
  }))()`);
await browser.navigate('item164-pages');
const pages = {};
pages.capture = await renderProbe();
await browser.navigate('item164-pages-2');
await browser.openNavItem('search', '检索');
pages.search = await renderProbe();
await browser.openNavItem('calendar', '日历');
pages.calendar = await renderProbe();
await browser.openNavItem('settings', '设置');
pages.settings = await renderProbe();
await browser.navigate('item164-pages-3');
await browser.openObjectsOverview();
pages.overview = await renderProbe();
await browser.shot('pages-overview', '对象总览（清理后可渲染）');
for (const object of OBJECTS) {
  await browser.openObject(object);
  await sleep(420);
  pages[`object:${object.key}`] = await renderProbe();
}
report.writeExtra('pages', pages);
const pagesOk = Object.entries(pages).every(([, p]) => p.boundary === false && p.mainVisible === true);
await step(report, 'item164:pages', '清理后各页可渲染（记录 / 检索 / 日历 / 设置 / 总览 + 10 对象页，无 ErrorBoundary）', async () => ({
  ok: pagesOk,
  detail: JSON.stringify(Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, { boundary: v.boundary, main: v.mainVisible }]))),
}));
await browser.openObject(byKey.todo);
await sleep(300);
await browser.shot('pages-todo-after-cleanup', '待办对象页（清理后可渲染）');

// ══ D. 旧组件死文件清理（物理删除 + 非测试源码无引用）═══════════════════════
const DEAD_FILES = [
  'src/components/shared/ObjectTable.tsx',
  'src/components/shared/objectTableModel.ts',
  'src/components/shared/FieldConfigDialog.tsx',
  'src/components/shared/Board.tsx',
  'src/components/shared/boardUtils.ts',
  'src/components/shared/CardView.tsx',
  'src/components/shared/QuickAddShell.tsx',
  'src/components/shared/ObjectQuickAdd.tsx',
  'src/components/shared/ObjectPageShell.tsx',
  'src/components/shared/ListTools.tsx',
  'src/components/shared/TableConfigControl.tsx',
  'src/components/todo/TodoQuickAdd.tsx',
  'src/components/todo/TodoBoardConfigControl.tsx',
  'src/components/todo/TodoBoardCard.tsx',
  'src/components/task/TaskBoard.tsx',
  'src/components/task/TaskBoardCard.tsx',
  'src/components/idea/IdeaBoardCard.tsx',
  'src/features/views/AppFlowyViewContent.tsx',
  'src/features/views/AppFlowyViewControls.tsx',
  'src/features/views/useAppFlowyViews.ts',
  'src/features/views/appFlowyViewModel.ts',
  'src/features/todo/todoBoardPrefs.ts',
  'src/features/home/HomeDigestPanel.tsx',
  'src/features/home/homeDigestRows.ts',
];
const stillThere = DEAD_FILES.filter((rel) => exists(rel));
await step(report, 'item164:cleanup', `旧组件死文件物理删除（${DEAD_FILES.length} 个均不存在）`, async () => ({
  ok: stillThere.length === 0,
  detail: stillThere.length ? `still exists: ${stillThere.join(', ')}` : `deleted ${DEAD_FILES.length} files`,
}));
const deadNames = [
  'ObjectTable',
  'objectTableModel',
  'FieldConfigDialog',
  'TableConfigControl',
  'ListTools',
  'QuickAddShell',
  'ObjectQuickAdd',
  'TodoQuickAdd',
  'ObjectPageShell',
  'AppFlowyViewContent',
  'AppFlowyViewControls',
  'useAppFlowyViews',
  'appFlowyViewModel',
  'TodoBoardConfigControl',
  'TodoBoardCard',
  'TaskBoardCard',
  'IdeaBoardCard',
  'HomeDigestPanel',
  'homeDigestRows',
  'todoBoardPrefs',
];
const importOffenders = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      walk(rel);
      continue;
    }
    if (!/\.(ts|tsx|css)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
    const src = read(rel);
    for (const name of deadNames) {
      const importRe = new RegExp(`(?:from\\s+['"][^'"]*/${name}['"]|import\\s*\\(\\s*['"][^'"]*/${name}['"])`);
      const jsxRe = new RegExp(`<(?:${name})\\b`);
      if (importRe.test(src)) importOffenders.push(`${rel} → import ${name}`);
      if (jsxRe.test(src)) importOffenders.push(`${rel} → <${name}>`);
    }
  }
};
walk('src');
await step(report, 'item164:cleanup', 'src/**（非测试）无旧组件 import / JSX 残余引用', async () => ({
  ok: importOffenders.length === 0,
  detail: importOffenders.length ? importOffenders.slice(0, 12).join(' | ') : '0 residual imports/jsx',
}));
const appSrc = read('src/App.tsx');
await step(report, 'item164:cleanup', 'App.tsx 无 onQuickCreate / HomeDigestPanel 残留；shared/index.ts 无旧导出', async () => ({
  ok:
    !appSrc.includes('onQuickCreate') &&
    !appSrc.includes('HomeDigestPanel') &&
    !read('src/components/shared/index.ts').includes("'./ObjectTable'") &&
    !read('src/components/shared/index.ts').includes("'./QuickAddShell'"),
  detail: `onQuickCreate=${appSrc.includes('onQuickCreate')}`,
}));

// ══ E. 1024×640 周视图 + 400 面板（<1280 覆盖层 → 列宽 ≥64）════════════════
await browser.setViewport(1024, 640, false);
await browser.navigate('item164-week');
await browser.openNavItem('calendar', '日历');
await sleep(500);
// 月视图点今天/首个日期格展开面板
const openedMonth = await browser.evaluate(`(() => {
  const grid = __q('[data-calendar-month-grid]');
  if (!grid) return { ok: false, reason: 'no month grid' };
  const cell = grid.querySelector('[data-calendar-date]');
  if (!cell) return { ok: false, reason: 'no date cell' };
  cell.click();
  return { ok: true, key: cell.getAttribute('data-calendar-date') };
})()`);
await sleep(900);
// 切周视图（selectedKey 保留 → 面板保持展开）
const weekClicked = await browser.evaluate(`(() => {
  const tabs = [...document.querySelectorAll('[data-calendar-tier] [role="tab"]')];
  const week = tabs.find((t) => (t.textContent || '').trim() === '周');
  if (!week) return false;
  week.click();
  return true;
})()`);
await sleep(900);
// 周视图事件块点击 → 展开面板（面板保持打开）
const weekBlockClicked = await browser.evaluate(`(() => {
  const block = document.querySelector('[data-calendar-week-block]');
  if (!block) return false;
  block.click();
  return true;
})()`);
await sleep(900);
const weekProbe = await browser.evaluate(`(() => {
  const cols = [...document.querySelectorAll('[data-week-day-col]')];
  const slot = document.querySelector('[data-calendar-panel-slot]');
  const panel = document.querySelector('[data-calendar-detail-panel]');
  const main = document.querySelector('[data-calendar-main]');
  const slotCs = slot ? getComputedStyle(slot) : null;
  const mainRect = main ? main.getBoundingClientRect() : null;
  const colRects = cols.map((c) => c.getBoundingClientRect());
  const panelRect = panel ? panel.getBoundingClientRect() : null;
  return {
    tier: document.querySelector('[data-global-calendar]')?.getAttribute('data-calendar-tier') ?? null,
    panelOpen: Boolean(panel),
    colCount: cols.length,
    colWidth: colRects[0] ? Math.round(colRects[0].width * 10) / 10 : 0,
    minColWidth: colRects.length ? Math.round(Math.min(...colRects.map((r) => r.width)) * 10) / 10 : 0,
    colsVisible: new Set(colRects.map((r) => Math.round(r.left))).size,
    slotOpen: slot ? slot.getAttribute('data-open') : null,
    slotPosition: slotCs ? slotCs.position : null,
    mainWidth: mainRect ? Math.round(mainRect.width) : null,
    panelWidth: panelRect ? Math.round(panelRect.width) : null,
    panelOverlaysMain: Boolean(panelRect && mainRect && panelRect.left < mainRect.right - 1 && panelRect.right > mainRect.left + 1),
    onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
  };
})()`);
report.writeExtra('week1024', { openedMonth, weekClicked, weekBlockClicked, ...weekProbe });
await browser.shot('week-1024x640-panel', '1024×640 周视图 + 400 面板覆盖层（列宽 ≥64，Item 164）');
await step(report, 'item164:week', '1024×640 周视图面板为覆盖层（<1280 slot position absolute；不压缩周列宽）', async () => ({
  ok: weekClicked === true && weekBlockClicked === true && weekProbe.tier === 'week' && weekProbe.panelOpen === true && weekProbe.slotOpen === 'true' && weekProbe.slotPosition === 'absolute',
  detail: JSON.stringify({ openedMonth, weekClicked, weekBlockClicked, tier: weekProbe.tier, panelOpen: weekProbe.panelOpen, slotOpen: weekProbe.slotOpen, slotPosition: weekProbe.slotPosition }),
}));
await step(report, 'item164:week', '1024×640 周视图列宽 ≥64（7 列可见 / 无横向溢出 / 一页不滚动）', async () => ({
  ok:
    weekProbe.colCount === 7 &&
    weekProbe.colsVisible === 7 &&
    weekProbe.minColWidth >= 64 &&
    weekProbe.onePage === true &&
    weekProbe.noHorizontalOverflow === true,
  detail: JSON.stringify({ colWidth: weekProbe.colWidth, minColWidth: weekProbe.minColWidth, cols: weekProbe.colsVisible, onePage: weekProbe.onePage, hOverflow: weekProbe.noHorizontalOverflow }),
}));

const summary = await h.finish();
console.log(`[item164] total=${summary.total} pass=${summary.pass} fail=${summary.fail}`);
