/**
 * Item 95 列宽拖拽实测（无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离的数据目录副本> node server.js
 *   node scripts/verify-item95-cdp.mjs --base-url http://127.0.0.1:3241 \
 *        --out docs/design/ui-item95-shots
 *
 * 输出：PC 1440×900 拖拽列宽前/中/后 + 刷新持久化 + 双击恢复 + 表格设置面板 + 手机 390×844 卡片降级
 * 截图 + metrics.json（含列宽百分比、localStorage、横滚检查、排序/列重排共存、重置列宽）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3241');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item95-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item95-cdp-${Date.now()}`);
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
async function waitForDevtools() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(150);
  }
  throw new Error('devtools endpoint not ready');
}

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
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  return name;
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(250);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item95=${tag}` });
  await sleep(2600);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1000, y: 700, button: 'none', buttons: 0 });
  await sleep(200);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 550));
    return el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 500));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
async function openTodoDesktop() {
  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  return clickTab('待办');
}
const tableState = () => evaluate(`(() => {
  const table = document.querySelector('[data-object-table]');
  if (!table) return { found: false };
  const ths = [...table.querySelectorAll('thead th')];
  const handles = [...table.querySelectorAll('[data-column-resize]')];
  const storageKey = 'shiguang_columns_' + (table.getAttribute('data-object-table') || '');
  let prefs = null;
  try { prefs = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { prefs = null; }
  return {
    found: true,
    name: table.getAttribute('data-object-table'),
    headers: ths.map(th => th.textContent.replace(/\\s+/g, ' ').trim().slice(0, 12)),
    cols: [...table.querySelectorAll('colgroup col')].map(c => c.style.width),
    thWidths: ths.map(th => Math.round(th.getBoundingClientRect().width)),
    handles: handles.map(h => {
      const r = h.getBoundingClientRect();
      return {
        key: h.getAttribute('data-column-resize'),
        x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
        now: h.getAttribute('aria-valuenow'),
        title: h.getAttribute('title'),
        barBg: (() => { const b = h.firstElementChild; return b ? getComputedStyle(b).backgroundColor : null; })(),
      };
    }),
    scroll: {
      tableScrollW: table.scrollWidth, tableClientW: table.clientWidth,
      docScrollW: document.documentElement.scrollWidth, winW: window.innerWidth,
    },
    resizing: table.getAttribute('data-resizing-column'),
    prefs,
  };
})()`);

async function dragResize(key, dx, onMidDrag) {
  const st = await tableState();
  const h = st.handles.find((x) => x.key === key);
  if (!h) throw new Error(`no handle for ${key}`);
  const x = h.x + Math.round(h.w / 2);
  const y = h.y + Math.round(h.h / 2);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await sleep(180);
  const hover = await evaluate(`(() => {
    const h = document.querySelector('[data-column-resize=${JSON.stringify(key)}]');
    if (!h) return null;
    const b = h.firstElementChild;
    return { barBg: b ? getComputedStyle(b).backgroundColor : null, topEl: document.elementFromPoint(${x}, ${y})?.getAttribute('data-column-resize') ?? null };
  })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(60);
  for (let i = 1; i <= 5; i += 1) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + Math.round((dx * i) / 5), y, button: 'left', buttons: 1 });
    await sleep(60);
  }
  const mid = await tableState();
  if (onMidDrag) await onMidDrag(mid);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(320);
  return { hover, mid, after: await tableState() };
}

async function doubleClickHandle(key) {
  const st = await tableState();
  const h = st.handles.find((x) => x.key === key);
  if (!h) throw new Error(`no handle for ${key}`);
  const x = h.x + Math.round(h.w / 2);
  const y = h.y + Math.round(h.h / 2);
  for (let i = 0; i < 2; i += 1) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: i + 1 });
    await sleep(70);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: i + 1 });
    await sleep(70);
  }
  await sleep(320);
  return tableState();
}

const near = (a, b, tol = 0.6) => Math.abs(Number(a) - Number(b)) <= tol;
const sum = (arr) => arr.reduce((acc, v) => acc + parseFloat(v), 0);

async function main() {
  ws = new WebSocket(await waitForDevtools());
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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {} };
  const capture = async (name, note) => {
    await moveAway();
    await sleep(150);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item95] shot ${name}: ${note}`);
  };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  const nav = await openTodoDesktop();
  report.checks.nav = nav;

  const before = await tableState();
  report.checks.before = before;
  await capture('desktop-1440-todo-before', '初始列宽（标题 30%）');

  // 1) hover 表头 → 列边界竖条可见
  const titleHandle = before.handles.find((h) => h.key === 'title') ?? before.handles[0];
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: titleHandle.x + Math.round(titleHandle.w / 2),
    y: titleHandle.y + Math.round(titleHandle.h / 2),
  });
  await sleep(300);
  report.checks.handleHover = await evaluate(`(() => {
    const h = document.querySelector('[data-column-resize=${JSON.stringify(titleHandle.key)}]');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    const b = h.firstElementChild;
    const hit = document.elementFromPoint(${titleHandle.x + Math.round(titleHandle.w / 2)}, ${titleHandle.y + Math.round(titleHandle.h / 2)});
    return {
      hitArea: { w: Math.round(r.width), h: Math.round(r.height) },
      cursor: getComputedStyle(h).cursor,
      barBg: b ? getComputedStyle(b).backgroundColor : null,
      topElementIsHandle: hit === h || hit === b,
    };
  })()`);
  await shot('desktop-1440-handle-hover');
  report.shots.push({ name: 'desktop-1440-handle-hover', note: 'hover 表头显示列边界竖条' });

  // 2) 拖拽标题列 +140px：实时预览 + 拖拽态高亮 + 落盘
  const drag1 = await dragResize(titleHandle.key, 140, async (mid) => {
    report.checks.midDrag = {
      resizingAttr: mid.resizing,
      cols: mid.cols,
      activeHandleBg: mid.handles.find((h) => h.key === titleHandle.key)?.barBg,
    };
    await shot('desktop-1440-todo-dragging');
    report.shots.push({ name: 'desktop-1440-todo-dragging', note: '拖拽中：实时改宽 + 边界高亮' });
  });
  report.checks.hoverDuringDrag = drag1.hover;
  report.checks.afterDrag = drag1.after;
  await capture('desktop-1440-todo-after', '拖拽后（标题变宽，邻列让出空间）');

  // 3) 排序与列宽共存：点排序 → 刷新后两者都在
  const sortClicked = await evaluate(`(async () => {
    const b = document.querySelector('[data-sort-button="priority"]');
    if (!b) return 'no-sort-button';
    b.click();
    await new Promise(r => setTimeout(r, 350));
    return document.querySelector('[data-sort-button="priority"]')?.closest('th')?.getAttribute('aria-sort') ?? 'none';
  })()`);
  await load('desktop-reload');
  await openTodoDesktop();
  const persisted = await tableState();
  report.checks.sortClicked = sortClicked;
  report.checks.persisted = persisted;
  await capture('desktop-1440-todo-persisted', '刷新后列宽（widths）与排序（sorting）同时保留');

  // 4) 双击手柄 → 恢复该列默认宽度（其它列等比补位），排序/顺序不动
  const afterDbl = await doubleClickHandle(titleHandle.key);
  report.checks.afterDoubleClickReset = afterDbl;
  await capture('desktop-1440-todo-dblclick-reset', '双击手柄：标题列回到默认 30%');

  // 5) 再拖一次 → 表格设置面板：列重排不动列宽；「恢复默认列宽」只清 widths
  const drag2 = await dragResize(titleHandle.key, 90);
  report.checks.afterDrag2 = drag2.after;
  const configOpen = await evaluate(`(async () => {
    const t = document.querySelector('[data-table-config-trigger]');
    if (!t) return 'no-trigger';
    t.click();
    await new Promise(r => setTimeout(r, 400));
    const panel = document.querySelector('[data-table-config-panel]');
    const resetBtn = document.querySelector('[data-table-reset-widths]');
    return {
      open: Boolean(panel),
      resetWidthsDisabled: resetBtn ? resetBtn.disabled : null,
      resetWidthsLabel: resetBtn ? resetBtn.textContent.trim() : null,
      hint: document.querySelector('[data-table-resize-hint]')?.textContent.trim() ?? null,
    };
  })()`);
  report.checks.configOpen = configOpen;
  await capture('desktop-1440-table-config', '表格设置面板：恢复默认列宽 + 拖拽提示');

  const reorder = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('[data-table-config-panel] button')].find(b => !b.disabled && (b.getAttribute('aria-label') || '').startsWith('下移'));
    if (!btn) return { moved: false, label: null };
    const label = btn.getAttribute('aria-label');
    btn.click();
    await new Promise(r => setTimeout(r, 350));
    return { moved: true, label };
  })()`);
  const afterReorder = await tableState();
  report.checks.reorder = { ...reorder, after: afterReorder };

  const resetWidthsClicked = await evaluate(`(async () => {
    const btn = document.querySelector('[data-table-reset-widths]');
    if (!btn) return 'missing';
    btn.click();
    await new Promise(r => setTimeout(r, 350));
    const panel = document.querySelector('[data-table-config-panel]');
    return { disabledAfter: btn.disabled, panelOpen: Boolean(panel) };
  })()`);
  const afterResetWidths = await tableState();
  report.checks.resetWidths = { clicked: resetWidthsClicked, after: afterResetWidths };
  await capture('desktop-1440-table-config-reset', '恢复默认列宽：只清 widths，排序/列顺序保留');
  await evaluate(`(() => { const t = document.querySelector('[data-table-config-trigger]'); t && t.click(); return true; })()`);
  await sleep(250);

  // ── 手机 390×844：卡片降级，无列宽热区 ────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await clickMobileTab('objects');
  await evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '');
    const btn = [...document.querySelectorAll('[data-mobile-objects-overview] button')].find(b => norm(b.textContent).startsWith('待办'));
    if (btn) btn.click();
    await new Promise(r => setTimeout(r, 600));
    return Boolean(btn);
  })()`);
  const mobile = await evaluate(`(() => {
    const table = document.querySelector('[data-object-table]');
    const cards = document.querySelector('[data-todo-table-cards]');
    const handles = [...document.querySelectorAll('[data-column-resize]')];
    const visibleHandles = handles.filter(h => h.getClientRects().length > 0);
    const row = cards?.querySelector('[data-object-row]');
    return {
      tableDisplay: table ? getComputedStyle(table).display : null,
      tableVisible: table ? table.getClientRects().length > 0 : null,
      cardsFound: Boolean(cards),
      cardRows: cards ? cards.querySelectorAll('[data-object-row]').length : 0,
      visibleResizeHandles: visibleHandles.length,
      rowLeft: row ? Math.round(row.getBoundingClientRect().left) : null,
      rowWidth: row ? Math.round(row.getBoundingClientRect().width) : null,
      docScrollW: document.documentElement.scrollWidth,
      winW: window.innerWidth,
    };
  })()`);
  report.checks.mobile = mobile;
  await capture('mobile-390-todo', '手机 390：表格降级为卡片，无列宽热区');

  // ── 断言汇总 ──────────────────────────────────────────────────
  const num = (st, key) => parseFloat(st.cols[st.headers.findIndex((h) => h.includes(key))] ?? 'NaN');
  const checks = {
    handleHitArea8px: report.checks.handleHover?.hitArea.w === 8,
    handleHoverVisible: report.checks.handleHover?.barBg && report.checks.handleHover.barBg !== 'rgba(0, 0, 0, 0)',
    handleHoverTopElement: report.checks.handleHover?.topElementIsHandle === true,
    dragGrewTitle: num(drag1.after, '标题') > num(before, '标题') + 5,
    dragShrankNeighbor: num(drag1.after, '执行状态') < num(before, '执行状态'),
    dragSum100: near(sum(drag1.after.cols), 100, 0.05),
    dragMidResizingAttr: drag1.mid.resizing === titleHandle.key,
    noHorizontalScroll: drag1.after.scroll.tableScrollW === drag1.after.scroll.tableClientW
      && drag1.after.scroll.docScrollW <= drag1.after.scroll.winW,
    persistedWidthsAfterReload: near(num(persisted, '标题'), num(drag1.after, '标题'), 0.01),
    persistedSortingAfterReload: Array.isArray(persisted.prefs?.sorting) && persisted.prefs.sorting[0]?.id === 'priority' && persisted.prefs.sorting[0]?.desc === false,
    doubleClickResetTitle: near(num(afterDbl, '标题'), num(before, '标题'), 0.6),
    doubleClickKeepsSorting: Array.isArray(afterDbl.prefs?.sorting) && afterDbl.prefs.sorting.length === 1,
    doubleClickSum100: near(sum(afterDbl.cols), 100, 0.05),
    resetWidthsEnabledWhenCustom: report.checks.configOpen?.resetWidthsDisabled === false,
    reorderKeepsWidths: near(num(afterReorder, '标题'), num(drag2.after, '标题'), 0.01),
    reorderChangedOrder: JSON.stringify(afterReorder.headers) !== JSON.stringify(drag2.after.headers),
    resetWidthsCleared: afterResetWidths.prefs?.widths === undefined,
    resetWidthsKeepsSorting: Array.isArray(afterResetWidths.prefs?.sorting) && afterResetWidths.prefs.sorting.length === 1,
    resetWidthsKeepsOrder: JSON.stringify(afterResetWidths.prefs?.order) === JSON.stringify(afterReorder.prefs?.order),
    resetWidthsDisabledAfter: resetWidthsClicked?.disabledAfter === true,
    resetDefaultWidths: near(num(afterResetWidths, '标题'), num(before, '标题'), 0.6),
    mobileTableHidden: mobile.tableVisible === false,
    mobileNoVisibleHandles: mobile.visibleResizeHandles === 0,
    mobileCardsRendered: mobile.cardsFound && mobile.cardRows > 0,
    mobileNoHorizontalScroll: mobile.docScrollW <= mobile.winW,
  };
  report.checks.assertions = checks;
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  report.ok = failed.length === 0;
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item95] assertions: ${Object.values(checks).filter(Boolean).length}/${Object.keys(checks).length} pass`);
  if (failed.length) {
    console.error('[item95] FAILED:', failed.join(', '));
    process.exitCode = 1;
  } else {
    console.log('[item95] ALL PASS →', outDir);
  }
}

try {
  await main();
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill();
}
