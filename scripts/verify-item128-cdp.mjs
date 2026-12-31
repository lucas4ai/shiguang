/**
 * Item 128 验收实测（无依赖 CDP 脚本）：日历舞台比例协调 + 右侧面板与对象侧栏统一（design.md §10.11）。
 *
 * 覆盖：
 *  - 舞台比例：页面容器 md:max-w-[1120px] 居中（工具栏与边界卡左右边对齐）、根内联 --sg-calendar-rows、
 *    网格 / 卡片 / 面板 max-height 封顶（高度由内容决定；5 / 6 行单元格同高 120px）；
 *    1440×900 实测：容器 1120、卡 1120×684（5 行）/ 1120×808（6 行）、网格 1096×616 / 1096×740、
 *    单元格 152.9×120；面板展开让位：主区 708、网格 682×616、单元格 94×120（不触发窄格）、7 列可见零遮挡；
 *  - 格内层级：日期圆 28px / 18·600、农历 12/400、类型图标按钮 24px / 图标 16px / 行高 24px；
 *  - 右栏统一（§10.8）：面板宽 = min(--sg-detail-drawer-w, 40vw)（默认 400px，可拖拽 / 键盘 ←→ / 双击复原，
 *    localStorage shiguang_detail_panel_width 与对象侧栏共享）；外壳 rounded-xl + hairline + surface +
 *    --sg-shadow-popover；复用 DetailScaffold（44px 顶栏 + 左置「✕ 关闭」）+ DetailPanelBody（padding 16 /
 *    分组间距 24）+ DetailPanelSection（12/17/600 大写分组标题）+ 条目 14/500 + meta 12/400 tabular；
 *  - 不变项：7 列全可见零遮挡、无横向滚动 / 不换行、一页不滚动、全格 overlapPx = 0 / clippedParts = 0、
 *    点击展开与关闭、跨月关闭、浅/深主题、6 行月、手机 390×844 紧凑月历 + Sheet；
 *  - 另截「对象详情侧栏」并排对比图（同一 1440×900 视口）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3278 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3278
 *   node scripts/verify-item128-cdp.mjs --base-url http://127.0.0.1:3278 --out docs/design/ui-item128-shots
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3278');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item128-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9900 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item128-cdp-${Date.now()}`);
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('No Chrome/Edge binary found');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-features=Translate,msEdgeIdentity',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

let ws;
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(`eval failed: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
  }
  return result.result?.value;
}
async function shot(name, clip) {
  const params = { format: 'png' };
  if (clip) params.clip = { ...clip, scale: clip.scale ?? 1 };
  const { data } = await send('Page.captureScreenshot', params);
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  return name;
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(360);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item128=${tag}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
  await sleep(200);
};
const moveTo = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await sleep(120);
};
const clickAt = async (x, y, wait = 460) => {
  await moveTo(x, y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(wait);
};
const centerOf = (selector) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
async function clickSelector(selector, wait = 480) {
  const c = await centerOf(selector);
  if (!c) return { clicked: false };
  await clickAt(c.x, c.y, wait);
  return { clicked: true, ...c };
}
const dismissToasts = async () => {
  for (let i = 0; i < 3; i += 1) {
    const n = await evaluate(`(() => { const list = [...document.querySelectorAll('[data-toast-dismiss]')]; list.forEach(b => b.click()); return list.length; })()`);
    if (!n) break;
    await sleep(180);
  }
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1272, y: 4, button: 'none', buttons: 0 });
  await sleep(240);
};
const tapAt = async (x, y, wait = 650) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(wait);
};
async function clickDateCell(key, wait = 560) {
  const p = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${key}"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 14), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  if (!p) return { clicked: false };
  await clickAt(p.x, p.y, wait);
  return { clicked: true, ...p };
}
async function clickTabOnNav(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 650));
    return el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 700));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
const goMonth = async (year, month) =>
  evaluate(`(async () => {
    const title = document.querySelector('[data-calendar-title]');
    if (!title) return null;
    const parse = () => {
      const m = (title.textContent || '').match(/(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月/);
      return m ? { y: Number(m[1]), m: Number(m[2]) } : null;
    };
    let guard = 0;
    while (guard < 36) {
      const cur = parse();
      if (!cur) break;
      const curIdx = cur.y * 12 + cur.m;
      const wantIdx = ${year} * 12 + ${month};
      if (curIdx === wantIdx) break;
      document.querySelector(curIdx < wantIdx ? '[data-calendar-nav-next]' : '[data-calendar-nav-prev]')?.click();
      await new Promise(r => setTimeout(r, 320));
      guard += 1;
    }
    return title.textContent.trim();
  })()`);

const metrics = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const raw = (el) => el ? el.getBoundingClientRect() : null;
    const overlap = (a, b) => {
      if (!a || !b) return 0;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return w > 0.5 && h > 0.5 ? Math.round(w * h) : 0;
    };
    const main = document.querySelector('main');
    const stage = document.querySelector('[data-calendar-stage]');
    const mainEl = document.querySelector('[data-calendar-main]');
    const surface = document.querySelector('[data-calendar-surface]');
    const monthGrid = document.querySelector('[data-calendar-month-grid]');
    const cells = [...document.querySelectorAll('[data-calendar-month-grid] [data-calendar-cell], [data-calendar-compact] [data-calendar-cell]')];
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const slot = document.querySelector('[data-calendar-panel-slot]');
    const toolbar = document.querySelector('[data-calendar-toolbar]');
    const count = document.querySelector('[data-calendar-count]');
    const toolbarLegend = document.querySelector('[data-calendar-legend]');
    const stageRect = raw(stage);
    const mainRect = raw(mainEl);

    // 全格重叠 / 裁剪扫描：日期数字 vs 农历 vs 图标组 vs 休班角标 两两 overlapPx；
    // 每个可见块都必须完整落在格内（裁切 = 溢出格边界 > 0.5px）。
    let maxOverlap = 0;
    let overlapPairs = [];
    let clipped = 0;
    let clippedDetail = [];
    let lunarHidden = 0;
    let iconsHidden = 0;
    let cellCount = 0;
    let worstCell = null;
    for (const cell of cells) {
      cellCount += 1;
      const cr = cell.getBoundingClientRect();
      const parts = [];
      const num = cell.querySelector('[data-calendar-daynum]');
      if (num) parts.push({ name: 'daynum', el: num });
      const lunar = cell.querySelector('[data-calendar-lunar-label]');
      if (lunar && getComputedStyle(lunar).display !== 'none' && lunar.getBoundingClientRect().height > 0) {
        parts.push({ name: 'lunar', el: lunar });
      } else if (lunar) lunarHidden += 1;
      const badge = cell.querySelector('[data-calendar-dayoff]');
      if (badge) parts.push({ name: 'dayoff', el: badge });
      const iconRow = cell.querySelector('[data-calendar-cell-icons]');
      if (iconRow) {
        if (getComputedStyle(iconRow).display === 'none') iconsHidden += 1;
        const buttons = [...iconRow.querySelectorAll('[data-calendar-type-group], [data-calendar-overflow]')];
        buttons.forEach((b, i) => parts.push({ name: 'icon' + i, el: b }));
      }
      for (let i = 0; i < parts.length; i += 1) {
        for (let j = i + 1; j < parts.length; j += 1) {
          const n1 = parts[i].name.startsWith('icon') ? 'icons' : parts[i].name;
          const n2 = parts[j].name.startsWith('icon') ? 'icons' : parts[j].name;
          if (n1 === 'icons' && n2 === 'icons') continue;
          const o = overlap(raw(parts[i].el), raw(parts[j].el));
          if (o > maxOverlap) {
            maxOverlap = o;
            worstCell = cell.getAttribute('data-calendar-cell');
          }
          if (o > 0.5) overlapPairs.push({ cell: cell.getAttribute('data-calendar-cell'), a: n1, b: n2, px: o });
        }
      }
      for (const part of parts) {
        const pr = raw(part.el);
        const out = Math.max(
          cr.left - pr.left,
          pr.right - cr.right,
          cr.top - pr.top,
          pr.bottom - cr.bottom
        );
        if (out > 0.6) {
          clipped += 1;
          if (clippedDetail.length < 6) clippedDetail.push({ cell: cell.getAttribute('data-calendar-cell'), part: part.name, out: Math.round(out * 10) / 10 });
        }
      }
    }

    // Item 125 方案 A：7 列全可见 / 零遮挡断言（面板展开让位收缩后）
    const panelRect = raw(panel);
    const gridCells = [...document.querySelectorAll('[data-calendar-month-grid] [data-calendar-cell], [data-calendar-compact] [data-calendar-cell]')];
    const columnCenters = new Set();
    let cellsOutOfStage = 0;
    let cellsCoveredByPanel = 0;
    let cellsVisible = 0;
    for (const c of gridCells) {
      const r = c.getBoundingClientRect();
      const insideStage = r.left >= stageRect.left - 0.6 && r.right <= stageRect.right + 0.6 && r.top >= stageRect.top - 0.6 && r.bottom <= stageRect.bottom + 0.6;
      if (!insideStage) cellsOutOfStage += 1;
      const covered = panelRect ? overlap(r, panelRect) : 0;
      if (covered > 0.5) cellsCoveredByPanel += 1;
      if (insideStage && covered <= 0.5) {
        cellsVisible += 1;
        columnCenters.add(Math.round(r.left + r.width / 2));
      }
    }
    const visibleColumns = columnCenters.size;

    const selectedKey = cells.find(c => c.getAttribute('data-calendar-selected') === 'true')?.getAttribute('data-calendar-cell') ?? null;
    const selectedCell = selectedKey ? document.querySelector('[data-calendar-month-grid] [data-calendar-cell="' + selectedKey + '"]') : null;
    const panelInfo = panel ? {
      rect: rect(panel),
      computedWidth: getComputedStyle(panel).width,
      level: panel.getAttribute('data-calendar-detail-level'),
      day: panel.getAttribute('data-calendar-detail-day'),
      title: panel.querySelector('.sg-calendar__panel-title')?.textContent.trim() ?? null,
      hasCloseBtn: Boolean(panel.querySelector('[data-calendar-detail-close]')),
      entryCount: panel.querySelectorAll('[data-calendar-detail-entry]').length,
    } : null;
    const container = document.querySelector('[data-global-calendar]');
    const selectedCellRect = raw(selectedCell);
    const iconBtn = document.querySelector('[data-calendar-month-grid] [data-calendar-type-group], [data-calendar-month-grid] [data-calendar-overflow]');
    const iconSvg = iconBtn ? iconBtn.querySelector('svg') : null;
    const iconRow = document.querySelector('[data-calendar-month-grid] [data-calendar-cell-icons]');
    const cellBox = cells[0] ? cells[0].getBoundingClientRect() : null;
    const daynumEl = document.querySelector('[data-calendar-month-grid] [data-calendar-daynum]');
    const lunarEl = document.querySelector('[data-calendar-lunar-label]');
    const weekdayEl = document.querySelector('[data-calendar-weekday]') || document.querySelector('[data-calendar-weekdays] span');
    const badgeEl = document.querySelector('[data-calendar-month-grid] [data-calendar-dayoff]');
    const fsOf = (el) => el ? { size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight, lineHeight: getComputedStyle(el).lineHeight } : null;
    return {
      viewport: { w: innerWidth, h: innerHeight },
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth },
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY } : null,
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      legendPresent: Boolean(toolbarLegend),
      toolbarLegendText: toolbarLegend ? toolbarLegend.textContent.trim() : null,
      toolbar: rect(toolbar),
      count: count ? { rect: rect(count), text: count.textContent.trim(), font: fsOf(count) } : null,
      container: container ? { rect: rect(container), maxWidth: getComputedStyle(container).maxWidth, rowsVar: getComputedStyle(container).getPropertyValue('--sg-calendar-rows').trim() } : null,
      stage: rect(stage),
      surface: surface ? { rect: rect(surface), padding: getComputedStyle(surface).padding, border: getComputedStyle(surface).borderTopWidth, radius: getComputedStyle(surface).borderTopLeftRadius, bg: getComputedStyle(surface).backgroundColor } : null,
      monthGrid: rect(monthGrid),
      gridRows: monthGrid ? monthGrid.getAttribute('data-calendar-rows') : null,
      gridGap: monthGrid ? getComputedStyle(monthGrid).rowGap : null,
      cellSize: cellBox ? { w: Math.round(cellBox.width * 10) / 10, h: Math.round(cellBox.height * 10) / 10 } : null,
      cellAspect: cellBox ? Math.round((cellBox.width / cellBox.height) * 100) / 100 : null,
      iconMetrics: iconBtn ? {
        button: rect(iconBtn),
        svg: iconSvg ? rect(iconSvg) : null,
        rowHeight: iconRow ? Math.round(iconRow.getBoundingClientRect().height * 10) / 10 : null,
        visibleIcons: document.querySelectorAll('[data-calendar-month-grid] [data-calendar-cell="2026-12-28"] [data-calendar-type-group]').length,
        overflow: Boolean(document.querySelector('[data-calendar-month-grid] [data-calendar-cell="2026-12-28"] [data-calendar-overflow]')),
      } : null,
      cellPadding: cells[0] ? getComputedStyle(cells[0]).padding : null,
      firstCell: rect(cells[0]),
      cellCount,
      overlapScan: { maxOverlapPx: maxOverlap, pairs: overlapPairs.slice(0, 8), clippedParts: clipped, clippedDetail, lunarHidden, iconsHidden, worstCell },
      narrowCells: monthGrid ? monthGrid.getAttribute('data-calendar-cell-narrow') === 'true' : false,
      gridColumns: { visibleColumns, cellsVisible, cellsCoveredByPanel, cellsOutOfStage, gridCells: gridCells.length },
      mainOffsetPx: Math.round((stageRect.left - mainRect.left) * 10) / 10,
      panelSlot: slot ? { rect: rect(slot), open: slot.getAttribute('data-open'), computedWidth: getComputedStyle(slot).width, position: getComputedStyle(slot).position } : null,
      panel: panelInfo,
      panelOpenAttr: document.querySelector('[data-global-calendar]')?.getAttribute('data-calendar-panel-open') ?? null,
      selectedKey,
      selectedCell: rect(selectedCell),
      selectedVsPanelOverlapPx: overlap(selectedCellRect, raw(panel)),
      daynumFont: fsOf(daynumEl),
      lunarFont: lunarEl ? fsOf(lunarEl) : null,
      weekdayFont: fsOf(weekdayEl),
      badgeFont: badgeEl ? fsOf(badgeEl) : null,
    };
  })()`);

const panelTypography = () =>
  evaluate(`(() => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return null;
    const fsOf = (sel) => { const el = panel.querySelector(sel); if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, family: s.fontVariantNumeric }; };
    const title = panel.querySelector('.sg-calendar__panel-title');
    const t = title ? getComputedStyle(title) : null;
    return {
      panelTitle: t ? { size: t.fontSize, weight: t.fontWeight, lineHeight: t.lineHeight } : null,
      panelMeta: fsOf('.sg-calendar__panel-meta'),
      groupTitle: fsOf('.sg-calendar__group-title'),
      entryTitle: fsOf('.sg-calendar__entry-title'),
    };
  })()`);


/** Item 128：日历右栏外壳 / 排版统一实测（与对象侧栏同一语言，design.md §10.8 / §10.11 B）。 */
const panelShell = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return null;
    const cs = getComputedStyle(panel);
    const header = panel.querySelector('[data-detail-scaffold-header]');
    const close = panel.querySelector('[data-detail-close]');
    const body = panel.querySelector('.sg-detail-panel');
    const secTitle = panel.querySelector('.sg-detail-section__title');
    const entry = panel.querySelector('[data-calendar-detail-entry]');
    const entryTitle = panel.querySelector('.sg-calendar__entry-title');
    const entryMeta = panel.querySelector('.sg-calendar__entry-meta');
    const empty = panel.querySelector('[data-calendar-detail-empty]');
    const scroll = panel.querySelector('[data-detail-scroll]');
    const handle = panel.querySelector('[data-detail-panel-resize]');
    const surface = document.querySelector('[data-calendar-surface]');
    const fsOf = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, color: s.color, transform: s.textTransform, letterSpacing: s.letterSpacing }; };
    const p = panel.getBoundingClientRect();
    const sr = surface ? surface.getBoundingClientRect() : null;
    return {
      rect: rect(panel),
      widthVar: getComputedStyle(document.querySelector('.sg-calendar')).getPropertyValue('--sg-calendar-day-panel-w').trim(),
      cssWidth: cs.width,
      radius: cs.borderTopLeftRadius,
      borderWidth: cs.borderTopWidth,
      borderColor: cs.borderTopColor,
      surfaceBg: cs.backgroundColor,
      shadow: cs.boxShadow,
      alignedWithSurface: sr ? { topDiff: Math.round(p.top - sr.top), bottomDiff: Math.round(p.bottom - sr.bottom), heightDiff: Math.round(p.height - sr.height) } : null,
      resizeHandle: handle ? rect(handle) : null,
      header: header ? { rect: rect(header), minHeight: getComputedStyle(header).minHeight, paddingLeft: getComputedStyle(header).paddingLeft, borderBottom: getComputedStyle(header).borderBottomWidth, borderColor: getComputedStyle(header).borderBottomColor } : null,
      close: close ? { rect: rect(close), text: close.textContent.trim(), font: fsOf(close), offsetLeftInPanel: Math.round(close.getBoundingClientRect().left - p.left), topInPanel: Math.round(close.getBoundingClientRect().top - p.top) } : null,
      body: body ? { padding: getComputedStyle(body).padding, gap: getComputedStyle(body).rowGap, bg: getComputedStyle(body).backgroundColor } : null,
      scrollPadding: scroll ? { top: getComputedStyle(scroll).paddingTop, bottom: getComputedStyle(scroll).paddingBottom } : null,
      panelTitle: fsOf(panel.querySelector('.sg-detail-panel__title')),
      panelMeta: fsOf(panel.querySelector('.sg-detail-panel__meta')),
      groupTitle: fsOf(secTitle),
      groupCount: panel.querySelectorAll('[data-calendar-detail-group]').length,
      entryRow: entry ? { rect: rect(entry), minHeight: getComputedStyle(entry).minHeight, borderRadius: getComputedStyle(entry).borderRadius, borderBottom: getComputedStyle(entry).borderBottomWidth } : null,
      entryTitle: fsOf(entryTitle),
      entryMeta: entryMeta ? Object.assign(fsOf(entryMeta), { numeric: getComputedStyle(entryMeta).fontVariantNumeric }) : null,
      empty: empty ? Object.assign(fsOf(empty), { rect: rect(empty) }) : null,
    };
  })()`);

/** 对象详情侧栏（对照）：同一套 DetailScaffold / DetailPanel 语言。 */
const objectSidebarShell = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const drawer = document.querySelector('[data-object-detail-drawer]');
    if (!drawer) return null;
    const shell = drawer.querySelector('[data-detail-panel-narrow], .sg-detail-drawer-panel');
    const header = drawer.querySelector('[data-detail-scaffold-header]');
    const close = drawer.querySelector('[data-detail-close]');
    const body = drawer.querySelector('.sg-detail-panel');
    const handle = drawer.querySelector('[data-detail-panel-resize]');
    const fsOf = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, color: s.color }; };
    const s = shell ? getComputedStyle(shell) : null;
    return {
      rect: shell ? rect(shell) : null,
      bodyPadding: body ? getComputedStyle(body).padding : null,
      shadow: s ? s.boxShadow : null,
      borderLeft: s ? s.borderLeftWidth + ' ' + s.borderLeftColor : null,
      header: header ? { rect: rect(header), minHeight: getComputedStyle(header).minHeight, paddingLeft: getComputedStyle(header).paddingLeft, borderBottom: getComputedStyle(header).borderBottomWidth } : null,
      close: close ? { rect: rect(close), text: close.textContent.trim(), font: fsOf(close) } : null,
      resizeHandle: handle ? rect(handle) : null,
      title: fsOf(drawer.querySelector('.sg-detail-panel__title')),
    };
  })()`);

