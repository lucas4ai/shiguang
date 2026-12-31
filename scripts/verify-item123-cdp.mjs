/**
 * Item 123 实测（design.md v2.1）：Linear 调色板 light/dark + 正文 14px / 字号 6 档 +
 * 表格紧凑 34/36/12/6 + 表格对齐矩阵与字体统一（逐页逐列 computed） + 右侧栏统一（label 76/68 · 行高 32/40 · 值 14/24）。
 * 无依赖 CDP 脚本（复用 Item 122 的浏览器驱动方式）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3173 NODE_ENV=production HOST=127.0.0.1 SHIGUANG_DATA_DIR=<隔离数据副本> node server.js
 *   node scripts/verify-item123-cdp.mjs --base-url http://127.0.0.1:3173 --out docs/design/ui-item123-shots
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3173');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item123-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9660 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item123-cdp-${Date.now()}`);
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
  await sleep(320);
};
const dismissToast = () =>
  evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item123=${tag}&t=${Date.now()}` });
  await sleep(2600);
  await dismissToast();
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(380);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1180, y: 780, button: 'none', buttons: 0 });
  await sleep(460);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 700));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 620));
    return (b.textContent || '').trim().slice(0, 24);
  })()`);
}
async function openRow(rowText) {
  return evaluate(`(async () => {
    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(visible);
    const target = rows.find(r => (r.textContent || '').includes(${JSON.stringify(rowText)})) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    const clickable = target.tagName === 'TR' ? target : (target.tagName === 'BUTTON' ? target : (target.querySelector('button:not([role="checkbox"])') || target));
    clickable.click();
    await new Promise(r => setTimeout(r, 950));
    return { opened: true, rows: rows.length };
  })()`);
}
async function closeDrawer() {
  return evaluate(`(async () => {
    const root = document.querySelector('[data-object-detail-drawer]');
    const btn = root?.querySelector('[data-detail-close]') || root?.querySelector('button[aria-label="关闭"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 480));
    return true;
  })()`);
}

/** 主题 token + 正文字号探针。 */
const THEME_PROBE = `(() => {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  const rgb = (n) => { const el = document.createElement('div'); el.style.background = n; document.body.appendChild(el); const c = getComputedStyle(el).backgroundColor; el.remove(); return c; };
  const body = getComputedStyle(document.body);
  const h1 = document.querySelector('h1, .sg-detail-panel__title, .sg-detail-section__title');
  return {
    theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
    tokens: {
      canvas: v('--sg-canvas'), surface1: v('--sg-surface-1'), surface2: v('--sg-surface-2'), surface3: v('--sg-surface-3'), surface4: v('--sg-surface-4'),
      hairline: v('--sg-hairline'), hairlineStrong: v('--sg-hairline-strong'), hairlineTertiary: v('--sg-hairline-tertiary'),
      ink: v('--sg-ink'), inkSecondary: v('--sg-ink-secondary'), inkMuted: v('--sg-ink-muted'), inkSubtle: v('--sg-ink-subtle'), inkTertiary: v('--sg-ink-tertiary'),
      accent: v('--sg-accent'), accentSolid: v('--sg-accent-solid'), accentHover: v('--sg-accent-hover'), accentPressed: v('--sg-accent-pressed'), onPrimary: v('--sg-on-primary'),
      success: v('--sg-status-success'), warning: v('--sg-status-warning'), danger: v('--sg-status-danger'), info: v('--sg-status-info'),
      focusRing: v('--sg-focus-ring'),
      tableHeaderH: v('--table-header-height'), tableHeaderPx: v('--table-header-px'), tableRowH: v('--table-row-height'),
      textBody: v('--text-body'), textMeta: v('--text-meta'), textLabel: v('--text-label'), textTitle: v('--text-title'),
    },
    resolved: {
      canvasBg: rgb('var(--sg-canvas)'),
      surface1Bg: rgb('var(--sg-surface-1)'),
      hairline: rgb('var(--sg-hairline)'),
      accentSolidBg: rgb('var(--sg-accent-solid)'),
      focusRing: rgb('var(--sg-focus-ring)'),
    },
    bodyFont: { size: body.fontSize, lineHeight: body.lineHeight, weight: body.fontWeight, family: body.fontFamily.split(',')[0] },
    sample: h1 ? { fontSize: getComputedStyle(h1).fontSize, lineHeight: getComputedStyle(h1).lineHeight, fontWeight: getComputedStyle(h1).fontWeight } : null,
  };
})()`;

