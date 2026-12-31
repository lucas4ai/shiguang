/**
 * Item 134 验收实测（v3.0 阶段 2 · DataView 基座 + 待办试点 · 无依赖 CDP 脚本）。
 *
 * 自包含：未传 `--base-url` 时在独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）启动 `server.js`
 * （需先 `pnpm build`），并调用 `scripts/seed-item112.mjs` 灌入基础种子，再追加 Item 134 待办种子；
 * 绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 旧偏好迁移：预置 `appflowy_views_v1` + `shiguang_columns_todo` + `shiguang_board_todo` → 进入待办页
 *     自动写 `data_views_v2`，视图 / 列顺序 / 折叠列保留；随后重置为干净默认态；
 *  B. 六视图（table/board/gallery/list/feed/timeline）全部可用 + 文本零 raw 枚举 / ISO / [object Object]；
 *  C. 四类拖拽实测：列重排 / 列宽拖拽（含双击自适应）/ 行顺序拖拽 / 看板跨列拖拽（写回状态并移动卡片），
 *     拖拽过程中实时出现落位指示（截图），reload 后保持；键盘抓取 / 放下 + aria-live 播报；
 *  D. 视图管理：新增 / 重命名 / 复制 / 删除 + reload 持久化；内置视图不可删；
 *  E. 面板：筛选（含派生「已逾期」）/ 排序（≤3 级）/ 字段配置（派生不列 + 拖拽 + 密度 36→32）；
 *  F. 布局铁律：无内联新建输入；底部 composer 落底；一页不滚动（只有内容区滚动）；
 *  G. 手机 390×844 降级卡片列表可用；
 *  H. 截图存档 `docs/design/ui-item134-shots/` + metrics.json。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item134-cdp.mjs
 *   node scripts/verify-item134-cdp.mjs --out docs/design/ui-item134-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item134-shots'));
fs.mkdirSync(outDir, { recursive: true });

let baseUrl = arg('--base-url', '').replace(/\/$/, '');
let serverProc = null;
let dataDir = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TODO_URN = 'urn:shiguang:object:todo:1';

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

async function api(pathname, method = 'GET', body) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${method} ${pathname} ${res.status} ${await res.text()}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

if (!baseUrl) {
  if (!fs.existsSync(path.join(root, 'server.js'))) {
    throw new Error('server.js 不存在：请先 pnpm build，或传 --base-url 指向隔离实例');
  }
  const port = 3620 + Math.floor(Math.random() * 300);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item134-data-'));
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
  console.log(`[item134] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item134] baseUrl=${baseUrl}`);

// ── 追加 Item 134 待办种子（覆盖 4 状态 / 子任务 / 标签 / 循环 / 备注） ─────
function todoObject(id, payload) {
  return {
    object_id: id,
    spec_urn: TODO_URN,
    schema_version: '1.1.0',
    raw_entry_ids: [],
    tags: payload.tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload: { priority: 'medium', ...payload },
    field_locks: {},
    version_hlc: `30000000${String(id.length).padStart(5, '0')}-00001-item134`,
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
  };
}
const extraTodos = [
  todoObject('v134_todo_progress', {
    title: '搭建 DataView 基座并接入待办试点',
    status: 'in_progress',
    priority: 'high',
    due_at: '2026-12-31T18:00:00+08:00',
    tags: ['看板', '组件'],
    subtasks: [
      { id: 's1', text: '列重排与列宽拖拽', done: true },
      { id: 's2', text: '看板跨列写回状态', done: false },
    ],
    notes: '第一行：统一六视图出口；第二行：拖拽实时落位指示。',
    recurrence_rule: { freq: 'weekly', interval: 1, byweekday: [5], start_at: '2026-12-01T09:00:00+08:00' },
  }),
  todoObject('v134_todo_done', {
    title: '梳理阶段 1 共享层 token 与 fieldDisplay',
    status: 'done',
    priority: 'low',
    due_at: '2026-12-29T10:00:00+08:00',
    tags: ['已完成'],
    subtasks: [],
  }),
  todoObject('v134_todo_cancelled', {
    title: '旧的 AppFlowy 六视图入口下线（已取消）',
    status: 'cancelled',
    priority: 'medium',
    due_at: '2026-12-28T09:00:00+08:00',
    tags: ['清理'],
    subtasks: [],
  }),
];
for (const obj of extraTodos) {
  await api('/api/repo/objects', 'POST', obj);
}
console.log('[item134] extra todo seeds upserted');

// ── Chrome + CDP ──────────────────────────────────────────────────────────
const cdpPort = 9500 + Math.floor(Math.random() * 250);
const userDataDir = path.join(os.tmpdir(), `shiguang-item134-cdp-${Date.now()}`);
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
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

let wsUrl = null;
for (let i = 0; i < 100; i += 1) {
  try {
    const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
    const page = (await res.json()).find((t) => t.type === 'page');
    if (page?.webSocketDebuggerUrl) {
      wsUrl = page.webSocketDebuggerUrl;
      break;
    }
  } catch {
    /* retry */
  }
  await sleep(150);
}
if (!wsUrl) throw new Error('devtools endpoint not ready');

