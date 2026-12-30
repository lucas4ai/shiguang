/**
 * Item 118 验收实测（无依赖 CDP 脚本）：日历模块按新设计规范重构后的实测证据。
 *
 * 覆盖：
 *  - PC 1440×900：左主右辅双栏（顶部工具栏 + 常驻 320px 当日详情面板）、默认选中今天、
 *    点日期立即切换面板、无对象空态、格子只放「休/班角标 + 日期数字 + 农历/节日 + 对象图标」、
 *    悬浮图标预览（item 104 能力）、点条目进面板二级详情并返回、跨月 01-01、今天、月/周切换、
 *    5 行月（12 月）与 6 行月（2026-03）都一页不滚动、深色主题；
 *  - 手机 390×844：底部 Sheet 降级 + 格子只放图标（无计数文案）+ 一页不滚动。
 *
 * 用法：
 *   pnpm build
 *   PORT=3268 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3268
 *   node scripts/verify-item118-cdp.mjs --base-url http://127.0.0.1:3268 --out docs/design/ui-item118-shots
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3268');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item118-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9700 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item118-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item118=${tag}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
  await sleep(200);
};
const moveTo = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await sleep(120);
};
const clickAt = async (x, y, wait = 420) => {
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
const hoverSelector = async (selector, wait = 420) => {
  const c = await centerOf(selector);
  if (!c) return { hovered: false };
  await moveTo(c.x, c.y);
  await sleep(wait);
  return { hovered: true, ...c };
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(360);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1436, y: 12, button: 'none', buttons: 0 });
  await sleep(260);
};
const tapAt = async (x, y, wait = 650) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(wait);
};
async function tapSelector(selector, wait = 650) {
  const c = await centerOf(selector);
  if (!c) return { tapped: false };
  await tapAt(c.x, c.y, wait);
  return { tapped: true, ...c };
}
const tapDateCell = async (key, wait = 650) => {
  const p = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="${key}"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 10), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  if (!p) return { tapped: false };
  await tapAt(p.x, p.y, wait);
  return { tapped: true, ...p };
};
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
const clickDateCell = async (key, wait = 620) => {
  const p = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="${key}"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 10), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  if (!p) return { clicked: false };
  await clickAt(p.x, p.y, wait);
  return { clicked: true, ...p };
};

const fontOf = `(el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, letterSpacing: s.letterSpacing, family: s.fontFamily.split(',')[0], numeric: s.fontVariantNumeric, color: s.color }; }`;

const layoutMetrics = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const fontOf = ${fontOf};
    const main = document.querySelector('main');
    const compact = document.querySelector('[data-calendar-compact]');
    const monthGrid = document.querySelector('[data-calendar-month-grid]');
    const cells = [...document.querySelectorAll('[data-calendar-cell]')];
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const toolbar = document.querySelector('[data-calendar-toolbar]');
    const weekdays = document.querySelector('[data-calendar-weekdays]');
    const title = document.querySelector('[data-calendar-title]');
    const count = document.querySelector('[data-calendar-count]');
    const lunar = [...document.querySelectorAll('[data-calendar-lunar-label]')];
    const dayoff = [...document.querySelectorAll('[data-calendar-dayoff]')];
    const typeGroups = [...document.querySelectorAll('[data-calendar-type-group]')];
    const overflows = [...document.querySelectorAll('[data-calendar-overflow]')];
    const cellInfo = (key) => {
      const cell = document.querySelector('[data-calendar-cell="' + key + '"]');
      if (!cell) return null;
      const label = cell.querySelector('[data-calendar-lunar-label]');
      const badge = cell.querySelector('[data-calendar-dayoff]');
      const num = cell.querySelector('.sg-calendar__daynum');
      const groupEls = [...cell.querySelectorAll('[data-calendar-type-group]')];
      const overflow = cell.querySelector('[data-calendar-overflow]');
      const groupWrap = cell.querySelector('[data-calendar-cell-groups]');
      const r = cell.getBoundingClientRect();
      let overflowX = false;
      for (const child of [...cell.children]) {
        if (child.tagName === 'BUTTON') continue;
        const cr = child.getBoundingClientRect();
        if (child.scrollWidth > child.clientWidth + 1 || cr.right > r.right + 1 || cr.left < r.left - 1) overflowX = true;
      }
      return {
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        selected: cell.getAttribute('data-calendar-selected'),
        numText: num ? num.textContent.trim() : null,
        numFont: fontOf(num),
        label: label ? label.textContent.trim() : null,
        labelFont: fontOf(label),
        tone: label ? label.getAttribute('data-calendar-primary-tone') : null,
        badge: badge ? badge.textContent.trim() : null,
        badgeFont: fontOf(badge),
        badgeRect: rect(badge),
        numRect: rect(num),
        groups: groupEls.map(el => ({
          spec: el.getAttribute('data-calendar-spec'),
          count: Number(el.getAttribute('data-calendar-group-count')),
          text: el.textContent.trim(),
          w: Math.round(el.getBoundingClientRect().width),
          title: el.getAttribute('title'),
        })),
        groupWrapText: groupWrap ? groupWrap.textContent.trim() : null,
        overflow: overflow ? { text: overflow.textContent.trim(), title: overflow.getAttribute('title'), w: Math.round(overflow.getBoundingClientRect().width) } : null,
        overflowX,
      };
    };
    const cellTextOverflow = [...document.querySelectorAll('[data-calendar-cell-groups]')].some(el => el.textContent.trim().length > 0);
    return {
      viewport: { w: innerWidth, h: innerHeight },
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth },
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY, rect: rect(main) } : null,
      compact: compact ? rect(compact) : null,
      monthGrid: monthGrid ? rect(monthGrid) : null,
      gridRows: monthGrid ? monthGrid.getAttribute('data-calendar-rows') : null,
      cellCount: cells.length,
      cellSize: cells[0] ? { w: Math.round(cells[0].getBoundingClientRect().width), h: Math.round(cells[0].getBoundingClientRect().height) } : null,
      toolbar: toolbar ? rect(toolbar) : null,
      titleText: title ? title.textContent.trim() : null,
      titleFont: fontOf(title),
      titleBox: title ? { rect: rect(title), whiteSpace: getComputedStyle(title).whiteSpace, lines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight || '1')) } : null,
      countText: count ? count.textContent.trim() : null,
      countVisible: count ? count.getClientRects().length > 0 : null,
      countFont: fontOf(count),
      weekdays: weekdays ? { rect: rect(weekdays), h: Math.round(weekdays.getBoundingClientRect().height), childFont: fontOf(weekdays.querySelector('span')), wraps: [...weekdays.querySelectorAll('span')].some(s => s.getClientRects().length > 1) } : null,
      panel: panel ? {
        rect: rect(panel),
        level: panel.getAttribute('data-calendar-detail-level'),
        day: panel.getAttribute('data-calendar-detail-day'),
        title: panel.querySelector('.sg-calendar__panel-title')?.textContent.trim() ?? null,
        titleFont: fontOf(panel.querySelector('.sg-calendar__panel-title')),
        meta: panel.querySelector('.sg-calendar__panel-meta')?.textContent.trim() ?? null,
        metaFont: fontOf(panel.querySelector('.sg-calendar__panel-meta')),
        empty: panel.querySelector('[data-calendar-detail-empty]')?.textContent.trim() ?? null,
        emptyFont: fontOf(panel.querySelector('[data-calendar-detail-empty]')),
        groups: [...panel.querySelectorAll('[data-calendar-detail-group]')].map(g => ({
          spec: g.getAttribute('data-calendar-detail-group'),
          header: g.querySelector('h4')?.textContent.replace(/\\s+/g, ' ').trim() ?? '',
          headerFont: fontOf(g.querySelector('h4')),
          entries: [...g.querySelectorAll('[data-calendar-detail-entry]')].map(e => ({
            id: e.getAttribute('data-calendar-detail-entry'),
            title: e.querySelector('.sg-calendar__entry-title')?.textContent.trim() ?? '',
            titleFont: fontOf(e.querySelector('.sg-calendar__entry-title')),
            titleClampLines: e.querySelector('.sg-calendar__entry-title') ? getComputedStyle(e.querySelector('.sg-calendar__entry-title')).webkitLineClamp : null,
            meta: e.querySelector('.sg-calendar__entry-meta')?.textContent.trim() ?? '',
            metaFont: fontOf(e.querySelector('.sg-calendar__entry-meta')),
          })),
        })),
        entryCount: panel.querySelectorAll('[data-calendar-detail-entry]').length,
        dayoff: panel.querySelector('[data-calendar-detail-header] [data-calendar-dayoff]')?.textContent.trim() ?? null,
        scroll: (() => { const l = panel.querySelector('[data-calendar-detail-list]'); return l ? { scrollH: l.scrollHeight, clientH: l.clientHeight } : null; })(),
      } : null,
      lunarCount: lunar.length,
      dayoffCount: dayoff.length,
      typeGroupCount: typeGroups.length,
      overflowCount: overflows.length,
      groupButtonsWithText: typeGroups.filter(el => el.textContent.trim().length > 0).length,
      cellGroupsHaveText: cellTextOverflow,
      selectedCells: cells.filter(c => c.getAttribute('data-calendar-selected') === 'true').map(c => c.getAttribute('data-calendar-cell')),
      dayoffSamples: dayoff.slice(0, 4).map(el => ({ cell: el.closest('[data-calendar-cell]')?.getAttribute('data-calendar-cell'), badge: el.textContent.trim() })),
      cells: {
        '2026-12-22': cellInfo('2026-12-22'),
        '2026-12-30': cellInfo('2026-12-30'),
        '2026-12-28': cellInfo('2026-12-28'),
        '2027-01-01': cellInfo('2027-01-01'),
      },
    };
  })()`);

const panelSummary = () =>
  evaluate(`(() => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return null;
    return {
      level: panel.getAttribute('data-calendar-detail-level'),
      day: panel.getAttribute('data-calendar-detail-day'),
      object: panel.getAttribute('data-calendar-detail-object'),
      title: panel.querySelector('.sg-calendar__panel-title')?.textContent.trim() ?? null,
      meta: panel.querySelector('.sg-calendar__panel-meta')?.textContent.trim() ?? null,
      dayoff: panel.querySelector('[data-calendar-detail-header] [data-calendar-dayoff]')?.textContent.trim() ?? null,
      empty: panel.querySelector('[data-calendar-detail-empty]')?.textContent.trim() ?? null,
      filter: panel.querySelector('[data-calendar-day-type-panel]')?.getAttribute('data-calendar-day-type-panel') ?? null,
      entryCount: panel.querySelectorAll('[data-calendar-detail-entry]').length,
      groupSpecs: [...panel.querySelectorAll('[data-calendar-detail-group]')].map(g => g.getAttribute('data-calendar-detail-group')),
      firstEntries: [...panel.querySelectorAll('[data-calendar-detail-entry]')].slice(0, 4).map(e => e.querySelector('.sg-calendar__entry-title')?.textContent.trim() ?? ''),
      backLabel: [...panel.querySelectorAll('button')].map(b => b.textContent.trim()).find(t => t.startsWith('返回')) ?? null,
      detailTitle: panel.querySelector('.sg-detail-panel__title')?.textContent.trim() ?? null,
      stillOnCalendar: Boolean(document.querySelector('[data-global-calendar]')?.getClientRects().length),
    };
  })()`);

const popoverMetrics = () =>
  evaluate(`(() => {
    const pop = document.querySelector('[data-calendar-cell-popover]');
    if (!pop) return { open: false };
    const rows = [...pop.querySelectorAll('[data-calendar-cell-entry]')];
    return {
      open: true,
      popover: pop.getAttribute('data-calendar-cell-popover'),
      entries: rows.length,
      titles: rows.map(r => r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 32)),
    };
  })()`);

const sheetMetrics = () =>
  evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    if (!sheet) return { open: false };
    const rows = [...sheet.querySelectorAll('[data-calendar-day-item]')];
    const typeHeader = sheet.querySelector('[data-calendar-day-type-header]');
    const clearBtn = sheet.querySelector('[data-calendar-day-type-clear]');
    return {
      open: true,
      typePanel: sheet.querySelector('[data-calendar-day-type-panel]')?.getAttribute('data-calendar-day-type-panel') || null,
      typeHeaderText: typeHeader ? typeHeader.textContent.replace(/\\s+/g, ' ').trim() : null,
      hasClearAll: Boolean(clearBtn),
      titleText: (sheet.innerText || '').split('\\n').slice(0, 3).join(' | '),
      rows: rows.length,
      rowTitles: rows.map(r => r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 30)),
    };
  })()`);

async function main() {
  // 隔离数据目录里补两条「今天」的对象，保证「默认选中今天 → 面板 / 手机当日议程有数据」可重复验收。
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const apiHeaders = { 'Content-Type': 'application/json', Origin: baseUrl };
  const ensureTodaySeed = async () => {
    const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
    const ids = new Set(existing.map((o) => o.object_id));
    const seeds = [
      {
        object_id: 'item118_today_todo',
        spec_urn: 'urn:shiguang:object:todo:1',
        schema_version: '1.0.0',
        raw_entry_ids: [],
        tags: [],
        privacy: { local_only: false, allow_vector: true },
        payload: {
          title: '日历新规范验收：右侧当日面板复核',
          status: 'in_progress',
          priority: 'high',
          due_at: `${todayKey}T10:00:00`,
        },
        field_locks: {},
        version_hlc: '10000000118118-00001-item118',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
      {
        object_id: 'item118_today_event',
        spec_urn: 'urn:shiguang:object:event:1',
        schema_version: '1.0.0',
        raw_entry_ids: [],
        tags: [],
        privacy: { local_only: false, allow_vector: true },
        payload: {
          title: '日历双栏走查',
          start_at: `${todayKey}T15:00:00`,
          end_at: `${todayKey}T16:00:00`,
          all_day: false,
          status: 'scheduled',
          location: '会议室 B',
        },
        field_locks: {},
        version_hlc: '10000000118119-00001-item118',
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
    return todayKey;
  };
  const todayKeyIso = await ensureTodaySeed();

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

  const report = { at: new Date().toISOString(), baseUrl, todayKey: todayKeyIso, shots: [], checks: {} };
  const shotRecord = async (name, clip) => {
    await shot(name, clip);
    report.shots.push(name);
  };

  // ══ PC 1440×900 ═══════════════════════════════════════════════════
  await setViewport(1440, 900, false);
  await load('desktop');
  await hoverSidebar();
  report.checks.navToCalendar = await clickTabOnNav('日历');
  await moveAway();
  await sleep(300);
  await shotRecord('desktop-1440-calendar');
  report.checks.desktopLayout = await layoutMetrics();

  // 点 12-28 → 面板立即切换为该日全部对象（8 条，按类型分组）
  report.checks.click1228 = await clickDateCell('2026-12-28', 620);
  report.checks.after1228 = await panelSummary();
  await moveAway();
  await shotRecord('desktop-1440-day-switch');

  // 点无对象日期 12-15 → 空状态（13/400）
  report.checks.click1215 = await clickDateCell('2026-12-15', 560);
  report.checks.after1215 = await panelSummary();
  report.checks.emptyFont = await evaluate(`(() => { const el = document.querySelector('[data-calendar-detail-empty]'); if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, text: el.textContent.trim() }; })()`);
  await moveAway();
  await shotRecord('desktop-1440-empty-day');

  // 回 12-28；悬浮类型图标（待办 3 条）→ 预览该类型当日全部条目（item 104 能力）
  report.checks.back1228 = await clickDateCell('2026-12-28', 560);
  report.checks.hoverTodo = await hoverSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 520);
  report.checks.popover = await popoverMetrics();
  await shotRecord('desktop-1440-hover-preview');
  await moveAway();
  await sleep(260);
  report.checks.popoverClosed = await popoverMetrics();

  // 点类型图标 → 面板按类型筛选（待办 3 条）+「当日全部」回退
  report.checks.clickTypeTodo = await clickSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 560);
  report.checks.typeFilterPanel = await panelSummary();
  await shotRecord('desktop-1440-type-filter');
  report.checks.clearTypeFilter = await clickSelector('[data-calendar-detail-panel] [data-calendar-day-type-clear]', 520);
  report.checks.afterClearFilter = await panelSummary();

  // 点条目 → 面板内二级详情（主视图仍留日历 + 返回按钮）→ 返回列表
  report.checks.clickEntry = await clickSelector('[data-calendar-detail-panel] [data-calendar-detail-entry]', 760);
  report.checks.afterEntry = await panelSummary();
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
  report.checks.afterBack = await panelSummary();
  await shotRecord('desktop-1440-detail-back');

  // 跨月 01-01（元旦 + 休 角标/面板标识）
  report.checks.click0101 = await clickDateCell('2027-01-01', 600);
  report.checks.after0101 = await panelSummary();
  await shotRecord('desktop-1440-cross-month-0101');

  // 上一月 / 下一月 / 今天（选中日回落规则 + 今天回跳）
  report.checks.monthNav = await evaluate(`(async () => {
    const titleOf = () => document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null;
    const prev = document.querySelector('[data-calendar-nav-prev]');
    prev?.click();
    await new Promise(r => setTimeout(r, 420));
    const prevTitle = titleOf();
    const afterPrev = document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-day');
    document.querySelector('[data-calendar-nav-next]')?.click();
    await new Promise(r => setTimeout(r, 420));
    const backTitle = titleOf();
    document.querySelector('[data-calendar-today-btn]')?.click();
    await new Promise(r => setTimeout(r, 420));
    return {
      prevTitle,
      afterPrevDay: afterPrev,
      backTitle,
      todayTitle: titleOf(),
      todaySelected: document.querySelector('[data-calendar-cell][data-calendar-selected="true"]')?.getAttribute('data-calendar-cell') ?? null,
      todayPanelDay: document.querySelector('[data-calendar-detail-panel]')?.getAttribute('data-calendar-detail-day') ?? null,
      todayEntries: document.querySelectorAll('[data-calendar-detail-panel] [data-calendar-detail-entry]').length,
    };
  })()`);

  // 周视图：工具栏标题切周 + 周网格自带导航隐藏 + 面板仍常驻；返回月视图
  report.checks.weekTier = await evaluate(`(async () => {
    const tabs = [...document.querySelectorAll('[data-calendar-tier] [role=tab]')];
    const week = tabs.find(t => t.textContent.trim() === '周');
    week?.click();
    await new Promise(r => setTimeout(r, 560));
    return {
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      panelVisible: Boolean(document.querySelector('[data-calendar-detail-panel]')?.getClientRects().length),
      weekHeaderHidden: ![...document.querySelectorAll('[aria-label="日程周视图"] button')].some(b => b.getAttribute('aria-label') === '上一周'),
      weekGridPresent: Boolean(document.querySelector('[data-calendar-week-scroll]')),
      navLabelPrev: document.querySelector('[data-calendar-nav-prev]')?.getAttribute('aria-label') ?? null,
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    };
  })()`);
  await moveAway();
  await shotRecord('desktop-1440-week');
  report.checks.weekLayout = await layoutMetrics();
  await evaluate(`(async () => { const tabs=[...document.querySelectorAll('[data-calendar-tier] [role=tab]')]; tabs.find(t=>t.textContent.trim()==='月')?.click(); await new Promise(r=>setTimeout(r,500)); return true; })()`);

  // 6 行月（2027-05）：从 12 月连点下一月 5 次（12→1→2→3→4→5）
  report.checks.sixRowMonth = await evaluate(`(async () => {
    const next = document.querySelector('[data-calendar-nav-next]');
    for (let i = 0; i < 5; i += 1) { next?.click(); await new Promise(r => setTimeout(r, 340)); }
    const grid = document.querySelector('[data-calendar-month-grid]');
    const main = document.querySelector('main');
    const cells = [...document.querySelectorAll('[data-calendar-cell]')];
    return {
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      rows: grid?.getAttribute('data-calendar-rows') ?? null,
      cellCount: cells.length,
      gridRect: grid ? (() => { const r = grid.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; })() : null,
      panelRect: (() => { const p = document.querySelector('[data-calendar-detail-panel]'); if (!p) return null; const r = p.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; })(),
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight },
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY } : null,
    };
  })()`);
  await moveAway();
  await shotRecord('desktop-1440-6rows-2027-05');
  // 回 12 月
  await evaluate(`(async () => { const prev=document.querySelector('[data-calendar-nav-prev]'); for(let i=0;i<5;i+=1){prev?.click(); await new Promise(r=>setTimeout(r,330));} document.querySelector('[data-calendar-today-btn]')?.click(); await new Promise(r=>setTimeout(r,420)); return true; })()`);
  report.checks.backToDec = await evaluate(`(() => ({ title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null, rows: document.querySelector('[data-calendar-month-grid]')?.getAttribute('data-calendar-rows') ?? null }))()`);

  // 深色主题（切换后仍一页不滚动 + 面板/格子对比度正常渲染）
  report.checks.darkTheme = await evaluate(`(async () => {
    const toggle = document.querySelector('[data-theme-toggle-sidebar]');
    toggle?.click();
    await new Promise(r => setTimeout(r, 500));
    const html = document.documentElement;
    const panel = document.querySelector('[data-calendar-detail-panel]');
    return {
      dark: html.classList.contains('dark'),
      panelVisible: Boolean(panel?.getClientRects().length),
      panelBg: panel ? getComputedStyle(panel).backgroundColor : null,
      cellBg: (() => { const c = document.querySelector('[data-calendar-cell][data-calendar-selected="true"]'); return c ? getComputedStyle(c).backgroundColor : null; })(),
      onePage: html.scrollHeight <= innerHeight + 1,
      bg: getComputedStyle(document.body).backgroundColor,
    };
  })()`);
  await moveAway();
  await shotRecord('desktop-1440-dark');
  // 切回浅色，避免深色状态残留影响后续
  await evaluate(`(() => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); return true; })()`);
  await sleep(400);

  // 面板内二级详情（12-29 无对象 → 不适用）；改用 12-30 今天：点条目 → 详情 → 返回，验证 5 行月 + 面板列表内部滚动不撑破页面
  report.checks.todayPanelList = await evaluate(`(() => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const list = panel?.querySelector('[data-calendar-detail-list]');
    return list ? { scrollH: list.scrollHeight, clientH: list.clientHeight, panelH: Math.round(panel.getBoundingClientRect().height), panelBottom: Math.round(panel.getBoundingClientRect().bottom), viewportH: innerHeight } : null;
  })()`);

  // ══ 手机 390×844 ═════════════════════════════════════════════════
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTab = await clickMobileTab('calendar');
  await sleep(320);
  await shotRecord('mobile-390-calendar');
  report.checks.mobileLayout = await layoutMetrics();

  // 紧凑月历 2× 放大截图（12-22 冬至 / 12-25 圣诞 / 01-01 元旦休 / 12-28 类型图标）
  const gridRect = await evaluate(`(() => {
    const el = document.querySelector('[data-calendar-compact]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) };
  })()`);
  if (gridRect) await shotRecord('mobile-390-calendar-grid-zoom', { ...gridRect, scale: 2 });

  // 点 12-28 日期 → 当日清单 Sheet（8 条）
  report.checks.mobileTap1228 = await tapDateCell('2026-12-28', 700);
  report.checks.mobileSheet1228 = await sheetMetrics();
  await shotRecord('mobile-390-day-sheet');
  // 点遮罩关闭
  await tapAt(195, 25, 550);
  report.checks.mobileSheetClosed = await sheetMetrics();

  // 点 12-28 类型图标（待办 3 条）→ 该类型条目 Sheet（移动端仍保留类型筛选）
  report.checks.mobileTapTypeTodo = await tapSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 700);
  report.checks.mobileTypeSheet = await sheetMetrics();
  await shotRecord('mobile-390-type-sheet-todo');
  report.checks.mobileClearSpec = await tapSelector('[data-calendar-day-type-clear]', 700);
  report.checks.mobileTypeSheetAll = await sheetMetrics();
  await tapAt(195, 25, 500);

  // 今天按钮 + 上一月/下一月（手机仍一页）
  report.checks.mobileTodayAndShift = await evaluate(`(async () => {
    const today = document.querySelector('[data-calendar-today-btn]');
    today?.click();
    await new Promise(r => setTimeout(r, 500));
    const afterToday = {
      title: document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null,
      agendaRows: document.querySelectorAll('[data-calendar-mobile-agenda] [data-calendar-day-item]').length,
    };
    const prev = document.querySelector('[data-calendar-nav-prev]');
    prev?.click();
    await new Promise(r => setTimeout(r, 420));
    const prevTitle = document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null;
    document.querySelector('[data-calendar-nav-next]')?.click();
    await new Promise(r => setTimeout(r, 420));
    const backTitle = document.querySelector('[data-calendar-title]')?.textContent.trim() ?? null;
    return {
      afterToday,
      prevTitle,
      backTitle,
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth },
    };
  })()`);
  report.checks.mobileLayoutAfter = await layoutMetrics();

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