async function main() {
  // 隔离数据目录里补两条「今天」的对象（当天面板有内容）。
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const apiHeaders = { 'Content-Type': 'application/json', Origin: baseUrl };
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const ids = new Set(existing.map((o) => o.object_id));
  const seeds = [
    {
      object_id: 'item128_today_todo',
      spec_urn: 'urn:shiguang:object:todo:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: [],
      privacy: { local_only: false, allow_vector: true },
      payload: { title: '日历打磨验收：边界与留白复核', status: 'in_progress', priority: 'high', due_at: `${todayKey}T10:00:00` },
      field_locks: {},
      version_hlc: '10000000125125-00001-item128',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
    {
      object_id: 'item128_today_event',
      spec_urn: 'urn:shiguang:object:event:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: [],
      privacy: { local_only: false, allow_vector: true },
      payload: { title: '日历数字档位走查', start_at: `${todayKey}T15:00:00`, end_at: `${todayKey}T16:00:00`, all_day: false, status: 'scheduled', location: '会议室 B' },
      field_locks: {},
      version_hlc: '10000000125126-00001-item128',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
  ];
  for (const obj of seeds) {
    if (ids.has(obj.object_id)) continue;
    await fetch(`${baseUrl}/api/repo/objects`, { method: 'POST', headers: apiHeaders, body: JSON.stringify(obj) });
  }

  let wsUrl = null;
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch { /* retry */ }
    await sleep(150);
  }
  if (!wsUrl) throw new Error('devtools endpoint not ready');
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error.message));
      else item.resolve(msg.result);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');

  const report = { at: new Date().toISOString(), baseUrl, todayKey, shots: [], checks: {} };
  const shotRecord = async (name, clip) => {
    await dismissToasts();
    await shot(name, clip);
    report.shots.push(name);
  };

  // ══ PC 1440×900 ═══════════════════════════════════════════════════
  await setViewport(1440, 900, false);
  await load('desktop');
  report.checks.navToCalendar = await clickTabOnNav('日历');
  await moveAway();
  await sleep(320);
  await shotRecord('pc-1440x900-default');
  report.checks.pc1440x900Default = await metrics();

  // 点 2026-12-28 → 面板让位展开：网格让出 320px + 12px 间距并等比收缩 → 7 列全可见、零遮挡
  report.checks.click1228 = await clickDateCell('2026-12-28', 760);
  report.checks.pc1440x900Open1228 = await metrics();
  report.checks.panelTypography1228 = await panelTypography();
  report.checks.panelShell1228 = await panelShell();
  await moveAway();
  await shotRecord('pc-1440x900-panel-open-1228');

  // Item 128：右栏宽度与对象侧栏共享 —— 左缘手柄键盘 ← / → 调宽 + 双击复原默认 400 + localStorage 持久化。
  report.checks.resizeA11y = await evaluate(`(async () => {
    const getPanel = () => document.querySelector('[data-calendar-detail-panel]');
    const handle = getPanel()?.querySelector('[data-detail-panel-resize]');
    if (!handle) return null;
    const before = Math.round(getPanel().getBoundingClientRect().width);
    handle.focus();
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await new Promise(r => setTimeout(r, 320));
    const after = Math.round(getPanel().getBoundingClientRect().width);
    const stored = localStorage.getItem('shiguang_detail_panel_width');
    const handle2 = getPanel()?.querySelector('[data-detail-panel-resize]');
    const down = () => handle2.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0, bubbles: true }));
    down(); down();
    await new Promise(r => setTimeout(r, 360));
    return { before, after, stored, reset: Math.round(getPanel().getBoundingClientRect().width), resetStored: localStorage.getItem('shiguang_detail_panel_width') };
  })()`);
  await sleep(260);

  // 面板展开态点另一天（周日列 2026-12-27）→ 选中圈迁移 + 面板切换；网格仍让位态、7 列仍全可见
  report.checks.click1227Sunday = await clickDateCell('2026-12-27', 760);
  report.checks.pc1440x900Open1227 = await metrics();
  await moveAway();
  await shotRecord('pc-1440x900-panel-open-1227');

  // 关闭面板 → 槽位回 0 → 网格恢复原宽 + 选中态清除
  report.checks.clickCloseBtn = await clickSelector('[data-calendar-detail-close]', 760);
  report.checks.pc1440x900Closed = await metrics();
  report.checks.panelPresentWhenClosed = await evaluate(`Boolean(document.querySelector('[data-calendar-detail-panel]'))`);
  await moveAway();
  await shotRecord('pc-1440x900-panel-closed');

  // 深色主题（默认 + 面板展开）
  report.checks.darkToggle = await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); await new Promise(r => setTimeout(r, 560)); return document.documentElement.classList.contains('dark'); })()`);
  await moveAway();
  await shotRecord('pc-1440x900-dark-default');
  report.checks.pc1440x900DarkDefault = await metrics();
  report.checks.darkClick1228 = await clickDateCell('2026-12-28', 700);
  report.checks.pc1440x900DarkOpen = await metrics();
  await moveAway();
  await shotRecord('pc-1440x900-dark-panel-open-1228');
  await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); await new Promise(r => setTimeout(r, 480)); return true; })()`);
  await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
  await sleep(560);
  await moveAway();

  // 周视图（不劣化）：舞台限宽 1120 下仍一页不滚动、无横向溢出；切回月视图
  report.checks.tierWeek = await evaluate(`(async () => {
    const norm = (x) => (x || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    const el = tabs.find(e => norm(e.textContent) === norm('周'));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 620));
    return '周';
  })()`);
  await moveAway();
  await shotRecord('pc-1440x900-week');
  report.checks.pc1440x900Week = await metrics();
  report.checks.tierMonthBack = await evaluate(`(async () => {
    const norm = (x) => (x || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    const el = tabs.find(e => norm(e.textContent) === norm('月'));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 620));
    return '月';
  })()`);
  await sleep(320);

  // ══ 对象详情侧栏对照（同一 1440×900 视口，并排对比截图）══════════════
  await setViewport(1440, 900, false);
  await sleep(320);
  await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
  await sleep(320);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(420);
  report.checks.navToTodoForDrawer = await evaluate(`(async () => {
    const norm = (x) => (x || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm('待办'))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm('待办')));
    if (!el) return 'no-tab:' + tabs.length;
    el.click();
    await new Promise(r => setTimeout(r, 760));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
  await sleep(420);
  report.checks.openTodoRow = await evaluate(`(async () => {
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(visible);
    const target = rows.find(r => (r.textContent || '').includes('日历打磨')) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    const clickable = target.tagName === 'TR' ? target : (target.tagName === 'BUTTON' ? target : (target.querySelector('button:not([role="checkbox"])') || target));
    clickable.click();
    await new Promise(r => setTimeout(r, 900));
    return { opened: true, rows: rows.length };
  })()`);
  report.checks.objectSidebarShell = await objectSidebarShell();
  await moveAway();
  await shotRecord('pc-1440x900-object-sidebar');
  report.checks.closeObjectDrawer = await evaluate(`(async () => {
    const root = document.querySelector('[data-object-detail-drawer]');
    const btn = root?.querySelector('[data-detail-close]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 480));
    return true;
  })()`);
  report.checks.navBackToCalendar = await evaluate(`(async () => {
    const norm = (x) => (x || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm('日历'))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm('日历')));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 720));
    return '日历';
  })()`);
  await sleep(420);
  await moveAway();

  // ══ 矮 / 窄视口（默认 → 点 12-28 让位展开 → 点 12-27 切换 → 关闭恢复）══
  const viewports = [
    [1440, 700],
    [1280, 720],
    [1024, 640],
    [768, 800],
  ];
  for (const [w, h] of viewports) {
    await setViewport(w, h, false);
    await sleep(420);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
    await sleep(560);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(560);
    await moveAway();
    const tag = `pc-${w}x${h}`;
    await shotRecord(`${tag}-default`);
    report.checks[`${tag}Default`] = await metrics();
    report.checks[`${tag}Click1228`] = await clickDateCell('2026-12-28', 760);
    report.checks[`${tag}Open`] = await metrics();
    report.checks[`${tag}PanelShell`] = await panelShell();
    await moveAway();
    await shotRecord(`${tag}-panel-open`);
    report.checks[`${tag}Click1227`] = await clickDateCell('2026-12-27', 760);
    report.checks[`${tag}Open1227`] = await metrics();
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(620);
    report.checks[`${tag}Closed`] = await metrics();
  }

  // 6 行月（2027-05）在矮视口 / 窄视口：默认 + 让位展开 同样无重叠 / 7 列全可见
  const sixRowShots = [];
  for (const [w, h] of [[1440, 900], [1440, 700], [1024, 640]]) {
    await setViewport(w, h, false);
    await sleep(420);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(360);
    await goMonth(2027, 5);
    await sleep(520);
    await moveAway();
    await shotRecord(`pc-${w}x${h}-6rows-2027-05`);
    report.checks[`sixRows${w}x${h}`] = await metrics();
    await clickDateCell('2027-05-12', 760);
    report.checks[`sixRows${w}x${h}Open`] = await metrics();
    await moveAway();
    await shotRecord(`pc-${w}x${h}-6rows-2027-05-panel-open`);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(420);
    sixRowShots.push(w);
  }
  await setViewport(1440, 900, false);
  await sleep(360);
  await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
  await sleep(480);
  await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
  await sleep(420);

  // ══ 手机 390×844 ═════════════════════════════════════════════════
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTab = await clickMobileTab('calendar');
  await sleep(360);
  await moveAway();
  await shotRecord('mobile-390x844-default');
  report.checks.mobileDefault = await metrics();
  report.checks.mobileTap1228 = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="2026-12-28"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 18) };
  })()`);
  if (report.checks.mobileTap1228) {
    await tapAt(report.checks.mobileTap1228.x, report.checks.mobileTap1228.y, 760);
  }
  report.checks.mobileSheet = await evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    return {
      open: Boolean(sheet),
      rows: sheet ? sheet.querySelectorAll('[data-calendar-day-item]').length : 0,
      panelPresent: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      legendPresent: Boolean(document.querySelector('[data-calendar-legend]')),
      containerMaxWidth: getComputedStyle(document.querySelector('[data-global-calendar]')).maxWidth,
      compactCells: document.querySelectorAll('[data-calendar-compact] [data-calendar-cell]').length,
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
    };
  })()`);
  await shotRecord('mobile-390x844-day-sheet');
  await tapAt(195, 25, 560);
  report.checks.mobileDarkToggle = await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar], [data-mobile-theme-toggle]')?.click(); await new Promise(r => setTimeout(r, 560)); return document.documentElement.classList.contains('dark'); })()`);
  await moveAway();
  await shotRecord('mobile-390x844-dark-default');
  report.checks.mobileDark = await evaluate(`(() => ({
    dark: document.documentElement.classList.contains('dark'),
    onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
  }))()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