const ws = new WebSocket(wsUrl);
await new Promise((resolve) => ws.addEventListener('open', resolve));
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
});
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
const shots = [];
async function shot(name, note) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  shots.push({ name, note });
  return name;
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(360);
};
const moveTo = async (x, y, buttons = 0) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons });
  await sleep(90);
};
const dismissToast = () =>
  evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item134=${tag}&t=${Date.now()}` });
  await sleep(2600);
  await dismissToast();
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(420);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 760, y: 300, button: 'none', buttons: 0 });
  await sleep(260);
};
async function openTodoMobile() {
  await evaluate(`(async () => {
    const tab = document.querySelector('[data-mobile-tab="objects"]');
    if (!tab) throw new Error('mobile objects tab missing');
    tab.click();
    await new Promise(r => setTimeout(r, 500));
    const el = document.querySelector('[data-mobile-object-type="todo"]');
    if (!el) throw new Error('mobile todo entry missing');
    el.click();
    await new Promise(r => setTimeout(r, 900));
    return true;
  })()`);
  await dismissToast();
  await sleep(500);
}
async function openTodo(tag) {
  await hoverSidebar();
  await evaluate(`(async () => {
    const el = document.querySelector('aside [role=tab][aria-label="待办"]');
    if (!el) throw new Error('todo nav missing');
    el.click();
    await new Promise(r => setTimeout(r, 900));
    return true;
  })()`);
  await moveAway();
  await dismissToast();
  await sleep(500);
  if (tag) await shot(tag, '待办页');
}
async function clickView(viewId) {
  await evaluate(`(async () => {
    const tab = document.querySelector('[data-dataview-tab="${viewId}"]');
    if (!tab) throw new Error('view tab missing: ${viewId}');
    tab.click();
    await new Promise(r => setTimeout(r, 520));
    return true;
  })()`);
}
async function mouseDrag(start, end, opts = {}) {
  await moveTo(start.x, start.y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: start.x, y: start.y, button: 'left', buttons: 1, clickCount: 1 });
  const steps = opts.steps ?? 14;
  for (let i = 1; i <= steps; i += 1) {
    const x = Math.round(start.x + ((end.x - start.x) * i) / steps);
    const y = Math.round(start.y + ((end.y - start.y) * i) / steps);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
    await sleep(opts.stepDelay ?? 35);
  }
  await sleep(140);
  if (opts.during) await opts.during();
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: end.x, y: end.y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(opts.settle ?? 800);
}
const rectOf = (selector) =>
  evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width/2, cy: r.y + r.height/2 }; })()`);

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  checks: {},
  views: {},
  drag: {},
  panels: {},
  layout: {},
  mobile: {},
  migration: {},
  shots: [],
};
const errors = [];

