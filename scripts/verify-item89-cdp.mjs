/**
 * Item 89 字体与排版统一规范 · 真实浏览器 PC + 手机实测（无依赖 CDP 脚本）。
 *
 * 用法：
 *   PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js
 *   node scripts/verify-item89-cdp.mjs --base-url http://127.0.0.1:3241 --out docs/design/ui-item89-shots
 *
 * 输出：关键页面截图 + metrics.json（每页真实 computed font-family / size / line-height / weight）。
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item89-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item89-cdp-${Date.now()}`);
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
async function metrics(label) {
  return evaluate(`(() => {
    const label = ${JSON.stringify(label)};
    const seen = new Map();
    const els = [...document.querySelectorAll('h1,h2,h3,h4,p,span,button,th,td,input,textarea,code')];
    for (const el of els) {
      if (!el.textContent || !el.textContent.trim() || el.getClientRects().length === 0) continue;
      const cs = getComputedStyle(el);
      const key = cs.fontSize + '/' + cs.lineHeight + ' w' + cs.fontWeight + ' f:' + cs.fontFamily.split(',')[0];
      if (!seen.has(key)) seen.set(key, { sample: el.textContent.trim().slice(0, 24), tag: el.tagName, size: cs.fontSize, lineHeight: cs.lineHeight, weight: cs.fontWeight, family: cs.fontFamily, letterSpacing: cs.letterSpacing });
    }
    return { label, variants: [...seen.values()].sort((a, b) => parseFloat(a.size) - parseFloat(b.size)) };
  })()`);
}

const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(250);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item89=${tag}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(300);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 600, button: 'none', buttons: 0 });
  await sleep(250);
};

async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const exact = tabs.find(e => norm(e.textContent) === norm(${JSON.stringify(label)}));
    const starts = tabs.find(e => norm(e.textContent).startsWith(norm(${JSON.stringify(label)})));
    const tab = exact ?? starts;
    if (!tab) return 'no-tab:' + tabs.map(e => e.textContent.trim().slice(0, 12)).join('|');
    tab.click();
    await new Promise(r=>setTimeout(r,450));
    return tab.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r=>setTimeout(r,450));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
async function clickExact(text, selector = 'button, [role=tab], [role=button], summary') {
  return evaluate(`(async () => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(e => e.textContent.replace(/\\s+/g,'').trim() === ${JSON.stringify(text)});
    if (!el) return 'not-found';
    el.click();
    await new Promise(r=>setTimeout(r,450));
    return 'ok';
  })()`);
}

async function clickStartsWith(text, selector = 'button, [role=tab], summary') {
  return evaluate(`(async () => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(e => e.textContent.replace(/\\s+/g,'').trim().startsWith(${JSON.stringify(text)}));
    if (!el) return 'not-found';
    el.click();
    await new Promise(r=>setTimeout(r,450));
    return el.textContent.replace(/\\s+/g,' ').trim().slice(0, 24);
  })()`);
}

async function main() {
  const wsUrl = await waitForDevtools();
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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: [], metrics: [] };
  const capture = async (name, status) => {
    await moveAway();
    await sleep(200);
    await shot(name);
    const m = await metrics(name);
    report.shots.push({ name, status });
    report.metrics.push(m);
    console.log(`[item89] ${name}: ${status} · ${m.variants.length} computed text styles`);
  };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  await capture('desktop-1440-home', 'home');

  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  const todoNav = await clickTab('待办');
  await capture('desktop-1440-todo-table', todoNav);

  // 打开右侧详情侧边栏（对象页表格 + 侧边栏）
  const rowClick = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('[data-object-row] button')]
      .find(b => b.textContent.trim().length > 0 && !b.getAttribute('aria-label'));
    if (!btn) return 'no-row-button';
    btn.click();
    await new Promise(r=>setTimeout(r,700));
    return btn.textContent.trim().slice(0, 24);
  })()`);
  await capture('desktop-1440-todo-detail-sidebar', rowClick);

  await hoverSidebar();
  await clickTab('日历');
  await capture('desktop-1440-calendar', '日历');

  await hoverSidebar();
  await clickTab('检索');
  await capture('desktop-1440-search', '检索');

  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  const ideaNav = await clickTab('灵感');
  await capture('desktop-1440-idea', ideaNav);

  await hoverSidebar();
  const settingsNav = await clickTab('设置');
  await capture('desktop-1440-settings', settingsNav);

  // ── 手机 390×844（强制重新加载，避免继承 PC 视图状态）──────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await capture('mobile-390-home', 'home');

  await clickMobileTab('search');
  await capture('mobile-390-search', '检索');

  await clickMobileTab('calendar');
  await capture('mobile-390-calendar', '日历');

  await clickMobileTab('objects');
  await capture('mobile-390-objects', '对象总览');

  await clickStartsWith('待办', '[data-mobile-objects-overview] button');
  await capture('mobile-390-todo', '待办');

  await clickMobileTab('objects');
  await clickExact('设置', 'button, [role=tab], summary');
  await capture('mobile-390-settings', '设置');

  await clickMobileTab('objects');
  await clickStartsWith('灵感', '[data-mobile-objects-overview] button');
  await capture('mobile-390-idea', '灵感');

  // 关键 token 实测（手机断点）
  const fontCheck = await evaluate(`(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      meta: [root.getPropertyValue('--text-meta').trim(), root.getPropertyValue('--text-meta--line-height').trim()],
      body: [root.getPropertyValue('--text-body').trim(), root.getPropertyValue('--text-body--line-height').trim()],
      title: [root.getPropertyValue('--text-title').trim(), root.getPropertyValue('--text-title--line-height').trim()],
      strong: [root.getPropertyValue('--text-strong').trim(), root.getPropertyValue('--text-strong--line-height').trim()],
      reading: [root.getPropertyValue('--text-reading').trim(), root.getPropertyValue('--text-reading--line-height').trim()],
      display: [root.getPropertyValue('--text-display').trim(), root.getPropertyValue('--text-display--line-height').trim()],
      hero: [root.getPropertyValue('--text-hero').trim(), root.getPropertyValue('--text-hero--line-height').trim()],
      sgDisplay: [root.getPropertyValue('--sg-text-display').trim(), root.getPropertyValue('--sg-leading-display').trim()],
      fontReady: document.fonts.check('13px Inter'),
    };
  })()`);
  report.checks.push({ viewport: '390x844', ...fontCheck });
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item89] wrote metrics.json');
}

main()
  .then(() => { chrome.kill('SIGTERM'); process.exit(0); })
  .catch((err) => { console.error(err); chrome.kill('SIGTERM'); process.exit(1); });
