/**
 * Item 122 实测（design.md v2.0 整合版落地：四层表面阶梯 / hairline 三级 / 2px accent 50% 焦点环 /
 * 按钮 hover·pressed·focus / 文本输入 focused / pill toggle 选中 = surface-2 抬升 / status-badge 2px 8px）。
 * 无依赖 CDP 脚本（复用 Item 119 的浏览器驱动方式）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3000 NODE_ENV=production HOST=127.0.0.1 SHIGUANG_DATA_DIR=<隔离数据副本> node server.js
 *   node scripts/verify-item122-cdp.mjs --base-url http://127.0.0.1:3000 --out docs/design/ui-item122-shots
 *
 * 输出：docs/design/ui-item122-shots/（PC 1440×900 + 手机 390×844，浅 + 深，截图 + metrics.json）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3000');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item122-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9640 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item122-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item122=${tag}&t=${Date.now()}` });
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
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 620));
    return (b.textContent || '').trim().slice(0, 24);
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
async function setViewModel(label) {
  return evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const el = [...document.querySelectorAll('[role=tab]')].find(b => norm(b.getAttribute('aria-label') || b.textContent) === norm(${JSON.stringify(label)}));
    el?.click();
    await new Promise(r => setTimeout(r, 700));
    return !!el;
  })()`);
}

/** v2.0 token + 表面 / hairline / 焦点环 探针。 */
const V2_PROBE = `(() => {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const rgb = (n) => { const el = document.createElement('div'); el.style.background = n; document.body.appendChild(el); const c = getComputedStyle(el).backgroundColor; el.remove(); return c; };
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const firstVis = (sel) => [...document.querySelectorAll(sel)].find(vis) || null;
  const st = (el, props) => {
    if (!el) return null;
    const c = getComputedStyle(el);
    const out = {};
    for (const p of props) out[p] = c[p];
    const r = el.getBoundingClientRect();
    out.w = Math.round(r.width); out.h = Math.round(r.height);
    return out;
  };
  const card = firstVis('.sg-card');
  const popover = firstVis('.sg-popover');
  const dialog = firstVis('[role=dialog]:not([data-list-tools-panel])');
  const tabSel = firstVis('[role=tab][aria-selected=true]');
  const tabIdle = [...document.querySelectorAll('[role=tab][aria-selected=false]')].find(vis) || null;
  const badge = [...document.querySelectorAll('span')].find(el => vis(el) && /rounded-full/.test(el.className) && /text-meta/.test(el.className) && /font-semibold/.test(el.className)) || null;
  const searchField = firstVis('.sg-search-field');
  const input = firstVis('.sg-settings-input') || firstVis('input[type=text]') || firstVis('input:not([type=checkbox]):not([type=radio])');
  const primaryBtn = firstVis('.sg-page-cta') || firstVis('button.bg-accent-solid');
  const secondaryBtn = firstVis('[data-object-toolbar] button:not([role=tab]):not(.sg-page-cta)');
  return {
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    tokens: {
      surface1: v('--sg-surface-1'), surface2: v('--sg-surface-2'), surface3: v('--sg-surface-3'), surface4: v('--sg-surface-4'),
      surfaceMenu: v('--sg-surface-menu'),
      hairline: v('--sg-hairline'), hairlineStrong: v('--sg-hairline-strong'), hairlineTertiary: v('--sg-hairline-tertiary'),
      focusRing: v('--sg-focus-ring'), focusRingWidth: v('--sg-focus-ring-width'), focusRingOffset: v('--sg-focus-ring-offset'),
      shadowFocus: v('--sg-shadow-focus'),
      elevatedHighlight: v('--sg-elevated-highlight'),
      accentPressed: v('--sg-accent-pressed'),
      radiusXxs: v('--radius-xs'), radiusXxl: v('--radius-xxl'), radiusFull: v('--radius-full'),
      spaceXxl: v('--space-xxl'), spaceSection: v('--space-section'),
      fontMono: getComputedStyle(document.body).getPropertyValue('--font-mono').trim(),
      canvas: v('--sg-canvas'),
    },
    resolved: {
      canvasBg: rgb('var(--sg-canvas)'),
      surface1Bg: rgb('var(--sg-surface-1)'),
      surface2Bg: rgb('var(--sg-surface-2)'),
      surface3Bg: rgb('var(--sg-surface-3)'),
      surface4Bg: rgb('var(--sg-surface-4)'),
      hairline: rgb('var(--sg-hairline)'),
      hairlineStrong: rgb('var(--sg-hairline-strong)'),
      hairlineTertiary: rgb('var(--sg-hairline-tertiary)'),
      focusRing: rgb('var(--sg-focus-ring)'),
    },
    synthetic: (() => {
      const host = document.createElement('div');
      host.style.cssText = 'position:fixed;left:-9999px;top:0;';
      host.innerHTML = '<div class="sg-card">card</div><div class="sg-popover">pop</div><div class="sg-surface-2">s2</div><div class="sg-surface-4">s4</div><span class="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-meta font-semibold">badge</span>';
      document.body.appendChild(host);
      const g = (sel, props) => { const el = host.querySelector(sel); const c = getComputedStyle(el); const o = {}; for (const p of props) o[p] = c[p]; return o; };
      const out = {
        card: g('.sg-card', ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius']),
        popoverPanel: g('.sg-popover', ['backgroundColor', 'borderTopColor', 'borderRadius']),
        surface2: g('.sg-surface-2', ['backgroundColor', 'borderTopColor', 'boxShadow']),
        surface4: g('.sg-surface-4', ['backgroundColor']),
        badge: g('span', ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontSize', 'fontWeight', 'borderRadius']),
      };
      host.remove();
      return out;
    })(),
    surfaces: {
      card: st(card, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'boxShadow']),
      popover: st(popover, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius', 'boxShadow']),
      dialog: st(dialog, ['backgroundColor', 'borderTopWidth', 'borderTopColor', 'borderRadius']),
      tabSelected: st(tabSel, ['backgroundColor', 'borderTopColor', 'color', 'fontSize', 'fontWeight']),
      tabIdle: st(tabIdle, ['backgroundColor', 'color']),
      badge: st(badge, ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontSize', 'fontWeight', 'borderRadius']),
      searchField: st(searchField, ['backgroundColor', 'borderTopColor', 'borderRadius', 'boxShadow']),
      input: st(input, ['backgroundColor', 'borderTopColor', 'borderRadius', 'paddingLeft', 'paddingRight', 'fontSize']),
      primaryBtn: st(primaryBtn, ['backgroundColor', 'color', 'borderRadius', 'height', 'fontSize', 'fontWeight', 'paddingLeft', 'paddingRight']),
      secondaryBtn: st(secondaryBtn, ['backgroundColor', 'borderTopColor', 'borderRadius', 'height', 'fontSize', 'fontWeight']),
    },
  };
})()`;

