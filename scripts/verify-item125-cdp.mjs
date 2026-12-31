/**
 * Item 125 验收实测（无依赖 CDP 脚本）：日历打磨 —— 去右上图例、留白与边界、
 * **面板展开让位收缩（Owner 验收方案 A · 7 列全可见零遮挡）**、矮/窄视口不重叠、数字加大（design.md §10.10）。
 *
 * 覆盖：
 *  - 图例移除：工具栏右上角 `[data-calendar-legend]` 不存在，右侧只留统计计数（12/400 tabular）；
 *  - 留白与边界：月历边界卡片（data-calendar-surface：hairline + surface + 12px 内边距）、
 *    格子内边距（.sg-calendar__cell 6/4px）、格子间距 4px、工具栏↔网格 12px、网格↔面板 12px；
 *  - 面板展开**让位收缩**（Owner 验收方案 A）：展开时槽位让位 320px + 12px 间距 → monthGrid 等比收缩
 *    （1440×900：1254×752 → 922×752，单元格 175.7 → 128.3 宽、行高不变），7 列全部可见、零遮挡
 *    （panelOverlapCells=0）、无横向滚动、不换行、被选日期始终可见；关闭后网格恢复原宽；
 *    窄格（可用内容宽度 < 72px）角标进文档流 + 隐藏农历 + 图标按宽度收纳（不换行 / 不裁切）；
 *  - 矮/窄视口不重叠：1440×900 / 1440×700 / 1280×720 / 1024×640 / 768×800 全格扫描——
 *    日期数字 / 农历 / 休班角标 / 类型图标两两 overlapPx=0，且均不被裁剪（contained）、一页不滚动、无横向溢出；
 *    6 行月（2027-05）在 1440×700 与 1024×640 同样扫描；
 *  - 数字档位：日期数字 18/600、农历 12/400、星期表头 12/600、休/班 12/600、面板标题 16/600、
 *    分组标题 12/600、对象标题 14/500、元数据 12/400、空态 14/400、计数 12/400；
 *  - 浅/深主题 + 手机 390×844（默认 / 当日 Sheet / 深色）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3272 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3272
 *   node scripts/verify-item125-cdp.mjs --base-url http://127.0.0.1:3272 --out docs/design/ui-item125-shots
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3272');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item125-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9900 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item125-cdp-${Date.now()}`);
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
  await sleep(360);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item125=${tag}` });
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
const dismissToasts = async () => {
  for (let i = 0; i < 3; i += 1) {
    const n = await evaluate(`(() => { const list = [...document.querySelectorAll('[data-toast-dismiss]')]; list.forEach(b => b.click()); return list.length; })()`);
    if (!n) break;
    await sleep(180);
  }
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1272, y: 4, button: 'none', buttons: 0 });
  await sleep(240);
};
const tapAt = async (x, y, wait = 650) => {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(wait);
};
async function clickDateCell(key, wait = 560) {
  const p = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-month-grid] [data-calendar-cell="${key}"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 14), w: Math.round(r.width), h: Math.round(r.height) };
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
const goMonth = async (year, month) =>
  evaluate(`(async () => {
    const title = document.querySelector('[data-calendar-title]');
    if (!title) return null;
    const parse = () => {
      const m = (title.textContent || '').match(/(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月/);
      return m ? { y: Number(m[1]), m: Number(m[2]) } : null;
    };
    let guard = 0;
    while (guard < 36) {
      const cur = parse();
      if (!cur) break;
      const curIdx = cur.y * 12 + cur.m;
      const wantIdx = ${year} * 12 + ${month};
      if (curIdx === wantIdx) break;
      document.querySelector(curIdx < wantIdx ? '[data-calendar-nav-next]' : '[data-calendar-nav-prev]')?.click();
      await new Promise(r => setTimeout(r, 320));
      guard += 1;
    }
    return title.textContent.trim();
  })()`);

const metrics = () =>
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
    const surface = document.querySelector('[data-calendar-surface]');
    const monthGrid = document.querySelector('[data-calendar-month-grid]');
    const cells = [...document.querySelectorAll('[data-calendar-month-grid] [data-calendar-cell], [data-calendar-compact] [data-calendar-cell]')];
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const slot = document.querySelector('[data-calendar-panel-slot]');
    const toolbar = document.querySelector('[data-calendar-toolbar]');
    const count = document.querySelector('[data-calendar-count]');
    const toolbarLegend = document.querySelector('[data-calendar-legend]');
    const stageRect = raw(stage);
    const mainRect = raw(mainEl);

    // 全格重叠 / 裁剪扫描：日期数字 vs 农历 vs 图标组 vs 休班角标 两两 overlapPx；
    // 每个可见块都必须完整落在格内（裁切 = 溢出格边界 > 0.5px）。
    let maxOverlap = 0;
    let overlapPairs = [];
    let clipped = 0;
    let clippedDetail = [];
    let lunarHidden = 0;
    let iconsHidden = 0;
    let cellCount = 0;
    let worstCell = null;
    for (const cell of cells) {
      cellCount += 1;
      const cr = cell.getBoundingClientRect();
      const parts = [];
      const num = cell.querySelector('[data-calendar-daynum]');
      if (num) parts.push({ name: 'daynum', el: num });
      const lunar = cell.querySelector('[data-calendar-lunar-label]');
      if (lunar && getComputedStyle(lunar).display !== 'none' && lunar.getBoundingClientRect().height > 0) {
        parts.push({ name: 'lunar', el: lunar });
      } else if (lunar) lunarHidden += 1;
      const badge = cell.querySelector('[data-calendar-dayoff]');
      if (badge) parts.push({ name: 'dayoff', el: badge });
      const iconRow = cell.querySelector('[data-calendar-cell-icons]');
      if (iconRow) {
        if (getComputedStyle(iconRow).display === 'none') iconsHidden += 1;
        const buttons = [...iconRow.querySelectorAll('[data-calendar-type-group], [data-calendar-overflow]')];
        buttons.forEach((b, i) => parts.push({ name: 'icon' + i, el: b }));
      }
      for (let i = 0; i < parts.length; i += 1) {
        for (let j = i + 1; j < parts.length; j += 1) {
          const n1 = parts[i].name.startsWith('icon') ? 'icons' : parts[i].name;
          const n2 = parts[j].name.startsWith('icon') ? 'icons' : parts[j].name;
          if (n1 === 'icons' && n2 === 'icons') continue;
          const o = overlap(raw(parts[i].el), raw(parts[j].el));
          if (o > maxOverlap) {
            maxOverlap = o;
            worstCell = cell.getAttribute('data-calendar-cell');
          }
          if (o > 0.5) overlapPairs.push({ cell: cell.getAttribute('data-calendar-cell'), a: n1, b: n2, px: o });
        }
      }
      for (const part of parts) {
        const pr = raw(part.el);
        const out = Math.max(
          cr.left - pr.left,
          pr.right - cr.right,
          cr.top - pr.top,
          pr.bottom - cr.bottom
        );
        if (out > 0.6) {
          clipped += 1;
          if (clippedDetail.length < 6) clippedDetail.push({ cell: cell.getAttribute('data-calendar-cell'), part: part.name, out: Math.round(out * 10) / 10 });
        }
      }
    }

    // Item 125 方案 A：7 列全可见 / 零遮挡断言（面板展开让位收缩后）
    const panelRect = raw(panel);
    const gridCells = [...document.querySelectorAll('[data-calendar-month-grid] [data-calendar-cell], [data-calendar-compact] [data-calendar-cell]')];
    const columnCenters = new Set();
    let cellsOutOfStage = 0;
    let cellsCoveredByPanel = 0;
    let cellsVisible = 0;
    for (const c of gridCells) {
      const r = c.getBoundingClientRect();
      const insideStage = r.left >= stageRect.left - 0.6 && r.right <= stageRect.right + 0.6 && r.top >= stageRect.top - 0.6 && r.bottom <= stageRect.bottom + 0.6;
      if (!insideStage) cellsOutOfStage += 1;
      const covered = panelRect ? overlap(r, panelRect) : 0;
      if (covered > 0.5) cellsCoveredByPanel += 1;
      if (insideStage && covered <= 0.5) {
        cellsVisible += 1;
        columnCenters.add(Math.round(r.left + r.width / 2));
      }
    }
    const visibleColumns = columnCenters.size;

    const selectedKey = cells.find(c => c.getAttribute('data-calendar-selected') === 'true')?.getAttribute('data-calendar-cell') ?? null;
    const selectedCell = selectedKey ? document.querySelector('[data-calendar-month-grid] [data-calendar-cell="' + selectedKey + '"]') : null;
    const panelInfo = panel ? {
      rect: rect(panel),
      computedWidth: getComputedStyle(panel).width,
      level: panel.getAttribute('data-calendar-detail-level'),
      day: panel.getAttribute('data-calendar-detail-day'),
      title: panel.querySelector('.sg-calendar__panel-title')?.textContent.trim() ?? null,
      hasCloseBtn: Boolean(panel.querySelector('[data-calendar-detail-close]')),
      entryCount: panel.querySelectorAll('[data-calendar-detail-entry]').length,
    } : null;
    const selectedCellRect = raw(selectedCell);
    const daynumEl = document.querySelector('[data-calendar-month-grid] [data-calendar-daynum]');
    const lunarEl = document.querySelector('[data-calendar-lunar-label]');
    const weekdayEl = document.querySelector('[data-calendar-weekday]') || document.querySelector('[data-calendar-weekdays] span');
    const badgeEl = document.querySelector('[data-calendar-month-grid] [data-calendar-dayoff]');
    const fsOf = (el) => el ? { size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight, lineHeight: getComputedStyle(el).lineHeight } : null;
    return {
      viewport: { w: innerWidth, h: innerHeight },
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth },
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY } : null,
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
      legendPresent: Boolean(toolbarLegend),
      toolbarLegendText: toolbarLegend ? toolbarLegend.textContent.trim() : null,
      toolbar: rect(toolbar),
      count: count ? { rect: rect(count), text: count.textContent.trim(), font: fsOf(count) } : null,
      stage: rect(stage),
      surface: surface ? { rect: rect(surface), padding: getComputedStyle(surface).padding, border: getComputedStyle(surface).borderTopWidth, radius: getComputedStyle(surface).borderTopLeftRadius, bg: getComputedStyle(surface).backgroundColor } : null,
      monthGrid: rect(monthGrid),
      gridRows: monthGrid ? monthGrid.getAttribute('data-calendar-rows') : null,
      gridGap: monthGrid ? getComputedStyle(monthGrid).rowGap : null,
      cellSize: cells[0] ? { w: Math.round(cells[0].getBoundingClientRect().width * 10) / 10, h: Math.round(cells[0].getBoundingClientRect().height * 10) / 10 } : null,
      cellPadding: cells[0] ? getComputedStyle(cells[0]).padding : null,
      firstCell: rect(cells[0]),
      cellCount,
      overlapScan: { maxOverlapPx: maxOverlap, pairs: overlapPairs.slice(0, 8), clippedParts: clipped, clippedDetail, lunarHidden, iconsHidden, worstCell },
      narrowCells: monthGrid ? monthGrid.getAttribute('data-calendar-cell-narrow') === 'true' : false,
      gridColumns: { visibleColumns, cellsVisible, cellsCoveredByPanel, cellsOutOfStage, gridCells: gridCells.length },
      mainOffsetPx: Math.round((stageRect.left - mainRect.left) * 10) / 10,
      panelSlot: slot ? { rect: rect(slot), open: slot.getAttribute('data-open'), computedWidth: getComputedStyle(slot).width, position: getComputedStyle(slot).position } : null,
      panel: panelInfo,
      panelOpenAttr: document.querySelector('[data-global-calendar]')?.getAttribute('data-calendar-panel-open') ?? null,
      selectedKey,
      selectedCell: rect(selectedCell),
      selectedVsPanelOverlapPx: overlap(selectedCellRect, raw(panel)),
      daynumFont: fsOf(daynumEl),
      lunarFont: lunarEl ? fsOf(lunarEl) : null,
      weekdayFont: fsOf(weekdayEl),
      badgeFont: badgeEl ? fsOf(badgeEl) : null,
    };
  })()`);

const panelTypography = () =>
  evaluate(`(() => {
    const panel = document.querySelector('[data-calendar-detail-panel]');
    if (!panel) return null;
    const fsOf = (sel) => { const el = panel.querySelector(sel); if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, weight: s.fontWeight, lineHeight: s.lineHeight, family: s.fontVariantNumeric }; };
    const title = panel.querySelector('.sg-calendar__panel-title');
    const t = title ? getComputedStyle(title) : null;
    return {
      panelTitle: t ? { size: t.fontSize, weight: t.fontWeight, lineHeight: t.lineHeight } : null,
      panelMeta: fsOf('.sg-calendar__panel-meta'),
      groupTitle: fsOf('.sg-calendar__group-title'),
      entryTitle: fsOf('.sg-calendar__entry-title'),
    };
  })()`);

async function main() {
  // 隔离数据目录里补两条「今天」的对象（当天面板有内容）。
  const pad = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const apiHeaders = { 'Content-Type': 'application/json', Origin: baseUrl };
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const ids = new Set(existing.map((o) => o.object_id));
  const seeds = [
    {
      object_id: 'item125_today_todo',
      spec_urn: 'urn:shiguang:object:todo:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: [],
      privacy: { local_only: false, allow_vector: true },
      payload: { title: '日历打磨验收：边界与留白复核', status: 'in_progress', priority: 'high', due_at: `${todayKey}T10:00:00` },
      field_locks: {},
      version_hlc: '10000000125125-00001-item125',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
    {
      object_id: 'item125_today_event',
      spec_urn: 'urn:shiguang:object:event:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: [],
      privacy: { local_only: false, allow_vector: true },
      payload: { title: '日历数字档位走查', start_at: `${todayKey}T15:00:00`, end_at: `${todayKey}T16:00:00`, all_day: false, status: 'scheduled', location: '会议室 B' },
      field_locks: {},
      version_hlc: '10000000125126-00001-item125',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    },
  ];
  for (const obj of seeds) {
    if (ids.has(obj.object_id)) continue;
    await fetch(`${baseUrl}/api/repo/objects`, { method: 'POST', headers: apiHeaders, body: JSON.stringify(obj) });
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
    await dismissToasts();
    await shot(name, clip);
    report.shots.push(name);
  };

  // ══ PC 1440×900 ═══════════════════════════════════════════════════
  await setViewport(1440, 900, false);
  await load('desktop');
  report.checks.navToCalendar = await clickTabOnNav('日历');
  await moveAway();
  await sleep(320);
  await shotRecord('pc-1440x900-default');
  report.checks.pc1440x900Default = await metrics();

  // 点 2026-12-28 → 面板让位展开：网格让出 320px + 12px 间距并等比收缩 → 7 列全可见、零遮挡
  report.checks.click1228 = await clickDateCell('2026-12-28', 760);
  report.checks.pc1440x900Open1228 = await metrics();
  report.checks.panelTypography1228 = await panelTypography();
  await moveAway();
  await shotRecord('pc-1440x900-panel-open-1228');

  // 面板展开态点另一天（周日列 2026-12-27）→ 选中圈迁移 + 面板切换；网格仍让位态、7 列仍全可见
  report.checks.click1227Sunday = await clickDateCell('2026-12-27', 760);
  report.checks.pc1440x900Open1227 = await metrics();
  await moveAway();
  await shotRecord('pc-1440x900-panel-open-1227');

  // 关闭面板 → 槽位回 0 → 网格恢复原宽 + 选中态清除
  report.checks.clickCloseBtn = await clickSelector('[data-calendar-detail-close]', 760);
  report.checks.pc1440x900Closed = await metrics();
  await moveAway();
  await shotRecord('pc-1440x900-panel-closed');

  // 深色主题（默认 + 面板展开）
  report.checks.darkToggle = await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); await new Promise(r => setTimeout(r, 560)); return document.documentElement.classList.contains('dark'); })()`);
  await moveAway();
  await shotRecord('pc-1440x900-dark-default');
  report.checks.pc1440x900DarkDefault = await metrics();
  report.checks.darkClick1228 = await clickDateCell('2026-12-28', 700);
  report.checks.pc1440x900DarkOpen = await metrics();
  await moveAway();
  await shotRecord('pc-1440x900-dark-panel-open-1228');
  await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar]')?.click(); await new Promise(r => setTimeout(r, 480)); return true; })()`);
  await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
  await sleep(560);
  await moveAway();

  // ══ 矮 / 窄视口（默认 → 点 12-28 让位展开 → 点 12-27 切换 → 关闭恢复）══
  const viewports = [
    [1440, 700],
    [1280, 720],
    [1024, 640],
    [768, 800],
  ];
  for (const [w, h] of viewports) {
    await setViewport(w, h, false);
    await sleep(420);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
    await sleep(560);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(560);
    await moveAway();
    const tag = `pc-${w}x${h}`;
    await shotRecord(`${tag}-default`);
    report.checks[`${tag}Default`] = await metrics();
    report.checks[`${tag}Click1228`] = await clickDateCell('2026-12-28', 760);
    report.checks[`${tag}Open`] = await metrics();
    await moveAway();
    await shotRecord(`${tag}-panel-open`);
    report.checks[`${tag}Click1227`] = await clickDateCell('2026-12-27', 760);
    report.checks[`${tag}Open1227`] = await metrics();
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(620);
    report.checks[`${tag}Closed`] = await metrics();
  }

  // 6 行月（2027-05）在矮视口 / 窄视口：默认 + 让位展开 同样无重叠 / 7 列全可见
  const sixRowShots = [];
  for (const [w, h] of [[1440, 700], [1024, 640]]) {
    await setViewport(w, h, false);
    await sleep(420);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(360);
    await goMonth(2027, 5);
    await sleep(520);
    await moveAway();
    await shotRecord(`pc-${w}x${h}-6rows-2027-05`);
    report.checks[`sixRows${w}x${h}`] = await metrics();
    await clickDateCell('2027-05-12', 760);
    report.checks[`sixRows${w}x${h}Open`] = await metrics();
    await moveAway();
    await shotRecord(`pc-${w}x${h}-6rows-2027-05-panel-open`);
    await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
    await sleep(420);
    sixRowShots.push(w);
  }
  await setViewport(1440, 900, false);
  await sleep(360);
  await evaluate(`(() => { document.querySelector('[data-calendar-today-btn]')?.click(); return true; })()`);
  await sleep(480);
  await evaluate(`(() => { document.querySelector('[data-calendar-detail-close]')?.click(); return true; })()`);
  await sleep(420);

  // ══ 手机 390×844 ═════════════════════════════════════════════════
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTab = await clickMobileTab('calendar');
  await sleep(360);
  await moveAway();
  await shotRecord('mobile-390x844-default');
  report.checks.mobileDefault = await metrics();
  report.checks.mobileTap1228 = await evaluate(`(() => {
    const c = document.querySelector('[data-calendar-cell="2026-12-28"]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 18) };
  })()`);
  if (report.checks.mobileTap1228) {
    await tapAt(report.checks.mobileTap1228.x, report.checks.mobileTap1228.y, 760);
  }
  report.checks.mobileSheet = await evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    return {
      open: Boolean(sheet),
      rows: sheet ? sheet.querySelectorAll('[data-calendar-day-item]').length : 0,
      panelPresent: Boolean(document.querySelector('[data-calendar-detail-panel]')),
      legendPresent: Boolean(document.querySelector('[data-calendar-legend]')),
      onePage: document.documentElement.scrollHeight <= innerHeight + 1,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
    };
  })()`);
  await shotRecord('mobile-390x844-day-sheet');
  await tapAt(195, 25, 560);
  report.checks.mobileDarkToggle = await evaluate(`(async () => { document.querySelector('[data-theme-toggle-sidebar], [data-mobile-theme-toggle]')?.click(); await new Promise(r => setTimeout(r, 560)); return document.documentElement.classList.contains('dark'); })()`);
  await moveAway();
  await shotRecord('mobile-390x844-dark-default');
  report.checks.mobileDark = await evaluate(`(() => ({
    dark: document.documentElement.classList.contains('dark'),
    onePage: document.documentElement.scrollHeight <= innerHeight + 1,
    noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
  }))()`);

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