// ── A. 旧偏好迁移（先预置 v1 + legacy 列/看板偏好，再进入待办页） ──────────
const legacyV1 = {
  version: 1,
  views: {
    [TODO_URN]: [
      {
        id: 'af_legacy_view',
        name: '旧看板',
        type: 'case-board-placeholder',
        sorts: [],
        filters: [],
        combinator: 'and',
        search: '',
        settings: { hiddenFields: ['tags'], fieldOrder: ['title', 'priority', 'due_at', 'status', 'subtasks'], groupBy: 'status', dateField: 'due_at', cardSize: 'comfortable' },
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  },
};
legacyV1.views[TODO_URN][0].type = 'board';
await api('/api/repo/meta/appflowy_views_v1', 'PUT', { value: legacyV1 });
// 确保 v2 不存在（重置为无效 / null）
await api('/api/repo/meta/data_views_v2', 'PUT', { value: null });

await setViewport(1440, 900, false);
await load('migration');
await evaluate(`(() => {
  window.localStorage.setItem('shiguang_columns_todo', JSON.stringify({ order: ['title','priority','due_at','status','subtasks','recurrence'], hidden: ['tags'] }));
  window.localStorage.setItem('shiguang_board_todo', JSON.stringify({ collapsedColumns: ['done'], cardFields: { priority: true, due: true, subtasks: true, tags: true, description: true }, density: 'comfortable' }));
  window.localStorage.removeItem('shiguang_view_${TODO_URN}');
  window.localStorage.removeItem('shiguang_field_order_v1');
  return true;
})()`);
await load('migration-2');
await hoverSidebar();
await evaluate(`(async () => {
  const el = document.querySelector('aside [role=tab][aria-label="待办"]');
  el.click();
  await new Promise(r => setTimeout(r, 1400));
  return true;
})()`);
await moveAway();
await sleep(700);
const metaAfterMigrate = await api('/api/repo/meta/data_views_v2');
const migrated = metaAfterMigrate?.value;
const todoViewsAfterMigrate = migrated?.views?.[TODO_URN] ?? [];
report.migration = {
  v2Written: Boolean(migrated && migrated.version === 2),
  viewIds: todoViewsAfterMigrate.map((v) => v.id),
  legacyViewKept: todoViewsAfterMigrate.some((v) => v.id === 'af_legacy_view' && v.type === 'board'),
  tableOrder: todoViewsAfterMigrate.find((v) => v.id === 'table')?.fields?.order ?? [],
  tableHidden: todoViewsAfterMigrate.find((v) => v.id === 'table')?.fields?.hidden ?? [],
  boardCollapsed: todoViewsAfterMigrate.find((v) => v.id === 'board')?.collapsedColumns ?? [],
  legacyTabVisible: await evaluate(`Boolean(document.querySelector('[data-dataview-tab="af_legacy_view"]'))`),
};
console.log('[item134] migration', JSON.stringify(report.migration));

// 重置为「干净默认态」：清空 v1 / v2 / legacy 键，重载后由 ensureBuiltinViews 写默认 6 视图
await api('/api/repo/meta/data_views_v2', 'PUT', { value: { version: 2, views: {} } });
await api('/api/repo/meta/appflowy_views_v1', 'PUT', { value: null });
await evaluate(`(() => {
  ['shiguang_columns_todo', 'shiguang_board_todo', 'shiguang_field_order_v1', 'shiguang_view_${TODO_URN}'].forEach((k) => window.localStorage.removeItem(k));
  return true;
})()`);
await load('clean');
await openTodo();
const cleanViews = await api('/api/repo/meta/data_views_v2');
report.migration.cleanViewIds = (cleanViews?.value?.views?.[TODO_URN] ?? []).map((v) => v.id);

// ── B. 六视图 + 零 raw 值 ─────────────────────────────────────────────────
const RAW_PATTERNS = [
  { name: 'object-object', re: /\[object Object\]/ },
  { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
  { name: 'enum-open', re: /\bopen\b/ },
  { name: 'enum-in_progress', re: /\bin_progress\b/ },
  { name: 'enum-done', re: /\bdone\b/ },
  { name: 'enum-cancelled', re: /\bcancelled\b/ },
  { name: 'enum-high', re: /\bhigh\b/ },
  { name: 'enum-medium', re: /\bmedium\b/ },
  { name: 'enum-low', re: /\blow\b/ },
  { name: 'enum-urgent', re: /\burgent\b/ },
  { name: 'enum-normal', re: /\bnormal\b/ },
];
const RAW_SCAN = `(() => {
  const root = document.querySelector('[data-dataview]');
  const text = root ? root.innerText : '';
  return { text, len: text.length };
})()`;
const FONT_SCAN = `(() => {
  const allowed = new Set(['11px','12px','14px','16px','18px','20px']);
  const counts = {}; const bad = [];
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
    counts[cs.fontSize] = (counts[cs.fontSize] || 0) + 1;
    if (!allowed.has(cs.fontSize)) bad.push({ tag: el.tagName, cls: (el.className||'').toString().slice(0,50), size: cs.fontSize, text: text.trim().slice(0,20) });
  }
  return { counts, sizeSet: Object.keys(counts).sort((a,b)=>parseFloat(a)-parseFloat(b)), badCount: bad.length, badSamples: bad.slice(0,6) };
})()`;

const viewIds = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'];
for (const viewId of viewIds) {
  await clickView(viewId);
  const scanText = await evaluate(RAW_SCAN);
  const matches = [];
  for (const p of RAW_PATTERNS) {
    const m = scanText.text.match(p.re);
    if (m) matches.push({ pattern: p.name, sample: m[0] });
  }
  const info = await evaluate(`(() => {
    const root = document.querySelector('[data-dataview]');
    const body = document.querySelector('[data-dataview-body]');
    const visible = (sel) => [...document.querySelectorAll(sel)].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length;
    return {
      type: root?.getAttribute('data-dataview-view'),
      bodyTextLen: (body?.innerText || '').trim().length,
      rows: visible('[data-object-row]'),
      tableVisible: visible('[data-dataview-table-grid]'),
      cardsVisible: visible('[data-dataview-table-cards]'),
      boardCols: visible('[data-board-column]'),
      galleryCards: visible('[data-gallery-card]'),
      listRows: visible('[data-list-row]'),
      feedItems: visible('[data-feed-item]'),
      timelineItems: visible('[data-timeline-item]'),
      empty: visible('[data-dataview-empty]'),
    };
  })()`);
  report.views[viewId] = { ...info, rawMatches: matches };
  await shot(`pc-1440-light-view-${viewId}`, `PC 浅色 · ${viewId} 视图`);
  await sleep(120);
}
const fontScanTodo = await evaluate(FONT_SCAN);
report.fontScale = fontScanTodo;

// ── C1. 列拖拽重排（表格） ────────────────────────────────────────────────
await clickView('table');
const colOrder = () =>
  evaluate(`[...document.querySelectorAll('[data-dataview-header] th[data-column-key]')].map(th => th.getAttribute('data-column-key'))`);
const beforeCols = await colOrder();
const dragColKey = beforeCols[2];
const targetColKey = beforeCols[1];
const startColHandle = await rectOf(`[data-column-key="${dragColKey}"] [data-drag-handle]`);
const targetColRect = await rectOf(`[data-column-key="${targetColKey}"]`);
let colIndicatorDuring = null;
await mouseDrag(
  { x: startColHandle.cx, y: startColHandle.cy },
  { x: targetColRect.x + 8, y: startColHandle.cy },
  {
    during: async () => {
      colIndicatorDuring = await evaluate(`(() => {
        const ind = document.querySelector('[data-drop-indicator][data-col-drop]');
        const src = document.querySelector('[data-column-key="${dragColKey}"] [data-drag-handle]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(ind).backgroundColor, dragging: src?.getAttribute('data-dragging') === 'true' };
      })()`);
      await shot('pc-drag-01-column-reorder-indicator', '列拖拽重排 · 实时竖线落位指示（2px accent）');
    },
  }
);
const afterCols = await colOrder();
await load('after-col-drag');
await openTodo();
const afterColsReload = await colOrder();
report.drag.columnReorder = { before: beforeCols, after: afterCols, afterReload: afterColsReload, indicator: colIndicatorDuring };

// ── C2. 列宽拖拽 + 双击自适应 ─────────────────────────────────────────────
const resizeKey = 'status';
const widthOfStatus = () =>
  evaluate(`(() => { const th = document.querySelector('[data-column-key="${resizeKey}"]'); return th ? Math.round(th.getBoundingClientRect().width) : null; })()`);
const widthBefore = await widthOfStatus();
const resizeHandle = await rectOf(`[data-col-resize-handle="${resizeKey}"]`);
let resizeDuring = null;
await mouseDrag(
  { x: resizeHandle.x + 2, y: resizeHandle.cy },
  { x: resizeHandle.x + 72, y: resizeHandle.cy },
  {
    during: async () => {
      resizeDuring = await evaluate(`(() => {
        const ind = document.querySelector('[data-col-resize-indicator]');
        const tip = document.querySelector('[data-col-resize-tooltip]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, w: Math.round(r.width), h: Math.round(r.height), tooltip: tip?.textContent?.trim() ?? null };
      })()`);
      await shot('pc-drag-02-column-resize-indicator', '列宽拖拽 · 实时竖线 + px tooltip');
    },
  }
);
const widthAfterDrag = await widthOfStatus();
// 双击自适应
const resizeHandle2 = await rectOf(`[data-col-resize-handle="${resizeKey}"]`);
await moveTo(resizeHandle2.x + 2, resizeHandle2.cy);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: resizeHandle2.x + 2, y: resizeHandle2.cy, button: 'left', buttons: 1, clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: resizeHandle2.x + 2, y: resizeHandle2.cy, button: 'left', buttons: 0, clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: resizeHandle2.x + 2, y: resizeHandle2.cy, button: 'left', buttons: 1, clickCount: 2 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: resizeHandle2.x + 2, y: resizeHandle2.cy, button: 'left', buttons: 0, clickCount: 2 });
await sleep(700);
const widthAfterDblClick = await widthOfStatus();
await load('after-resize');
await openTodo();
const widthAfterReload = await widthOfStatus();
report.drag.columnResize = { key: resizeKey, before: widthBefore, afterDrag: widthAfterDrag, afterDblClick: widthAfterDblClick, afterReload: widthAfterReload, indicator: resizeDuring };

// ── C3. 行顺序拖拽（表格）+ 键盘抓取/放下 ─────────────────────────────────
const rowIds = () => evaluate(`[...document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')].map(tr => tr.getAttribute('data-row-id'))`);
const rowsBefore = await rowIds();
const dragRowId = rowsBefore[0];
const targetRowId = rowsBefore[1];
const rowHandle = await rectOf(`[data-row-id="${dragRowId}"] [data-drag-handle]`);
const targetRowRect = await rectOf(`[data-row-id="${targetRowId}"]`);
let rowIndicatorDuring = null;
await mouseDrag(
  { x: rowHandle.cx, y: rowHandle.cy },
  { x: rowHandle.cx, y: targetRowRect.y + targetRowRect.h - 6 },
  {
    during: async () => {
      rowIndicatorDuring = await evaluate(`(() => {
        const ind = document.querySelector('[data-drop-indicator][data-row-drop]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, h: Math.round(r.height), w: Math.round(r.width), bg: getComputedStyle(ind).backgroundColor };
      })()`);
      await shot('pc-drag-03-row-reorder-indicator', '行拖拽排序 · 实时横线落位指示');
    },
  }
);
const rowsAfter = await rowIds();
await load('after-row-drag');
await openTodo();
const rowsAfterReload = await rowIds();

// 键盘拖拽（表格行）：Space 拿起 → ArrowDown → Space 放下 + live region
const kbRowId = rowsAfterReload[0];
await evaluate(`(() => { const tr = document.querySelector('[data-row-id="${kbRowId}"]'); const h = tr?.querySelector('[data-drag-handle]'); h?.focus(); return Boolean(h); })()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(220);
const liveTexts = () => evaluate(`[...document.querySelectorAll('[data-drag-live-region]')].map(e => e.textContent || '').filter(Boolean).join(' | ')`);
const kbGrabMessage = await liveTexts();
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
await sleep(260);
const kbMoveMessage = await liveTexts();
const kbIndicator = await evaluate(`Boolean(document.querySelector('[data-drop-indicator][data-keyboard-drop]'))`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(700);
const rowsAfterKb = await rowIds();
report.drag.rowReorder = {
  before: rowsBefore,
  after: rowsAfter,
  afterReload: rowsAfterReload,
  indicator: rowIndicatorDuring,
  keyboard: { grab: kbGrabMessage, move: kbMoveMessage, indicatorShown: kbIndicator, after: rowsAfterKb, changed: rowsAfterKb.join('|') !== rowsAfterReload.join('|') },
};

// 列键盘拖拽：Space 拿起 → ArrowRight → Space 放下
const kbColKey = (await colOrder())[2];
await evaluate(`(() => { const h = document.querySelector('[data-column-key="${kbColKey}"] [data-drag-handle]'); h?.focus(); return Boolean(h); })()`);
for (const key of [' ', 'ArrowRight', ' ']) {
  const code = key === ' ' ? 'Space' : 'ArrowRight';
  const vk = key === ' ' ? 32 : 39;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
  await sleep(260);
}
await sleep(500);
const colsAfterKb = await colOrder();
report.drag.columnKeyboard = {
  key: kbColKey,
  before: rowsAfterReload.length ? afterColsReload : [],
  after: colsAfterKb,
  changed: colsAfterKb.join('|') !== afterColsReload.join('|'),
  live: await liveTexts(),
};

// ── C4. 看板跨列拖拽（写回状态）+ 看板键盘 ──────────────────────────────
await clickView('board');
const boardState = () =>
  evaluate(`(() => {
    const cols = [...document.querySelectorAll('[data-board-column]')];
    const out = {};
    for (const col of cols) {
      out[col.getAttribute('data-board-column')] = [...col.querySelectorAll('[data-board-card]')].map(c => c.getAttribute('data-board-card'));
    }
    return out;
  })()`);
const boardBefore = await boardState();
const dragCardId = boardBefore.open?.[0] ?? boardBefore.open?.[boardBefore.open.length - 1];
const cardHandle = await rectOf(`[data-board-card="${dragCardId}"] [data-drag-handle]`);
const targetColEl = await rectOf(`[data-board-column="in_progress"]`);
let boardDuring = null;
await mouseDrag(
  { x: cardHandle.cx, y: cardHandle.cy },
  { x: targetColEl.cx, y: targetColEl.y + 120 },
  {
    steps: 18,
    stepDelay: 45,
    settle: 1200,
    during: async () => {
      boardDuring = await evaluate(`(() => {
        const target = document.querySelector('[data-board-column="in_progress"]');
        const targetBorder = document.querySelector('[data-drop-target]');
        const line = document.querySelector('[data-drop-indicator][data-board-drop]');
        const overlay = document.querySelector('[data-drag-overlay]');
        if (!line) return { line: false, targetBorder: Boolean(targetBorder), targetHighlight: target?.getAttribute('data-board-target') === 'true', overlay: Boolean(overlay) };
        const r = line.getBoundingClientRect();
        return { line: true, lh: Math.round(r.height), lw: Math.round(r.width), targetBorder: Boolean(targetBorder), targetHighlight: target?.getAttribute('data-board-target') === 'true', overlay: Boolean(overlay) };
      })()`);
      await shot('pc-drag-04-board-cross-column-indicator', '看板跨列拖拽 · 目标列高亮 + 卡片间插入线');
    },
  }
);
await sleep(700);
const boardAfter = await boardState();
const objectAfter = (await api(`/api/repo/objects/v134_todo_progress`)) ?? null;
const objectsList = await api('/api/repo/objects');
const draggedObjBeforeDrop = objectsList.find((o) => o.object_id === dragCardId);
await load('after-board-drag');
await openTodo();
await clickView('board');
const boardAfterReload = await boardState();
const objectsReload = await api('/api/repo/objects');
const draggedObjAfter = objectsReload.find((o) => o.object_id === dragCardId);
report.drag.boardCrossColumn = {
  dragCardId,
  before: boardBefore,
  after: boardAfter,
  afterReload: boardAfterReload,
  statusAfter: draggedObjAfter?.payload?.status ?? null,
  indicator: boardDuring,
  movedToInProgress: (boardAfterReload.in_progress ?? []).includes(dragCardId),
  progressObjectStatus: objectAfter?.payload?.status ?? null,
};

// ── D. 视图 CRUD（新增/重命名/复制/删除 + reload 持久化） ─────────────────
await clickView('table');
// 内置视图不可删
await evaluate(`(() => { const b = document.querySelector('[data-dataview-tab-more="table"]'); b?.click(); return true; })()`);
await sleep(260);
const builtinDeleteDisabled = await evaluate(`(() => {
  const del = document.querySelector('[data-tab-action="delete"]');
  const disabled = Boolean(del?.disabled);
  document.body.click();
  return disabled;
})()`);
await sleep(200);
// 新增视图
await evaluate(`(() => { document.querySelector('[data-dataview-tab-add]')?.click(); return true; })()`);
await sleep(300);
const createPanelOpen = await evaluate(`Boolean(document.querySelector('[data-dataview-create-panel]'))`);
await shot('pc-panel-01-create-view', '新增视图面板（名称 + 6 类型选项）');
await evaluate(`(() => {
  const input = document.querySelector('[data-create-view-name]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '验收视图');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('[data-create-view-type="gallery"]')?.click();
  return true;
})()`);
await sleep(200);
await evaluate(`(() => { document.querySelector('[data-create-view-submit]')?.click(); return true; })()`);
await sleep(900);
const viewsAfterCreate = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim(), active: t.dataset.active }))`);
const createdViewId = viewsAfterCreate.find((v) => v.name === '验收视图')?.id ?? null;
// 重命名
await evaluate(`(async () => {
  document.querySelector('[data-dataview-tab-more="${createdViewId}"]')?.click();
  await new Promise(r => setTimeout(r, 220));
  document.querySelector('[data-tab-action="rename"]')?.click();
  await new Promise(r => setTimeout(r, 220));
  const input = document.querySelector('[data-dataview-tab-rename]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '验收视图改名');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await new Promise(r => setTimeout(r, 500));
  return true;
})()`);
await sleep(600);
const viewsAfterRename = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => (t.textContent||'').trim())`);
// 复制
await evaluate(`(async () => {
  document.querySelector('[data-dataview-tab-more="${createdViewId}"]')?.click();
  await new Promise(r => setTimeout(r, 220));
  document.querySelector('[data-tab-action="duplicate"]')?.click();
  await new Promise(r => setTimeout(r, 700));
  return true;
})()`);
await sleep(500);
const viewsAfterDuplicate = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim(), active: t.dataset.active }))`);
const duplicateView = viewsAfterDuplicate.find((v) => v.name.includes('副本'));
// 删除副本
if (duplicateView) {
  await evaluate(`(async () => {
    document.querySelector('[data-dataview-tab-more="${duplicateView.id}"]')?.click();
    await new Promise(r => setTimeout(r, 220));
    document.querySelector('[data-tab-action="delete"]')?.click();
    await new Promise(r => setTimeout(r, 700));
    return true;
  })()`);
  await sleep(500);
}
const viewsAfterDelete = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim() }))`);
await load('after-view-crud');
await openTodo();
const viewsAfterReload = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim() }))`);
report.viewCrud = {
  builtinDeleteDisabled,
  createPanelOpen,
  createdViewId,
  viewsAfterCreate,
  viewsAfterRename,
  viewsAfterDuplicate,
  viewsAfterDelete,
  viewsAfterReload,
  persisted: Boolean(createdViewId && viewsAfterReload.some((v) => v.id === createdViewId && v.name === '验收视图改名')),
  duplicateRemoved: !duplicateView || !viewsAfterReload.some((v) => v.id === duplicateView.id),
};

