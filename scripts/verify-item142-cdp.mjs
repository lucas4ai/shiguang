/**
 * Item 142 验收实测（shiguang v3.0 阶段 6A · 无依赖 CDP 脚本）。
 *
 * 自包含：在独立端口 + 隔离 `SHIGUANG_DATA_DIR`（临时目录）启动 `server.js`（需先 `pnpm build`）：
 *  - 实例 A（seeded）：注入相对「今天」的种子（逾期待办 / 今日完成 / 待确认 / 每日结算 / 13 个对象），
 *    覆盖记录页有事实 + 对象总览密度；
 *  - 实例 B（empty）：空数据目录，覆盖记录页空态（0 对象）。
 *  绝不触碰 3000 预览实例或 `~/.shiguang/data`。
 *
 * 覆盖：
 *  A. 记录页 P0-4 四视口（1440×900 / 1440×700 / 1024×640 / 390×844，浅色 + 深色）：
 *     `data-home-digest="facts"`；`digest.top ≤ 24`；首块 top ≤ 24（桌面）；4 块顺序 / 块数 ≤4 / 行高 40 /
 *     块标题 12/600；`main.scrollHeight === clientHeight`；内容区唯一滚动；composer 是列最后成员
 *     且落底（桌面 `viewportH − composer.bottom ≤ 32`；手机 `main.bottom − composer.bottom ≤ 8`）；
 *  B. 记录页空态（0 对象）：`data-home-digest="empty"`、空态块垂直居中（内容区 place-items-center）、
 *     主标题 16/600 + 说明 14/400 + 3 chips、composer 落底不变、一屏不滚动；
 *  C. 左侧栏（1440×900 浅/深色）：折叠态 hover 展开 —— aside 恒 64、主区 left 不变（不推挤）、
 *     全部一级项 / 分区标题 / 头部 y 坐标差值 ≤ 1px、原指针位置 elementFromPoint 命中同一 item.id、
 *     覆盖层背景 alpha = 1 且无 backdrop-filter（不透明 surface-1）、active 2px accent 竖条（h20±1）+ surface-2 底、
 *     `data-sidebar-expanded="true"`；离场后恢复 64 且 nav.scrollTop 不变；Esc 收起；
 *     flyout：hover 分组项 → `left = 可见右缘 + 4`、`top` 对齐父项顶 ±2、宽 180 / 项高 32、
 *     active 子项高亮 + 2px 竖条、指针进入保持、点击子项可导航、键盘 → 打开（焦点进入）/ Esc 关闭并归还焦点；
 *  D. 对象总览（1440×900 浅/深色 + 1024×640）：首屏 ≥ 8 卡、单卡高 ≤ 88、3 列（1440）/ 2 列（1024）、
 *     标题 14/500、meta 12、摘要 1 行（无 2 行以上 / 无横向溢出）、一屏无横向溢出。
 *
 * 用法：
 *   pnpm build
 *   node scripts/verify-item142-cdp.mjs
 *   node scripts/verify-item142-cdp.mjs --out docs/design/ui-item142-shots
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item142-shots'));
fs.mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad2 = (n) => String(n).padStart(2, '0');
const dkey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

async function waitForServer(url) {
  for (let i = 0; i < 160; i += 1) {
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

const servers = [];
async function startServer(tag) {
  if (!fs.existsSync(path.join(root, 'server.js'))) {
    throw new Error('server.js 不存在：请先 pnpm build');
  }
  const port = 3900 + Math.floor(Math.random() * 400);
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), `shiguang-item142-${tag}-`));
  const proc = spawn(process.execPath, ['server.js'], {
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
  servers.push(proc);
  await waitForServer(baseUrl);
  return { baseUrl, dataDir };
}

function stopServers() {
  for (const p of servers) {
    try {
      p.kill();
    } catch {
      /* ignore */
    }
  }
}

const seeded = await startServer('seeded');
const empty = await startServer('empty');
const baseUrl = seeded.baseUrl;
console.log(`[item142] seeded=${seeded.baseUrl} data=${seeded.dataDir}`);
console.log(`[item142] empty=${empty.baseUrl} data=${empty.dataDir}`);

