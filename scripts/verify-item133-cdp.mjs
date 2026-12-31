/**
 * Item 133 验收实测（design.md v3.0 阶段 1 基础组件与 token · 无依赖 CDP 脚本）。
 *
 * 自包含：未传 `--base-url` 时脚本自行在**独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）**
 * 启动 `server.js`（需先 `pnpm build`），并调用 `scripts/seed-item112.mjs` 灌入隔离种子数据，
 * 绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 全站字阶 6 档扫描（记录 / 待办 / 检索 / 日历 / 设置 / 抽屉 / 深色 / 手机设置）：badCount = 0；
 *     装饰档 10/9 → 11（`.sg-text-2xs` computed 11、`.sg-tag__mark` 11）；
 *  B. token 纠正：--sg-space-5/6/8 = 20/24/32、--chip-height 24、--sg-detail-two-col-min 520、
 *     --sg-drawer-overlay-max 1279、--sg-detail-panel-gap 24、drag tokens；
 *  C. 组件静态几何：composer card radius 12；markdown figcaption 12；
 *     设置页按钮 ≥28、设置输入 14/34 + 聚焦 2px 环（手机 16/24）；SearchInput 输入 14；
 *  D. 深色主 CTA hover 对比度 ≥4.5（token + 实测 hover 背景色）；
 *  E. DetailPanelFieldList 交互：抽屉字段行 label 76 / 行 min-h 32 / 无 stack；拖拽实时出现
 *     2px DropIndicator 横线；松手改序并写 localStorage `shiguang_field_order_v1`；reload 后保持；
 *     恢复默认清除持久化并回退；键盘 Space → ArrowDown → Enter 改序 + aria-live 播报；
 *  F. 截图存档 docs/design/ui-item133-shots/ + metrics.json。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item133-cdp.mjs            # 自启隔离实例 + 种子 + 实测
 *   node scripts/verify-item133-cdp.mjs --out docs/design/ui-item133-shots
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const root = process.cwd();
const outDir = path.resolve(arg('--out', 'docs/design/ui-item133-shots'));
fs.mkdirSync(outDir, { recursive: true });

let baseUrl = arg('--base-url', '').replace(/\/$/, '');
let serverProc = null;
let dataDir = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url) {
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(`${url}/api/repo/objects`);
      if (res.ok) return true;
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error(`server not ready at ${url}`);
}

if (!baseUrl) {
  if (!fs.existsSync(path.join(root, 'server.js'))) {
    throw new Error('server.js 不存在：请先 pnpm build，或传 --base-url 指向隔离实例');
  }
  const port = 3320 + Math.floor(Math.random() * 300);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item133-data-'));
  serverProc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      SHIGUANG_DATA_DIR: dataDir,
      APP_URL: baseUrl,
    },
    stdio: 'ignore',
  });
  await waitForServer(baseUrl);
  const seed = spawnSync(process.execPath, ['scripts/seed-item112.mjs', '--base-url', baseUrl], {
    cwd: root,
    encoding: 'utf8',
  });
  if (seed.status !== 0) {
    console.error(seed.stdout, seed.stderr);
    throw new Error('seed-item112 failed');
  }
  console.log(`[item133] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item133] baseUrl=${baseUrl}`);

const cdpPort = 9700 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item133-cdp-${Date.now()}`);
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
  await sleep(360);
};
const moveTo = async (x, y, buttons = 0) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons });
  await sleep(110);
};
const dismissToast = () =>
  evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item133=${tag}&t=${Date.now()}` });
  await sleep(2700);
  await dismissToast();
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(380);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[aria-label]')].filter(e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && e.closest('aside,nav,[data-progressive-sidebar]');
    });
    const el = tabs.find(e => norm(e.getAttribute('aria-label')) === norm(${JSON.stringify(label)}));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 750));
    return el.getAttribute('aria-label');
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
    await new Promise(r => setTimeout(r, 1000));
    return { opened: true, rows: rows.length, text: (target.textContent || '').trim().slice(0, 30) };
  })()`);
}
async function closeDrawer() {
  return evaluate(`(async () => {
    const root = document.querySelector('[data-object-detail-drawer]');
    const btn = root?.querySelector('[data-detail-close]') || root?.querySelector('button[aria-label="关闭"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 480));
    return true;
  })()`);
}

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  checks: {},
  pages: {},
  shots: [],
  consoleErrors: [],
};

/** A. 字号扫描：文本节点 computed fontSize 集合 ⊆ {11,12,14,16,18,20}。 */
const FONT_SCAN = `(() => {
  const allowed = new Set(['11px', '12px', '14px', '16px', '18px', '20px']);
  const counts = {};
  const bad = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const text = node.nodeValue || '';
    if (!text.trim()) continue;
    const el = node.parentElement;
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const size = cs.fontSize;
    counts[size] = (counts[size] || 0) + 1;
    if (!allowed.has(size)) {
      bad.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 70), size, text: text.trim().slice(0, 26) });
    }
  }
  return {
    counts,
    sizeSet: Object.keys(counts).sort((a, b) => parseFloat(a) - parseFloat(b)),
    badCount: bad.length,
    badSamples: bad.slice(0, 8),
  };
})()`;

