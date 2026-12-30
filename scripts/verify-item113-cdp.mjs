/**
 * Item 113 验收实测（无依赖 CDP 脚本）：
 *  - P0-3 手机紧凑月历（390×844）补齐农历/节气/节日/法定假+休班 + 对象类型图标聚合，一页不滚动；
 *  - P2-2 方案 A：桌面日历侧边栏点主视图空白关闭（与对象抽屉同口径），点其他日期仍切换当日内容，
 *    二级详情表单失焦先提交不丢数据；手机 Sheet 点遮罩关闭一致。
 *
 * 用法：
 *   pnpm build
 *   PORT=3261 HOST=127.0.0.1 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/seed-item104-calendar.mjs --base-url http://127.0.0.1:3261
 *   node scripts/verify-item113-cdp.mjs --base-url http://127.0.0.1:3261 --out docs/design/ui-item113-shots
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3261');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item113-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9440 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item113-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item113=${tag}` });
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
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(360);
};
/** 真机触摸语义（Input.dispatchTouchEvent）：MobileSheet 内按钮在 pointerType=touch 下才走原生点击流。 */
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
/** 点日期格的「日期数字行」（顶部 10px 处，整格热区上沿；同样能验证非类型图标区域点击）。 */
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
/** 找主视图内一个「空白」坐标（不在按钮/输入/侧栏/弹层内），用于方案 A 的真实点击。 */
/** 点日期格的「日期数字行」（顶部 10px 处，整格热区上沿；同样能验证非类型图标区域点击）。 */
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
const findMainBlankPoint = () =>
  evaluate(`(() => {
    const main = document.querySelector('main');
    if (!main) return null;
    const r = main.getBoundingClientRect();
    const aside = document.querySelector('[data-calendar-sidebar]');
    const ar = aside ? aside.getBoundingClientRect() : null;
    for (let y = Math.round(r.top + r.height * 0.55); y < r.bottom - 4; y += 14) {
      for (let x = Math.round(r.left + 20); x < r.right - 10; x += 24) {
        if (ar && x >= ar.left - 8 && x <= ar.right + 8 && y >= ar.top && y <= ar.bottom) continue;
        const el = document.elementFromPoint(x, y);
        if (!el) continue;
        if (!el.closest('main')) continue;
        if (el.closest('button, a, input, select, textarea, label, [role="button"], [role="checkbox"], [data-object-row], [data-calendar-sidebar], [data-sg-popover], [data-object-meta-drawer]')) continue;
        return { x, y, tag: el.tagName, cls: (el.className || '').toString().slice(0, 60) };
      }
    }
    return null;
  })()`);

const calendarLayoutMetrics = () =>
  evaluate(`(() => {
    const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom), right: Math.round(r.right) }; };
    const main = document.querySelector('main');
    const compact = document.querySelector('[data-calendar-compact]');
    const monthGrid = document.querySelector('[data-calendar-month-grid]');
    const cells = [...document.querySelectorAll('[data-calendar-cell]')];
    const aria = (key) => document.querySelector('[data-calendar-cell="' + key + '"]')?.getAttribute('aria-label') || null;
    const lunar = [...document.querySelectorAll('[data-calendar-lunar-label]')];
    const dayoff = [...document.querySelectorAll('[data-calendar-dayoff]')];
    const groups = [...document.querySelectorAll('[data-calendar-type-group]')];
    const overflows = [...document.querySelectorAll('[data-calendar-overflow]')];
    const cellInfo = (key) => {
      const cell = document.querySelector('[data-calendar-cell="' + key + '"]');
      if (!cell) return null;
      const label = cell.querySelector('[data-calendar-lunar-label]');
      const badge = cell.querySelector('[data-calendar-dayoff]');
      const groupEls = [...cell.querySelectorAll('[data-calendar-type-group]')];
      const overflow = cell.querySelector('[data-calendar-overflow]');
      const r = cell.getBoundingClientRect();
      // 行内容是否溢出单元格（横向）
      let overflowX = false;
      for (const row of [...cell.children].filter(el => el.tagName !== 'BUTTON')) {
        if (row.scrollWidth > row.clientWidth + 1 || row.getBoundingClientRect().right > r.right + 1 || row.getBoundingClientRect().left < r.left - 1) overflowX = true;
      }
      return {
        rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
        label: label ? label.textContent.trim() : null,
        labelTitle: label ? label.getAttribute('title') : null,
        labelFont: label ? getComputedStyle(label).fontSize + '/' + getComputedStyle(label).lineHeight : null,
        tone: label ? label.getAttribute('data-calendar-primary-tone') : null,
        badge: badge ? badge.textContent.trim() : null,
        groups: groupEls.map(el => ({ spec: el.getAttribute('data-calendar-spec'), count: Number(el.getAttribute('data-calendar-group-count')), w: Math.round(el.getBoundingClientRect().width) })),
        overflow: overflow ? overflow.textContent.trim() : null,
        overflowW: overflow ? Math.round(overflow.getBoundingClientRect().width) : null,
        overflowX,
      };
    };
    const firstCell = cells[0];
    return {
      viewport: { w: innerWidth, h: innerHeight },
      docScroll: { scrollH: document.documentElement.scrollHeight, clientH: document.documentElement.clientHeight, scrollW: document.documentElement.scrollWidth },
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight, overflowY: getComputedStyle(main).overflowY, rect: rect(main) } : null,
      compact: compact ? { rect: rect(compact), display: 'compact' } : null,
      monthGrid: monthGrid ? rect(monthGrid) : null,
      cellCount: cells.length,
      cellSize: firstCell ? { w: Math.round(firstCell.getBoundingClientRect().width), h: Math.round(firstCell.getBoundingClientRect().height) } : null,
      lunarCount: lunar.length,
      dayoffCount: dayoff.length,
      typeGroupCount: groups.length,
      overflowCount: overflows.length,
      lunarSamples: lunar.slice(0, 3).map(el => ({ date: el.getAttribute('data-calendar-lunar-label'), text: el.textContent.trim() })),
      dayoffSamples: dayoff.slice(0, 4).map(el => ({ cell: el.closest('[data-calendar-cell]')?.getAttribute('data-calendar-cell'), badge: el.textContent.trim() })),
      aria1222: aria('2026-12-22'),
      aria1225: aria('2026-12-25'),
      aria0101: aria('2027-01-01'),
      aria1228: aria('2026-12-28'),
      cells: {
        '2026-12-22': cellInfo('2026-12-22'),
        '2026-12-25': cellInfo('2026-12-25'),
        '2027-01-01': cellInfo('2027-01-01'),
        '2026-12-28': cellInfo('2026-12-28'),
        '2026-12-30': cellInfo('2026-12-30'),
      },
    };
  })()`);

