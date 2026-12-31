/**
 * Item 137 验收实测（v3.0 阶段 3C · 剪藏 / 视觉 / 自定义对象接入 DataView · 无依赖 CDP 脚本）。
 *
 * 自包含：未传 `--base-url` 时在独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）启动 `server.js`
 * （需先 `pnpm build`），调用 `scripts/seed-item112.mjs` 灌入基础种子，再追加 Item 137 的
 * 剪藏 / 视觉（含图片 blob）/ 自定义影单配方种子；绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 剪藏：六视图可用 + 零 raw 值；快捷回看筛选；四类拖拽（列重排/列宽/行排序/看板跨列写回 reviewed_at）
 *     + reload 持久化；面板（派生「有摘录」/字段配置派生不列/密度）；布局铁律；导出入口；
 *  B. 视觉：默认画廊视图 + 封面走 blob data_url 图片；时间线（图片封面 + 年/月/日粒度，
 *     兼容 shiguang_media_timeline_granularity 持久化）；看板按媒体类型只读（无拖拽手柄）；
 *     媒体类型快捷筛选；六视图零 raw 值；
 *  C. 自定义：影单配方动态生成 schema/字段（enum/date/datetime/number/money/boolean/longtext/tags）；
 *     六视图零 raw / [object Object]；看板只读；配方增删字段后 reload schema/视图跟随；
 *  D. 布局铁律（三页均无内联新建输入 / composer 落底 / 唯一滚动区 / 关键区固定）；
 *  E. 手机 390×844：剪藏表格降级卡片、视觉画廊、自定义卡片降级，无横向溢出；
 *  F. 字阶 6 档扫描（浅 / 深）；截图存档 docs/design/ui-item137-shots/ + metrics.json。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item137-cdp.mjs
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item137-shots'));
fs.mkdirSync(outDir, { recursive: true });

let baseUrl = arg('--base-url', '').replace(/\/$/, '');
let serverProc = null;
let dataDir = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CLIP_URN = 'urn:shiguang:object:clip:1';
const MEDIA_URN = 'urn:shiguang:object:media:1';
const CUSTOM_URN = 'urn:shiguang:object:custom:item137movie:1';
const CUSTOM_VIEW_ID = `custom:${CUSTOM_URN}`;
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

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
  const port = 3690 + Math.floor(Math.random() * 300);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item137-data-'));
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
  console.log(`[item137] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item137] baseUrl=${baseUrl}`);

// ── Item 137 种子：剪藏 / 视觉（含图片 blob）/ 自定义影单配方 ─────────────
function baseObject(id, specUrn, payload, extra = {}) {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `37000000${String(id.length).padStart(5, '0')}-00001-item137`,
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
    ...extra,
  };
}

const customSpec = {
  spec_urn: CUSTOM_URN,
  schema_version: '1.0.0',
  title: '影单',
  description: '用户自定义对象：影单（Item 137 动态 schema 验收）',
  payload_schema: {
    type: 'object',
    required: ['title'],
    properties: {
      title: { type: 'string', title: '标题' },
      director: { type: 'string', title: '导演' },
      genre: { type: 'string', enum: ['剧情', '科幻', '动画'], title: '类型' },
      watched_on: { type: 'string', format: 'date', title: '看片日期' },
      added_at: { type: 'string', format: 'date-time', title: '收藏时间' },
      score: { type: 'number', title: '评分' },
      ticket: { type: 'number', format: 'money', title: '票价' },
      favorite: { type: 'boolean', title: '收藏' },
      review: { type: 'string', format: 'textarea', title: '观后感' },
      cast: { type: 'array', items: { type: 'string' }, title: '主演' },
    },
    additionalProperties: true,
  },
  actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
  search_index: { title_field: 'title', body_fields: ['director'], facet_fields: [] },
  merge_rules: {
    title: 'lww',
    director: 'lww',
    genre: 'lww',
    watched_on: 'lww',
    added_at: 'lww',
    score: 'lww',
    ticket: 'lww',
    favorite: 'lww',
    review: 'lww',
    cast: 'lww',
  },
};
await api('/api/repo/custom-specs', 'POST', customSpec);

const blobs = [
  baseObject('blob:sha256:item137cover1', 'blob', {}, {}),
  baseObject('blob:sha256:item137cover2', 'blob', {}, {}),
];
await api('/api/repo/blobs', 'POST', {
  blob_id: 'blob:sha256:item137cover1',
  mime_type: 'image/png',
  size_bytes: 70,
  filename: 'whiteboard.png',
  data_url: PNG_DATA_URL,
  local_state: 'local',
  created_at: '2026-12-20T00:00:00.000Z',
});
await api('/api/repo/blobs', 'POST', {
  blob_id: 'blob:sha256:item137cover2',
  mime_type: 'image/png',
  size_bytes: 70,
  filename: 'receipt.png',
  data_url: PNG_DATA_URL,
  local_state: 'local',
  created_at: '2026-12-20T00:00:00.000Z',
});
void blobs;

const seedObjects = [
  // 剪藏：已回看 + 已存档 + 两条摘录 + 站点 + 进度 + 标签
  baseObject(
    'v137_clip_reviewed',
    CLIP_URN,
    {
      title: '少数派：把稍后读变成回看系统',
      source_url: 'https://sspai.com/post/1024',
      site_name: '少数派',
      content: '# 离线快照正文\n\n稍后读的核心是回看节奏。',
      key_points: ['第一条高亮：收件箱要安静', '第二条高亮：每周回看一次'],
      reviewed_at: '2026-12-30T08:00:00+08:00',
      captured_at: '2026-12-29T08:00:00+08:00',
      progress: 0.6,
    },
    { tags: ['阅读', '工具'] }
  ),
  baseObject('v137_clip_unreviewed', CLIP_URN, {
    title: '阮一峰：科技爱好者周刊第 300 期',
    source_url: 'https://www.ruanyifeng.com/blog/weekly-300.html',
    site_name: '阮一峰的网络日志',
    content: '# 周刊正文\n\n本期记录了多条工具与灵感。',
    key_points: ['摘录：每周记录一条想法'],
    reviewed_at: null,
    captured_at: '2026-12-28T08:00:00+08:00',
    progress: null,
  }),
  baseObject(
    'v137_clip_link_only',
    CLIP_URN,
    {
      title: '知乎：如何建立个人知识库',
      source_url: 'https://zhuanlan.zhihu.com/p/2048',
      site_name: '知乎',
      content: '',
      key_points: [],
      reviewed_at: null,
      captured_at: '2026-12-27T08:00:00+08:00',
      progress: null,
    },
    { tags: ['知识管理'] }
  ),
  baseObject('v137_clip_reviewed2', CLIP_URN, {
    title: '抓取失败占位剪藏',
    source_url: 'https://example.com/fetch-failed',
    site_name: 'example.com',
    content: '> ⚠️ 原文抓取失败\n\n仅保留链接。',
    key_points: ['占位摘录'],
    reviewed_at: '2026-12-26T08:00:00+08:00',
    captured_at: '2026-12-25T08:00:00+08:00',
    progress: 1,
  }),
  // 视觉：photo / receipt 带图片 blob；audio / whiteboard 无图回退首字封面
  baseObject(
    'v137_media_photo',
    MEDIA_URN,
    {
      title: '玻璃白板架构评审照片',
      media_kind: 'photo',
      caption: '会议室玻璃白板上的阶段 3 拓扑草图',
      ocr_text: '剪藏 视觉 自定义 DataView',
      media_refs: ['blob:sha256:item137cover1'],
      timestamps: [],
      extracted_meta: {},
      reviewed_at: '2026-12-30T10:00:00+08:00',
      captured_at: '2026-12-29T09:30:00+08:00',
      location: '会议室 A',
      duration_s: null,
    },
    { tags: ['架构'] }
  ),
  baseObject('v137_media_receipt', MEDIA_URN, {
    title: '十二月房租票据',
    media_kind: 'receipt',
    caption: '手写票据：房租 4200 元',
    ocr_text: '房租 4200 元 已付',
    media_refs: ['blob:sha256:item137cover2'],
    timestamps: [],
    extracted_meta: {},
    reviewed_at: null,
    captured_at: '2026-12-28T11:00:00+08:00',
    location: null,
    duration_s: null,
  }),
  baseObject('v137_media_audio', MEDIA_URN, {
    title: '语音备忘：阶段 3 待办',
    media_kind: 'audio',
    caption: '一段 95 秒的语音备忘',
    ocr_text: '',
    media_refs: [],
    timestamps: [],
    extracted_meta: {},
    reviewed_at: null,
    captured_at: '2026-11-15T09:00:00+08:00',
    location: null,
    duration_s: 95,
  }),
  baseObject('v137_media_whiteboard', MEDIA_URN, {
    title: '十一月白板讨论',
    media_kind: 'whiteboard',
    caption: '白板草图（无原始图片）',
    ocr_text: '',
    media_refs: [],
    timestamps: [],
    extracted_meta: {},
    reviewed_at: null,
    captured_at: '2026-11-20T09:00:00+08:00',
    location: null,
    duration_s: null,
  }),
  // 自定义影单（动态 schema 各字段类型）
  baseObject(
    'v137_custom_movie1',
    CUSTOM_URN,
    {
      title: '星际穿越',
      director: '克里斯托弗·诺兰',
      genre: '科幻',
      watched_on: '2026-12-28',
      added_at: '2026-12-20T09:00:00+08:00',
      score: 9.2,
      ticket: 65,
      favorite: true,
      review: '第一行观后感：时间与亲情的母题。\n第二行：配乐出色。',
      cast: ['马修·麦康纳', '安妮·海瑟薇'],
    },
    { tags: ['科幻', '重看'] }
  ),
  baseObject('v137_custom_movie2', CUSTOM_URN, {
    title: '千与千寻',
    director: '宫崎骏',
    genre: '动画',
    watched_on: '2026-12-15',
    added_at: '2026-12-10T09:00:00+08:00',
    score: 9.4,
    ticket: 45,
    favorite: true,
    review: '画面与想象力都非常出色。',
    cast: ['柊瑠美'],
  }),
  baseObject('v137_custom_movie3', CUSTOM_URN, {
    title: '一次别离',
    director: '阿斯哈·法哈蒂',
    genre: '剧情',
    watched_on: '2026-12-01',
    added_at: '2026-11-30T09:00:00+08:00',
    score: 8.6,
    ticket: 39,
    favorite: false,
    review: '',
    cast: [],
  }),
];
const existingObjects = await api('/api/repo/objects');
const existingIds = new Set(existingObjects.map((o) => o.object_id));
for (const obj of seedObjects) {
  if (existingIds.has(obj.object_id)) continue;
  await api('/api/repo/objects', 'POST', obj);
}
console.log('[item137] seeds upserted');

// ── Chrome + CDP ─────────────────────────────────────────────────────────
const cdpPort = 9700 + Math.floor(Math.random() * 250);
const userDataDir = path.join(os.tmpdir(), `shiguang-item137-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item137=${tag}&t=${Date.now()}` });
  await sleep(3000);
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
async function waitForLabel(label, timeout = 12000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await evaluate(
      `Boolean(document.querySelector('aside [role=tab][aria-label=${JSON.stringify(label)}]'))`
    );
    if (ok) return true;
    await sleep(300);
  }
  throw new Error(`sidebar label not found: ${label}`);
}
async function openObjectPage(page) {
  const label = { clip: '剪藏', media: '视觉', custom: '影单' }[page];
  await hoverSidebar();
  await waitForLabel(label);
  await evaluate(`(async () => {
    const el = document.querySelector('aside [role=tab][aria-label=${JSON.stringify(label)}]');
    if (!el) throw new Error('nav missing: ${label}');
    el.click();
    await new Promise(r => setTimeout(r, 1200));
    return true;
  })()`);
  await moveAway();
  await dismissToast();
  await sleep(700);
}
async function openMobileType(viewId) {
  await evaluate(`(async () => {
    const tab = document.querySelector('[data-mobile-tab="objects"]');
    if (!tab) throw new Error('mobile objects tab missing');
    tab.click();
    await new Promise(r => setTimeout(r, 500));
    const el = document.querySelector('[data-mobile-object-type=${JSON.stringify(viewId)}]');
    if (!el) throw new Error('mobile object type missing: ${viewId}');
    el.click();
    await new Promise(r => setTimeout(r, 1100));
    return true;
  })()`);
  await dismissToast();
  await sleep(600);
}
async function clickView(viewId) {
  await dvEval(`return (async () => {
    const tab = dv?.querySelector('[data-dataview-tab="${viewId}"]');
    if (!tab) throw new Error('view tab missing: ${viewId}');
    tab.click();
    await new Promise(r => setTimeout(r, 600));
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
  await sleep(opts.settle ?? 900);
}
const DV = `([...document.querySelectorAll('[data-dataview]')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).pop() ?? null)`;
const dvEval = (body) => evaluate(`(() => { const dv = ${DV}; ${body} })()`);
const rectOf = (selector) => dvEval(`const el = dv?.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width/2, cy: r.y + r.height/2 };`);

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  checks: {},
  clip: { views: {} },
  media: { views: {} },
  custom: { views: {} },
  drag: {},
  panels: {},
  layout: {},
  mobile: {},
  shots: [],
};
const errors = [];

const RAW_PATTERNS = {
  clip: [
    { name: 'object-object', re: /\[object Object\]/ },
    { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
    { name: 'enum-unreviewed', re: /\bunreviewed\b/ },
    { name: 'enum-reviewed', re: /\breviewed\b/ },
    { name: 'enum-archived', re: /\barchived\b/ },
    { name: 'enum-link_only', re: /\blink_only\b/ },
  ],
  media: [
    { name: 'object-object', re: /\[object Object\]/ },
    { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
    { name: 'enum-photo', re: /\bphoto\b/ },
    { name: 'enum-receipt', re: /\breceipt\b/ },
    { name: 'enum-whiteboard', re: /\bwhiteboard\b/ },
    { name: 'enum-audio', re: /\baudio\b/ },
    { name: 'enum-reviewed', re: /\breviewed\b/ },
    { name: 'enum-unreviewed', re: /\bunreviewed\b/ },
  ],
  custom: [
    { name: 'object-object', re: /\[object Object\]/ },
    { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
    { name: 'raw-undefined', re: /\bundefined\b/ },
    { name: 'raw-boolean', re: /\b(true|false)\b/ },
  ],
};
const RAW_SCAN = `(() => { const dv = ${DV}; return { text: dv ? dv.innerText : '' }; })()`;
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

const VIEW_INFO = `(() => {
  const root = ${DV};
  const body = root?.querySelector('[data-dataview-body]');
  const visible = (sel) => [...(root?.querySelectorAll(sel) ?? [])].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length;
  return {
    type: root?.getAttribute('data-dataview-view'),
    spec: root?.getAttribute('data-dataview-spec'),
    bodyTextLen: (body?.innerText || '').trim().length,
    rows: visible('[data-object-row]'),
    tableVisible: visible('[data-dataview-table-grid]'),
    cardsVisible: visible('[data-dataview-table-cards]'),
    boardCols: visible('[data-board-column]'),
    galleryCards: visible('[data-gallery-card]'),
    galleryCovers: visible('[data-gallery-card] img'),
    listRows: visible('[data-list-row]'),
    feedItems: visible('[data-feed-item]'),
    timelineItems: visible('[data-timeline-item]'),
    timelineCovers: visible('[data-timeline-item] img'),
    timelineGranularity: visible('[data-dataview-timeline-granularity]'),
    empty: visible('[data-dataview-empty]'),
  };
})()`;

const viewIds = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'];

async function scanViews(pageKey, shotPrefix) {
  for (const viewId of viewIds) {
    await clickView(viewId);
    const scan = await evaluate(RAW_SCAN);
    const matches = [];
    for (const p of RAW_PATTERNS[pageKey]) {
      const m = scan.text.match(p.re);
      if (m) matches.push({ pattern: p.name, sample: m[0] });
    }
    const info = await evaluate(VIEW_INFO);
    report[pageKey].views[viewId] = { ...info, rawMatches: matches };
    await shot(`${shotPrefix}-view-${viewId}`, `${pageKey} · ${viewId} 视图`);
    await sleep(120);
  }
}

// ── A. 剪藏页 ────────────────────────────────────────────────────────────
await setViewport(1440, 900, false);
await load('clip');
await openObjectPage('clip');
report.clip.defaultView = await dvEval(`return dv?.getAttribute('data-dataview-view')`);
await scanViews('clip', 'pc-1440-light-clip');

// 快捷回看筛选（未回看）
await clickView('table');
await dvEval(`dv?.querySelector('[data-clip-quick-review="unreviewed"]')?.click(); return true`);
await sleep(700);
const clipFilterApplied = await dvEval(`
  const rows = [...dv.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')];
  return {
    count: rows.length,
    titles: rows.map(r => (r.textContent || '').trim().slice(0, 20)),
    filterBadge: dv.querySelector('[data-dataview-filter-count]')?.textContent?.trim() ?? null,
  };`);
await shot('pc-1440-light-clip-quick-filter', '剪藏快捷回看筛选（未回看）+ 计数徽标');
await dvEval(`dv?.querySelector('[data-clip-quick-review="all"]')?.click(); return true`);
await sleep(650);
const clipFilterCleared = await dvEval(`return dv.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]').length`);

// 面板：筛选（派生「有摘录」）+ 字段配置（派生不列）+ 密度
await dvEval(`dv?.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true`);
await sleep(340);
await dvEval(`dv?.querySelector('[data-filter-add]')?.click(); return true`);
await sleep(280);
const clipFilterPanel = await dvEval(`
  const panel = dv.querySelector('[data-dataview-filter-panel]');
  if (!panel) return { open: false };
  const options = [...panel.querySelectorAll('select[data-filter-field] option')].map(o => ({ value: o.value, label: o.textContent }));
  return {
    open: true,
    hasExcerptDerived: options.some(o => o.label === '有摘录'),
    hasDerivedGroup: Boolean(panel.querySelector('optgroup[label="派生筛选"]')),
    fields: options.map(o => o.label),
  };`);
await shot('pc-panel-clip-filter', '剪藏筛选面板（含派生「有摘录」）');
await dvEval(`dv?.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true`);
await sleep(260);

await dvEval(`dv?.querySelector('[data-dataview-toolbar-btn="fields"]')?.click(); return true`);
await sleep(320);
const clipFieldConfig = await dvEval(`
  const panel = dv.querySelector('[data-dataview-field-config]');
  if (!panel) return { open: false };
  const rows = [...panel.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'));
  return { open: true, keys: rows, hasDerived: rows.includes('has_excerpt'), widths: panel.querySelectorAll('[data-field-width]').length };`);
await shot('pc-panel-clip-field-config', '剪藏字段配置面板（派生不列）');
const ffKeys = clipFieldConfig.keys;
const ffDragKey = ffKeys[2];
const ffTargetKey = ffKeys[1];
const ffHandle = await rectOf(`[data-field-config-row="${ffDragKey}"] [data-drag-handle]`);
const ffTargetRect = await rectOf(`[data-field-config-row="${ffTargetKey}"]`);
let ffIndicator = null;
await mouseDrag(
  { x: ffHandle.cx, y: ffHandle.cy },
  { x: ffHandle.cx, y: ffTargetRect.y + 4 },
  {
    during: async () => {
      ffIndicator = await dvEval(`return Boolean(dv.querySelector('[data-drop-indicator][data-field-drop]'))`);
    },
    settle: 700,
  }
);
const clipFieldKeysAfterDrag = await dvEval(`return [...dv.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'))`);
await dvEval(`dv?.querySelector('[data-dataview-toolbar-btn="fields"]')?.click(); return true`);
await sleep(240);

const gridRowHeight = () =>
  dvEval(`const tr = dv.querySelector('[data-dataview-table-grid] tbody tr[data-dataview-row]'); return tr ? Math.round(tr.getBoundingClientRect().height) : null;`);
await clickView('table');
const rowHeightDefault = await gridRowHeight();
await dvEval(`dv?.querySelector('[data-dataview-density="compact"]')?.click(); return true`);
await sleep(650);
const rowHeightCompact = await gridRowHeight();
await dvEval(`dv?.querySelector('[data-dataview-density="default"]')?.click(); return true`);
await sleep(500);
report.panels.clip = {
  filterApplied: clipFilterApplied,
  filterCleared: clipFilterCleared,
  filterPanel: clipFilterPanel,
  fieldConfig: { ...clipFieldConfig, afterDragKeys: clipFieldKeysAfterDrag, indicator: ffIndicator },
  density: {
    default: rowHeightDefault,
    compact: rowHeightCompact,
    declared: await dvEval(`return dv?.querySelector('[data-dataview-table]')?.getAttribute('data-row-height')`),
  },
};

// ── 四类拖拽（剪藏表格 + 看板跨列） ───────────────────────────────────────
const colOrder = () =>
  dvEval(`return [...dv.querySelectorAll('[data-dataview-header] th[data-column-key]')].map(th => th.getAttribute('data-column-key'))`);
await clickView('table');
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
      colIndicatorDuring = await dvEval(`
        const ind = dv.querySelector('[data-drop-indicator][data-col-drop]');
        const src = dv.querySelector('[data-column-key="${dragColKey}"] [data-drag-handle]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(ind).backgroundColor, dragging: src?.getAttribute('data-dragging') === 'true' };`);
      await shot('pc-drag-01-column-reorder-indicator', '剪藏列拖拽重排 · 实时竖线落位指示');
    },
  }
);
const afterCols = await colOrder();
await load('clip-after-col');
await openObjectPage('clip');
const afterColsReload = await colOrder();

const resizeKey = 'site_name';
const widthOfResizeKey = () =>
  dvEval(`const th = dv.querySelector('[data-column-key="${resizeKey}"]'); return th ? Math.round(th.getBoundingClientRect().width) : null;`);
const widthBefore = await widthOfResizeKey();
const resizeHandle = await rectOf(`[data-col-resize-handle="${resizeKey}"]`);
let resizeDuring = null;
await mouseDrag(
  { x: resizeHandle.x + 2, y: resizeHandle.cy },
  { x: resizeHandle.x + 64, y: resizeHandle.cy },
  {
    during: async () => {
      resizeDuring = await dvEval(`
        const ind = dv.querySelector('[data-col-resize-indicator]');
        const tip = dv.querySelector('[data-col-resize-tooltip]');
        if (!ind) return { present: false };
        return { present: true, tooltip: tip?.textContent?.trim() ?? null };`);
      await shot('pc-drag-02-column-resize-indicator', '剪藏列宽拖拽 · 实时竖线 + px tooltip');
    },
  }
);
const widthAfterDrag = await widthOfResizeKey();
await load('clip-after-resize');
await openObjectPage('clip');
const widthAfterReload = await widthOfResizeKey();

const rowIds = () => dvEval(`return [...dv.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')].map(tr => tr.getAttribute('data-row-id'))`);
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
      rowIndicatorDuring = await dvEval(`
        const ind = dv.querySelector('[data-drop-indicator][data-row-drop]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, h: Math.round(r.height), w: Math.round(r.width) };`);
      await shot('pc-drag-03-row-reorder-indicator', '剪藏行拖拽排序 · 实时横线落位指示');
    },
  }
);
const rowsAfter = await rowIds();
await load('clip-after-row');
await openObjectPage('clip');
const rowsAfterReload = await rowIds();

// 键盘行拖拽（Space → ArrowDown → Space + aria-live）
const kbRowId = rowsAfterReload[0];
await dvEval(`const tr = dv.querySelector('[data-row-id="${kbRowId}"]'); const h = tr?.querySelector('[data-drag-handle]'); h?.focus(); return Boolean(h);`);
const liveTexts = () => dvEval(`return [...dv.querySelectorAll('[data-drag-live-region]')].map(e => e.textContent || '').filter(Boolean).join(' | ')`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(220);
const kbGrabMessage = await liveTexts();
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
await sleep(260);
const kbIndicator = await dvEval(`return Boolean(dv.querySelector('[data-drop-indicator][data-keyboard-drop]'))`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
await sleep(700);
const rowsAfterKb = await rowIds();

// 看板跨列（未回看 → 已回看，写回 reviewed_at）
await clickView('board');
const boardState = () =>
  dvEval(`
    const cols = [...dv.querySelectorAll('[data-board-column]')];
    const out = {};
    for (const col of cols) {
      out[col.getAttribute('data-board-column')] = [...col.querySelectorAll('[data-board-card]')].map(c => c.getAttribute('data-board-card'));
    }
    return out;`);
const boardBefore = await boardState();
const dragCardId = boardBefore.unreviewed?.[0];
const cardHandle = await rectOf(`[data-board-card="${dragCardId}"] [data-drag-handle]`);
const targetColEl = await rectOf(`[data-board-column="reviewed"]`);
let boardDuring = null;
await mouseDrag(
  { x: cardHandle.cx, y: cardHandle.cy },
  { x: targetColEl.cx, y: targetColEl.y + 120 },
  {
    steps: 18,
    stepDelay: 45,
    settle: 1400,
    during: async () => {
      boardDuring = await dvEval(`
        const target = dv.querySelector('[data-board-column="reviewed"]');
        const targetBorder = dv.querySelector('[data-drop-target]');
        const line = dv.querySelector('[data-drop-indicator][data-board-drop]');
        const overlay = dv.querySelector('[data-drag-overlay]');
        if (!line) return { line: false, targetBorder: Boolean(targetBorder), targetHighlight: target?.getAttribute('data-board-target') === 'true', overlay: Boolean(overlay) };
        return { line: true, targetBorder: Boolean(targetBorder), targetHighlight: target?.getAttribute('data-board-target') === 'true', overlay: Boolean(overlay) };`);
      await shot('pc-drag-04-board-cross-column-indicator', '剪藏看板跨列拖拽 · 目标列高亮 + 卡片间插入线');
    },
  }
);
await sleep(800);
const boardAfter = await boardState();
await load('clip-after-board');
await openObjectPage('clip');
await clickView('board');
const boardAfterReload = await boardState();
const objectsAfterBoard = await api('/api/repo/objects');
const draggedClip = objectsAfterBoard.find((o) => o.object_id === dragCardId);
report.drag = {
  columnReorder: { before: beforeCols, after: afterCols, afterReload: afterColsReload, indicator: colIndicatorDuring },
  columnResize: { key: resizeKey, before: widthBefore, afterDrag: widthAfterDrag, afterReload: widthAfterReload, indicator: resizeDuring },
  rowReorder: {
    before: rowsBefore,
    after: rowsAfter,
    afterReload: rowsAfterReload,
    indicator: rowIndicatorDuring,
    keyboard: { grab: kbGrabMessage, indicatorShown: kbIndicator, after: rowsAfterKb, changed: rowsAfterKb.join('|') !== rowsAfterReload.join('|') },
  },
  boardCrossColumn: {
    dragCardId,
    beforeColumns: Object.keys(boardBefore),
    afterColumns: Object.keys(boardAfter),
    movedToReviewed: (boardAfterReload.reviewed ?? []).includes(dragCardId),
    reviewedAtAfter: draggedClip?.payload?.reviewed_at ?? null,
    indicator: boardDuring,
  },
};

// 导出入口仍可用（headerActions）
report.clip.exportButton = await evaluate(`(() => { const page = [...document.querySelectorAll('[data-object-page]')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).pop() ?? null; return Boolean(page?.querySelector('[data-clip-export]')); })()`);

// 布局铁律（剪藏页）
const layoutProbe = `(() => {
  const composer = [...document.querySelectorAll('[data-scope-kind] textarea')].find(el => el.offsetParent !== null) || null;
  const composerRect = composer ? composer.closest('[data-scope-kind]')?.getBoundingClientRect() : null;
  const main = document.querySelector('main');
  const page = [...document.querySelectorAll('[data-object-page]')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).pop() ?? null;
  const dv = ${DV};
  const content = dv?.querySelector('[data-object-content]');
  const toolbar = dv?.querySelector('[data-dataview-toolbar]');
  const tabs = dv?.querySelector('[data-dataview-tabs]');
  const header = page?.querySelector('[data-object-page-header]');
  const before = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
  if (content) content.scrollTop = 200;
  const after = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
  if (content) content.scrollTop = 0;
  return {
    quickAddCount: document.querySelectorAll('[data-todo-quick-add], [data-object-quick-add], [data-quick-add], [data-quick-add-advanced]').length,
    contentTextareas: content ? content.querySelectorAll('textarea').length : -1,
    composerBottom: composerRect ? Math.round(composerRect.bottom) : null,
    viewportH: window.innerHeight,
    mainScroll: main ? { clientH: main.clientHeight, scrollH: main.scrollHeight } : null,
    pageScroll: page ? { clientH: page.clientHeight, scrollH: page.scrollHeight } : null,
    contentScrollable: content ? getComputedStyle(content).overflowY : null,
    fixedChrome: { before, after, delta: Math.abs((before.toolbarTop ?? 0) - (after.toolbarTop ?? 0)) },
    createBtn: Boolean(document.querySelector('[data-object-create]')),
  };
})()`;
await clickView('table');
report.layout.clip = await evaluate(layoutProbe);
report.layout.clip.composerBottomAfterScroll = await evaluate(`(() => { const t = [...document.querySelectorAll('[data-scope-kind] textarea')].find(el => el.offsetParent !== null); if (!t) return null; const r = t.closest('[data-scope-kind]').getBoundingClientRect(); return Math.round(r.bottom); })()`);

// ── B. 视觉页 ────────────────────────────────────────────────────────────
await load('media');
await openObjectPage('media');
report.media.defaultView = await dvEval(`return dv?.getAttribute('data-dataview-view')`);
await scanViews('media', 'pc-1440-light-media');
// 画廊封面（blob data_url 图片）
await clickView('gallery');
const mediaGallery = await dvEval(`
  const cards = [...dv.querySelectorAll('[data-gallery-card]')];
  const imgs = [...dv.querySelectorAll('[data-gallery-card] img')];
  return {
    cards: cards.length,
    covers: imgs.length,
    coverSrc: imgs[0]?.getAttribute('src')?.slice(0, 30) ?? null,
    coverLoaded: imgs.every(img => img.complete && img.naturalWidth > 0),
    cardText: cards[0]?.innerText?.slice(0, 80) ?? '',
  };`);
await shot('pc-1440-light-media-gallery-cover', '视觉画廊（默认视图）· 图片封面走 blob data_url');
// 时间线封面 + 粒度（周日/月/年 -> month）
await clickView('timeline');
const mediaTimelineDay = await evaluate(VIEW_INFO);
const mediaGranularityBefore = await dvEval(`return window.localStorage.getItem('shiguang_media_timeline_granularity')`);
await dvEval(`dv?.querySelector('[data-dataview-timeline-granularity] button[aria-label="按年分组时间线"]')?.click(); return true`);
await sleep(600);
const mediaGranularityAfter = await dvEval(`return window.localStorage.getItem('shiguang_media_timeline_granularity')`);
const mediaTimelineYear = await evaluate(VIEW_INFO);
await shot('pc-1440-light-media-timeline-year', '视觉时间线（按年分桶，图片封面优先）');
await load('media-timeline-reload');
await openObjectPage('media');
await clickView('timeline');
const mediaGranularityReload = await dvEval(`return {
  key: window.localStorage.getItem('shiguang_media_timeline_granularity'),
  pressed: dv.querySelector('[data-dataview-timeline-granularity] button[aria-pressed="true"]')?.textContent?.trim() ?? null,
  items: dv.querySelectorAll('[data-timeline-item]').length,
};`);
// 恢复为月（更常用）
await dvEval(`dv?.querySelector('[data-dataview-timeline-granularity] button[aria-label="按月分组时间线"]')?.click(); return true`);
await sleep(500);
// 看板：按媒体类型分组只读（卡片无拖拽手柄）
await clickView('board');
const mediaBoard = await dvEval(`
  const colEls = [...dv.querySelectorAll('[data-board-column]')];
  const cols = colEls.map(c => c.getAttribute('data-board-column'));
  const colLabels = colEls.map(c => (c.querySelector('[data-board-column-header]')?.innerText ?? '').replace(/\\s+/g, ' ').trim());
  const cards = dv.querySelectorAll('[data-board-card]').length;
  const handles = dv.querySelectorAll('[data-board-card] [data-drag-handle]').length;
  return { cols, colLabels, cards, handles, bodyText: (dv?.innerText ?? '').slice(0, 120) };`);
await shot('pc-1440-light-media-board-readonly', '视觉看板 · 按媒体类型分组（只读，无拖拽手柄）');
// 媒体类型快捷筛选
await clickView('gallery');
await dvEval(`dv?.querySelector('[data-media-quick-kind="receipt"]')?.click(); return true`);
await sleep(650);
const mediaFilterApplied = await dvEval(`return {
  cards: dv.querySelectorAll('[data-gallery-card]').length,
  titles: [...dv.querySelectorAll('[data-gallery-card]')].map(c => (c.innerText || '').trim().slice(0, 16)),
};`);
await shot('pc-1440-light-media-kind-filter', '视觉类型快捷筛选（票据）');
await dvEval(`dv?.querySelector('[data-media-quick-kind="all"]')?.click(); return true`);
await sleep(550);
report.media.gallery = mediaGallery;
report.media.timeline = {
  day: mediaTimelineDay,
  year: mediaTimelineYear,
  granularityBefore: mediaGranularityBefore,
  granularityAfter: mediaGranularityAfter,
  reload: mediaGranularityReload,
};
report.media.board = mediaBoard;
report.media.filterApplied = mediaFilterApplied;

// ── C. 自定义对象页（影单 · 动态 schema） ───────────────────────────────
await load('custom');
await openObjectPage('custom');
report.custom.defaultView = await dvEval(`return dv?.getAttribute('data-dataview-view')`);
await scanViews('custom', 'pc-1440-light-custom');
await clickView('table');
const customHeaders = await dvEval(`return [...dv.querySelectorAll('[data-dataview-header] th[data-column-key]')].map(th => ({ key: th.getAttribute('data-column-key'), label: (th.innerText || '').trim() }))`);
const customRows = await dvEval(`
  const rows = [...dv.querySelectorAll('[data-dataview-table-grid] [data-dataview-row]')];
  return rows.map(r => (r.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120));`);
await shot('pc-1440-light-custom-table', '自定义影单表格 · 动态 schema 字段（enum 中文 / 日期短格式 / 金额）');
await clickView('board');
const customBoard = await dvEval(`return {
  cols: [...dv.querySelectorAll('[data-board-column]')].map(c => c.getAttribute('data-board-column')),
  handles: dv.querySelectorAll('[data-board-card] [data-drag-handle]').length,
};`);
await shot('pc-1440-light-custom-board-readonly', '自定义影单看板 · 按类型枚举分组（只读，无拖拽手柄）');
// 自定义页筛选面板派生「有标签」
await clickView('table');
await dvEval(`dv?.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true`);
await sleep(320);
await dvEval(`dv?.querySelector('[data-filter-add]')?.click(); return true`);
await sleep(260);
const customFilterPanel = await dvEval(`
  const panel = dv.querySelector('[data-dataview-filter-panel]');
  if (!panel) return { open: false };
  const options = [...panel.querySelectorAll('select[data-filter-field] option')].map(o => o.textContent);
  return { open: true, options, hasTags: options.some(o => o === '有标签') };`);
await dvEval(`dv?.querySelector('[data-dataview-toolbar-btn="filter"]')?.click(); return true`);
await sleep(240);
report.custom.table = { headers: customHeaders, rows: customRows };
report.custom.board = customBoard;
report.custom.filterPanel = customFilterPanel;
report.custom.layout = await evaluate(layoutProbe);

// 配方增删字段：改配方（加「续集」字段、删「票价」字段）→ reload 后 schema / 视图跟随
const updatedCustomSpec = JSON.parse(JSON.stringify(customSpec));
delete updatedCustomSpec.payload_schema.properties.ticket;
delete updatedCustomSpec.merge_rules.ticket;
updatedCustomSpec.payload_schema.properties.sequel = { type: 'string', title: '续集' };
updatedCustomSpec.merge_rules.sequel = 'lww';
await api('/api/repo/custom-specs', 'POST', updatedCustomSpec);
await load('custom-after-spec');
await openObjectPage('custom');
await clickView('table');
const customHeadersAfter = await dvEval(`return [...dv.querySelectorAll('[data-dataview-header] th[data-column-key]')].map(th => th.getAttribute('data-column-key'))`);
const customSpecScan = await evaluate(RAW_SCAN);
report.custom.specUpdate = {
  headersBefore: customHeaders.map((h) => h.key),
  headersAfter: customHeadersAfter,
  addedSequels: customHeadersAfter.includes('sequel'),
  removedTicket: !customHeadersAfter.includes('ticket'),
  rawAfter: RAW_PATTERNS.custom.filter((p) => p.re.test(customSpecScan.text)).map((p) => p.name),
};
await shot('pc-1440-light-custom-after-spec-change', '自定义配方增删字段后 reload：schema/视图跟随');

// ── D. 深色截图 + 字阶扫描 ───────────────────────────────────────────────
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
await load('dark-custom');
await openObjectPage('custom');
await shot('pc-1440-dark-custom-table', 'PC 深色 · 自定义影单表格（六档字阶 / Linear 调色板）');
const darkFontScan = await evaluate(FONT_SCAN);
await load('dark-clip');
await openObjectPage('clip');
await shot('pc-1440-dark-clip-table', 'PC 深色 · 剪藏表格');
const clipFontScanDark = await evaluate(FONT_SCAN);
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
await load('light-clip-font');
await openObjectPage('clip');
const clipFontScanLight = await evaluate(FONT_SCAN);

// ── E. 手机 390×844 ──────────────────────────────────────────────────────
await setViewport(390, 844, true);
await load('mobile-clip');
await openMobileType('clip');
await clickView('table');
const mobileClip = await dvEval(`
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cards = [...dv.querySelectorAll('[data-dataview-table-cards]')].filter(vis);
  const grid = [...dv.querySelectorAll('[data-dataview-table-grid]')].filter(vis);
  const rows = [...dv.querySelectorAll('[data-dataview-table-cards] [data-object-row]')].filter(vis);
  const page = [...document.querySelectorAll('[data-object-page]')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).pop() ?? null;
  return {
    cardsVisible: cards.length,
    gridVisible: grid.length,
    cardRows: rows.length,
    cardText: rows[0]?.innerText?.slice(0, 60) ?? '',
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    viewportH: window.innerHeight,
    pageScroll: page ? { clientH: page.clientHeight, scrollH: page.scrollHeight } : null,
  };`);
await shot('mobile-390-light-clip-cards', '手机 390×844 · 剪藏表格降级卡片列表');
await openMobileType('media');
const mobileMedia = await dvEval(`const gridEl = dv.querySelector('[data-dataview-gallery]'); return {
  view: dv?.getAttribute('data-dataview-view'),
  cards: dv.querySelectorAll('[data-gallery-card]').length,
  covers: dv.querySelectorAll('[data-gallery-card] img').length,
  gridColumns: gridEl ? getComputedStyle(gridEl).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
  overflowX: document.documentElement.scrollWidth - window.innerWidth,
};`);
await shot('mobile-390-light-media-gallery', '手机 390×844 · 视觉画廊（2 列 + 图片封面）');
await openMobileType(CUSTOM_VIEW_ID);
await clickView('table');
const mobileCustom = await dvEval(`
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cards = [...dv.querySelectorAll('[data-dataview-table-cards]')].filter(vis);
  const rows = [...dv.querySelectorAll('[data-dataview-table-cards] [data-object-row]')].filter(vis);
  return {
    cardsVisible: cards.length,
    cardRows: rows.length,
    cardText: rows[0]?.innerText?.slice(0, 70) ?? '',
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  };`);
await shot('mobile-390-light-custom-cards', '手机 390×844 · 自定义影单卡片降级');
report.mobile = { clip: mobileClip, media: mobileMedia, custom: mobileCustom };

// ── 汇总 checks ─────────────────────────────────────────────────────────
const viewsOk = (key) =>
  viewIds.every((id) => {
    const v = report[key].views[id];
    return v && v.rawMatches.length === 0 && v.bodyTextLen > 0;
  });
const rawZero = (key) => viewIds.every((id) => (report[key].views[id]?.rawMatches ?? []).length === 0);
const d = report.drag;
const checks = {
  clipSixViewsOk: viewsOk('clip'),
  clipRawValuesZero: rawZero('clip'),
  clipDefaultTableView: report.clip.defaultView === 'table',
  clipQuickFilterApplied: report.panels.clip.filterApplied.count === 2 && report.panels.clip.filterApplied.filterBadge === '1',
  clipQuickFilterCleared: report.panels.clip.filterCleared === 4,
  clipFilterPanelDerived: Boolean(report.panels.clip.filterPanel.hasExcerptDerived && report.panels.clip.filterPanel.hasDerivedGroup),
  clipFieldConfigDerivedHidden: report.panels.clip.fieldConfig.hasDerived === false,
  clipFieldConfigDrag: report.panels.clip.fieldConfig.indicator === true && report.panels.clip.fieldConfig.afterDragKeys.join('|') !== report.panels.clip.fieldConfig.keys.join('|'),
  clipDensityCompact:
    report.panels.clip.density.declared === '36' &&
    report.panels.clip.density.default >= 36 &&
    report.panels.clip.density.default <= 37 &&
    report.panels.clip.density.compact >= 32 &&
    report.panels.clip.density.compact <= 33,
  colReorderIndicator: Boolean(d.columnReorder.indicator?.present && d.columnReorder.indicator?.w >= 2),
  colReorderChanged: d.columnReorder.before.join('|') !== d.columnReorder.after.join('|'),
  colReorderPersisted: d.columnReorder.after.join('|') === d.columnReorder.afterReload.join('|'),
  colResizeIndicator: Boolean(d.columnResize.indicator?.present && d.columnResize.indicator?.tooltip),
  colResizeChanged: d.columnResize.afterDrag !== d.columnResize.before,
  colResizePersisted: d.columnResize.afterDrag === d.columnResize.afterReload,
  rowReorderIndicator: Boolean(d.rowReorder.indicator?.present && d.rowReorder.indicator?.h >= 2),
  rowReorderChanged: d.rowReorder.before.join('|') !== d.rowReorder.after.join('|'),
  rowReorderPersisted: d.rowReorder.after.join('|') === d.rowReorder.afterReload.join('|'),
  rowKeyboard: Boolean(d.rowReorder.keyboard.changed && d.rowReorder.keyboard.indicatorShown && /拿起|移动/.test(d.rowReorder.keyboard.grab)),
  boardCrossColIndicator: Boolean(d.boardCrossColumn.indicator?.line && d.boardCrossColumn.indicator?.targetBorder && d.boardCrossColumn.indicator?.targetHighlight),
  boardCrossColMoved: Boolean(d.boardCrossColumn.movedToReviewed),
  boardCrossColWroteReviewedAt: Boolean(d.boardCrossColumn.reviewedAtAfter && !Number.isNaN(new Date(d.boardCrossColumn.reviewedAtAfter).getTime())),
  clipExportEntry: report.clip.exportButton === true,
  clipLayoutNoInlineQuickAdd: report.layout.clip.quickAddCount === 0 && report.layout.clip.contentTextareas === 0,
  clipLayoutComposerDocked:
    report.layout.clip.composerBottom !== null &&
    report.layout.clip.composerBottom >= report.layout.clip.viewportH - 40 &&
    report.layout.clip.composerBottomAfterScroll === report.layout.clip.composerBottom,
  clipLayoutSingleScrollArea:
    report.layout.clip.mainScroll &&
    report.layout.clip.mainScroll.scrollH <= report.layout.clip.mainScroll.clientH + 2 &&
    report.layout.clip.pageScroll.scrollH <= report.layout.clip.pageScroll.clientH + 2 &&
    report.layout.clip.contentScrollable === 'auto',
  clipLayoutFixedChrome: report.layout.clip.fixedChrome.delta <= 1,
  mediaDefaultGallery: report.media.defaultView === 'gallery',
  mediaSixViewsOk: viewsOk('media'),
  mediaRawValuesZero: rawZero('media'),
  mediaGalleryCoverFromBlob:
    report.media.gallery.cards === 5 &&
    report.media.gallery.covers === 2 &&
    Boolean(report.media.gallery.coverSrc?.startsWith('data:image/')) &&
    report.media.gallery.coverLoaded === true,
  mediaTimelineCoverAndItems:
    report.media.timeline.day.timelineItems === 5 &&
    report.media.timeline.day.timelineCovers === 2 &&
    report.media.timeline.day.timelineGranularity >= 1,
  mediaTimelineGranularityCompat:
    report.media.timeline.granularityAfter === 'year' &&
    report.media.timeline.reload.key === 'year' &&
    report.media.timeline.reload.pressed === '年' &&
    report.media.timeline.year.timelineItems === 5,
  mediaBoardReadonlyByKind:
    report.media.board.cols.join('|') === 'whiteboard|receipt|photo|audio|video|document|image' &&
    report.media.board.handles === 0 &&
    report.media.board.cards === 5 &&
    report.media.board.colLabels.some((l) => l.startsWith('未设置') && !/\bimage\b/.test(l)),
  mediaKindQuickFilter: report.media.filterApplied.cards === 1 && report.media.filterApplied.titles.join('').includes('十二月房租票据'),
  customSixViewsOk: viewsOk('custom'),
  customRawValuesZero: rawZero('custom'),
  customDynamicFields:
    report.custom.table.headers.map((h) => h.key).join('|') ===
      'title|director|genre|watched_on|added_at|score|ticket|favorite|review|cast|tags' &&
    ['类型', '看片日期', '票价', '观后感', '主演'].every((label) => report.custom.table.headers.some((h) => h.label.includes(label))),
  customNoRawEnumOrIso:
    ['科幻', '动画', '剧情'].every((label) => report.custom.table.rows.join(' ').includes(label)) &&
    report.custom.table.rows.every((t) => !/20\d\d-\d\d-\d\dT\d\d/.test(t) && !/\[object Object\]/.test(t)),
  customBoardReadonlyByEnum:
    report.custom.board.cols.join('|') === '剧情|科幻|动画' && report.custom.board.handles === 0,
  customFilterPanelDerived: Boolean(report.custom.filterPanel.open && report.custom.filterPanel.hasTags),
  customLayoutNoInlineQuickAdd: report.custom.layout.quickAddCount === 0 && report.custom.layout.contentTextareas === 0,
  customLayoutComposerDocked:
    report.custom.layout.composerBottom !== null &&
    report.custom.layout.composerBottom >= report.custom.layout.viewportH - 40,
  customSpecAddRemoveFollows:
    report.custom.specUpdate.addedSequels === true &&
    report.custom.specUpdate.removedTicket === true &&
    report.custom.specUpdate.rawAfter.length === 0,
  fontScaleSixTiers:
    clipFontScanLight.badCount === 0 &&
    clipFontScanDark.badCount === 0 &&
    darkFontScan.badCount === 0 &&
    clipFontScanLight.sizeSet.every((s) => ['11px', '12px', '14px', '16px', '18px', '20px'].includes(s)),
  mobileClipCardsUsable:
    report.mobile.clip.cardsVisible === 1 &&
    report.mobile.clip.gridVisible === 0 &&
    report.mobile.clip.cardRows === 4 &&
    report.mobile.clip.overflowX <= 1 &&
    report.mobile.clip.pageScroll.scrollH <= report.mobile.clip.pageScroll.clientH + 2,
  mobileMediaGalleryUsable:
    report.mobile.media.view === 'gallery' &&
    report.mobile.media.cards === 5 &&
    report.mobile.media.covers === 2 &&
    report.mobile.media.gridColumns === 2 &&
    report.mobile.media.overflowX <= 1,
  mobileCustomCardsUsable:
    report.mobile.custom.cardsVisible === 1 &&
    report.mobile.custom.cardRows === 3 &&
    report.mobile.custom.overflowX <= 1,
  screenshots: shots.length >= 20,
};
report.fontScale = { clipLight: clipFontScanLight, clipDark: clipFontScanDark, customDark: darkFontScan };
report.checks = checks;
report.shots = shots;
const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
report.failedChecks = failed;
fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
console.log(`[item137] checks: ${Object.keys(checks).length - failed.length}/${Object.keys(checks).length} passed`);
if (failed.length) console.log('[item137] FAILED:', failed.join(', '));
console.log(`[item137] shots: ${shots.length}; metrics: ${path.join(outDir, 'metrics.json')}`);

try { ws.close(); } catch { /* noop */ }
chrome.kill();
if (serverProc) serverProc.kill();
if (failed.length) process.exitCode = 1;
