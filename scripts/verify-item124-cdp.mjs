/**
 * Item 124 验收实测（无依赖 CDP 脚本）：日历右侧面板改为**点击才展开** + 选中日期改**圆形标识**。
 *
 * 覆盖：
 *  - PC 1440×900：默认无面板（槽位 0 宽、月历独占 1fr、无默认选中今天）、点日期面板滑出（320px 常驻样式、
 *    网格平滑让位、不遮住被点日期）、面板头部关闭按钮 / 点主视图空白 / Esc 关闭、切换日期、
 *    点类型图标 → 面板类型筛选、点条目 → 面板二级详情并返回、跨月自动关闭、今天按钮回跳并选中、
 *    圆形选中标识（28px 直径 + accent 实心 + 今天柔圆 + hover 轻圆底 + focus 2px accent 50% 环）、
 *    键盘 Enter 选中 + aria-pressed、一页不滚动、深色主题；
 *  - 手机 390×844：不渲染右侧面板（既有底部 Sheet 降级）、点日期弹出 Sheet、圆形标识、一页不滚动。
 *
 * 用法：
 *   pnpm build
 *   PORT=3271 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3271
 *   node scripts/verify-item124-cdp.mjs --base-url http://127.0.0.1:3271 --out docs/design/ui-item124-shots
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3271');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item124-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9700 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item124-cdp-${Date.now()}`);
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
  return name;
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(320);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item124=${tag}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
  await sleep(200);
};
const moveTo = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await sleep(120);
};
const clickAt = async (x, y, wait = 460) => {
  await moveTo(x, y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(wait);
};
const centerOf = (selector) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
async function clickSelector(selector, wait = 480) {
  const c = await centerOf(selector);
  if (!c) return { clicked: false };
  await clickAt(c.x, c.y, wait);
  return { clicked: true, ...c };
}
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1436, y: 12, button: 'none', buttons: 0 });
  await sleep(240);
};
const tapAt = async (x, y, wait = 650) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(wait);
};
async function tapDateCell(key, wait = 700) {
  const p = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="${key}"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 10) };
  })()`);
  if (!p) return { tapped: false };
  await tapAt(p.x, p.y, wait);
  return { tapped: true, ...p };
}
async function clickDateCell(key, wait = 560) {
  const p = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="${key}"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 12), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  if (!p) return { clicked: false };
  await clickAt(p.x, p.y, wait);
  return { clicked: true, ...p };
}
async function clickTabOnNav(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 650));
    return el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 700));
    return b.textContent.trim().slice(0, 24);
  })()`);
}

const metrics = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const main = document.querySelector('main');
    const monthGrid = document.querySelector('[data-calendar-month-grid]');
    const cells = [...document.querySelectorAll('[data-calendar-cell]')];
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const slot = document.querySelector('[data-calendar-panel-slot]');
    const stage = document.querySelector('[data-calendar-stage]');
    const toolbar = document.querySelector('[data-calendar-toolbar]');
    const daynumInfo = (key) => {
      const cell = document.querySelector('[data-calendar-cell="' + key + '"]');
      if (!cell) return null;
      const num = cell.querySelector('[data-calendar-daynum]');
      if (!num) return null;
      const s = getComputedStyle(num);
      const r = num.getBoundingClientRect();
      const cr = cell.getBoundingClientRect();
      return {
        state: num.getAttribute('data-calendar-daynum-state'),
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        diameter: Math.round(r.width),
        borderRadius: s.borderRadius,
        bg: s.backgroundColor,
        color: s.color,
        boxShadow: s.boxShadow,
        centered: Math.abs((r.x + r.width / 2) - (cr.x + cr.width / 2)) < 1.5,
        text: num.textContent.trim(),
      };
    };
    const panelInfo = panel ? {
      rect: rect(panel),
      computedWidth: getComputedStyle(panel).width,
      level: panel.getAttribute('data-calendar-detail-level'),
      day: panel.getAttribute('data-calendar-detail-day'),
      title: panel.querySelector('.sg-calendar__panel-title')?.textContent.trim() ?? null,
      meta: panel.querySelector('.sg-calendar__panel-meta')?.textContent.trim() ?? null,
      dayoff: panel.querySelector('[data-calendar-detail-header] [data-calendar-dayoff]')?.textContent.trim() ?? null,
      hasCloseBtn: Boolean(panel.querySelector('[data-calendar-detail-close]')),
      empty: panel.querySelector('[data-calendar-detail-empty]')?.textContent.trim() ?? null,
      filter: panel.querySelector('[data-calendar-day-type-panel]')?.getAttribute('data-calendar-day-type-panel') ?? null,
      entryCount: panel.querySelectorAll('[data-calendar-detail-entry]').length,
      groupSpecs: [...panel.querySelectorAll('[data-calendar-detail-group]')].map(g => g.getAttribute('data-calendar-detail-group')),
      firstEntries: [...panel.querySelectorAll('[data-calendar-detail-entry]')].slice(0, 4).map(e => e.querySelector('.sg-calendar__entry-title')?.textContent.trim() ?? ''),
      detailTitle: panel.querySelector('.sg-detail-panel__title')?.textContent.trim() ?? null,
      backLabel: [...panel.querySelectorAll('button')].map(b => b.textContent.trim()).find(t => t.startsWith('返回')) ?? null,
      listScroll: (() => { const l = panel.querySelector('[data-calendar-detail-list]'); return l ? { scrollH: l.scrollHeight, clientH: l.clientHeight } : null; })(),
      stillOnCalendar: Boolean(document.querySelector('[data-global-calendar]')?.getClientRects().length),
    } : null;
    return {
      viewport: { w: innerWidth, h: innerHeight },
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth },
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY } : null,
      toolbar: rect(toolbar),
      stage: rect(stage),
      monthGrid: rect(monthGrid),
      gridRows: monthGrid ? monthGrid.getAttribute('data-calendar-rows') : null,
      cellCount: cells.length,
      cellSize: cells[0] ? { w: Math.round(cells[0].getBoundingClientRect().width), h: Math.round(cells[0].getBoundingClientRect().height) } : null,
      panelSlot: slot ? { rect: rect(slot), open: slot.getAttribute('data-open'), computedWidth: getComputedStyle(slot).width, overflow: getComputedStyle(slot).overflow } : null,
      panel: panelInfo,
      panelOpenAttr: document.querySelector('[data-global-calendar]')?.getAttribute('data-calendar-panel-open') ?? null,
      selectedCells: cells.filter(c => c.getAttribute('data-calendar-selected') === 'true').map(c => c.getAttribute('data-calendar-cell')),
      pressedCells: cells.filter(c => c.querySelector('button[aria-pressed="true"]') || c.getAttribute('aria-pressed') === 'true').map(c => c.getAttribute('data-calendar-cell')),
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      daynums: {
        '2026-12-28': daynumInfo('2026-12-28'),
        '2026-12-31': daynumInfo('2026-12-31'),
        '2026-12-15': daynumInfo('2026-12-15'),
        '2027-01-01': daynumInfo('2027-01-01'),
      },
    };
  })()`);

async function main() {
  // 隔离数据目录里补两条「今天」的对象，保证「今天」按钮 → 面板 / 手机当日议程有数据可重复验收。
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const apiHeaders = { 'Content-Type': 'application/json', Origin: baseUrl };
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const ids = new Set(existing.map((o) => o.object_id));
  const seeds = [
    {
      object_id: 'item124_today_todo',
      spec_urn: 'urn:shiguang:object:todo:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: [],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '日历点击展开验收：右侧面板复核',
        status: 'in_progress',
        priority: 'high',
        due_at: `${todayKey}T10:00:00`,
      },
      field_locks: {},
      version_hlc: '10000000124124-00001-item124',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
    {
      object_id: 'item124_today_event',
      spec_urn: 'urn:shiguang:object:event:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: [],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '日历圆形标识走查',
        start_at: `${todayKey}T15:00:00`,
        end_at: `${todayKey}T16:00:00`,
        all_day: false,
        status: 'scheduled',
        location: '会议室 B',
      },
      field_locks: {},
      version_hlc: '10000000124125-00001-item124',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
  ];
  for (const obj of seeds) {
    if (ids.has(obj.object_id)) continue;
    await fetch(`${baseUrl}/api/repo/objects`, {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify(obj),
    });
  }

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
  if (!wsUrl) throw new Error('devtools endpoint not ready');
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

  const report = { at: new Date().toISOString(), baseUrl, todayKey, shots: [], checks: {} };
  const shotRecord = async (name, clip) => {
    await shot(name, clip);
    report.shots.push(name);
  };

  // ══ PC 1440×900 ═══════════════════════════════════════════════════
  await setViewport(1440, 900, false);
  await load('desktop');
  await moveTo(40, 420);
  report.checks.navToCalendar = await clickTabOnNav('日历');
  await moveAway();
  await sleep(320);
  await shotRecord('desktop-1440-default-no-panel');
  report.checks.defaultState = await metrics();

  // 点 2026-12-28 → 面板从右侧滑出（320px 常驻样式 + 网格让位），条目 8 条按类型分组
  report.checks.click1228 = await clickDateCell('2026-12-28', 700);
  report.checks.panelOpen1228 = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-panel-open-1228');

  // 悬浮另一天（12-15）→ 日期数字轻微圆底（hover）
  const hoverCell = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="2026-12-15"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 12) };
  })()`);
  if (hoverCell) {
    await moveTo(hoverCell.x, hoverCell.y);
    await sleep(360);
    report.checks.hoverCircle = await evaluate(`(() => {
      const num = document.querySelector('[data-calendar-cell="2026-12-15"] [data-calendar-daynum]');
      if (!num) return null;
      const s = getComputedStyle(num);
      return { state: num.getAttribute('data-calendar-daynum-state'), bg: s.backgroundColor, boxShadow: s.boxShadow };
    })()`);
    await shotRecord('desktop-1440-hover-circle');
  }
  await moveAway();

  // 切换日期（面板保持展开 → 内容切换为新日期）
  report.checks.click1215empty = await clickDateCell('2026-12-15', 560);
  report.checks.after1215 = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-empty-day');

  report.checks.click1228again = await clickDateCell('2026-12-28', 560);
  report.checks.afterSwitchBack = await metrics();

  // 面板头部关闭按钮 → 面板卸载 + 选中态清除 + 月历回满宽
  report.checks.clickCloseBtn = await clickSelector('[data-calendar-detail-close]', 560);
  report.checks.afterCloseBtn = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-closed-by-button');

  // 主视图空白（星期表头）点击 → 关闭
  report.checks.click1228third = await clickDateCell('2026-12-28', 560);
  report.checks.beforeBlankClick = await metrics();
  report.checks.clickBlank = await clickSelector('[data-calendar-weekdays]', 560);
  report.checks.afterBlankClick = await metrics();

  // Esc 关闭（先点日期展开，焦点在日期按钮上 → 冒泡到日历根节点）
  report.checks.click1228fourth = await clickDateCell('2026-12-28', 560);
  report.checks.beforeEsc = await metrics();
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(460);
  report.checks.afterEsc = await metrics();
  await shotRecord('desktop-1440-closed-by-esc');

  // 无面板状态点类型图标 → 面板弹出并带类型筛选（待办 3 条）
  report.checks.clickTypeFromClosed = await clickSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 620);
  report.checks.afterTypeOpen = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-type-filter');
  report.checks.clearTypeFilter = await clickSelector('[data-calendar-detail-panel] [data-calendar-day-type-clear]', 520);
  report.checks.afterClearFilter = await metrics();

  // 点条目 → 面板二级详情（主视图仍留日历 + 返回）→ 返回列表 → 面板仍在
  report.checks.clickEntry = await clickSelector('[data-calendar-detail-panel] [data-calendar-detail-entry]', 760);
  report.checks.afterEntry = await metrics();
  await shotRecord('desktop-1440-entry-detail');
  report.checks.clickBack = await evaluate(`(async () => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return { clicked: false };
    const btn = [...panel.querySelectorAll('button')].find(b => /返回/.test(b.textContent));
    if (!btn) return { clicked: false };
    btn.click();
    await new Promise(r => setTimeout(r, 500));
    return { clicked: true, label: btn.textContent.trim() };
  })()`);
  report.checks.afterBack = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-detail-back');

  // 跨月切换：选中日在当前月（12 月）→ 点下一月 → 面板自动关闭 + 选中态清除
  report.checks.monthSwitch = await evaluate(`(async () => {
    const next = document.querySelector('[data-calendar-nav-next]');
    next?.click();
    await new Promise(r => setTimeout(r, 520));
    const afterNext = {
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      panelPresent: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      selectedCells: [...document.querySelectorAll('[data-calendar-cell][data-calendar-selected="true"]')].map(c => c.getAttribute('data-calendar-cell')),
      slotWidth: (() => { const s = document.querySelector('[data-calendar-panel-slot]'); return s ? Math.round(s.getBoundingClientRect().width) : null; })(),
    };
    const prev = document.querySelector('[data-calendar-nav-prev]');
    prev?.click();
    await new Promise(r => setTimeout(r, 520));
    const backTitle = document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null;
    return { afterNext, backTitle };
  })()`);
  await shotRecord('desktop-1440-month-switch-closed');

  // 今天按钮 → 回跳并选中今天（面板弹出，标题含日期+星期+农历+休/班信息）
  report.checks.todayBtn = await evaluate(`(async () => {
    document.querySelector('[data-calendar-today-btn]')?.click();
    await new Promise(r => setTimeout(r, 560));
    return true;
  })()`);
  report.checks.afterToday = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-today-selected');

  // 图例条 → 面板弹出并直接进入对象二级详情（主视图留在日历）→ 返回列表 → 关闭面板
  report.checks.legendEntry = await evaluate(`(async () => {
    document.querySelector('[data-calendar-detail-close]')?.click();
    await new Promise(r => setTimeout(r, 460));
    const before = { panel: Boolean(document.querySelector('[data-calendar-detail-panel]')) };
    const legendBtn = document.querySelector('[data-calendar-legend] button');
    legendBtn?.click();
    await new Promise(r => setTimeout(r, 420));
    const entry = document.querySelector('[data-calendar-legend-entry]');
    if (!entry) return { before, clicked: false };
    entry.click();
    await new Promise(r => setTimeout(r, 700));
    const panel = document.querySelector('[data-calendar-detail-panel]');
    return {
      before,
      clicked: true,
      entryId: entry.getAttribute('data-calendar-legend-entry'),
      panelOpen: Boolean(panel),
      level: panel?.getAttribute('data-calendar-detail-level') ?? null,
      day: panel?.getAttribute('data-calendar-detail-day') ?? null,
      detailTitle: panel?.querySelector('.sg-detail-panel__title')?.textContent.trim() ?? null,
      stillOnCalendar: Boolean(document.querySelector('[data-global-calendar]')?.getClientRects().length),
    };
  })()`);
  await evaluate(`(async () => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const back = panel ? [...panel.querySelectorAll('button')].find(b => /返回/.test(b.textContent)) : null;
    back?.click();
    await new Promise(r => setTimeout(r, 480));
    document.querySelector('[data-calendar-detail-close]')?.click();
    await new Promise(r => setTimeout(r, 440));
    return true;
  })()`);

  // 周视图：默认无面板 → 点周日视图事件块 → 面板弹出二级详情；Esc 返回列表，再 Esc 关闭面板
  report.checks.weekTier = await evaluate(`(async () => {
    const before = { panel: Boolean(document.querySelector('[data-calendar-detail-panel]')) };
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    tabs.find(t => t.textContent.trim() === '周')?.click();
    await new Promise(r => setTimeout(r, 560));
    return {
      before,
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      panel: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      slotWidth: (() => { const s = document.querySelector('[data-calendar-panel-slot]'); return s ? Math.round(s.getBoundingClientRect().width) : null; })(),
      weekGridPresent: Boolean(document.querySelector('[data-calendar-week-scroll]')),
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    };
  })()`);
  await moveAway();
  await shotRecord('desktop-1440-week-no-panel');
  report.checks.weekEventClick = await evaluate(`(async () => {
    const btn = document.querySelector('[data-calendar-week-scroll] button');
    if (!btn) return { clicked: false };
    btn.click();
    await new Promise(r => setTimeout(r, 700));
    const panel = document.querySelector('[data-calendar-detail-panel]');
    return {
      clicked: true,
      panelOpen: Boolean(panel),
      level: panel?.getAttribute('data-calendar-detail-level') ?? null,
      day: panel?.getAttribute('data-calendar-detail-day') ?? null,
      detailTitle: panel?.querySelector('.sg-detail-panel__title')?.textContent.trim() ?? null,
    };
  })()`);
  await shotRecord('desktop-1440-week-event-detail');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(560);
  report.checks.weekEsc1 = await evaluate(`(() => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    return { panelOpen: Boolean(panel), level: panel?.getAttribute('data-calendar-detail-level') ?? null };
  })()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(560);
  report.checks.weekEsc2 = await evaluate(`(() => ({
    panelOpen: Boolean(document.querySelector('[data-calendar-detail-panel]')),
    slotWidth: (() => { const s = document.querySelector('[data-calendar-panel-slot]'); return s ? Math.round(s.getBoundingClientRect().width) : null; })(),
    selectedCells: [...document.querySelectorAll('[data-calendar-cell][data-calendar-selected="true"]')].map(c => c.getAttribute('data-calendar-cell')),
  }))()`);
  // 回月视图
  await evaluate(`(async () => { const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')]; tabs.find(t => t.textContent.trim() === '月')?.click(); await new Promise(r => setTimeout(r, 520)); return true; })()`);

  // 键盘可达：关闭面板 → focus 12-28 日期按钮 → Enter 选中（aria-pressed=true / 面板弹出 / 圆形焦点环）
  report.checks.keyboard = await evaluate(`(async () => {
    document.querySelector('[data-calendar-detail-close]')?.click();
    await new Promise(r => setTimeout(r, 460));
    const btn = document.querySelector('[data-calendar-date="2026-12-28"]');
    if (!btn) return { ok: false };
    btn.focus();
    return { ok: true, pressedBefore: btn.getAttribute('aria-pressed') };
  })()`);
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await send('Input.dispatchKeyEvent', { type: 'char', text: '\r', key: 'Enter', code: 'Enter' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await sleep(600);
  report.checks.keyboardEnter = await evaluate(`(() => {
    const btn = document.querySelector('[data-calendar-date="2026-12-28"]');
    const num = document.querySelector('[data-calendar-cell="2026-12-28"] [data-calendar-daynum]');
    const panel = document.querySelector('[data-calendar-detail-panel]');
    return {
      pressedAfter: btn ? btn.getAttribute('aria-pressed') : null,
      focusMatchesVisible: btn ? btn.matches(':focus-visible') : null,
      daynumFocusRing: num ? getComputedStyle(num).boxShadow : null,
      panelOpen: Boolean(panel),
      panelDay: panel ? panel.getAttribute('data-calendar-detail-day') : null,
      selected: document.querySelector('[data-calendar-cell="2026-12-28"]')?.getAttribute('data-calendar-selected') ?? null,
    };
  })()`);
  await shotRecord('desktop-1440-keyboard-enter');

  // 一页不滚动 + 6 行月（2027-05，带面板）：选中态切月自动关闭 → 重开面板检查 6 行月仍一页
  report.checks.sixRowMonth = await evaluate(`(async () => {
    const next = document.querySelector('[data-calendar-nav-next]');
    for (let i = 0; i < 5; i += 1) { next?.click(); await new Promise(r => setTimeout(r, 360)); }
    const grid = document.querySelector('[data-calendar-month-grid]');
    const doc = { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight };
    const main = document.querySelector('main');
    return {
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      rows: grid?.getAttribute('data-calendar-rows') ?? null,
      cellCount: document.querySelectorAll('[data-calendar-cell]').length,
      panelPresent: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      onePage: doc.scrollH <= doc.clientH + 1,
      mainOverflowY: main ? getComputedStyle(main).overflowY : null,
    };
  })()`);
  await clickDateCell('2027-05-01', 620);
  report.checks.sixRowOpen = await metrics();
  await moveAway();
  await shotRecord('desktop-1440-6rows-2027-05');
  await evaluate(`(async () => { const prev=document.querySelector('[data-calendar-nav-prev]'); for(let i=0;i<5;i+=1){prev?.click(); await new Promise(r=>setTimeout(r,340));} document.querySelector('[data-calendar-today-btn]')?.click(); await new Promise(r=>setTimeout(r,460)); return true; })()`);

  // 深色主题：面板展开 + 圆形选中标识取色（语义 token 随主题切换）
  report.checks.darkTheme = await evaluate(`(async () => {
    document.querySelector('[data-theme-toggle-sidebar]')?.click();
    await new Promise(r => setTimeout(r, 560));
    const html = document.documentElement;
    const num = document.querySelector('[data-calendar-cell][data-calendar-selected="true"] [data-calendar-daynum]');
    const todayNum = document.querySelector('[data-calendar-cell="' + ${JSON.stringify(todayKey)} + '"] [data-calendar-daynum]');
    const panel = document.querySelector('[data-calendar-detail-panel]');
    return {
      dark: html.classList.contains('dark'),
      panelOpen: Boolean(panel),
      panelBg: panel ? getComputedStyle(panel).backgroundColor : null,
      selectedCircle: num ? { bg: getComputedStyle(num).backgroundColor, color: getComputedStyle(num).color, diameter: Math.round(num.getBoundingClientRect().width), radius: getComputedStyle(num).borderRadius } : null,
      todayCircle: todayNum ? { state: todayNum.getAttribute('data-calendar-daynum-state'), bg: getComputedStyle(todayNum).backgroundColor, color: getComputedStyle(todayNum).color } : null,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      onePage: html.scrollHeight <= innerHeight + 1,
    };
  })()`);
  await moveAway();
  await shotRecord('desktop-1440-dark-panel-open');
  await evaluate(`(() => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); return true; })()`);
  await sleep(420);

  // ══ 手机 390×844 ═════════════════════════════════════════════════
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTab = await clickMobileTab('calendar');
  await sleep(360);
  await shotRecord('mobile-390-default');
  report.checks.mobileLayout = await metrics();

  // 点 2026-12-28 → 当日清单 Sheet（既有降级），选中日期圆形标识
  report.checks.mobileTap1228 = await tapDateCell('2026-12-28', 760);
  report.checks.mobileSheet = await evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    const num = document.querySelector('[data-calendar-cell="2026-12-28"] [data-calendar-daynum]');
    return {
      open: Boolean(sheet),
      rows: sheet ? sheet.querySelectorAll('[data-calendar-day-item]').length : 0,
      titleText: sheet ? (sheet.innerText || '').split('\\n').slice(0, 3).join(' | ') : null,
      selectedCircle: num ? (() => { const s = getComputedStyle(num); const r = num.getBoundingClientRect(); return { state: num.getAttribute('data-calendar-daynum-state'), w: Math.round(r.width), h: Math.round(r.height), radius: s.borderRadius, bg: s.backgroundColor, color: s.color }; })() : null,
      panelPresent: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    };
  })()`);
  await shotRecord('mobile-390-day-sheet');
  await tapAt(195, 25, 560);
  report.checks.mobileSheetClosed = await evaluate(`(() => ({ open: Boolean(document.querySelector('[data-calendar-day-sheet]')), selectedCells: [...document.querySelectorAll('[data-calendar-cell][data-calendar-selected="true"]')].map(c => c.getAttribute('data-calendar-cell')) }))()`);

  // 今天按钮（手机）：回跳并弹出当日 Sheet
  report.checks.mobileToday = await evaluate(`(async () => {
    document.querySelector('[data-calendar-today-btn]')?.click();
    await new Promise(r => setTimeout(r, 620));
    return {
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      sheetOpen: Boolean(document.querySelector('[data-calendar-day-sheet]')),
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
    };
  })()`);
  await tapAt(195, 25, 460);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