// 空实例：标记已 seeded（跳过 demo 种子 + 「我」联系人种子）→ 保持 0 对象（记录页空态）。
{
  const headers = { 'Content-Type': 'application/json', Origin: empty.baseUrl };
  for (const key of ['seeded_v1', 'seeded_notes_v2', 'self_contact_v1']) {
    const res = await fetch(`${empty.baseUrl}/api/repo/meta/${key}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ value: true }),
    });
    if (!res.ok) throw new Error(`empty meta ${key} failed: ${res.status}`);
  }
}

// ── 种子（相对今天）──────────────────────────────────────────────────────────
const nowDate = new Date();
const todayKey = dkey(nowDate);
const dayKey = (offset) => {
  const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + offset);
  return dkey(d);
};
const isoAt = (offsetDays, hour = 9) => {
  const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + offsetDays, hour, 0, 0);
  return d.toISOString();
};
const URN = (k) => `urn:shiguang:object:${k}:1`;
const seedObj = (id, specUrn, payload, extra = {}) => ({
  object_id: id,
  spec_urn: specUrn,
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: [],
  privacy: { local_only: false, allow_vector: true },
  payload,
  field_locks: {},
  version_hlc: `42000000${String(id.length).padStart(5, '0')}-00001-item142`,
  created_at: isoAt(-10, 2),
  updated_at: isoAt(-1, 2),
  ...extra,
});

const seeds = [
  // 逾期 2 条（待处理块）+ 今日完成 1 条（今日状态 1/3）
  seedObj('i142_todo_overdue_1', URN('todo'), {
    title: '交房租（已逾期）',
    status: 'open',
    priority: 'high',
    due_at: `${dayKey(-2)}T09:00:00`,
  }, { updated_at: isoAt(-1, 5), tags: ['居家', '账单'] }),
  seedObj('i142_todo_overdue_2', URN('todo'), {
    title: '整理季度复盘材料',
    status: 'in_progress',
    priority: 'medium',
    due_at: `${dayKey(-4)}T09:00:00`,
  }, { updated_at: isoAt(0, -1), tags: ['工作'] }),
  seedObj('i142_todo_done_today', URN('todo'), {
    title: '完成记录页原型走查',
    status: 'done',
    priority: 'low',
    due_at: `${todayKey}T09:00:00`,
    completed_at: isoAt(0, 10),
  }, { updated_at: isoAt(0, -2), tags: ['设计'] }),
  seedObj('i142_note_1', URN('note'), {
    title: '记录页信息架构笔记',
    status: 'draft',
    summary: '四块：今日状态 / 待处理 / AI 结果 / 最近活动，从顶部起排。',
    content: '记录页四块信息架构：今日状态 / 待处理 / AI 结果 / 最近活动。',
  }, { updated_at: isoAt(0, -3), tags: ['设计', '记录'] }),
  seedObj('i142_note_2', URN('note'), {
    title: '左侧栏交互修正笔记',
    status: 'writing',
    summary: '折叠态 hover 展开不得产生垂直位移，子项走 flyout。',
    content: '折叠态 hover 展开不得产生垂直位移，子项走 flyout，覆盖层不透明。',
  }, { updated_at: isoAt(-1, 4), tags: ['交互'] }),
  seedObj('i142_idea_1', URN('idea'), {
    title: '把记录页做成可观察仪表',
    status: 'growing',
    content: '进入记录页三秒看清算四件事。',
  }, { updated_at: isoAt(-2, 4), tags: ['产品'] }),
  seedObj('i142_task_1', URN('task'), {
    title: '复核左侧栏垂直位不变',
    status: 'queued',
    summary: 'hover 展开后每一项 y 坐标差值 ≤ 1px。',
  }, { updated_at: isoAt(-3, 4), tags: ['验收'] }),
  seedObj('i142_clip_1', URN('clip'), {
    title: 'Linear 密度设计参考',
    site_name: 'linear.app',
    content: '紧凑列表行与卡片密度的取舍。',
  }, { updated_at: isoAt(-4, 4), tags: ['参考'] }),
  seedObj('i142_media_1', URN('media'), {
    title: '记录页白板拓扑',
    media_kind: 'whiteboard',
    caption: '记录页四块信息架构的白板草图。',
  }, { updated_at: isoAt(-5, 4), tags: ['视觉'] }),
  seedObj('i142_event_1', URN('event'), {
    title: '和贝塔季度复盘',
    start_at: `${todayKey}T14:00:00`,
    end_at: `${todayKey}T15:00:00`,
    all_day: false,
    status: 'scheduled',
    location: '会议室 B',
  }, { updated_at: isoAt(-6, 4), tags: ['会议'] }),
  seedObj('i142_contact_1', URN('contact'), {
    title: '欧阳娜娜',
    status: 'active',
    organization: '拾光工作室',
    phone: '138-0000-0000',
  }, { updated_at: isoAt(-7, 4), tags: ['联系人'] }),
  seedObj('i142_bill_1', URN('bill'), {
    title: '十二月房租',
    amount: 4200,
    currency: 'CNY',
    billing_cycle: 'monthly',
    status: 'unpaid',
    due_at: dayKey(-1),
  }, { updated_at: isoAt(-8, 4), tags: ['固定支出'] }),
  seedObj('i142_custom_extra', URN('todo'), {
    title: '补一条额外对象凑满首屏',
    status: 'open',
    priority: 'low',
    due_at: `${dayKey(5)}T09:00:00`,
  }, { updated_at: isoAt(-9, 4), tags: ['补充'] }),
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
  // meta：每日结算摘要（已结算 + AI 结果）+ 待确认队列（账单逾期）
  const now = Date.now();
  const putMeta = async (key, value) => {
    const res = await fetch(`${baseUrl}/api/repo/meta/${key}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ value }),
    });
    if (!res.ok) throw new Error(`meta ${key} failed: ${res.status} ${await res.text()}`);
  };
  await putMeta('daily_sweep_last_at', new Date(now).toISOString());
  await putMeta('daily_sweep_last_summary', {
    at: new Date(now - 3 * 60_000).toISOString(),
    trigger: 'scheduled',
    patchCount: 2,
    archivedEvents: 1,
    completedTodos: 1,
    derivedContactReminders: 0,
    overdueTodos: 0,
    dueBills: 0,
    longOverdueBills: 0,
    staleClips: 0,
    skipped: [],
    notices: ['已归档 1 个日程'],
    text: '今日结算：已归档 1 个日程 · 已完成 1 个逾期待办',
  });
  await putMeta('expiry_policy_state_v1', {
    pending: {
      i142_bill_1: {
        rule_id: 'bill_overdue_ask',
        asked_at: new Date(now - 2 * 86_400_000).toISOString(),
        defer_count: 0,
      },
    },
    deferCounts: {},
  });
  await putMeta('expiry_policy_last_run_v1', new Date(now).toISOString());
}

// ── Headless Chrome + CDP ────────────────────────────────────────────────
const cdpPort = 9300 + Math.floor(Math.random() * 400);
const userDataDir = path.join(os.tmpdir(), `shiguang-item142-cdp-${Date.now()}`);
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