const TOKEN_PROBE = `(() => {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const probe = (cls, extra = '') => {
    const el = document.createElement('span');
    el.className = cls;
    el.textContent = 'x';
    el.style.cssText = 'position:absolute;left:-9999px;top:0;' + extra;
    document.body.appendChild(el);
    const out = getComputedStyle(el);
    const res = { fontSize: out.fontSize, lineHeight: out.lineHeight };
    el.remove();
    return res;
  };
  const md = document.createElement('div');
  md.className = 'markdown-body';
  md.innerHTML = '<figure><figcaption id="sg-probe-fig">图注</figcaption></figure>';
  md.style.cssText = 'position:absolute;left:-9999px;top:0;width:200px;';
  document.body.appendChild(md);
  const fig = document.getElementById('sg-probe-fig');
  const figcaption = fig ? { fontSize: getComputedStyle(fig).fontSize, color: getComputedStyle(fig).color } : null;
  md.remove();
  const composer = document.querySelector('.sg-composer-card');
  const composerRadius = composer ? getComputedStyle(composer).borderRadius : null;
  const tag = document.querySelector('.sg-tag');
  const tagMark = document.createElement('span');
  tagMark.className = 'sg-tag__mark';
  tagMark.textContent = 'AI';
  const host = tag || document.body;
  host.appendChild(tagMark);
  const tagMarkFont = getComputedStyle(tagMark).fontSize;
  tagMark.remove();
  return {
    space5: v('--sg-space-5'), space6: v('--sg-space-6'), space8: v('--sg-space-8'), space1_5: v('--sg-space-1-5'),
    chipHeight: v('--chip-height'),
    twoColMin: v('--sg-detail-two-col-min'), overlayMax: v('--sg-drawer-overlay-max'),
    detailGap: v('--sg-detail-panel-gap'), detailLabelW: v('--sg-detail-prop-label-w'), detailRowMinH: v('--sg-detail-row-min-h'),
    dragHandleSize: v('--sg-drag-handle-size'), dragHandleHit: v('--sg-drag-handle-hit'),
    dropIndicatorW: v('--sg-drop-indicator-width'), dropIndicatorColor: v('--sg-drop-indicator-color'),
    dragThreshold: v('--sg-drag-threshold'), dragClickGuard: v('--sg-drag-click-guard'),
    sidebarFlyout: v('--sg-sidebar-flyout-w'), sidebarRail: v('--sg-sidebar-rail-w'),
    fab: v('--sg-mobile-fab-size'), settingsBtnMinH: v('--sg-settings-btn-min-h'),
    text2xs: probe('sg-text-2xs'),
    tagMarkFont,
    figcaption,
    composerRadius,
    hasComposer: Boolean(composer),
  };
})()`;

