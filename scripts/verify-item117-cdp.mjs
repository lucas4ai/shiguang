/**
 * Item 117 实测（docs/design/design.md v1.1 落库 + 全局 token / 基础层 · 无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3272 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录副本> node server.js
 *   node scripts/verify-item117-cdp.mjs --base-url http://127.0.0.1:3272 --out docs/design/ui-item117-shots
 *
 * 采集：字体栈（--font-sans / document.fonts.check('13px Inter')）、正文档位（13/22）、
 * 元信息（11/16）、表头（12/17 600）、title/section/display/hero、字距 0、
 * 浅/深主题语义色（--sg-canvas / surface / ink / muted / accent）与 AA 对比度、
 * Markdown（.markdown-body doc-title / h1-h4 / 行内 code / 表格）、手机输入控件 16/24 平台例外。
 * 输出：docs/design/ui-item117-shots/（PC 1440×900 + 手机 390×844 + 深色主题 截图与 metrics.json）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3272');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item117-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9540 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item117-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item117=${tag}&t=${Date.now()}` });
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
    if (!el) return { ok: false, available: [...document.querySelectorAll('[data-mobile-object-type]')].map(b => b.getAttribute('data-mobile-object-type')) };
    el.click();
    await new Promise(r => setTimeout(r, 750));
    return { ok: true, id: el.getAttribute('data-mobile-object-type'), label: el.textContent.trim().slice(0, 20) };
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
    return { opened: true, rows: rows.length, text: target.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40) };
  })()`);
}
async function closeDrawer(kind) {
  return evaluate(`(async () => {
    const root = document.querySelector(${JSON.stringify(kind === 'sheet' ? '[data-object-detail-sheet]' : '[data-object-detail-drawer]')});
    const btn = root?.querySelector('[data-detail-close]') || root?.querySelector('[data-detail-close="true"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 480));
    return true;
  })()`);
}

/** 通用排版 / 颜色探针（任意页面都可跑）。 */
const PROBE = `(() => {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  const body = getComputedStyle(document.body);
  const pick = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const c = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      sel,
      sample: (el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 26),
      fontFamily: c.fontFamily.split(',')[0],
      fontSize: c.fontSize,
      lineHeight: c.lineHeight,
      fontWeight: c.fontWeight,
      letterSpacing: c.letterSpacing,
      color: c.color,
      background: c.backgroundColor,
      visible: r.width > 0 && r.height > 0,
    };
  };
  return {
    tokens: {
      fontSans: v('--font-sans'),
      fontMono: v('--font-mono'),
      fs13: v('--fs-13'),
      fs20: v('--fs-20'),
      textMeta: v('--text-meta'),
      leadingMeta: v('--text-meta--line-height'),
      textLabel: v('--text-label'),
      leadingLabel: v('--text-label--line-height'),
      textBody: v('--text-body'),
      leadingBody: v('--text-body--line-height'),
      textTitle: v('--text-title'),
      leadingTitle: v('--text-title--line-height'),
      textSection: v('--text-section'),
      textDisplay: v('--text-display'),
      leadingDisplay: v('--text-display--line-height'),
      textHero: v('--text-hero'),
      leadingHero: v('--text-hero--line-height'),
      controlMd: v('--control-height-md'),
      controlLg: v('--control-height-lg'),
      tableHeaderHeight: v('--table-header-height'),
      tableHeaderPx: v('--table-header-px'),
      tableRowHeight: v('--table-row-height'),
      canvas: v('--sg-canvas'),
      surface: v('--sg-surface'),
      surfaceRaised: v('--sg-surface-raised'),
      ink: v('--sg-ink'),
      inkSecondary: v('--sg-ink-secondary'),
      inkMuted: v('--sg-ink-muted'),
      accent: v('--sg-accent'),
      danger: v('--sg-status-danger'),
      trackingTight: v('--tracking-tight'),
    },
    body: {
      fontFamily: body.fontFamily,
      fontSize: body.fontSize,
      lineHeight: body.lineHeight,
      color: body.color,
      background: body.backgroundColor,
    },
    interLoaded: typeof document.fonts?.check === 'function' ? document.fonts.check('13px Inter') : null,
    dark: document.documentElement.classList.contains('dark'),
    probes: {
      meta: pick('.sg-meta, [class*="text-meta"]'),
      label: pick('[class*="text-label"]'),
      body: pick('[class*="text-body"]'),
      title: pick('[class*="text-title"]'),
      section: pick('[class*="text-section"]'),
      display: pick('[class*="text-display"]'),
      hero: pick('[class*="text-hero"]'),
      docTitle: pick('.doc-title, #workspace-title'),
      markdownBody: pick('.markdown-body'),
      markdownP: pick('.markdown-body p'),
      markdownH1: pick('.markdown-body h1'),
      markdownH2: pick('.markdown-body h2'),
      markdownH3: pick('.markdown-body h3'),
      markdownCode: pick('.markdown-body p code'),
      markdownMeta: pick('.markdown-body .meta'),
      markdownPre: pick('.markdown-body pre code'),
      markdownTh: pick('.markdown-body thead th'),
      markdownTd: pick('.markdown-body tbody td'),
      objTh: pick('[data-object-table] thead th'),
      objTd: pick('[data-object-table] tbody td'),
      input: pick('input:not([type=checkbox]):not([type=radio]):not([type=hidden])'),
      textarea: pick('textarea'),
      brand: pick('button[aria-label="回到记录页"] span'),
      largeTitle: pick('.sg-large-title'),
      sidebarTab: pick('[data-sidebar-nav] button, nav [role=tab]'),
      mobileTabLabel: pick('[data-mobile-tabbar] button > span:last-child'),
    },
  };
})()`;