let wsUrl = '';
for (let i = 0; i < 80; i += 1) {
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
if (!wsUrl) throw new Error('devtools endpoint not reachable');
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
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
await send('Emulation.setFocusEmulationEnabled', { enabled: true });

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
}
const setViewport = async (width, height, mobile = false) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 4, button: 'none', buttons: 0 });
  await sleep(240);
};
const moveTo = async (x, y, wait = 90) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round(x), y: Math.round(y), button: 'none', buttons: 0 });
  await sleep(wait);
};
const clickAt = async (x, y, wait = 460) => {
  await moveTo(x, y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: Math.round(x), y: Math.round(y), button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: Math.round(x), y: Math.round(y), button: 'left', buttons: 0, clickCount: 1 });
  await sleep(wait);
};
const KEY = {
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  Enter: ['Enter', 'Enter', 13],
  Escape: ['Escape', 'Escape', 27],
};
const pressKey = async (name, wait = 280) => {
  const [key, code, vk] = KEY[name];
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, ...(name === 'Enter' ? { text: '\r' } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(wait);
};

/** 设置 localStorage 偏好后重新加载指定视图。 */
async function loadView(tag, url, prefs = {}) {
  await send('Page.navigate', { url: `${url}/?item142=${tag}&t=${Date.now()}` });
  await sleep(1400);
  await evaluate(`(() => {
    const prefs = ${JSON.stringify(prefs)};
    localStorage.setItem('shiguang_last_view', prefs.view || 'capture');
    localStorage.setItem('shiguang_theme', prefs.theme || 'light');
    localStorage.setItem('shiguang_sidebar_collapsed', prefs.collapsed === false ? '0' : '1');
    if (prefs.width) localStorage.setItem('shiguang_sidebar_width', String(prefs.width));
    else localStorage.removeItem('shiguang_sidebar_width');
    return true;
  })()`);
  await send('Page.navigate', { url: `${url}/?item142=${tag}&r=${Date.now()}` });
  await sleep(2600);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); if (b) b.click(); return true; })()`);
  await sleep(180);
}

// ── 度量探针 ────────────────────────────────────────────────────────────
const RECORD_PROBE = `(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  const main = document.querySelector('main');
  const digest = document.querySelector('[data-home-digest]');
  const content = document.querySelector('[data-home-digest-facts]');
  const composer = document.querySelector('[data-home-composer]');
  const blocks = [...document.querySelectorAll('[data-home-block]')];
  const today = document.querySelector('[data-home-block="today"]');
  const empty = document.querySelector('[data-home-empty]');
  const tabbar = document.querySelector('[data-mobile-tabbar]');
  const cs = main ? getComputedStyle(main) : null;
  const contentCs = content ? getComputedStyle(content) : null;
  const todayTitle = today ? today.querySelector('[data-home-today-date]') : null;
  const sweepBadge = document.querySelector('[data-home-sweep-badge]');
  const firstBlock = blocks[0] || null;
  const r = (el) => rect(el);
  return {
    viewport: { w: innerWidth, h: innerHeight },
    dark: document.documentElement.classList.contains('dark'),
    digestAttr: digest ? digest.getAttribute('data-home-digest') : null,
    digest: r(digest),
    content: r(content),
    contentDisplay: contentCs ? contentCs.display : null,
    contentAlign: contentCs ? contentCs.alignItems : null,
    contentJustify: contentCs ? contentCs.justifyContent : null,
    contentOverflowY: contentCs ? contentCs.overflowY : null,
    composer: r(composer),
    composerIsLast: digest && composer ? digest.lastElementChild === composer : false,
    main: r(main),
    mainPaddingTop: cs ? parseFloat(cs.paddingTop) : null,
    mainPaddingBottom: cs ? parseFloat(cs.paddingBottom) : null,
    mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight } : null,
    onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    blocks: blocks.map((b) => b.getAttribute('data-home-block')),
    blockCount: blocks.length,
    blockHeights: blocks.map((b) => Math.round(b.getBoundingClientRect().height)),
    firstBlock: r(firstBlock),
    today: r(today),
    todayHeight: today ? Math.round(today.getBoundingClientRect().height) : null,
    todayFont: todayTitle ? getComputedStyle(todayTitle).fontSize + '/' + getComputedStyle(todayTitle).fontWeight : null,
    sweepBadgeText: sweepBadge ? sweepBadge.textContent.trim() : null,
    sweepBadgeFont: sweepBadge ? getComputedStyle(sweepBadge).fontSize + '/' + getComputedStyle(sweepBadge).fontWeight : null,
    blockTitleFont: (() => { const h = document.querySelector('[data-home-block-header] h2'); if (!h) return null; const s = getComputedStyle(h); return s.fontSize + '/' + s.fontWeight + '/' + s.textTransform; })(),
    rowHeights: [...document.querySelectorAll('[data-home-row]')].map((el) => Math.round(el.getBoundingClientRect().height)),
    rowCount: document.querySelectorAll('[data-home-row]').length,
    empty: r(empty),
    emptyTitleFont: (() => { const h = empty ? empty.querySelector('h2') : null; if (!h) return null; const s = getComputedStyle(h); return s.fontSize + '/' + s.fontWeight; })(),
    emptyChips: empty ? empty.querySelectorAll('[data-home-empty-chip]').length : 0,
    tabbar: r(tabbar),
    suggestions: (() => {
      const sug = document.querySelector('.sg-composer-suggestions');
      if (!sug) return null;
      const chips = [...sug.querySelectorAll('button')].map((b) => rect(b));
      const cs = getComputedStyle(sug);
      return {
        rect: rect(sug),
        chips,
        flexWrap: cs.flexWrap,
        scrollW: sug.scrollWidth,
        clientW: sug.clientWidth,
        overflowX: sug.scrollWidth > sug.clientWidth + 1,
        rows: [...new Set(chips.map((c) => c.top))].length,
      };
    })(),
  };
})()`;

const recordMetrics = () => evaluate(RECORD_PROBE);

const SIDEBAR_PROBE = `(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  const aside = document.querySelector('aside[data-progressive-sidebar]');
  const surface = document.querySelector('[data-sidebar-surface]');
  const nav = document.querySelector('[data-sidebar-nav]');
  const main = document.querySelector('main');
  const items = [...document.querySelectorAll('[data-sidebar-item]')];
  const active = document.querySelector('[data-sidebar-item][aria-selected="true"]');
  const bar = active ? active.querySelector('[data-sidebar-active-bar]') : null;
  const css = surface ? getComputedStyle(surface) : null;
  const flyout = document.querySelector('[data-sidebar-flyout]');
  const probeBg = (cls) => { const p = document.createElement('div'); p.className = cls; p.style.position = 'absolute'; p.style.left = '-9999px'; p.style.width = '1px'; p.style.height = '1px'; document.body.appendChild(p); const c = getComputedStyle(p).backgroundColor; p.remove(); return c; };
  return {
    aside: rect(aside),
    surface: rect(surface),
    surfaceBg: css ? css.backgroundColor : null,
    surfaceBackdrop: css ? css.backdropFilter : null,
    surfaceShadow: css ? css.boxShadow : null,
    expandedAttr: surface ? surface.getAttribute('data-sidebar-expanded') : null,
    overlayAttr: surface ? surface.getAttribute('data-sidebar-overlay') : null,
    main: rect(main),
    nav: rect(nav),
    navScrollTop: nav ? nav.scrollTop : null,
    items: items.map((el) => ({ id: el.getAttribute('data-sidebar-item-id'), ...rect(el) })),
    sections: [...document.querySelectorAll('[data-sidebar-section]')].map((el) => rect(el)),
    header: rect(document.querySelector('[data-sidebar-header]')),
    activeId: active ? active.getAttribute('data-sidebar-item-id') : null,
    activeBg: active ? getComputedStyle(active).backgroundColor : null,
    surface2Bg: probeBg('bg-surface-2'),
    activeBar: bar ? rect(bar) : null,
    flyout: flyout ? (() => {
      const fcs = getComputedStyle(flyout);
      return {
        rect: rect(flyout),
        bg: fcs.backgroundColor,
        radius: fcs.borderTopLeftRadius,
        shadow: fcs.boxShadow,
        items: [...flyout.querySelectorAll('[data-sidebar-flyout-item]')].map((el) => {
          const b = el.querySelector('[data-sidebar-active-bar]');
          const br = b ? b.getBoundingClientRect() : null;
          return { id: el.getAttribute('data-sidebar-flyout-item'), h: Math.round(el.getBoundingClientRect().height), active: el.getAttribute('data-active') === 'true', bg: getComputedStyle(el).backgroundColor, bar: br ? { w: Math.round(br.width), h: Math.round(br.height) } : null };
        }),
      };
    })() : null,
  };
})()`;

const sidebarMetrics = () => evaluate(SIDEBAR_PROBE);
const hitAt = (x, y) =>
  evaluate(`(() => {
    const el = document.elementFromPoint(${Math.round(x)}, ${Math.round(y)});
    const item = el?.closest?.('[data-sidebar-item], [data-sidebar-flyout-item]');
    if (!item) return null;
    return item.getAttribute('data-sidebar-item-id') || item.getAttribute('data-sidebar-flyout-item');
  })()`);

const OVERVIEW_PROBE = `(() => {
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), top: Math.round(r.top), left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height * 10) / 10 }; };
  const cards = [...document.querySelectorAll('[data-overview-card]')];
  const cardData = cards.map((el) => {
    const r = el.getBoundingClientRect();
    const title = el.querySelector('[data-overview-title]');
    const summary = el.querySelector('[data-overview-summary]');
    const meta = el.querySelector('[data-overview-meta]');
    const ts = title ? getComputedStyle(title) : null;
    const ss = summary ? getComputedStyle(summary) : null;
    const ms = meta ? getComputedStyle(meta) : null;
    return {
      h: Math.round(r.height * 10) / 10,
      top: Math.round(r.top), left: Math.round(r.left), bottom: Math.round(r.bottom), right: Math.round(r.right), w: Math.round(r.width),
      title: title ? { font: ts.fontSize + '/' + ts.fontWeight + '/' + ts.lineHeight, lines: Math.max(1, Math.round(title.getBoundingClientRect().height / parseFloat(ts.lineHeight) || 1)) } : null,
      summary: summary ? { font: ss.fontSize + '/' + ss.fontWeight + '/' + ss.lineHeight, lines: Math.max(1, Math.round(summary.getBoundingClientRect().height / parseFloat(ss.lineHeight) || 1)), truncated: summary.scrollWidth > summary.clientWidth + 1 } : null,
      metaFont: ms ? ms.fontSize + '/' + ms.lineHeight : null,
      overflowX: el.scrollWidth > el.clientWidth + 1,
    };
  });
  const firstRowLefts = [...new Set(cardData.filter((c) => c.top === cardData[0]?.top).map((c) => c.left))];
  const main = document.querySelector('main');
  return {
    count: cardData.length,
    visibleCount: cardData.filter((c) => c.top >= 0 && c.bottom <= innerHeight).length,
    maxH: Math.max(...cardData.map((c) => c.h)),
    minH: Math.min(...cardData.map((c) => c.h)),
    columns: firstRowLefts.length,
    cards: cardData,
    onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    overflowX: document.documentElement.scrollWidth > innerWidth + 1,
    mainOverflowX: main ? main.scrollWidth > main.clientWidth + 1 : null,
  };
})()`;

// ── 断言记录 ────────────────────────────────────────────────────────────
let passed = 0;
const failures = [];
const report = { at: new Date().toISOString(), baseUrl, todayKey, checks: {}, assertions: [], shots: [] };
function assert(name, cond, detail) {
  report.assertions.push({ name, ok: Boolean(cond), detail: detail ?? null });
  if (cond) passed += 1;
  else {
    failures.push({ name, detail });
    console.error(`  ✖ ${name}`, detail !== undefined ? JSON.stringify(detail) : '');
  }
}
const shotAndNote = async (name, note) => {
  await shot(name);
  report.shots.push({ name, note });
};

// ══════════════════════════════════════════════════════════════════════════
// A. 记录页 P0-4 · 四视口（有事实）
// ══════════════════════════════════════════════════════════════════════════
const RECORD_VIEWPORTS = [
  { key: 'pc-1440x900', w: 1440, h: 900, mobile: false },
  { key: 'pc-1440x700', w: 1440, h: 700, mobile: false },
  { key: 'pc-1024x640', w: 1024, h: 640, mobile: false },
  { key: 'mobile-390x844', w: 390, h: 844, mobile: true },
];

for (const vp of RECORD_VIEWPORTS) {
  await setViewport(vp.w, vp.h, vp.mobile);
  await loadView(`${vp.key}-facts`, baseUrl, { view: 'capture', theme: 'light', collapsed: true });
  report.checks[vp.key] = await recordMetrics();
  const m = report.checks[vp.key];
  await shotAndNote(`${vp.key}-light-record-facts`, `${vp.w}×${vp.h} 记录页有事实（暗/浅）`);
  assert(
    `${vp.key} 有事实布局铁律（digest.top≤24 / 一屏不滚动 / 内容区唯一滚动 / composer 落底）`,
    m.digestAttr === 'facts' &&
      m.digest &&
      m.digest.top <= 24 &&
      m.mainScroll &&
      m.mainScroll.scrollH === m.mainScroll.clientH &&
      m.onePage &&
      !m.overflowX &&
      m.contentOverflowY === 'auto' &&
      m.composerIsLast &&
      (vp.mobile
        ? m.main.bottom - m.composer.bottom <= 8
        : m.viewport.h - m.composer.bottom <= 32),
    {
      digestAttr: m.digestAttr,
      digestTop: m.digest?.top,
      mainScroll: m.mainScroll,
      onePage: m.onePage,
      composerGap: vp.mobile ? m.main.bottom - m.composer.bottom : m.viewport.h - m.composer.bottom,
      composerIsLast: m.composerIsLast,
      contentOverflowY: m.contentOverflowY,
    }
  );
  if (!vp.mobile) {
    const s = m.suggestions;
    assert(
      `${vp.key} 桌面推荐 chips 行宽/截断合理（换行或横滑不裁切，chip 全在列内）`,
      Boolean(s) &&
        s.chips.length >= 3 &&
        !s.overflowX &&
        s.chips.every((c) => c.left >= m.composer.left - 1 && c.right <= m.composer.right + 1),
      s ? { count: s.chips.length, flexWrap: s.flexWrap, rows: s.rows, overflowX: s.overflowX, scrollW: s.scrollW, clientW: s.clientW } : null
    );
  }
  assert(
    `${vp.key} 桌面首块顶 ≤24（有事实从顶排，不再垂直居中）`,
    vp.mobile ? true : m.firstBlock && m.firstBlock.top <= 24,
    { firstBlockTop: m.firstBlock?.top, digestTop: m.digest?.top, mainPaddingTop: m.mainPaddingTop }
  );
  assert(
    `${vp.key} 记录页 4 块（今日状态 / 待处理 / AI 结果 / 最近活动）+ 行高 40 + 块标题 12/600`,
    m.blockCount <= 4 &&
      m.blocks[0] === 'today' &&
      m.blocks.includes('pending') &&
      m.blocks.includes('ai') &&
      m.blocks.includes('activity') &&
      m.todayHeight === 40 &&
      m.rowHeights.length > 0 &&
      m.rowHeights.every((h) => h === 40) &&
      /^12px\/600\/uppercase$/.test(m.blockTitleFont || '') &&
      m.sweepBadgeText === '已结算' &&
      m.sweepBadgeFont === '11px/500',
    { blocks: m.blocks, todayHeight: m.todayHeight, rowHeights: m.rowHeights, blockTitleFont: m.blockTitleFont, sweep: [m.sweepBadgeText, m.sweepBadgeFont] }
  );
}

// 深色（1440×900 记录页）
await setViewport(1440, 900, false);
await loadView('pc-1440-dark-facts', baseUrl, { view: 'capture', theme: 'dark', collapsed: true });
report.checks.recordDark = await recordMetrics();
await shotAndNote('pc-1440-900-dark-record-facts', '1440×900 记录页有事实（深色）');
assert(
  '1440×900 深色记录页：布局铁律 + 4 块 + 一屏不滚动',
  report.checks.recordDark.dark === true &&
    report.checks.recordDark.digestAttr === 'facts' &&
    report.checks.recordDark.digest.top <= 24 &&
    report.checks.recordDark.mainScroll.scrollH === report.checks.recordDark.mainScroll.clientH &&
    report.checks.recordDark.onePage &&
    report.checks.recordDark.blocks.length === 4,
  { digestTop: report.checks.recordDark.digest?.top, blocks: report.checks.recordDark.blocks }
);

// ══════════════════════════════════════════════════════════════════════════
// B. 记录页空态（0 对象 · 独立空实例）
// ══════════════════════════════════════════════════════════════════════════
await setViewport(1440, 900, false);
await loadView('pc-1440-empty', empty.baseUrl, { view: 'capture', theme: 'light', collapsed: true });
report.checks.empty = await recordMetrics();
const em = report.checks.empty;
await shotAndNote('pc-1440-900-light-record-empty', '1440×900 记录页空态（0 对象 · 垂直居中）');
const emptyCenterDelta =
  em.empty && em.content
    ? Math.abs((em.empty.top + em.empty.bottom) / 2 - (em.content.top + em.content.bottom) / 2)
    : 999;
assert(
  '记录页空态：data-home-digest=empty + place-items-center 垂直居中 + 主标题 16/600 + 3 chips',
  em.digestAttr === 'empty' &&
    em.contentDisplay === 'grid' &&
    em.contentAlign === 'center' &&
    emptyCenterDelta <= 6 &&
    em.emptyTitleFont === '16px/600' &&
    em.emptyChips === 3,
  { digestAttr: em.digestAttr, display: em.contentDisplay, align: em.contentAlign, centerDelta: emptyCenterDelta, titleFont: em.emptyTitleFont, chips: em.emptyChips }
);
assert(
  '记录页空态：composer 仍落底（viewportH − bottom ≤ 32）+ 一屏不滚动',
  em.viewport.h - em.composer.bottom <= 32 &&
    em.mainScroll.scrollH === em.mainScroll.clientH &&
    em.onePage &&
    em.composerIsLast,
  { composerGap: em.viewport.h - em.composer.bottom, mainScroll: em.mainScroll, onePage: em.onePage }
);

await setViewport(390, 844, true);
await loadView('mobile-empty', empty.baseUrl, { view: 'capture', theme: 'light', collapsed: true });
report.checks.emptyMobile = await recordMetrics();
assert(
  '记录页空态手机 390×844：垂直居中 + composer 落底 + 一屏不滚动',
  report.checks.emptyMobile.digestAttr === 'empty' &&
    report.checks.emptyMobile.contentAlign === 'center' &&
    report.checks.emptyMobile.main.bottom - report.checks.emptyMobile.composer.bottom <= 8 &&
    report.checks.emptyMobile.onePage &&
    report.checks.emptyMobile.mainScroll.scrollH === report.checks.emptyMobile.mainScroll.clientH,
  report.checks.emptyMobile
);

// ══════════════════════════════════════════════════════════════════════════
// C. 左侧栏交互修正（§27 · P2-1）
// ══════════════════════════════════════════════════════════════════════════
for (const theme of ['light', 'dark']) {
  await setViewport(1440, 900, false);
  await loadView(`sidebar-${theme}`, baseUrl, { view: 'capture', theme, collapsed: true });
  await moveAway();
  const before = await sidebarMetrics();
  // 目标：折叠 rail 上一级项「待确认」中心（不在分组项上）。
  const targetItem = before.items.find((it) => it.id === 'pending');
  const px = targetItem.x + targetItem.w / 2;
  const py = targetItem.top + targetItem.h / 2;
  const hitBefore = await hitAt(px, py);
  // 指针停在折叠态项中心 → 等待 120ms 展开 + 200ms 过渡。
  await moveTo(px, py, 600);
  const after = await sidebarMetrics();
  const hitAfter = await hitAt(px, py);
  const topsBefore = new Map(before.items.map((it) => [it.id, it.top]));
  const topsAfter = new Map(after.items.map((it) => [it.id, it.top]));
  let maxItemDelta = 0;
  for (const [id, top] of topsBefore) {
    if (!topsAfter.has(id)) continue;
    maxItemDelta = Math.max(maxItemDelta, Math.abs(topsAfter.get(id) - top));
  }
  const sectionDelta = before.sections.map((s, i) => (after.sections[i] ? Math.abs(s.top - after.sections[i].top) : 0));
  const headerDelta = before.header && after.header ? Math.abs(after.header.top - before.header.top) : 999;
  const bgAlpha = (() => {
    const m = /rgba?\(([^)]+)\)/.exec(after.surfaceBg || '');
    if (!m) return null;
    const parts = m[1].split(',').map((s) => s.trim());
    return parts.length >= 4 ? Number(parts[3]) : 1;
  })();

  await shotAndNote(`pc-1440-${theme}-sidebar-hover`, `1440×900 左侧栏折叠态 hover 展开（${theme} · 不透明 surface-1）`);

  assert(
    `[${theme}] 侧栏 hover 展开：不推挤主区（aside 恒 64 / main.left 不变）+ 覆盖层展开到偏好宽`,
    before.aside.w === 64 &&
      after.aside.w === 64 &&
      before.main.left === after.main.left &&
      after.surface.w === 216 &&
      after.expandedAttr === 'true' &&
      after.overlayAttr === 'true',
    { asideW: [before.aside.w, after.aside.w], mainLeft: [before.main.left, after.main.left], surfaceW: after.surface.w, expandedAttr: after.expandedAttr, overlayAttr: after.overlayAttr }
  );
  assert(
    `[${theme}] 侧栏垂直位不变（项 / 分区标题 / 头部 top 差值 ≤ 1px）`,
    maxItemDelta <= 1 && sectionDelta.every((d) => d <= 1) && headerDelta <= 1,
    { maxItemDelta, sectionDelta, headerDelta }
  );
  assert(
    `[${theme}] 无额外上下移动：hover 展开后原指针位置命中同一项（${hitBefore} → ${hitAfter}）`,
    hitBefore === 'pending' && hitAfter === 'pending',
    { hitBefore, hitAfter, px, py }
  );
  assert(
    `[${theme}] 覆盖层不透明（alpha = 1 · 无 backdrop-filter · popover 阴影）+ active 2px accent 竖条 h20 + surface-2 底`,
    bgAlpha === 1 &&
      (after.surfaceBackdrop === 'none' || !after.surfaceBackdrop) &&
      Boolean(after.surfaceShadow && after.surfaceShadow !== 'none') &&
      after.activeId === 'capture' &&
      after.activeBar &&
      after.activeBar.w >= 2 &&
      Math.abs(after.activeBar.h - 20) <= 1 &&
      after.activeBg === after.surface2Bg,
    { bg: after.surfaceBg, bgAlpha, backdrop: after.surfaceBackdrop, shadow: after.surfaceShadow, activeId: after.activeId, activeBar: after.activeBar, activeBg: after.activeBg, surface2Bg: after.surface2Bg }
  );
  // Esc 收起（无焦点时由全局监听处理）
  await pressKey('Escape', 420);
  const afterEsc = await sidebarMetrics();
  assert(
    `[${theme}] Esc 收起 hover 展开（surface 回 64 / expanded=false）+ nav.scrollTop 保持`,
    afterEsc.surface.w === 64 &&
      afterEsc.expandedAttr === 'false' &&
      afterEsc.navScrollTop === before.navScrollTop,
    { surfaceW: afterEsc.surface.w, expandedAttr: afterEsc.expandedAttr, navScrollTop: [before.navScrollTop, afterEsc.navScrollTop] }
  );
  // 再次 hover 展开并离开 → 收起，scrollTop 保持（先移开再回来，重新触发 mouseenter）
  await moveAway();
  await sleep(320);
  await moveTo(px, py, 560);
  const reExpanded = await sidebarMetrics();
  await moveAway();
  await sleep(460);
  const collapsedAgain = await sidebarMetrics();
  assert(
    `[${theme}] hover 离开收起 + nav.scrollTop 保持（展开=${reExpanded.expandedAttr} → 收起=${collapsedAgain.expandedAttr}）`,
    reExpanded.expandedAttr === 'true' &&
      collapsedAgain.expandedAttr === 'false' &&
      collapsedAgain.surface.w === 64 &&
      collapsedAgain.navScrollTop === before.navScrollTop &&
      Math.abs((collapsedAgain.items.find((i) => i.id === 'pending')?.top ?? 0) - (targetItem.top ?? 0)) <= 1,
    { navScrollTop: [before.navScrollTop, reExpanded.navScrollTop, collapsedAgain.navScrollTop], surfaceW: collapsedAgain.surface.w }
  );
}

// 侧栏 flyout（hover / 点击 / 键盘 / 位置 / active 子项）
await setViewport(1440, 900, false);
await loadView('sidebar-flyout', baseUrl, { view: 'todo', theme: 'light', collapsed: true });
await moveAway();
const flyoutBase = await sidebarMetrics();
const groupItem = flyoutBase.items.find((it) => it.id === 'objects');
const gx = groupItem.x + groupItem.w / 2;
const gy = groupItem.top + groupItem.h / 2;
// hover 展开 + 分组项 hover → flyout
await moveTo(gx, gy, 700);
const withFlyout = await sidebarMetrics();
const flyout = withFlyout.flyout;
await shotAndNote('pc-1440-light-sidebar-flyout', '1440×900 折叠态 hover 分组项 → SidebarFlyout（x = 可见右缘 + 4 / y 对齐父项顶）');
const expectedLeft = withFlyout.surface.w + 4;
const todoChild = flyout?.items.find((it) => it.id === 'todo');
assert(
  '侧栏 flyout：hover 分组项出现、x = 可见侧栏右缘 + 4、y 对齐父项顶 ±2、宽 180 / 项高 32 / 不透明',
  Boolean(flyout) &&
    Math.abs(flyout.rect.left - expectedLeft) <= 1 &&
    Math.abs(flyout.rect.top - groupItem.top) <= 2 &&
    flyout.rect.w === 180 &&
    flyout.items.length > 0 &&
    flyout.items.every((it) => it.h === 32) &&
    (() => {
      const m = /rgba?\(([^)]+)\)/.exec(flyout.bg || '');
      const parts = m ? m[1].split(',').map((s) => s.trim()) : [];
      const alpha = parts.length >= 4 ? Number(parts[3]) : 1;
      return alpha === 1;
    })() &&
    flyout.radius === '8px' &&
    Boolean(flyout.shadow && flyout.shadow !== 'none'),
  { flyout: flyout ? { rect: flyout.rect, bg: flyout.bg, radius: flyout.radius, items: flyout.items } : null, groupTop: groupItem.top, expectedLeft }
);
assert(
  '侧栏 flyout：active 子项（当前 view=todo）surface-2 底 + 左侧 2px accent 竖条 h20',
  Boolean(todoChild && todoChild.active && todoChild.bar && todoChild.bar.w >= 2 && Math.abs(todoChild.bar.h - 20) <= 1 && todoChild.bg === withFlyout.surface2Bg),
  { todoChild, surface2Bg: withFlyout.surface2Bg }
);
// 指针进入 flyout 保持展开
const fcenter = flyout ? { x: flyout.rect.left + flyout.rect.w / 2, y: flyout.rect.top + 20 } : null;
if (fcenter) await moveTo(fcenter.x, fcenter.y, 360);
const whileInside = await sidebarMetrics();
assert(
  '侧栏 flyout：指针进入保持展开（不被 120ms 离开定时器关闭）',
  Boolean(whileInside.flyout) && whileInside.flyout.items.length > 0,
  { open: Boolean(whileInside.flyout) }
);
// 点击 flyout 子项可导航（→ 笔记）
const noteItem = whileInside.flyout?.items.find((it) => it.id === 'note');
if (noteItem && whileInside.flyout) {
  const nr = await evaluate(`(() => { const el = document.querySelector('[data-sidebar-flyout-item="note"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await clickAt(nr.x, nr.y, 900);
}
const afterClick = await sidebarMetrics();
const savedView = await evaluate(`localStorage.getItem('shiguang_last_view')`);
assert(
  '侧栏 flyout：点击子项导航（note）并关闭 flyout',
  savedView === 'note' && !afterClick.flyout,
  { savedView, flyoutOpen: Boolean(afterClick.flyout) }
);

// 键盘：→ 打开 flyout（焦点进入）/ Esc 关闭并归还父项焦点
await moveAway();
await loadView('sidebar-flyout-kbd', baseUrl, { view: 'todo', theme: 'light', collapsed: true });
const focusSet = await evaluate(`(() => { const el = document.querySelector('[data-sidebar-item-id="objects"]'); if (!el) return 'no-el'; el.focus(); return document.activeElement.getAttribute('data-sidebar-item-id') || document.activeElement.tagName; })()`);
await sleep(400);
const afterFocusState = await sidebarMetrics();
const focusBeforeKey = await evaluate(`(() => { const a = document.activeElement; return a ? (a.getAttribute('data-sidebar-item-id') || a.tagName) : null; })()`);
await pressKey('ArrowRight', 420);
const kbdOpen = await sidebarMetrics();
const focusInFlyout = await evaluate(`(() => { const a = document.activeElement; return a ? (a.getAttribute('data-sidebar-flyout-item') || a.getAttribute('data-sidebar-item-id') || a.tagName) : null; })()`);
assert(
  '侧栏键盘：聚焦分组项 → 自动展开 + → 打开 flyout 且焦点进入子项',
  focusSet === 'objects' && afterFocusState.expandedAttr === 'true' && kbdOpen.expandedAttr === 'true' && Boolean(kbdOpen.flyout) && focusInFlyout === 'todo',
  { focusSet, focusBeforeKey, expandedAfterFocus: afterFocusState.expandedAttr, expanded: kbdOpen.expandedAttr, flyoutOpen: Boolean(kbdOpen.flyout), focusInFlyout }
);
await pressKey('Escape', 360);
const kbdClosed = await sidebarMetrics();
const focusAfterEsc = await evaluate(`(() => { const a = document.activeElement; return a ? (a.getAttribute('data-sidebar-item-id') || a.tagName) : null; })()`);
assert(
  '侧栏键盘：Esc 关闭 flyout 并归还焦点（父项 objects）',
  !kbdClosed.flyout && focusAfterEsc === 'objects',
  { flyoutOpen: Boolean(kbdClosed.flyout), focusAfterEsc }
);

// ══════════════════════════════════════════════════════════════════════════
// D. 对象总览密度（§26.3 · P2-5）
// ══════════════════════════════════════════════════════════════════════════
for (const [theme, w, h] of [['light', 1440, 900], ['dark', 1440, 900], ['light', 1024, 640]]) {
  await setViewport(w, h, false);
  await loadView(`overview-${theme}-${w}`, baseUrl, { view: 'objects', theme, collapsed: true });
  await moveAway();
  const om = await evaluate(OVERVIEW_PROBE);
  report.checks[`overview-${theme}-${w}`] = om;
  await shotAndNote(`pc-${w}x${h}-${theme}-objects`, `${w}×${h} 对象总览（${theme} · 单卡 ≤88 / 首屏 ≥8 / ${w >= 1280 ? '3' : '2'} 列）`);
  const expectCols = w >= 1280 ? 3 : 2;
  assert(
    `对象总览 ${w}×${h} ${theme}：首屏 ≥8 卡 / 单卡高 ≤88 / ${expectCols} 列 / 无横向溢出`,
    om.count >= 8 &&
      om.visibleCount >= 8 &&
      om.maxH <= 88 &&
      om.columns === expectCols &&
      !om.overflowX &&
      om.mainOverflowX === false &&
      om.cards.every((c) => !c.overflowX),
    { count: om.count, visibleCount: om.visibleCount, maxH: om.maxH, minH: om.minH, columns: om.columns, overflowX: om.overflowX, mainOverflowX: om.mainOverflowX }
  );
  // Item 161 口径校准（规范唯一事实源：design.md §21.1.1/§21.3.1 + §26.3）：
  // 对象总览卡标题/摘要行高 14/20 → 14/24（旧断言 20px 为 item142 历史口径，已随 item159 C 线落地）。
  assert(
    `对象总览 ${w}×${h} ${theme}：标题 14/500/24 单行 / 摘要 14/400/24 单行 / meta 12`,
    om.cards.every(
      (c) =>
        c.title &&
        c.title.font === '14px/500/24px' &&
        c.title.lines === 1 &&
        (!c.summary || (c.summary.font === '14px/400/24px' && c.summary.lines === 1)) &&
        c.metaFont &&
        c.metaFont.startsWith('12px/')
    ),
    { sample: om.cards[0] }
  );
}

// ── 收尾 ────────────────────────────────────────────────────────────────
report.summary = { passed, failed: failures.length };
report.checks.sidebarLight = report.assertions.find((a) => a.name.includes('[light] 侧栏垂直位不变'))?.detail ?? null;
fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
console.log(`\n[item142] assertions: ${passed} passed, ${failures.length} failed, shots: ${report.shots.length}`);
if (failures.length > 0) {
  console.error(JSON.stringify(failures, null, 2));
  ws.close();
  chrome.kill();
  stopServers();
  process.exit(1);
}
ws.close();
chrome.kill();
stopServers();
process.exit(0);