// ── E. 面板：筛选 / 排序 / 字段配置 + 密度 ────────────────────────────────
await clickView('table');
const gridRowHeight = () =>
  evaluate(`(() => { const tr = document.querySelector('[data-dataview-table-grid] tbody tr[data-dataview-row]'); return tr ? Math.round(tr.getBoundingClientRect().height) : null; })()`);
const rowHeightDefault = await gridRowHeight();
await evaluate(`document.querySelector('[data-dataview-density="compact"]')?.click()`);
await sleep(600);
const rowHeightCompact = await gridRowHeight();
await shot('pc-1440-light-table-compact', 'PC 浅色 · 表格紧凑密度（行高 32）');
await evaluate(`document.querySelector('[data-dataview-density="default"]')?.click()`);
await sleep(500);
const rowHeightBack = await gridRowHeight();

// 筛选面板（含派生「已逾期」）
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="filter"]')?.click()`);
await sleep(320);
// 先加一条条件，字段下拉（含派生 optgroup）才出现
await evaluate(`document.querySelector('[data-filter-add]')?.click()`);
await sleep(260);
const filterPanel = await evaluate(`(() => {
  const panel = document.querySelector('[data-dataview-filter-panel]');
  if (!panel) return { open: false };
  const options = [...panel.querySelectorAll('select[data-filter-field] option')].map(o => ({ value: o.value, label: o.textContent }));
  return { open: true, fields: options, hasOverdue: options.some(o => o.label === '已逾期'), hasDerivedGroup: Boolean(panel.querySelector('optgroup[label="派生筛选"]')) };
})()`);
await shot('pc-panel-02-filter', '筛选面板（条件组 + 派生「已逾期」）');
await evaluate(`(async () => {
  const panel = document.querySelector('[data-dataview-filter-panel]');
  const fieldSel = panel.querySelector('select[data-filter-field="0"]');
  const setVal = (el, v) => { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  setVal(fieldSel, 'status');
  await new Promise(r => setTimeout(r, 260));
  const row = panel.querySelector('[data-filter-row="0"]');
  const valueSel = row.querySelector('select[aria-label="状态取值"]');
  if (valueSel) setVal(valueSel, 'done');
  await new Promise(r => setTimeout(r, 650));
  return Boolean(valueSel);
})()`);
await sleep(600);
const filteredRows = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')];
  return { count: rows.length, titles: rows.map(r => (r.textContent||'').trim().slice(0, 24)), filterBadge: document.querySelector('[data-dataview-filter-count]')?.textContent?.trim() ?? null };
})()`);
await shot('pc-panel-03-filter-applied', '筛选生效（状态=已完成）+ 计数徽标');
// 清除筛选
await evaluate(`document.querySelector('[data-todo-filter-clear]')?.click()`);
await sleep(600);
const clearedRows = await evaluate(`document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]').length`);

