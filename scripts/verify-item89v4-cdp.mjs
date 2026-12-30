/**
 * Item 89 v4 移动端边距/checkbox/字号实测（无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js
 *   node scripts/verify-item89v2-cdp.mjs --base-url http://127.0.0.1:3241 \
 *        --out docs/design/ui-item89-shots/v2
 *
 * 输出：PC 1440×900 / 手机 390×844 截图 + metrics.json
 * （含右侧栏字段裁剪检查、侧栏/设置/移动端 computed font-size / padding / gap 实测）。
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item89-shots/v4'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item89v2-cdp-${Date.now()}`);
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
async function metrics(label) {
  return evaluate(`(() => {
    const label = ${JSON.stringify(label)};
    const seen = new Map();
    const els = [...document.querySelectorAll('h1,h2,h3,h4,p,span,button,th,td,input,textarea,code,label')];
    for (const el of els) {
      if (!el.textContent || !el.textContent.trim() || el.getClientRects().length === 0) continue;
      const cs = getComputedStyle(el);
      const key = cs.fontSize + '/' + cs.lineHeight + ' w' + cs.fontWeight;
      if (!seen.has(key)) seen.set(key, { sample: el.textContent.trim().slice(0, 24), tag: el.tagName, size: cs.fontSize, lineHeight: cs.lineHeight, weight: cs.fontWeight });
    }
    return { label, variants: [...seen.values()].sort((a, b) => parseFloat(a.size) - parseFloat(b.size)) };
  })()`);
}

const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(250);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item89v2=${tag}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(300);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 600, button: 'none', buttons: 0 });
  await sleep(250);
};

async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const exact = tabs.find(e => norm(e.textContent) === norm(${JSON.stringify(label)}));
    const starts = tabs.find(e => norm(e.textContent).startsWith(norm(${JSON.stringify(label)})));
    const tab = exact ?? starts;
    if (!tab) return 'no-tab';
    tab.click();
    await new Promise(r=>setTimeout(r,450));
    return tab.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r=>setTimeout(r,450));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
async function clickExact(text, selector = 'button, [role=tab], [role=button], summary') {
  return evaluate(`(async () => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(e => e.textContent.replace(/\\s+/g,'').trim() === ${JSON.stringify(text)});
    if (!el) return 'not-found';
    el.click();
    await new Promise(r=>setTimeout(r,450));
    return 'ok';
  })()`);
}
async function clickStartsWith(text, selector = 'button, [role=tab], summary') {
  return evaluate(`(async () => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(e => e.textContent.replace(/\\s+/g,'').trim().startsWith(${JSON.stringify(text)}));
    if (!el) return 'not-found';
    el.click();
    await new Promise(r=>setTimeout(r,450));
    return el.textContent.replace(/\\s+/g,' ').trim().slice(0, 24);
  })()`);
}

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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], metrics: [], checks: {} };
  const capture = async (name, status) => {
    await moveAway();
    await sleep(200);
    await shot(name);
    const m = await metrics(name);
    report.shots.push({ name, status });
    report.metrics.push(m);
    console.log(`[item89v4] ${name}: ${status} · ${m.variants.length} text styles`);
  };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  await hoverSidebar();
  await clickTab('记录');
  await capture('desktop-1440-home', 'home');

  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  const todoNav = await clickTab('待办');
  await capture('desktop-1440-todo-table', todoNav);

  const rowClick = await evaluate(`(async () => {
    const row = [...document.querySelectorAll('tr[data-object-row], button[data-object-row]')]
      .find(el => el.getClientRects().length > 0);
    if (!row) return 'no-row';
    row.click();
    await new Promise(r=>setTimeout(r,700));
    return (row.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24);
  })()`);
  await capture('desktop-1440-todo-detail-sidebar', rowClick);

  // 右侧栏字段裁剪 + 降档 typography 的 computed 实测
  report.checks.detailDrawer = await evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    if (!drawer) return { found: false };
    const text = drawer.innerText || '';
    const cs = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, lineHeight: s.lineHeight, weight: s.fontWeight, padding: s.padding, gap: s.gap }; };
    const title = drawer.querySelector('#workspace-title, h1');
    const fieldLabel = [...drawer.querySelectorAll('label')].find(l => l.textContent.includes('补充备注')) || drawer.querySelector('label');
    const inputs = [...drawer.querySelectorAll('input, textarea, select')].filter(e => e.getClientRects().length > 0);
    const tag = drawer.querySelector('.sg-tag');
    const actionBtn = drawer.querySelector('[data-detail-actions] button');
    const header = drawer.querySelector('[data-detail-scaffold-header]');
    return {
      found: true,
      textSample: text.slice(0, 600),
      hasSpecVersion: /v\\d+\\.\\d+\\.\\d+/.test(text),
      hasOpCount: /条操作/.test(text),
      hasReadonlyProtoSection: text.includes('自动生成与协议字段') || text.includes('recurrence') || text.includes('crdt'),
      hasInternalKeyNotes: /补充备注\\s*notes/.test(text),
      widths: { drawer: Math.round(drawer.getBoundingClientRect().width) },
      title: cs(title),
      fieldLabel: cs(fieldLabel),
      firstInput: cs(inputs[0]),
      tag: cs(tag),
      actionBtn: cs(actionBtn),
      actionBtnPadding: actionBtn ? getComputedStyle(actionBtn).padding : null,
      headerPaddingBottom: header ? getComputedStyle(header).paddingBottom : null,
      fieldKeysVisible: [...drawer.querySelectorAll('.sg-subtle.font-mono')].filter(e => e.getClientRects().length > 0).length,
      readonlySectionCount: [...drawer.querySelectorAll('h4')].filter(h => h.textContent.includes('协议字段')).length,
      panelWidth: Math.round((document.querySelector('.sg-detail-drawer-panel')?.getBoundingClientRect().width) || 0),
      headerHeight: Math.round((drawer.querySelector('[data-detail-scaffold-header]')?.getBoundingClientRect().height) || 0),
      overflowMenu: Boolean(drawer.querySelector('[data-detail-overflow-menu]')),
      stickyFooter: Boolean(drawer.querySelector('[data-detail-sticky-footer]')),
      primaryCount: drawer.querySelectorAll('.sg-detail-btn--primary').length,
      ghostCount: drawer.querySelectorAll('.sg-detail-btn--ghost').length,
      propRowHeight: (() => { const r = drawer.querySelector('.sg-detail-prop'); return r ? Math.round(r.getBoundingClientRect().height) : null; })(),
      proseField: (() => { const t = drawer.querySelector('.sg-detail-prop textarea') || drawer.querySelector('textarea'); if (!t) return null; const cs = getComputedStyle(t); return { fontSize: cs.fontSize, lineHeight: cs.lineHeight, background: cs.backgroundColor, borderColor: cs.borderColor, padding: cs.padding }; })(),
      subtaskRowHeight: (() => { const r = drawer.querySelector('.sg-detail-subtask-row'); return r ? Math.round(r.getBoundingClientRect().height) : null; })(),
      sectionGap: (() => { const p = drawer.querySelector('.sg-detail-panel'); return p ? getComputedStyle(p).gap : null; })(),
      sectionDividedPadding: (() => { const sec = drawer.querySelector('.sg-detail-section--divided'); return sec ? getComputedStyle(sec).paddingTop : null; })(),
    };
  })()`);

  // 关闭待办详情抽屉后再打开任务详情侧栏（Owner 点名：任务右侧栏 before/after）
  await evaluate(`(async () => {
    const close = document.querySelector('[data-detail-close]');
    close?.click();
    await new Promise(r=>setTimeout(r,400));
    return Boolean(close);
  })()`);
  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  const taskNav = await clickTab('任务');
  await sleep(250);
  const taskRowClick = await evaluate(`(async () => {
    const row = [...document.querySelectorAll('tr[data-object-row], button[data-object-row]')]
      .find(el => el.getClientRects().length > 0);
    if (!row) return 'no-row';
    row.click();
    await new Promise(r=>setTimeout(r,700));
    return (row.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 24);
  })()`);
  await capture('desktop-1440-task-detail-sidebar', taskNav + ' / ' + taskRowClick);
  report.checks.taskDrawer = await evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    if (!drawer) return { found: false };
    const text = drawer.innerText || '';
    const cs = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, lineHeight: s.lineHeight, weight: s.fontWeight, padding: s.padding }; };
    return {
      found: true,
      textSample: text.slice(0, 500),
      title: cs(drawer.querySelector('#task-detail-title, h1')),
      sectionTitle: cs(drawer.querySelector('.sg-detail-section__title')),
      fieldBox: cs(drawer.querySelector('.sg-detail-field-box')),
      actionBtn: cs(drawer.querySelector('.sg-detail-btn')),
      hasInternalKey: /执行目标 · content/.test(text) || /\bcontent\b/.test(text),
      hasFooterTimestamps: /创建于 \d{4}/.test(text),
      sectionCount: drawer.querySelectorAll('.sg-detail-section').length,
      panelWidth: Math.round((document.querySelector('.sg-detail-drawer-panel')?.getBoundingClientRect().width) || 0),
      headerHeight: Math.round((drawer.querySelector('[data-detail-scaffold-header]')?.getBoundingClientRect().height) || 0),
      overflowMenu: Boolean(drawer.querySelector('[data-detail-overflow-menu]')),
      stickyFooter: Boolean(drawer.querySelector('[data-detail-sticky-footer]')),
      primaryCount: drawer.querySelectorAll('.sg-detail-btn--primary').length,
      ghostCount: drawer.querySelectorAll('.sg-detail-btn--ghost').length,
      proseField: (() => { const t = drawer.querySelector('textarea'); if (!t) return null; const cs = getComputedStyle(t); return { fontSize: cs.fontSize, lineHeight: cs.lineHeight, background: cs.backgroundColor, borderColor: cs.borderColor }; })(),
      sectionDividedPadding: (() => { const sec = drawer.querySelector('.sg-detail-section--divided'); return sec ? getComputedStyle(sec).paddingTop : null; })(),
    };
  })()`);

  await hoverSidebar();
  await clickTab('日历');
  await capture('desktop-1440-calendar', '日历');

  await hoverSidebar();
  await clickTab('检索');
  await capture('desktop-1440-search', '检索');

  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  const ideaNav = await clickTab('灵感');
  await capture('desktop-1440-idea', ideaNav);

  await hoverSidebar();
  const settingsNav = await clickTab('设置');
  await capture('desktop-1440-settings', settingsNav);

  // 设置页紧凑间距 + 字号 computed 实测（PC）
  const measureSettings = async () => evaluate(`(() => {
    const root = document.querySelector('[data-settings-root]');
    if (!root) return null;
    const cs = (el) => { if (!el) return null; const s = getComputedStyle(el); return { padding: s.padding, paddingTop: s.paddingTop, paddingLeft: s.paddingLeft, gap: s.gap, size: s.fontSize, lineHeight: s.lineHeight, minHeight: s.minHeight, height: s.height }; };
    const group = root.querySelector('[data-settings-group]');
    const card = root.querySelector('.sg-settings-card');
    const btn = root.querySelector('.sg-settings-btn');
    const field = root.querySelector('.sg-settings-field') || root.querySelector('[data-settings-root] input');
    const h1 = root.querySelector('[data-mobile-page-title]');
    const h3 = root.querySelector('[data-settings-group] h3');
    return {
      rootGap: getComputedStyle(root).gap,
      groupGap: group ? getComputedStyle(group).gap : null,
      cardPadding: card ? getComputedStyle(card).padding : null,
      cardGap: card ? getComputedStyle(card).gap : null,
      btnPadding: btn ? getComputedStyle(btn).padding : null,
      btnHeight: btn ? Math.round(btn.getBoundingClientRect().height) : null,
      btnFontSize: btn ? getComputedStyle(btn).fontSize : null,
      bodyFont: getComputedStyle(document.documentElement).getPropertyValue('--text-body').trim(),
      titleFont: getComputedStyle(document.documentElement).getPropertyValue('--text-title').trim(),
      heroFont: h1 ? getComputedStyle(h1).fontSize : null,
      fieldCount: root.querySelectorAll('.sg-settings-field').length,
      pageTitleFont: h1 ? getComputedStyle(h1).fontSize : null,
      cardTitleFont: card && card.querySelector('h3') ? getComputedStyle(card.querySelector('h3')).fontSize : (h3 ? getComputedStyle(h3).fontSize : null),
      metaFont: card && card.querySelector('p.text-meta') ? getComputedStyle(card.querySelector('p.text-meta')).fontSize : null,
      spacingTokens: {
        groupGap: getComputedStyle(document.documentElement).getPropertyValue('--sg-settings-group-gap').trim(),
        cardGap: getComputedStyle(document.documentElement).getPropertyValue('--sg-settings-card-gap').trim(),
        btnPy: getComputedStyle(document.documentElement).getPropertyValue('--sg-settings-btn-py').trim(),
        btnPx: getComputedStyle(document.documentElement).getPropertyValue('--sg-settings-btn-px').trim(),
      },
      css: cs(field),
    };
  })()`);
  report.checks.settingsDesktop = await measureSettings();

  // ── 手机 390×844 ─────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await clickMobileTab('capture');
  await capture('mobile-390-home', 'home');
  report.checks.mobileTokens = await evaluate(`(() => {
    const root = getComputedStyle(document.documentElement);
    const pick = (n) => root.getPropertyValue(n).trim();
    return {
      meta: [pick('--text-meta'), pick('--text-meta--line-height')],
      body: [pick('--text-body'), pick('--text-body--line-height')],
      ui: [pick('--text-ui'), pick('--text-ui--line-height')],
      title: [pick('--text-title'), pick('--text-title--line-height')],
      strong: [pick('--text-strong'), pick('--text-strong--line-height')],
      reading: [pick('--text-reading'), pick('--text-reading--line-height')],
      section: [pick('--text-section'), pick('--text-section--line-height')],
      display: [pick('--text-display'), pick('--text-display--line-height')],
      hero: [pick('--text-hero'), pick('--text-hero--line-height')],
      sgDisplay: [pick('--sg-text-display'), pick('--sg-leading-display')],
      fontReady: document.fonts.check('13px Inter'),
      colors: {
        canvas: pick('--sg-canvas'), ink: pick('--sg-ink'), inkSecondary: pick('--sg-ink-secondary'),
        inkMuted: pick('--sg-ink-muted'), inkSubtle: pick('--sg-ink-subtle'),
        accent: pick('--sg-accent'), accentSolid: pick('--sg-accent-solid'),
        surfaceInset: pick('--sg-surface-inset'), line: pick('--sg-line'),
      },
      diff: {
        tabLabelSize: (() => { const el = document.querySelector('[data-mobile-tabbar] button > span:last-child'); return el ? getComputedStyle(el).fontSize : null; })(),
        inputSize: (() => { const el = document.querySelector('input[type=text], input[type=search], textarea'); return el ? getComputedStyle(el).fontSize : null; })(),
        largeTitleSize: (() => { const el = document.querySelector('.sg-large-title'); return el ? getComputedStyle(el).fontSize : null; })(),
      },
    };
  })()`);

  await clickMobileTab('search');
  await capture('mobile-390-search', '检索');

  await clickMobileTab('calendar');
  await capture('mobile-390-calendar', '日历');
  report.checks.calendarMobile = await evaluate(`(() => {
    const agenda = document.querySelector('[data-calendar-mobile-agenda]');
    if (!agenda) return { found: false };
    const circle = document.querySelector('[data-calendar-compact] [data-calendar-date]');
    return {
      found: true,
      rows: agenda.querySelectorAll('[data-calendar-day-item]').length,
      titleText: agenda.querySelector('h3')?.textContent.replace(/\\s+/g,' ').trim() ?? '',
      rowHeight: Math.round((agenda.querySelector('[data-calendar-day-item]')?.getBoundingClientRect().height) || 0),
      rowFont: agenda.querySelector('[data-calendar-day-item] span') ? getComputedStyle(agenda.querySelector('[data-calendar-day-item] span')).fontSize : null,
      circleSize: circle ? Math.round(circle.getBoundingClientRect().width) : null,
    };
  })()`);

  // 点选有议程的日期（12-28）查看当日清单 Sheet
  await evaluate(`(async () => {
    const cell = document.querySelector('[data-calendar-date="2026-12-28"]');
    cell?.click();
    await new Promise(r=>setTimeout(r,550));
    return Boolean(cell);
  })()`);
  await capture('mobile-390-calendar-day-sheet', '12-28 当日清单');
  await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('[data-calendar-day-sheet] button')].find(b => b.textContent.trim() === '关闭');
    btn?.click();
    await new Promise(r=>setTimeout(r,400));
    return Boolean(btn);
  })()`);

  await clickMobileTab('objects');
  await capture('mobile-390-objects', '对象总览');

  await clickStartsWith('待办', '[data-mobile-objects-overview] button');
  await capture('mobile-390-todo', '待办');
  report.checks.mobileTodoLayout = await evaluate(`(() => {
    const row = document.querySelector('[data-todo-table-cards] [data-object-row]');
    if (!row) return { found: false };
    const line = row.querySelector(':scope > div');
    const cb = row.querySelector('button[role=checkbox]');
    const box = cb?.querySelector('span');
    const titleBtn = row.querySelector('button.min-w-0, button.flex-1');
    const titleSpan = titleBtn?.querySelector('span');
    const rect = (el) => el ? el.getBoundingClientRect() : null;
    const cs = (el) => el ? getComputedStyle(el) : null;
    const cards = document.querySelector('[data-todo-table-cards]');
    const pageRoot = document.querySelector('[data-object-page-shell]');
    const content = document.querySelector('[data-object-content]');
    const lineCS = cs(line);
    const titleCS = cs(titleSpan);
    const cbRect = rect(cb), boxRect = rect(box), titleRect = rect(titleSpan), rowRect = rect(row), cardsRect = rect(cards);
    const mainEl = document.querySelector('main');
    return {
      found: true,
      pagePaddingLeft: pageRoot ? cs(pageRoot.parentElement)?.paddingLeft : null,
      mainWidth: mainEl ? Math.round(rect(mainEl).width) : null,
      cardsLeft: cardsRect ? Math.round(cardsRect.left) : null,
      cardsWidth: cardsRect ? Math.round(cardsRect.width) : null,
      rowLeft: rowRect ? Math.round(rowRect.left) : null,
      rowPaddingLeft: lineCS ? lineCS.paddingLeft : null,
      rowPaddingRight: lineCS ? lineCS.paddingRight : null,
      rowGap: lineCS ? lineCS.gap : null,
      checkboxOuter: cbRect ? { w: Math.round(cbRect.width), h: Math.round(cbRect.height) } : null,
      checkboxBox: boxRect ? { w: Math.round(boxRect.width), h: Math.round(boxRect.height) } : null,
      checkboxHitAfter: cb ? getComputedStyle(cb, '::after')?.inset ?? getComputedStyle(cb, '::after')?.left : null,
      titleLeft: titleRect ? Math.round(titleRect.left) : null,
      boxToTitleGapPx: boxRect && titleRect ? Math.round(titleRect.left - boxRect.right) : null,
      titleFont: titleCS ? { size: titleCS.fontSize, lineHeight: titleCS.lineHeight, weight: titleCS.fontWeight } : null,
      metaFont: (() => { const m = row.querySelector('.text-meta'); return m ? { size: getComputedStyle(m).fontSize, lineHeight: getComputedStyle(m).lineHeight } : null; })(),
      visibleContentWidthPx: rowRect && titleRect ? Math.round(titleRect.width) : null,
      cardsFontBody: getComputedStyle(document.documentElement).getPropertyValue('--text-body').trim(),
    };
  })()`);

  // 手机待办详情 Sheet（底部 Sheet 里的右侧栏同源降档）
  const mobileDetail = await evaluate(`(async () => {
    const candidates = [...document.querySelectorAll('button[data-object-row], [data-object-row] button, [data-todo-table-cards] > button')]
      .filter(el => el.getClientRects().length > 0);
    const btn = candidates.find(b => !b.getAttribute('aria-label') && b.textContent.trim().length > 0) || candidates[0];
    if (!btn) return 'no-row';
    btn.click();
    await new Promise(r=>setTimeout(r,700));
    return 'ok';
  })()`);
  await capture('mobile-390-todo-detail-sheet', mobileDetail);
  report.checks.detailSheetMobile = await evaluate(`(() => {
    const sheet = document.querySelector('[data-object-detail-sheet]');
    if (!sheet) return { found: false };
    const text = sheet.innerText || '';
    const cs = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, lineHeight: s.lineHeight, weight: s.fontWeight }; };
    return {
      found: true,
      title: cs(sheet.querySelector('#workspace-title, h1')),
      fieldLabel: cs([...sheet.querySelectorAll('label')].find(l => l.textContent.includes('补充备注'))),
      firstInput: cs([...sheet.querySelectorAll('input, textarea')].find(e => e.getClientRects().length > 0)),
      hasSpecVersion: /v\\d+\\.\\d+\\.\\d+/.test(text),
      hasReadonlyProtoSection: text.includes('自动生成与协议字段') || text.includes('recurrence'),
      sheetRadius: sheet.classList.contains('sg-mobile-sheet') ? getComputedStyle(sheet).borderTopLeftRadius : null,
      handle: (() => { const h = sheet.querySelector('.sg-mobile-sheet__handle'); return h ? { w: Math.round(h.getBoundingClientRect().width), h: Math.round(h.getBoundingClientRect().height) } : null; })(),
      headerHeight: (() => { const h = sheet.querySelector('[data-detail-scaffold-header]'); return h ? Math.round(h.getBoundingClientRect().height) : null; })(),
      stickyFooter: Boolean(sheet.querySelector('[data-detail-sticky-footer]')),
      primaryCount: sheet.querySelectorAll('.sg-detail-btn--primary').length,
      propRowHeight: (() => { const r = sheet.querySelector('.sg-detail-prop'); return r ? Math.round(r.getBoundingClientRect().height) : null; })(),
      proseField: (() => { const t = sheet.querySelector('textarea'); if (!t) return null; const st = getComputedStyle(t); return { size: st.fontSize, lineHeight: st.lineHeight, background: st.backgroundColor }; })(),
    };
  })()`);

  await clickMobileTab('objects');
  await clickStartsWith('任务', '[data-mobile-objects-overview] button');
  const mobileTaskOpen = await evaluate(`(async () => {
    const candidates = [...document.querySelectorAll('button[data-object-row], [data-object-row] button, [data-todo-table-cards] > button')]
      .filter(el => el.getClientRects().length > 0);
    const btn = candidates.find(b => !b.getAttribute('aria-label') && b.textContent.trim().length > 0) || candidates[0];
    if (!btn) return 'no-row';
    btn.click();
    await new Promise(r=>setTimeout(r,700));
    return 'ok';
  })()`);
  await capture('mobile-390-task-detail-sheet', mobileTaskOpen);
  report.checks.taskSheetMobile = await evaluate(`(() => {
    const sheet = document.querySelector('[data-object-detail-sheet]');
    if (!sheet) return { found: false };
    const text = sheet.innerText || '';
    const cs = (el) => { if (!el) return null; const s = getComputedStyle(el); return { size: s.fontSize, lineHeight: s.lineHeight, weight: s.fontWeight }; };
    return {
      found: true,
      title: cs(sheet.querySelector('#task-detail-title, h1')),
      sectionTitle: cs(sheet.querySelector('.sg-detail-section__title')),
      proseField: cs(sheet.querySelector('textarea')),
      hasInternalKey: /执行目标 · content/.test(text),
      hasFooterTimestamps: /创建于 \d{4}/.test(text),
      sheetRadius: sheet.classList.contains('sg-mobile-sheet') ? getComputedStyle(sheet).borderTopLeftRadius : null,
      handle: (() => { const h = sheet.querySelector('.sg-mobile-sheet__handle'); return h ? { w: Math.round(h.getBoundingClientRect().width), h: Math.round(h.getBoundingClientRect().height) } : null; })(),
      headerHeight: (() => { const h = sheet.querySelector('[data-detail-scaffold-header]'); return h ? Math.round(h.getBoundingClientRect().height) : null; })(),
      stickyFooter: Boolean(sheet.querySelector('[data-detail-sticky-footer]')),
      primaryCount: sheet.querySelectorAll('.sg-detail-btn--primary').length,
      propRowHeight: (() => { const r = sheet.querySelector('.sg-detail-prop'); return r ? Math.round(r.getBoundingClientRect().height) : null; })(),
    };
  })()`);

  await clickMobileTab('objects');
  await clickExact('设置', 'button, [role=tab], summary');
  await capture('mobile-390-settings', '设置');
  report.checks.settingsMobile = await measureSettings();

  await clickMobileTab('objects');
  await clickStartsWith('灵感', '[data-mobile-objects-overview] button');
  await capture('mobile-390-idea', '灵感');

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item89v4] wrote metrics.json');
}

main()
  .then(() => { chrome.kill('SIGTERM'); process.exit(0); })
  .catch((err) => { console.error(err); chrome.kill('SIGTERM'); process.exit(1); });
