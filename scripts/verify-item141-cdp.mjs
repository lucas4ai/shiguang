/**
 * Item 141 验收实测（v3.0 阶段 5 · 日历交互补齐 · 无依赖 CDP 脚本）。
 *
 * 自包含：未传 `--base-url` 时在独立端口 + 隔离 `SHIGUANG_DATA_DIR`（临时目录）启动 `server.js`
 * （需先 `pnpm build`），调用 `scripts/seed-item112.mjs` + `scripts/seed-item104-calendar.mjs` 灌入基础种子，
 * 再追加相对「今天」的 Item 141 种子；绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 右栏与 §23 同源复核：宽度共享 `--sg-detail-drawer-w`（400 / 40vw 夹持）、顶栏 44、正文 padding 16 /
 *     分组间距 24、标题 16/600/24、条目 14/500 + meta 12/400 tabular、投影与对象侧栏同字符串、圆角 16；
 *  B. 右键：日期格 → 选中 + 展开当日面板；类型图标 → 展开并按类型筛选；面板条目 → 二级详情；
 *     周视图事件块 → 二级详情；全部阻止浏览器原生菜单（contextmenu defaultPrevented）；
 *     Esc / 点空白关闭；Esc 关闭后焦点归还触发元素；
 *  C. 键盘：日期格 ←→ ±1 日 / ↑↓ ±7 日（跨月自动翻页并保持焦点）/ Home·End 行首尾 / PageUp·PageDown 换月 /
 *     Enter 打开面板 / Esc 关闭归还焦点；焦点与选中日同步；焦点环（--sg-shadow-focus）；
 *     面板内 Tab 焦点陷阱；aria-label `<日期> <周X> · N 项` + aria-pressed；
 *     工具条 / 档位 tab / 类型图标 aria-label 与原生可达；
 *  D. 周视图 P1-4：首屏滚动到工作时段（今天在周内 → max(08:00, now−1h)；否则 08:00）；
 *     14:00–16:00 事件完整可见；事件块两行（标题 + 时间·地点）+ title 全文；1.5h+ 标题 2 行；
 *     窄列（面板展开）去图标 + 收紧内边距且仍可辨（有 title 全文）；全天行账单金额缩写 `¥1,280`；
 *     切换月↔周保留 scrollTop；
 *  E. 布局：1440×900 / 1440×700 / 1024×640 月视图（默认 / 展开 / 关闭）与周视图（面板展开）7 列零遮挡、
 *     overlapPx=0、onePage、无横向溢出、无裸文本裁切；深色主题；手机 390×844 紧凑月历 + Sheet（不渲染右栏）。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item141-cdp.mjs
 *   node scripts/verify-item141-cdp.mjs --out docs/design/ui-item141-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item141-shots'));
fs.mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, '0');
const dkey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

let baseUrl = arg('--base-url', '').replace(/\/$/, '');
let serverProc = null;
let dataDir = null;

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
  const port = 3900 + Math.floor(Math.random() * 300);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item141-data-'));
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
  for (const script of ['scripts/seed-item112.mjs', 'scripts/seed-item104-calendar.mjs']) {
    const seed = spawnSync(process.execPath, [script, '--base-url', baseUrl], {
      cwd: root,
      encoding: 'utf8',
    });
    if (seed.status !== 0) {
      console.error(seed.stdout, seed.stderr);
      throw new Error(`${script} failed`);
    }
  }
  console.log(`[item141] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item141] baseUrl=${baseUrl}`);

// ── 追加相对「今天」的 Item 141 种子（富数据日 = 今天；周视图 14–16 点事件；账单 ¥1,280）──
const nowDate = new Date();
const todayKey = dkey(nowDate);
const mmdd = todayKey.slice(5);
const URN = (k) => `urn:shiguang:object:${k}:1`;
const seedObj = (id, specUrn, payload) => ({
  object_id: id,
  spec_urn: specUrn,
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: [],
  privacy: { local_only: false, allow_vector: true },
  payload,
  field_locks: {},
  version_hlc: `41000000${String(id.length).padStart(5, '0')}-00001-item141`,
  created_at: '2026-12-20T02:00:00.000Z',
  updated_at: '2026-12-31T02:00:00.000Z',
});
const seeds = [
  seedObj('item141_todo_1', URN('todo'), {
    title: '日历交互补齐验收清单',
    status: 'in_progress',
    priority: 'high',
    due_at: `${todayKey}T09:00:00`,
  }),
  seedObj('item141_todo_2', URN('todo'), {
    title: '整理右键与键盘路径回归记录',
    status: 'open',
    priority: 'medium',
    due_at: `${todayKey}T10:30:00`,
  }),
  seedObj('item141_event_1', URN('event'), {
    title: '周视图可用性走查',
    start_at: `${todayKey}T14:00:00`,
    end_at: `${todayKey}T16:00:00`,
    all_day: false,
    status: 'scheduled',
    location: '会议室 B',
  }),
  seedObj('item141_event_2', URN('event'), {
    title: '日历数字档位走查与对象侧栏同源复核',
    start_at: `${todayKey}T09:00:00`,
    end_at: `${todayKey}T10:00:00`,
    all_day: false,
    status: 'scheduled',
    location: '线上',
  }),
  seedObj('item141_event_3', URN('event'), {
    title: '阶段五全天评审日',
    start_at: `${todayKey}T00:00:00`,
    end_at: `${dkey(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1))}T00:00:00`,
    all_day: true,
    status: 'scheduled',
  }),
  seedObj('item141_bill_1', URN('bill'), {
    title: '平安车险续费',
    amount: 1280,
    currency: 'CNY',
    billing_cycle: 'yearly',
    status: 'unpaid',
    due_at: todayKey,
  }),
  seedObj('item141_contact_1', URN('contact'), {
    title: '今日寿星',
    status: 'active',
    birthday: mmdd,
  }),
  seedObj('item141_note_1', URN('note'), {
    title: '日历键盘可达性笔记',
    status: 'draft',
    reminder_at: `${todayKey}T11:00:00`,
  }),
];
{
  const headers = { 'Content-Type': 'application/json', Origin: baseUrl };
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const ids = new Set(existing.map((o) => o.object_id));
  for (const obj of seeds) {
    if (ids.has(obj.object_id)) continue;
    const res = await fetch(`${baseUrl}/api/repo/objects`, { method: 'POST', headers, body: JSON.stringify(obj) });
    if (!res.ok) throw new Error(`seed ${obj.object_id} failed: ${res.status} ${await res.text()}`);
  }
}

// ── Headless Chrome + CDP ────────────────────────────────────────────────
const cdpPort = 9300 + Math.floor(Math.random() * 300);
const userDataDir = path.join(os.tmpdir(), `shiguang-item141-cdp-${Date.now()}`);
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
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(380);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item141=${tag}` });
  await sleep(3000);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
  await sleep(200);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1272, y: 4, button: 'none', buttons: 0 });
  await sleep(200);
};
const moveTo = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await sleep(90);
};
const clickAt = async (x, y, wait = 460) => {
  await moveTo(x, y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(wait);
};
const rightClickAt = async (x, y, wait = 520) => {
  await moveTo(x, y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'right', buttons: 2, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'right', buttons: 0, clickCount: 1 });
  await sleep(wait);
};
const centerOf = (selector) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
const KEY = {
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  Home: ['Home', 'Home', 36],
  End: ['End', 'End', 35],
  PageUp: ['PageUp', 'PageUp', 33],
  PageDown: ['PageDown', 'PageDown', 34],
  Enter: ['Enter', 'Enter', 13],
  Escape: ['Escape', 'Escape', 27],
  Tab: ['Tab', 'Tab', 9],
};
const pressKey = async (name, modifiers = 0, wait = 260) => {
  const [key, code, vk] = KEY[name];
  // keyDown（非 rawKeyDown）+ Enter 的 text '\r' 才会触发原生 button 的 click 默认行为。
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers,
    ...(name === 'Enter' ? { text: '\r' } : {}),
  });
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
    modifiers,
  });
  await sleep(wait);
  return evaluate(`(() => {
    const a = document.activeElement;
    if (!a) return null;
    const cell = a.closest('[data-calendar-date]');
    return {
      tag: a.tagName,
      key: cell ? cell.getAttribute('data-calendar-date') : null,
      attr: cell ? 'date' : (a.getAttribute('data-calendar-detail-close') !== null ? 'close' : (a.getAttribute('data-detail-panel-resize') !== null ? 'resize' : (a.getAttribute('data-calendar-week-block') ? 'week-block' : 'other'))),
      label: a.getAttribute('aria-label') || (a.textContent || '').trim().slice(0, 24),
    };
  })()`);
};
const clickTabOnNav = (label) =>
  evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 760));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
const clickTier = (label) =>
  evaluate(`(async () => {
    const norm = (x) => (x || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    const el = tabs.find(e => norm(e.textContent) === norm(${JSON.stringify(label)}));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 760));
    return el.textContent.trim();
  })()`);
// contextmenu default 是否被阻止（document 冒泡阶段读取 defaultPrevented）
const installCtxProbe = () =>
  evaluate(`(() => {
    window.__ctxProbe = { prevented: null, target: null };
    if (!window.__ctxListener) {
      window.__ctxListener = (e) => {
        window.__ctxProbe = { prevented: e.defaultPrevented, target: e.target?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') || e.target?.getAttribute?.('data-calendar-spec') || e.target?.tagName };
      };
      document.addEventListener('contextmenu', window.__ctxListener);
    }
    return true;
  })()`);

let passed = 0;
const failures = [];
const report = { at: new Date().toISOString(), baseUrl, todayKey, shots: [], checks: {}, assertions: [] };
function assert(name, cond, detail) {
  report.assertions.push({ name, ok: Boolean(cond), detail: detail ?? null });
  if (cond) passed += 1;
  else {
    failures.push({ name, detail });
    console.error(`  ✖ ${name}`, detail !== undefined ? JSON.stringify(detail) : '');
  }
}

// 月历几何 + 面板指标（复用 item128 口径的精简版）
const monthMetrics = () =>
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
    const monthGrid = document.querySelector('[data-calendar-month-grid]');
    const cells = [...document.querySelectorAll('[data-calendar-month-grid] [data-calendar-cell], [data-calendar-compact] [data-calendar-cell]')];
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const slot = document.querySelector('[data-calendar-panel-slot]');
    const stageRect = raw(stage);
    let maxOverlap = 0, clipped = 0, clippedDetail = [], cellCount = 0;
    for (const cell of cells) {
      cellCount += 1;
      const cr = cell.getBoundingClientRect();
      const parts = [];
      const num = cell.querySelector('[data-calendar-daynum]');
      if (num) parts.push({ name: 'daynum', el: num });
      const lunar = cell.querySelector('[data-calendar-lunar-label]');
      if (lunar && getComputedStyle(lunar).display !== 'none' && lunar.getBoundingClientRect().height > 0) parts.push({ name: 'lunar', el: lunar });
      const badge = cell.querySelector('[data-calendar-dayoff]');
      if (badge) parts.push({ name: 'dayoff', el: badge });
      const iconRow = cell.querySelector('[data-calendar-cell-icons]');
      if (iconRow) [...iconRow.querySelectorAll('[data-calendar-type-group], [data-calendar-overflow]')].forEach((b, i) => parts.push({ name: 'icon' + i, el: b }));
      for (let i = 0; i < parts.length; i += 1) for (let j = i + 1; j < parts.length; j += 1) {
        const n1 = parts[i].name.startsWith('icon') ? 'icons' : parts[i].name;
        const n2 = parts[j].name.startsWith('icon') ? 'icons' : parts[j].name;
        if (n1 === 'icons' && n2 === 'icons') continue;
        const o = overlap(raw(parts[i].el), raw(parts[j].el));
        if (o > maxOverlap) maxOverlap = o;
      }
      for (const part of parts) {
        const pr = raw(part.el);
        const out = Math.max(cr.left - pr.left, pr.right - cr.right, cr.top - pr.top, pr.bottom - cr.bottom);
        if (out > 0.6) { clipped += 1; if (clippedDetail.length < 5) clippedDetail.push({ cell: cell.getAttribute('data-calendar-cell'), part: part.name, out: Math.round(out * 10) / 10 }); }
      }
    }
    const panelRect = raw(panel);
    const columnCenters = new Set();
    let cellsOutOfStage = 0, cellsCoveredByPanel = 0, cellsVisible = 0;
    for (const c of cells) {
      const r = c.getBoundingClientRect();
      const inside = r.left >= stageRect.left - 0.6 && r.right <= stageRect.right + 0.6 && r.top >= stageRect.top - 0.6 && r.bottom <= stageRect.bottom + 0.6;
      if (!inside) cellsOutOfStage += 1;
      const covered = panelRect ? overlap(r, panelRect) : 0;
      if (covered > 0.5) cellsCoveredByPanel += 1;
      if (inside && covered <= 0.5) { cellsVisible += 1; columnCenters.add(Math.round(r.left + r.width / 2)); }
    }
    return {
      viewport: { w: innerWidth, h: innerHeight },
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight } : null,
      container: rect(document.querySelector('[data-global-calendar]')),
      stage: rect(stage),
      main: rect(mainEl),
      monthGrid: rect(monthGrid),
      panel: rect(panel),
      panelOpenAttr: document.querySelector('[data-global-calendar]')?.getAttribute('data-calendar-panel-open') ?? null,
      panelSlotOpen: slot ? slot.getAttribute('data-open') : null,
      selectedKey: cells.find(c => c.getAttribute('data-calendar-selected') === 'true')?.getAttribute('data-calendar-cell') ?? null,
      cellCount,
      maxOverlapPx: maxOverlap,
      clippedParts: clipped,
      clippedDetail,
      gridColumns: { visibleColumns: columnCenters.size, cellsVisible, cellsCoveredByPanel, cellsOutOfStage, gridCells: cells.length },
      legendPresent: Boolean(document.querySelector('[data-calendar-legend]')),
      selectedVsPanelOverlapPx: overlap(raw(cells.find(c => c.getAttribute('data-calendar-selected') === 'true')), panelRect),
    };
  })()`);

const panelShell = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return null;
    const cs = getComputedStyle(panel);
    const header = panel.querySelector('[data-detail-scaffold-header]');
    const close = panel.querySelector('[data-detail-close]');
    const body = panel.querySelector('.sg-detail-panel');
    const scroll = panel.querySelector('[data-detail-scroll]');
    const surface = document.querySelector('[data-calendar-surface]');
    const entry = panel.querySelector('[data-calendar-detail-entry]');
    const entryTitle = panel.querySelector('.sg-calendar__entry-title');
    const entryMeta = panel.querySelector('.sg-calendar__entry-meta');
    const secTitle = panel.querySelector('.sg-detail-section__title');
    const fsOf = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, numeric: s.fontVariantNumeric }; };
    const p = panel.getBoundingClientRect();
    const sr = surface ? surface.getBoundingClientRect() : null;
    return {
      rect: rect(panel),
      cssWidth: cs.width,
      widthVar: getComputedStyle(document.querySelector('.sg-calendar')).getPropertyValue('--sg-calendar-day-panel-w').trim(),
      radius: cs.borderTopLeftRadius,
      borderWidth: cs.borderTopWidth,
      shadow: cs.boxShadow,
      alignedWithSurface: sr ? { topDiff: Math.round(p.top - sr.top), bottomDiff: Math.round(p.bottom - sr.bottom) } : null,
      header: header ? { h: Math.round(header.getBoundingClientRect().height), minHeight: getComputedStyle(header).minHeight, paddingLeft: getComputedStyle(header).paddingLeft, borderBottom: getComputedStyle(header).borderBottomWidth } : null,
      close: close ? { text: close.textContent.trim(), label: close.getAttribute('aria-label'), font: fsOf(close) } : null,
      body: body ? { padding: getComputedStyle(body).padding, gap: getComputedStyle(body).rowGap } : null,
      scrollPadding: scroll ? { top: getComputedStyle(scroll).paddingTop, bottom: getComputedStyle(scroll).paddingBottom } : null,
      title: fsOf(panel.querySelector('.sg-detail-panel__title')),
      meta: fsOf(panel.querySelector('.sg-detail-panel__meta')),
      groupTitle: fsOf(secTitle),
      entryTitle: fsOf(entryTitle),
      entryMeta: entryMeta ? fsOf(entryMeta) : null,
      entryRow: entry ? { minHeight: getComputedStyle(entry).minHeight, borderRadius: getComputedStyle(entry).borderRadius } : null,
      resizeHandle: Boolean(panel.querySelector('[data-detail-panel-resize]')),
      entryCount: panel.querySelectorAll('[data-calendar-detail-entry]').length,
    };
  })()`);

const objectSidebarShell = () =>
  evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    if (!drawer) return null;
    const shell = drawer.querySelector('[data-detail-panel-narrow], .sg-detail-drawer-panel');
    const header = drawer.querySelector('[data-detail-scaffold-header]');
    const close = drawer.querySelector('[data-detail-close]');
    const body = drawer.querySelector('.sg-detail-panel');
    const s = shell ? getComputedStyle(shell) : null;
    return {
      shadow: s ? s.boxShadow : null,
      bodyPadding: body ? getComputedStyle(body).padding : null,
      header: header ? { minHeight: getComputedStyle(header).minHeight, paddingLeft: getComputedStyle(header).paddingLeft } : null,
      close: close ? { text: close.textContent.trim(), label: close.getAttribute('aria-label') } : null,
      hasResizeHandle: Boolean(drawer.querySelector('[data-detail-panel-resize]')),
    };
  })()`);

const weekMetrics = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right), top: Math.round(r.top) }; };
    const raw = (el) => el ? el.getBoundingClientRect() : null;
    const overlap = (a, b) => {
      if (!a || !b) return 0;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      return w > 0.5 && h > 0.5 ? Math.round(w * h) : 0;
    };
    const scroller = document.querySelector('[data-calendar-week-scroll]');
    const axis = document.querySelector('[data-week-time-axis]');
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const main = document.querySelector('[data-calendar-main]');
    const cols = [...document.querySelectorAll('[data-week-day-col]')];
    const blocks = [...document.querySelectorAll('[data-calendar-week-block]')];
    const allDay = [...document.querySelectorAll('[data-calendar-all-day]')];
    const billBadge = document.querySelector('[data-calendar-bill-badge]');
    const sr = raw(scroller);
    const axisTop = scroller && axis ? axis.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
    // 14–16 点事件块完整可见（在滚动容器视口内）
    const targetBlock = blocks.find(b => (b.getAttribute('title') || '').includes('周视图可用性走查'));
    const targetRect = raw(targetBlock);
    const targetVisible = Boolean(sr && targetRect && targetRect.top >= sr.top - 0.5 && targetRect.bottom <= sr.bottom + 0.5);
    // 块内元素：被截断的文本必须有 title 全文（自身或祖先）
    let truncatedWithoutTitle = 0;
    let blockTwoLine = [];
    for (const b of blocks) {
      const title = b.getAttribute('title') || '';
      if (!title) truncatedWithoutTitle += 1;
      const metas = b.querySelectorAll('.sg-week-block__meta');
      const spans = [...b.querySelectorAll('span')];
      for (const sp of spans) {
        if (sp.scrollWidth > sp.clientWidth + 1 && !sp.hasAttribute('title') && !b.hasAttribute('title')) truncatedWithoutTitle += 1;
      }
      const r = b.getBoundingClientRect();
      const titleEl = b.querySelector('.sg-week-block__title');
      const tcs = titleEl ? getComputedStyle(titleEl) : null;
      blockTwoLine.push({
        id: b.getAttribute('data-calendar-week-block'),
        title,
        w: Math.round(r.width),
        h: Math.round(r.height),
        hasMeta: metas.length > 0,
        meta: metas[0]?.textContent?.trim() ?? '',
        hasIcon: Boolean(b.querySelector('svg.lucide-calendar-days')),
        ariaLabel: b.getAttribute('aria-label'),
        titleFont: tcs ? { size: tcs.fontSize, weight: tcs.fontWeight } : null,
      });
    }
    // 块是否越出所在列
    let blocksOutOfColumn = 0;
    for (const b of blocks) {
      const col = b.closest('[data-week-day-col]');
      if (!col) continue;
      const cr = col.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      if (br.left < cr.left - 0.8 || br.right > cr.right + 0.8) blocksOutOfColumn += 1;
    }
    const colsVisible = new Set(cols.map(c => Math.round(c.getBoundingClientRect().left))).size;
    return {
      viewport: { w: innerWidth, h: innerHeight },
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      scroller: scroller ? { rect: rect(scroller), scrollTop: Math.round(scroller.scrollTop * 10) / 10, scrollH: scroller.scrollHeight, clientH: scroller.clientHeight } : null,
      axisTop: Math.round(axisTop * 10) / 10,
      colWidth: cols[0] ? Math.round(cols[0].getBoundingClientRect().width * 10) / 10 : 0,
      colCount: cols.length,
      colsVisible,
      blockCount: blocks.length,
      blocksOutOfColumn,
      truncatedWithoutTitle,
      blockTwoLine: blockTwoLine.slice(0, 10),
      targetBlock: targetBlock ? { rect: rect(targetBlock), visible: targetVisible, title: targetBlock.getAttribute('title'), h: Math.round(targetRect.height), w: Math.round(targetRect.width) } : null,
      allDayCount: allDay.length,
      billBadge: billBadge ? { text: billBadge.textContent.trim(), title: billBadge.getAttribute('title'), rect: rect(billBadge), truncated: billBadge.querySelector('span') ? billBadge.querySelector('span').scrollWidth > billBadge.querySelector('span').clientWidth + 1 : false } : null,
      panel: rect(panel),
      main: rect(main),
      panelVsMainOverlapPx: overlap(raw(panel), raw(main)),
      narrowBlocks: blockTwoLine.filter(b => !b.hasIcon).length,
    };
  })()`);

async function main() {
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
  if (!wsUrl) throw new Error('devtools endpoint not reachable');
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

  const shotRecord = async (name) => {
    await evaluate(`(() => { [...document.querySelectorAll('[data-toast-dismiss]')].forEach(b => b.click()); return true; })()`);
    await sleep(120);
    await shot(name);
    report.shots.push(name);
  };

  // ══ 1. PC 1440×900 · 月视图默认 / 展开 / 关闭 ══════════════════════════
  await setViewport(1440, 900, false);
  await load('desktop');
  report.checks.navToCalendar = await clickTabOnNav('日历');
  assert('navToCalendar', report.checks.navToCalendar === '日历' || String(report.checks.navToCalendar).includes('日历'), report.checks.navToCalendar);
  await moveAway();
  report.checks.pcDefault = await monthMetrics();
  await shotRecord('pc-1440x900-default');
  assert('pc1440x900 default: panel closed / 7 列 / overlap0 / 一页 / 无横向溢出', report.checks.pcDefault.panel === null && report.checks.pcDefault.gridColumns.visibleColumns === 7 && report.checks.pcDefault.maxOverlapPx <= 0.5 && report.checks.pcDefault.clippedParts === 0 && report.checks.pcDefault.onePage && report.checks.pcDefault.noHorizontalOverflow && !report.checks.pcDefault.legendPresent, report.checks.pcDefault);

  // 点今天 → 面板展开（右栏几何 / 同源核对）
  const todayCellCenter = await centerOf(`[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-date]`);
  assert('todayCell found', Boolean(todayCellCenter), todayCellCenter);
  await clickAt(todayCellCenter.x, todayCellCenter.y - 20, 700); // 点在格上部（日期热区整格覆盖）
  await moveAway();
  report.checks.pcOpenToday = await monthMetrics();
  report.checks.panelShell = await panelShell();
  await shotRecord('pc-1440x900-panel-open');
  assert('click today opens panel', report.checks.pcOpenToday.panel !== null && report.checks.pcOpenToday.selectedKey === todayKey, report.checks.pcOpenToday.selectedKey);
  assert('panel 400 / 与卡上下对齐 / 共享宽度变量（min(var(--sg-detail-drawer-w), 40vw) 解析为 min(400px, 40vw)）', report.checks.panelShell.cssWidth === '400px' && /^min\(\d+px, 40vw\)$/.test(report.checks.panelShell.widthVar) && report.checks.panelShell.widthVar === 'min(400px, 40vw)' && Math.abs(report.checks.panelShell.alignedWithSurface.topDiff) <= 1 && Math.abs(report.checks.panelShell.alignedWithSurface.bottomDiff) <= 1, { widthVar: report.checks.panelShell.widthVar, aligned: report.checks.panelShell.alignedWithSurface });
  assert('panel 顶栏 44 / 关闭按钮「关闭」44 命中', report.checks.panelShell.header.h === 44 && report.checks.panelShell.header.minHeight === '44px' && report.checks.panelShell.close.text === '关闭', report.checks.panelShell);
  assert('panel 正文 padding16 / 分组间距24 / 圆角16', report.checks.panelShell.body.padding === '16px' && report.checks.panelShell.body.gap === '24px' && report.checks.panelShell.radius === '16px', [report.checks.panelShell.body, report.checks.panelShell.radius]);
  assert('panel 标题 16/600/24 + meta 12 + 条目 14/500 + meta 12/400 tabular', report.checks.panelShell.title.size === '16px' && report.checks.panelShell.title.weight === '600' && report.checks.panelShell.title.lineHeight === '24px' && report.checks.panelShell.entryTitle.size === '14px' && report.checks.panelShell.entryTitle.weight === '500' && report.checks.panelShell.entryMeta && report.checks.panelShell.entryMeta.size === '12px' && report.checks.panelShell.entryMeta.numeric === 'tabular-nums', report.checks.panelShell);
  assert('pc1440x900 open: 7 列零遮挡 / 面板与格零重叠 / 一页 / 无横向溢出', report.checks.pcOpenToday.gridColumns.visibleColumns === 7 && report.checks.pcOpenToday.gridColumns.cellsCoveredByPanel === 0 && report.checks.pcOpenToday.selectedVsPanelOverlapPx === 0 && report.checks.pcOpenToday.onePage && report.checks.pcOpenToday.noHorizontalOverflow && report.checks.pcOpenToday.maxOverlapPx <= 0.5, report.checks.pcOpenToday.gridColumns);

  // 右栏对照对象侧栏（同源投影/骨架字符串）
  // 侧栏 hover 展开后再点对象页导航（与 item128 同口径）。
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(560);
  report.checks.navToTodo = await clickTabOnNav('待办');
  await sleep(560);
  report.checks.openTodoRow = await evaluate(`(async () => {
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(visible);
    const target = rows.find(r => (r.textContent || '').includes('日历交互补齐')) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    const clickable = target.tagName === 'TR' ? target : (target.tagName === 'BUTTON' ? target : (target.querySelector('button:not([role="checkbox"])') || target));
    clickable.click();
    await new Promise(r => setTimeout(r, 900));
    return { opened: true, rows: rows.length };
  })()`);
  report.checks.objectSidebarShell = await objectSidebarShell();
  await moveAway();
  await shotRecord('pc-1440x900-object-sidebar');
  assert('日历右栏与对象侧栏同源：投影同字符串 / 顶栏 minHeight 44 / 正文 padding16 / 同关按钮文案 / 同 resize 手柄', report.checks.objectSidebarShell && report.checks.panelShell.shadow === report.checks.objectSidebarShell.shadow && report.checks.objectSidebarShell.header.minHeight === report.checks.panelShell.header.minHeight && report.checks.objectSidebarShell.bodyPadding === report.checks.panelShell.body.padding && report.checks.objectSidebarShell.close.text === report.checks.panelShell.close.text && report.checks.objectSidebarShell.hasResizeHandle && report.checks.panelShell.resizeHandle, { object: report.checks.objectSidebarShell, calendar: { shadow: report.checks.panelShell.shadow, header: report.checks.panelShell.header, body: report.checks.panelShell.body, close: report.checks.panelShell.close } });
  await evaluate(`(async () => { const root = document.querySelector('[data-object-detail-drawer]'); const b = root?.querySelector('[data-detail-close]'); if (b) b.click(); await new Promise(r => setTimeout(r, 420)); return true; })()`);
  await clickTabOnNav('日历');
  await sleep(420);
  await moveAway();

  // ══ 2. 右键（月视图）═══════════════════════════════════════════════════
  // 先关闭当前面板（点空白：主视图空白处）
  report.checks.clickBlankClose = await evaluate(`(async () => {
    const main = document.querySelector('[data-calendar-main]');
    if (!main) return null;
    const r = main.getBoundingClientRect();
    return { x: Math.round(r.left + 6), y: Math.round(r.bottom - 6) };
  })()`);
  await clickAt(report.checks.clickBlankClose.x, report.checks.clickBlankClose.y, 560);
  report.checks.afterBlank = await evaluate(`Boolean(document.querySelector('[data-calendar-detail-panel]'))`);
  assert('click blank closes panel', report.checks.afterBlank === false);

  // 右键日期格（今天的格）→ 阻止原生菜单 + 选中 + 展开当日面板
  await installCtxProbe();
  const todayCellRect = await evaluate(`(() => { const c = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"]'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await rightClickAt(todayCellRect.x, todayCellRect.y, 620);
  await moveAway();
  report.checks.rightClickDate = await evaluate(`(() => ({
    probe: window.__ctxProbe,
    panelOpen: Boolean(document.querySelector('[data-calendar-detail-panel]')),
    selected: document.querySelector('[data-calendar-month-grid] [data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null,
    focused: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null,
  }))()`);
  await shotRecord('pc-1440x900-right-click-date');
  assert('right-click date → 阻止原生菜单 + 选中该日 + 展开面板 + 聚焦格', report.checks.rightClickDate.probe.prevented === true && report.checks.rightClickDate.panelOpen && report.checks.rightClickDate.selected === todayKey && report.checks.rightClickDate.focused === todayKey, report.checks.rightClickDate);

  // 右键面板条目 → 二级详情
  const entrySel = `[data-calendar-detail-panel] [data-calendar-detail-entry]`;
  const entryCenter = await centerOf(entrySel);
  await installCtxProbe();
  await rightClickAt(entryCenter.x, entryCenter.y, 760);
  report.checks.rightClickEntry = await evaluate(`(() => ({
    probe: window.__ctxProbe,
    level: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-level') ?? null,
    object: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-object') ?? null,
  }))()`);
  await shotRecord('pc-1440x900-panel-detail');
  assert('right-click panel entry → 阻止原生菜单 + 进入二级详情', report.checks.rightClickEntry.probe.prevented === true && report.checks.rightClickEntry.level === 'detail' && Boolean(report.checks.rightClickEntry.object), report.checks.rightClickEntry);

  // Esc（二级详情 → 当日列表）→ Esc（关闭面板 + 焦点归还触发格 = 今天）
  await pressKey('Escape', 0, 460);
  report.checks.esc1 = await evaluate(`(() => ({ level: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-level') ?? null, open: Boolean(document.querySelector('[data-calendar-detail-panel]')) }))()`);
  assert('Esc #1: 二级详情 → 当日列表（面板仍开）', report.checks.esc1.open && report.checks.esc1.level === 'list', report.checks.esc1);
  await pressKey('Escape', 0, 520);
  report.checks.esc2 = await evaluate(`(() => ({
    open: Boolean(document.querySelector('[data-calendar-detail-panel]')),
    focused: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null,
    selected: document.querySelector('[data-calendar-month-grid] [data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null,
  }))()`);
  assert('Esc #2: 关闭面板 + 选中态清除 + 焦点归还触发格', report.checks.esc2.open === false && report.checks.esc2.focused === todayKey && report.checks.esc2.selected === null, report.checks.esc2);

  // 右键类型图标 → 展开面板并按该类型筛选（今天格有 todo / event / bill / contact / note）
  const typeIcon = await evaluate(`(() => { const b = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-type-group]'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), spec: b.getAttribute('data-calendar-spec') }; })()`);
  await installCtxProbe();
  await rightClickAt(typeIcon.x, typeIcon.y, 700);
  report.checks.rightClickTypeIcon = await evaluate(`(() => ({
    probe: window.__ctxProbe,
    panelOpen: Boolean(document.querySelector('[data-calendar-detail-panel]')),
    filterSpec: document.querySelector('[data-calendar-detail-panel] [data-calendar-day-type-panel]')?.getAttribute('data-calendar-day-type-panel') ?? null,
    clearBtn: Boolean(document.querySelector('[data-calendar-day-type-clear]')),
  }))()`);
  await shotRecord('pc-1440x900-right-click-type-icon');
  assert('right-click type icon → 阻止原生菜单 + 展开面板 + 按该类型筛选', report.checks.rightClickTypeIcon.probe.prevented === true && report.checks.rightClickTypeIcon.panelOpen && report.checks.rightClickTypeIcon.filterSpec === typeIcon.spec && report.checks.rightClickTypeIcon.clearBtn, { icon: typeIcon.spec, ...report.checks.rightClickTypeIcon });
  // 关闭（Esc）并确认焦点归还类型图标
  await pressKey('Escape', 0, 520);
  report.checks.afterTypeEsc = await evaluate(`(() => ({ open: Boolean(document.querySelector('[data-calendar-detail-panel]')), focusedSpec: document.activeElement?.getAttribute?.('data-calendar-spec') ?? null }))()`);
  assert('Esc 关闭类型筛选面板 + 焦点归还类型图标', report.checks.afterTypeEsc.open === false && report.checks.afterTypeEsc.focusedSpec === typeIcon.spec, report.checks.afterTypeEsc);

  // ══ 3. 键盘可达（月视图）═══════════════════════════════════════════════
  // 聚焦今天日期格（真实键盘事件驱动）
  await evaluate(`(() => { const b = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-date]'); b?.focus(); return Boolean(b); })()`);
  await sleep(160);
  // Enter 打开面板
  const afterEnter = await pressKey('Enter', 0, 620);
  report.checks.kbEnter = await evaluate(`(() => ({
    open: Boolean(document.querySelector('[data-calendar-detail-panel]')),
    selected: document.querySelector('[data-calendar-month-grid] [data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null,
    ariaLabel: document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-date]')?.getAttribute('aria-label') ?? null,
    ariaPressed: document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-date]')?.getAttribute('aria-pressed') ?? null,
    focusKey: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null,
  }))()`);
  assert('Enter 打开面板（= 点击）', afterEnter.key === todayKey && report.checks.kbEnter.open && report.checks.kbEnter.selected === todayKey, report.checks.kbEnter);
  assert('aria-label = `<日期> <周X> · N 项` + aria-pressed=true', new RegExp(`^${todayKey} 周[一二三四五六日] · \\d+ 项$`).test(report.checks.kbEnter.ariaLabel || '') && report.checks.kbEnter.ariaPressed === 'true', report.checks.kbEnter);

  // 焦点环（2px accent 50%：--sg-shadow-focus）在日期数字圆上
  report.checks.kbFocusRing = await evaluate(`(() => {
    const cell = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"]');
    const num = cell?.querySelector('[data-calendar-daynum]');
    const cs = num ? getComputedStyle(num) : null;
    return { boxShadow: cs ? cs.boxShadow : null };
  })()`);
  assert('焦点可见环（日期数字圆 box-shadow 非 none）', Boolean(report.checks.kbFocusRing.boxShadow && report.checks.kbFocusRing.boxShadow !== 'none'), report.checks.kbFocusRing);

  // ←/→ ±1 日（面板展开 → 选中日同步）
  const nextDayKey = await evaluate(`(() => { const d = new Date(${nowDate.getFullYear()}, ${nowDate.getMonth()}, ${nowDate.getDate()}); d.setDate(d.getDate() + 1); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()`);
  const afterArrowRight = await pressKey('ArrowRight', 0, 320);
  report.checks.kbArrowRight = await evaluate(`(() => ({
    focusKey: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null,
    selected: document.querySelector('[data-calendar-month-grid] [data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null,
    panelDay: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-day') ?? null,
  }))()`);
  assert('ArrowRight: 焦点 +1 日，选中日与面板同步', afterArrowRight.key === nextDayKey && report.checks.kbArrowRight.selected === nextDayKey && report.checks.kbArrowRight.panelDay === nextDayKey, { expected: nextDayKey, got: report.checks.kbArrowRight });

  // ArrowDown ±7 日（可能跨月 → 自动翻月并保持焦点）
  const plus7Key = await evaluate(`(() => { const d = new Date(${nowDate.getFullYear()}, ${nowDate.getMonth()}, ${nowDate.getDate()}); d.setDate(d.getDate() + 8); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()`);
  const afterArrowDown = await pressKey('ArrowDown', 0, 420);
  report.checks.kbArrowDown = await evaluate(`(() => ({
    focusKey: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null,
    title: document.querySelector('[data-calendar-title]')?.textContent?.trim() ?? null,
    selected: document.querySelector('[data-calendar-month-grid] [data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null,
  }))()`);
  assert('ArrowDown: 焦点 +7 日（跨月自动翻页并保持焦点，选中同步）', afterArrowDown.key === plus7Key && report.checks.kbArrowDown.selected === plus7Key, { expected: plus7Key, got: report.checks.kbArrowDown });

  // Home / End 行首尾
  const rowStartKey = await evaluate(`(() => { const k = document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date'); if (!k) return null; const [y, m, dd] = k.split('-').map(Number); const d = new Date(y, m - 1, dd); const iso = (d.getDay() + 6) % 7; d.setDate(d.getDate() - iso); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()`);
  const afterHome = await pressKey('Home', 0, 360);
  assert('Home: 行首（周一）', afterHome.key === rowStartKey, { expected: rowStartKey, got: afterHome.key });
  const rowEndKey = await evaluate(`(() => { const k = document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date'); if (!k) return null; const [y, m, dd] = k.split('-').map(Number); const d = new Date(y, m - 1, dd); const iso = (d.getDay() + 6) % 7; d.setDate(d.getDate() + (6 - iso)); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })()`);
  const afterEnd = await pressKey('End', 0, 360);
  assert('End: 行尾（周日）', afterEnd.key === rowEndKey, { expected: rowEndKey, got: afterEnd.key });

  // PageDown / PageUp 换月（同日，跨月自动翻页并保持焦点）
  const pageDownTarget = await evaluate(`(() => { const k = document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date'); if (!k) return null; const [y, m, dd] = k.split('-').map(Number); const ty = y + Math.floor(m / 12); const tm = m % 12; const last = new Date(ty, tm + 1, 0).getDate(); const d = new Date(ty, tm, Math.min(dd, last)); const p = (n) => String(n).padStart(2, '0'); return { key: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), year: d.getFullYear(), month: d.getMonth() + 1 }; })()`);
  const afterPageDown = await pressKey('PageDown', 0, 460);
  report.checks.kbPageDown = await evaluate(`(() => ({ focusKey: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null, title: document.querySelector('[data-calendar-title]')?.textContent?.trim() ?? null, selected: document.querySelector('[data-calendar-month-grid] [data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null }))()`);
  assert('PageDown: 下一月同日 + 自动翻页保持焦点', afterPageDown.key === pageDownTarget.key && (report.checks.kbPageDown.title || '').includes(`${pageDownTarget.year} 年 ${pageDownTarget.month} 月`), { expected: pageDownTarget, got: report.checks.kbPageDown });
  const afterPageUp = await pressKey('PageUp', 0, 460);
  assert('PageUp: 回上一月同日', afterPageUp.key === (afterEnd.key || ''), { expected: afterEnd.key, got: afterPageUp.key });

  // Esc 关闭（焦点归还触发格）
  const beforeEscKey = await evaluate(`document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null`);
  await pressKey('Escape', 0, 520);
  report.checks.kbEsc = await evaluate(`(() => ({ open: Boolean(document.querySelector('[data-calendar-detail-panel]')), focusKey: document.activeElement?.closest?.('[data-calendar-date]')?.getAttribute('data-calendar-date') ?? null }))()`);
  assert('Esc 关闭面板 + 焦点留在触发格', report.checks.kbEsc.open === false && report.checks.kbEsc.focusKey === beforeEscKey, { beforeEscKey, ...report.checks.kbEsc });
  // 回到当前月（今天）
  await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
  await sleep(520);
  await pressKey('Escape', 0, 460);

  // Tab 顺序 / 面板内焦点陷阱：打开今天面板 → 面板内最后一个可聚焦元素 Tab → 回到面板内第一个
  await evaluate(`(() => { const b = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-date]'); b?.click(); return true; })()`);
  await sleep(560);
  report.checks.kbTrap = await evaluate(`(async () => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return null;
    const sel = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const list = [...panel.querySelectorAll(sel)].filter(el => el.getClientRects().length > 0 && !el.closest('[hidden]'));
    if (list.length < 2) return { count: list.length };
    const first = list[0], last = list[list.length - 1];
    last.focus();
    const lastTag = last.getAttribute('data-calendar-detail-entry') ? 'entry' : (last.getAttribute('data-calendar-detail-close') !== null ? 'close' : 'other');
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    const afterForward = document.activeElement === first ? 0 : list.indexOf(document.activeElement);
    first.focus();
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    const afterBackward = document.activeElement === last ? list.length - 1 : list.indexOf(document.activeElement);
    return { count: list.length, lastTag, afterForward, afterBackward, lastIndex: list.length - 1 };
  })()`);
  assert('面板内 Tab 焦点陷阱（末→首 / Shift+Tab 首→末）', report.checks.kbTrap && report.checks.kbTrap.count >= 2 && report.checks.kbTrap.afterForward === 0 && report.checks.kbTrap.afterBackward === report.checks.kbTrap.lastIndex, report.checks.kbTrap);
  await pressKey('Escape', 0, 460);
  await moveAway();

  // ══ 4. 周视图可用性（P1-4）═════════════════════════════════════════════
  report.checks.tierWeek = await clickTier('周');
  await sleep(420);
  await moveAway();
  report.checks.weekFirst = await weekMetrics();
  await shotRecord('pc-1440x900-week');
  // 首屏滚动目标：今天在周内 → max(08:00, now−1h)
  const nowDash = new Date();
  const nowMinutes = nowDash.getHours() * 60 + nowDash.getMinutes();
  const expectMinute = Math.max(480, nowMinutes - 60);
  const rawTarget = report.checks.weekFirst.axisTop + (expectMinute / 60) * 48;
  const maxScrollW = report.checks.weekFirst.scroller.scrollH - report.checks.weekFirst.scroller.clientH;
  const expectScrollTop = Math.min(rawTarget, maxScrollW);
  const effectiveMinute = ((report.checks.weekFirst.scroller.scrollTop - report.checks.weekFirst.axisTop) / 48) * 60;
  report.checks.weekFirst.expected = { expectMinute, rawTarget: Math.round(rawTarget * 10) / 10, maxScroll: maxScrollW, expectScrollTop: Math.round(expectScrollTop * 10) / 10, effectiveMinute: Math.round(effectiveMinute * 10) / 10 };
  assert('周视图首屏滚动到工作时段（max(08:00, now−1h)，内容不足时贴底）', Math.abs(report.checks.weekFirst.scroller.scrollTop - expectScrollTop) <= 3 && (Math.abs(effectiveMinute - expectMinute) <= 60 || (expectMinute >= 480 && Math.abs(effectiveMinute - 480) <= 60)), report.checks.weekFirst.expected);
  assert('周视图 14–16 点事件完整可见', report.checks.weekFirst.targetBlock && report.checks.weekFirst.targetBlock.visible && report.checks.weekFirst.targetBlock.h >= 90, report.checks.weekFirst.targetBlock);
  assert('周视图 7 列全可见 / 块不越列 / 一页 / 无横向溢出', report.checks.weekFirst.colCount === 7 && report.checks.weekFirst.colsVisible === 7 && report.checks.weekFirst.blocksOutOfColumn === 0 && report.checks.weekFirst.onePage && report.checks.weekFirst.noHorizontalOverflow && report.checks.weekFirst.panelVsMainOverlapPx === 0, report.checks.weekFirst);
  assert('周视图事件块：title 全文 + 两行（标题 14/500 + 时间·地点）+ 无裸裁切', report.checks.weekFirst.truncatedWithoutTitle === 0 && report.checks.weekFirst.blockTwoLine.every(b => b.title && b.ariaLabel && b.titleFont && (b.titleFont.size === '14px' || b.titleFont.size === '12px') && b.titleFont.weight === '500') && report.checks.weekFirst.blockTwoLine.some(b => b.hasMeta && b.meta.includes('–')) && report.checks.weekFirst.blockTwoLine.filter(b => b.h >= 64).every(b => b.titleFont.size === '14px'), report.checks.weekFirst.blockTwoLine);
  assert('全天行账单金额缩写 ¥1,280（不截断到小数点；语义在 title）', report.checks.weekFirst.billBadge && report.checks.weekFirst.billBadge.text.includes('¥1,280') && !/1,280\.0/.test(report.checks.weekFirst.billBadge.text) && !report.checks.weekFirst.billBadge.truncated && (report.checks.weekFirst.billBadge.title || '').includes('¥1,280'), report.checks.weekFirst.billBadge);

  // 切换月↔周保留 scrollTop
  await evaluate(`(() => { const el = document.querySelector('[data-calendar-week-scroll]'); if (!el) return 0; el.scrollTop = 300; el.dispatchEvent(new Event('scroll')); return el.scrollTop; })()`);
  await sleep(200);
  const savedScroll = await evaluate(`Math.round(document.querySelector('[data-calendar-week-scroll]')?.scrollTop ?? 0)`);
  await clickTier('月');
  await sleep(360);
  await clickTier('周');
  await sleep(460);
  report.checks.weekScrollRetained = await evaluate(`Math.round(document.querySelector('[data-calendar-week-scroll]')?.scrollTop ?? -1)`);
  assert('切换月↔周保留 scrollTop', Math.abs(report.checks.weekScrollRetained - savedScroll) <= 2 && savedScroll === 300, { savedScroll, retained: report.checks.weekScrollRetained });

  // 周视图事件块右键 → 面板二级详情（窄列）
  const weekBlockCenter = await evaluate(`(() => {
    const el = [...document.querySelectorAll('[data-calendar-week-block]')].find(b => (b.getAttribute('title') || '').includes('周视图可用性走查'));
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + Math.min(20, r.height / 2)) };
  })()`);
  await installCtxProbe();
  await rightClickAt(weekBlockCenter.x, weekBlockCenter.y, 780);
  report.checks.rightClickWeekBlock = await evaluate(`(() => ({
    probe: window.__ctxProbe,
    level: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-level') ?? null,
    object: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-object') ?? null,
  }))()`);
  await moveAway();
  report.checks.weekOpenPanel = await weekMetrics();
  await shotRecord('pc-1440x900-week-panel-open');
  assert('right-click week block → 阻止原生菜单 + 二级详情', report.checks.rightClickWeekBlock.probe.prevented === true && report.checks.rightClickWeekBlock.level === 'detail' && report.checks.rightClickWeekBlock.object === 'item141_event_1', report.checks.rightClickWeekBlock);
  assert('周视图面板展开：列宽收窄（~96）/ 窄列去图标 / 块 title 全文保留 / 无重叠 / 无横向溢出 / 一页', report.checks.weekOpenPanel.colWidth <= 110 && report.checks.weekOpenPanel.narrowBlocks > 0 && report.checks.weekOpenPanel.colsVisible === 7 && report.checks.weekOpenPanel.blocksOutOfColumn === 0 && report.checks.weekOpenPanel.truncatedWithoutTitle === 0 && report.checks.weekOpenPanel.panelVsMainOverlapPx === 0 && report.checks.weekOpenPanel.onePage && report.checks.weekOpenPanel.noHorizontalOverflow, { colWidth: report.checks.weekOpenPanel.colWidth, narrowBlocks: report.checks.weekOpenPanel.narrowBlocks, cols: report.checks.weekOpenPanel.colsVisible, overlap: report.checks.weekOpenPanel.panelVsMainOverlapPx, twoLine: report.checks.weekOpenPanel.blockTwoLine });

  // 1440×700 / 1024×640：周视图 + 面板展开（无重叠 / 无横向溢出 / 无裸裁切 / 一页）
  for (const [w, h] of [[1440, 700], [1024, 640]]) {
    await setViewport(w, h, false);
    await sleep(480);
    // 保持周视图 + 面板展开（若关闭则右键事件块再打开）
    report.checks[`${w}x${h}WeekOpenPanel`] = await weekMetrics();
    const openCell = await evaluate(`Boolean(document.querySelector('[data-calendar-detail-panel]'))`);
    if (!openCell) {
      await rightClickAt(weekBlockCenter.x, weekBlockCenter.y, 780);
      report.checks[`${w}x${h}WeekOpenPanel`] = await weekMetrics();
    }
    await moveAway();
    await shotRecord(`pc-${w}x${h}-week-panel-open`);
    const m = report.checks[`${w}x${h}WeekOpenPanel`];
    const panelNow = await evaluate(`Boolean(document.querySelector('[data-calendar-detail-panel]'))`);
    assert(`${w}x${h} 周视图 + 面板展开：无重叠 / 7 列 / 无裸裁切 / 无横向溢出 / 一页`, panelNow && m.panelVsMainOverlapPx === 0 && m.colsVisible === 7 && m.blocksOutOfColumn === 0 && m.truncatedWithoutTitle === 0 && m.noHorizontalOverflow && m.onePage && m.colWidth >= 60, { panelNow, colWidth: m.colWidth, cols: m.colsVisible, overlap: m.panelVsMainOverlapPx, truncated: m.truncatedWithoutTitle, hOverflow: m.noHorizontalOverflow, onePage: m.onePage });
  }
  // 月视图矮/窄视口：默认 + 展开 + 关闭
  for (const [w, h] of [[1440, 700], [1024, 640]]) {
    await setViewport(w, h, false);
    await sleep(400);
    await clickTier('月');
    await sleep(420);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(420);
    await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
    await sleep(520);
    await moveAway();
    report.checks[`${w}x${h}MonthOpen`] = await monthMetrics();
    await shotRecord(`pc-${w}x${h}-month-panel-open`);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(520);
    report.checks[`${w}x${h}MonthDefault`] = await monthMetrics();
    await shotRecord(`pc-${w}x${h}-month-default`);
    const mo = report.checks[`${w}x${h}MonthOpen`];
    const md = report.checks[`${w}x${h}MonthDefault`];
    assert(`${w}x${h} 月视图默认 + 展开：7 列零遮挡 / overlap0 / clipped0 / 一页 / 无横向溢出`, mo.gridColumns.visibleColumns === 7 && mo.gridColumns.cellsCoveredByPanel === 0 && mo.maxOverlapPx <= 0.5 && mo.clippedParts === 0 && mo.onePage && mo.noHorizontalOverflow && md.gridColumns.visibleColumns === 7 && md.panel === null && md.onePage && md.noHorizontalOverflow, { open: mo.gridColumns, overlap: mo.maxOverlapPx, clipped: mo.clippedParts, onePage: mo.onePage });
  }

  // ══ 5. 深色主题（1440×900）═══════════════════════════════════════════
  await setViewport(1440, 900, false);
  await sleep(360);
  await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
  await sleep(460);
  await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
  await sleep(420);
  report.checks.darkToggle = await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); await new Promise(r => setTimeout(r, 560)); return document.documentElement.classList.contains('dark'); })()`);
  await moveAway();
  report.checks.darkMonthDefault = await monthMetrics();
  await shotRecord('pc-1440x900-dark-default');
  await evaluate(`(() => { document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${todayKey}"] [data-calendar-date]')?.click(); return true; })()`);
  await sleep(640);
  await moveAway();
  report.checks.darkMonthOpen = await monthMetrics();
  await shotRecord('pc-1440x900-dark-panel-open');
  await clickTier('周');
  await sleep(560);
  await moveAway();
  report.checks.darkWeek = await weekMetrics();
  await shotRecord('pc-1440x900-dark-week');
  assert('深色主题：月默认/展开 + 周视图均一页 / 无横向溢出 / 7 列 / overlap0', report.checks.darkToggle === true && report.checks.darkMonthDefault.onePage && report.checks.darkMonthOpen.onePage && report.checks.darkMonthOpen.gridColumns.visibleColumns === 7 && report.checks.darkMonthOpen.maxOverlapPx <= 0.5 && report.checks.darkWeek.onePage && report.checks.darkWeek.colsVisible === 7 && report.checks.darkWeek.noHorizontalOverflow, { dark: report.checks.darkToggle, def: report.checks.darkMonthDefault.onePage, open: report.checks.darkMonthOpen.gridColumns, week: report.checks.darkWeek.colsVisible });
  await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); await new Promise(r => setTimeout(r, 480)); return true; })()`);
  await clickTier('月');
  await sleep(360);
  await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
  await sleep(360);

  // ══ 6. 手机 390×844（紧凑月历 + Sheet，不渲染右栏）════════════════════
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTab = await evaluate(`(async () => { const b = document.querySelector('[data-mobile-tab="calendar"]'); if (!b) return 'no-tab'; b.click(); await new Promise(r => setTimeout(r, 760)); return b.textContent.trim().slice(0, 16); })()`);
  await sleep(360);
  await moveAway();
  report.checks.mobileDefault = await monthMetrics();
  await shotRecord('mobile-390x844-default');
  const mobileTap = await evaluate(`(() => { const c = document.querySelector('[data-calendar-cell="${todayKey}"]'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 14) }; })()`);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: mobileTap.x, y: mobileTap.y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(760);
  report.checks.mobileSheet = await evaluate(`(async () => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    return {
      open: Boolean(sheet),
      rows: sheet ? sheet.querySelectorAll('[data-calendar-day-item]').length : 0,
      panelPresent: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      compactCells: document.querySelectorAll('[data-calendar-compact] [data-calendar-cell]').length,
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      ariaLabel: document.querySelector('[data-calendar-cell="${todayKey}"] [data-calendar-date]')?.getAttribute('aria-label') ?? null,
      ariaPressed: document.querySelector('[data-calendar-cell="${todayKey}"] [data-calendar-date]')?.getAttribute('aria-pressed') ?? null,
    };
  })()`);
  await shotRecord('mobile-390x844-day-sheet');
  assert('手机：紧凑月历 42 格 + 点日期 Sheet（不渲染右栏）+ 一页 / 无横向溢出', report.checks.mobileTab !== 'no-tab' && report.checks.mobileDefault.cellCount === 42 && report.checks.mobileSheet.open && report.checks.mobileSheet.rows > 0 && report.checks.mobileSheet.panelPresent === false && report.checks.mobileSheet.compactCells === 42 && report.checks.mobileSheet.onePage && report.checks.mobileSheet.noHorizontalOverflow, report.checks.mobileSheet);
  assert('手机 aria-label / aria-pressed 正确', new RegExp(`^${todayKey} 周[一二三四五六日] · \\d+ 项$`).test(report.checks.mobileSheet.ariaLabel || '') && report.checks.mobileSheet.ariaPressed === 'true', report.checks.mobileSheet);
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y: 25, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(560);
  report.checks.mobileDarkToggle = await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar], [data-mobile-theme-toggle]')?.click(); await new Promise(r => setTimeout(r, 560)); return document.documentElement.classList.contains('dark'); })()`);
  await moveAway();
  report.checks.mobileDark = await evaluate(`(() => ({ dark: document.documentElement.classList.contains('dark'), onePage: document.documentElement.scrollHeight <= innerHeight + 1, noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1, cells: document.querySelectorAll('[data-calendar-compact] [data-calendar-cell]').length }))()`);
  await shotRecord('mobile-390x844-dark');
  assert('手机深色：一页 / 无横向溢出 / 42 格', report.checks.mobileDarkToggle === true && report.checks.mobileDark.onePage && report.checks.mobileDark.noHorizontalOverflow && report.checks.mobileDark.cells === 42, report.checks.mobileDark);

  report.summary = { passed, failed: failures.length };
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`\n[item141] assertions: ${passed} passed, ${failures.length} failed, shots: ${report.shots.length}`);
  if (failures.length > 0) {
    console.error(JSON.stringify(failures, null, 2));
    throw new Error(`${failures.length} assertion(s) failed`);
  }
}

main()
  .then(() => {
    ws?.close();
    chrome.kill();
    serverProc?.kill();
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    ws?.close();
    chrome.kill();
    serverProc?.kill();
    process.exit(1);
  });