// 排序面板
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="sort"]')?.click()`);
await sleep(300);
await evaluate(`document.querySelector('[data-sort-add]')?.click()`);
await sleep(260);
const sortPanel = await evaluate(`(() => {
  const panel = document.querySelector('[data-dataview-sort-panel]');
  if (!panel) return { open: false };
  const sel = panel.querySelector('select[data-sort-field]');
  const opts = sel ? [...sel.options].map(o => o.label) : [];
  return { open: true, options: opts };
})()`);
await shot('pc-panel-04-sort', '排序面板（≤3 级）');
await evaluate(`(async () => {
  const panel = document.querySelector('[data-dataview-sort-panel]');
  const sel = panel.querySelector('select[data-sort-field="0"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, 'priority');
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 600));
  return true;
})()`);
await sleep(500);
const sortedRows = await evaluate(`[...document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')].map(r => (r.textContent||'').trim().slice(0, 16))`);
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="sort"]')?.click()`);
await sleep(260);

// 字段配置面板：派生不列 + 拖拽 + 宽度输入
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="fields"]')?.click()`);
await sleep(300);
const fieldConfig = await evaluate(`(() => {
  const panel = document.querySelector('[data-dataview-field-config]');
  if (!panel) return { open: false };
  const rows = [...panel.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'));
  return { open: true, keys: rows, hasOverdue: rows.includes('overdue'), widths: panel.querySelectorAll('[data-field-width]').length };
})()`);
await shot('pc-panel-05-field-config', '字段配置面板（显隐/顺序/宽度；派生不列）');
// 字段拖拽排序：把第二个字段拖到第一个可拖字段之前? title 锁定 → 拖 keys[2] 到 keys[1] 上方
const ffDragKey = fieldConfig.keys[2];
const ffTargetKey = fieldConfig.keys[1];
const ffHandle = await rectOf(`[data-field-config-row="${ffDragKey}"] [data-drag-handle]`);
const ffTargetRect = await rectOf(`[data-field-config-row="${ffTargetKey}"]`);
let ffIndicator = null;
await mouseDrag(
  { x: ffHandle.cx, y: ffHandle.cy },
  { x: ffHandle.cx, y: ffTargetRect.y + 4 },
  {
    during: async () => {
      ffIndicator = await evaluate(`Boolean(document.querySelector('[data-drop-indicator][data-field-drop]'))`);
    },
    settle: 700,
  }
);
const fieldKeysAfterDrag = await evaluate(`[...document.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'))`);
await evaluate(`(() => { const b = document.querySelector('[data-dataview-toolbar-btn="fields"]'); b?.click(); return true; })()`);
await sleep(260);
report.panels = {
  filter: filterPanel,
  filteredRows,
  clearedRows,
  sort: sortPanel,
  sortedRows,
  fieldConfig: { ...fieldConfig, afterDragKeys: fieldKeysAfterDrag, indicator: ffIndicator },
  density: {
    default: rowHeightDefault,
    compact: rowHeightCompact,
    back: rowHeightBack,
    declared: await evaluate(`document.querySelector('[data-dataview-table]')?.getAttribute('data-row-height')`),
  },
};

