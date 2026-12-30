/**
 * Item 105 待办看板独立配置 + 表格/新建残留修复 实测（无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离的数据目录> node server.js
 *   npx tsx scripts/seed-board-demo.ts --base-url http://127.0.0.1:3241
 *   node scripts/verify-item105-cdp.mjs --base-url http://127.0.0.1:3241 \
 *        --out docs/design/ui-item105-shots
 *
 * 输出：PC 1440×900 表格/筛选/一行式新建/新建弹窗/看板/看板设置/折叠列 + 手机 390×844
 * 截图 + metrics.json（composer 贴底间距、字号、表格列对齐、列间 hairline、看板列宽/
 * 滚动溢出、checkbox 视觉间距、配置持久化键隔离、lww 隐藏、快捷筛选可用性）。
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item105-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9400 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item105-cdp-${Date.now()}`);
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
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      `eval failed: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}\n${expression}`
    );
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
  await send('Page.navigate', { url: `${baseUrl}/?item105=${tag}` });
  await sleep(2400);
  await evaluate(
    `(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`
  );
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1200, y: 860, button: 'none', buttons: 0 });
  await sleep(220);
};
const clickByAttr = (selector) =>
  evaluate(`(async () => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    await new Promise(r => setTimeout(r, 450));
    return true;
  })()`);
const clickTextIn = (rootSelector, text) =>
  evaluate(`(async () => {
    const norm = (s) => (s || '').replace(/\s+/g, '').trim();
    const root = document.querySelector(${JSON.stringify(rootSelector)}) || document;
    const el = [...root.querySelectorAll('button,[role=tab]')].find(
      e => norm(e.textContent) === norm(${JSON.stringify(text)}) || norm(e.getAttribute('aria-label')) === norm(${JSON.stringify(text)})
    );
    if (!el) return false;
    el.click();
    await new Promise(r => setTimeout(r, 500));
    return true;
  })()`);
const setInputValue = (selector, value) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
const pressKey = async (key, code = key, vk = 13) => {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
  });
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: vk,
    nativeVirtualKeyCode: vk,
  });
  await sleep(320);
};

async function openTodoDesktop() {
  await hoverSidebar();
  const nav = await evaluate(`(async () => {
    const el = document.querySelector('aside [role=tab][aria-label="待办"]');
    if (!el) return 'no-todo-tab';
    el.click();
    await new Promise(r => setTimeout(r, 650));
    return el.getAttribute('aria-label');
  })()`);
  await moveAway();
  return nav;
}

const tableMetrics = () => evaluate(`(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
  const table = document.querySelector('[data-object-table]');
  if (!table) return { found: false };
  const ths = [...table.querySelectorAll('thead th')];
  const firstRow = table.querySelector('tbody tr[data-object-row]');
  const tds = firstRow ? [...firstRow.querySelectorAll('td')] : [];
  return {
    found: true,
    headers: ths.map((th) => ({
      id: th.getAttribute('data-sortable-column'),
      align: th.getAttribute('data-column-align'),
      textAlign: getComputedStyle(th).textAlign,
      borderRight: getComputedStyle(th).borderRightWidth + ' ' + getComputedStyle(th).borderRightStyle,
    })),
    cells: tds.map((td) => ({
      textAlign: getComputedStyle(td).textAlign,
      borderRight: getComputedStyle(td).borderRightWidth + ' ' + getComputedStyle(td).borderRightStyle,
      fontVariantNumeric: getComputedStyle(td).fontVariantNumeric,
    })),
    widths: [...table.querySelectorAll('colgroup col')].map((c) => c.style.width),
    resize: [...table.querySelectorAll('[data-column-resize]')].map((h) => {
      const bar = h.firstElementChild;
      return {
        key: h.getAttribute('data-column-resize'),
        barH: bar ? Math.round(bar.getBoundingClientRect().height) : null,
        barBg: bar ? getComputedStyle(bar).backgroundColor : null,
      };
    }),
    scroll: { sw: table.scrollWidth, cw: table.clientWidth },
  };
})()`);

const layoutMetrics = () => evaluate(`(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
  const main = document.querySelector('main');
  const content = document.querySelector('[data-object-content]');
  const composer = document.querySelector('[data-scope-kind]');
  const shell = composer?.querySelector('.sg-composer-shell');
  const textarea = composer?.querySelector('textarea');
  const pane = document.querySelector('.sg-view-pane:not([hidden])');
  const cs = textarea ? getComputedStyle(textarea) : null;
  return {
    vh: window.innerHeight,
    mainPaddingBottom: main ? getComputedStyle(main).paddingBottom : null,
    main: r(main),
    pane: r(pane),
    content: content ? { ...r(content), sw: content.scrollWidth, cw: content.clientWidth, sh: content.scrollHeight, ch: content.clientHeight } : null,
    composerOuter: r(composer),
    composerShell: r(shell),
    textarea: r(textarea),
    textareaFontSize: cs?.fontSize,
    textareaLineHeight: cs?.lineHeight,
    gapBottom: composer ? Math.round(window.innerHeight - composer.getBoundingClientRect().bottom) : null,
    shellGapBottom: shell ? Math.round(window.innerHeight - shell.getBoundingClientRect().bottom) : null,
  };
})()`);

const quickAddMetrics = () => evaluate(`(() => {
  const el = document.querySelector('[data-todo-quick-add]');
  if (!el) return { found: false };
  const input = el.querySelector('[data-todo-quick-add-input]');
  const options = el.querySelector('[data-todo-quick-add-options]');
  return {
    found: true,
    rect: (() => { const b = el.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height), bottom: Math.round(b.bottom) }; })(),
    expanded: el.getAttribute('data-todo-quick-add-expanded') === 'true',
    hasOptions: Boolean(options),
    inputFocused: document.activeElement === input,
    inputFont: input ? getComputedStyle(input).fontSize : null,
    placeholder: input?.getAttribute('placeholder') ?? null,
  };
})()`);

const boardMetrics = () => evaluate(`(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const board = document.querySelector('[data-todo-board]');
  const scroll = document.querySelector('[data-board-scroll]');
  const content = document.querySelector('[data-object-content]');
  const cols = [...document.querySelectorAll('[data-board-column]')];
  const card = document.querySelector('[data-board-card]');
  const cb = card?.querySelector('[role=checkbox]');
  const cbInner = cb?.querySelector('span');
  const title = card?.querySelector('h3');
  const desc = card?.querySelector('[data-board-card-desc]');
  const gap = cbInner && title ? Math.round(title.getBoundingClientRect().x - cbInner.getBoundingClientRect().right) : null;
  return {
    found: Boolean(board),
    board: r(board),
    scroll: r(scroll),
    scrollCls: scroll?.className ?? null,
    content: content ? { sw: content.scrollWidth, cw: content.clientWidth, sh: content.scrollHeight, ch: content.clientHeight } : null,
    doc: { sw: document.documentElement.scrollWidth, winW: window.innerWidth },
    cols: cols.map((c) => ({ id: c.getAttribute('data-board-column'), ...r(c), collapsed: c.getAttribute('data-board-collapsed') })),
    card: r(card),
    cardClass: card?.className ?? null,
    checkboxOuter: r(cb),
    checkboxInner: r(cbInner),
    checkboxTitleGap: gap,
    titleFont: title ? getComputedStyle(title).fontSize : null,
    desc: desc ? { text: desc.textContent.trim().slice(0, 40), truncated: desc.scrollWidth > desc.clientWidth + 1, lines: Math.round(desc.getBoundingClientRect().height / parseFloat(getComputedStyle(desc).lineHeight)) } : null,
    hasMeta: Boolean(card?.querySelector('[data-priority-flag], [data-card-subtask-toggle]')),
    hasTags: Boolean(card?.querySelector('[data-board-card-tags]')),
    wip: cols.map((c) => {
      const span = c.querySelector('[data-board-wip]');
      return span ? { id: c.getAttribute('data-board-column'), text: span.textContent.trim(), exceeded: span.getAttribute('data-board-wip-exceeded') } : null;
    }).filter(Boolean),
    colToggles: cols.map((c) => Boolean(c.querySelector('[data-board-column-toggle]'))),
  };
})()`);

const modalMetrics = () => evaluate(`(() => {
  const dlg = document.querySelector('[role=dialog]');
  if (!dlg) return { found: false };
  const text = dlg.textContent.replace(/\s+/g, ' ').trim();
  const inputs = [...dlg.querySelectorAll('input:not([type=checkbox]):not([type=radio]),textarea,select')].map((i) => ({
    tag: i.tagName,
    fs: getComputedStyle(i).fontSize,
  }));
  const labels = [...dlg.querySelectorAll('label')].map((l) => l.textContent.replace(/\s+/g, ' ').trim());
  return {
    found: true,
    inputs,
    labels,
    hasLww: /\\b(lww|crdt|append|immutable)\\b/i.test(text),
    rawKeys: labels.filter((l) => /[a-z]{3,}_[a-z_]+/.test(l)),
    rect: (() => { const b = dlg.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })(),
  };
})()`);

async function main() {
  let wsUrl;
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
  const capture = async (name, note) => {
    await moveAway();
    await sleep(180);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item105] shot ${name}: ${note}`);
  };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  // 清掉旧偏好（隔离环境也确保可重复运行）
  await evaluate(
    `(() => { localStorage.removeItem('shiguang_board_todo'); localStorage.removeItem('shiguang_columns_todo'); localStorage.removeItem('shiguang_filters_urn:shiguang:object:todo:1'); localStorage.removeItem('shiguang_view_urn:shiguang:object:todo:1'); localStorage.removeItem('shiguang_todo_sort'); return true; })()`
  );
  await load('desktop-fresh');
  report.checks.nav = await openTodoDesktop();

  // 1) 表格视图：composer 贴底 + 字号 + 对齐 + 列间 hairline + 快捷筛选 + 一行式新建
  const table = await tableMetrics();
  const layout = await layoutMetrics();
  const quick = await quickAddMetrics();
  const quickFilters = await evaluate(`(() => {
    const bar = document.querySelector('[data-todo-quick-filters]');
    if (!bar) return { found: false };
    const chips = [...bar.querySelectorAll('[data-todo-quick-status]')].map((b) => ({
      value: b.getAttribute('data-todo-quick-status'),
      text: b.textContent.trim(),
      pressed: b.getAttribute('aria-pressed'),
      fontSize: getComputedStyle(b).fontSize,
    }));
    const pri = bar.querySelector('[data-filter-select="todo-priority-quick"] button');
    return {
      found: true,
      chips,
      hasPrioritySelect: Boolean(pri),
      priorityText: pri?.textContent.trim() ?? null,
      rect: (() => { const b = bar.getBoundingClientRect(); return { y: Math.round(b.y), h: Math.round(b.height) }; })(),
    };
  })()`);
  report.checks.table = table;
  report.checks.layout = layout;
  report.checks.quickAdd = quick;
  report.checks.quickFilters = quickFilters;
  await capture(
    'desktop-1440-todo-table',
    '表格视图：快捷筛选一行可见 + 列对齐 + 列间 hairline + 底部一行式新建 + composer 贴底'
  );

  // 2) 快捷筛选：点「已完成」→ 计数 & 生效 chips；再点「全部」清空
  await clickByAttr('[data-todo-quick-status="done"]');
  const filteredDone = await evaluate(`(() => {
    const rows = document.querySelectorAll('[data-object-table] tbody tr[data-object-row]');
    const chips = [...document.querySelectorAll('[data-filter-chip]')].map((c) => c.textContent.trim());
    const badge = document.querySelector('[data-list-tools-trigger] span.tabular-nums, [data-list-tools-trigger] .rounded-full');
    const empty = document.querySelector('[data-object-content]')?.textContent.includes('没有已完成的待办');
    return { rowCount: rows.length, chips, activeBadge: badge?.textContent.trim() ?? null, empty: Boolean(empty) };
  })()`);
  report.checks.filterDoneApplied = filteredDone;
  await capture('desktop-1440-quick-filter-done', '快捷筛选「已完成」：列表收窄 + 生效条件 chip + 激活数量徽标');

  // 优先级快捷下拉
  await evaluate(`(() => { const b = document.querySelector('[data-todo-quick-filters] [data-filter-select="todo-priority-quick"] button'); b && b.click(); return true; })()`);
  await sleep(350);
  const priorityMenu = await evaluate(`(() => {
    const opts = [...document.querySelectorAll('[role=listbox] [role=option]')].map((o) => o.textContent.trim());
    return { opts };
  })()`);
  await capture('desktop-1440-quick-filter-priority', '优先级快捷下拉（同一行可见，非侧边栏）');
  await evaluate(`(() => { const o = [...document.querySelectorAll('[role=listbox] [role=option]')].find(e => e.textContent.trim().startsWith('高')); o && o.click(); return true; })()`);
  await sleep(300);
  report.checks.filterPriorityApplied = await evaluate(`(() => ({
    activeBadge: document.querySelector('[data-list-tools-trigger] .rounded-full')?.textContent.trim() ?? null,
    chips: [...document.querySelectorAll('[data-filter-chip]')].map((c) => c.textContent.trim()),
  }))()`);
  // 快速清空（清除全部）
  await clickByAttr('[data-filter-clear-all]');
  const cleared = await evaluate(`(() => ({
    chips: document.querySelectorAll('[data-filter-chip]').length,
    allPressed: document.querySelector('[data-todo-quick-status="all"]')?.getAttribute('aria-pressed'),
  }))()`);
  report.checks.filterCleared = cleared;
  report.checks.priorityMenu = priorityMenu;

  // 3) 一行式新建：点「新建待办」→ 展开 + 聚焦；填写后 Enter 创建
  await clickByAttr('[data-todo-create]');
  await sleep(300);
  const quickExpanded = await quickAddMetrics();
  report.checks.quickAddAfterButton = quickExpanded;
  const beforeCount = Number(await evaluate(`document.querySelectorAll('[data-object-table] tbody tr[data-object-row]').length`));
  console.log('[item105] beforeCount', beforeCount);
  await setInputValue('[data-todo-quick-add-input]', 'Item105 一行式新建验证');
  await setInputValue('[data-todo-quick-add-due]', '2027-01-20T09:00');
  await setInputValue('[data-todo-quick-add-tags]', '验收, 看板');
  await evaluate(`(() => { const b = [...document.querySelectorAll('[data-priority-picker] button[data-priority-option]')].find(e => e.getAttribute('data-priority-option') === 'high'); b && b.click(); return true; })()`);
  await sleep(250);
  await capture('desktop-1440-quickadd-expanded', '表格底部一行式新建：聚焦展开优先级/截止/标签；Enter 创建');
  await evaluate(`(() => { document.querySelector('[data-todo-quick-add-input]')?.focus(); return true; })()`);
  await pressKey('Enter');
  await sleep(900);
  const afterCreate = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-object-table] tbody tr[data-object-row]')];
    const hit = rows.find((r) => r.textContent.includes('Item105 一行式新建验证'));
    const input = document.querySelector('[data-todo-quick-add-input]');
    return {
      before: ${beforeCount},
      after: rows.length,
      found: Boolean(hit),
      hitText: hit?.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) ?? null,
      inputCleared: (input?.value ?? '') === '',
      quickAddExpanded: document.querySelector('[data-todo-quick-add]')?.getAttribute('data-todo-quick-add-expanded'),
    };
  })()`);
  report.checks.quickAddCreated = afterCreate;
  await capture('desktop-1440-quickadd-created', 'Enter 创建成功：新待办出现在列表且输入框清空（不跳转）');

  // 4) 新建对象弹窗（看板视图按钮触发）：字号统一 body 13 / 无 lww / 无内部 key
  await clickTextIn('[data-object-toolbar]', '看板');
  await sleep(700);
  const boardInitial = await boardMetrics();
  report.checks.board = boardInitial;
  await capture('desktop-1440-todo-board', '看板视图：列等宽自适应 + 卡片层级统一（勾选+标题/元信息/标签/描述）+ 看板设置入口');

  await clickByAttr('[data-todo-create]');
  await sleep(500);
  report.checks.modal = await modalMetrics();
  await capture('desktop-1440-new-todo-modal', '新建对象弹窗：输入统一 13px body 档、无 lww / 无内部 key');
  await evaluate(`(() => { const b = document.querySelector('[role=dialog] button[aria-label="关闭"]'); b && b.click(); return true; })()`);
  await sleep(350);

  // 5) 看板设置：独立偏好（卡片字段/密度/WIP/列显隐顺序/折叠）
  await clickByAttr('[data-board-config-trigger]');
  report.checks.boardConfigPanel = await evaluate(`(() => {
    const p = document.querySelector('[data-board-config-panel]');
    if (!p) return { found: false };
    const r = p.getBoundingClientRect();
    return {
      found: true,
      rect: { w: Math.round(r.width), h: Math.round(r.height) },
      sections: [...p.querySelectorAll('[data-board-config-section]')].map((s) => s.getAttribute('data-board-config-section')),
      fields: [...p.querySelectorAll('[data-board-config-field]')].map((f) => f.getAttribute('data-board-config-field')),
      wips: [...p.querySelectorAll('[data-board-config-wip]')].map((i) => i.getAttribute('data-board-config-wip')),
      attachedToBody: p.parentElement === document.body || !p.closest('[data-todo-board]'),
    };
  })()`);
  await capture('desktop-1440-board-config', '看板设置（与表格设置独立）：列显隐/顺序/WIP、卡片字段、密度、恢复默认');

  const columnsStorageBefore = await evaluate(`localStorage.getItem('shiguang_columns_todo')`);
  // 勾选掉「描述摘要」+ 设置紧凑密度 + WIP 上限 1
  await clickByAttr('[data-board-config-field="description"] [role=checkbox]');
  await clickByAttr('[data-board-config-density="compact"]');
  await setInputValue('[data-board-config-wip="open"]', '1');
  await sleep(350);
  const prefsAfter = await evaluate(`(() => ({
    board: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null'),
    columns: localStorage.getItem('shiguang_columns_todo'),
  }))()`);
  report.checks.boardPrefsAfterConfig = prefsAfter;
  report.checks.columnsStorageBefore = columnsStorageBefore;
  // 关闭面板后看卡片变化
  await clickByAttr('[data-board-config-collapse]');
  await sleep(300);
  const boardAfterConfig = await boardMetrics();
  report.checks.boardAfterConfig = boardAfterConfig;
  await capture('desktop-1440-board-configured', '看板配置生效：隐藏描述摘要 + 紧凑密度 + 未开始列 WIP 1（超限提示）');

  // 列折叠（列头 chevron）+ 持久化
  await clickByAttr('[data-board-column-toggle="done"]');
  await sleep(350);
  const collapsedState = await evaluate(`(() => {
    const col = document.querySelector('[data-board-column="done"]');
    return {
      collapsed: col?.getAttribute('data-board-collapsed'),
      cards: col?.querySelectorAll('[data-board-card]').length ?? 0,
      stored: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null')?.collapsedColumns ?? [],
    };
  })()`);
  report.checks.boardCollapsed = collapsedState;
  await capture('desktop-1440-board-collapsed', '列折叠：已完成列折叠后不渲染卡片并持久化 collapsedColumns');

  // 6) 切回表格：表格设置仍在、看板设置隐藏、表格偏好不受看板偏好影响（反向验证）
  await clickTextIn('[data-object-toolbar]', '表格');
  await sleep(650);
  const backToTable = await evaluate(`(() => ({
    hasTableConfig: Boolean(document.querySelector('[data-table-config-trigger]')),
    hasBoardConfig: Boolean(document.querySelector('[data-board-config-trigger]')),
    boardPrefs: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null'),
    columnsPrefs: localStorage.getItem('shiguang_columns_todo'),
    table: Boolean(document.querySelector('[data-object-table]')),
  }))()`);
  report.checks.backToTable = backToTable;
  // 刷新看板偏好保持、表格仍无 board 污染
  await load('desktop-reload');
  await openTodoDesktop();
  await clickTextIn('[data-object-toolbar]', '看板');
  await sleep(650);
  const afterReload = await boardMetrics();
  const reloadPrefs = await evaluate(`(() => ({
    board: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null'),
    columns: localStorage.getItem('shiguang_columns_todo'),
  }))()`);
  report.checks.boardAfterReload = { ...afterReload, prefs: reloadPrefs };
  await capture('desktop-1440-board-reloaded', '刷新后看板偏好保持（shiguang_board_todo），与表格列偏好隔离');

  // 恢复默认（清理环境以便手机截图）
  await clickByAttr('[data-board-config-trigger]');
  await clickByAttr('[data-board-config-reset]');
  await sleep(400);
  // reset 会关闭面板；若有残留弹层一并关闭
  await evaluate(`(() => { const b = document.querySelector('[data-board-config-collapse]') || document.querySelector('[role=dialog] button[aria-label="关闭"]'); b && b.click(); return true; })()`);
  await sleep(300);
  await capture('desktop-1440-board-default-restored', '恢复默认看板设置后的看板（列顺序/字段/密度复位）');

  // ── 手机 390×844 ─────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await evaluate(
    `(() => { localStorage.removeItem('shiguang_board_todo'); localStorage.removeItem('shiguang_columns_todo'); localStorage.removeItem('shiguang_view_urn:shiguang:object:todo:1'); localStorage.removeItem('shiguang_filters_urn:shiguang:object:todo:1'); return true; })()`
  );
  await load('mobile-fresh');
  // 手机端底部 Tab：记录/检索/日历/对象 -> 对象总览 -> 待办
  await clickByAttr('[data-mobile-tab="objects"]');
  await evaluate(`(async () => {
    const el = document.querySelector('[data-mobile-object-type="todo"]');
    if (el) { el.click(); await new Promise(r => setTimeout(r, 600)); }
    return Boolean(el);
  })()`);
  await sleep(500);
  const mobileMetrics = await evaluate(`(() => {
    const cards = document.querySelector('[data-todo-table-cards]');
    const row = cards?.querySelector('[data-object-row]');
    const cb = row?.querySelector('[role=checkbox]');
    const cbInner = cb?.querySelector('span');
    const title = row?.querySelector('.text-title');
    const quick = document.querySelector('[data-todo-quick-add]');
    const fab = document.querySelector('[data-mobile-composer-fab]');
    const gap = cbInner && title ? Math.round(title.getBoundingClientRect().x - cbInner.getBoundingClientRect().right) : null;
    return {
      cards: Boolean(cards),
      rowHeight: row ? Math.round(row.getBoundingClientRect().height) : null,
      checkboxOuter: cb ? Math.round(cb.getBoundingClientRect().width) : null,
      checkboxInner: cbInner ? Math.round(cbInner.getBoundingClientRect().width) : null,
      checkboxTitleGap: gap,
      quickAdd: quick ? { h: Math.round(quick.getBoundingClientRect().height), inputFont: getComputedStyle(quick.querySelector('input')).fontSize } : null,
      fab: Boolean(fab),
      doc: { sw: document.documentElement.scrollWidth, winW: window.innerWidth },
    };
  })()`);
  report.checks.mobileTable = mobileMetrics;
  await capture('mobile-390-todo-table', '手机 390：待办卡片行 + 一行式新建 + checkbox 视觉间距 6px');

  // 手机看板
  await clickTextIn('[data-object-toolbar]', '看板');
  await sleep(700);
  const mobileBoard = await boardMetrics();
  report.checks.mobileBoard = mobileBoard;
  await capture('mobile-390-todo-board', '手机 390：看板列自适应 / 卡片层级 / checkbox 间距 6px');
  await clickByAttr('[data-board-config-trigger]');
  await sleep(400);
  report.checks.mobileBoardConfig = await evaluate(`(() => {
    const sheet = document.querySelector('[data-board-config-sheet]');
    return { sheet: Boolean(sheet), trigger: Boolean(document.querySelector('[data-board-config-trigger]')) };
  })()`);
  await capture('mobile-390-board-config-sheet', '手机 390：看板设置走共享 MobileSheet');

  // ── 汇总 checks：全部关键不变量 ──────────────────────────────
  const checks = report.checks;
  const results = {
    '1_boardConfigIndependent':
      Boolean(checks.boardConfigPanel?.found) &&
      checks.boardPrefsAfterConfig?.board?.density === 'compact' &&
      checks.boardPrefsAfterConfig?.board?.cardFields?.description === false &&
      checks.boardPrefsAfterConfig?.board?.wipLimit?.open === 1 &&
      checks.columnsStorageBefore === null &&
      checks.boardPrefsAfterConfig?.columns === null &&
      checks.backToTable?.hasTableConfig === true &&
      checks.backToTable?.hasBoardConfig === false &&
      checks.backToTable?.boardPrefs?.density === 'compact' &&
      checks.boardAfterReload?.prefs?.board?.density === 'compact' &&
      checks.boardAfterReload?.prefs?.columns === null &&
      checks.mobileBoardConfig?.sheet === true,
    '2_boardLayoutNoDoubleScroll':
      checks.board?.found === true &&
      checks.board?.content?.sw <= checks.board?.content?.cw + 1 &&
      checks.board?.doc?.sw <= checks.board?.doc?.winW + 1 &&
      checks.board?.cols?.length === 4 &&
      checks.board?.cols?.every((c) => c.w >= 272 && c.w <= 420) &&
      checks.board?.colToggles?.every(Boolean) === true &&
      checks.boardAfterConfig?.wip?.some((w) => /\/1/.test(w.text) && w.exceeded === 'true') &&
      checks.mobileBoard?.content?.sw <= checks.mobileBoard?.content?.cw + 1,
    '3_cardHierarchy':
      checks.board?.hasMeta === true &&
      checks.board?.hasTags === true &&
      checks.board?.checkboxTitleGap === 6 &&
      checks.board?.titleFont === '15px' &&
      checks.board?.cardClass?.includes('gap-2') === true &&
      checks.boardAfterConfig?.cardClass?.includes('gap-1') === true &&
      checks.boardAfterConfig?.desc === null &&
      checks.mobileBoard?.checkboxTitleGap === 6 &&
      checks.mobileBoard?.checkboxInner?.w === 16,
    '4_checkboxSize':
      checks.board?.checkboxInner?.w === 16 &&
      checks.board?.checkboxInner?.h === 16 &&
      checks.board?.checkboxTitleGap === 6 &&
      checks.mobileBoard?.checkboxOuter?.w === 20 &&
      checks.mobileBoard?.checkboxInner?.w === 16 &&
      checks.mobileBoard?.checkboxTitleGap === 6 &&
      checks.mobileTable?.checkboxTitleGap === 6 &&
      checks.boardAfterConfig?.checkboxTitleGap === 6,
    '5_boardPrefsPersist':
      checks.boardCollapsed?.collapsed === 'true' &&
      checks.boardCollapsed?.cards === 0 &&
      checks.boardCollapsed?.stored?.includes('done') === true &&
      checks.boardAfterReload?.cols?.some((c) => c.id === 'done' && c.collapsed === 'true') === true,
    '6_composerPinnedBottom':
      checks.layout?.gapBottom <= 16 &&
      checks.layout?.shellGapBottom <= 16 &&
      checks.layout?.mainPaddingBottom === '16px' &&
      checks.layout?.textareaFontSize === '13px' &&
      checks.layout?.textareaLineHeight === '21.125px',
    '7_quickFilters':
      checks.quickFilters?.found === true &&
      checks.quickFilters?.chips?.length === 5 &&
      checks.quickFilters?.hasPrioritySelect === true &&
      checks.filterDoneApplied?.chips?.some((c) => c.includes('已完成')) === true &&
      checks.filterDoneApplied?.activeBadge === '1' &&
      checks.filterCleared?.chips === 0 &&
      checks.filterCleared?.allPressed === 'true',
    '8_newTodoModalAndQuickAdd':
      checks.modal?.found === true &&
      checks.modal?.hasLww === false &&
      checks.modal?.rawKeys?.length === 0 &&
      checks.modal?.inputs?.every((i) => i.fs === '13px') === true &&
      checks.quickAdd?.found === true &&
      checks.quickAddAfterButton?.expanded === true &&
      checks.quickAddCreated?.found === true &&
      checks.quickAddCreated?.after === checks.quickAddCreated?.before + 1 &&
      checks.quickAddCreated?.inputCleared === true &&
      checks.mobileTable?.quickAdd?.inputFont === '16px',
    '9_columnAlignment':
      checks.table?.found === true &&
      checks.table?.headers?.find((h) => h.id === 'title')?.align === 'left' &&
      checks.table?.headers?.find((h) => h.id === 'status')?.align === 'center' &&
      checks.table?.headers?.find((h) => h.id === 'priority')?.align === 'center' &&
      checks.table?.headers?.find((h) => h.id === 'due')?.align === 'right' &&
      checks.table?.headers?.find((h) => h.id === 'subtasks')?.align === 'right' &&
      checks.table?.headers?.find((h) => h.id === 'title')?.textAlign === 'left' &&
      checks.table?.headers?.find((h) => h.id === 'status')?.textAlign === 'center' &&
      checks.table?.headers?.find((h) => h.id === 'due')?.textAlign === 'right' &&
      checks.table?.cells?.some((c) => c.textAlign === 'left') &&
      checks.table?.cells?.some((c) => c.textAlign === 'center') &&
      checks.table?.cells?.some((c) => c.textAlign === 'right' && c.fontVariantNumeric.includes('tabular-nums')) === true &&
      checks.table?.headers?.slice(0, -1)?.every((h) => h.borderRight.startsWith('1px')) === true &&
      checks.table?.cells?.slice(0, -1)?.every((c) => c.borderRight.startsWith('1px')) === true &&
      checks.table?.resize?.every((r) => r.barH >= 20) === true,
  };
  report.results = results;
  report.ok = Object.values(results).every(Boolean);
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item105] results:', JSON.stringify(results, null, 2));
  console.log('[item105] ok:', report.ok);
  chrome.kill();
  process.exit(report.ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error('[item105] failed:', err);
  try {
    chrome.kill();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