const SETTINGS_PROBE = `(async () => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const btns = [...document.querySelectorAll('.sg-settings-btn')].filter(vis);
  const btnHeights = btns.map(b => Math.round(b.getBoundingClientRect().height));
  const inputs = [...document.querySelectorAll('.sg-settings-input')].filter(vis);
  const input = inputs.find(i => !i.disabled && !i.readOnly) || inputs[0] || null;
  let focused = null;
  if (input) {
    input.scrollIntoView({ block: 'center' });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    input.focus();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const cs = getComputedStyle(input);
    const blockerAncestors = [];
    { let p = input.parentElement; while (p) { if (p.hasAttribute('inert') || p.getAttribute('aria-hidden') === 'true' || getComputedStyle(p).visibility === 'hidden' || getComputedStyle(p).display === 'none') blockerAncestors.push(p.tagName + '.' + (p.className || '').toString().slice(0, 40)); p = p.parentElement; } }
    const probeInput = document.createElement('input');
    probeInput.className = 'sg-settings-input';
    probeInput.style.cssText = 'position:fixed;left:10px;top:10px;width:100px;height:34px;';
    document.body.appendChild(probeInput);
    probeInput.focus();
    await new Promise(r => setTimeout(r, 260));
    const probeCs = getComputedStyle(probeInput);
    const probeInfo = { active: document.activeElement === probeInput, boxShadow: probeCs.boxShadow, fontSize: probeCs.fontSize, lineHeight: probeCs.lineHeight, outline: probeCs.outlineStyle };
    probeInput.blur();
    probeInput.remove();
    focused = {
      blockerAncestors, probeInfo,
      fontSize: cs.fontSize, lineHeight: cs.lineHeight, boxShadow: cs.boxShadow, borderColor: cs.borderColor,
      minHeight: cs.minHeight, height: Math.round(input.getBoundingClientRect().height),
      isActive: document.activeElement === input, hasFocus: document.hasFocus(),
      activeDesc: document.activeElement ? (document.activeElement.tagName + '#' + document.activeElement.id + '.' + (document.activeElement.className || '').toString().slice(0, 50)) : null,
      inputDesc: input.tagName + '#' + input.id + '.type=' + input.type + '.disabled=' + input.disabled + '.readOnly=' + input.readOnly,
      r: { x: Math.round(input.getBoundingClientRect().x + input.getBoundingClientRect().width / 2), y: Math.round(input.getBoundingClientRect().y + input.getBoundingClientRect().height / 2) },
    };
    input.blur();
  }
  return {
    btnCount: btns.length,
    btnHeights,
    btnMin: btnHeights.length ? Math.min(...btnHeights) : null,
    inputCount: inputs.length,
    input: focused,
  };
})()`;

const SEARCH_INPUT_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const candidates = [...document.querySelectorAll('[data-search-input] input, .sg-search-field input, input[type="search"]')].filter(vis);
  const el = candidates[0] || null;
  if (!el) return { found: false };
  const cs = getComputedStyle(el);
  return { found: true, fontSize: cs.fontSize, lineHeight: cs.lineHeight, rect: { w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) } };
})()`;

const DRAWER_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const root = document.querySelector('[data-object-detail-drawer]');
  if (!root) return { found: false };
  const props = [...root.querySelectorAll('.sg-detail-prop')].filter(vis);
  const label = props[0]?.querySelector('.sg-detail-prop__label');
  const rows = [...root.querySelectorAll('[data-detail-field-row]')].filter(vis);
  const handles = [...root.querySelectorAll('[data-detail-field-row] [data-drag-handle]')].filter(vis);
  const list = root.querySelector('[data-detail-field-list]');
  return {
    found: true,
    propCount: props.length,
    labelW: label ? Math.round(label.getBoundingClientRect().width) : null,
    rowMinH: props[0] ? getComputedStyle(props[0]).minHeight : null,
    labelFont: label ? getComputedStyle(label).fontSize + '/' + getComputedStyle(label).lineHeight + '/' + getComputedStyle(label).fontWeight : null,
    labelDebug: label ? { tag: label.tagName, cls: label.className, html: label.outerHTML.slice(0, 160), metaSize: getComputedStyle(label).getPropertyValue('--sg-detail-meta-size').trim(), parentFont: getComputedStyle(label.parentElement).fontSize } : null,
    valueFont: props[0] ? (() => { const v = props[0].querySelector('.sg-detail-prop__value'); return v ? getComputedStyle(v).fontSize + '/' + getComputedStyle(v).lineHeight : null; })() : null,
    stackRows: root.querySelectorAll('.sg-detail-prop--stack').length,
    fieldRowCount: rows.length,
    rowKeys: rows.map(r => r.getAttribute('data-field-key')),
    handleCount: handles.length,
    hasList: !!list,
    gridColumns: props[0] ? getComputedStyle(props[0]).gridTemplateColumns : null,
  };
})()`;

