/**
 * Item 140 验收实测（shiguang v3.0 阶段 4 · 右侧栏统一 + 字段拖拽 + <1280 覆盖层 + 表格可读性）。
 *
 * 自包含：未传 `--base-url` 时脚本自行在**独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）**
 * 启动 `server.js`（需先 `pnpm build`），调用 `scripts/seed-item112.mjs` + `scripts/seed-item140.mjs`
 * 灌入隔离种子（8 类对象 + 笔记），绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖（design.md §23 / §11 / §31 P0-2 + P1-5）：
 *  A. 1440×900 默认 400 抽屉：9 类对象（待办/日程/账单/联系人/自定义书单/任务/灵感/媒体/笔记）
 *     `label.boxW === 76`、`row.minHeight === '32px'`、label 12/17/500、value 14/24、
 *     无 stack 行、无 54/56 行、无混排（label 恒在值左侧）、`propCount > 0`、字段行拖拽手柄存在；
 *  B. 拖到 ≥520（560）：两列并排（`.sg-detail-field-list` 2 列 + 长字段 `data-field-span=2` 整行跨越），
 *     两列仍 label 左置 76；复位 400 回落单列；
 *  C. 字段拖拽：实时 2px DropIndicator 横线 → 松手写 `shiguang_field_order_v1[urn]` →
 *     reload 保持 → 分组标题右侧「恢复默认顺序」清除持久化并回退 → 键盘 Space/↓/Enter 改序 + aria-live；
 *  D. 1024×640 打开待办抽屉：抽屉为覆盖层（主区宽度不变 = 960 可用）、带 14% 遮罩、
 *     表头无「单字 + 省略号」、主信息列 ≥8 字、无横向溢出、composer chips 不被裁；Esc 可关闭；
 *  E. 1280×720：抽屉让位（主区收缩 400），字段行仍 label 76 / 行 32；
 *  F. 手机 390×844 Sheet：label 68 / 行 40（§23.4 手机）；
 *  G. 截图 + metrics → docs/design/ui-item140-shots/。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item140-cdp.mjs --out docs/design/ui-item140-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item140-shots'));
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
  const port = 3400 + Math.floor(Math.random() * 300);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item140-data-'));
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
  for (const seed of ['scripts/seed-item112.mjs', 'scripts/seed-item140.mjs']) {
    const res = spawnSync(process.execPath, [seed, '--base-url', baseUrl], {
      cwd: root,
      encoding: 'utf8',
    });
    if (res.status !== 0) {
      console.error(res.stdout, res.stderr);
      throw new Error(`${seed} failed`);
    }
    console.log(res.stdout.trim());
  }
  console.log(`[item140] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item140] baseUrl=${baseUrl}`);

const cdpPort = 9900 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item140-cdp-${Date.now()}`);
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
  evaluate(
    `(() => { document.querySelectorAll('button[aria-label="关闭提示"]').forEach(b => b.click()); return true; })()`
  );
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item140=${tag}&t=${Date.now()}` });
  await sleep(2800);
  await dismissToast();
  await sleep(150);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(420);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1000, y: 4, button: 'none', buttons: 0 });
  await sleep(240);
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
    await new Promise(r => setTimeout(r, 820));
    return el.getAttribute('aria-label');
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 820));
    return b.textContent.trim().slice(0, 24);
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
    await new Promise(r => setTimeout(r, 1050));
    return { opened: true, rows: rows.length, text: (target.textContent || '').trim().slice(0, 40) };
  })()`);
}
async function closeDrawer() {
  return evaluate(`(async () => {
    const root = document.querySelector('[data-object-detail-drawer]') || document.querySelector('[data-object-detail-sheet]');
    const btn = root?.querySelector('[data-detail-close]') || root?.querySelector('button[aria-label="关闭"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 520));
    return true;
  })()`);
}
async function closeCalendarPanel() {
  return evaluate(`(async () => {
    document.querySelector('[data-calendar-detail-close]')?.click();
    await new Promise(r => setTimeout(r, 560));
    return true;
  })()`);
}

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  checks: {},
  drawers: {},
  twoCol: {},
  drag: {},
  overlay1024: {},
  letWay1280: {},
  mobileSheet: {},
  shots: [],
  consoleErrors: [],
};

/** 抽屉 / Sheet / 日历右栏二级详情字段行统一探针（§23.4 / §23.5）。 */
const FIELD_PROBE = `(rootSelector) => {
  const root = document.querySelector(rootSelector);
  if (!root) return { found: false };
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const props = [...root.querySelectorAll('.sg-detail-prop')].filter(vis);
  const rows = props.map((p) => {
    const label = p.querySelector('.sg-detail-prop__label');
    const value = p.querySelector('.sg-detail-prop__value');
    const lr = label ? label.getBoundingClientRect() : null;
    const vr = value ? value.getBoundingClientRect() : null;
    const cs = getComputedStyle(p);
    const lcs = label ? getComputedStyle(label) : null;
    const vcs = value ? getComputedStyle(value) : null;
    return {
      key: p.closest('[data-field-key]')?.getAttribute('data-field-key') ?? null,
      labelW: lr ? Math.round(lr.width) : null,
      labelLeftOfValue: lr && vr ? lr.right <= vr.left + 2 : false,
      labelTopDelta: lr && vr ? Math.round(vr.top - lr.top) : null,
      minH: cs.minHeight,
      height: Math.round(p.getBoundingClientRect().height),
      labelFont: lcs ? lcs.fontSize + '/' + lcs.lineHeight + '/' + lcs.fontWeight : null,
      valueFont: vcs ? vcs.fontSize + '/' + vcs.lineHeight : null,
    };
  });
  const fieldRows = [...root.querySelectorAll('[data-detail-field-row]')].filter(vis);
  const handles = [...root.querySelectorAll('[data-detail-field-row] [data-drag-handle]')].filter(vis);
  const headReset = root.querySelector('.sg-detail-section__head [data-detail-field-reset]');
  const listReset = root.querySelector('.sg-detail-field-list [data-detail-field-reset]');
  const scrollProbe = [...root.querySelectorAll('.sg-detail-panel, [data-detail-scroll]')].filter(vis);
  return {
    found: true,
    propCount: props.length,
    fieldRowCount: fieldRows.length,
    rowKeys: fieldRows.map((r) => r.getAttribute('data-field-key')),
    handleCount: handles.length,
    stackRows: root.querySelectorAll('.sg-detail-prop--stack').length,
    labelWidths: [...new Set(rows.map((r) => r.labelW))],
    labelFonts: [...new Set(rows.map((r) => r.labelFont))],
    valueFonts: [...new Set(rows.map((r) => r.valueFont))],
    minHeights: [...new Set(rows.map((r) => r.minH))],
    rowHeights54or56: rows.filter((r) => r.height === 54 || r.height === 56).length,
    maxHeight: rows.length ? Math.max(...rows.map((r) => r.height)) : 0,
    labelAboveValueCount: rows.filter((r) => r.labelTopDelta !== null && r.labelTopDelta > 12).length,
    labelNotLeftCount: rows.filter((r) => !r.labelLeftOfValue).length,
    resetInSectionHead: Boolean(headReset),
    resetInList: Boolean(listReset),
    resetVisible: Boolean(root.querySelector('[data-detail-field-reset]')),
    overflowX: scrollProbe.some((el) => el.scrollWidth > el.clientWidth + 1),
    rootRect: (() => { const r = root.getBoundingClientRect(); return { x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height) }; })(),
    fieldListCols: (() => { const l = root.querySelector('.sg-detail-field-list'); return l ? getComputedStyle(l).gridTemplateColumns : null; })(),
  };
}`;

