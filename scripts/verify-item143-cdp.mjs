/**
 * Item 143 验收实测（v3.0 阶段 6B：设置页桌面收口 + 样式/token 收口 + P1-1/P2-2/P2-4/陈旧清理）。
 *
 * 自包含：未传 `--base-url` 时脚本自行在**独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）**
 * 启动 `server.js`（需先 `pnpm build`），并调用 `scripts/seed-item112.mjs` 灌入隔离种子数据，
 * 绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 设置页桌面（1440×900）：默认 + 展开「高级」全部面板后，所有设置按钮实际高度 ∈ {28,32,34}；
 *     `.sg-settings-input` 14/24 · 高 34 · 聚焦 2px accent 50% 环；设置页输入统一 14；
 *     桌面节奏（区块 gap 20 / group & card gap 12 / 卡片 padding 12）；截图存档；
 *  B. P1-1：全仓 `dark:text-slate-950` 扫描（src/** 测试文件除外）为 0；深色设置主按钮白字；
 *  C. P2-3：死样式 `.sg-kbd` / 旧涟漪光扫 CSS 已删除 + 陈旧注释校准；
 *  D. P2-4（1024×640）：多视图标签条横向可滚 + 左右渐隐 + 标签最小宽 64（不裁单字）+「更多」菜单全量可达；
 *     新增视图面板左缘不压侧栏轨（≥ sidebar right）、高度 ≤80vh 内滚；工具栏字段面板左缘同样 clamp，
 *     字段配置 `max-h 80vh` + 矮视口（1024×360）内滚；
 *  E. 截图存档 docs/design/ui-item143-shots/ + metrics.json。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item143-cdp.mjs --out docs/design/ui-item143-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item143-shots'));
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
  const port = 3800 + Math.floor(Math.random() * 150);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item143-data-'));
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
  console.log(`[item143] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item143] baseUrl=${baseUrl}`);

const cdpPort = 9900 + Math.floor(Math.random() * 80);
const userDataDir = path.join(os.tmpdir(), `shiguang-item143-cdp-${Date.now()}`);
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
  await sleep(420);
};
const dismissToast = async () => {
  for (let i = 0; i < 4; i += 1) {
    const count = await evaluate(`(() => {
      for (const b of document.querySelectorAll('[data-toast-expand][aria-expanded="false"]')) b.click();
      return document.querySelectorAll('[data-toast]').length;
    })()`);
    if (count === 0) break;
    await sleep(180);
    await evaluate(`(() => {
      for (const b of document.querySelectorAll('[data-toast-dismiss]')) b.click();
      return true;
    })()`);
    await sleep(220);
  }
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 760, y: 560, button: 'none', buttons: 0 });
  await sleep(380);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item143=${tag}&t=${Date.now()}` });
  await sleep(2700);
  await dismissToast();
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(420);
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
    await new Promise(r => setTimeout(r, 800));
    return el.getAttribute('aria-label');
  })()`);
}

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  checks: {},
  settings: {},
  views: {},
  deadStyles: {},
  shots: [],
  consoleErrors: [],
};

const SETTINGS_BUTTONS = `(() => {
  const root = document.querySelector('[data-settings-root]');
  if (!root) return { found: false };
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const buttons = [...root.querySelectorAll('button')].filter(vis).map((b) => {
    const r = b.getBoundingClientRect();
    const cs = getComputedStyle(b);
    return {
      h: Math.round(r.height * 10) / 10,
      w: Math.round(r.width),
      text: (b.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 16),
      fontSize: cs.fontSize,
      primary: (b.className || '').toString().includes('bg-accent-solid'),
      group: b.closest('[data-advanced-group]')?.getAttribute('data-advanced-group') || 'main',
    };
  });
  const heights = [...new Set(buttons.map((b) => b.h))].sort((a, b) => a - b);
  const bad = buttons.filter((b) => ![28, 32, 34].includes(b.h));
  const inputs = [...root.querySelectorAll('input[type="text"], input[type="url"], input[type="number"], select, textarea')].filter(vis).map((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { tag: el.tagName, fontSize: cs.fontSize, lineHeight: cs.lineHeight, h: Math.round(r.height), cls: (el.className || '').toString().slice(0, 40) };
  });
  return {
    found: true,
    count: buttons.length,
    heights,
    bad,
    primarySample: buttons.find((b) => b.primary) || null,
    inputs,
  };
})()`;

const SETTINGS_LAYOUT = `(async () => {
  const root = document.querySelector('[data-settings-root]');
  if (!root) return { found: false };
  const cs = getComputedStyle(root);
  const rootGap = cs.rowGap || cs.gap;
  const groups = [...root.querySelectorAll('.sg-settings-group')];
  const groupGaps = [...new Set(groups.map((g) => getComputedStyle(g).rowGap || getComputedStyle(g).gap))];
  const cards = [...root.querySelectorAll('.sg-settings-card')];
  const cardGaps = [...new Set(cards.map((c) => getComputedStyle(c).rowGap || getComputedStyle(c).gap))];
  const cardPads = [...new Set(cards.map((c) => getComputedStyle(c).padding))];
  const rootStyle = getComputedStyle(document.documentElement);
  const inputs = [...root.querySelectorAll('.sg-settings-input')];
  const input = inputs.find((i) => !i.disabled) || inputs[0] || null;
  let inputInfo = null;
  if (input) {
    const cs2 = getComputedStyle(input);
    const probe = document.createElement('input');
    probe.className = 'sg-settings-input';
    probe.style.cssText = 'position:fixed;left:10px;top:10px;width:120px;height:34px;';
    document.body.appendChild(probe);
    probe.focus();
    await new Promise((r) => setTimeout(r, 240));
    const pcs = getComputedStyle(probe);
    const probeInfo = {
      active: document.activeElement === probe,
      boxShadow: pcs.boxShadow,
      fontSize: pcs.fontSize,
      lineHeight: pcs.lineHeight,
      outline: pcs.outlineStyle,
    };
    probe.blur();
    probe.remove();
    inputInfo = {
      fontSize: cs2.fontSize,
      lineHeight: cs2.lineHeight,
      h: Math.round(input.getBoundingClientRect().height),
      minHeight: cs2.minHeight,
      probeInfo,
    };
  }
  return {
    found: true,
    rootGap,
    groupGaps,
    cardGaps,
    cardPads,
    vars: {
      groupGap: rootStyle.getPropertyValue('--sg-settings-group-gap').trim(),
      cardGap: rootStyle.getPropertyValue('--sg-settings-card-gap').trim(),
      btnMinH: rootStyle.getPropertyValue('--sg-settings-btn-min-h').trim(),
    },
    input: inputInfo,
  };
})()`;

const VIEW_TABS_PROBE = `(() => {
  const sidebar = document.querySelector('aside, [data-progressive-sidebar], [data-sidebar-rail]');
  const sidebarRight = sidebar ? sidebar.getBoundingClientRect().right : 0;
  const root = document.querySelector('[data-dataview-tabs-wrap]');
  const scroll = document.querySelector('[data-dataview-tabs-scroll]');
  if (!root || !scroll) return { found: false };
  const tabs = [...document.querySelectorAll('[data-dataview-tab]')];
  const rects = tabs.map((t) => {
    const r = t.getBoundingClientRect();
    const span = t.querySelector('span');
    return {
      name: t.getAttribute('title') || (t.textContent || '').trim(),
      w: Math.round(r.width),
      left: Math.round(r.left),
      right: Math.round(r.right),
      visible: r.right > 0 && r.left < window.innerWidth,
      title: t.getAttribute('title') || '',
      textClipped: span ? span.scrollWidth > span.clientWidth + 1 : false,
      textLen: span ? (span.textContent || '').trim().length : 0,
    };
  });
  const cs = getComputedStyle(scroll);
  return {
    found: true,
    sidebarRight: Math.round(sidebarRight),
    count: tabs.length,
    scrollWidth: scroll.scrollWidth,
    clientWidth: scroll.clientWidth,
    scrollLeft: scroll.scrollLeft,
    overflowX: cs.overflowX,
    scrollable: scroll.scrollWidth > scroll.clientWidth + 1,
    minTabWidth: rects.length ? Math.min(...rects.map((r) => r.w)) : null,
    minVisibleTextLen: rects.length ? Math.min(...rects.map((r) => r.textLen)) : null,
    clippedNames: rects.filter((r) => r.w < 60).map((r) => r.name),
    fadeLeft: Boolean(document.querySelector('[data-dataview-tabs-fade="left"]')),
    fadeRight: Boolean(document.querySelector('[data-dataview-tabs-fade="right"]')),
    tabs: rects,
  };
})()`;

const PANEL_PROBE = (selector, panelWidth) => `(() => {
  const sidebar = document.querySelector('aside, [data-progressive-sidebar], [data-sidebar-rail]');
  const sidebarRight = sidebar ? sidebar.getBoundingClientRect().right : 0;
  const panel = document.querySelector(${JSON.stringify(selector)});
  if (!panel) return { found: false };
  const r = panel.getBoundingClientRect();
  const cs = getComputedStyle(panel);
  const inner = document.querySelector('[data-dataview-field-list]') || panel.querySelector('[data-dataview-field-config]');
  return {
    found: true,
    left: Math.round(r.left),
    right: Math.round(r.right),
    top: Math.round(r.top),
    width: Math.round(r.width),
    height: Math.round(r.height),
    viewportH: window.innerHeight,
    maxHeightPct: Math.round((r.height / window.innerHeight) * 100),
    sidebarRight: Math.round(sidebarRight),
    overflowY: cs.overflowY,
    scrollHeight: panel.scrollHeight,
    clientHeight: panel.clientHeight,
    innerScrollable: inner ? inner.scrollHeight > inner.clientHeight + 1 : null,
    innerClientHeight: inner ? inner.clientHeight : null,
    innerScrollHeight: inner ? inner.scrollHeight : null,
  };
})()`;

function scanDarkSlate() {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(rel);
        continue;
      }
      if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
      if (!/\.(ts|tsx|css)$/.test(entry.name)) continue;
      if (/dark:text-slate-950/.test(fs.readFileSync(path.join(root, rel), 'utf8'))) offenders.push(rel);
    }
  };
  walk('src');
  return offenders;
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

  // ── A. 设置页桌面（1440×900） ──
  await setViewport(1440, 900, false);
  await load('pc-light');
  await hoverSidebar();
  await clickTab('设置');
  await sleep(700);
  await dismissToast();
  await sleep(500);
  await dismissToast();
  await sleep(200);
  await dismissToast();

  report.settings.defaultButtons = await evaluate(SETTINGS_BUTTONS);
  report.settings.layout = await evaluate(SETTINGS_LAYOUT);
  await shot('pc-1440-light-settings');
  report.shots.push({ name: 'pc-1440-light-settings', note: 'PC 浅色 · 设置页桌面（按钮 28/34 · 输入 14/34 + 焦点环 · 节奏 20/12）' });

  // 展开「高级」与全部子分组，测量高级面板按钮/输入归一
  report.settings.expand = await evaluate(`(async () => {
    const adv = document.querySelector('[data-settings-advanced]');
    if (adv) adv.open = true;
    await new Promise((r) => setTimeout(r, 180));
    for (const d of document.querySelectorAll('[data-advanced-group]')) d.open = true;
    await new Promise((r) => setTimeout(r, 420));
    return { adv: Boolean(adv), groups: document.querySelectorAll('[data-advanced-group]').length };
  })()`);
  report.settings.advancedButtons = await evaluate(SETTINGS_BUTTONS);
  await evaluate(`(() => { const el = document.querySelector('[data-advanced-group="search"]'); if (el) el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); return true; })()`);
  await sleep(320);
  await shot('pc-1440-light-settings-advanced');
  report.shots.push({ name: 'pc-1440-light-settings-advanced', note: 'PC 浅色 · 设置页高级区（按钮/输入统一到 28·34 / 14·34）' });

  // 深色设置页主操作（P1-1 on-primary 白字）
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('pc-dark');
  await hoverSidebar();
  await clickTab('设置');
  await sleep(650);
  await dismissToast();
  report.settings.darkPrimary = await evaluate(`(() => {
    const btn = document.querySelector('[data-settings-root] button.bg-accent-solid');
    if (!btn) return { found: false };
    const cs = getComputedStyle(btn);
    return { found: true, color: cs.color, background: cs.backgroundColor, height: Math.round(btn.getBoundingClientRect().height), fontSize: cs.fontSize };
  })()`);
  await shot('pc-1440-dark-settings');
  report.shots.push({ name: 'pc-1440-dark-settings', note: 'PC 深色 · 设置页（主操作白字 34/14）' });
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);

  // ── B. P1-1 / C. P2-3 源码检查 ──
  report.darkSlateOffenders = scanDarkSlate();
  const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  report.deadStyles = {
    sgKbd: /\.sg-kbd\s*\{/.test(css),
    leadingKbd: /--sg-leading-kbd/.test(css),
    oldRipple: /sg-wake-ripple|sg-water-ring|sg-wake-sweep|sg-ripple-exit/.test(css),
    staleMarkdownComment: /表头 12\/600 高 38 左右 13/.test(css),
    spacingComment: /间距：--sg-space-\*（4 \/ 8 \/ 12 \/ 16 \/ 20 \/ 24 \/ 32 \+ 半档 6）/.test(css),
  };

  // ── D. 1024×640 视图标签溢出 / popover clamp / 字段配置 80vh ──
  await setViewport(1024, 640, false);
  await load('rt-1024');
  await hoverSidebar();
  const nav = await clickTab('待办');
  if (nav === 'no-tab') {
    // 折叠侧栏：点开「对象」分区后再选待办。
    await evaluate(`(async () => {
      const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
      const el = [...document.querySelectorAll('aside button, aside [role="button"]')].find(e => norm(e.textContent || e.getAttribute('aria-label')) === '对象');
      if (el) el.click();
      await new Promise(r => setTimeout(r, 500));
      return Boolean(el);
    })()`);
    await hoverSidebar();
    await clickTab('待办');
  }
  await sleep(750);
  await moveAway();
  await dismissToast();

  // 逐个创建 7 个自定义视图，制造标签溢出
  const created = [];
  for (let i = 1; i <= 7; i += 1) {
    const name = `验收视图${i}`;
    const res = await evaluate(`(async () => {
      const add = document.querySelector('[data-dataview-tab-add]');
      if (!add) return { ok: false, reason: 'no add btn' };
      add.click();
      await new Promise((r) => setTimeout(r, 180));
      const input = document.querySelector('[data-create-view-name]');
      const submit = document.querySelector('[data-create-view-submit]');
      if (!input || !submit) return { ok: false, reason: 'no create panel' };
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(name)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
      submit.click();
      await new Promise((r) => setTimeout(r, 320));
      return { ok: true, tabs: document.querySelectorAll('[data-dataview-tab]').length };
    })()`);
    created.push({ name, ...res });
  }
  report.views.created = created;
  await sleep(420);
  report.views.tabs = await evaluate(VIEW_TABS_PROBE);
  await shot('pc-1024x640-view-tabs');
  report.shots.push({ name: 'pc-1024x640-view-tabs', note: 'PC 1024×640 · 多视图标签条（横滚 + 渐隐 + 最小宽 64）' });

  // 更多菜单：全量可达，选中最后一个隐藏视图
  report.views.moreMenu = await evaluate(`(async () => {
    const more = document.querySelector('[data-dataview-tabs-more]');
    if (!more) return { found: false };
    more.click();
    await new Promise((r) => setTimeout(r, 240));
    const menu = document.querySelector('[data-dataview-views-menu]');
    const items = [...document.querySelectorAll('[data-views-menu-item]')];
    const rect = menu ? menu.getBoundingClientRect() : null;
    const res = {
      found: Boolean(menu),
      itemCount: items.length,
      tabCount: document.querySelectorAll('[data-dataview-tab]').length,
      menuLeft: rect ? Math.round(rect.left) : null,
      menuRight: rect ? Math.round(rect.right) : null,
      pick: null,
      activeAfter: null,
    };
    const target = items[items.length - 1];
    if (target) {
      const name = target.textContent || '';
      target.click();
      await new Promise((r) => setTimeout(r, 420));
      const active = document.querySelector('[data-dataview-tab][aria-selected="true"]');
      res.pick = name.replace(/\\s+/g, ' ').trim().slice(0, 20);
      res.activeAfter = active ? active.getAttribute('title') : null;
    }
    return res;
  })()`);

  // 新增视图面板（1024×640）：左缘 clamp 不压导航轨 + 高度 ≤80vh 内滚
  report.views.createPanel = await evaluate(`(async () => {
    document.querySelector('[data-dataview-tab-add]')?.click();
    await new Promise((r) => setTimeout(r, 300));
    return true;
  })()`);
  report.views.createPanel = await evaluate(PANEL_PROBE('[data-dataview-create-panel]', 300));
  await shot('pc-1024x640-create-panel');
  report.shots.push({ name: 'pc-1024x640-create-panel', note: 'PC 1024×640 · 新增视图面板（左缘 clamp 内容区 · 80vh 内滚）' });
  await evaluate(`(async () => { document.querySelector('[data-dataview-tab-add]')?.click(); await new Promise(r => setTimeout(r, 200)); return true; })()`);

  // 字段配置面板（工具栏）：左缘 clamp + 80vh 内滚；再切 1024×360 验证矮视口内滚
  report.views.fieldPanel = await evaluate(`(async () => {
    document.querySelector('[data-dataview-toolbar-btn="fields"]')?.click();
    await new Promise((r) => setTimeout(r, 320));
    return true;
  })()`);
  report.views.fieldPanelNormal = await evaluate(PANEL_PROBE('[data-dataview-panel]', 300));
  report.views.fieldConfigInnerNormal = await evaluate(`(() => {
    const root = document.querySelector('[data-dataview-field-config]');
    const list = document.querySelector('[data-dataview-field-list]');
    if (!root || !list) return null;
    return {
      rootMaxHeight: getComputedStyle(root).maxHeight,
      rootHeight: Math.round(root.getBoundingClientRect().height),
      listClientHeight: list.clientHeight,
      listScrollHeight: list.scrollHeight,
      listOverflowY: getComputedStyle(list).overflowY,
      rows: list.querySelectorAll('[data-field-config-row]').length,
    };
  })()`);
  await shot('pc-1024x640-field-config');
  report.shots.push({ name: 'pc-1024x640-field-config', note: 'PC 1024×640 · 字段配置面板（左缘 clamp · max-h 80vh）' });

  await setViewport(1024, 360, false);
  await sleep(360);
  report.views.fieldPanelShort = await evaluate(PANEL_PROBE('[data-dataview-panel]', 300));
  report.views.fieldConfigInnerShort = await evaluate(`(() => {
    const root = document.querySelector('[data-dataview-field-config]');
    const list = document.querySelector('[data-dataview-field-list]');
    if (!root || !list) return null;
    return {
      rootHeight: Math.round(root.getBoundingClientRect().height),
      rootMaxHeight: getComputedStyle(root).maxHeight,
      listClientHeight: list.clientHeight,
      listScrollHeight: list.scrollHeight,
      listScrollable: list.scrollHeight > list.clientHeight + 1,
      listOverflowY: getComputedStyle(list).overflowY,
    };
  })()`);
  await shot('pc-1024x360-field-config-scroll');
  report.shots.push({ name: 'pc-1024x360-field-config-scroll', note: 'PC 1024×360 · 字段配置面板（矮视口 ≤80vh + 列表内滚）' });
  await setViewport(1024, 640, false);

  // ── 汇总检查 ──
  const allBtn = [...(report.settings.defaultButtons?.bad || []), ...(report.settings.advancedButtons?.bad || [])];
  const allHeights = [
    ...(report.settings.defaultButtons?.heights || []),
    ...(report.settings.advancedButtons?.heights || []),
  ];
  const tabsInfo = report.views.tabs || {};
  const createPanel = report.views.createPanel || {};
  const fieldPanel = report.views.fieldPanelNormal || {};
  const fieldShort = report.views.fieldPanelShort || {};
  const innerShort = report.views.fieldConfigInnerShort || {};
  const layout = report.settings.layout || {};
  const darkPrimary = report.settings.darkPrimary || {};
  const checks = {
    settingsButtonsAllInSet: allBtn.length === 0 && allHeights.every((h) => [28, 32, 34].includes(h)),
    settingsPrimary34: (report.settings.defaultButtons?.primarySample?.h === 34) && report.settings.defaultButtons?.primarySample?.fontSize === '14px',
    settingsInput14Ring:
      layout.input?.fontSize === '14px' &&
      layout.input?.lineHeight === '24px' &&
      layout.input?.h === 34 &&
      layout.input?.probeInfo?.active === true &&
      /2px/.test(layout.input?.probeInfo?.boxShadow || ''),
    settingsInputsNormalized14:
      (report.settings.advancedButtons?.inputs || []).length > 0 &&
      (report.settings.advancedButtons?.inputs || []).every((i) => i.fontSize === '14px'),
    settingsSpacing: layout.rootGap === '20px' && layout.groupGaps?.includes('12px') && layout.cardGaps?.includes('12px') && layout.cardPads?.includes('12px'),
    darkSlateZero: report.darkSlateOffenders.length === 0,
    darkPrimaryWhite: darkPrimary.found && darkPrimary.color === 'rgb(255, 255, 255)' && darkPrimary.height === 34,
    deadStylesRemoved:
      !report.deadStyles.sgKbd &&
      !report.deadStyles.leadingKbd &&
      !report.deadStyles.oldRipple &&
      !report.deadStyles.staleMarkdownComment &&
      report.deadStyles.spacingComment,
    viewTabsScrollable: tabsInfo.found && tabsInfo.scrollable && tabsInfo.overflowX === 'auto',
    viewTabsNoSingleCharClip: tabsInfo.found && tabsInfo.minTabWidth >= 64 && tabsInfo.minVisibleTextLen >= 2 && (tabsInfo.clippedNames || []).length === 0,
    viewTabsFadeVisible: tabsInfo.found && tabsInfo.fadeRight === true,
    viewTabsMoreMenuReachable: report.views.moreMenu?.found && report.views.moreMenu.itemCount === report.views.moreMenu.tabCount && Boolean(report.views.moreMenu.activeAfter),
    createPanelClamped: createPanel.found && createPanel.left >= createPanel.sidebarRight - 0.5 && createPanel.right <= 1024 - 8,
    createPanelHeight80vh: createPanel.found && createPanel.height <= createPanel.viewportH * 0.8 + 1,
    fieldPanelClamped: fieldPanel.found && fieldPanel.left >= fieldPanel.sidebarRight - 0.5 && fieldPanel.right <= 1024 - 8,
    fieldConfig80vh: Boolean(report.views.fieldConfigInnerNormal) && report.views.fieldConfigInnerNormal.rootHeight <= 640 * 0.8 + 1,
    fieldConfigShortScrollable:
      fieldShort.found &&
      fieldShort.height <= 360 * 0.8 + 1 &&
      Boolean(innerShort.listScrollable) &&
      innerShort.listOverflowY === 'auto',
  };
  report.checks = checks;
  report.summary = {
    settingsButtonHeights: [...new Set(allHeights)].sort((a, b) => a - b),
    settingsButtonCount: Math.max(report.settings.defaultButtons?.count || 0, report.settings.advancedButtons?.count || 0),
    settingsBadButtons: allBtn,
    darkSlateOffenders: report.darkSlateOffenders,
    tabCount: tabsInfo.count,
    minTabWidth: tabsInfo.minTabWidth,
    scrollWidth: tabsInfo.scrollWidth,
    clientWidth: tabsInfo.clientWidth,
    createPanelLeft: createPanel.left,
    sidebarRight: createPanel.sidebarRight,
    createPanelHeight: createPanel.height,
    fieldPanelHeight: fieldPanel.height,
    fieldPanelShortHeight: fieldShort.height,
    fieldListShort: innerShort,
  };
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item143] metrics → ${path.join(outDir, 'metrics.json')}`);
  for (const [k, v] of Object.entries(checks)) console.log(`[item143] ${v ? 'PASS' : 'FAIL'} ${k}`);
  console.log(`[item143] console errors: ${report.consoleErrors.length}`);
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  ws.close();
  chrome.kill();
  if (serverProc) serverProc.kill();
  if (failed.length > 0) {
    console.error(`[item143] FAILED checks: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log('[item143] ALL CHECKS PASSED');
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
