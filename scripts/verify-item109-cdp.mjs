/**
 * Item 109 实测（右侧详情侧边栏收窄 + 宽度可调 + 允许上下滚动，无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3291 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录副本> node server.js
 *   node scripts/verify-item109-cdp.mjs --base-url http://127.0.0.1:3291 \
 *        --out docs/design/ui-item109-shots
 *
 * 输出：PC 1440×900（默认 400 / 拖宽 / 拖窄夹下限 / 键盘步进 / 双击复原 / 长内容滚动 / 持久化 /
 * 主视图让位 / 日历侧栏同源宽度）+ 手机 390×844（底部 Sheet 88dvh 不套用手柄）截图与 metrics.json。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3291');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item109-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item109-cdp-${Date.now()}`);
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
  await sleep(250);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item109=${tag}` });
  await sleep(2600);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 780, button: 'none', buttons: 0 });
  await sleep(160);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')].filter(e => e.getClientRects().length > 0);
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 550));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 500));
    return b.textContent.trim().slice(0, 24);
  })()`);
}

const SEED_ID = 'obj_item109_scroll';
const SEED_TITLE = '【Item109】长内容侧栏验收';

async function seedLongTodo() {
  const existing = await (await fetch(`${baseUrl}/api/repo/objects?spec_urn=urn:shiguang:object:todo:1`)).json();
  const base = existing.find((o) => !o.deleted_at) ?? existing[0];
  const now = new Date().toISOString();
  const subtasks = Array.from({ length: 18 }, (_, i) => ({
    id: `s${i + 1}`,
    text: `子任务 ${String(i + 1).padStart(2, '0')}：核对字段换行与滚动位置`,
    done: i % 3 === 0,
  }));
  const notes = [
    '这是一条用于 Item 109 滚动验收的长内容待办：把侧边栏收窄到 400px 之后，一屏放不下全部内容，',
    '内容区应当自然上下滚动，而顶栏（关闭 + 右上三图标）与底部 sticky 主操作保持固定。',
    '',
    '第二段：核实窄面板下短字段回落单列、拖宽后恢复两列并排；主内容区让位宽度跟随实际面板宽度实时变化，',
    '不能出现主视图被遮挡或页面横向滚动。',
  ].join('\n');
  const entity = {
    ...base,
    object_id: SEED_ID,
    raw_entry_ids: [],
    tags: ['item109', '验收', '滚动'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      ...base.payload,
      title: SEED_TITLE,
      status: 'open',
      priority: 'high',
      started_at: null,
      due_at: '2026-12-31T04:00:00.000Z',
      reminder_at: '2026-12-31T01:00:00.000Z',
      completed_at: null,
      cancelled_at: null,
      notes,
      subtasks,
    },
    field_locks: {},
    version_hlc: `${Date.now()}-00000-dev_item109`,
    created_at: now,
    updated_at: now,
    revision: 1,
  };
  const res = await fetch(`${baseUrl}/api/repo/objects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entity),
  });
  const body = await res.text();
  return { ok: res.ok, status: res.status, body: body.slice(0, 160), id: SEED_ID, subtasks: subtasks.length };
}

async function openSeededTodo() {
  return evaluate(`(async () => {
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(r => r.getClientRects().length > 0);
    const target = rows.find(r => (r.textContent || '').includes(${JSON.stringify(SEED_TITLE)}));
    if (!target) return { opened: false, rows: rows.length };
    target.click();
    await new Promise(r => setTimeout(r, 800));
    return { opened: !!document.querySelector('[data-object-detail-drawer]'), rows: rows.length, text: (target.textContent || '').slice(0, 24) };
  })()`);
}

/** 面板 / 让位 / 手柄 / 滚动 / 单列 实测。 */
const drawerMetrics = () => evaluate(`(() => {
  const drawer = document.querySelector('[data-object-detail-drawer]');
  const isCalendar = !!drawer?.hasAttribute('data-calendar-sidebar');
  const panel = isCalendar ? drawer : drawer?.querySelector('.sg-detail-drawer-panel');
  const mainCol = document.querySelector('.sg-app-main');
  const main = document.querySelector('main');
  const scroll = drawer?.querySelector('[data-detail-scroll]') ?? drawer?.querySelector('[data-calendar-sidebar-list]');
  const header = drawer?.querySelector('[data-detail-scaffold-header]') ?? drawer?.querySelector('[data-calendar-sidebar-header]');
  const footer = drawer?.querySelector('[data-detail-sticky-footer]');
  const handle = drawer?.querySelector('[data-detail-panel-resize]');
  const grid = drawer?.querySelector('.sg-detail-prop-grid');
  const pr = panel?.getBoundingClientRect();
  const mr = mainCol?.getBoundingClientRect();
  const mainR = main?.getBoundingClientRect();
  const sr = scroll?.getBoundingClientRect();
  const fr = footer?.getBoundingClientRect();
  const hr = handle?.getBoundingClientRect();
  return {
    drawerKind: drawer?.hasAttribute('data-calendar-sidebar') ? 'calendar-sidebar' : 'drawer',
    drawerOpen: !!drawer,
    panelWidth: pr ? Math.round(pr.width) : null,
    panelLeft: pr ? Math.round(pr.left) : null,
    panelHeight: pr ? Math.round(pr.height) : null,
    mainPaddingRight: mainCol ? getComputedStyle(mainCol).paddingRight : null,
    mainColWidth: mr ? Math.round(mr.width) : null,
    mainWidth: mainR ? Math.round(mainR.width) : null,
    mainRight: mainR ? Math.round(mainR.right) : null,
    mainNotCovered: !!mainR && !!pr ? Math.round(mainR.right) <= Math.round(pr.left) + 1 : null,
    calendarContentNotCovered: isCalendar
      ? (() => {
          const prev = panel?.previousElementSibling?.getBoundingClientRect();
          return prev && pr ? Math.round(prev.right) <= Math.round(pr.left) + 1 : null;
        })()
      : null,
    docScrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    noHorizOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    viewportH: window.innerHeight,
    narrowAttr: panel?.getAttribute('data-detail-panel-narrow') ?? null,
    gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns : null,
    cssVar: getComputedStyle(document.documentElement).getPropertyValue('--sg-detail-drawer-w').trim(),
    stored: localStorage.getItem('shiguang_detail_panel_width'),
    handle: handle ? {
      role: handle.getAttribute('role'),
      orientation: handle.getAttribute('aria-orientation'),
      min: handle.getAttribute('aria-valuemin'),
      max: handle.getAttribute('aria-valuemax'),
      now: handle.getAttribute('aria-valuenow'),
      shortcuts: handle.getAttribute('aria-keyshortcuts'),
      tabIndex: handle.getAttribute('tabindex'),
      hitWidth: hr ? Math.round(hr.width) : null,
      barColor: handle?.firstElementChild ? getComputedStyle(handle.firstElementChild).backgroundColor : null,
      barHeight: handle?.firstElementChild ? Math.round(handle.firstElementChild.getBoundingClientRect().height) : null,
      centerX: hr ? Math.round(hr.left + hr.width / 2) : null,
      centerY: hr ? Math.round(hr.top + hr.height / 2) : null,
      top: hr ? Math.round(hr.top) : null,
      bottom: hr ? Math.round(hr.bottom) : null,
    } : null,
    scroll: scroll ? {
      scrollH: scroll.scrollHeight,
      clientH: scroll.clientHeight,
      overflowY: getComputedStyle(scroll).overflowY,
      scrollable: scroll.scrollHeight > scroll.clientHeight + 1,
      scrollTop: Math.round(scroll.scrollTop),
      top: sr ? Math.round(sr.top) : null,
      bottom: sr ? Math.round(sr.bottom) : null,
      footerVisible: !!fr && !!sr && fr.top >= sr.top - 1 && fr.bottom <= sr.bottom + 2,
    } : null,
    headerTop: header ? Math.round(header.getBoundingClientRect().top) : null,
    footer: footer ? {
      position: getComputedStyle(footer).position,
      top: Math.round(fr.top),
      bottom: Math.round(fr.bottom),
      scrollBottomGap: sr ? Math.round(sr.bottom - fr.bottom) : null,
    } : null,
  };
})()`);