// ── F. 布局铁律 ───────────────────────────────────────────────────────────
const layout = await evaluate(`(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
  const composer = document.querySelector('[data-scope-kind]');
  const scopeText = composer?.closest('[data-scope-kind]') ? document.querySelector('[data-scope-kind]') : null;
  const textarea = [...document.querySelectorAll('[data-scope-kind] textarea')].find(el => el.offsetParent !== null) || null;
  const composerRect = textarea ? textarea.closest('[data-scope-kind]')?.getBoundingClientRect() : null;
  const main = document.querySelector('main');
  const page = document.querySelector('[data-object-page]');
  const content = document.querySelector('[data-object-content]');
  const toolbar = document.querySelector('[data-dataview-toolbar]');
  const tabs = document.querySelector('[data-dataview-tabs]');
  const header = document.querySelector('[data-object-page-header]');
  const before = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
  if (content) content.scrollTop = 200;
  const after = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
  if (content) content.scrollTop = 0;
  return {
    quickAddCount: document.querySelectorAll('[data-todo-quick-add], [data-todo-quick-add-input], [data-object-quick-add]').length,
    composerBottom: composerRect ? Math.round(composerRect.bottom) : null,
    viewportH: window.innerHeight,
    mainScroll: main ? { clientH: main.clientHeight, scrollH: main.scrollHeight } : null,
    pageScroll: page ? { clientH: page.clientHeight, scrollH: page.scrollHeight } : null,
    contentScrollable: content ? getComputedStyle(content).overflowY : null,
    fixedChrome: { before, after, delta: Math.abs((before.toolbarTop ?? 0) - (after.toolbarTop ?? 0)) },
    createBtn: Boolean(document.querySelector('[data-object-create]')),
  };
})()`);
report.layout = layout;
const composerBottomAfterScroll = await evaluate(`(() => { const t = [...document.querySelectorAll('[data-scope-kind] textarea')].find(el => el.offsetParent !== null); if (!t) return null; const r = t.closest('[data-scope-kind]').getBoundingClientRect(); return Math.round(r.bottom); })()`);
report.layout.composerBottomAfterScroll = composerBottomAfterScroll;