const SHELL_PROBE = `(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
  const main = document.querySelector('.sg-app-main');
  const mainCs = main ? getComputedStyle(main) : null;
  const padRight = mainCs ? parseFloat(mainCs.paddingRight) || 0 : 0;
  const drawer = document.querySelector('[data-object-detail-drawer]');
  const panel = document.querySelector('.sg-detail-drawer-panel');
  const backdrop = document.querySelector('.sg-detail-drawer-backdrop');
  const sheet = document.querySelector('[data-object-detail-sheet]');
  const cs = backdrop ? getComputedStyle(backdrop) : null;
  const mainRect = rect(main);
  return {
    main: mainRect ? { ...mainRect, padRight, contentW: Math.round(mainRect.w - padRight) } : null,
    drawer: rect(drawer),
    panel: rect(panel),
    sheet: rect(sheet),
    backdrop: backdrop ? { rect: rect(backdrop), display: cs.display, background: cs.backgroundColor } : null,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    docOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    twoColAttr: panel ? panel.getAttribute('data-detail-panel-two-col') : null,
    narrowAttr: panel ? panel.getAttribute('data-detail-panel-narrow') : null,
    panelWidth: panel ? Math.round(panel.getBoundingClientRect().width) : null,
  };
})()`;

const TABLE_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const ths = [...document.querySelectorAll('main table thead th')].filter(vis);
  const headers = ths.map((th) => {
    const btn = th.querySelector('button[data-column-sort]') || th;
    const text = (btn.textContent || '').trim();
    const r = th.getBoundingClientRect();
    return {
      key: th.getAttribute('data-column-key'),
      text,
      w: Math.round(r.width),
      clipped: btn.scrollWidth > btn.clientWidth + 1,
    };
  });
  const tables = [...document.querySelectorAll('main table')].filter(vis);
  const tableOverflow = tables.some((t) => t.scrollWidth > t.clientWidth + 2);
  return {
    headerCount: headers.length,
    headers,
    singleCharTruncated: headers.filter((h) => h.text.length <= 1 && h.clipped).length,
    narrowTruncated: headers.filter((h) => h.text.length >= 2 && h.clipped && h.w < 56).length,
    minHeaderW: headers.length ? Math.min(...headers.map((h) => h.w)) : 0,
    titleColW: headers[0]?.w ?? 0,
    tableOverflow,
  };
})()`;

const CHIP_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const scroller = document.querySelector('[data-composer-suggestions]');
  if (!scroller || !vis(scroller)) return { found: false };
  const sr = scroller.getBoundingClientRect();
  const chips = [...scroller.querySelectorAll('[data-suggestion]')].filter(vis);
  const clipped = chips.filter((c) => {
    const r = c.getBoundingClientRect();
    return r.right > sr.right + 1 || r.right > window.innerWidth + 1 || r.left < -1;
  }).length;
  const card = document.querySelector('.sg-composer-card');
  const cr = card ? card.getBoundingClientRect() : null;
  return {
    found: true,
    chipCount: chips.length,
    clipped,
    scroller: { x: Math.round(sr.x), w: Math.round(sr.width), right: Math.round(sr.right), bottom: Math.round(sr.bottom) },
    card: cr ? { bottom: Math.round(cr.bottom), right: Math.round(cr.right), h: Math.round(cr.height) } : null,
    withinViewport: sr.right <= window.innerWidth + 1 && (cr ? cr.bottom <= window.innerHeight + 2 : true),
  };
})()`;