async function collectNoMove(name, note, report) {
  await sleep(160);
  await shot(name);
  let metrics = null;
  try {
    metrics = await evaluate(PROBE);
  } catch (err) {
    metrics = { error: String(err?.message ?? err) };
  }
  report.pages[name] = { note, metrics };
  report.shots.push({ name, note });
  console.log(`[item117] shot ${name} — ${note}`);
}

async function collect(name, note, report) {
  await moveAway();
  await sleep(140);
  await shot(name);
  let metrics = null;
  try {
    metrics = await evaluate(PROBE);
  } catch (err) {
    metrics = { error: String(err?.message ?? err) };
  }
  report.pages[name] = { note, metrics };
  report.shots.push({ name, note });
  console.log(`[item117] shot ${name} — ${note}`);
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

  // ── PC 1440×900 浅色 ──────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('pc-light');
  await dismissToast();
  await gotoCapturePc();
  await hoverSidebar();
  await collect('pc-1440-light-capture', 'PC 浅色 · 记录页（composer 输入 16/24 平台例外）', report);

  await hoverSidebar();
  report.navTodo = await clickTab('待办');
  await sleep(400);
  await collect('pc-1440-light-todo-table', 'PC 浅色 · 待办表格（表头 12/17 600 · 单元格 13/22）', report);
  // 看板视图
  await evaluate(`(async () => {
    const btns = [...document.querySelectorAll('button,[role=tab]')];
    const el = btns.find(b => (b.getAttribute('aria-label') || b.textContent || '').replace(/\\s+/g, '') === '看板');
    el?.click();
    await new Promise(r => setTimeout(r, 650));
    return !!el;
  })()`);
  await collect('pc-1440-light-todo-board', 'PC 浅色 · 看板（卡片标题 14/21）', report);

  // 待办详情抽屉（先切回表格视图，确保行可点）
  await hoverSidebar();
  await clickTab('待办');
  await sleep(300);
  await evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const el = [...document.querySelectorAll('button,[role=tab]')].find(b => norm(b.getAttribute('aria-label') || b.textContent) === '表格');
    el?.click();
    await new Promise(r => setTimeout(r, 620));
    return !!el;
  })()`);
  await sleep(250);
  await openRow('待办');
  report.drawer = await evaluate(`(() => {
    const d = document.querySelector('[data-object-detail-drawer]');
    if (!d) return { open: false };
    const title = d.querySelector('.sg-detail-panel__title');
    const meta = d.querySelector('.sg-detail-panel__meta, .sg-detail-prop__label');
    const tc = title ? getComputedStyle(title) : null;
    const mc = meta ? getComputedStyle(meta) : null;
    return {
      open: true,
      title: title ? { text: title.textContent.trim().slice(0, 20), fontSize: tc.fontSize, lineHeight: tc.lineHeight, fontWeight: tc.fontWeight, letterSpacing: tc.letterSpacing } : null,
      meta: meta ? { fontSize: mc.fontSize, lineHeight: mc.lineHeight } : null,
      width: Math.round(d.getBoundingClientRect().width),
    };
  })()`);
  await collect('pc-1440-light-detail-drawer', 'PC 浅色 · 待办详情抽屉（标题 16/24 600 · 属性标签 12/17）', report);
  await closeDrawer('drawer');

  // 笔记 + Markdown
  await hoverSidebar();
  report.navNote = await clickTab('笔记');
  await sleep(450);
  await collect('pc-1440-light-note-list', 'PC 浅色 · 笔记列表', report);
  await openRow('Markdown 规范样张');
  await sleep(350);
  await collect('pc-1440-light-note-markdown', 'PC 浅色 · 笔记详情 + Markdown（doc title 18/24 · 正文 13/22 · h1 16 / h2 15 / h3 14）', report);

  // 日历
  await hoverSidebar();
  report.navCalendar = await clickTab('日历');
  await sleep(650);
  await collect('pc-1440-light-calendar', 'PC 浅色 · 日历（tabular-nums + 同一字体栈）', report);

  // 设置（含深色切换）
  await hoverSidebar();
  report.navSettings = await clickTab('设置');
  await sleep(600);
  await hoverSidebar();
  await collect('pc-1440-light-settings', 'PC 浅色 · 设置（大页主标题 20/28 · 分组标题 12/17 600）', report);

  // 待确认
  await hoverSidebar();
  report.navPending = await clickTab('待确认');
  await sleep(600);
  await hoverSidebar();
  await collect('pc-1440-light-pending', 'PC 浅色 · 待确认', report);

  // 侧边栏展开态（品牌字标 15/22 700）
  await hoverSidebar();
  await collectNoMove('pc-1440-light-sidebar', 'PC 浅色 · 侧边栏展开（品牌字标 15/22 700 · 导航项）', report);
  await moveAway();

  // ── PC 深色主题 ───────────────────────────────────────────────
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('pc-dark');
  await sleep(400);
  await gotoCapturePc();
  await hoverSidebar();
  await collect('pc-1440-dark-capture', 'PC 深色 · 记录页（bg #111111 / surface #191919 / ink #E8E8E8 / muted #8A8A8A）', report);
  await hoverSidebar();
  await clickTab('待办');
  await sleep(420);
  await collect('pc-1440-dark-todo-table', 'PC 深色 · 待办表格（AA 对比度）', report);
  await hoverSidebar();
  await clickTab('笔记');
  await sleep(420);
  await openRow('Markdown 规范样张');
  await sleep(320);
  await collect('pc-1440-dark-note-markdown', 'PC 深色 · 笔记 + Markdown（深色 code/pre surface-raised #222222）', report);

  // ── 手机 390×844 ──────────────────────────────────────────────
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
  await setViewport(390, 844, true);
  await load('mobile-light');
  await dismissToast();
  await clickMobileTab('capture');
  await sleep(350);
  await dismissToast();
  await collect('mobile-390-light-capture', '手机 390 浅色 · 记录页（输入控件 16/24 平台例外，其余同规范）', report);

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
  await collect('mobile-390-light-todo', '手机 390 浅色 · 待办列表（卡片行）', report);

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
  await sleep(300);
  await openRow('Markdown 规范样张');
  await sleep(400);
  await collect('mobile-390-light-note', '手机 390 浅色 · 笔记 + Markdown（正文 13/22 · doc title 18/24）', report);

  await clickMobileTab('calendar');
  await sleep(700);
  await collect('mobile-390-light-calendar', '手机 390 浅色 · 日历', report);

  // 手机设置（记录页右上角/侧栏入口：直接走抽屉菜单里的设置入口）
  await evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=objects]');
    b?.click();
    await new Promise(r => setTimeout(r, 550));
    const el = [...document.querySelectorAll('[data-mobile-object-type]')].find(e => e.getAttribute('data-mobile-object-type') === 'settings')
      || [...document.querySelectorAll('button')].find(e => (e.textContent || '').replace(/\\s+/g, '') === '设置');
    el?.click();
    await new Promise(r => setTimeout(r, 700));
    return !!el;
  })()`);
  await sleep(400);
  await collect('mobile-390-light-settings', '手机 390 浅色 · 设置（大页主标题 20/28）', report);

  // 手机深色
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('mobile-dark');
  await dismissToast();
  await clickMobileTab('capture');
  await sleep(350);
  await dismissToast();
  await collect('mobile-390-dark-capture', '手机 390 深色 · 记录页', report);
  report.mobileDarkTodo = await evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=objects]');
    b?.click();
    await new Promise(r => setTimeout(r, 550));
    const el = document.querySelector('[data-mobile-object-type=todo]');
    el?.click();
    await new Promise(r => setTimeout(r, 700));
    return !!el;
  })()`);
  await collect('mobile-390-dark-todo', '手机 390 深色 · 待办列表', report);

  // 恢复浅色，避免污染后续
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item117] metrics written → ${path.join(outDir, 'metrics.json')}`);
  console.log(`[item117] console errors: ${report.consoleErrors.length}`);
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