// ── G. 深色截图 ───────────────────────────────────────────────────────────
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
await load('dark');
await openTodo();
await shot('pc-1440-dark-table', 'PC 深色 · 待办表格（六档字阶 / Linear 调色板）');
const darkFontScan = await evaluate(FONT_SCAN);
report.fontScaleDark = darkFontScan;

// ── H. 手机 390×844 ───────────────────────────────────────────────────────
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
await setViewport(390, 844, true);
await load('mobile');
await openTodoMobile();
const mobile = await evaluate(`(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cards = [...document.querySelectorAll('[data-dataview-table-cards]')].filter(vis);
  const grid = [...document.querySelectorAll('[data-dataview-table-grid]')].filter(vis);
  const rows = [...document.querySelectorAll('[data-dataview-table-cards] [data-object-row]')].filter(vis);
  const composer = [...document.querySelectorAll('[data-scope-kind] textarea')].find(el => el.offsetParent !== null);
  const cr = composer ? composer.closest('[data-scope-kind]').getBoundingClientRect() : null;
  return {
    cardsVisible: cards.length,
    gridVisible: grid.length,
    cardRows: rows.length,
    cardText: rows[0]?.innerText ?? '',
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    composerBottom: cr ? Math.round(cr.bottom) : null,
    viewportH: window.innerHeight,
    pageScroll: (() => { const p = document.querySelector('[data-object-page]'); return p ? { clientH: p.clientHeight, scrollH: p.scrollHeight } : null; })(),
  };
})()`);
report.mobile = mobile;
await shot('mobile-390-light-table-cards', '手机 390×844 · 待办表格降级卡片列表');
// 手机切换看板
await clickView('board');
await sleep(400);
await shot('mobile-390-light-board', '手机 390×844 · 待办看板');
const mobileBoard = await evaluate(`(() => ({ cols: document.querySelectorAll('[data-board-column]').length, overflowX: document.documentElement.scrollWidth - window.innerWidth }))()`);
report.mobile.board = mobileBoard;