async function probeFields(selector) {
  return evaluate(`(${FIELD_PROBE})(${JSON.stringify(selector)})`);
}

/** 1440×900 默认 400 抽屉：9 类对象。 */
const DESKTOP_OBJECTS = [
  { key: 'todo', label: '待办', row: '超长标题测试' },
  { key: 'event', label: '日程', row: '和贝塔季度复盘' },
  { key: 'bill', label: '账单', row: '十二月房租' },
  { key: 'contact', label: '联系人', row: '欧阳娜娜' },
  { key: 'custom', label: '书单', row: '设计心理学' },
  { key: 'task', label: '任务', row: '复核侧边栏三图标在任务详情' },
  { key: 'idea', label: '灵感', row: '把侧边栏三图标抽成共享原语' },
  { key: 'media', label: '视觉', row: '架构评审玻璃白板拓扑' },
];

const FIELD_CHECK = (p) => ({
  found: Boolean(p?.found),
  propCountPositive: (p?.propCount ?? 0) > 0,
  label76: Array.isArray(p?.labelWidths) && p.labelWidths.length === 1 && p.labelWidths[0] === 76,
  rowMinH32: Array.isArray(p?.minHeights) && p.minHeights.length > 0 && p.minHeights.every((m) => m === '32px'),
  labelFont: Array.isArray(p?.labelFonts) && p.labelFonts.length === 1 && p.labelFonts[0] === '12px/17px/500',
  valueFont: Array.isArray(p?.valueFonts) && p.valueFonts.length === 1 && p.valueFonts[0] === '14px/24px',
  noStack: (p?.stackRows ?? 0) === 0,
  no54or56: (p?.rowHeights54or56 ?? -1) === 0,
  noMixed: (p?.labelAboveValueCount ?? -1) === 0 && (p?.labelNotLeftCount ?? -1) === 0,
  handles: (p?.handleCount ?? 0) > 0,
  noOverflowX: p?.overflowX === false,
  resetSlot: p?.resetInList === false && (p?.resetVisible ? p?.resetInSectionHead === true : true),
});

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
      report.consoleErrors.push(
        msg.params.args?.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)
      );
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await setViewport(1440, 900, false);

  // ══ A. 1440×900 默认 400 抽屉：8 类对象（侧栏导航进入）══
  for (const item of DESKTOP_OBJECTS) {
    await load(`desktop-${item.key}`);
    await hoverSidebar();
    const nav = await clickTab(item.label);
    await hoverSidebar();
    const opened = await openRow(item.row);
    const probe = await probeFields('[data-object-detail-drawer]');
    const shell = await evaluate(SHELL_PROBE);
    const fields = FIELD_CHECK(probe);
    // 去掉开关的 fields 布尔，只留原始值 + 统一判定
    report.drawers[item.key] = { nav, opened, probe, shell: { mainW: shell.main?.w, panelW: shell.panelWidth, panelX: shell.panel?.x, viewportW: shell.viewport.w }, fields };
    await shot(`pc-1440-drawer-${item.key}`);
    report.shots.push({ name: `pc-1440-drawer-${item.key}`, note: `1440×900 默认 400 抽屉 · ${item.label}（label 76 / 行 32）` });
    await closeDrawer();
  }

  // ══ A9. 笔记抽屉（整页路由；抽屉形态由日历右栏二级详情进入）══
  {
    // 笔记 reminder_at 默认属 META_KEYS（日历默认隐藏）；此处按真实用户路径把它设为可见（字段配置）
    // → 日历今天格出现提醒条目 → 点击条目 → 右栏二级详情（ObjectWorkspace 抽屉态）。
    await evaluate(`(() => {
      const key = 'shiguang_field_config_v1';
      let cur = {};
      try { cur = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { cur = {}; }
      const urn = 'urn:shiguang:object:note:1';
      cur[urn] = { ...(cur[urn] || {}), reminder_at: { label: '提醒', visible: true, order: 50, required: false, detail: true } };
      localStorage.setItem(key, JSON.stringify(cur));
      return true;
    })()`);
    await load('desktop-note');
    await hoverSidebar();
    const nav = await clickTab('日历');
    await moveAway();
    await sleep(420);
    const clicked = await evaluate(`(async () => {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const key = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
      const btn = document.querySelector('[data-calendar-month-grid] button[data-calendar-date="' + key + '"], [data-calendar-compact] button[data-calendar-date="' + key + '"]');
      if (!btn) return { clicked: false, key };
      btn.click();
      await new Promise(res => setTimeout(res, 820));
      const panel = document.querySelector('[data-calendar-detail-panel]');
      return { clicked: true, key, panel: Boolean(panel), entries: panel ? panel.querySelectorAll('[data-calendar-detail-entry]').length : 0 };
    })()`);
    const entryClick = await evaluate(`(async () => {
      const entries = [...document.querySelectorAll('[data-calendar-detail-entry]')];
      const target = entries.find((e) => (e.textContent || '').includes('阶段 4 右侧栏巡检笔记')) || entries[0];
      if (!target) return { opened: false, entries: entries.length };
      target.click();
      await new Promise(res => setTimeout(res, 1100));
      const panel = document.querySelector('[data-calendar-detail-panel]');
      return { opened: true, entries: entries.length, level: panel?.getAttribute('data-calendar-detail-level') ?? null };
    })()`);
    await sleep(200);
    const probe = await probeFields('[data-calendar-detail-panel]');
    const fields = FIELD_CHECK(probe);
    report.drawers.note = { nav, clicked, entryClick, probe, fields };
    await shot('pc-1440-calendar-panel-note-detail');
    report.shots.push({ name: 'pc-1440-calendar-panel-note-detail', note: '1440×900 日历右栏二级详情 · 笔记抽屉（label 76 / 行 32）' });
    await closeCalendarPanel();
  }

  // ══ B. 两列（面板拖到 ≥520：localStorage 560）：账单抽屉 ══
  {
    await evaluate(`(() => { localStorage.setItem('shiguang_detail_panel_width', '560'); return true; })()`);
    await load('two-col-bill');
    await hoverSidebar();
    await clickTab('账单');
    await hoverSidebar();
    await openRow('十二月房租');
    await sleep(260);
    report.twoCol = await evaluate(`(() => {
      const root = document.querySelector('[data-object-detail-drawer]');
      if (!root) return { found: false };
      const panel = root.querySelector('.sg-detail-drawer-panel');
      const list = root.querySelector('.sg-detail-field-list');
      const rows = [...root.querySelectorAll('[data-detail-field-row]')];
      const tops = rows.map((r) => Math.round(r.getBoundingClientRect().top));
      const labels = [...root.querySelectorAll('.sg-detail-prop__label')].map((l) => Math.round(l.getBoundingClientRect().width));
      const listW = list ? Math.round(list.getBoundingClientRect().width) : 0;
      return {
        found: true,
        width: Math.round(panel.getBoundingClientRect().width),
        twoColAttr: panel.getAttribute('data-detail-panel-two-col'),
        listCols: list ? getComputedStyle(list).gridTemplateColumns : null,
        rowCount: rows.length,
        dupTops: tops.length - new Set(tops).size,
        longRows: rows
          .filter((r) => r.getAttribute('data-field-span') === '2')
          .map((r) => ({ key: r.getAttribute('data-field-key'), w: Math.round(r.getBoundingClientRect().width), listW })),
        labelWidths: [...new Set(labels)],
      };
    })()`);
    await shot('pc-1440-drawer-bill-two-col-560');
    report.shots.push({ name: 'pc-1440-drawer-bill-two-col-560', note: '1440×900 抽屉拖宽 560 · 两列并排（长字段整行跨越）' });
    await closeDrawer();
    // 复位 400：回落单列
    await evaluate(`(() => { localStorage.setItem('shiguang_detail_panel_width', '400'); return true; })()`);
    await load('single-col-bill');
    await hoverSidebar();
    await clickTab('账单');
    await hoverSidebar();
    await openRow('十二月房租');
    await sleep(220);
    report.singleCol = await evaluate(`(() => {
      const root = document.querySelector('[data-object-detail-drawer]');
      if (!root) return { found: false };
      const panel = root.querySelector('.sg-detail-drawer-panel');
      const list = root.querySelector('.sg-detail-field-list');
      const rows = [...root.querySelectorAll('[data-detail-field-row]')];
      const tops = rows.map((r) => Math.round(r.getBoundingClientRect().top));
      return {
        found: true,
        width: Math.round(panel.getBoundingClientRect().width),
        twoColAttr: panel.getAttribute('data-detail-panel-two-col'),
        narrowAttr: panel.getAttribute('data-detail-panel-narrow'),
        listCols: list ? getComputedStyle(list).gridTemplateColumns : null,
        dupTops: tops.length - new Set(tops).size,
      };
    })()`);
    await closeDrawer();
  }

  // ══ C. 字段拖拽（账单抽屉，默认 400）：指示线 → 持久化 → reload → 恢复默认 → 键盘 ══
  {
    await load('drag-bill');
    await hoverSidebar();
    await clickTab('账单');
    await hoverSidebar();
    await openRow('十二月房租');
    await sleep(240);
    const dragPlan = await evaluate(`(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const rows = [...document.querySelectorAll('[data-object-detail-drawer] [data-detail-field-row]')].filter(vis);
      if (rows.length < 2) return { ready: false, rows: rows.length };
      const handle = rows[rows.length - 1].querySelector('[data-drag-handle]') || rows[0].querySelector('[data-drag-handle]');
      const first = rows[0].querySelector('[data-drag-handle]');
      if (!handle || !first) return { ready: false, rows: rows.length, reason: 'no handle' };
      const hr = first.getBoundingClientRect();
      const last = rows[rows.length - 1].getBoundingClientRect();
      return {
        ready: true,
        before: rows.map((r) => r.getAttribute('data-field-key')),
        start: { x: Math.round(hr.x + hr.width / 2), y: Math.round(hr.y + hr.height / 2) },
        targetY: Math.round(last.y + last.height * 0.72),
      };
    })()`);
    report.drag = { plan: dragPlan };
    if (dragPlan.ready) {
      await moveTo(dragPlan.start.x, dragPlan.start.y);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: dragPlan.start.x, y: dragPlan.start.y, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(70);
      const steps = 7;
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
      await shot('pc-1440-drawer-field-drag-indicator');
      report.shots.push({ name: 'pc-1440-drawer-field-drag-indicator', note: '1440×900 字段拖拽实时 2px 落位指示线（账单抽屉）' });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragPlan.start.x, y: dragPlan.targetY, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(480);
      report.drag.afterDrop = await evaluate(`(() => {
        const rows = [...document.querySelectorAll('[data-object-detail-drawer] [data-detail-field-row]')];
        const raw = window.localStorage.getItem('shiguang_field_order_v1');
        let parsed = null;
        try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
        const reset = document.querySelector('.sg-detail-section__head [data-detail-field-reset]');
        return {
          order: rows.map((r) => r.getAttribute('data-field-key')),
          storage: parsed,
          storageKeys: parsed ? Object.keys(parsed) : [],
          resetInSectionHead: Boolean(reset),
          resetInList: Boolean(document.querySelector('.sg-detail-field-list [data-detail-field-reset]')),
        };
      })()`);
    }
    await closeDrawer();
    // reload 保持
    await load('drag-bill-reload');
    await hoverSidebar();
    await clickTab('账单');
    await hoverSidebar();
    await openRow('十二月房租');
    await sleep(260);
    report.drag.afterReload = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('[data-object-detail-drawer] [data-detail-field-row]')];
      return {
        order: rows.map((r) => r.getAttribute('data-field-key')),
        resetVisible: Boolean(document.querySelector('.sg-detail-section__head [data-detail-field-reset]')),
      };
    })()`);
    // 恢复默认（分组标题右侧按钮）
    await evaluate(`(() => { document.querySelector('.sg-detail-section__head [data-detail-field-reset]')?.click(); return true; })()`);
    await sleep(420);
    report.drag.afterReset = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('[data-object-detail-drawer] [data-detail-field-row]')];
      const raw = window.localStorage.getItem('shiguang_field_order_v1');
      let parsed = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
      return {
        order: rows.map((r) => r.getAttribute('data-field-key')),
        storage: parsed,
        resetVisible: Boolean(document.querySelector('.sg-detail-section__head [data-detail-field-reset]')),
      };
    })()`);
    // 键盘可达：聚焦手柄 → Space → ArrowDown → Enter
    await evaluate(`(() => { const h = document.querySelector('[data-object-detail-drawer] [data-detail-field-row] [data-drag-handle]'); h?.focus(); return Boolean(h); })()`);
    const key = async (k, code, vk) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await sleep(200);
    };
    await key(' ', 'Space', 32);
    await key('ArrowDown', 'ArrowDown', 40);
    report.drag.keyboardAnnounce = await evaluate(`(() => {
      const host = document.querySelector('[data-object-detail-drawer]') || document;
      const live = host.querySelector('[data-drag-live-region]') || host.querySelector('[role="status"][aria-live="polite"]');
      return { text: live ? (live.textContent || '') : null, indicator: Boolean(document.querySelector('[data-drop-indicator]')) };
    })()`);
    await key('Enter', 'Enter', 13);
    await sleep(320);
    report.drag.afterKeyboard = await evaluate(`(() => {
      const rows = [...document.querySelectorAll('[data-object-detail-drawer] [data-detail-field-row]')];
      const raw = window.localStorage.getItem('shiguang_field_order_v1');
      let parsed = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
      return { order: rows.map((r) => r.getAttribute('data-field-key')), storage: parsed };
    })()`);
    await closeDrawer();
    await evaluate(`(() => { localStorage.removeItem('shiguang_field_order_v1'); return true; })()`);
  }

  // ══ D. 1024×640：抽屉改浮层覆盖（不压缩主区）+ 表头可读 + chips 不裁 ══
  {
    await setViewport(1024, 640, false);
    await load('overlay-1024');
    await hoverSidebar();
    await clickTab('待办');
    await moveAway();
    await sleep(320);
    const baseline = await evaluate(TABLE_PROBE);
    const baseShell = await evaluate(SHELL_PROBE);
    const baseChips = await evaluate(CHIP_PROBE);
    await shot('pc-1024x640-todo-no-drawer');
    report.shots.push({ name: 'pc-1024x640-todo-no-drawer', note: '1024×640 待办 · 无抽屉基线（主区 960）' });
    await hoverSidebar();
    await openRow('超长标题测试');
    await moveAway();
    await sleep(320);
    const withDrawerShell = await evaluate(SHELL_PROBE);
    const withDrawerTable = await evaluate(TABLE_PROBE);
    const withDrawerChips = await evaluate(CHIP_PROBE);
    const probe = await probeFields('[data-object-detail-drawer]');
    await shot('pc-1024x640-todo-drawer-overlay');
    report.shots.push({ name: 'pc-1024x640-todo-drawer-overlay', note: '1024×640 待办抽屉 · 浮层覆盖（主区保持 960）+ 表头可读' });
    // Esc 关闭（既有关闭方式）
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await sleep(560);
    const closedByEsc = await evaluate(`Boolean(document.querySelector('[data-object-detail-drawer]'))`);
    report.overlay1024 = {
      baseline,
      baseShell,
      baseChips,
      withDrawerShell,
      withDrawerTable,
      withDrawerChips,
      probe,
      fields: FIELD_CHECK(probe),
      closedByEsc: closedByEsc === false,
    };
  }

  // ══ E. 1280×720：抽屉让位（主区收缩 400）══
  {
    await setViewport(1280, 720, false);
    await load('letway-1280');
    await hoverSidebar();
    await clickTab('待办');
    await moveAway();
    await sleep(320);
    const base = await evaluate(SHELL_PROBE);
    await hoverSidebar();
    await openRow('超长标题测试');
    await moveAway();
    await sleep(300);
    const open = await evaluate(SHELL_PROBE);
    const probe = await probeFields('[data-object-detail-drawer]');
    await shot('pc-1280x720-todo-drawer-letway');
    report.shots.push({ name: 'pc-1280x720-todo-drawer-letway', note: '1280×720 待办抽屉 · ≥1280 让位（主区收缩 400）' });
    report.letWay1280 = { base, open, probe, fields: FIELD_CHECK(probe) };
    await closeDrawer();
  }

  // ══ F. 手机 390×844 Sheet：label 68 / 行 40 ══
  {
    await setViewport(390, 844, true);
    await load('mobile-sheet');
    await clickMobileTab('todo');
    await dismissToast();
    const opened = await openRow('超长标题测试');
    await sleep(280);
    const probe = await probeFields('[data-object-detail-sheet]');
    const shell = await evaluate(SHELL_PROBE);
    await shot('mobile-390-todo-sheet');
    report.shots.push({ name: 'mobile-390-todo-sheet', note: '390×844 待办 Sheet · label 68 / 行 40' });
    report.mobileSheet = {
      opened,
      probe,
      sheetRect: shell.sheet,
      viewport: shell.viewport,
      label68: Array.isArray(probe?.labelWidths) && probe.labelWidths.length === 1 && probe.labelWidths[0] === 68,
      rowMinH40: Array.isArray(probe?.minHeights) && probe.minHeights.length > 0 && probe.minHeights.every((m) => m === '40px'),
    };
  }

  // ── 汇总检查 ──
  const objectKeys = [...DESKTOP_OBJECTS.map((i) => i.key), 'note'];
  const allDrawersOk = objectKeys.every((k) => {
    const d = report.drawers[k];
    if (!d?.fields) return false;
    return Object.values(d.fields).every((v) => v === true);
  });
  const drawerFailures = objectKeys.flatMap((k) => {
    const f = report.drawers[k]?.fields ?? {};
    return Object.entries(f).filter(([, v]) => !v).map(([n]) => `${k}:${n}`);
  });
  const twoCol = report.twoCol || {};
  const twoColOk =
    twoCol.found &&
    twoCol.width >= 520 &&
    twoCol.twoColAttr === 'true' &&
    String(twoCol.listCols || '').split(' ').filter(Boolean).length === 2 &&
    twoCol.dupTops >= 1 &&
    twoCol.longRows.length > 0 &&
    twoCol.longRows.every((r) => Math.abs(r.w - r.listW) <= 1) &&
    twoCol.labelWidths.length === 1 &&
    twoCol.labelWidths[0] === 76;
  const singleCol = report.singleCol || {};
  const singleColOk =
    singleCol.found &&
    singleCol.width === 400 &&
    singleCol.twoColAttr === null &&
    singleCol.narrowAttr === 'true' &&
    String(singleCol.listCols || '').split(' ').filter(Boolean).length === 1 &&
    singleCol.dupTops === 0;
  const drag = report.drag || {};
  const beforeOrder = drag.plan?.before || [];
  const afterDropOrder = drag.afterDrop?.order || [];
  const reordered = afterDropOrder.length > 0 && afterDropOrder.join('|') !== beforeOrder.join('|');
  const persisted = Boolean(
    drag.afterDrop?.storage &&
      drag.afterDrop.storageKeys?.some((k) => k === 'urn:shiguang:object:bill:1')
  );
  const reloadKept = drag.afterReload?.order?.join('|') === afterDropOrder.join('|') && afterDropOrder.length > 0;
  const resetCleared =
    drag.afterReset?.storage == null && drag.afterReset?.order?.join('|') === beforeOrder.join('|');
  const resetInHead = drag.afterDrop?.resetInSectionHead === true && drag.afterDrop?.resetInList === false;
  const keyboardMoved =
    Boolean(drag.afterKeyboard?.order?.join('|')) && drag.afterKeyboard.order.join('|') !== beforeOrder.join('|');
  const keyboardAnnounced = Boolean(
    drag.keyboardAnnounce?.text && drag.keyboardAnnounce.text.includes('移动')
  );
  const dragOk =
    drag.plan?.ready &&
    drag.indicator?.found &&
    drag.indicator.height === '2px' &&
    drag.indicator.axis === 'y' &&
    reordered &&
    persisted &&
    reloadKept &&
    resetCleared &&
    resetInHead &&
    keyboardMoved &&
    keyboardAnnounced;
  const ov = report.overlay1024 || {};
  const overlayOk =
    ov.withDrawerShell?.main?.w === ov.baseShell?.main?.w &&
    ov.withDrawerShell?.main?.w >= 900 &&
    ov.withDrawerShell?.panelWidth === 400 &&
    ov.withDrawerShell?.panel?.x === 1024 - 400 &&
    Boolean(ov.withDrawerShell?.backdrop) &&
    ov.withDrawerShell.backdrop.display !== 'none' &&
    ov.withDrawerTable?.singleCharTruncated === 0 &&
    ov.withDrawerTable?.narrowTruncated === 0 &&
    ov.withDrawerTable?.tableOverflow === false &&
    ov.withDrawerTable?.titleColW >= 120 &&
    ov.withDrawerChips?.found &&
    ov.withDrawerChips?.clipped === 0 &&
    ov.withDrawerChips?.withinViewport === true &&
    ov.withDrawerShell?.docOverflowX === false &&
    ov.closedByEsc === true &&
    Object.values(ov.fields || {}).every((v) => v === true);
  const lw = report.letWay1280 || {};
  const letwayOk =
    lw.base?.main?.contentW - lw.open?.main?.contentW === 400 &&
    lw.open?.main?.padRight === 400 &&
    lw.open?.backdrop?.display === 'none' &&
    Object.values(lw.fields || {}).every((v) => v === true);
  const ms = report.mobileSheet || {};
  const mobileOk = ms.label68 === true && ms.rowMinH40 === true && ms.sheetRect?.w === 390;

  const checks = {
    drawers9AllFields: allDrawersOk,
    drawers9PropCount: objectKeys.every((k) => report.drawers[k]?.fields?.propCountPositive === true),
    drawers9Handles: objectKeys.every((k) => report.drawers[k]?.fields?.handles === true),
    twoColAt560: twoColOk,
    singleColAt400: singleColOk,
    dragIndicatorLive: Boolean(drag.indicator?.found && drag.indicator.height === '2px'),
    dragReorderPersisted: reordered && persisted,
    dragOrderSurvivesReload: reloadKept,
    dragResetDefault: resetCleared,
    dragResetInSectionHead: resetInHead,
    dragKeyboard: keyboardMoved && keyboardAnnounced,
    dragAll: dragOk,
    overlay1024: overlayOk,
    letway1280: letwayOk,
    mobileSheet: mobileOk,
  };
  report.checks = checks;
  report.summary = {
    drawerFailures,
    beforeOrder,
    afterDropOrder,
    dragStorage: drag.afterDrop?.storage ?? null,
    table1024: ov.withDrawerTable ?? null,
    chips1024: ov.withDrawerChips ?? null,
    overlayMain: { baseline: ov.baseShell?.main?.w ?? null, open: ov.withDrawerShell?.main?.w ?? null },
  };
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item140] metrics → ${path.join(outDir, 'metrics.json')}`);
  for (const [k, v] of Object.entries(checks)) console.log(`[item140] ${v ? 'PASS' : 'FAIL'} ${k}`);
  if (drawerFailures.length) console.log(`[item140] drawer failures: ${drawerFailures.join(', ')}`);
  console.log(`[item140] console errors: ${report.consoleErrors.length}`);
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  ws.close();
  chrome.kill();
  if (serverProc) serverProc.kill();
  if (failed.length > 0) {
    console.error(`[item140] FAILED checks: ${failed.join(', ')}`);
    process.exit(1);
  }
  console.log('[item140] ALL CHECKS PASSED');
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