async function dragHandle(kind, dx, steps = 8) {
  const m = await evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    const handle = drawer?.querySelector('[data-detail-panel-resize]');
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!m) return { ok: false };
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: m.x, y: m.y, button: 'none', buttons: 0 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: m.x, y: m.y, button: 'left', clickCount: 1, buttons: 1 });
  for (let i = 1; i <= steps; i += 1) {
    const x = Math.round(m.x + (dx * i) / steps);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: m.y, button: 'left', buttons: 1 });
    await sleep(18);
  }
  const endX = m.x + dx;
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: endX, y: m.y, button: 'left', clickCount: 1, buttons: 0 });
  await sleep(220);
  return { ok: true, kind, start: m, dx };
}

async function doublePressHandle() {
  const m = await evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    const handle = drawer?.querySelector('[data-detail-panel-resize]');
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  })()`);
  if (!m) return { ok: false };
  for (let i = 0; i < 2; i += 1) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: m.x, y: m.y, button: 'none', buttons: 0 });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: m.x, y: m.y, button: 'left', clickCount: i + 1, buttons: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: m.x, y: m.y, button: 'left', clickCount: i + 1, buttons: 0 });
    await sleep(90);
  }
  await sleep(240);
  return { ok: true };
}

async function pressKey(key, code, vk) {
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  await sleep(140);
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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {}, consoleErrors: [] };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      report.consoleErrors.push(msg.params?.exceptionDetails?.exception?.description ?? 'exception');
    }
  });
  const capture = async (name, note) => {
    await moveAway();
    await sleep(150);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item109] shot ${name}: ${note}`);
  };

  report.checks.seed = await seedLongTodo();

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  await evaluate(`(() => { try { localStorage.removeItem('shiguang_detail_panel_width'); } catch {} return true; })()`);
  await load('desktop-clean');

  await hoverSidebar();
  report.checks.navObjects = await clickTab('对象');
  await hoverSidebar();
  report.checks.navTodo = await clickTab('待办');
  await sleep(600);
  report.checks.openTodo = await openSeededTodo();
  await sleep(300);

  // 1) 默认宽度 400
  await capture('desktop-1440-default-400', '默认窄宽度 400px（窄面板短字段回落单列）');
  report.checks.defaultState = await drawerMetrics();

  // 2) 拖宽 120px → 520（≥460 恢复两列并排）
  report.checks.dragWide = await dragHandle('wide', -120);
  await sleep(200);
  report.checks.wideState = await drawerMetrics();
  await capture('desktop-1440-dragged-wide-520', '左缘手柄拖宽到 520px（两列并排恢复 + 主视图让位跟随）');

  // 3) 拖窄 → 夹到下限 320
  report.checks.dragNarrow = await dragHandle('narrow', 460);
  await sleep(200);
  report.checks.narrowState = await drawerMetrics();
  await capture('desktop-1440-dragged-narrow-320', '左缘手柄拖窄夹到下限 320px');

  // 4) 键盘 ←/→ 步进（聚焦手柄）
  await evaluate(`(() => { const h = document.querySelector('[data-detail-panel-resize]'); if (h) h.focus(); return !!h; })()`);
  const keyBefore = await drawerMetrics();
  await pressKey('ArrowLeft', 'ArrowLeft', 37);
  await pressKey('ArrowLeft', 'ArrowLeft', 37);
  const keyAfterLeft = await drawerMetrics();
  await pressKey('ArrowRight', 'ArrowRight', 39);
  const keyAfterRight = await drawerMetrics();
  await pressKey('ArrowRight', 'ArrowRight', 39);
  report.checks.keyboard = {
    before: keyBefore.handle?.now ?? keyBefore.panelWidth,
    afterLeft2: keyAfterLeft.handle?.now ?? keyAfterLeft.panelWidth,
    afterRight1: keyAfterRight.handle?.now ?? keyAfterRight.panelWidth,
    afterRight2: (await drawerMetrics()).handle?.now,
    panelWidthAfter: (await drawerMetrics()).panelWidth,
  };

  // 5) 双击/二次按下恢复默认 400
  //    先拖宽到 520，再双击复原
  await dragHandle('pre-reset', -120);
  const beforeReset = await drawerMetrics();
  await doublePressHandle();
  const afterReset = await drawerMetrics();
  report.checks.doublePressReset = {
    beforeWidth: beforeReset.panelWidth,
    afterWidth: afterReset.panelWidth,
    storedAfter: afterReset.stored,
    restored: afterReset.panelWidth === 400,
  };
  await capture('desktop-1440-double-press-reset-400', '二次按下 / 双击手柄恢复默认 400px');

  // 6) 长内容上下滚动：顶栏固定、sticky footer 吸底、内容区 scrollHeight > clientHeight
  const scrollBefore = await drawerMetrics();
  await evaluate(`(() => { const s = document.querySelector('[data-detail-scroll]'); if (s) s.scrollTop = 260; return s ? Math.round(s.scrollTop) : null; })()`);
  await sleep(280);
  const scrollMid = await drawerMetrics();
  await evaluate(`(() => { const s = document.querySelector('[data-detail-scroll]'); if (s) s.scrollTop = s.scrollHeight; return s ? Math.round(s.scrollTop) : null; })()`);
  await sleep(280);
  const scrollEnd = await drawerMetrics();
  report.checks.scroll = {
    top: scrollBefore.scroll,
    headerTopBefore: scrollBefore.headerTop,
    footerBefore: scrollBefore.footer,
    midScrollTop: scrollMid.scroll?.scrollTop,
    midHeaderTop: scrollMid.headerTop,
    midFooter: scrollMid.footer,
    endScrollTop: scrollEnd.scroll?.scrollTop,
    endHeaderTop: scrollEnd.headerTop,
    endFooter: scrollEnd.footer,
    headerPinned: scrollBefore.headerTop === scrollMid.headerTop && scrollMid.headerTop === scrollEnd.headerTop,
    footerPinned: Math.abs((scrollMid.footer?.scrollBottomGap ?? 99)) <= 8 && Math.abs((scrollEnd.footer?.scrollBottomGap ?? 99)) <= 8,
  };
  await capture('desktop-1440-long-scroll', '长内容上下滚动（顶栏固定 + sticky 主操作吸底，仅内容区滚动）');

  // 7) 持久化：拖到 480 → 刷新 → 重新打开仍 480
  await dragHandle('persist', -80);
  const persistBefore = await drawerMetrics();
  await load('desktop-reload');
  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  await clickTab('待办');
  await sleep(500);
  report.checks.openTodoReload = await openSeededTodo();
  await sleep(250);
  const persistAfter = await drawerMetrics();
  report.checks.persistence = {
    widthBeforeReload: persistBefore.panelWidth,
    storedBeforeReload: persistBefore.stored,
    widthAfterReload: persistAfter.panelWidth,
    storedAfterReload: persistAfter.stored,
    mainPaddingAfterReload: persistAfter.mainPaddingRight,
    mainNotCoveredAfterReload: persistAfter.mainNotCovered,
  };
  await capture('desktop-1440-persisted-480', '刷新后宽度持久化 480px（主视图让位同宽）');

  // 恢复默认 400 便于日历与手机验收
  await doublePressHandle();
  const restored = await drawerMetrics();
  report.checks.restoredBeforeMobile = { width: restored.panelWidth, stored: restored.stored };

  // 8) 日历右侧栏共用同一宽度 token + 手柄
  await load('desktop-calendar');
  const monthDay = await (async () => {
    const events = await (await fetch(`${baseUrl}/api/repo/objects?spec_urn=urn:shiguang:object:event:1`)).json();
    const live = events.find((o) => !o.deleted_at && typeof o.payload?.start_at === 'string');
    return live ? String(live.payload.start_at).slice(0, 10) : null;
  })();
  report.checks.calendarDay = monthDay;
  await hoverSidebar();
  report.checks.navCalendar = await clickTab('日历');
  await sleep(900);
  report.checks.openCalendarSidebar = await evaluate(`(async () => {
    const cells = [...document.querySelectorAll('[data-calendar-date]')].filter(c => c.getClientRects().length > 0);
    const wanted = ${JSON.stringify(monthDay)};
    const target = cells.find(c => c.getAttribute('data-calendar-date') === wanted)
      || cells.find(c => (c.textContent || '').includes('复盘'))
      || cells.find(c => (c.textContent || '').includes('聚餐'))
      || cells.find(c => c.querySelector('[data-calendar-entry], [data-calendar-cell-entry]'));
    if (!target) return { opened: false, cells: cells.length };
    target.click();
    await new Promise(r => setTimeout(r, 800));
    return { opened: !!document.querySelector('[data-calendar-sidebar]'), cells: cells.length, day: target.getAttribute('data-calendar-date'), text: (target.textContent || '').slice(0, 20) };
  })()`);
  await sleep(250);
  report.checks.calendarDefault = await drawerMetrics();
  await capture('desktop-1440-calendar-sidebar-400', '日历右侧栏复用同一宽度 token（默认 400px + 左缘手柄）');
  report.checks.calendarDrag = await dragHandle('calendar-wide', -100);
  await sleep(220);
  report.checks.calendarWide = await drawerMetrics();
  await capture('desktop-1440-calendar-sidebar-dragged', '日历右侧栏拖宽（与详情抽屉同源宽度模型）');
  await doublePressHandle();
  report.checks.calendarReset = await drawerMetrics();

  // ── 手机 390×844：底部 Sheet 88dvh，不套用手柄 ────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await clickMobileTab('objects');
  await sleep(400);
  report.checks.mobileNav = await evaluate(`(async () => {
    const typeBtn = document.querySelector('[data-mobile-object-type="todo"]');
    if (!typeBtn) return 'no-todo-entry';
    typeBtn.click();
    await new Promise(r => setTimeout(r, 650));
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(r => r.getClientRects().length > 0);
    const target = rows.find(r => (r.textContent || '').includes(${JSON.stringify(SEED_TITLE)})) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    // 跳过行首的 ObjectCheckbox 按钮，点标题按钮才能打开详情 Sheet。
    const openBtn = [...target.querySelectorAll('button')].find(b => (b.textContent || '').includes(${JSON.stringify(SEED_TITLE)})) ?? target;
    openBtn.click();
    await new Promise(r => setTimeout(r, 900));
    return { opened: !!document.querySelector('[data-object-detail-sheet]'), rows: rows.length };
  })()`);
  await sleep(300);
  report.checks.mobileSheet = await evaluate(`(() => {
    const sheet = document.querySelector('[data-object-detail-sheet]');
    const drawer = document.querySelector('[data-object-detail-drawer]');
    const handle = document.querySelector('[data-detail-panel-resize]');
    const scroll = sheet?.querySelector('[data-detail-scroll]') ?? sheet?.querySelector('.sg-overlay-scroll');
    const r = sheet?.getBoundingClientRect();
    const sr = scroll?.getBoundingClientRect();
    const cs = sheet ? getComputedStyle(sheet) : null;
    return {
      sheetOpen: !!sheet,
      desktopDrawer: !!drawer,
      hasResizeHandle: !!handle,
      sheetWidth: r ? Math.round(r.width) : null,
      sheetHeight: r ? Math.round(r.height) : null,
      viewportH: window.innerHeight,
      heightRatio: r ? Number((r.height / window.innerHeight).toFixed(3)) : null,
      borderRadius: cs ? cs.borderTopLeftRadius : null,
      scroll: scroll ? { scrollH: scroll.scrollHeight, clientH: scroll.clientHeight, scrollable: scroll.scrollHeight > scroll.clientHeight + 1, overflowY: getComputedStyle(scroll).overflowY } : null,
      handleTrack: sheet?.querySelector('.sg-mobile-sheet__handle') ? 'present' : 'absent',
      docScrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth,
      noHorizOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  })()`);
  await capture('mobile-390-detail-sheet', '手机底部 Sheet 88dvh（不套用 PC 拖拽手柄，内容区可滚动）');

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item109] metrics written: ${path.join(outDir, 'metrics.json')}`);
  console.log(`[item109] consoleErrors: ${report.consoleErrors.length}`);
}

main()
  .catch((err) => {
    console.error('[item109] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      chrome.kill();
    } catch {
      /* ignore */
    }
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      /* Chrome 退出前仍占用 profile 目录，忽略 */
    }
  });