// ── 汇总 checks ───────────────────────────────────────────────────────────
const exp = report.migration;
const viewChecks = Object.fromEntries(
  Object.entries(report.views).map(([id, v]) => [id, v.rawMatches.length === 0 && v.bodyTextLen > 0])
);
const checks = {
  migrationV2Written: Boolean(exp.v2Written),
  migrationLegacyViewKept: Boolean(exp.legacyViewKept),
  migrationTableOrderKept: Array.isArray(exp.tableOrder) && exp.tableOrder.slice(0, 3).join('|') === 'title|priority|due_at',
  migrationBoardCollapsed: (exp.boardCollapsed ?? []).includes('done'),
  migrationLegacyTabVisible: Boolean(exp.legacyTabVisible),
  cleanSixBuiltins: ['table', 'board', 'gallery', 'list', 'feed', 'timeline'].every((id) => (exp.cleanViewIds ?? []).includes(id)),
  sixViewsOk: Object.values(viewChecks).every(Boolean),
  rawValuesZero: Object.values(report.views).every((v) => v.rawMatches.length === 0),
  colReorderIndicator: Boolean(report.drag.columnReorder.indicator?.present && report.drag.columnReorder.indicator?.w >= 2),
  colReorderChanged: report.drag.columnReorder.before.join('|') !== report.drag.columnReorder.after.join('|'),
  colReorderPersisted: report.drag.columnReorder.after.join('|') === report.drag.columnReorder.afterReload.join('|'),
  colResizeIndicator: Boolean(report.drag.columnResize.indicator?.present && report.drag.columnResize.indicator?.tooltip),
  colResizeChanged: report.drag.columnResize.afterDrag !== report.drag.columnResize.before,
  colResizeDblClick: report.drag.columnResize.afterDblClick !== report.drag.columnResize.afterDrag,
  colResizePersisted: report.drag.columnResize.afterDblClick === report.drag.columnResize.afterReload,
  rowReorderIndicator: Boolean(report.drag.rowReorder.indicator?.present && report.drag.rowReorder.indicator?.h >= 2),
  rowReorderChanged: report.drag.rowReorder.before.join('|') !== report.drag.rowReorder.after.join('|'),
  rowReorderPersisted: report.drag.rowReorder.after.join('|') === report.drag.rowReorder.afterReload.join('|'),
  rowKeyboard: Boolean(report.drag.rowReorder.keyboard.changed && report.drag.rowReorder.keyboard.indicatorShown && /拿起|移动/.test(report.drag.rowReorder.keyboard.grab)),
  colKeyboard: Boolean(report.drag.columnKeyboard.changed),
  boardCrossColIndicator: Boolean(report.drag.boardCrossColumn.indicator?.line && report.drag.boardCrossColumn.indicator?.targetBorder && report.drag.boardCrossColumn.indicator?.targetHighlight),
  boardCrossColMoved: Boolean(report.drag.boardCrossColumn.movedToInProgress),
  boardCrossColPersisted: report.drag.boardCrossColumn.statusAfter === 'in_progress',
  viewCreate: Boolean(report.viewCrud.createdViewId && report.viewCrud.createPanelOpen),
  viewRename: report.viewCrud.viewsAfterRename.includes('验收视图改名'),
  viewDuplicate: report.viewCrud.viewsAfterDuplicate.length > report.viewCrud.viewsAfterRename.length,
  viewDelete: report.viewCrud.duplicateRemoved,
  viewPersisted: report.viewCrud.persisted,
  builtinUndeletable: report.viewCrud.builtinDeleteDisabled === true,
  filterPanelDerived: Boolean(report.panels.filter.hasOverdue && report.panels.filter.hasDerivedGroup),
  filterApplied: report.panels.filteredRows.count > 0 && report.panels.filteredRows.count < report.panels.fieldConfig.keys.length + 10 && report.panels.filteredRows.filterBadge === '1',
  filterCleared: report.panels.clearedRows > report.panels.filteredRows.count,
  sortPanel: Boolean(report.panels.sort.open && report.panels.sort.options.length > 0),
  fieldConfigDerivedHidden: report.panels.fieldConfig.hasOverdue === false,
  fieldConfigDrag: report.panels.fieldConfig.indicator === true && report.panels.fieldConfig.afterDragKeys.join('|') !== report.panels.fieldConfig.keys.join('|'),
  densityCompact: report.panels.density.declared === '36' && report.panels.density.default >= 36 && report.panels.density.default <= 37 && report.panels.density.compact >= 32 && report.panels.density.compact <= 33,
  noInlineQuickAdd: report.layout.quickAddCount === 0,
  composerDocked: report.layout.composerBottom !== null && report.layout.composerBottom >= report.layout.viewportH - 40 && report.layout.composerBottomAfterScroll === report.layout.composerBottom,
  singleScrollArea: report.layout.mainScroll && report.layout.mainScroll.scrollH <= report.layout.mainScroll.clientH + 2 && report.layout.pageScroll.scrollH <= report.layout.pageScroll.clientH + 2 && report.layout.contentScrollable === 'auto',
  fixedChrome: report.layout.fixedChrome.delta <= 1,
  fontScaleSixTiers: fontScanTodo.badCount === 0 && darkFontScan.badCount === 0 && fontScanTodo.sizeSet.every((s) => ['11px', '12px', '14px', '16px', '18px', '20px'].includes(s)),
  mobileCardsUsable: report.mobile.cardsVisible === 1 && report.mobile.gridVisible === 0 && report.mobile.cardRows >= 4 && report.mobile.overflowX <= 1 && report.mobile.pageScroll.scrollH <= report.mobile.pageScroll.clientH + 2,
  mobileBoard: report.mobile.board.cols === 4,
  screenshots: shots.length >= 14,
};
report.checks = checks;
report.shots = shots;
const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
report.failedChecks = failed;
fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
console.log(`[item134] checks: ${Object.keys(checks).length - failed.length}/${Object.keys(checks).length} passed`);
if (failed.length) console.log('[item134] FAILED:', failed.join(', '));
console.log(`[item134] shots: ${shots.length}; metrics: ${path.join(outDir, 'metrics.json')}`);

// cleanup
try { ws.close(); } catch { /* noop */ }
chrome.kill();
if (serverProc) serverProc.kill();
if (failed.length) process.exitCode = 1;