/** 焦点环实测：聚焦输入框 + 键盘 Tab 到可聚焦控件。 */
async function focusProbe() {
  await evaluate(`(() => {
    const el = document.querySelector('.sg-search-field input') || document.querySelector('.sg-settings-input') || document.querySelector('input[type=text]');
    if (!el) return false;
    el.focus();
    return true;
  })()`);
  await sleep(200);
  const inputFocus = await evaluate(`(() => {
    const el = document.activeElement;
    if (!el) return null;
    const c = getComputedStyle(el);
    const field = el.closest('.sg-search-field') || el.closest('.sg-composer-shell');
    const fc = field ? getComputedStyle(field) : null;
    return {
      tag: el.tagName.toLowerCase(),
      outlineWidth: c.outlineWidth, outlineColor: c.outlineColor, outlineStyle: c.outlineStyle,
      boxShadow: c.boxShadow, ringColor: c.getPropertyValue('--tw-ring-color')?.trim(),
      borderColor: c.borderTopColor,
      fieldBoxShadow: fc?.boxShadow ?? null, fieldBorder: fc?.borderTopColor ?? null,
    };
  })()`);
  // 键盘 Tab 走到下一个可聚焦控件（按钮），读 focus-visible 环
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
  await sleep(220);
  const buttonFocus = await evaluate(`(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const c = getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().slice(0, 18),
      outlineWidth: c.outlineWidth, outlineStyle: c.outlineStyle, outlineColor: c.outlineColor,
      boxShadow: c.boxShadow,
    };
  })()`);
  return { inputFocus, buttonFocus };
}

