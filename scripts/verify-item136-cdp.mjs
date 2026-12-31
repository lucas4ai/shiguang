/**
 * Item 136 验收实测（v3.0 阶段 3B · 对象接入：账单 / 日程 / 联系人 · 无依赖 CDP 脚本）。
 *
 * 自包含：未传 `--base-url` 时在独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）启动 `server.js`
 * （需先 `pnpm build`），并调用 `scripts/seed-item112.mjs` 灌入基础种子，再追加 Item 136 种子；
 * 绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖（三对象 bill / event / contact 逐一实测）：
 *  A. 旧偏好迁移：预置 `appflowy_views_v1` + `shiguang_columns_<obj>` + `shiguang_board_<obj>` →
 *     进入账单页自动写 `data_views_v2`，视图 / 列顺序 / 折叠列保留；随后重置为干净默认态；
 *  B. 六视图（table/board/gallery/list/feed/timeline）全部可用 + 文本零 raw 枚举 / ISO / [object Object]；
 *  C. 看板只读：有分列展示、**无拖拽手柄**、工具栏分组禁用 + 提示「该对象无可用状态字段」、
 *     跨列拖拽尝试不写回对象字段（bill status / event status / contact status 不变）；
 *  D. 四类拖拽（只读对象无跨列拖拽）：列重排 / 列宽（含键盘）/ 行顺序（含键盘）带实时落位指示 + reload 持久化；
 *  E. 视图配置持久化：新增/重命名/复制/删除（账单）+ 三对象内置视图落 `data_views_v2`；
 *  F. 面板：筛选（账单状态=已逾期；日程派生「时间分组」；联系人派生「近期生日 / 纪念日」）/ 排序 / 字段配置（派生不列 + 拖拽）/ 密度；
 *  G. 既有能力保留：账单摘要条（本月已付/未来 7 天待扣/订阅年化成本）、日程参与者/地点/时间/循环、联系人生日横幅；
 *  H. 布局铁律：无内联新建输入；底部 composer 落底；一页不滚动（只有内容区滚动）；关键区固定；
 *  I. 手机 390×844 卡片降级 + 看板可用；
 *  J. 截图存档 `docs/design/ui-item136-shots/` + metrics.json。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item136-cdp.mjs
 *   node scripts/verify-item136-cdp.mjs --out docs/design/ui-item136-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item136-shots'));
fs.mkdirSync(outDir, { recursive: true });

let baseUrl = arg('--base-url', '').replace(/\/$/, '');
let serverProc = null;
let dataDir = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const URN = {
  bill: 'urn:shiguang:object:bill:1',
  event: 'urn:shiguang:object:event:1',
  contact: 'urn:shiguang:object:contact:1',
};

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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item136-data-'));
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
  console.log(`[item136] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item136] baseUrl=${baseUrl}`);

// ── 追加 Item 136 种子（账单 / 日程 / 联系人 + 参与者关系 + 7 天内生日） ────
function obj(id, specUrn, payload, tags = []) {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `31000000${String(id.length).padStart(5, '0')}-00001-item136`,
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
  };
}

const now = new Date();
const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const birthdaySoon = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3));

const extraObjects = [
  // 账单：4 状态 + 多币种 + 周期 + 标签
  obj('v136_bill_overdue', URN.bill, {
    title: '房租',
    amount: 3200,
    currency: 'CNY',
    billing_cycle: 'monthly',
    due_at: dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5)),
    status: 'unpaid',
    category: '居住',
    account: '招商银行',
    auto_renew: true,
    notes: '每月 5 号前转账给房东。',
  }, ['月度', '固定支出']),
  obj('v136_bill_paid', URN.bill, {
    title: '云盘会员',
    amount: 128,
    currency: 'CNY',
    billing_cycle: 'yearly',
    due_at: dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 20)),
    status: 'paid',
    category: '订阅',
    account: '支付宝',
  }, ['订阅']),
  obj('v136_bill_usd', URN.bill, {
    title: '设计工具订阅',
    amount: 24,
    currency: 'USD',
    billing_cycle: 'monthly',
    due_at: dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2)),
    status: 'unpaid',
    category: '订阅',
    account: 'Visa',
  }, ['订阅', '海外']),
  obj('v136_bill_cancelled', URN.bill, {
    title: '旧健身卡',
    amount: 299,
    currency: 'CNY',
    billing_cycle: 'one_time',
    due_at: null,
    status: 'cancelled',
    category: '健康',
    account: '微信',
  }, []),

  // 联系人：分组 / 生日 / 状态
  obj('v136_contact_zs', URN.contact, {
    title: '张三',
    status: 'active',
    category: '朋友',
    phone: '13800000001',
    email: 'zhangsan@example.com',
    organization: '拾光工作室',
    location: '杭州',
    birthday: `1992-${birthdaySoon.slice(5)}`,
    summary: '高中同学，喜欢摄影与徒步。',
  }, ['同学', '摄影']),
  obj('v136_contact_ls', URN.contact, {
    title: '李四',
    status: 'active',
    category: '同事',
    phone: '13800000002',
    email: 'lisi@example.com',
    organization: '拾光工作室',
    location: '上海',
    birthday: '1990-06-15',
    summary: '产品经理，周会主讲。',
  }, ['同事']),
  obj('v136_contact_arch', URN.contact, {
    title: '旧友',
    status: 'archived',
    category: '朋友',
    phone: '13800000003',
  }, []),

  // 日程：今天 / 即将 / 已过 + 循环 + 地点
  obj('v136_event_today', URN.event, {
    title: '周会',
    status: 'scheduled',
    start_at: `${dateKey(now)}T15:00:00+08:00`,
    end_at: `${dateKey(now)}T17:00:00+08:00`,
    location: '会议室 A',
    priority: 'high',
    recurrence_rule: { freq: 'weekly', interval: 1, byweekday: [4], start_at: '2026-12-01T09:00:00+08:00' },
    content: '同步三对象接入进度。',
  }, ['工作', '例行']),
  obj('v136_event_upcoming', URN.event, {
    title: '季度复盘',
    status: 'scheduled',
    start_at: `${dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5))}T10:00:00+08:00`,
    end_at: `${dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 5))}T12:00:00+08:00`,
    location: '线上会议',
    content: '回顾季度目标。',
  }, ['工作']),
  obj('v136_event_past', URN.event, {
    title: '全天团建',
    status: 'done',
    all_day: true,
    start_at: `${dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6))}T00:00:00+08:00`,
    end_at: `${dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5))}T00:00:00+08:00`,
    location: '西湖',
  }, []),
];
for (const object of extraObjects) {
  await api('/api/repo/objects', 'POST', object);
}
// 参与者关系：周会（v136_event_today）→ 张三 / 李四
for (const dst of ['v136_contact_zs', 'v136_contact_ls']) {
  await api('/api/repo/relations', 'POST', {
    src_id: 'v136_event_today',
    dst_id: dst,
    kind: 'attendee',
    actor_kind: 'human',
    created_at: '2026-12-31T02:00:00.000Z',
  });
}
console.log('[item136] extra seeds upserted');

// ── Chrome + CDP ──────────────────────────────────────────────────────────
const cdpPort = 9500 + Math.floor(Math.random() * 250);
const userDataDir = path.join(os.tmpdir(), `shiguang-item136-cdp-${Date.now()}`);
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
  // Keep-alive 面板：仅对当前可见 pane 做查询（侧栏/提示条等外部元素用 __gQ/__gQA 显式全局）
  const scoped = expression
    .replaceAll('document.querySelectorAll(', '__scopeQA(')
    .replaceAll('document.querySelector(', '__scopeQ(');
  const prelude = [
    "const __ap = () => document.querySelector('.sg-view-pane:not([hidden])') || document.body;",
    'const __gQ = (sel) => document.querySelector(sel);',
    'const __gQA = (sel) => [...document.querySelectorAll(sel)];',
    'const __scopeQ = (sel) => __ap().querySelector(sel);',
    'const __scopeQA = (sel) => [...__ap().querySelectorAll(sel)];',
  ].join('\n');
  const wrapped = `(() => {\n${prelude}\nreturn (${scoped});\n})()`;
  const result = await send('Runtime.evaluate', { expression: wrapped, awaitPromise: true, returnByValue: true });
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
  evaluate(`(() => { const b = __gQ('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item136=${tag}&t=${Date.now()}` });
  await sleep(2400);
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

const PAGE = {
  bill: { label: '账单', urn: URN.bill, viewId: 'bill' },
  event: { label: '日程', urn: URN.event, viewId: 'event' },
  contact: { label: '联系人', urn: URN.contact, viewId: 'contact' },
};

async function openPage(key) {
  const page = PAGE[key];
  await hoverSidebar();
  await evaluate(`(async () => {
    const el = __gQ('aside [role=tab][aria-label="${page.label}"]');
    if (!el) throw new Error('nav missing: ${page.label}');
    el.click();
    await new Promise(r => setTimeout(r, 950));
    return true;
  })()`);
  await moveAway();
  await dismissToast();
  await sleep(520);
}
async function openPageMobile(key) {
  const page = PAGE[key];
  await evaluate(`(async () => {
    const tab = __gQ('[data-mobile-tab="objects"]');
    if (!tab) throw new Error('mobile objects tab missing');
    tab.click();
    await new Promise(r => setTimeout(r, 500));
    const el = document.querySelector('[data-mobile-object-type="${page.viewId}"]');
    if (!el) throw new Error('mobile entry missing: ${page.viewId}');
    el.click();
    await new Promise(r => setTimeout(r, 900));
    return true;
  })()`);
  await dismissToast();
  await sleep(520);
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

const RAW_PATTERNS = [
  { name: 'object-object', re: /\[object Object\]/ },
  { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
  { name: 'bill-unpaid', re: /\bunpaid\b/ },
  { name: 'bill-paid', re: /\bpaid\b/ },
  { name: 'bill-overdue', re: /\boverdue\b/ },
  { name: 'bill-cancelled', re: /\bcancelled\b/ },
  { name: 'event-scheduled', re: /\bscheduled\b/ },
  { name: 'event-in_progress', re: /\bin_progress\b/ },
  { name: 'event-done', re: /\bdone\b/ },
  { name: 'contact-active', re: /\bactive\b/ },
  { name: 'contact-archived', re: /\barchived\b/ },
  { name: 'cycle-one_time', re: /\bone_time\b/ },
  { name: 'cycle-monthly', re: /\bmonthly\b/ },
  { name: 'cycle-quarterly', re: /\bquarterly\b/ },
  { name: 'cycle-yearly', re: /\byearly\b/ },
  { name: 'priority-high', re: /\bhigh\b/ },
  { name: 'priority-medium', re: /\bmedium\b/ },
  { name: 'priority-low', re: /\blow\b/ },
];
const RAW_SCAN = `(() => {
  const root = document.querySelector('[data-dataview]');
  const text = root ? root.innerText : '';
  return { text, len: text.length };
})()`;
const VIEW_INFO = `(() => {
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

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  migration: {},
  objects: { bill: {}, event: {}, contact: {} },
  drag: {},
  viewCrud: {},
  panels: {},
  layout: {},
  mobile: {},
  fontScale: {},
  shots: [],
};

// ── A. 旧偏好迁移（账单：预置 v1 + legacy 列/看板偏好） ────────────────────
const legacyV1 = {
  version: 1,
  views: {
    [URN.bill]: [
      {
        id: 'af_legacy_bill',
        name: '旧账单看板',
        type: 'board',
        sorts: [],
        filters: [],
        combinator: 'and',
        search: '',
        settings: {
          hiddenFields: ['tags'],
          fieldOrder: ['title', 'status', 'amount', 'billing_cycle', 'due_at', 'category'],
          groupBy: 'status',
          dateField: 'due_at',
          cardSize: 'comfortable',
        },
        createdAt: '2026-12-01T00:00:00.000Z',
      },
    ],
  },
};
await api('/api/repo/meta/appflowy_views_v1', 'PUT', { value: legacyV1 });
await api('/api/repo/meta/data_views_v2', 'PUT', { value: null });

await setViewport(1440, 900, false);
await load('migration');
await evaluate(`(() => {
  window.localStorage.setItem('shiguang_columns_bill', JSON.stringify({ order: ['title','amount','status','due_at','tags','category'], hidden: ['tags'] }));
  window.localStorage.setItem('shiguang_board_bill', JSON.stringify({ collapsedColumns: ['cancelled'], density: 'comfortable' }));
  window.localStorage.removeItem('shiguang_view_${URN.bill}');
  window.localStorage.removeItem('shiguang_field_order_v1');
  return true;
})()`);
await load('migration-2');
await openPage('bill');
await sleep(700);
const metaAfterMigrate = await api('/api/repo/meta/data_views_v2');
const migrated = metaAfterMigrate?.value;
const billViewsAfterMigrate = migrated?.views?.[URN.bill] ?? [];
report.migration = {
  v2Written: Boolean(migrated && migrated.version === 2),
  viewIds: billViewsAfterMigrate.map((v) => v.id),
  legacyViewKept: billViewsAfterMigrate.some((v) => v.id === 'af_legacy_bill' && v.type === 'board'),
  tableOrder: billViewsAfterMigrate.find((v) => v.id === 'table')?.fields?.order ?? [],
  tableHidden: billViewsAfterMigrate.find((v) => v.id === 'table')?.fields?.hidden ?? [],
  boardCollapsed: billViewsAfterMigrate.find((v) => v.id === 'board')?.collapsedColumns ?? [],
  legacyTabVisible: await evaluate(`Boolean(document.querySelector('[data-dataview-tab="af_legacy_bill"]'))`),
};
console.log('[item136] migration', JSON.stringify(report.migration));

// 重置为「干净默认态」
await api('/api/repo/meta/data_views_v2', 'PUT', { value: { version: 2, views: {} } });
await api('/api/repo/meta/appflowy_views_v1', 'PUT', { value: null });
await evaluate(`(() => {
  ['shiguang_columns_bill', 'shiguang_board_bill', 'shiguang_field_order_v1', 'shiguang_view_${URN.bill}', 'shiguang_view_${URN.event}', 'shiguang_view_${URN.contact}'].forEach((k) => window.localStorage.removeItem(k));
  return true;
})()`);
await load('clean');

// ── B–H. 逐对象实测 ───────────────────────────────────────────────────────
const OBJECT_KEYS = ['bill', 'event', 'contact'];
const viewIds = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'];

for (const key of OBJECT_KEYS) {
  const page = PAGE[key];
  const entry = report.objects[key];
  const dragReport = (report.drag[key] = {});
  await openPage(key);
  entry.opened = await evaluate(`(() => {
    const page = document.querySelector('[data-object-page]');
    return {
      present: Boolean(page),
      heading: page?.querySelector('h1')?.textContent?.trim() ?? null,
      spec: document.querySelector('[data-dataview-spec]')?.getAttribute('data-dataview-spec') ?? null,
      createBtn: Boolean(document.querySelector('[data-object-create]')),
      quickAddCount: document.querySelectorAll('[data-object-quick-add], [data-object-quick-add-input], [data-todo-quick-add]').length,
    };
  })()`);

  // 六视图 + 零 raw
  entry.views = {};
  for (const viewId of viewIds) {
    await clickView(viewId);
    const scanText = await evaluate(RAW_SCAN);
    const matches = [];
    for (const p of RAW_PATTERNS) {
      const m = scanText.text.match(p.re);
      if (m) matches.push({ pattern: p.name, sample: m[0] });
    }
    const info = await evaluate(VIEW_INFO);
    entry.views[viewId] = { ...info, rawMatches: matches };
    await shot(`pc-1440-light-${key}-view-${viewId}`, `PC 浅色 · ${page.label} · ${viewId} 视图`);
    await sleep(100);
  }
  entry.fontScale = await evaluate(FONT_SCAN);

  // C. 看板只读（分列展示 / 无拖拽手柄 / 分组禁用 + 提示 / 跨列拖拽不写回）
  await clickView('board');
  const beforeDragObjs = await api('/api/repo/objects');
  entry.boardReadonly = await evaluate(`(() => {
    const board = document.querySelector('[data-dataview-board]');
    const cols = [...document.querySelectorAll('[data-board-column]')].map(c => ({
      value: c.getAttribute('data-board-column'),
      cards: c.querySelectorAll('[data-board-card]').length,
    }));
    const groupSel = document.querySelector('[data-dataview-group]');
    const groupWrap = document.querySelector('[data-dataview-group-wrap]');
    const hint = document.querySelector('[data-dataview-board-hint]');
    const body = document.querySelector('[data-dataview-board-body]') || document.body;
    return {
      cols,
      handlesInBoard: board ? board.querySelectorAll('[data-drag-handle]').length : -1,
      handlesInCards: document.querySelectorAll('[data-board-card] [data-drag-handle]').length,
      draggableCards: document.querySelectorAll('[data-board-card][draggable="true"]').length,
      groupDisabled: groupSel ? groupSel.disabled === true : null,
      groupTitle: groupWrap?.getAttribute('title') ?? null,
      hintText: hint?.textContent?.trim() ?? null,
      voidBody: Boolean(body),
    };
  })()`);
  // 跨列拖拽尝试（从卡片空白区起拖，不应出现手柄/浮层，也不写回对象字段）
  const boardState = () =>
    evaluate(`(() => {
      const out = {};
      for (const col of document.querySelectorAll('[data-board-column]')) {
        out[col.getAttribute('data-board-column')] = [...col.querySelectorAll('[data-board-card]')].map(c => c.getAttribute('data-board-card'));
      }
      return out;
    })()`);
  const boardBefore = await boardState();
  const nonEmptyCols = Object.entries(boardBefore).filter(([, ids]) => ids.length > 0);
  const srcCol = nonEmptyCols[0];
  const dstCol = nonEmptyCols[1] ?? nonEmptyCols[0];
  let attempt = { skipped: true };
  if (srcCol && dstCol && srcCol[0] !== dstCol[0]) {
    const cardId = srcCol[1][0];
    const cardRect = await rectOf(`[data-board-card="${cardId}"]`);
    const dstRect = await rectOf(`[data-board-column="${dstCol[0]}"]`);
    if (cardRect && dstRect) {
      let overlayDuring = false;
      await mouseDrag(
        { x: cardRect.x + 10, y: cardRect.y + cardRect.h - 10 },
        { x: dstRect.cx, y: dstRect.y + 100 },
        {
          steps: 16,
          stepDelay: 40,
          settle: 900,
          during: async () => {
            overlayDuring = await evaluate(`Boolean(document.querySelector('[data-drag-overlay]'))`);
          },
        }
      );
      await sleep(400);
      const afterObjs = await api('/api/repo/objects');
      const before = beforeDragObjs.find((o) => o.object_id === cardId);
      const after = afterObjs.find((o) => o.object_id === cardId);
      const boardAfterAttempt = await boardState();
      attempt = {
        skipped: false,
        cardId,
        srcCol: srcCol[0],
        dstCol: dstCol[0],
        overlayDuring,
        statusBefore: before?.payload?.status ?? null,
        statusAfter: after?.payload?.status ?? null,
        stillInSrc: (boardAfterAttempt[srcCol[0]] ?? []).includes(cardId),
      };
      // 若误触打开详情抽屉则关闭，避免影响后续拖拽
      await evaluate(`(() => {
        const back = [...__gQA('button')].find(b => /返回/.test(b.textContent || ''));
        if (back && __gQ('[data-object-workspace], [data-detail-panel]')) back.click();
        return true;
      })()`);
      await sleep(500);
    }
  }
  entry.boardReadonly.dragAttempt = attempt;
  await shot(`pc-1440-light-${key}-board-readonly`, `PC 浅色 · ${page.label} · 只读看板（无拖拽手柄 + 分组提示）`);

  // D1. 列重排（指示线 + 键盘 + reload 持久化）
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
        await shot(`pc-drag-${key}-01-column-reorder`, `${page.label} · 列拖拽重排 · 实时竖线落位指示`);
      },
    }
  );
  const afterCols = await colOrder();
  await load(`after-col-drag-${key}`);
  await openPage(key);
  const afterColsReload = await colOrder();
  // 键盘列重排：Space 拿起 → ArrowRight → Space 放下
  const liveTexts = () => evaluate(`[...document.querySelectorAll('[data-drag-live-region]')].map(e => e.textContent || '').filter(Boolean).join(' | ')`);
  const kbColKey = (await colOrder())[2];
  await evaluate(`(() => { const h = document.querySelector('[data-column-key="${kbColKey}"] [data-drag-handle]'); h?.focus(); return Boolean(h); })()`);
  for (const k of [' ', 'ArrowRight', ' ']) {
    const code = k === ' ' ? 'Space' : 'ArrowRight';
    const vk = k === ' ' ? 32 : 39;
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
    await sleep(240);
  }
  await sleep(500);
  const colsAfterKb = await colOrder();
  const colKbLive = await liveTexts();
  dragReport.columnReorder = {
    before: beforeCols,
    after: afterCols,
    afterReload: afterColsReload,
    indicator: colIndicatorDuring,
    keyboard: { key: kbColKey, after: colsAfterKb, changed: colsAfterKb.join('|') !== afterColsReload.join('|'), live: colKbLive },
  };

  // D2. 列宽（拖拽指示 + tooltip + 键盘 ±8 + reload 持久化）
  const resizeKey = beforeCols[1];
  const widthOf = (k) =>
    evaluate(`(() => { const th = document.querySelector('[data-column-key="${k}"]'); return th ? Math.round(th.getBoundingClientRect().width) : null; })()`);
  const widthBefore = await widthOf(resizeKey);
  const resizeHandle = await rectOf(`[data-col-resize-handle="${resizeKey}"]`);
  if (!resizeHandle) {
    console.log('[item136][debug] missing resize handle', key, resizeKey);
    dragReport.columnResize = { key: resizeKey, missing: true };
  } else {
  let resizeDuring = null;
  await mouseDrag(
    { x: resizeHandle.x + 2, y: resizeHandle.cy },
    { x: resizeHandle.x + 64, y: resizeHandle.cy },
    {
      during: async () => {
        resizeDuring = await evaluate(`(() => {
          const ind = document.querySelector('[data-col-resize-indicator]');
          const tip = document.querySelector('[data-col-resize-tooltip]');
          if (!ind) return { present: false };
          const r = ind.getBoundingClientRect();
          return { present: true, w: Math.round(r.width), tooltip: tip?.textContent?.trim() ?? null };
        })()`);
        await shot(`pc-drag-${key}-02-column-resize`, `${page.label} · 列宽拖拽 · 实时竖线 + px tooltip`);
      },
    }
  );
  const widthAfterDrag = await widthOf(resizeKey);
  // 键盘列宽：focus → ArrowRight (+8)
  await evaluate(`(() => { const h = document.querySelector('[data-col-resize-handle="${resizeKey}"]'); h?.focus(); return Boolean(h); })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
  await sleep(450);
  const widthAfterKb = await widthOf(resizeKey);
  await load(`after-resize-${key}`);
  await openPage(key);
  const widthAfterReload = await widthOf(resizeKey);
    dragReport.columnResize = {
      key: resizeKey,
      before: widthBefore,
      afterDrag: widthAfterDrag,
      afterKeyboard: widthAfterKb,
      afterReload: widthAfterReload,
      indicator: resizeDuring,
    };
  }

  // D3. 行顺序拖拽（指示线 + 键盘 + reload 持久化）
  const rowIds = () =>
    evaluate(`[...document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')].map(tr => tr.getAttribute('data-row-id'))`);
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
        await shot(`pc-drag-${key}-03-row-reorder`, `${page.label} · 行拖拽排序 · 实时横线落位指示`);
      },
    }
  );
  const rowsAfter = await rowIds();
  await load(`after-row-drag-${key}`);
  await openPage(key);
  const rowsAfterReload = await rowIds();
  // 键盘行重排：Space 拿起 → ArrowDown → Space 放下
  const kbRowId = rowsAfterReload[0];
  await evaluate(`(() => { const h = document.querySelector('[data-row-id="${kbRowId}"] [data-drag-handle]'); h?.focus(); return Boolean(h); })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await sleep(220);
  const kbGrab = await liveTexts();
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  await sleep(240);
  const kbMove = await liveTexts();
  const kbIndicator = await evaluate(`Boolean(document.querySelector('[data-drop-indicator][data-keyboard-drop]'))`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  await sleep(650);
  const rowsAfterKb = await rowIds();
  dragReport.rowReorder = {
    before: rowsBefore,
    after: rowsAfter,
    afterReload: rowsAfterReload,
    indicator: rowIndicatorDuring,
    keyboard: { grab: kbGrab, move: kbMove, indicatorShown: kbIndicator, after: rowsAfterKb, changed: rowsAfterKb.join('|') !== rowsAfterReload.join('|') },
  };

  // 拖拽持久化落盘（data_views_v2 内该对象 table 视图）
  const metaAfterDrag = await api('/api/repo/meta/data_views_v2');
  const tableAfterDrag = (metaAfterDrag?.value?.views?.[page.urn] ?? []).find((v) => v.id === 'table') ?? null;
  dragReport.persisted = {
    order: tableAfterDrag?.fields?.order ?? [],
    widths: tableAfterDrag?.fields?.widths ?? {},
    manualOrder: tableAfterDrag?.manualOrder ?? [],
  };

  // G. 既有能力（摘要条 / 参与者 / 生日横幅）
  await clickView('table');
  entry.retained = await evaluate(`(() => {
    const strip = document.querySelector('[data-object-header-strip]');
    const dv = document.querySelector('[data-dataview]');
    const text = dv ? dv.innerText : '';
    return {
      headerStripPresent: Boolean(strip),
      headerStripText: strip ? strip.innerText.replace(/\\s+/g, ' ').trim().slice(0, 120) : null,
      hasAttendeesCell: Boolean(document.querySelector('[data-field-key="attendees"]')),
      hasLocationCell: Boolean(document.querySelector('[data-field-key="location"]')),
      hasTimeCell: Boolean(document.querySelector('[data-field-key="time"]')),
      hasBirthdayCell: Boolean(document.querySelector('[data-field-key="birthday"]')),
      hasCategoryCell: Boolean(document.querySelector('[data-field-key="category"]')),
      mentionsAttendee: text.includes('张三'),
    };
  })()`);

  // H. 布局铁律
  entry.layout = await evaluate(`(() => {
    const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
    const textarea = [...__gQA('[data-scope-kind] textarea')].find(el => el.offsetParent !== null) || null;
    const composerRect = textarea ? textarea.closest('[data-scope-kind]')?.getBoundingClientRect() : null;
    const main = __gQ('main');
    const pageEl = document.querySelector('[data-object-page]');
    const content = document.querySelector('[data-object-content]');
    const toolbar = document.querySelector('[data-dataview-toolbar]');
    const tabs = document.querySelector('[data-dataview-tabs]');
    const header = document.querySelector('[data-object-page-header]');
    const before = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
    if (content) content.scrollTop = 200;
    const after = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
    if (content) content.scrollTop = 0;
    return {
      quickAddCount: document.querySelectorAll('[data-todo-quick-add], [data-todo-quick-add-input], [data-object-quick-add], [data-object-quick-add-input]').length,
      composerBottom: composerRect ? Math.round(composerRect.bottom) : null,
      viewportH: window.innerHeight,
      mainScroll: main ? { clientH: main.clientHeight, scrollH: main.scrollHeight } : null,
      pageScroll: pageEl ? { clientH: pageEl.clientHeight, scrollH: pageEl.scrollHeight } : null,
      contentScrollable: content ? getComputedStyle(content).overflowY : null,
      fixedChrome: { before, after, delta: Math.abs((before.toolbarTop ?? 0) - (after.toolbarTop ?? 0)) },
    };
  })()`);
  report.layout[key] = entry.layout;
  report.fontScale[key] = entry.fontScale;
  console.log(`[item136] ${key} done`);
}

// ── E. 视图配置持久化（账单：新增 / 重命名 / 复制 / 删除 + reload） ────────
await openPage('bill');
await clickView('table');
await evaluate(`(() => { const b = document.querySelector('[data-dataview-tab-more="table"]'); b?.click(); return true; })()`);
await sleep(260);
const builtinDeleteDisabled = await evaluate(`(() => {
  const del = document.querySelector('[data-tab-action="delete"]');
  const disabled = Boolean(del?.disabled);
  document.body.click();
  return disabled;
})()`);
await sleep(200);
await evaluate(`(() => { document.querySelector('[data-dataview-tab-add]')?.click(); return true; })()`);
await sleep(300);
const createPanelOpen = await evaluate(`Boolean(document.querySelector('[data-dataview-create-panel]'))`);
await evaluate(`(() => {
  const input = document.querySelector('[data-create-view-name]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '验收视图');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  document.querySelector('[data-create-view-type="gallery"]')?.click();
  return true;
})()`);
await sleep(220);
await evaluate(`(() => { document.querySelector('[data-create-view-submit]')?.click(); return true; })()`);
await sleep(800);
const viewsAfterCreate = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim(), active: t.dataset.active }))`);
const createdViewId = viewsAfterCreate.find((v) => v.name === '验收视图')?.id ?? null;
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
await evaluate(`(async () => {
  document.querySelector('[data-dataview-tab-more="${createdViewId}"]')?.click();
  await new Promise(r => setTimeout(r, 220));
  document.querySelector('[data-tab-action="duplicate"]')?.click();
  await new Promise(r => setTimeout(r, 650));
  return true;
})()`);
await sleep(450);
const viewsAfterDuplicate = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim() }))`);
const duplicateView = viewsAfterDuplicate.find((v) => v.name.includes('副本'));
if (duplicateView) {
  await evaluate(`(async () => {
    document.querySelector('[data-dataview-tab-more="${duplicateView.id}"]')?.click();
    await new Promise(r => setTimeout(r, 220));
    document.querySelector('[data-tab-action="delete"]')?.click();
    await new Promise(r => setTimeout(r, 650));
    return true;
  })()`);
  await sleep(450);
}
await load('after-view-crud');
await openPage('bill');
const viewsAfterReload = await evaluate(`[...document.querySelectorAll('[data-dataview-tab]')].map(t => ({ id: t.dataset.dataviewTab, name: (t.textContent||'').trim() }))`);
const v2All = await api('/api/repo/meta/data_views_v2');
const builtinIds = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'];
report.viewCrud = {
  builtinDeleteDisabled,
  createPanelOpen,
  createdViewId,
  viewsAfterCreate,
  viewsAfterRename,
  viewsAfterDuplicate,
  viewsAfterReload,
  persisted: Boolean(createdViewId && viewsAfterReload.some((v) => v.id === createdViewId && v.name === '验收视图改名')),
  duplicateRemoved: !duplicateView || !viewsAfterReload.some((v) => v.id === duplicateView.id),
  perObjectBuiltins: Object.fromEntries(
    OBJECT_KEYS.map((k) => [
      k,
      builtinIds.every((id) => (v2All?.value?.views?.[PAGE[k].urn] ?? []).some((v) => v.id === id)),
    ])
  ),
};

// ── F. 面板：筛选（派生）/ 排序 / 字段配置 / 密度 ───────────────────────────
// 账单筛选：状态=已逾期（派生状态走 display）
await clickView('table');
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="filter"]')?.click()`);
await sleep(300);
await evaluate(`document.querySelector('[data-filter-add]')?.click()`);
await sleep(260);
const billFilterPanel = await evaluate(`(() => {
  const panel = document.querySelector('[data-dataview-filter-panel]');
  if (!panel) return { open: false };
  const opts = [...panel.querySelectorAll('select[data-filter-field] option')].map(o => ({ value: o.value, label: o.textContent }));
  const statusOpts = opts.filter(o => o.value === 'status').length;
  return { open: true, fields: opts, hasStatus: statusOpts > 0 };
})()`);
await evaluate(`(async () => {
  const panel = document.querySelector('[data-dataview-filter-panel]');
  const fieldSel = panel.querySelector('select[data-filter-field="0"]');
  const setVal = (el, v) => { const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; setter.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
  setVal(fieldSel, 'status');
  await new Promise(r => setTimeout(r, 240));
  const row = panel.querySelector('[data-filter-row="0"]');
  const valueSel = row.querySelector('select[aria-label="状态取值"]');
  if (valueSel) setVal(valueSel, 'overdue');
  await new Promise(r => setTimeout(r, 600));
  return Boolean(valueSel);
})()`);
await sleep(500);
const billFilteredRows = await evaluate(`(() => {
  const rows = [...document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')];
  return { count: rows.length, titles: rows.map(r => (r.textContent||'').trim().slice(0, 20)), badge: document.querySelector('[data-dataview-filter-count]')?.textContent?.trim() ?? null };
})()`);
await shot('pc-panel-01-bill-filter-overdue', '账单筛选 · 状态=已逾期（派生状态走 fieldDisplay）');
// 清除筛选：重开面板 → 删除条件 → Esc 关闭
await evaluate(`(() => { const p = document.querySelector('[data-dataview-filter-panel]'); if (!p) document.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true; })()`);
await sleep(260);
await evaluate(`(() => { document.querySelector('[data-filter-remove="0"]')?.click(); return true; })()`);
await sleep(450);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(350);
await evaluate(`(() => { if (document.querySelector('[data-dataview-filter-panel]')) document.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true; })()`);
await sleep(350);
const billClearedRows = await evaluate(`document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]').length`);

// 排序面板（账单）
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="sort"]')?.click()`);
await sleep(280);
await evaluate(`document.querySelector('[data-sort-add]')?.click()`);
await sleep(240);
const sortPanel = await evaluate(`(() => {
  const panel = document.querySelector('[data-dataview-sort-panel]');
  if (!panel) return { open: false };
  const sel = panel.querySelector('select[data-sort-field]');
  const opts = sel ? [...sel.options].map(o => ({ value: o.value, label: o.textContent })) : [];
  return { open: true, options: opts };
})()`);
await evaluate(`(async () => {
  const panel = document.querySelector('[data-dataview-sort-panel]');
  const sel = panel.querySelector('select[data-sort-field="0"]');
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, 'amount');
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  await new Promise(r => setTimeout(r, 550));
  return true;
})()`);
await sleep(450);
const sortedRows = await evaluate(`[...document.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')].map(r => (r.textContent||'').trim().slice(0, 20))`);
await evaluate(`(() => { document.querySelector('[data-dataview-toolbar-btn="sort"]')?.click(); return true; })()`);
await sleep(240);
// 清掉排序（回到默认顺序，便于字段配置/密度）
await evaluate(`(async () => {
  document.querySelector('[data-dataview-toolbar-btn="sort"]')?.click();
  await new Promise(r => setTimeout(r, 220));
  const rm = document.querySelector('[data-sort-remove="0"]');
  if (rm) rm.click();
  await new Promise(r => setTimeout(r, 300));
  document.querySelector('[data-dataview-toolbar-btn="sort"]')?.click();
  return true;
})()`);
await sleep(350);

// 字段配置面板（账单：派生不列 + 拖拽 + 宽度输入）
await evaluate(`document.querySelector('[data-dataview-toolbar-btn="fields"]')?.click()`);
await sleep(300);
const fieldConfig = await evaluate(`(() => {
  const panel = document.querySelector('[data-dataview-field-config]');
  if (!panel) return { open: false };
  const rows = [...panel.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'));
  return { open: true, keys: rows, hasDerived: rows.some(k => k === 'overdue' || k === 'time_bucket' || k === 'upcoming_celebration'), widths: panel.querySelectorAll('[data-field-width]').length };
})()`);
await shot('pc-panel-02-field-config', '字段配置面板（显隐/顺序/宽度；派生字段不列）');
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
    settle: 650,
  }
);
const fieldKeysAfterDrag = await evaluate(`[...document.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'))`);
await evaluate(`(() => { document.querySelector('[data-dataview-toolbar-btn="fields"]')?.click(); return true; })()`);
await sleep(240);

// 密度（账单表格 36 ↔ 32）
const gridRowHeight = () =>
  evaluate(`(() => { const tr = document.querySelector('[data-dataview-table-grid] tbody tr[data-dataview-row]'); return tr ? Math.round(tr.getBoundingClientRect().height) : null; })()`);
const rowHeightDefault = await gridRowHeight();
await evaluate(`document.querySelector('[data-dataview-density="compact"]')?.click()`);
await sleep(550);
const rowHeightCompact = await gridRowHeight();
await evaluate(`document.querySelector('[data-dataview-density="default"]')?.click()`);
await sleep(450);

// 日程 + 联系人筛选：派生字段只进筛选（派生筛选 optgroup）
const derivedFilterChecks = {};
for (const [key, expectTitle] of [['event', '时间分组'], ['contact', '近期生日 / 纪念日']]) {
  await openPage(key);
  await clickView('table');
  await evaluate(`document.querySelector('[data-dataview-toolbar-btn="filter"]')?.click()`);
  await sleep(280);
  await evaluate(`document.querySelector('[data-filter-add]')?.click()`);
  await sleep(240);
  derivedFilterChecks[key] = await evaluate(`(() => {
    const panel = document.querySelector('[data-dataview-filter-panel]');
    if (!panel) return { open: false };
    const opts = [...panel.querySelectorAll('select[data-filter-field] option')].map(o => ({ value: o.value, label: o.textContent }));
    const derivedGroup = panel.querySelector('optgroup[label="派生筛选"]');
    return {
      open: true,
      hasDerivedGroup: Boolean(derivedGroup),
      derivedOptions: derivedGroup ? [...derivedGroup.querySelectorAll('option')].map(o => o.textContent) : [],
      hasExpected: opts.some(o => o.label === ${JSON.stringify(expectTitle)}),
    };
  })()`);
  if (key === 'event') await shot('pc-panel-03-event-filter-derived', '日程筛选面板 · 派生「时间分组」只进筛选');
  await evaluate(`(() => { document.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true; })()`);
  await sleep(260);
}

report.panels = {
  billFilter: { panel: billFilterPanel, filteredRows: billFilteredRows, clearedRows: billClearedRows },
  sort: { panel: sortPanel, sortedRows },
  fieldConfig: { ...fieldConfig, afterDragKeys: fieldKeysAfterDrag, indicator: ffIndicator },
  density: { default: rowHeightDefault, compact: rowHeightCompact, declared: await evaluate(`document.querySelector('[data-dataview-table]')?.getAttribute('data-row-height')`) },
  derivedFilters: derivedFilterChecks,
};

// ── G. 深色截图（三对象表格） ─────────────────────────────────────────────
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
await load('dark');
for (const key of OBJECT_KEYS) {
  await openPage(key);
  await clickView('table');
  await shot(`pc-1440-dark-${key}-table`, `PC 深色 · ${PAGE[key].label}表格`);
}
const darkFontScan = await evaluate(FONT_SCAN);
report.fontScale.dark = darkFontScan;
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);

// ── H. 手机 390×844 ───────────────────────────────────────────────────────
await setViewport(390, 844, true);
await load('mobile');
report.mobile = {};
for (const key of OBJECT_KEYS) {
  await openPageMobile(key);
  const m = await evaluate(`(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const cards = [...document.querySelectorAll('[data-dataview-table-cards]')].filter(vis);
    const grid = [...document.querySelectorAll('[data-dataview-table-grid]')].filter(vis);
    const rows = [...document.querySelectorAll('[data-dataview-table-cards] [data-object-row]')].filter(vis);
    const fab = [...__gQA('[data-mobile-composer-fab]')].find(el => el.getBoundingClientRect().height > 0) || null;
    const fr = fab ? fab.getBoundingClientRect() : null;
    const pageEl = document.querySelector('[data-object-page]');
    return {
      cardsVisible: cards.length,
      gridVisible: grid.length,
      cardRows: rows.length,
      cardText: (rows[0]?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120),
      quickAddCount: document.querySelectorAll('[data-object-quick-add], [data-object-quick-add-input]').length,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
      fabDocked: fr ? fr.bottom <= window.innerHeight && fr.bottom >= window.innerHeight - 120 : false,
      fabRect: fr ? { bottom: Math.round(fr.bottom), h: Math.round(fr.height) } : null,
      viewportH: window.innerHeight,
      pageScroll: pageEl ? { clientH: pageEl.clientHeight, scrollH: pageEl.scrollHeight } : null,
    };
  })()`);
  await shot(`mobile-390-light-${key}-cards`, `手机 390×844 · ${PAGE[key].label} · 表格卡片降级`);
  await clickView('board');
  await sleep(380);
  const mb = await evaluate(`(() => ({
    cols: document.querySelectorAll('[data-board-column]').length,
    handles: document.querySelectorAll('[data-board-card] [data-drag-handle]').length,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    hint: document.querySelector('[data-dataview-board-hint]')?.textContent?.trim() ?? null,
  }))()`);
  await shot(`mobile-390-light-${key}-board`, `手机 390×844 · ${PAGE[key].label} · 只读看板`);
  report.mobile[key] = { ...m, board: mb };
}

// ── 汇总 checks ───────────────────────────────────────────────────────────
const exp = report.migration;
const allViews = OBJECT_KEYS.flatMap((k) => Object.entries(report.objects[k].views).map(([id, v]) => [`${k}.${id}`, v]));
const checks = {
  migrationV2Written: Boolean(exp.v2Written),
  migrationLegacyViewKept: Boolean(exp.legacyViewKept),
  migrationTableOrderKept: Array.isArray(exp.tableOrder) && exp.tableOrder.slice(0, 3).join('|') === 'title|amount|status',
  migrationTableHiddenKept: (exp.tableHidden ?? []).includes('tags'),
  migrationBoardCollapsed: (exp.boardCollapsed ?? []).includes('cancelled'),
  migrationLegacyTabVisible: Boolean(exp.legacyTabVisible),
  cleanPerObjectBuiltins: OBJECT_KEYS.every((k) => report.viewCrud.perObjectBuiltins[k] === true),
  allObjectsOpened: OBJECT_KEYS.every(
    (k) =>
      report.objects[k].opened.present &&
      report.objects[k].opened.spec === PAGE[k].urn &&
      report.objects[k].opened.heading === PAGE[k].label &&
      report.objects[k].opened.createBtn
  ),
  sixViewsPerObject: allViews.every(([, v]) => v.bodyTextLen > 0 && v.rows + v.boardCols + v.galleryCards + v.listRows + v.feedItems + v.timelineItems > 0),
  rawValuesZero: allViews.every(([, v]) => v.rawMatches.length === 0),
  boardReadonlyNoHandles: OBJECT_KEYS.every(
    (k) => report.objects[k].boardReadonly.handlesInBoard === 0 && report.objects[k].boardReadonly.handlesInCards === 0 && report.objects[k].boardReadonly.draggableCards === 0
  ),
  boardReadonlyColumns: OBJECT_KEYS.every((k) => report.objects[k].boardReadonly.cols.length >= 2 && report.objects[k].boardReadonly.cols.some((c) => c.cards > 0)),
  boardGroupHint: OBJECT_KEYS.every(
    (k) =>
      report.objects[k].boardReadonly.groupDisabled === true &&
      /该对象无可用状态字段/.test(report.objects[k].boardReadonly.groupTitle ?? '') &&
      /该对象无可用状态字段/.test(report.objects[k].boardReadonly.hintText ?? '')
  ),
  boardCrossColNoWrite: OBJECT_KEYS.every((k) => {
    const a = report.objects[k].boardReadonly.dragAttempt;
    return a.skipped || (a.overlayDuring === false && a.statusBefore === a.statusAfter && a.stillInSrc === true);
  }),
  colReorderIndicator: OBJECT_KEYS.every((k) => {
    const d = report.drag[k].columnReorder;
    return Boolean(d.indicator?.present && d.indicator?.w >= 2 && d.indicator?.dragging);
  }),
  colReorderChanged: OBJECT_KEYS.every((k) => report.drag[k].columnReorder.before.join('|') !== report.drag[k].columnReorder.after.join('|')),
  colReorderPersisted: OBJECT_KEYS.every((k) => report.drag[k].columnReorder.after.join('|') === report.drag[k].columnReorder.afterReload.join('|')),
  colKeyboard: OBJECT_KEYS.every((k) => report.drag[k].columnReorder.keyboard.changed === true),
  colResizeIndicator: OBJECT_KEYS.every((k) => Boolean(report.drag[k].columnResize.indicator?.present && report.drag[k].columnResize.indicator?.tooltip)),
  colResizeChanged: OBJECT_KEYS.every((k) => report.drag[k].columnResize.afterDrag !== report.drag[k].columnResize.before),
  colResizeKeyboard: OBJECT_KEYS.every((k) => report.drag[k].columnResize.afterKeyboard !== report.drag[k].columnResize.afterDrag),
  colResizePersisted: OBJECT_KEYS.every((k) => report.drag[k].columnResize.afterKeyboard === report.drag[k].columnResize.afterReload),
  rowReorderIndicator: OBJECT_KEYS.every((k) => {
    const d = report.drag[k].rowReorder;
    return Boolean(d.indicator?.present && d.indicator?.h >= 2);
  }),
  rowReorderChanged: OBJECT_KEYS.every((k) => report.drag[k].rowReorder.before.join('|') !== report.drag[k].rowReorder.after.join('|')),
  rowReorderPersisted: OBJECT_KEYS.every((k) => report.drag[k].rowReorder.after.join('|') === report.drag[k].rowReorder.afterReload.join('|')),
  rowKeyboard: OBJECT_KEYS.every((k) => {
    const kb = report.drag[k].rowReorder.keyboard;
    return Boolean(kb.changed && kb.indicatorShown && /拿起|移动/.test(kb.grab));
  }),
  dragPersistedToMeta: OBJECT_KEYS.every((k) => {
    const p = report.drag[k].persisted;
    return p.order.length > 0 && Object.keys(p.widths).length > 0 && p.manualOrder.length > 0;
  }),
  viewCreate: Boolean(report.viewCrud.createdViewId && report.viewCrud.createPanelOpen),
  viewRename: report.viewCrud.viewsAfterRename.includes('验收视图改名'),
  viewDuplicate: report.viewCrud.viewsAfterDuplicate.length > report.viewCrud.viewsAfterRename.length,
  viewDelete: report.viewCrud.duplicateRemoved,
  viewPersisted: report.viewCrud.persisted,
  builtinUndeletable: report.viewCrud.builtinDeleteDisabled === true,
  billFilterStatusOverdue: Boolean(report.panels.billFilter.panel.hasStatus) && report.panels.billFilter.filteredRows.count > 0 && report.panels.billFilter.clearedRows > report.panels.billFilter.filteredRows.count,
  sortPanel: Boolean(report.panels.sort.panel.open && report.panels.sort.panel.options.length > 0),
  fieldConfigDerivedHidden: report.panels.fieldConfig.hasDerived === false,
  fieldConfigDrag: report.panels.fieldConfig.indicator === true && report.panels.fieldConfig.afterDragKeys.join('|') !== report.panels.fieldConfig.keys.join('|'),
  densityCompact: report.panels.density.declared === '36' && report.panels.density.default >= 36 && report.panels.density.default <= 37 && report.panels.density.compact >= 32 && report.panels.density.compact <= 33,
  derivedFiltersFilterOnly:
    report.panels.derivedFilters.event.hasDerivedGroup === true &&
    report.panels.derivedFilters.event.hasExpected === true &&
    report.panels.derivedFilters.contact.hasDerivedGroup === true &&
    report.panels.derivedFilters.contact.hasExpected === true,
  billHeaderStrip: report.objects.bill.retained.headerStripPresent === true && /未来 7 天待扣/.test(report.objects.bill.retained.headerStripText ?? '') && /订阅年化成本/.test(report.objects.bill.retained.headerStripText ?? ''),
  eventAttendeesRetained: report.objects.event.retained.hasAttendeesCell === true && report.objects.event.retained.hasLocationCell === true && report.objects.event.retained.hasTimeCell === true && report.objects.event.retained.mentionsAttendee === true,
  contactBirthdayBanner: report.objects.contact.retained.headerStripPresent === true && /近期生日 \/ 纪念日/.test(report.objects.contact.retained.headerStripText ?? '') && report.objects.contact.retained.hasBirthdayCell === true && report.objects.contact.retained.hasCategoryCell === true,
  noInlineQuickAdd: OBJECT_KEYS.every((k) => report.objects[k].opened.quickAddCount === 0 && report.objects[k].layout.quickAddCount === 0),
  composerDocked: OBJECT_KEYS.every((k) => {
    const l = report.objects[k].layout;
    return l.composerBottom !== null && l.composerBottom >= l.viewportH - 40;
  }),
  singleScrollArea: OBJECT_KEYS.every((k) => {
    const l = report.objects[k].layout;
    return (
      l.mainScroll &&
      l.mainScroll.scrollH <= l.mainScroll.clientH + 2 &&
      l.pageScroll.scrollH <= l.pageScroll.clientH + 2 &&
      l.contentScrollable === 'auto'
    );
  }),
  fixedChrome: OBJECT_KEYS.every((k) => report.objects[k].layout.fixedChrome.delta <= 1),
  fontScaleSixTiers:
    OBJECT_KEYS.every((k) => report.fontScale[k].badCount === 0) &&
    darkFontScan.badCount === 0 &&
    OBJECT_KEYS.every((k) => report.fontScale[k].sizeSet.every((s) => ['11px', '12px', '14px', '16px', '18px', '20px'].includes(s))),
  mobileCardsUsable: OBJECT_KEYS.every((k) => {
    const m = report.mobile[k];
    return (
      m.cardsVisible === 1 &&
      m.gridVisible === 0 &&
      m.cardRows >= 3 &&
      m.quickAddCount === 0 &&
      m.overflowX <= 1 &&
      m.pageScroll.scrollH <= m.pageScroll.clientH + 2 &&
      m.fabDocked === true
    );
  }),
  mobileBoard: OBJECT_KEYS.every((k) => report.mobile[k].board.cols >= 2 && report.mobile[k].board.handles === 0 && /该对象无可用状态字段/.test(report.mobile[k].board.hint ?? '')),
  screenshots: shots.length >= 24,
};

report.checks = checks;
report.shots = shots;
const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
report.failedChecks = failed;
fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
console.log(`[item136] checks: ${Object.keys(checks).length - failed.length}/${Object.keys(checks).length} passed`);
if (failed.length) console.log('[item136] FAILED:', failed.join(', '));
console.log(`[item136] shots: ${shots.length}; metrics: ${path.join(outDir, 'metrics.json')}`);

// cleanup
try { ws.close(); } catch { /* noop */ }
chrome.kill();
if (serverProc) serverProc.kill();
if (failed.length) process.exitCode = 1;