/** 表格逐列实测：表头 + 首行单元格（字号 / 字重 / 行高 / 对齐 / 内边距 / tabular-nums / 行高 / 溢出）。 */
const TABLE_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const table = [...document.querySelectorAll('[data-object-table]')].find(vis);
  if (!table) return { found: false };
  const thead = table.querySelector('thead');
  const ths = [...table.querySelectorAll('thead th')].filter(vis);
  const rows = [...table.querySelectorAll('tbody tr[data-object-row]')].filter(vis);
  const tds = rows[0] ? [...rows[0].querySelectorAll('td')].filter(vis) : [];
  const pick = (el, props) => {
    const c = getComputedStyle(el);
    const o = {};
    for (const p of props) o[p] = c[p];
    const r = el.getBoundingClientRect();
    o.boxH = Math.round(r.height); o.boxW = Math.round(r.width);
    return o;
  };
  const rowHeights = rows.slice(0, 8).map(r => Math.round(r.getBoundingClientRect().height));
  const cellProps = ['fontSize','fontWeight','lineHeight','textAlign','paddingLeft','paddingRight','paddingTop','paddingBottom','fontVariantNumeric','color','letterSpacing'];
  const headProps = ['fontSize','fontWeight','lineHeight','textAlign','paddingLeft','paddingRight','color','fontFamily'];
  return {
    found: true,
    rowCount: rows.length,
    theadH: thead ? Math.round(thead.getBoundingClientRect().height) : null,
    rowHeights,
    header: ths.map(th => ({ text: (th.textContent || '').trim().slice(0, 12), align: th.getAttribute('data-column-align') || null, ...pick(th, headProps) })),
    cells: tds.map(td => ({ text: (td.textContent || '').trim().slice(0, 12), ...pick(td, cellProps) })),
    overflowX: table.scrollWidth > table.clientWidth + 1,
    bodyFontSize: getComputedStyle(document.body).fontSize,
  };
})()`;


/** 日历几何 + 字阶实测（item 124/125 合并 + item 123 六档字阶）。 */
const CALENDAR_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const cs = (el, props) => { if (!el) return null; const c = getComputedStyle(el); const o = {}; for (const p of props) o[p] = c[p]; const r = el.getBoundingClientRect(); o.boxW = Math.round(r.width); o.boxH = Math.round(r.height); return o; };
  const slot = document.querySelector('[data-calendar-panel-slot]');
  const panel = document.querySelector('[data-calendar-detail-panel]');
  const stage = document.querySelector('[data-calendar-stage]');
  const grid = document.querySelector('[data-calendar-month-grid], [data-calendar-grid]') || stage?.querySelector('[data-calendar-cells]');
  const cell = [...document.querySelectorAll('[data-calendar-cell]')].find(vis);
  const sel = [...document.querySelectorAll('[data-calendar-daynum-state="selected"]')].find(vis) || null;
  const today = [...document.querySelectorAll('[data-calendar-daynum-state="today"]')].find(vis) || null;
  const lunar = [...document.querySelectorAll('.sg-calendar__lunar')].find(vis) || null;
  const weekday = [...document.querySelectorAll('.sg-calendar__weekday')].find(vis) || null;
  const count = document.querySelector('[data-calendar-count]');
  const numProps = ['fontSize','fontWeight','lineHeight','color','backgroundColor','borderRadius','fontVariantNumeric','boxShadow'];
  return {
    panelOpen: panel ? vis(panel) : false,
    slotW: slot ? Math.round(slot.getBoundingClientRect().width) : null,
    slotPosition: slot ? getComputedStyle(slot).position : null,
    panelW: panel ? Math.round(panel.getBoundingClientRect().width) : null,
    stageW: stage ? Math.round(stage.getBoundingClientRect().width) : null,
    gridW: grid ? Math.round(grid.getBoundingClientRect().width) : null,
    gridH: grid ? Math.round(grid.getBoundingClientRect().height) : null,
    cellW: cell ? Math.round(cell.getBoundingClientRect().width) : null,
    cellH: cell ? Math.round(cell.getBoundingClientRect().height) : null,
    mainShift: (() => { const m = document.querySelector('.sg-calendar__main'); return m ? getComputedStyle(m).transform : null; })(),
    pageTitle: cs(document.querySelector('.sg-calendar__page-title'), ['fontSize','fontWeight','lineHeight']),
    weekday: cs(weekday, ['fontSize','fontWeight','lineHeight','color']),
    daynumIdle: cs(document.querySelector('.sg-calendar__daynum'), ['fontSize','fontWeight','lineHeight']),
    daynumSelected: cs(sel, numProps),
    daynumToday: cs(today, numProps),
    lunar: cs(lunar, ['fontSize','fontWeight','lineHeight','color']),
    count: cs(count, ['fontSize','fontWeight','lineHeight','fontVariantNumeric']),
    panelTitle: cs(panel?.querySelector('.sg-calendar__panel-title'), ['fontSize','fontWeight','lineHeight']),
    panelMeta: cs(panel?.querySelector('.sg-calendar__panel-meta'), ['fontSize','fontWeight','lineHeight']),
    groupTitle: cs(panel?.querySelector('.sg-calendar__group-title'), ['fontSize','fontWeight','lineHeight']),
    entryTitle: cs(panel?.querySelector('.sg-calendar__entry-title'), ['fontSize','fontWeight','lineHeight']),
    entryMeta: cs(panel?.querySelector('.sg-calendar__entry-meta'), ['fontSize','fontWeight','lineHeight','fontVariantNumeric']),
    empty: cs(panel?.querySelector('.sg-calendar__empty'), ['fontSize','fontWeight','lineHeight']),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  };
})()`;