async function collect(name, note, report, withFocus = false) {
  await moveAway();
  await sleep(160);
  await shot(name);
  let metrics = null;
  try {
    metrics = await evaluate(V2_PROBE);
    if (withFocus) metrics.focus = await focusProbe();
  } catch (err) {
    metrics = { error: String(err?.message ?? err) };
  }
  report.pages[name] = { note, metrics };
  report.shots.push({ name, note });
  console.log(`[item122] shot ${name} — ${note}`);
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
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});

  const report = { at: new Date().toISOString(), baseUrl, version: 'design.md v2.0 (item 122)', shots: [], pages: {}, consoleErrors: [] };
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
  await hoverSidebar();
  await clickTab('记录');
  await sleep(450);
  await dismissToast();
  await hoverSidebar();
  await collect('pc-1440-light-capture', 'PC 浅色 · 记录页（composer 表面 + hairline-strong + 焦点环 2px accent 50%）', report);

  await hoverSidebar();
  await clickTab('待办');
  await sleep(420);
  await collect('pc-1440-light-todo-table', 'PC 浅色 · 待办表格（Tab 选中 = surface-2 抬升 + hairline-strong）', report, true);

  // 待办看板（Board surface 层级）
  report.board = await setViewModel('看板');
  await collect('pc-1440-light-todo-board', 'PC 浅色 · 待办看板（卡片 surface-1 + hairline）', report);
  await setViewModel('表格');

  // 列表工具菜单（sg-popover = surface-menu + hairline-strong + 投影）
  report.menu = await evaluate(`(async () => {
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const trigger = [...document.querySelectorAll('[data-object-toolbar] [data-list-tools-trigger], [data-object-toolbar] [data-table-config-trigger]')].find(vis);
    if (!trigger) return { opened: false };
    trigger.click();
    await new Promise(r => setTimeout(r, 650));
    const panel = [...document.querySelectorAll('.sg-popover')].find(vis);
    return { opened: !!panel };
  })()`);
  await collect('pc-1440-light-menu', 'PC 浅色 · 列表工具菜单（菜单面 = surface-menu + hairline-strong + shadow-popover）', report);
  await evaluate(`(async () => { const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; const p = [...document.querySelectorAll('.sg-popover')].find(vis); if (p) { const t = [...document.querySelectorAll('[data-object-toolbar] [data-list-tools-trigger], [data-object-toolbar] [data-table-config-trigger]')].find(vis); t?.click(); } await new Promise(r => setTimeout(r, 350)); return true; })()`);

  // 待办详情抽屉
  await openRow('表格规范样张');
  await collect('pc-1440-light-detail-drawer', 'PC 浅色 · 待办详情抽屉（属性输入 focused 2px 环 / surface-1）', report);
  await closeDrawer();

  // 检索页：搜索输入框 focused 2px 环（design.md v2.0 §10.2）
  await hoverSidebar();
  report.navSearch = await clickTab('检索');
  await sleep(650);
  report.searchFocus = await evaluate(`(async () => {
    const field = document.querySelector('.sg-search-field');
    const input = field?.querySelector('input');
    if (!input) return { ok: false };
    input.focus();
    await new Promise(r => setTimeout(r, 260));
    const fc = getComputedStyle(field);
    const ic = getComputedStyle(input);
    return {
      ok: true,
      field: { borderTopColor: fc.borderTopColor, boxShadow: fc.boxShadow, height: Math.round(field.getBoundingClientRect().height) },
      input: { outlineWidth: ic.outlineWidth, outlineStyle: ic.outlineStyle, outlineColor: ic.outlineColor, fontSize: ic.fontSize },
    };
  })()`);
  await moveAway();
  await shot('pc-1440-light-search-focus');
  report.pages['pc-1440-light-search-focus'] = { note: 'PC 浅色 · 检索输入框 focused（2px accent 50% 焦点环）', metrics: { focus: report.searchFocus } };
  report.shots.push({ name: 'pc-1440-light-search-focus', note: 'PC 浅色 · 检索输入框 focused（2px accent 50% 焦点环）' });

  // 笔记 + Markdown
  await hoverSidebar();
  await clickTab('笔记');
  await sleep(500);
  await setViewModel('表格');
  await collect('pc-1440-light-note-table', 'PC 浅色 · 笔记表格（surface-1 + hairline）', report);
  await openRow('IndexedDB');
  await sleep(350);
  await collect('pc-1440-light-note-detail', 'PC 浅色 · 笔记详情（Markdown §6 + surface 阶梯）', report);
  await closeDrawer();

  // 新建对象弹窗
  await hoverSidebar();
  await clickTab('笔记');
  await sleep(400);
  report.formModal = await evaluate(`(async () => {
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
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
  await collect('pc-1440-light-object-form-modal', 'PC 浅色 · 新建对象弹窗（dialog 面 surface-1 + hairline + xl 16 · 输入 focused 2px 环）', report);
  await evaluate(`(async () => { const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; const d = [...document.querySelectorAll('[role=dialog]')].find(vis); const b = d?.querySelector('button[aria-label="关闭"]'); b?.click(); await new Promise(r => setTimeout(r, 400)); return true; })()`);

  // 日历（item 118 双栏行为不劣化）
  await hoverSidebar();
  report.navCalendar = await clickTab('日历');
  await sleep(700);
  await hoverSidebar();
  await collect('pc-1440-light-calendar', 'PC 浅色 · 日历（item 118 双栏 + v2.0 token 生效）', report);

  // 设置 / 待确认 / 侧边栏
  await hoverSidebar();
  await clickTab('设置');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-settings', 'PC 浅色 · 设置（表面层级 + 分段选中态 surface-2）', report);

  await hoverSidebar();
  await clickTab('待确认');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-pending', 'PC 浅色 · 待确认（status-badge pill 2px 8px + 11/600）', report);

  await hoverSidebar();
  await collect('pc-1440-light-sidebar', 'PC 浅色 · 侧边栏（导航选中态 + hairline 分隔）', report);
  await moveAway();

  // ── PC 深色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('pc-dark');
  await sleep(400);
  await gotoDarkTodo();
  await collect('pc-1440-dark-todo-table', 'PC 深色 · 待办表格（surface-4 #313131 / hairline-tertiary #4C4C4C / 顶部高光）', report, true);
  await hoverSidebar();
  await clickTab('日历');
  await sleep(700);
  await hoverSidebar();
  await collect('pc-1440-dark-calendar', 'PC 深色 · 日历（深色表面阶梯 + 焦点环）', report);
  await hoverSidebar();
  await clickTab('设置');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-dark-settings', 'PC 深色 · 设置（深色 token 全套）', report);

  // ── 手机 390×844 浅色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
  await setViewport(390, 844, true);
  await load('mobile-light');
  await dismissToast();
  await clickMobileTab('capture');
  await sleep(350);
  await dismissToast();
  await collect('mobile-390-light-capture', '手机 390 浅色 · 记录页（输入 16 平台例外 + 同一套 surface/hairline token）', report);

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
  await collect('mobile-390-light-todo', '手机 390 浅色 · 待办（触控 40–44 + 分段选中 surface-2）', report);

  await clickMobileTab('calendar');
  await sleep(600);
  await collect('mobile-390-light-calendar', '手机 390 浅色 · 日历（item 113/118 Sheet 行为不劣化）', report);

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
  await collect('mobile-390-light-settings', '手机 390 浅色 · 设置（手机同 token，字阶不降档）', report);

  // ── 手机深色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('mobile-dark');
  await dismissToast();
  await clickMobileTab('capture');
  await sleep(350);
  await dismissToast();
  await collect('mobile-390-dark-capture', '手机 390 深色 · 记录页（深色表面阶梯 + 焦点环）', report);
  await clickMobileTab('objects');
  await sleep(500);
  await evaluate(`(async () => {
    const el = document.querySelector('[data-mobile-object-type=todo]');
    if (!el) return false;
    el.click();
    await new Promise(r => setTimeout(r, 750));
    return true;
  })()`);
  await collect('mobile-390-dark-todo', '手机 390 深色 · 待办', report);

  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item122] metrics written → ${path.join(outDir, 'metrics.json')}`);
  console.log(`[item122] console errors: ${report.consoleErrors.length}`);
  ws.close();
  chrome.kill();
}

async function gotoDarkTodo() {
  await hoverSidebar();
  await clickTab('记录');
  await sleep(400);
  await dismissToast();
  await hoverSidebar();
  await clickTab('待办');
  await sleep(420);
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