const sheetMetrics = () =>
  evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    if (!sheet) return { open: false };
    const rows = [...sheet.querySelectorAll('[data-calendar-day-item]')];
    const typeHeader = sheet.querySelector('[data-calendar-day-type-header]');
    const clearBtn = sheet.querySelector('[data-calendar-day-type-clear]');
    const title = sheet.querySelector('.sg-mobile-sheet__title, [data-mobile-sheet-title]');
    return {
      open: true,
      typePanel: sheet.querySelector('[data-calendar-day-type-panel]')?.getAttribute('data-calendar-day-type-panel') || null,
      typeHeaderText: typeHeader ? typeHeader.textContent.replace(/\\s+/g, ' ').trim() : null,
      hasClearAll: Boolean(clearBtn),
      titleText: (sheet.innerText || '').split('\\n').slice(0, 3).join(' | '),
      rows: rows.length,
      rowSpecs: rows.map(r => r.querySelector('svg')?.getAttribute('class') || ''),
      rowTitles: rows.map(r => r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 30)),
    };
  })()`);

async function main() {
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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {} };
  const shotRecord = async (name, clip) => {
    await shot(name, clip);
    report.shots.push(name);
  };

  // ══ PC 1440×900 ═══════════════════════════════════════════════════
  await setViewport(1440, 900, false);
  await load('desktop');
  await hoverSidebar();
  report.checks.navToCalendar = await clickTabOnNav('日历');
  await moveTo(1420, 40);
  await moveTo(1420, 40);
  await sleep(300);
  await shotRecord('desktop-1440-calendar');
  report.checks.desktopLayout = await calendarLayoutMetrics();

  // 打开 12-28 待办类型侧栏一级
  report.checks.openTypeSidebar = await clickSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 650);
  await shotRecord('desktop-1440-sidebar-type-list');
  report.checks.sidebarOpen = await evaluate(`(() => {
    const aside = document.querySelector('[data-calendar-sidebar]');
    if (!aside) return { open: false };
    return {
      open: true,
      level: aside.getAttribute('data-calendar-sidebar-level'),
      title: aside.querySelector('h3')?.textContent.trim() ?? '',
      entries: aside.querySelectorAll('[data-calendar-sidebar-entry]').length,
      stillOnCalendar: Boolean(document.querySelector('[data-global-calendar]')?.getClientRects().length),
    };
  })()`);

  // 侧栏 → 二级详情 → 编辑备注 → 真实鼠标点主视图空白：先提交不丢数据 + 关闭侧栏
  report.checks.openDetail = await clickSelector('[data-calendar-sidebar] [data-calendar-sidebar-entry]', 700);
  report.checks.detailEdit = await evaluate(`(() => {
    const aside = document.querySelector('[data-calendar-sidebar]');
    if (!aside) return { open: false };
    const ta = [...aside.querySelectorAll('textarea')].find(t => t.getClientRects().length > 0);
    if (!ta) return { open: true, hasTextarea: false, tag: aside.getAttribute('data-calendar-sidebar-object') };
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, 'item113-blur-commit-marker');
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
    return { open: true, hasTextarea: true, objectId: aside.getAttribute('data-calendar-sidebar-object'), focused: document.activeElement === ta };
  })()`);
  await shotRecord('desktop-1440-sidebar-detail-editing');
  const blank1 = await findMainBlankPoint();
  report.checks.blankPoint1 = blank1;
  if (blank1) await clickAt(blank1.x, blank1.y, 900);
  report.checks.afterBlankClick = await evaluate(`(async () => {
    const sidebarGone = !document.querySelector('[data-calendar-sidebar]');
    const stillOnCalendar = Boolean(document.querySelector('[data-global-calendar]')?.getClientRects().length);
    // 等提交写入
    let saved = false;
    let notes = null;
    for (let i = 0; i < 20; i += 1) {
      const list = await (await fetch('/api/repo/objects?spec_urn=urn:shiguang:object:todo:1')).json();
      const obj = list.find(o => o.object_id === 'item104_todo_1');
      if (obj && typeof obj.payload?.notes === 'string' && obj.payload.notes.includes('item113-blur-commit-marker')) {
        saved = true;
        notes = obj.payload.notes;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    return { sidebarGone, stillOnCalendar, blurCommitSaved: saved, notes };
  })()`);
  await shotRecord('desktop-1440-sidebar-closed-by-main-click');

  // 重开侧栏 → 点其他日期（12-25）→ 切换当日全部条目（方案 A：点日期仍切换）
  report.checks.reopenTypeSidebar = await clickSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 600);
  report.checks.clickOtherDate = await clickSelector('[data-calendar-date="2026-12-25"]', 650);
  report.checks.afterOtherDate = await evaluate(`(() => {
    const aside = document.querySelector('[data-calendar-sidebar]');
    if (!aside) return { open: false };
    return {
      open: true,
      level: aside.getAttribute('data-calendar-sidebar-level'),
      side: aside.getAttribute('data-calendar-sidebar-side'),
      title: aside.querySelector('h3')?.textContent.trim() ?? '',
      entries: aside.querySelectorAll('[data-calendar-sidebar-entry]').length,
    };
  })()`);
  await shotRecord('desktop-1440-sidebar-switched-day');

  // 拖拽宽度手柄不应误关侧栏（宽度模型 + 拖拽合成 click 保护）
  const handle = await evaluate(`(() => {
    const h = document.querySelector('[data-calendar-sidebar] [role="separator"], [data-calendar-sidebar] [data-detail-panel-resize-handle]');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(document.querySelector('[data-calendar-sidebar]').getBoundingClientRect().width) };
  })()`);
  report.checks.resizeHandle = handle;
  if (handle) {
    await moveTo(handle.x, handle.y);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: handle.x, y: handle.y, button: 'left', buttons: 1, clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: handle.x - 40, y: handle.y, button: 'left', buttons: 1 });
    await sleep(120);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: handle.x - 40, y: handle.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(450);
    report.checks.afterResizeDrag = await evaluate(`(() => {
      const aside = document.querySelector('[data-calendar-sidebar]');
      return { open: Boolean(aside), width: aside ? Math.round(aside.getBoundingClientRect().width) : null };
    })()`);
    // 双击手柄（<400ms 二次按下）复原默认宽度，侧栏不关
    const handle2 = await centerOf('[data-calendar-sidebar] [role="separator"]');
    if (handle2) {
      for (let i = 0; i < 2; i += 1) {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: handle2.x, y: handle2.y, button: 'left', buttons: 1, clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: handle2.x, y: handle2.y, button: 'left', buttons: 0, clickCount: 1 });
        await sleep(70);
      }
      await sleep(420);
    }
    report.checks.afterResizeReset = await evaluate(`(() => {
      const aside = document.querySelector('[data-calendar-sidebar]');
      return { open: Boolean(aside), width: aside ? Math.round(aside.getBoundingClientRect().width) : null };
    })()`);
  }

  // 再点主视图空白 → 关闭
  const blank2 = await findMainBlankPoint();
  report.checks.blankPoint2 = blank2;
  if (blank2) await clickAt(blank2.x, blank2.y, 600);
  report.checks.closedByBlankAgain = await evaluate(`(() => ({ sidebarGone: !document.querySelector('[data-calendar-sidebar]'), stillOnCalendar: Boolean(document.querySelector('[data-global-calendar]')?.getClientRects().length) }))()`);

  // ══ 手机 390×844 ═════════════════════════════════════════════════
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTab = await clickMobileTab('calendar');
  await sleep(300);
  await shotRecord('mobile-390-calendar');
  report.checks.mobileLayout = await calendarLayoutMetrics();

  // 紧凑月历 2× 放大截图（12-22 冬至 / 12-25 圣诞 / 01-01 元旦休 / 12-28 类型图标聚合）
  const gridRect = await evaluate(`(() => {
    const el = document.querySelector('[data-calendar-compact]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.floor(r.x), y: Math.floor(r.y), width: Math.ceil(r.width), height: Math.ceil(r.height) };
  })()`);
  if (gridRect) await shotRecord('mobile-390-calendar-grid-zoom', { ...gridRect, scale: 2 });

  // 点 12-28 日期 → 当日清单 Sheet（既有行为保留）
  report.checks.clickDate1228 = await tapDateCell('2026-12-28', 700);
  report.checks.daySheet1228 = await sheetMetrics();
  await shotRecord('mobile-390-day-sheet-1228');
  // 点遮罩（主视图空白）关闭 Sheet
  await tapAt(195, 25, 550);
  report.checks.daySheetClosedByBackdrop = await sheetMetrics();

  // 点 12-28 类型图标（待办 3 条）→ 该类型当日全部条目 Sheet
  report.checks.clickTypeTodo = await tapSelector('[data-calendar-type-group^="2026-12-28::urn:shiguang:object:todo"]', 700);
  report.checks.typeSheetTodo = await sheetMetrics();
  await shotRecord('mobile-390-type-sheet-todo');
  // 点「当日全部」→ 回到当日全部条目（8 条）
  report.checks.clickClearSpec = await tapSelector('[data-calendar-day-type-clear]', 700);
  report.checks.typeSheetAll = await sheetMetrics();
  await shotRecord('mobile-390-type-sheet-all');
  // 关闭 Sheet
  await tapAt(195, 25, 500);
  report.checks.sheetClosedAfterAll = await sheetMetrics();

  // 点 +n 溢出 → 当日全部条目 Sheet
  report.checks.clickOverflow = await tapSelector('[data-calendar-overflow="2026-12-28"]', 700);
  report.checks.overflowSheet = await sheetMetrics();
  await tapAt(195, 25, 500);

  // 跨月 01-01 可点（元旦/休）
  report.checks.clickDate0101 = await tapDateCell('2027-01-01', 700);
  report.checks.daySheet0101 = await sheetMetrics();
  await tapAt(195, 25, 500);

  // 今天按钮 + 月份切换
  const todayPos = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('[data-global-calendar] button')].find(b => b.textContent.trim() === '今天');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
  if (todayPos) await tapAt(todayPos.x, todayPos.y, 700);
  report.checks.todayButton = await evaluate(`(() => {
    const sheet = document.querySelector('[data-calendar-day-sheet]');
    return {
      pressed: [...document.querySelectorAll('[data-calendar-compact] [data-calendar-date]')].filter(el => el.getAttribute('aria-pressed') === 'true').map(el => el.getAttribute('data-calendar-date')),
      sheetOpen: Boolean(sheet),
      titleSnippet: sheet ? sheet.innerText.split('\\n').slice(0, 2).join(' | ') : null,
    };
  })()`);
  if (todayPos) report.checks.todayButton = { available: true, ...report.checks.todayButton };
  await tapAt(195, 25, 500);
  report.checks.monthShift = await evaluate(`(async () => {
    const prevBtn = document.querySelector('[aria-label="上一月"]');
    prevBtn?.click();
    await new Promise(r => setTimeout(r, 450));
    const label1 = [...document.querySelectorAll('[data-global-calendar] span')].map(s => s.textContent.trim()).find(t => /^\\d{4} 年 \\d+ 月$/.test(t)) || null;
    const nextBtn = document.querySelector('[aria-label="下一月"]');
    nextBtn?.click();
    await new Promise(r => setTimeout(r, 450));
    const label2 = [...document.querySelectorAll('[data-global-calendar] span')].map(s => s.textContent.trim()).find(t => /^\\d{4} 年 \\d+ 月$/.test(t)) || null;
    return { prevMonth: label1, backMonth: label2, stillOnePage: document.documentElement.scrollHeight <= innerHeight + 1 };
  })()`);
  report.checks.mobileLayoutAfter = await calendarLayoutMetrics();

  // 手机上日历详情 Sheet：点主视图空白/遮罩关闭一致（点 12-28 日期后点遮罩已验证）；再验点截图素材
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
