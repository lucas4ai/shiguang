/**
 * Item 104 日历视图重做实测（无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据副本> node server.js
 *   node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3241
 *   node scripts/verify-item104-cdp.mjs --base-url http://127.0.0.1:3241 \
 *        --out docs/design/ui-item104-shots
 *
 * 输出：PC 1440×900 月历整页 / 悬浮预览 / 侧边栏一级 / 侧边栏二级 / 返回一级 / 关闭
 *       + 手机 390×844 紧凑月历 + 当日议程 Sheet 截图 + metrics.json。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3241');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item104-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item104-cdp-${Date.now()}`);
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
    } catch { /* retry */ }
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
  await sleep(300);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item104=${tag}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 60, button: 'none', buttons: 0 });
  await sleep(260);
};
const moveTo = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await sleep(400);
};
async function clickTab(label) {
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
    await new Promise(r => setTimeout(r, 600));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
const openCalendarDesktop = async () => {
  await hoverSidebar();
  return clickTab('日历');
};
const rectOf = (selector) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) };
})()`);

const layoutMetrics = () => evaluate(`(() => {
  const main = document.querySelector('main');
  const grid = document.querySelector('[data-calendar-month-grid]');
  const cells = [...document.querySelectorAll('[data-calendar-cell]')];
  const rows = {};
  for (const c of cells) {
    const r = c.getBoundingClientRect();
    rows[Math.round(r.top)] = Math.round(r.height);
  }
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
  const lastCell = cells[cells.length - 1];
  const lunar = [...document.querySelectorAll('[data-calendar-lunar-label]')];
  const groups = [...document.querySelectorAll('[data-calendar-type-group]')];
  const overflows = [...document.querySelectorAll('[data-calendar-overflow]')];
  const dayoff = [...document.querySelectorAll('[data-calendar-dayoff]')];
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight },
    mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY, rect: rect(main) } : null,
    root: rect(document.querySelector('[data-global-calendar]')),
    stage: rect(document.querySelector('[data-calendar-stage]')),
    grid: rect(grid),
    gridStyle: grid ? { flex: getComputedStyle(grid).flex, minHeight: getComputedStyle(grid).minHeight, rows: getComputedStyle(grid).gridTemplateRows } : null,
    cellCount: cells.length,
    rowHeights: rows,
    lastCellBottom: lastCell ? Math.round(lastCell.getBoundingClientRect().bottom) : null,
    lunarLabelCount: lunar.length,
    lunarSamples: lunar.slice(0, 4).map((el) => ({ date: el.getAttribute('data-calendar-lunar-label'), text: el.textContent.trim(), tone: el.getAttribute('data-calendar-primary-tone') })),
    dayoffSamples: dayoff.slice(0, 4).map((el) => ({ date: el.closest('[data-calendar-cell]')?.getAttribute('data-calendar-cell'), badge: el.textContent.trim() })),
    typeGroupCount: groups.length,
    groupSamples: groups.slice(0, 6).map((el) => ({ key: el.getAttribute('data-calendar-type-group'), count: el.getAttribute('data-calendar-group-count'), text: el.textContent.trim() })),
    overflowCount: overflows.length,
    overflowSamples: overflows.slice(0, 3).map((el) => ({ day: el.getAttribute('data-calendar-overflow'), text: el.textContent.trim() })),
  };
})()`);

async function main() {
  const wsUrl = await waitForDevtools();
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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {} };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  await openCalendarDesktop();
  await moveAway();
  await shot('desktop-1440-calendar-month');
  report.shots.push('desktop-1440-calendar-month');
  report.checks.layout = await layoutMetrics();

  // 悬浮预览：12-28 待办类型图标（3 条）
  const group = await evaluate(`(() => {
    const el = document.querySelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
  report.checks.hoverTarget = group;
  if (group) {
    await moveTo(group.x, group.y);
    await evaluate(`(async () => { await new Promise(r => setTimeout(r, 500)); return true; })()`);
    report.checks.hover = await evaluate(`(() => {
      const panel = document.querySelector('[data-calendar-cell-popover^="2026-12-28::urn:shiguang:object:todo"]');
      if (!panel) return { found: false };
      const p = panel.getBoundingClientRect();
      const target = document.querySelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]');
      const t = target?.getBoundingClientRect();
      return {
        found: true,
        visible: p.width > 0 && p.height > 0,
        rect: { x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.width), h: Math.round(p.height) },
        targetRect: t ? { x: Math.round(t.x), y: Math.round(t.y), w: Math.round(t.width), h: Math.round(t.height) } : null,
        coversTarget: Boolean(t && p.left < t.right && p.right > t.left && p.top < t.bottom && p.bottom > t.top),
        entries: panel.querySelectorAll('[data-calendar-cell-entry]').length,
        entryTitles: [...panel.querySelectorAll('[data-calendar-cell-entry]')].map(e => e.textContent.trim().slice(0, 40)),
      };
    })()`);
    await shot('desktop-1440-calendar-hover-preview');
    report.shots.push('desktop-1440-calendar-hover-preview');
  }

  // 悬浮溢出 +n（12-28 9 个类型 → 4 图标 +5）
  const overflow = await evaluate(`(() => {
    const el = document.querySelector('[data-calendar-overflow="2026-12-28"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: el.textContent.trim() };
  })()`);
  report.checks.overflowHoverTarget = overflow;
  if (overflow) {
    await moveTo(overflow.x, overflow.y);
    await evaluate(`(async () => { await new Promise(r => setTimeout(r, 500)); return true; })()`);
    report.checks.overflowHover = await evaluate(`(() => {
      const panel = document.querySelector('[data-calendar-cell-popover="2026-12-28::all"]');
      if (!panel) return { found: false };
      return { found: true, entries: panel.querySelectorAll('[data-calendar-cell-entry]').length };
    })()`);
  }

  // 点击待办类型图标 → 右侧侧边栏一级（当天该类型全部条目）
  await evaluate(`(() => {
    const el = document.querySelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]');
    el?.click();
    return Boolean(el);
  })()`);
  await sleep(500);
  await moveAway();
  await shot('desktop-1440-calendar-sidebar-list');
  report.shots.push('desktop-1440-calendar-sidebar-list');
  report.checks.sidebarList = await evaluate(`(() => {
    const aside = document.querySelector('[data-calendar-sidebar]');
    if (!aside) return { found: false };
    const r = aside.getBoundingClientRect();
    const cal = document.querySelector('[data-calendar-month-grid]')?.getBoundingClientRect();
    const cells = [...document.querySelectorAll('[data-calendar-cell]')];
    const firstCell = cells[0]?.getBoundingClientRect();
    const activeTab = document.querySelector('[role=tab][aria-selected=true]')?.textContent.trim() ?? '';
    return {
      found: true,
      level: aside.getAttribute('data-calendar-sidebar-level'),
      width: Math.round(r.width),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) },
      calendarRight: cal ? Math.round(cal.right) : null,
      overlapsCalendar: cal ? Math.round(r.left) < Math.round(cal.right) : null,
      firstCellWidth: firstCell ? Math.round(firstCell.width) : null,
      title: aside.querySelector('h3')?.textContent.trim() ?? '',
      subtitle: aside.querySelector('p')?.textContent.trim() ?? '',
      entries: [...aside.querySelectorAll('[data-calendar-sidebar-entry]')].map(el => el.textContent.replace(/\\s+/g, ' ').trim().slice(0, 50)),
      hasClose: Boolean(aside.querySelector('[data-calendar-sidebar-close]')),
      stillOnCalendarView: Boolean(document.querySelector('[data-global-calendar]')) && document.querySelector('[data-global-calendar]').getClientRects().length > 0,
      activeNavTab: activeTab,
    };
  })()`);

  // 点击条目 → 侧边栏二级详情（复用现有详情组件；主视图仍停留在日历）
  await evaluate(`(() => {
    const el = document.querySelector('[data-calendar-sidebar-entry]');
    el?.click();
    return Boolean(el);
  })()`);
  await sleep(650);
  await shot('desktop-1440-calendar-sidebar-detail');
  report.shots.push('desktop-1440-calendar-sidebar-detail');
  report.checks.sidebarDetail = await evaluate(`(() => {
    const aside = document.querySelector('[data-calendar-sidebar]');
    if (!aside) return { found: false };
    const r = aside.getBoundingClientRect();
    const back = aside.querySelector('[data-detail-scaffold-header] button');
    const cal = document.querySelector('[data-calendar-month-grid]')?.getBoundingClientRect();
    return {
      found: true,
      level: aside.getAttribute('data-calendar-sidebar-level'),
      object: aside.getAttribute('data-calendar-sidebar-object'),
      width: Math.round(r.width),
      calendarRight: cal ? Math.round(cal.right) : null,
      overlapsCalendar: cal ? Math.round(r.left) < Math.round(cal.right) : null,
      backText: back?.textContent.replace(/\\s+/g, ' ').trim() ?? '',
      backIcon: back?.querySelector('svg')?.className?.baseVal ?? '',
      hasDetailScaffold: Boolean(aside.querySelector('[data-object-frame]')),
      hasDetailContent: Boolean(aside.querySelector('[data-detail-content-card]')),
      stickyFooter: Boolean(aside.querySelector('[data-detail-sticky-footer]')),
      stillOnCalendarView: Boolean(document.querySelector('[data-global-calendar]')) && document.querySelector('[data-global-calendar]').getClientRects().length > 0,
      hasDrawerOverlay: Boolean(document.querySelector('.fixed.inset-0.z-\\\\[45\\\\]')),
    };
  })()`);

  // 返回一级
  await evaluate(`(() => {
    const back = document.querySelector('[data-calendar-sidebar] [data-detail-scaffold-header] button');
    back?.click();
    return Boolean(back);
  })()`);
  await sleep(450);
  report.checks.backToList = await evaluate(`(() => {
    const aside = document.querySelector('[data-calendar-sidebar]');
    if (!aside) return { found: false };
    return {
      found: true,
      level: aside.getAttribute('data-calendar-sidebar-level'),
      entries: aside.querySelectorAll('[data-calendar-sidebar-entry]').length,
      title: aside.querySelector('h3')?.textContent.trim() ?? '',
    };
  })()`);
  await shot('desktop-1440-calendar-sidebar-back-list');
  report.shots.push('desktop-1440-calendar-sidebar-back-list');

  // 关闭侧边栏
  await evaluate(`(() => {
    const btn = document.querySelector('[data-calendar-sidebar-close]');
    btn?.click();
    return Boolean(btn);
  })()`);
  await sleep(400);
  report.checks.sidebarClosed = await evaluate(`(() => ({
    sidebarGone: !document.querySelector('[data-calendar-sidebar]'),
    gridWidth: Math.round(document.querySelector('[data-calendar-month-grid]')?.getBoundingClientRect().width ?? 0),
  }))()`);

  // 浏览器周视图在桌面端不被裁切（内部滚动）
  await evaluate(`(() => {
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    tabs.find(t => t.textContent.trim() === '周')?.click();
    return true;
  })()`);
  await sleep(500);
  report.checks.weekTier = await evaluate(`(() => {
    const scroll = document.querySelector('[data-calendar-week-scroll]');
    return {
      found: Boolean(scroll),
      scrollable: scroll ? scroll.scrollHeight > scroll.clientHeight : false,
      overflowY: scroll ? getComputedStyle(scroll).overflowY : null,
    };
  })()`);
  await evaluate(`(() => {
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    tabs.find(t => t.textContent.trim() === '月')?.click();
    return true;
  })()`);
  await sleep(400);

  // ── 手机 390×844 ────────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await clickMobileTab('calendar');
  await moveAway();
  await shot('mobile-390-calendar');
  report.shots.push('mobile-390-calendar');
  report.checks.mobile = await evaluate(`(() => {
    const agenda = document.querySelector('[data-calendar-mobile-agenda]');
    const compact = document.querySelector('[data-calendar-compact]');
    const cell = compact?.querySelector('[data-calendar-cell]');
    const circle = compact?.querySelector('[data-calendar-date]');
    return {
      compactCalendar: Boolean(compact),
      cellHeight: cell ? Math.round(cell.getBoundingClientRect().height) : null,
      circleSize: circle ? Math.round(circle.getBoundingClientRect().width) : null,
      agendaFound: Boolean(agenda),
      agendaRows: agenda ? agenda.querySelectorAll('[data-calendar-day-item]').length : 0,
      sidebarPresent: Boolean(document.querySelector('[data-calendar-sidebar]')),
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  })()`);

  // 点日期 → 仍走底部 MobileSheet（Item 89 v3/v4 行为不变）
  await evaluate(`(async () => {
    const cell = document.querySelector('[data-calendar-date="2026-12-28"]');
    cell?.click();
    await new Promise(r => setTimeout(r, 550));
    return Boolean(cell);
  })()`);
  await shot('mobile-390-calendar-day-sheet');
  report.shots.push('mobile-390-calendar-day-sheet');
  report.checks.mobileSheet = await evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    return {
      found: Boolean(sheet),
      rows: sheet ? sheet.querySelectorAll('[data-calendar-day-item]').length : 0,
      sidebarPresent: Boolean(document.querySelector('[data-calendar-sidebar]')),
    };
  })()`);
  await evaluate(`(() => {
    const btn = [...document.querySelectorAll('[data-calendar-day-sheet] button')].find(b => b.textContent.trim() === '关闭');
    btn?.click();
    return Boolean(btn);
  })()`);
  await sleep(400);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

try {
  await main();
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { chrome.kill(); } catch { /* ignore */ }
}