const HOVER_CTA_PROBE = `(() => {
  const cs = getComputedStyle(document.documentElement);
  const tokenHover = cs.getPropertyValue('--sg-accent-hover').trim();
  const tokenOnPrimary = cs.getPropertyValue('--sg-on-primary').trim();
  const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const btn = [...document.querySelectorAll('button, a')].filter(vis).find(el => {
    const cls = (el.className || '').toString();
    return cls.includes('bg-accent-solid') && cls.includes('hover:bg-accent-hover');
  });
  if (!btn) return { theme, tokenHover, tokenOnPrimary, hovered: null };
  const r = btn.getBoundingClientRect();
  return { theme, tokenHover, tokenOnPrimary, hovered: { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), class: (btn.className || '').toString().slice(0, 90) } };
})()`;

function lum(hex) {
  const h = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb.map(f);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastHex(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function parseRgb(str) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(str || '');
  if (!m) return null;
  return `#${[1, 2, 3].map((i) => Number(m[i]).toString(16).padStart(2, '0')).join('')}`;
}

async function main() {
  const wsUrl = await waitForDevtools();
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      report.consoleErrors.push(msg.params.args?.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200));
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await setViewport(1440, 900, false);

  // ── 浅色：记录页（composer / token / markdown figcaption 探针）──
  await load('pc-light');
  await hoverSidebar();
  await clickTab('记录');
  await sleep(500);
  await dismissToast();
  const tokens = await evaluate(TOKEN_PROBE);
  report.tokens = tokens;
  report.pages.capture = await evaluate(FONT_SCAN);
  await shot('pc-1440-light-capture');
  report.shots.push({ name: 'pc-1440-light-capture', note: 'PC 浅色 · 记录页（composer radius 12 + 6 档字阶）' });

  // ── 待办：表格字阶 + 抽屉（字段行 / 拖拽排序 / 键盘）──
  await hoverSidebar();
  await clickTab('待办');
  await sleep(650);
  await hoverSidebar();
  report.pages.todo = await evaluate(FONT_SCAN);
  await shot('pc-1440-light-todo');
  report.shots.push({ name: 'pc-1440-light-todo', note: 'PC 浅色 · 待办表格（字阶 6 档扫描）' });

  const opened = await openRow('');
  report.drawerOpened = opened;
  report.drawer = await evaluate(DRAWER_PROBE);
  report.pages.drawer = await evaluate(FONT_SCAN);
  await shot('pc-1440-light-detail-drawer');
  report.shots.push({ name: 'pc-1440-light-detail-drawer', note: 'PC 浅色 · 待办抽屉（字段行 76/32 + 拖拽手柄）' });

  // 拖拽字段行（pointer）：实时 2px 落位指示线 + 松手写 shiguang_field_order_v1
  const dragPlan = await evaluate(`(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const rows = [...document.querySelectorAll('[data-detail-field-row]')].filter(vis);
    if (rows.length < 2) return { ready: false, rows: rows.length };
    const handle = rows[0].querySelector('[data-drag-handle]');
    if (!handle) return { ready: false, rows: rows.length, reason: 'no handle' };
    const hr = handle.getBoundingClientRect();
    const last = rows[rows.length - 1].getBoundingClientRect();
    return {
      ready: true,
      before: rows.map(r => r.getAttribute('data-field-key')),
      start: { x: Math.round(hr.x + hr.width / 2), y: Math.round(hr.y + hr.height / 2) },
      targetY: Math.round(last.y + last.height * 0.75),
      specUrn: document.querySelector('[data-detail-field-list]')?.getAttribute('data-spec-urn') || null,
    };
  })()`);
  report.drag = { plan: dragPlan };
  if (dragPlan.ready) {
    await moveTo(dragPlan.start.x, dragPlan.start.y);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragPlan.start.x, y: dragPlan.start.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(60);
    const steps = 6;
    for (let i = 1; i <= steps; i += 1) {
      const y = Math.round(dragPlan.start.y + ((dragPlan.targetY - dragPlan.start.y) * i) / steps);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragPlan.start.x, y, button: 'left', buttons: 1 });
      await sleep(45);
    }
    report.drag.indicator = await evaluate(`(() => {
      const el = document.querySelector('[data-drop-indicator]');
      if (!el) return { found: false };
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { found: true, axis: el.getAttribute('data-drop-axis'), height: cs.height, background: cs.backgroundColor, rect: { w: Math.round(r.width), h: Math.round(r.height) } };
    })()`);
    await shot('pc-1440-light-detail-drag-indicator');
    report.shots.push({ name: 'pc-1440-light-detail-drag-indicator', note: 'PC 浅色 · 字段拖拽实时落位指示线（2px accent）' });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragPlan.start.x, y: dragPlan.targetY, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(420);
    report.drag.afterDrop = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('[data-detail-field-row]')];
      const raw = window.localStorage.getItem('shiguang_field_order_v1');
      let parsed = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
      return {
        order: rows.map(r => r.getAttribute('data-field-key')),
        storage: parsed,
        storageKeys: parsed ? Object.keys(parsed) : [],
        resetVisible: Boolean(document.querySelector('[data-detail-field-reset]')),
      };
    })()`);
  }
  await closeDrawer();

  // reload 后字段顺序保持
  await load('pc-light-reload');
  await hoverSidebar();
  await clickTab('待办');
  await sleep(650);
  await openRow('');
  report.drag.afterReload = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-detail-field-row]')];
    return { order: rows.map(r => r.getAttribute('data-field-key')), resetVisible: Boolean(document.querySelector('[data-detail-field-reset]')) };
  })()`);
  // 键盘拖拽（reset → Space → ArrowDown → Enter）
  if (report.drag.afterDrop?.resetVisible) {
    await evaluate(`(() => { document.querySelector('[data-detail-field-reset]')?.click(); return true; })()`);
    await sleep(350);
  }
  report.drag.afterReset = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-detail-field-row]')];
    return { order: rows.map(r => r.getAttribute('data-field-key')), storage: window.localStorage.getItem('shiguang_field_order_v1'), resetVisible: Boolean(document.querySelector('[data-detail-field-reset]')) };
  })()`);
  await evaluate(`(() => { const h = document.querySelector('[data-detail-field-row] [data-drag-handle]'); h?.focus(); return !!h; })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await sleep(220);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, nativeVirtualKeyCode: 40 });
  await sleep(220);
  report.drag.keyboardAnnounce = await evaluate(`(() => {
    const live = document.querySelector('[data-drag-live-region]');
    const el = live || document.querySelector('[role="status"][aria-live="polite"]');
    return { text: el ? (el.textContent || '') : null, indicator: Boolean(document.querySelector('[data-drop-indicator]')) };
  })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(350);
  report.drag.afterKeyboard = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-detail-field-row]')];
    return { order: rows.map(r => r.getAttribute('data-field-key')), storage: window.localStorage.getItem('shiguang_field_order_v1') };
  })()`);
  await closeDrawer();
  await evaluate(`(() => { window.localStorage.removeItem('shiguang_field_order_v1'); return true; })()`);

  // ── 检索（SearchInput 14 + 字阶）──
  await hoverSidebar();
  await clickTab('检索');
  await sleep(650);
  await hoverSidebar();
  report.searchInput = await evaluate(SEARCH_INPUT_PROBE);
  report.pages.search = await evaluate(FONT_SCAN);
  await shot('pc-1440-light-search');
  report.shots.push({ name: 'pc-1440-light-search', note: 'PC 浅色 · 检索（SearchInput 14）' });

  // ── 日历（字阶；阶段 5 不改布局）──
  await hoverSidebar();
  await clickTab('日历');
  await sleep(750);
  await hoverSidebar();
  report.pages.calendar = await evaluate(FONT_SCAN);

  // ── 设置页（按钮 ≥28 / 输入 14 + focus ring / 字阶）──
  await hoverSidebar();
  await clickTab('设置');
  await sleep(650);
  await hoverSidebar();
  report.settings = await evaluate(SETTINGS_PROBE);
  report.pages.settings = await evaluate(FONT_SCAN);
  await shot('pc-1440-light-settings');
  report.shots.push({ name: 'pc-1440-light-settings', note: 'PC 浅色 · 设置（按钮 ≥28 / 输入 14 + 2px 环）' });
  // ── 深色：CTA hover 对比度 + 字阶 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('pc-dark');
  await hoverSidebar();
  await clickTab('设置');
  await sleep(700);
  await hoverSidebar();
  const hoverProbe = await evaluate(HOVER_CTA_PROBE);
  if (hoverProbe.hovered) {
    await moveTo(hoverProbe.hovered.x, hoverProbe.hovered.y);
    await sleep(260);
    hoverProbe.measured = await evaluate(`(() => {
      const el = document.elementFromPoint(${hoverProbe.hovered.x}, ${hoverProbe.hovered.y});
      const btn = el?.closest('button, a');
      if (!btn) return null;
      const cs = getComputedStyle(btn);
      return { background: cs.backgroundColor, color: cs.color };
    })()`);
  } else {
    // 设置页无主 CTA 时回退到待办页
    await hoverSidebar();
    await clickTab('待办');
    await sleep(650);
    const fallback = await evaluate(HOVER_CTA_PROBE);
    if (fallback.hovered) {
      await moveTo(fallback.hovered.x, fallback.hovered.y);
      await sleep(260);
      fallback.measured = await evaluate(`(() => {
        const el = document.elementFromPoint(${fallback.hovered.x}, ${fallback.hovered.y});
        const btn = el?.closest('button, a');
        if (!btn) return null;
        const cs = getComputedStyle(btn);
        return { background: cs.backgroundColor, color: cs.color };
      })()`);
    }
    hoverProbe.fallback = fallback;
  }
  report.darkCtaHover = hoverProbe;
  report.pages.darkSettings = await evaluate(FONT_SCAN);
  await shot('pc-1440-dark-settings');
  report.shots.push({ name: 'pc-1440-dark-settings', note: 'PC 深色 · 设置 / CTA hover AA 校准' });

  // ── 手机 390×844 设置（输入 16/24 + 字阶扫描）──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
  await setViewport(390, 844, true);
  await load('mobile-light');
  await dismissToast();
  await hoverSidebar();
  await clickTab('设置');
  await sleep(750);
  report.mobileSettings = await evaluate(SETTINGS_PROBE);
  report.pages.mobileSettings = await evaluate(FONT_SCAN);
  await shot('mobile-390-light-settings');
  report.shots.push({ name: 'mobile-390-light-settings', note: '手机 390 浅色 · 设置（输入 16/24 + 字阶扫描）' });

  // ── 汇总检查 ──
  const scans = Object.entries(report.pages);
  const badTotal = scans.reduce((n, [, v]) => n + (v?.badCount ?? 0), 0);
  const allSizes = new Set(scans.flatMap(([, v]) => v?.sizeSet ?? []));
  const hoverHover = report.darkCtaHover.tokenHover;
  const hoverContrast = hoverHover ? contrastHex('#ffffff', hoverHover.toLowerCase()) : 0;
  const measuredBg = parseRgb(report.darkCtaHover.measured?.background);
  const measuredContrast = measuredBg ? contrastHex('#ffffff', measuredBg) : null;
  const afterDropOrder = report.drag.afterDrop?.order || [];
  const beforeOrder = dragPlan.before || [];
  const reordered = afterDropOrder.length > 0 && afterDropOrder.join('|') !== beforeOrder.join('|');
  const persisted = Boolean(report.drag.afterDrop?.storage && Object.keys(report.drag.afterDrop.storage).length > 0);
  const reloadKept = report.drag.afterReload?.order?.join('|') === afterDropOrder.join('|') && afterDropOrder.length > 0;
  const resetCleared = report.drag.afterReset?.storage == null && report.drag.afterReset?.order?.join('|') === beforeOrder.join('|');
  const keyboardMoved =
    Boolean(report.drag.afterKeyboard?.order?.join('|') && report.drag.afterKeyboard.order.join('|') !== beforeOrder.join('|'));
  const keyboardAnnounced = Boolean(report.drag.keyboardAnnounce?.text && report.drag.keyboardAnnounce.text.includes('移动'));
  const checks = {
    fontScaleBadZero: badTotal === 0,
    fontScaleSixTiers: [...allSizes].every((s) => ['11px', '12px', '14px', '16px', '18px', '20px'].includes(s)),
    decorative11: tokens.text2xs?.fontSize === '11px' && tokens.tagMarkFont === '11px',
    spaceTokens: tokens.space5 === '20px' && tokens.space6 === '24px' && tokens.space8 === '32px' && tokens.space1_5 === '6px',
    chipHeight24: tokens.chipHeight === '24px',
    detailTwoCol520: tokens.twoColMin === '520px' && tokens.overlayMax === '1279px' && tokens.detailGap === '24px',
    dragTokens: tokens.dragHandleSize === '14px' && tokens.dragHandleHit === '24px' && tokens.dropIndicatorW === '2px' && tokens.dragThreshold === '6px' && tokens.dragClickGuard === '60ms',
    sidebarTokens: tokens.sidebarFlyout === '180px' && tokens.sidebarRail === '64px' && tokens.fab === '56px',
    composerRadius12: tokens.composerRadius === '12px' && tokens.hasComposer,
    figcaption12: tokens.figcaption?.fontSize === '12px',
    detailFieldRows: report.drawer.found && report.drawer.propCount > 0 && report.drawer.labelW === 76 && report.drawer.rowMinH === '32px' && report.drawer.stackRows === 0 && report.drawer.handleCount > 0 && report.drawer.labelFont === '12px/17px/500',
    dragIndicatorLive: Boolean(report.drag.indicator?.found && report.drag.indicator.height === '2px' && report.drag.indicator.axis === 'y'),
    dragReorderPersisted: reordered && persisted,
    dragOrderSurvivesReload: reloadKept,
    dragResetDefault: resetCleared,
    dragKeyboard: keyboardMoved && keyboardAnnounced,
    settingsButtonsMin28: report.settings.btnCount > 0 && report.settings.btnMin >= 28,
    settingsInput14Ring:
      report.settings.input?.fontSize === '14px' &&
      report.settings.input?.lineHeight === '24px' &&
      report.settings.input?.probeInfo?.fontSize === '14px' &&
      report.settings.input?.probeInfo?.lineHeight === '24px' &&
      report.settings.input?.probeInfo?.active === true &&
      /2px/.test(report.settings.input?.probeInfo?.boxShadow || ''),
    settingsInputMobile16: report.mobileSettings.input?.fontSize === '16px' && report.mobileSettings.input?.lineHeight === '24px',
    searchInput14: report.searchInput?.found && report.searchInput.fontSize === '14px',
    darkCtaHoverAA: hoverContrast >= 4.5 && (measuredContrast == null || measuredContrast >= 4.5),
  };
  report.checks = checks;
  report.summary = {
    badTotal,
    allSizes: [...allSizes].sort(),
    hoverContrast: Number(hoverContrast.toFixed(2)),
    measuredHover: report.darkCtaHover.measured ?? null,
    measuredContrast: measuredContrast == null ? null : Number(measuredContrast.toFixed(2)),
    dragBefore: beforeOrder,
    dragAfter: afterDropOrder,
    dragStored: report.drag.afterDrop?.storage ?? null,
  };
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item133] metrics → ${path.join(outDir, 'metrics.json')}`);
  for (const [k, v] of Object.entries(checks)) console.log(`[item133] ${v ? 'PASS' : 'FAIL'} ${k}`);
  console.log(`[item133] font scans: ${scans.map(([k, v]) => `${k}=bad${v?.badCount ?? 0}`).join(' ')}`);
  console.log(`[item133] console errors: ${report.consoleErrors.length}`);
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  ws.close();
  chrome.kill();
  if (serverProc) serverProc.kill();
  if (failed.length > 0) {
    console.error(`[item133] FAILED checks: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log('[item133] ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error(err);
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill();
  if (serverProc) serverProc.kill();
  process.exit(1);
});