/** 右侧栏（抽屉 / 手机 Sheet）实测：label 宽 / 行高 / 字阶 / 内边距 / 分组间距 / hover 底色 / 描述定高。 */
const DETAIL_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const root = document.querySelector('[data-object-detail-drawer], [data-object-detail-sheet]');
  if (!root || !vis(root)) return { found: false };
  const panel = root.querySelector('.sg-detail-panel');
  const props = [...root.querySelectorAll('.sg-detail-prop')].filter(vis);
  const sections = [...root.querySelectorAll('.sg-detail-section')].filter(vis);
  const labelOf = (row) => row.querySelector('.sg-detail-prop__label');
  const valueOf = (row) => row.querySelector('.sg-detail-prop__value');
  const pick = (el, propsArr) => {
    if (!el) return null;
    const c = getComputedStyle(el);
    const o = {};
    for (const p of propsArr) o[p] = c[p];
    const r = el.getBoundingClientRect();
    o.boxW = Math.round(r.width); o.boxH = Math.round(r.height);
    return o;
  };
  const first = props[0] || null;
  const firstGrid = root.querySelector('.sg-detail-prop-grid');
  const textarea = [...root.querySelectorAll('.sg-detail-prop textarea')].find(vis) || null;
  const chipRow = root.querySelector('.sg-detail-chip-row');
  const title = root.querySelector('.sg-detail-panel__title');
  const iconBtns = [...root.querySelectorAll('[data-detail-action]')].filter(vis);
  const panelStyle = panel ? getComputedStyle(panel) : null;
  return {
    found: true,
    kind: root.hasAttribute('data-object-detail-drawer') ? 'drawer' : 'sheet',
    panel: panelStyle ? { padding: panelStyle.padding, gap: panelStyle.gap, background: panelStyle.backgroundColor, w: Math.round(panel.getBoundingClientRect().width) } : null,
    propCount: props.length,
    sectionCount: sections.length,
    sectionGap: sections[1] ? getComputedStyle(sections[1]).rowGap : null,
    firstProp: first ? {
      row: pick(first, ['minHeight','paddingTop','paddingBottom','paddingLeft','paddingRight','background','columnGap','gridTemplateColumns']),
      label: pick(labelOf(first), ['fontSize','fontWeight','lineHeight','paddingTop','color','overflowWrap','textAlign']),
      labelBoxW: labelOf(first) ? Math.round(labelOf(first).getBoundingClientRect().width) : null,
      value: pick(valueOf(first), ['fontSize','fontWeight','lineHeight','color','overflowWrap','textAlign']),
      isStack: first.classList.contains('sg-detail-prop--stack'),
    } : null,
    grid: firstGrid ? { columns: getComputedStyle(firstGrid).gridTemplateColumns, columnGap: getComputedStyle(firstGrid).columnGap, w: Math.round(firstGrid.getBoundingClientRect().width) } : null,
    textarea: textarea ? { h: Math.round(textarea.getBoundingClientRect().height), fontSize: getComputedStyle(textarea).fontSize, lineHeight: getComputedStyle(textarea).lineHeight, overflowY: getComputedStyle(textarea).overflowY, resize: getComputedStyle(textarea).resize } : null,
    chipRow: chipRow ? { gap: getComputedStyle(chipRow).gap, wrap: getComputedStyle(chipRow).flexWrap, rowGap: getComputedStyle(chipRow).rowGap } : null,
    title: pick(title, ['fontSize','fontWeight','lineHeight','color','WebkitLineClamp']),
    iconButtons: iconBtns.length ? { count: iconBtns.length, h: Math.round(iconBtns[0].getBoundingClientRect().height), w: Math.round(iconBtns[0].getBoundingClientRect().width) } : null,
    inputFont: (() => { const i = [...root.querySelectorAll('.sg-detail-prop input, .sg-detail-prop select, .sg-detail-prop textarea')].find(vis); return i ? { fontSize: getComputedStyle(i).fontSize, lineHeight: getComputedStyle(i).lineHeight } : null; })(),
    horizontalOverflow: root.scrollWidth > root.clientWidth + 1,
  };
})()`;

/** 手机卡片降级字阶实测。 */
const MOBILE_CARDS_PROBE = `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const root = [...document.querySelectorAll('[data-todo-table-cards],[data-note-table-cards],[data-bill-table-cards],[data-clip-table-cards],[data-event-table-cards],[data-contact-table-cards],[data-task-table-cards],[data-idea-table-cards],[data-custom-table-cards]')].find(vis);
  if (!root) return { found: false };
  const row = root.querySelector('[data-object-row]') || root.querySelector('button');
  if (!row) return { found: false };
  const spans = [...row.querySelectorAll('span')].filter(vis).slice(0, 8).map(el => ({
    text: (el.textContent || '').trim().slice(0, 12),
    fontSize: getComputedStyle(el).fontSize,
    fontWeight: getComputedStyle(el).fontWeight,
    lineHeight: getComputedStyle(el).lineHeight,
    fontVariantNumeric: getComputedStyle(el).fontVariantNumeric,
  }));
  return { found: true, key: root.getAttributeNames().find(n => n.startsWith('data-') && n.endsWith('-table-cards')), rowH: Math.round(row.getBoundingClientRect().height), spans };
})()`;

const report = { at: new Date().toISOString(), baseUrl, version: 'design.md v2.1 (item 123)', shots: [], pages: {}, tables: {}, consoleErrors: [] };

async function collect(name, note, extra = {}) {
  await moveAway();
  const metrics = await evaluate(THEME_PROBE);
  report.pages[name] = { note, metrics, ...extra };
  await shot(name);
  report.shots.push({ name, note });
  console.log(`[item123] shot ${name} — ${note}`);
}

async function collectTable(pageKey, shotName, note) {
  await moveAway();
  const data = await evaluate(TABLE_PROBE);
  report.tables[pageKey] = data;
  report.pages[shotName] = { note, table: data };
  await shot(shotName);
  report.shots.push({ name: shotName, note });
  console.log(`[item123] table ${pageKey} — rows=${data.rowCount ?? 0} theadH=${data.theadH ?? '-'} rowH=${data.rowHeights?.[0] ?? '-'}`);
}

/** 抽屉 hover 底色（真实鼠标悬停到首行属性）。 */
async function hoverPropBackground() {
  return evaluate(`(async () => {
    const root = document.querySelector('[data-object-detail-drawer], [data-object-detail-sheet]');
    const row = root?.querySelector('.sg-detail-prop');
    if (!row) return null;
    const r = row.getBoundingClientRect();
    window.__item123Hover = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    return window.__item123Hover;
  })()`).then(async (pt) => {
    if (!pt) return null;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y, button: 'none', buttons: 0 });
    await sleep(260);
    const bg = await evaluate(`(() => { const root = document.querySelector('[data-object-detail-drawer], [data-object-detail-sheet]'); const row = root?.querySelector('.sg-detail-prop'); return row ? getComputedStyle(row).backgroundColor : null; })()`);
    return bg;
  });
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
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      report.consoleErrors.push(msg.params?.exceptionDetails?.exception?.description ?? 'exception');
    }
  });

  // ── PC 1440×900 浅色 ──
  await setViewport(1440, 900, false);
  await load('pc-light');
  await dismissToast();
  await hoverSidebar();
  await clickTab('记录');
  await sleep(420);
  await dismissToast();
  await hoverSidebar();
  await collect('pc-1440-light-capture', 'PC 浅色 · 记录页（Linear 调色板：白画布 + 灰面 + lavender 主色 + 正文 14px）');

  // 发现的侧栏标签（用于定位自定义对象页显示名）
  report.sidebarTabs = await evaluate(`(async () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    return [...document.querySelectorAll('[role=tab]')].filter(vis).map(e => e.getAttribute('aria-label') || (e.textContent || '').trim()).filter(Boolean);
  })()`);
  const KNOWN = ['记录', '待办', '笔记', '视觉', '灵感', '任务', '剪藏', '账单', '日程', '联系人', '日历', '检索', '设置', '待确认', '历史', '回收站'];
  const customLabel = (report.sidebarTabs || []).find((l) => !KNOWN.some((k) => l === k || l.startsWith(k))) || '书单';
  report.customLabel = customLabel;
  const objPages = [
    ['todo', '待办'],
    ['note', '笔记'],
    ['idea', '灵感'],
    ['task', '任务'],
    ['clip', '剪藏'],
    ['bill', '账单'],
    ['event', '日程'],
    ['contact', '联系人'],
    ['custom', customLabel],
  ];
  for (const [key, label] of objPages) {
    await hoverSidebar();
    const tab = await clickTab(label);
    await sleep(520);
    if (tab === 'no-tab') {
      report.tables[key] = { found: false, reason: `sidebar tab "${label}" not found` };
      continue;
    }
    await hoverSidebar();
    await collectTable(key, `pc-1440-light-table-${key}`, `PC 浅色 · ${label}表格（行高 36 / 表头 34 / 单元格 14px / 对齐矩阵）`);
  }

  // 自定义对象页（嵌套子项）：先展开「对象」分组，再点自定义 spec 标签
  await hoverSidebar();
  await clickTab('对象');
  await sleep(600);
  const tabsAfterObjects = await evaluate(`(async () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    return [...document.querySelectorAll('[role=tab]')].filter(vis).map(e => e.getAttribute('aria-label') || (e.textContent || '').trim()).filter(Boolean);
  })()`);
  const customChild = (tabsAfterObjects || []).find((l) => !KNOWN.some((k) => l === k || l.startsWith(k)) && l !== '对象') || null;
  report.customChildLabel = customChild;
  if (customChild) {
    await hoverSidebar();
    await clickTab(customChild);
    await sleep(600);
    await hoverSidebar();
    await collectTable('custom', 'pc-1440-light-table-custom', `PC 浅色 · ${customChild}表格（自定义 spec 字段列 · 同一 ObjectTable / 对齐矩阵）`);
  }

  // 待办抽屉实测（桌面）
  await hoverSidebar();
  await clickTab('待办');
  await sleep(520);
  await openRow('表格规范样张');
  report.drawerPc = await evaluate(DETAIL_PROBE);
  report.drawerPc.hoverBg = await hoverPropBackground();
  report.pages['pc-1440-light-detail-drawer'] = { note: 'PC 浅色 · 待办详情抽屉（label 76 / 行 32 / label 12·17 / 值 14·24 / 整行 hover）', metrics: report.drawerPc };
  await shot('pc-1440-light-detail-drawer');
  report.shots.push({ name: 'pc-1440-light-detail-drawer', note: 'PC 浅色 · 待办详情抽屉' });
  await closeDrawer();

  // 媒体（视觉）侧栏：DetailPanelBody 字段侧栏
  await hoverSidebar();
  await clickTab('视觉');
  await sleep(600);
  await openRow('');
  report.drawerPc_media = await evaluate(DETAIL_PROBE);
  if (!report.drawerPc_media.found) {
    report.drawerPc_media.diagnostic = await evaluate(`(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const panel = [...document.querySelectorAll('.sg-detail-panel')].find(vis);
      return { panel: panel ? panel.className.slice(0, 80) : null };
    })()`);
  }
  report.pages['pc-1440-light-detail-drawer-media'] = { note: 'PC 浅色 · 媒体侧栏', metrics: report.drawerPc_media };
  await shot('pc-1440-light-detail-drawer-media');
  report.shots.push({ name: 'pc-1440-light-detail-drawer-media', note: 'PC 浅色 · 媒体侧栏' });
  await closeDrawer();

  // 其余对象抽屉（逐对象侧栏统一实测：任务 / 灵感 / 笔记 / 账单）
  for (const [key, label] of [['task', '任务'], ['idea', '灵感'], ['note', '笔记'], ['bill', '账单']]) {
    await hoverSidebar();
    await clickTab(label);
    await sleep(500);
    await openRow('');
    const d = await evaluate(DETAIL_PROBE);
    if (!d.found) {
      d.diagnostic = await evaluate(`(() => {
        const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const el = document.querySelector('[data-object-detail-drawer]');
        const panel = [...document.querySelectorAll('.sg-detail-panel')].find(vis);
        const scaffold = [...document.querySelectorAll('[data-detail-scaffold-header], [data-object-workspace]')].find(vis);
        return {
          hasDrawer: !!el,
          panel: panel ? { cls: panel.className.slice(0, 90), padding: getComputedStyle(panel).padding, gap: getComputedStyle(panel).gap } : null,
          scaffold: scaffold ? scaffold.getAttributeNames().filter(n => n.startsWith('data-')).slice(0, 6) : null,
        };
      })()`);
    }
    report[`drawerPc_${key}`] = d;
    await closeDrawer();
  }
  // 新建对象面板（日程 / 联系人 / 自定义 走 ObjectWorkspace 抽屉）
  for (const [key, label] of [['event', '日程'], ['contact', '联系人'], ['custom', customLabel]]) {
    await hoverSidebar();
    await clickTab(label);
    await sleep(500);
    await openRow('');
    const d = await evaluate(DETAIL_PROBE);
    report[`drawerPc_${key}`] = d;
    await shot(`pc-1440-light-detail-drawer-${key}`);
    report.shots.push({ name: `pc-1440-light-detail-drawer-${key}`, note: `PC 浅色 · ${label}侧栏` });
    await closeDrawer();
  }

  // 检索 / 日历 / 设置（主题色全站跟随）
  await hoverSidebar();
  await clickTab('检索');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-search', 'PC 浅色 · 检索（Linear 主色 + 14px 正文）');

  await hoverSidebar();
  await clickTab('日历');
  await sleep(700);
  await hoverSidebar();
  // Item 124/125 合并：先测默认态（面板不展开，槽位 0 宽），再点日期展开
  report.calendarClosed = await evaluate(CALENDAR_PROBE);
  report.calendarEntryClick = await evaluate(`(async () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const dates = [...document.querySelectorAll('[data-calendar-date]')].filter(vis);
    let picked = null;
    let entries = 0;
    for (const d of dates) {
      d.click();
      await new Promise(r => setTimeout(r, 280));
      const es = [...document.querySelectorAll('[data-calendar-detail-entry]')].filter(vis);
      if (es.length > 0) { picked = d.getAttribute('data-calendar-date'); entries = es.length; break; }
    }
    return { picked, entries };
  })()`);
  report.calendarOpen = await evaluate(CALENDAR_PROBE);
  await collect('pc-1440-light-calendar', 'PC 浅色 · 日历（点击日期才展开的右侧面板 · 圆形选中 · 六档字阶）');
  // 面板内二级详情（DetailPanelBody 字段行，与对象侧栏同源）
  report.calendarEntryClick.detail = await evaluate(`(async () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const e = [...document.querySelectorAll('[data-calendar-detail-entry]')].find(vis);
    e?.click();
    await new Promise(r => setTimeout(r, 800));
    return !!e;
  })()`);
  report.calendarPanel = await evaluate(`(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const panel = document.querySelector('[data-calendar-detail-panel]');
    const sec = panel?.querySelector('.sg-detail-section');
    const body = panel ? [...panel.querySelectorAll('.sg-detail-panel')].find(vis) : null;
    return panel ? {
      found: true,
      panelW: Math.round(panel.getBoundingClientRect().width),
      sectionExists: !!sec,
      bodyFound: !!body,
      bodyPadding: body ? getComputedStyle(body).padding : null,
      bodyGap: body ? getComputedStyle(body).gap : null,
      props: panel.querySelectorAll('.sg-detail-prop').length,
      labelW: (() => { const l = panel.querySelector('.sg-detail-prop__label'); return l ? Math.round(l.getBoundingClientRect().width) : null; })(),
      valueFont: (() => { const v = panel.querySelector('.sg-detail-prop__value'); return v ? getComputedStyle(v).fontSize + '/' + getComputedStyle(v).lineHeight : null; })(),
      labelFont: (() => { const l = panel.querySelector('.sg-detail-prop__label'); return l ? getComputedStyle(l).fontSize + '/' + getComputedStyle(l).lineHeight : null; })(),
      rowMinH: (() => { const r = panel.querySelector('.sg-detail-prop'); return r ? getComputedStyle(r).minHeight : null; })(),
    } : { found: false };
  })()`);
  await shot('pc-1440-light-calendar-detail');
  report.shots.push({ name: 'pc-1440-light-calendar-detail', note: 'PC 浅色 · 日历右栏二级详情（DetailPanelBody）' });
  console.log('[item123] shot pc-1440-light-calendar-detail');
  await collect('pc-1440-light-calendar', 'PC 浅色 · 日历（右栏共用 DetailPanel token · item 124 逻辑未改）');

  await hoverSidebar();
  await clickTab('设置');
  await sleep(650);
  await hoverSidebar();
  await collect('pc-1440-light-settings', 'PC 浅色 · 设置（Linear 调色板 + 14px 正文）');

  // ── PC 深色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('pc-dark');
  await dismissToast();
  await hoverSidebar();
  await clickTab('记录');
  await sleep(420);
  await dismissToast();
  await hoverSidebar();
  await collect('pc-1440-dark-capture', 'PC 深色 · 记录页（canvas #010102 / surface-1 #0f1011 / 主色 #5e6ad2）');
  await hoverSidebar();
  await clickTab('待办');
  await sleep(520);
  await hoverSidebar();
  await collectTable('todo-dark', 'pc-1440-dark-table-todo', 'PC 深色 · 待办表格');
  await openRow('表格规范样张');
  report.drawerPcDark = await evaluate(DETAIL_PROBE);
  report.pages['pc-1440-dark-detail-drawer'] = { note: 'PC 深色 · 待办详情抽屉', metrics: report.drawerPcDark };
  await shot('pc-1440-dark-detail-drawer');
  report.shots.push({ name: 'pc-1440-dark-detail-drawer', note: 'PC 深色 · 待办详情抽屉' });
  await closeDrawer();
  await hoverSidebar();
  await clickTab('笔记');
  await sleep(520);
  await hoverSidebar();
  await collectTable('note-dark', 'pc-1440-dark-table-note', 'PC 深色 · 笔记表格');
  await hoverSidebar();
  await clickTab('日历');
  await sleep(700);
  await hoverSidebar();
  report.calendarDarkClosed = await evaluate(CALENDAR_PROBE);
  await evaluate(`(async () => {
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const dates = [...document.querySelectorAll('[data-calendar-date]')].filter(vis);
    for (const d of dates) {
      d.click();
      await new Promise(r => setTimeout(r, 280));
      const es = [...document.querySelectorAll('[data-calendar-detail-entry]')].filter(vis);
      if (es.length > 0) break;
    }
    return true;
  })()`);
  report.calendarDarkOpen = await evaluate(CALENDAR_PROBE);
  await collect('pc-1440-dark-calendar', 'PC 深色 · 日历（Linear 调色板：实心 accent 圆 + 柔圆 + 面板叠加）');

  // ── 手机 390×844 浅色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);
  await setViewport(390, 844, true);
  await load('mobile-light');
  await dismissToast();
  await clickMobileTab('objects');
  await sleep(600);
  await evaluate(`(async () => { const el = document.querySelector('[data-mobile-object-type=todo]'); el?.click(); await new Promise(r => setTimeout(r, 800)); return !!el; })()`);
  report.mobileCards = await evaluate(MOBILE_CARDS_PROBE);
  await collect('mobile-390-light-todo', '手机 390 浅色 · 待办卡片降级（标题 14/500 · 元信息 12/17 · 触控 44）');
  await openRow('表格规范样张');
  report.drawerMobile = await evaluate(DETAIL_PROBE);
  report.drawerMobile.hoverBg = await hoverPropBackground();
  report.pages['mobile-390-light-detail-sheet'] = { note: '手机 390 浅色 · 详情 Sheet（label 68 / 行 40 / 输入 16 例外）', metrics: report.drawerMobile };
  await shot('mobile-390-light-detail-sheet');
  report.shots.push({ name: 'mobile-390-light-detail-sheet', note: '手机 390 浅色 · 详情 Sheet' });
  await evaluate(`(async () => { const root = document.querySelector('[data-object-detail-sheet]'); const b = root?.querySelector('button[aria-label="关闭"]'); b?.click(); await new Promise(r => setTimeout(r, 450)); return !!b; })()`);
  await clickMobileTab('calendar');
  await sleep(650);
  await collect('mobile-390-light-calendar', '手机 390 浅色 · 日历');

  // ── 手机 390×844 深色 ──
  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'dark'); return true; })()`);
  await load('mobile-dark');
  await dismissToast();
  await clickMobileTab('objects');
  await sleep(600);
  await evaluate(`(async () => { const el = document.querySelector('[data-mobile-object-type=todo]'); el?.click(); await new Promise(r => setTimeout(r, 800)); return !!el; })()`);
  report.mobileCardsDark = await evaluate(MOBILE_CARDS_PROBE);
  await collect('mobile-390-dark-todo', '手机 390 深色 · 待办卡片降级');

  await evaluate(`(() => { window.localStorage.setItem('shiguang_theme', 'light'); return true; })()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(`[item123] metrics written → ${path.join(outDir, 'metrics.json')}`);
  console.log(`[item123] console errors: ${report.consoleErrors.length}`);
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
