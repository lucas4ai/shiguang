/**
 * Item 119 实测（design.md §4 表格落地 · §7 控件尺寸 · 页面标题层级 · §5 辅助字段语义 · 间距/圆角）。
 * 无依赖 CDP 脚本（复用 Item 117 的浏览器驱动方式）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3279 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录副本> node server.js
 *   node scripts/seed-item119.mjs --base-url http://127.0.0.1:3279
 *   node scripts/verify-item119-cdp.mjs --base-url http://127.0.0.1:3279 --out docs/design/ui-item119-shots
 *
 * 采集：表头（高 38 / 左右 13 / 12px 600 行高 1.4 字距 0 颜色 secondary）、行高 46、
 * 主信息 13/500 单行省略、普通字段 13/400、日期/计数/重复规则 12/400 tabular-nums、
 * tag 11/500 胶囊 999px；控件高度（28/32/34）；图标 16（紧凑表格 14）；可交互热区 ≥32；
 * 页面标题档（内容页 18 / 后台列表大页 20）；composer（14/400 · 最小高 88）；手机输入 16 平台例外。
 * 输出：docs/design/ui-item119-shots/（PC 1440×900 + 手机 390×844 + 深色主题 截图与 metrics.json）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3279');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item119-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9640 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item119-cdp-${Date.now()}`);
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
    } catch {
      /* retry */
    }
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
  await sleep(320);
};
const dismissToast = () =>
  evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item119=${tag}&t=${Date.now()}` });
  await sleep(2800);
  await dismissToast();
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(380);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1100, y: 760, button: 'none', buttons: 0 });
  await sleep(160);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 650));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
}
async function gotoCapturePc() {
  await hoverSidebar();
  await clickTab('记录');
  await sleep(450);
  await dismissToast();
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 620));
    return (b.textContent || '').trim().slice(0, 24);
  })()`);
}
async function clickMobileObjectType(id) {
  return evaluate(`(async () => {
    const el = document.querySelector('[data-mobile-object-type=${JSON.stringify(id)}]');
    if (!el) return { ok: false };
    el.click();
    await new Promise(r => setTimeout(r, 750));
    return { ok: true, id: el.getAttribute('data-mobile-object-type') };
  })()`);
}
async function openRow(rowText) {
  return evaluate(`(async () => {
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(visible);
    const target = rows.find(r => (r.textContent || '').includes(${JSON.stringify(rowText)})) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    const clickable = target.tagName === 'TR' ? target : (target.tagName === 'BUTTON' ? target : (target.querySelector('button:not([role="checkbox"])') || target));
    clickable.click();
    await new Promise(r => setTimeout(r, 950));
    return { opened: true, rows: rows.length };
  })()`);
}
async function closeDrawer() {
  return evaluate(`(async () => {
    const root = document.querySelector('[data-object-detail-drawer]');
    const btn = root?.querySelector('[data-detail-close]') || root?.querySelector('[data-detail-close="true"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 480));
    return true;
  })()`);
}
async function setNotesTableView() {
  return evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const el = [...document.querySelectorAll('button,[role=tab]')].find(b => norm(b.getAttribute('aria-label') || b.textContent) === '表格');
    el?.click();
    await new Promise(r => setTimeout(r, 620));
    return !!el;
  })()`);
}

/** 表格探针（design.md §4）。 */
const TABLE_PROBE = `(() => {
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const table = [...document.querySelectorAll('[data-object-table]')].find(vis);
  if (!table) return null;
  const ths = [...table.querySelectorAll('thead th')];
  const th = ths[0];
  const thRow = table.querySelector('thead tr');
  if (!th || !thRow) return null;
  const thC = getComputedStyle(th);
  const thRect = th.getBoundingClientRect();
  const thRowRect = thRow.getBoundingClientRect();
  const rows = [...table.querySelectorAll('tbody tr[data-object-row]')];
  const firstRow = rows[0];
  const rowRect = firstRow?.getBoundingClientRect();
  const cellInfo = (td) => {
    const c = getComputedStyle(td);
    const r = td.getBoundingClientRect();
    const inner = td.querySelector('span,div') || td;
    const ic = getComputedStyle(inner);
    return {
      text: (td.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 16),
      fontSize: c.fontSize,
      fontWeight: c.fontWeight,
      lineHeight: c.lineHeight,
      fontVariantNumeric: c.fontVariantNumeric,
      paddingLeft: c.paddingLeft,
      paddingRight: c.paddingRight,
      height: Math.round(r.height),
      innerFontSize: ic.fontSize,
      innerFontWeight: ic.fontWeight,
      textOverflow: ic.textOverflow,
      whiteSpace: ic.whiteSpace,
      overflow: ic.overflow,
      color: c.color,
    };
  };
  const cells = firstRow ? [...firstRow.querySelectorAll('td')].map(cellInfo) : [];
  const tag = table.querySelector('.sg-tag');
  const tc = tag ? getComputedStyle(tag) : null;
  const checkbox = table.querySelector('button[role=checkbox]');
  const cbRect = checkbox?.getBoundingClientRect();
  const cbAfter = checkbox ? getComputedStyle(checkbox, '::after') : null;
  const sortIcon = table.querySelector('thead th svg');
  const siRect = sortIcon?.getBoundingClientRect();
  return {
    header: {
      height: Math.round(thRect.height),
      rowHeight: Math.round(thRowRect.height),
      paddingLeft: thC.paddingLeft,
      paddingRight: thC.paddingRight,
      fontSize: thC.fontSize,
      fontWeight: thC.fontWeight,
      lineHeight: thC.lineHeight,
      letterSpacing: thC.letterSpacing,
      color: thC.color,
      headerCount: ths.length,
    },
    row: { height: rowRect ? Math.round(rowRect.height) : null, count: rows.length },
    cells,
    tag: tag ? { fontSize: tc.fontSize, fontWeight: tc.fontWeight, borderRadius: tc.borderRadius, paddingLeft: tc.paddingLeft } : null,
    checkbox: cbRect ? { w: Math.round(cbRect.width), h: Math.round(cbRect.height), hitInset: cbAfter?.inset ?? cbAfter?.top ?? null } : null,
    sortIcon: siRect ? { w: Math.round(siRect.width), h: Math.round(siRect.height) } : null,
  };
})()`;

/** 控件 / 标题 / 语义探针。 */
const UI_PROBE = `(() => {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
  const styleOf = (el) => {
    if (!el) return null;
    const c = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      text: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 20),
      fontSize: c.fontSize, lineHeight: c.lineHeight, fontWeight: c.fontWeight,
      letterSpacing: c.letterSpacing, color: c.color,
      w: Math.round(r.width), h: Math.round(r.height),
      paddingLeft: c.paddingLeft, paddingRight: c.paddingRight,
      borderRadius: c.borderRadius,
    };
  };
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const firstVis = (sel) => [...document.querySelectorAll(sel)].find(vis) || null;
  const toolbar = document.querySelector('[data-object-toolbar]');
  const tabs = toolbar ? [...toolbar.querySelectorAll('[role=tab]')].filter(vis) : [];
  const trigger = firstVis('[data-object-toolbar] [data-list-tools-trigger], [data-object-toolbar] [data-table-config-trigger]');
  const cta = firstVis('[data-object-toolbar] .sg-page-cta');
  const tabEl = firstVis('[data-object-toolbar] [role=tab]');
  const titleEl = firstVis('.sg-large-title') || firstVis('main h1, main h2');
  const composerShell = firstVis('.sg-composer-shell');
  const composerTextarea = composerShell?.querySelector('textarea') || null;
  const searchInput = firstVis('input[type=search], .sg-search-field input');
  const dialog = firstVis('[role=dialog]:not([data-list-tools-panel])');
  const dialogTitle = dialog?.querySelector('h2, [id*=title]') || null;
  const iconEl = firstVis('[data-object-toolbar] button svg') || firstVis('[data-screen-header] svg');
  const filterChip = firstVis('[data-filter-chip]');
  return {
    tokens: {
      controlSm: v('--control-height-sm'),
      controlMd: v('--control-height-md'),
      controlLg: v('--control-height-lg'),
      tableHeaderHeight: v('--table-header-height'),
      tableHeaderPx: v('--table-header-px'),
      tableRowHeight: v('--table-row-height'),
      fs12: v('--fs-12'),
      fs13: v('--fs-13'),
      fs14: v('--fs-14'),
      fs18: v('--fs-18'),
      fs20: v('--fs-20'),
      inkSecondary: v('--sg-ink-secondary'),
    },
    composer: composerShell ? {
      shellHeight: rectOf(composerShell).h,
      variant: composerShell.getAttribute('data-variant'),
      textarea: styleOf(composerTextarea),
      textareaMinHeight: composerTextarea ? getComputedStyle(composerTextarea).minHeight : null,
    } : null,
    controls: {
      toolbarTab: styleOf(tabEl),
      toolbarTrigger: styleOf(trigger),
      pageCta: styleOf(cta),
      filterChip: styleOf(filterChip),
      searchInput: styleOf(searchInput),
      checkbox: (() => { const el = firstVis('button[role=checkbox]'); if (!el) return null; const c = getComputedStyle(el, '::after'); return { rect: rectOf(el), hitInset: c.inset ?? c.top }; })(),
    },
    icons: styleOf(iconEl),
    titles: {
      pageTitle: styleOf(titleEl),
      dialogTitle: styleOf(dialogTitle),
      sectionTitle: styleOf(firstVis('[data-settings-root] h3, [data-settings-root] summary')),
    },
    helpers: {
      count: styleOf(firstVis('.sg-count')),
      meta: styleOf(firstVis('.sg-meta')),
      label: styleOf(firstVis('.sg-label, [class*="text-label"]')),
      errorLike: styleOf(firstVis('.sg-error-text, .sg-warning-text')),
    },
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  };
})()`;

async function collect(name, note, report, extraProbe) {
  await moveAway();
  await sleep(160);
  await shot(name);
  let metrics = null;
  try {
    metrics = await evaluate(UI_PROBE);
    if (extraProbe) metrics.table = await evaluate(extraProbe);
  } catch (err) {
    metrics = { error: String(err?.message ?? err) };
  }
  report.pages[name] = { note, metrics };
  report.shots.push({ name, note });
  console.log(`[item119] shot ${name} — ${note}`);
}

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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], pages: {}, consoleErrors: [] };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      report.consoleErrors.push(msg.params?.exceptionDetails?.exception?.description ?? 'exception');
    }
  });

  // ── PC 1440×900 浅色 ──
  await setViewport(1440, 900, false);
  await load('pc-light');
  await dismissToast();
  await gotoCapturePc();
  await hoverSidebar();
  await collect('pc-1440-light-capture', 'PC 浅色 · 记录页（AI 输入区 14/400 · 最小高 88）', report);

  await hoverSidebar();
  await clickTab('待办');
  await sleep(420);
  await collect('pc-1440-light-todo-table', 'PC 浅色 · 待办表格（表头 38 / 左右 13 / 12·600·1.4 · 行 46 · 日期计数循环 12px）', report, TABLE_PROBE);

  // 待办详情抽屉
  await openRow('表格规范样张');
  report.drawer = await evaluate(`(() => {
    const d = document.querySelector('[data-object-detail-drawer]');
    if (!d) return { open: false };
    const title = d.querySelector('.sg-detail-panel__title');
    const t = title ? getComputedStyle(title) : null;
    return { open: true, title: title ? { fontSize: t.fontSize, lineHeight: t.lineHeight, fontWeight: t.fontWeight } : null, width: Math.round(d.getBoundingClientRect().width) };
  })()`);
  await collect('pc-1440-light-detail-drawer', 'PC 浅色 · 待办详情抽屉（抽屉标题 16/24 600）', report);
  await closeDrawer();

  // 笔记 + 表格
  await hoverSidebar();
  await clickTab('笔记');
  await sleep(500);
  await setNotesTableView();
  await collect('pc-1440-light-note-table', 'PC 浅色 · 笔记表格（字数 / 更新时间 12px · 标签 11/500 胶囊）', report, TABLE_PROBE);

  // 新建对象弹窗（笔记页新建笔记主按钮 → ObjectFormModal）
  report.formModal = await evaluate(`(async () => {
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    // Item 115：新建 CTA 聚焦一行式 quick-add，完整字段弹窗入口是展开后的「更多字段」
    const cta = [...document.querySelectorAll('[data-object-toolbar] .sg-page-cta')].find(vis);
    cta?.click();
    await new Promise(r => setTimeout(r, 450));
    const adv = [...document.querySelectorAll('[data-quick-add-advanced]')].find(vis);
    if (!adv) return { opened: false };
    adv.click();
    await new Promise(r => setTimeout(r, 800));
    const d = [...document.querySelectorAll('[role=dialog]')].find(vis);
    return { opened: !!d, title: d?.querySelector('h2')?.textContent?.trim().slice(0, 20) ?? null };
  })()`);
  await collect('pc-1440-light-object-form-modal', 'PC 浅色 · 新建笔记弹窗（弹窗标题 16/600 · 单行 Input 13/34）', report);
  await evaluate(`(async () => { const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; const d = [...document.querySelectorAll('[role=dialog]')].find(vis); const b = d?.querySelector('button[aria-label="关闭"]'); b?.click(); await new Promise(r => setTimeout(r, 400)); return true; })()`);
  await openRow('IndexedDB');
  await sleep(350);
  await collect('pc-1440-light-note-detail', 'PC 浅色 · 笔记详情（内容页主标题 18/600/1.35）', report);

  // 设置
  await hoverSidebar();
  await clickTab('设置');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-settings', 'PC 浅色 · 设置（大页主标题 20/28 600）', report);

  // 待确认
  await hoverSidebar();
  await clickTab('待确认');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-pending', 'PC 浅色 · 待确认（大页主标题 20/28 600 · Count 11/500）', report);

  // 检索
  await hoverSidebar();
  report.navSearch = await clickTab('检索');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-search', 'PC 浅色 · 检索（大页主标题 20/28 600 · 输入 34px）', report);

  // 历史
  await hoverSidebar();
  report.navHistory = await clickTab('历史');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-history', 'PC 浅色 · 历史（大页主标题 20/28 600）', report);

  // 全部对象
  await hoverSidebar();
  report.navObjects = await clickTab('对象');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-objects', 'PC 浅色 · 对象总览（对象类型分组）', report);

  await moveAway();

  // ── PC 深色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('pc-dark');
  await sleep(400);
  await gotoCapturePc();
  await hoverSidebar();
  await clickTab('待办');
  await sleep(420);
  await collect('pc-1440-dark-todo-table', 'PC 深色 · 待办表格（表头颜色 secondary #A0A0A0）', report, TABLE_PROBE);
  await hoverSidebar();
  await clickTab('设置');
  await sleep(600);
  await hoverSidebar();
  await collect('pc-1440-dark-settings', 'PC 深色 · 设置（深色调色板 + 标题档）', report);

  // ── 手机 390×844 浅色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
  await setViewport(390, 844, true);
  await load('mobile-light');
  await dismissToast();
  await clickMobileTab('capture');
  await sleep(350);
  await dismissToast();
  await collect('mobile-390-light-capture', '手机 390 浅色 · 记录页（输入控件 16 平台例外）', report);

  report.mobileTodo = await evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=objects]');
    b?.click();
    await new Promise(r => setTimeout(r, 600));
    const el = document.querySelector('[data-mobile-object-type=todo]');
    if (!el) return { ok: false };
    el.click();
    await new Promise(r => setTimeout(r, 750));
    return { ok: true };
  })()`);
  await collect('mobile-390-light-todo', '手机 390 浅色 · 待办卡片列表（热区 ≥40）', report);

  report.mobileNote = await evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=objects]');
    b?.click();
    await new Promise(r => setTimeout(r, 600));
    const el = document.querySelector('[data-mobile-object-type=note]');
    if (!el) return { ok: false };
    el.click();
    await new Promise(r => setTimeout(r, 750));
    return { ok: true };
  })()`);
  await collect('mobile-390-light-note', '手机 390 浅色 · 笔记列表', report);

  await clickMobileTab('objects');
  await sleep(500);
  await evaluate(`(async () => {
    const el = [...document.querySelectorAll('[data-mobile-object-type]')].find(e => e.getAttribute('data-mobile-object-type') === 'settings')
      || [...document.querySelectorAll('button')].find(e => (e.textContent || '').replace(/\\s+/g, '') === '设置');
    el?.click();
    await new Promise(r => setTimeout(r, 700));
    return !!el;
  })()`);
  await sleep(400);
  await collect('mobile-390-light-settings', '手机 390 浅色 · 设置（大页主标题 20/28）', report);

  // ── 手机深色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('mobile-dark');
  await dismissToast();
  await clickMobileTab('capture');
  await sleep(350);
  await dismissToast();
  await collect('mobile-390-dark-capture', '手机 390 深色 · 记录页', report);

  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item119] metrics written → ${path.join(outDir, 'metrics.json')}`);
  console.log(`[item119] console errors: ${report.consoleErrors.length}`);
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
