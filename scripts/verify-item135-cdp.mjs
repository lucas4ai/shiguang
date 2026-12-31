/**
 * Item 135 验收实测（v3.0 阶段 3A · 任务 / 灵感 / 笔记对象接入 · 无依赖 CDP 脚本）。
 *
 * 自包含：未传 `--base-url` 时在独立端口 + 隔离 SHIGUANG_DATA_DIR（临时目录）启动 `server.js`
 * （需先 `pnpm build`），并调用 `scripts/seed-item112.mjs` 灌入基础种子，再追加 Item 135 种子；
 * 绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 旧偏好迁移：appflowy_views_v1 + shiguang_columns_task + shiguang_board_task → 写 data_views_v2；
 *     旧视图 id 别名（笔记 card → gallery、灵感 graph 例外）；
 *  B. 三个对象六视图（table/board/gallery/list/feed/timeline）可用 + 文本零 raw 枚举 / ISO / [object Object]；
 *  C. 灵感图谱（graph 例外）懒加载可用 + 移动端降级列表；
 *  D. 笔记阅读态 Markdown 详情（.markdown-body）+ 表格无左侧行选择键 + 只读看板提示；
 *  E. 四类拖拽：列重排 / 列宽（双击自适应）/ 行排序 / 看板跨列（任务写回状态、灵感写回成熟度），reload 保持；
 *  F. 工具栏：任务快捷筛选（状态 chips + 权限下拉）/ 筛选面板 / 排序 / 字段配置 / 密度；
 *     视图新增 / 重命名 / 复制 / 删除 + reload 持久化 + 内置不可删；
 *  G. 布局铁律：无内联新建输入；composer 落底；一页不滚动；内容区唯一滚动；关键区固定；
 *  H. 手机 390×844 卡片降级 + 灵感图谱降级 + 无横向溢出；
 *  I. 截图存档 `docs/design/ui-item135-shots/` + metrics.json（浅/深 × 3 对象 + 六视图代表 + 手机）。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item135-cdp.mjs
 *   node scripts/verify-item135-cdp.mjs --out docs/design/ui-item135-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item135-shots'));
fs.mkdirSync(outDir, { recursive: true });

let baseUrl = arg('--base-url', '').replace(/\/$/, '');
let serverProc = null;
let dataDir = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const TASK_URN = 'urn:shiguang:object:task:1';
const IDEA_URN = 'urn:shiguang:object:idea:1';
const NOTE_URN = 'urn:shiguang:object:note:1';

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
  const port = 3960 + Math.floor(Math.random() * 300);
  baseUrl = `http://127.0.0.1:${port}`;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-item135-data-'));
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
  console.log(`[item135] isolated server ${baseUrl} data=${dataDir}`);
}
console.log(`[item135] baseUrl=${baseUrl}`);

// ── 追加 Item 135 种子（任务 5 态 / 灵感 4 成熟度 / 笔记 4 状态 + Markdown 正文） ─────
function mkObject(id, specUrn, payload, extra = {}) {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.2.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `40000000${String(id.length).padStart(5, '0')}-00001-item135`,
    created_at: '2026-12-20T02:00:00.000Z',
    updated_at: '2026-12-31T02:00:00.000Z',
    ...extra,
  };
}

const seedObjects = [
  mkObject('v135_task_queued', TASK_URN, {
    title: '排队中的任务：整理阶段 3A 接入清单',
    content: '列出任务 / 灵感 / 笔记三个对象需要迁移的字段与视图。',
    status: 'queued',
    permission_scope: 'local_read',
    summary: '接入清单',
    artifacts: [],
    logs: [],
  }, { tags: ['接入', '任务'] }),
  mkObject('v135_task_await', TASK_URN, {
    title: '待授权：联网检索阶段 3 验收资料',
    content: '需要网络权限去拉取公开文档核对字段口径。',
    status: 'awaiting_approval',
    permission_scope: 'network',
    summary: '联网检索',
    artifacts: [],
    logs: ['等待用户授权'],
  }, { tags: ['联网'] }),
  mkObject('v135_task_running', TASK_URN, {
    title: '执行中：把任务页迁到统一对象页壳',
    content: '任务页瘦身为 createTaskSchema + ObjectPage，保留详情与快捷筛选。',
    status: 'running',
    permission_scope: 'local_write',
    summary: '任务页迁移',
    artifacts: [{ name: 'plan.md', kind: 'file' }],
    logs: ['开始迁移', '已接入 schema'],
  }, { tags: ['接入', '组件'] }),
  mkObject('v135_task_done', TASK_URN, {
    title: '已完成：梳理 fieldDisplay 零 raw 值路径',
    content: '核对六视图字段输出统一走 fieldDisplay。',
    status: 'completed',
    permission_scope: 'local_read',
    completed_at: '2026-12-30T08:00:00+08:00',
    summary: '零 raw 值',
    artifacts: [{ name: 'report.md', kind: 'file' }, { name: 'metrics.json', kind: 'file' }],
    logs: ['完成校验'],
  }, { tags: ['验收'] }),
  mkObject('v135_task_failed', TASK_URN, {
    title: '失败：受控执行旧看板脚本',
    content: '执行旧的看板演示脚本失败。',
    status: 'failed',
    permission_scope: 'exec',
    error_message: '脚本已下线',
    summary: '脚本失败',
    artifacts: [],
    logs: ['执行失败'],
  }, { tags: ['清理'] }),

  mkObject('v135_idea_spark', IDEA_URN, {
    title: '灵感：对象页只给 schema',
    content: '每个对象只描述字段与写入口，视图统一由 DataView 渲染。',
    trigger_context: '通勤路上',
    status: 'spark',
    pinned_at: null,
  }, { tags: ['想法', '架构'] }),
  mkObject('v135_idea_growing', IDEA_URN, {
    title: '灵感：把图谱接成 DataView 的例外视图',
    content: '图谱作为 graph 例外，参与视图标签切换，仍按需懒加载 Cytoscape。',
    trigger_context: '架构评审',
    status: 'growing',
    next_question: '图谱筛选是否与表格共用视图 filter？',
    pinned_at: null,
  }, { tags: ['图谱'] }),
  mkObject('v135_idea_ready', IDEA_URN, {
    title: '灵感：笔记流时间线交给 DataViewTimeline',
    content: '笔记的卡片与时间线视图都可以由内置 gallery / timeline 承载。',
    trigger_context: '对象 UI 复盘',
    status: 'ready',
    pinned_at: '2026-12-29T03:00:00.000Z',
  }, { tags: ['笔记'] }),
  mkObject('v135_idea_archived', IDEA_URN, {
    title: '灵感：旧卡片流方案（已归档）',
    content: '旧的瀑布流卡片方案已由画廊视图替代。',
    trigger_context: '历史方案',
    status: 'archived',
    pinned_at: null,
  }, { tags: ['历史'] }),

  mkObject('v135_note_draft', NOTE_URN, {
    title: '草稿：阶段 3A 接入笔记',
    content: '# 阶段 3A 接入笔记\n\n- 任务：状态 / 权限 / 产物 / 日志\n- 灵感：图谱例外\n- 笔记：**Markdown** 阅读态保留',
    status: 'draft',
    category: '研究',
    word_count: 56,
    reading_minutes: 1,
    pinned_at: null,
  }, { tags: ['笔记', '接入'] }),
  mkObject('v135_note_writing', NOTE_URN, {
    title: '撰写中：DataView 六视图验收要点',
    content: '# 六视图验收要点\n\n| 视图 | 要点 |\n| --- | --- |\n| 表格 | 列重排 / 列宽 / 行排序 |\n| 看板 | 跨列写回 |\n\n1. 零 raw 值\n2. 拖拽实时指示\n\n> 布局铁律：composer 落底。',
    status: 'writing',
    category: '验收',
    word_count: 120,
    reading_minutes: 1,
    pinned_at: null,
  }, { tags: ['验收', '视图'] }),
  mkObject('v135_note_done', NOTE_URN, {
    title: '已定稿：fieldDisplay 唯一出口',
    content: '# fieldDisplay 唯一出口\n\n所有视图字段值统一经 `fieldDisplay` 输出。',
    status: 'done',
    category: '规范',
    word_count: 48,
    reading_minutes: 1,
    pinned_at: null,
  }, { tags: ['规范'] }),
  mkObject('v135_note_archived', NOTE_URN, {
    title: '已归档：旧卡片视图方案',
    content: '旧的笔记卡片视图由画廊视图替代（旧 view id card → gallery）。',
    status: 'archived',
    category: '历史',
    word_count: 40,
    reading_minutes: 1,
    pinned_at: null,
  }, { tags: ['历史'] }),
];

for (const obj of seedObjects) {
  await api('/api/repo/objects', 'POST', obj);
}
console.log('[item135] extra seeds upserted');

// ── Chrome + CDP ──────────────────────────────────────────────────────────
const cdpPort = 9780 + Math.floor(Math.random() * 160);
const userDataDir = path.join(os.tmpdir(), `shiguang-item135-cdp-${Date.now()}`);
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
  const helpers =
    "const __vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };" +
    "const __q = (sel) => [...document.querySelectorAll(sel)].find(__vis) || document.querySelector(sel);" +
    "const __qa = (sel) => [...document.querySelectorAll(sel)].filter(__vis);";
  const wrapped = `(() => { ${helpers} return (${expression}); })()`;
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
  evaluate(`(() => { const b = __q('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item135=${tag}&t=${Date.now()}` });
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
async function openDesktop(label) {
  await hoverSidebar();
  await evaluate(`(async () => {
    const el = __q('aside [role=tab][aria-label="${label}"]');
    if (!el) throw new Error('nav missing: ${label}');
    el.click();
    await new Promise(r => setTimeout(r, 1000));
    return true;
  })()`);
  await moveAway();
  await dismissToast();
  await sleep(500);
}
async function openMobile(typeId) {
  await evaluate(`(async () => {
    const tab = __q('[data-mobile-tab="objects"]');
    if (!tab) throw new Error('mobile objects tab missing');
    tab.click();
    await new Promise(r => setTimeout(r, 500));
    const el = __q('[data-mobile-object-type="${typeId}"]');
    if (!el) throw new Error('mobile entry missing: ${typeId}');
    el.click();
    await new Promise(r => setTimeout(r, 1000));
    return true;
  })()`);
  await dismissToast();
  await sleep(500);
}
async function clickView(viewId) {
  await evaluate(`(async () => {
    const tab = __q('[data-dataview-tab="${viewId}"]');
    if (!tab) throw new Error('view tab missing: ${viewId}');
    tab.click();
    await new Promise(r => setTimeout(r, 560));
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
  evaluate(`(() => { const el = __q(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width/2, cy: r.y + r.height/2 }; })()`);

const report = {
  baseUrl,
  dataDir: dataDir ?? '(external --base-url)',
  checks: {},
  migration: {},
  objects: {},
  drag: {},
  panels: {},
  viewCrud: {},
  layout: {},
  mobile: {},
  shots: [],
};
const RAW_SCAN = `(() => {
  const root = __q('[data-dataview]');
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

const RAW_PATTERNS = {
  task: [
    { name: 'object-object', re: /\[object Object\]/ },
    { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
    { name: 'enum-queued', re: /\bqueued\b/ },
    { name: 'enum-awaiting_approval', re: /\bawaiting_approval\b/ },
    { name: 'enum-running', re: /\brunning\b/ },
    { name: 'enum-completed', re: /\bcompleted\b/ },
    { name: 'enum-failed', re: /\bfailed\b/ },
    { name: 'enum-local_read', re: /\blocal_read\b/ },
    { name: 'enum-local_write', re: /\blocal_write\b/ },
    { name: 'enum-network', re: /\bnetwork\b/ },
    { name: 'enum-exec', re: /\bexec\b/ },
  ],
  idea: [
    { name: 'object-object', re: /\[object Object\]/ },
    { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
    { name: 'enum-spark', re: /\bspark\b/ },
    { name: 'enum-growing', re: /\bgrowing\b/ },
    { name: 'enum-ready', re: /\bready\b/ },
    { name: 'enum-archived', re: /\barchived\b/ },
  ],
  note: [
    { name: 'object-object', re: /\[object Object\]/ },
    { name: 'iso', re: /\b20\d\d-\d\d-\d\dT\d\d:\d\d/ },
    { name: 'enum-draft', re: /\bdraft\b/ },
    { name: 'enum-writing', re: /\bwriting\b/ },
    { name: 'enum-done', re: /\bdone\b/ },
    { name: 'enum-archived', re: /\barchived\b/ },
  ],
};
const VIEW_IDS = ['table', 'board', 'gallery', 'list', 'feed', 'timeline'];
const scanViews = async (key, label, shotsFor) => {
  const out = {};
  for (const viewId of VIEW_IDS) {
    await clickView(viewId);
    const scanText = await evaluate(RAW_SCAN);
    const matches = [];
    for (const p of RAW_PATTERNS[key]) {
      const m = scanText.text.match(p.re);
      if (m) matches.push({ pattern: p.name, sample: m[0] });
    }
    const info = await evaluate(`(() => {
      const root = __q('[data-dataview]');
      const body = __q('[data-dataview-body]');
      const visible = (sel) => [...__qa(sel)].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).length;
      return {
        viewId: root?.getAttribute('data-dataview-view-id'),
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
    out[viewId] = { ...info, rawMatches: matches };
    if (shotsFor.includes(viewId)) {
      await shot(`pc-1440-light-${key}-${viewId}`, `PC 浅色 · ${label} · ${viewId} 视图`);
    }
    await sleep(100);
  }
  return out;
};

// ── A. 旧偏好迁移（任务：appflowy_views_v1 + shiguang_columns_task + shiguang_board_task） ──
const legacyV1 = {
  version: 1,
  views: {
    [TASK_URN]: [
      {
        id: 'af_legacy_task',
        name: '旧任务看板',
        type: 'board',
        sorts: [],
        filters: [],
        combinator: 'and',
        search: '',
        settings: {
          hiddenFields: ['logs'],
          fieldOrder: ['title', 'status', 'permission_scope'],
          groupBy: 'status',
          dateField: 'updated_at',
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
  ['shiguang_columns_task', 'shiguang_board_task', 'shiguang_field_order_v1', 'shiguang_view_${TASK_URN}', 'shiguang_view_${IDEA_URN}', 'shiguang_view_${NOTE_URN}', 'shiguang_columns_idea', 'shiguang_columns_note'].forEach((k) => window.localStorage.removeItem(k));
  window.localStorage.setItem('shiguang_columns_task', JSON.stringify({ order: ['title', 'status', 'permission_scope', 'artifacts'], hidden: ['logs'] }));
  window.localStorage.setItem('shiguang_board_task', JSON.stringify({ collapsedColumns: ['completed'] }));
  return true;
})()`);
await load('migration-2');
await openDesktop('任务');
const metaAfterMigrate = await api('/api/repo/meta/data_views_v2');
const migrated = metaAfterMigrate?.value;
const taskViewsAfterMigrate = migrated?.views?.[TASK_URN] ?? [];
report.migration = {
  v2Written: Boolean(migrated && migrated.version === 2),
  viewIds: taskViewsAfterMigrate.map((v) => v.id),
  legacyViewKept: taskViewsAfterMigrate.some((v) => v.id === 'af_legacy_task' && v.type === 'board'),
  tableOrder: taskViewsAfterMigrate.find((v) => v.id === 'table')?.fields?.order ?? [],
  tableHidden: taskViewsAfterMigrate.find((v) => v.id === 'table')?.fields?.hidden ?? [],
  boardCollapsed: taskViewsAfterMigrate.find((v) => v.id === 'board')?.collapsedColumns ?? [],
  legacyTabVisible: await evaluate(`Boolean(__q('[data-dataview-tab="af_legacy_task"]'))`),
};
console.log('[item135] migration', JSON.stringify(report.migration));

// 重置干净默认态（data_views_v2 空 + 清旧键）；预置旧视图 id 别名（笔记 card / 灵感 graph）
await api('/api/repo/meta/data_views_v2', 'PUT', { value: { version: 2, views: {} } });
await api('/api/repo/meta/appflowy_views_v1', 'PUT', { value: null });
await evaluate(`(() => {
  ['shiguang_columns_task', 'shiguang_board_task', 'shiguang_columns_idea', 'shiguang_columns_note', 'shiguang_field_order_v1',
   'shiguang_view_${TASK_URN}', 'shiguang_view_${IDEA_URN}', 'shiguang_view_${NOTE_URN}'].forEach((k) => window.localStorage.removeItem(k));
  window.localStorage.setItem('shiguang_view_${NOTE_URN}', 'card');
  window.localStorage.setItem('shiguang_view_${IDEA_URN}', 'graph');
  return true;
})()`);
await load('clean');

// ── B/D. 笔记（先验证旧视图 id card → gallery 别名） ─────────────────────
await openDesktop('笔记');
const noteAlias = await evaluate(`(() => {
  const root = __q('[data-dataview]');
  return {
    viewId: root?.getAttribute('data-dataview-view-id'),
    type: root?.getAttribute('data-dataview-view'),
    galleryCards: __qa('[data-gallery-card]').length,
  };
})()`);
report.migration.noteCardAlias = noteAlias;
await shot('pc-1440-light-note-gallery', 'PC 浅色 · 笔记 · 画廊视图（旧 card 别名 → gallery）');
await clickView('table');
const noteViews = await scanViews('note', '笔记', ['table', 'timeline']);
// scanViews 会切到 board 结尾；先切回 table 检查选择键 + 打开阅读态
await clickView('table');
const noteTableCheck = await evaluate(`(() => {
  const table = __q('[data-dataview-table-grid]');
  return {
    hasTable: Boolean(table),
    checkboxCount: __qa('[data-dataview-table-grid] input[type=checkbox]').length,
    selectionBar: __qa('[data-table-selection-bar]').length,
    colSelect: __qa('[data-col-select]').length,
  };
})()`);
// 阅读态 Markdown 详情（点击第一行 → ObjectWorkspace 整页详情）
await evaluate(`(() => { const row = __q('[data-dataview-table-grid] [data-dataview-row]'); if (!row) throw new Error('note row missing'); row.click(); return true; })()`);
await sleep(900);
const noteRead = await evaluate(`(() => {
  const body = __q('.markdown-body');
  const text = body ? body.innerText : '';
  return { markdownVisible: Boolean(body), hasHeading: /阶段 3A 接入笔记|六视图验收要点|fieldDisplay|旧卡片/.test(text), len: text.length };
})()`);
report.objects.noteRead = noteRead;
// 回到列表（重载 + 打开）
await load('note-back');
await openDesktop('笔记');
await clickView('board');
const noteBoard = await evaluate(`(() => {
  const hint = __q('[data-dataview-board-hint]');
  return {
    hint: hint?.textContent?.trim() ?? null,
    cols: __qa('[data-board-column]').length,
    handles: __qa('[data-board-card] [data-drag-handle]').length,
  };
})()`);
report.objects.noteBoard = noteBoard;
await shot('pc-1440-light-note-board', 'PC 浅色 · 笔记 · 只读看板（无写入口提示 + 无拖拽手柄）');
report.objects.noteViews = noteViews;

// 笔记视图 CRUD（新增 / 重命名 / 复制 / 删除 + reload 持久化）
await clickView('table');
await evaluate(`__q('[data-dataview-tab-add]')?.click()`);
await sleep(320);
const noteCreatePanelOpen = await evaluate(`Boolean(__q('[data-dataview-create-panel]'))`);
await evaluate(`(() => {
  const input = __q('[data-create-view-name]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '验收视图');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`);
await sleep(160);
await evaluate(`__q('[data-create-view-type="list"]')?.click()`);
await sleep(200);
await evaluate(`__q('[data-create-view-submit]')?.click()`);
await sleep(800);
const createdViewId = await evaluate(`(() => { const root = __q('[data-dataview]'); return root?.getAttribute('data-dataview-view-id'); })()`);
// 双击重命名
await evaluate(`(() => {
  const tab = __q('[data-dataview-tab="${createdViewId}"]');
  tab?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  return true;
})()`);
await sleep(260);
await evaluate(`(() => {
  const input = __q('[data-dataview-tab-rename]');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '验收视图改名');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  return true;
})()`);
await sleep(700);
const viewNamesAfterRename = await evaluate(`[...__qa('[data-dataview-tab]')].map(t => t.title)`);
// 复制 + 删除副本
await evaluate(`(() => {
  const btn = __q('[data-dataview-tab-more="${createdViewId}"]');
  btn?.click();
  return true;
})()`);
await sleep(280);
await evaluate(`(() => { const item = __q('[data-tab-action="duplicate"]'); item?.click(); return true; })()`);
await sleep(800);
const viewsAfterDuplicate = await evaluate(`[...__qa('[data-dataview-tab]')].map(t => t.getAttribute('data-dataview-tab'))`);
const duplicateId = viewsAfterDuplicate.find((id) => id && id.startsWith('af_') && id !== createdViewId) ?? null;
let duplicateRemoved = false;
if (duplicateId) {
  await evaluate(`(() => {
    const btn = __q('[data-dataview-tab-more="${duplicateId}"]');
    btn?.click();
    return true;
  })()`);
  await sleep(280);
  await evaluate(`(() => { const item = __q('[data-tab-action="delete"]'); item?.click(); return true; })()`);
  await sleep(800);
  const after = await evaluate(`[...__qa('[data-dataview-tab]')].map(t => t.getAttribute('data-dataview-tab'))`);
  duplicateRemoved = !after.includes(duplicateId);
}
// 内置视图不可删
await evaluate(`(() => {
  const btn = __q('[data-dataview-tab-more="table"]');
  btn?.click();
  return true;
})()`);
await sleep(260);
const builtinDeleteDisabled = await evaluate(`(() => { const item = __q('[data-tab-action="delete"]'); return Boolean(item && item.disabled); })()`);
await evaluate(`(() => { document.body.click(); return true; })()`);
await sleep(200);
// reload 持久化
await load('note-crud-reload');
await openDesktop('笔记');
const viewsAfterReload = await evaluate(`[...__qa('[data-dataview-tab]')].map(t => ({ id: t.getAttribute('data-dataview-tab'), name: t.title }))`);
report.viewCrud = {
  createPanelOpen: noteCreatePanelOpen,
  createdViewId,
  viewsAfterRename: viewNamesAfterRename,
  viewsAfterDuplicate,
  duplicateRemoved,
  builtinDeleteDisabled,
  persisted: viewsAfterReload.some((v) => v.id === createdViewId && v.name === '验收视图改名') && !viewsAfterReload.some((v) => v.id === duplicateId),
};
await clickView('table');

// ── C. 灵感（旧视图 id graph 直接命中图谱例外；懒加载可用） ───────────────
await openDesktop('灵感');
await sleep(1500); // 等懒加载图谱
const ideaGraph = await evaluate(`(() => {
  const root = __q('[data-dataview]');
  return {
    viewId: root?.getAttribute('data-dataview-view-id'),
    extra: root?.getAttribute('data-dataview-extra-view'),
    graphView: Boolean(__q('[data-idea-graph-view]')),
    graphEmpty: Boolean(__q('[data-idea-graph-empty]')),
    canvas: Boolean(__q('[data-idea-graph-view] canvas, [data-idea-graph-view] [data-idea-graph-canvas]')),
  };
})()`);
report.objects.ideaGraph = ideaGraph;
await shot('pc-1440-light-idea-graph', 'PC 浅色 · 灵感 · 图谱例外视图（懒加载）');
await clickView('table');
const ideaViews = await scanViews('idea', '灵感', ['table', 'board']);
await clickView('table');
report.objects.ideaViews = ideaViews;

// 灵感行排序拖拽（表格 manualOrder）
const ideaRowIds = () =>
  evaluate(`[...__qa('[data-dataview-table-grid] [data-dataview-row]')].map(r => r.getAttribute('data-row-id'))`);
const ideaRowsBefore = await ideaRowIds();
const dragRowId = ideaRowsBefore[0];
const targetRowId = ideaRowsBefore[1];
const rowHandle = await rectOf(`[data-dataview-row][data-row-id="${dragRowId}"] td:first-child [data-drag-handle]`);
const targetRowRect = await rectOf(`[data-dataview-row][data-row-id="${targetRowId}"]`);
let rowIndicatorDuring = null;
await mouseDrag(
  { x: rowHandle.cx, y: rowHandle.cy },
  { x: rowHandle.cx, y: targetRowRect.y + targetRowRect.h - 4 },
  {
    during: async () => {
      rowIndicatorDuring = await evaluate(`(() => {
        const ind = __q('[data-drop-indicator][data-row-drop]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(ind).backgroundColor };
      })()`);
      await shot('pc-drag-05-row-reorder-indicator', '灵感表格 · 行拖拽排序实时横线指示（2px accent）');
    },
  }
);
const ideaRowsAfter = await ideaRowIds();
await load('idea-row-reload');
await openDesktop('灵感');
await clickView('table');
const ideaRowsAfterReload = await ideaRowIds();
report.drag.rowReorder = { before: ideaRowsBefore, after: ideaRowsAfter, afterReload: ideaRowsAfterReload, indicator: rowIndicatorDuring };

// 灵感看板跨列（写回成熟度）
await clickView('board');
const ideaBoardCols = await evaluate(`[...__qa('[data-board-column]')].map(c => c.getAttribute('data-board-column'))`);
const ideaCard = await rectOf(`[data-board-card="v135_idea_spark"] [data-drag-handle]`);
const ideaTargetCol = await rectOf(`[data-board-column="growing"] [data-board-column-body]`);
let ideaBoardIndicator = null;
await mouseDrag(
  { x: ideaCard.cx, y: ideaCard.cy },
  { x: ideaTargetCol.cx, y: ideaTargetCol.y + 30 },
  {
    during: async () => {
      ideaBoardIndicator = await evaluate(`(() => ({
        target: __q('[data-board-target="true"]')?.getAttribute('data-board-column') ?? null,
        line: Boolean(__q('[data-board-drop]')),
        overlay: Boolean(__q('[data-drag-overlay]')),
      }))()`);
      await shot('pc-drag-06-board-cross-column-indicator', '灵感看板 · 跨列拖拽实时指示（目标列高亮 + 插入线 + 跟手浮层）');
    },
    settle: 1300,
  }
);
const ideaObjAfter = (await api('/api/repo/objects/v135_idea_spark')) ?? null;
report.drag.ideaBoardCrossColumn = {
  cols: ideaBoardCols,
  indicator: ideaBoardIndicator,
  statusAfter: ideaObjAfter?.payload?.status ?? null,
  moved: ideaObjAfter?.payload?.status === 'growing',
};
await load('idea-board-reload');
await openDesktop('灵感');
await clickView('board');
const ideaBoardPersisted = await evaluate(`Boolean(__q('[data-board-column="growing"] [data-board-card="v135_idea_spark"]'))`);
report.drag.ideaBoardCrossColumn.persisted = ideaBoardPersisted;

// ── E/F. 任务（列重排 / 列宽 / 看板跨列 / 快捷筛选 / 面板 / 密度） ─────────
await openDesktop('任务');
const taskViews = await scanViews('task', '任务', ['table', 'board', 'gallery', 'list', 'feed', 'timeline']);
await clickView('table');
report.objects.taskViews = taskViews;
// 列拖拽重排
const colOrder = () =>
  evaluate(`[...__qa('[data-dataview-header] th[data-column-key]')].map(th => th.getAttribute('data-column-key'))`);
const taskColsBefore = await colOrder();
const dragColKey = taskColsBefore[2];
const targetColKey = taskColsBefore[1];
const colHandle = await rectOf(`[data-column-key="${dragColKey}"] [data-drag-handle]`);
const colTargetRect = await rectOf(`[data-column-key="${targetColKey}"]`);
let colIndicatorDuring = null;
await mouseDrag(
  { x: colHandle.cx, y: colHandle.cy },
  { x: colTargetRect.x + 8, y: colHandle.cy },
  {
    during: async () => {
      colIndicatorDuring = await evaluate(`(() => {
        const ind = __q('[data-drop-indicator][data-col-drop]');
        if (!ind) return { present: false };
        const r = ind.getBoundingClientRect();
        return { present: true, w: Math.round(r.width), h: Math.round(r.height), bg: getComputedStyle(ind).backgroundColor };
      })()`);
      await shot('pc-drag-01-column-reorder-indicator', '任务表格 · 列拖拽重排实时竖线落位指示（2px accent）');
    },
  }
);
const taskColsAfter = await colOrder();
await load('task-col-reload');
await openDesktop('任务');
const taskColsAfterReload = await colOrder();
report.drag.columnReorder = { before: taskColsBefore, after: taskColsAfter, afterReload: taskColsAfterReload, indicator: colIndicatorDuring };

// 列宽拖拽 + 双击自适应（把 status 列从当前宽度拖宽）
const resizeKey = 'status';
const widthOfCol = () =>
  evaluate(`(() => { const th = __q('[data-column-key="${resizeKey}"]'); return th ? Math.round(th.getBoundingClientRect().width) : null; })()`);
const widthBefore = await widthOfCol();
const resizeHandle = await rectOf(`[data-col-resize-handle="${resizeKey}"]`);
let resizeDuring = null;
await mouseDrag(
  { x: resizeHandle.x + 2, y: resizeHandle.cy },
  { x: resizeHandle.x + 72, y: resizeHandle.cy },
  {
    during: async () => {
      resizeDuring = await evaluate(`(() => {
        const ind = __q('[data-col-resize-indicator]');
        const tip = __q('[data-col-resize-tooltip]');
        if (!ind) return { present: false };
        return { present: true, tooltip: tip?.textContent?.trim() ?? null };
      })()`);
      await shot('pc-drag-02-column-resize-indicator', '任务表格 · 列宽拖拽指示线 + px tooltip');
    },
  }
);
const widthAfterDrag = await widthOfCol();
const resizeHandle2 = await rectOf(`[data-col-resize-handle="${resizeKey}"]`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: resizeHandle2.cx, y: resizeHandle2.cy, button: 'left', buttons: 1, clickCount: 2 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: resizeHandle2.cx, y: resizeHandle2.cy, button: 'left', buttons: 0, clickCount: 2 });
await sleep(700);
const widthAfterDbl = await widthOfCol();
await load('task-resize-reload');
await openDesktop('任务');
const widthAfterReload = await widthOfCol();
report.drag.columnResize = {
  before: widthBefore,
  afterDrag: widthAfterDrag,
  afterDblClick: widthAfterDbl,
  afterReload: widthAfterReload,
  indicator: resizeDuring,
};

// 任务看板跨列（排队中 → 执行中）
await clickView('board');
const taskBoardCols = await evaluate(`[...__qa('[data-board-column]')].map(c => c.getAttribute('data-board-column'))`);
const taskCard = await rectOf(`[data-board-card="v135_task_queued"] [data-drag-handle]`);
const taskTargetCol = await rectOf(`[data-board-column="running"] [data-board-column-body]`);
let taskBoardIndicator = null;
await mouseDrag(
  { x: taskCard.cx, y: taskCard.cy },
  { x: taskTargetCol.cx, y: taskTargetCol.y + 30 },
  {
    during: async () => {
      taskBoardIndicator = await evaluate(`(() => ({
        target: __q('[data-board-target="true"]')?.getAttribute('data-board-column') ?? null,
        line: Boolean(__q('[data-board-drop]')),
        overlay: Boolean(__q('[data-drag-overlay]')),
      }))()`);
      await shot('pc-drag-07-task-board-cross-column', '任务看板 · 跨列拖拽（目标列高亮 + 插入线 + 跟手浮层）');
    },
    settle: 1300,
  }
);
const taskObjAfter = (await api('/api/repo/objects/v135_task_queued')) ?? null;
report.drag.taskBoardCrossColumn = {
  cols: taskBoardCols,
  indicator: taskBoardIndicator,
  statusAfter: taskObjAfter?.payload?.status ?? null,
  moved: taskObjAfter?.payload?.status === 'running',
};
await load('task-board-reload');
await openDesktop('任务');
await clickView('board');
const taskBoardPersisted = await evaluate(`Boolean(__q('[data-board-column="running"] [data-board-card="v135_task_queued"]'))`);
report.drag.taskBoardCrossColumn.persisted = taskBoardPersisted;

// 任务快捷筛选 + 筛选面板 + 排序 + 字段配置 + 密度
await clickView('table');
const quickFilters = await evaluate(`(() => {
  const root = __q('[data-task-quick-filters]');
  if (!root) return { present: false };
  const chips = [...root.querySelectorAll('[data-task-quick-status]')].map(b => ({ value: b.getAttribute('data-task-quick-status'), text: b.textContent.trim() }));
  const perm = root.querySelector('[data-filter-select="task-permission-quick"]');
  return { present: true, chips, permissionSelect: Boolean(perm), hasPermissionScope: perm ? perm.textContent.includes('全部权限') : false };
})()`);
await evaluate(`__q('[data-task-quick-status="running"]')?.click()`);
await sleep(700);
const quickApplied = await evaluate(`(() => ({
  rows: __qa('[data-dataview-table-grid] [data-dataview-row]').length,
  badge: __q('[data-dataview-filter-count]')?.textContent?.trim() ?? null,
  chips: __qa('[data-task-filter-chip]').length,
}))()`);
await evaluate(`__q('[data-task-filter-clear]')?.click()`);
await sleep(700);
const quickCleared = await evaluate(`__qa('[data-dataview-table-grid] [data-dataview-row]').length`);

// 筛选面板（enum 中文字段选项）
await evaluate(`__q('[data-dataview-toolbar-btn="filter"]')?.click()`);
await sleep(320);
await evaluate(`__q('[data-filter-add]')?.click()`);
await sleep(260);
const filterPanel = await evaluate(`(() => {
  const panel = __q('[data-dataview-filter-panel]');
  if (!panel) return { open: false };
  const options = [...panel.querySelectorAll('select[data-filter-field] option')].map(o => ({ value: o.value, label: o.textContent }));
  return { open: true, fields: options, hasStatus: options.some(o => o.label === '状态'), hasPermission: options.some(o => o.label === '权限') };
})()`);
await shot('pc-panel-02-filter', '任务筛选面板（状态 / 权限中文字段）');
await evaluate(`__q('[data-dataview-toolbar-btn="filter"]')?.click()`);
await sleep(260);

// 排序面板
await evaluate(`__q('[data-dataview-toolbar-btn="sort"]')?.click()`);
await sleep(300);
await evaluate(`__q('[data-sort-add]')?.click()`);
await sleep(260);
const sortPanel = await evaluate(`(() => {
  const panel = __q('[data-dataview-sort-panel]');
  if (!panel) return { open: false };
  const sel = panel.querySelector('select[data-sort-field]');
  return { open: true, options: sel ? [...sel.options].map(o => o.label) : [] };
})()`);
await shot('pc-panel-04-sort', '任务排序面板（≤3 级）');
await evaluate(`__q('[data-dataview-toolbar-btn="sort"]')?.click()`);
await sleep(260);

// 字段配置 + 派生不列 + 拖拽 + 密度
await evaluate(`__q('[data-dataview-toolbar-btn="fields"]')?.click()`);
await sleep(300);
const fieldConfig = await evaluate(`(() => {
  const panel = __q('[data-dataview-field-config]');
  if (!panel) return { open: false };
  const rows = [...panel.querySelectorAll('[data-field-config-row]')].map(r => r.getAttribute('data-field-config-row'));
  return { open: true, keys: rows, hasOverdue: rows.includes('overdue'), widths: panel.querySelectorAll('[data-field-width]').length };
})()`);
await shot('pc-panel-05-field-config', '任务字段配置面板（显隐/顺序/宽度；派生不列）');
await evaluate(`__q('[data-dataview-toolbar-btn="fields"]')?.click()`);
await sleep(260);
const gridRowHeight = () =>
  evaluate(`(() => { const tr = __q('[data-dataview-table-grid] tbody tr[data-dataview-row]'); return tr ? Math.round(tr.getBoundingClientRect().height) : null; })()`);
const rowHeightDefault = await gridRowHeight();
await evaluate(`__q('[data-dataview-density="compact"]')?.click()`);
await sleep(600);
const rowHeightCompact = await gridRowHeight();
await evaluate(`__q('[data-dataview-density="default"]')?.click()`);
await sleep(500);
report.panels = {
  quickFilters,
  quickApplied,
  quickCleared,
  filterPanel,
  sortPanel,
  fieldConfig,
  density: {
    default: rowHeightDefault,
    compact: rowHeightCompact,
    declared: await evaluate(`__q('[data-dataview-table]')?.getAttribute('data-row-height')`),
  },
};

// ── G. 布局铁律（任务页） ─────────────────────────────────────────────────
const layout = await evaluate(`(() => {
  const composer = [...__qa('[data-scope-kind] textarea')].find(el => el.offsetParent !== null) || null;
  const composerRect = composer ? composer.closest('[data-scope-kind]')?.getBoundingClientRect() : null;
  const main = __q('main');
  const page = __q('[data-object-page]');
  const content = __q('[data-object-content]');
  const toolbar = __q('[data-dataview-toolbar]');
  const tabs = __q('[data-dataview-tabs]');
  const header = __q('[data-object-page-header]');
  const before = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
  if (content) content.scrollTop = 200;
  const after = { headerTop: header?.getBoundingClientRect().top, tabsTop: tabs?.getBoundingClientRect().top, toolbarTop: toolbar?.getBoundingClientRect().top };
  if (content) content.scrollTop = 0;
  return {
    quickAddCount: __qa('[data-todo-quick-add], [data-todo-quick-add-input], [data-object-quick-add], [data-object-quick-add-input]').length,
    inlineInputs: __qa('[data-object-page] input[type=text]:not([data-dataview-search]), [data-object-page] textarea').length,
    composerBottom: composerRect ? Math.round(composerRect.bottom) : null,
    viewportH: window.innerHeight,
    mainScroll: main ? { clientH: main.clientHeight, scrollH: main.scrollHeight } : null,
    pageScroll: page ? { clientH: page.clientHeight, scrollH: page.scrollHeight } : null,
    contentScrollable: content ? getComputedStyle(content).overflowY : null,
    fixedChrome: { delta: Math.abs((before.toolbarTop ?? 0) - (after.toolbarTop ?? 0)) },
    createBtn: Boolean(__q('[data-object-create]')),
  };
})()`);
const composerBottomAfterScroll = await evaluate(`(() => { const t = [...__qa('[data-scope-kind] textarea')].find(el => el.offsetParent !== null); if (!t) return null; const r = t.closest('[data-scope-kind]').getBoundingClientRect(); return Math.round(r.bottom); })()`);
layout.composerBottomAfterScroll = composerBottomAfterScroll;
report.layout = layout;

// 清理态内置视图补齐检查（访问三对象后 data_views_v2）
const cleanViewsMeta = await api('/api/repo/meta/data_views_v2');
report.migration.cleanViews = Object.fromEntries(
  [TASK_URN, IDEA_URN, NOTE_URN].map((urn) => [urn, (cleanViewsMeta?.value?.views?.[urn] ?? []).map((v) => v.id)])
);

// ── H. 字阶 / 深色截图 ────────────────────────────────────────────────────
const lightFontScan = await evaluate(FONT_SCAN);
report.fontScale = lightFontScan;
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
await load('dark');
await openDesktop('任务');
await clickView('table');
await shot('pc-1440-dark-task', 'PC 深色 · 任务表格（六档字阶 / Linear 调色板）');
const darkFontScan = await evaluate(FONT_SCAN);
report.fontScaleDark = darkFontScan;
await openDesktop('灵感');
await clickView('table');
await shot('pc-1440-dark-idea', 'PC 深色 · 灵感表格');
await openDesktop('笔记');
await clickView('table');
await shot('pc-1440-dark-note', 'PC 深色 · 笔记表格');

// ── I. 手机 390×844 ───────────────────────────────────────────────────────
await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
await evaluate(`(() => { ['shiguang_view_${TASK_URN}', 'shiguang_view_${IDEA_URN}', 'shiguang_view_${NOTE_URN}'].forEach(k => window.localStorage.setItem(k, 'table')); return true; })()`);
await setViewport(390, 844, true);
await load('mobile');
await openMobile('task');
const mobileTask = await evaluate(`(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cards = [...__qa('[data-dataview-table-cards]')].filter(vis);
  const grid = [...__qa('[data-dataview-table-grid]')].filter(vis);
  const rows = [...__qa('[data-dataview-table-cards] [data-object-row]')].filter(vis);
  const composer = [...__qa('[data-scope-kind] textarea')].find(el => el.offsetParent !== null);
  const cr = composer ? composer.closest('[data-scope-kind]').getBoundingClientRect() : null;
  return {
    cardsVisible: cards.length,
    gridVisible: grid.length,
    cardRows: rows.length,
    cardText: rows[0]?.innerText ?? '',
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    composerBottom: cr ? Math.round(cr.bottom) : null,
    viewportH: window.innerHeight,
    pageScroll: (() => { const p = __q('[data-object-page]'); return p ? { clientH: p.clientHeight, scrollH: p.scrollHeight } : null; })(),
  };
})()`);
report.mobile.task = mobileTask;
await shot('mobile-390-task-cards', '手机 390×844 · 任务表格降级卡片列表');

await load('mobile-idea');
await openMobile('idea');
await clickView('graph');
await sleep(700);
const mobileIdeaGraph = await evaluate(`(() => {
  const fallback = __q('[data-idea-graph-mobile-fallback]');
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const rows = fallback ? [...fallback.querySelectorAll('[data-object-row]')].filter(vis) : [];
  return {
    fallbackVisible: Boolean(fallback && vis(fallback)),
    rows: rows.length,
    text: fallback ? fallback.innerText.slice(0, 40) : '',
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
  };
})()`);
report.mobile.ideaGraph = mobileIdeaGraph;
await shot('mobile-390-idea-graph-fallback', '手机 390×844 · 灵感图谱移动端降级列表');

await load('mobile-note');
await openMobile('note');
const mobileNote = await evaluate(`(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cards = [...__qa('[data-dataview-table-cards]')].filter(vis);
  const grid = [...__qa('[data-dataview-table-grid]')].filter(vis);
  const rows = [...__qa('[data-dataview-table-cards] [data-object-row]')].filter(vis);
  return {
    cardsVisible: cards.length,
    gridVisible: grid.length,
    cardRows: rows.length,
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    pageScroll: (() => { const p = __q('[data-object-page]'); return p ? { clientH: p.clientHeight, scrollH: p.scrollHeight } : null; })(),
  };
})()`);
report.mobile.note = mobileNote;
await shot('mobile-390-note-cards', '手机 390×844 · 笔记表格降级卡片列表');

// ── 汇总 checks ───────────────────────────────────────────────────────────
const exp = report.migration;
const viewChecks = (views) => Object.fromEntries(Object.entries(views).map(([id, v]) => [id, v.rawMatches.length === 0 && v.bodyTextLen > 0]));
const taskViewChecks = viewChecks(report.objects.taskViews);
const ideaViewChecks = viewChecks(report.objects.ideaViews);
const noteViewChecks = viewChecks(report.objects.noteViews);
const sixBuiltins = (ids) => VIEW_IDS.every((id) => (ids ?? []).includes(id));
report.objects.noteTable = noteTableCheck;
const checks = {
  // A 迁移
  migrationV2Written: Boolean(exp.v2Written),
  migrationLegacyViewKept: Boolean(exp.legacyViewKept),
  migrationTableOrderKept: Array.isArray(exp.tableOrder) && exp.tableOrder.slice(0, 4).join('|') === 'title|status|permission_scope|artifacts',
  migrationTableHidden: (exp.tableHidden ?? []).includes('logs'),
  migrationBoardCollapsed: (exp.boardCollapsed ?? []).includes('completed'),
  migrationLegacyTabVisible: Boolean(exp.legacyTabVisible),
  cleanSixBuiltins: sixBuiltins(exp.cleanViews?.[TASK_URN]) && sixBuiltins(exp.cleanViews?.[IDEA_URN]) && sixBuiltins(exp.cleanViews?.[NOTE_URN]),
  noteCardAlias: exp.noteCardAlias?.viewId === 'gallery' && exp.noteCardAlias?.type === 'gallery' && exp.noteCardAlias?.galleryCards > 0,
  // B 六视图 + 零 raw
  taskSixViewsOk: Object.values(taskViewChecks).every(Boolean),
  ideaSixViewsOk: Object.values(ideaViewChecks).every(Boolean),
  noteSixViewsOk: Object.values(noteViewChecks).every(Boolean),
  rawValuesZero:
    Object.values(report.objects.taskViews).every((v) => v.rawMatches.length === 0) &&
    Object.values(report.objects.ideaViews).every((v) => v.rawMatches.length === 0) &&
    Object.values(report.objects.noteViews).every((v) => v.rawMatches.length === 0),
  // C 图谱
  ideaGraphAliasAndLoaded: report.objects.ideaGraph?.viewId === 'graph' && report.objects.ideaGraph?.extra === 'graph' && report.objects.ideaGraph?.graphView === true,
  ideaGraphCanvas: Boolean(report.objects.ideaGraph?.canvas) || report.objects.ideaGraph?.graphEmpty === false,
  // D 笔记
  noteMarkdownRead: report.objects.noteRead?.markdownVisible === true && report.objects.noteRead?.hasHeading === true,
  noteNoRowSelection: report.objects.noteTable?.hasTable === true && report.objects.noteTable?.checkboxCount === 0 && report.objects.noteTable?.selectionBar === 0 && report.objects.noteTable?.colSelect === 0,
  noteBoardReadOnly: Boolean(report.objects.noteBoard?.hint && /只读/.test(report.objects.noteBoard.hint)) && report.objects.noteBoard?.handles === 0 && report.objects.noteBoard?.cols === 4,
  // E 拖拽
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
  taskBoardCrossIndicator: Boolean(report.drag.taskBoardCrossColumn.indicator?.target && report.drag.taskBoardCrossColumn.indicator?.line && report.drag.taskBoardCrossColumn.indicator?.overlay),
  taskBoardCrossMoved: report.drag.taskBoardCrossColumn.moved === true,
  taskBoardCrossPersisted: report.drag.taskBoardCrossColumn.persisted === true && report.drag.taskBoardCrossColumn.cols.length === 5,
  ideaBoardCrossIndicator: Boolean(report.drag.ideaBoardCrossColumn.indicator?.target && report.drag.ideaBoardCrossColumn.indicator?.line && report.drag.ideaBoardCrossColumn.indicator?.overlay),
  ideaBoardCrossMoved: report.drag.ideaBoardCrossColumn.moved === true,
  ideaBoardCrossPersisted: report.drag.ideaBoardCrossColumn.persisted === true && report.drag.ideaBoardCrossColumn.cols.length === 4,
  // F 面板 / 视图 CRUD
  taskQuickFilters: report.panels.quickFilters?.present === true && report.panels.quickFilters?.chips?.length === 6 && report.panels.quickFilters?.hasPermissionScope === true,
  taskQuickFilterApply: report.panels.quickApplied?.rows > 0 && report.panels.quickApplied?.rows < 6 && report.panels.quickApplied?.badge === '1' && report.panels.quickApplied?.chips >= 1 && report.panels.quickCleared > report.panels.quickApplied?.rows,
  filterPanel: report.panels.filterPanel?.open === true && report.panels.filterPanel?.hasStatus === true && report.panels.filterPanel?.hasPermission === true,
  sortPanel: report.panels.sortPanel?.open === true && report.panels.sortPanel?.options?.length > 0,
  fieldConfigDerivedHidden: report.panels.fieldConfig?.open === true && report.panels.fieldConfig?.hasOverdue === false && report.panels.fieldConfig?.widths > 0,
  densityCompact: report.panels.density.declared === '36' && report.panels.density.default >= 36 && report.panels.density.default <= 37 && report.panels.density.compact >= 32 && report.panels.density.compact <= 33,
  viewCrud: report.viewCrud.createPanelOpen === true && Boolean(report.viewCrud.createdViewId) && report.viewCrud.viewsAfterRename.includes('验收视图改名') && report.viewCrud.viewsAfterDuplicate.length > report.viewCrud.viewsAfterRename.length && report.viewCrud.duplicateRemoved === true,
  viewPersisted: report.viewCrud.persisted === true,
  builtinUndeletable: report.viewCrud.builtinDeleteDisabled === true,
  // G 布局铁律
  noInlineQuickAdd: report.layout.quickAddCount === 0 && report.layout.inlineInputs === 0,
  createBtnPresent: report.layout.createBtn === true,
  composerDocked: report.layout.composerBottom !== null && report.layout.composerBottom >= report.layout.viewportH - 40 && report.layout.composerBottomAfterScroll === report.layout.composerBottom,
  singleScrollArea: report.layout.mainScroll && report.layout.mainScroll.scrollH <= report.layout.mainScroll.clientH + 2 && report.layout.pageScroll.scrollH <= report.layout.pageScroll.clientH + 2 && report.layout.contentScrollable === 'auto',
  fixedChrome: report.layout.fixedChrome.delta <= 1,
  // H 字阶 / 手机
  fontScaleSixTiers: lightFontScan.badCount === 0 && darkFontScan.badCount === 0 && lightFontScan.sizeSet.every((s) => ['11px', '12px', '14px', '16px', '18px', '20px'].includes(s)),
  mobileTaskCards: report.mobile.task?.cardsVisible === 1 && report.mobile.task?.gridVisible === 0 && report.mobile.task?.cardRows >= 4 && report.mobile.task?.overflowX <= 1 && report.mobile.task?.pageScroll.scrollH <= report.mobile.task?.pageScroll.clientH + 2,
  mobileIdeaGraphFallback: report.mobile.ideaGraph?.fallbackVisible === true && report.mobile.ideaGraph?.rows >= 4 && report.mobile.ideaGraph?.overflowX <= 1,
  mobileNoteCards: report.mobile.note?.cardsVisible === 1 && report.mobile.note?.gridVisible === 0 && report.mobile.note?.cardRows >= 4 && report.mobile.note?.overflowX <= 1 && report.mobile.note?.pageScroll.scrollH <= report.mobile.note?.pageScroll.clientH + 2,
  // I 截图
  screenshots: shots.length >= 18,
};
report.checks = checks;
report.shots = shots;
const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
report.failedChecks = failed;
fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
console.log(`[item135] checks: ${Object.keys(checks).length - failed.length}/${Object.keys(checks).length} passed`);
if (failed.length) console.log('[item135] FAILED:', failed.join(', '));
console.log(`[item135] shots: ${shots.length}; metrics: ${path.join(outDir, 'metrics.json')}`);

// cleanup
try { ws.close(); } catch { /* noop */ }
chrome.kill();
if (serverProc) serverProc.kill();
if (failed.length) process.exitCode = 1;
