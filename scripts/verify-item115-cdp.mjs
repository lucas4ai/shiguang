/**
 * Item 115 实测（无依赖 CDP 脚本）：看板卡片精简 + 配置补齐 / 表格列界与日期对齐 /
 * 新建统一复合输入 + 去技术提示 / 关系健壮性。
 *
 * 用法：
 *   pnpm build
 *   PORT=3257 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离的数据目录> node server.js
 *   npx tsx scripts/seed-board-demo.ts --base-url http://127.0.0.1:3257
 *   node scripts/verify-item115-cdp.mjs --base-url http://127.0.0.1:3257 \
 *        --out docs/design/ui-item115-shots
 *
 * 输出：PC 1440×900 + 手机 390×844 截图 + metrics.json
 * （卡片高、列宽预设/拖拽/持久化、空列占位、折叠列禁用提示、列界实测对比、
 *  日期列对齐实测、看板新建一行输入、弹窗无 ISO/RFC3339 文案、标题随规格）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3257');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item115-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9400 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item115-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item115=${tag}` });
  await sleep(2500);
  await evaluate(
    `(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`
  );
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1400, y: 880, button: 'none', buttons: 0 });
  await sleep(200);
};
const hoverAt = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
  await sleep(260);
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
    const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
    const root = document.querySelector(${JSON.stringify(rootSelector)}) || document;
    const el = [...root.querySelectorAll('button,[role=tab],a')].find(
      e => norm(e.textContent) === norm(${JSON.stringify(text)}) || norm(e.getAttribute('aria-label')) === norm(${JSON.stringify(text)})
    );
    if (!el) return false;
    el.click();
    await new Promise(r => setTimeout(r, 500));
    return true;
  })()`);
const clickSelectorByText = (selector, text) =>
  evaluate(`(async () => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.trim() === ${JSON.stringify(text)});
    if (!el) return false;
    el.click();
    await new Promise(r => setTimeout(r, 450));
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
  await sleep(360);
};
const openObjectPage = async (label) => {
  await hoverSidebar();
  const nav = await evaluate(`(async () => {
    const el = [...document.querySelectorAll('aside [role=tab]')].find(e => e.getAttribute('aria-label') === ${JSON.stringify(label)});
    if (!el) return 'no-tab:' + ${JSON.stringify(label)};
    el.click();
    await new Promise(r => setTimeout(r, 700));
    return el.getAttribute('aria-label');
  })()`);
  await moveAway();
  return nav;
};

/** 额外演示数据（账单 / 剪藏），用于日期列对齐实测（幂等）。 */
async function seedExtra() {
  const objects = [
    {
      object_id: 'item115_bill_1',
      spec_urn: 'urn:shiguang:object:bill:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: ['订阅'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: '云服务器年费',
        amount: 1288,
        currency: 'CNY',
        billing_cycle: 'yearly',
        due_at: '2027-01-20',
        status: 'unpaid',
        category: '服务器',
        account: '公司卡',
        auto_renew: true,
        reminder_at: null,
        notes: '',
      },
      field_locks: {},
      version_hlc: '2026-03-01T09:00:00.000Z-0000-item115',
      created_at: '2026-03-01T09:00:00.000Z',
      updated_at: '2026-03-01T09:00:00.000Z',
    },
    {
      object_id: 'item115_clip_1',
      spec_urn: 'urn:shiguang:object:clip:1',
      schema_version: '1.0.0',
      raw_entry_ids: [],
      tags: ['阅读'],
      privacy: { local_only: false, allow_vector: true },
      payload: {
        title: 'Local-first 软件的设计原则',
        source_url: 'https://example.com/local-first',
        site_name: 'Example',
        content: '正文',
        key_points: ['离线优先'],
        captured_at: '2026-03-02T08:30:00+08:00',
        progress: null,
      },
      field_locks: {},
      version_hlc: '2026-03-02T08:30:00.000Z-0000-item115',
      created_at: '2026-03-02T08:30:00.000Z',
      updated_at: '2026-03-02T08:30:00.000Z',
    },
  ];
  for (const obj of objects) {
    await fetch(`${baseUrl}/api/repo/objects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(obj),
    }).catch(() => {});
  }
}

const borderMetrics = () => evaluate(`(() => {
  const table = document.querySelector('[data-object-table]');
  if (!table) return { found: false };
  const ths = [...table.querySelectorAll('thead th')];
  const firstRow = table.querySelector('tbody tr[data-object-row]');
  const tds = firstRow ? [...firstRow.querySelectorAll('td')] : [];
  const read = (el) => {
    const cs = getComputedStyle(el);
    return { color: cs.borderRightColor, width: cs.borderRightWidth, style: cs.borderRightStyle };
  };
  return {
    found: true,
    headers: ths.map((th) => ({
      id: th.getAttribute('data-sortable-column'),
      align: th.getAttribute('data-column-align'),
      textAlign: getComputedStyle(th).textAlign,
      border: read(th),
    })),
    cells: tds.map((td) => ({
      textAlign: getComputedStyle(td).textAlign,
      fontVariantNumeric: getComputedStyle(td).fontVariantNumeric,
      border: read(td),
    })),
  };
})()`);

const boardMetrics = () => evaluate(`(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
  const board = document.querySelector('[data-todo-board]');
  const scroll = document.querySelector('[data-board-scroll]');
  const content = document.querySelector('[data-object-content]');
  const cols = [...document.querySelectorAll('[data-board-column]')];
  const wrappers = [...document.querySelectorAll('[data-board-column-wrapper]')];
  const cards = [...document.querySelectorAll('[data-board-card]')];
  const card = cards[0];
  const cardText = card ? card.textContent.replace(/\\s+/g, ' ').trim() : null;
  return {
    found: Boolean(board),
    board: r(board),
    scroll: r(scroll),
    content: content ? { sw: content.scrollWidth, cw: content.clientWidth, sh: content.scrollHeight, ch: content.clientHeight } : null,
    doc: { sw: document.documentElement.scrollWidth, winW: window.innerWidth },
    cols: cols.map((c) => ({
      id: c.getAttribute('data-board-column'),
      ...r(c),
      collapsed: c.getAttribute('data-board-collapsed'),
      emptyText: c.querySelector('p')?.textContent?.trim() ?? null,
      cards: c.querySelectorAll('[data-board-card]').length,
      collapsedHint: c.querySelector('[data-board-collapsed-hint]')?.textContent?.trim() ?? null,
    })),
    wrappers: wrappers.map((w) => ({ id: w.getAttribute('data-board-column-wrapper'), width: w.getAttribute('data-board-column-width'), ...r(w) })),
    cardCount: cards.length,
    cardHeights: cards.map((c) => Math.round(c.getBoundingClientRect().height)),
    maxCardHeight: cards.length ? Math.max(...cards.map((c) => Math.round(c.getBoundingClientRect().height))) : null,
    cardBlocks: card ? {
      title: Boolean(card.querySelector('h3')),
      meta: Boolean(card.querySelector('[data-priority-flag], [data-card-subtask-toggle]')),
      tags: Boolean(card.querySelector('[data-board-card-tags]')),
      desc: Boolean(card.querySelector('[data-board-card-desc]')),
      alwaysActions: card.querySelectorAll('[data-card-action]').length,
    } : null,
    menuTriggerCount: document.querySelectorAll('[data-card-menu-trigger]').length,
    resizerCount: document.querySelectorAll('[data-board-column-resizer]').length,
    cardText,
  };
})()`);

const modalMetrics = () => evaluate(`(() => {
  const dlg = document.querySelector('[role=dialog]');
  if (!dlg) return { found: false };
  const text = dlg.textContent.replace(/\\s+/g, ' ').trim();
  return {
    found: true,
    heading: dlg.querySelector('h2')?.textContent?.trim() ?? null,
    ariaLabel: dlg.getAttribute('aria-label'),
    submitLabel: dlg.querySelector('button[type=submit]')?.textContent?.trim() ?? null,
    hasIso: /ISO\\s?8601/i.test(text),
    hasRfc: /RFC\\s?3339/i.test(text),
    hasYmd: /YYYY-MM-DD/.test(text),
    hasP1W: /P1W/.test(text),
    sample: text.slice(0, 600),
  };
})()`);

async function main() {
  await seedExtra();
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
    await sleep(160);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item115] shot ${name}: ${note}`);
  };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');
  await evaluate(
    `(() => { localStorage.removeItem('shiguang_board_todo'); localStorage.removeItem('shiguang_columns_todo'); localStorage.removeItem('shiguang_view_urn:shiguang:object:todo:1'); localStorage.removeItem('shiguang_filters_urn:shiguang:object:todo:1'); localStorage.removeItem('shiguang_todo_sort'); return true; })()`
  );
  await load('desktop-fresh');
  report.checks.navTodo = await openObjectPage('待办');

  // 1) 表格：列界（border-line 12%）+ 日期列对齐
  const todoTable = await borderMetrics();
  report.checks.todoTable = todoTable;
  await capture('desktop-1440-todo-table', '待办表格：列间 border-line 12% 可读边界 + 日期/数值列右对齐');

  // 2) 看板：卡片精简（≤4 行 / 高 ≤120）+ ⋯ 菜单（hover 显现）
  await clickTextIn('[data-object-toolbar]', '看板');
  await sleep(700);
  const boardInitial = await boardMetrics();
  report.checks.boardInitial = boardInitial;
  await capture('desktop-1440-todo-board', '看板默认：卡片 4 行内 ≤120px，快捷操作收进 ⋯（悬停显现）');

  // hover 前：⋯ 默认隐藏（桌面）；hover 卡片 → ⋯ 显现；点开菜单
  report.checks.cardMenuTriggerIdle = await evaluate(`(() => {
    const b = document.querySelector('[data-board-card] [data-card-menu-trigger]');
    return b ? { opacity: getComputedStyle(b).opacity } : null;
  })()`);
  const cardRect = await evaluate(`(() => {
    const c = document.querySelector('[data-board-card]');
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
  if (cardRect) await hoverAt(cardRect.x, cardRect.y);
  const triggerOpacity = await evaluate(`(() => {
    const b = document.querySelector('[data-board-card] [data-card-menu-trigger]');
    return b ? { opacity: getComputedStyle(b).opacity, rect: (() => { const r = b.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() } : null;
  })()`);
  report.checks.cardMenuTriggerHover = triggerOpacity;
  const menuItems = () => evaluate(`(() => {
    const menu = document.querySelector('[data-card-menu]');
    if (!menu) return { found: false };
    return {
      found: true,
      role: menu.getAttribute('role'),
      items: [...menu.querySelectorAll('[data-card-action]')].map((b) => ({ action: b.getAttribute('data-card-action'), text: b.textContent.trim() })),
    };
  })()`);
  await evaluate(`(() => { document.querySelector('[data-board-card] [data-card-menu-trigger]')?.click(); return true; })()`);
  await sleep(400);
  report.checks.cardMenu = await menuItems();
  await capture('desktop-1440-card-menu', '卡片 ⋯ 菜单（未开始卡）：开始 / 取消 收进弹层（共享 Popover，不被列裁剪）');
  await pressKey('Escape', 'Escape', 27);
  await sleep(250);
  // 已完成卡菜单：重开
  await evaluate(`(() => { document.querySelector('[data-board-column="done"] [data-card-menu-trigger]')?.click(); return true; })()`);
  await sleep(400);
  report.checks.cardMenuDone = await menuItems();
  await capture('desktop-1440-card-menu-done', '已完成卡 ⋯ 菜单：重开 / 取消');
  await pressKey('Escape', 'Escape', 27);
  await sleep(250);

  // 3) 看板设置：新增「列宽」预设 + 空列文案 + 折叠列提示
  await clickByAttr('[data-board-config-trigger]');
  report.checks.boardConfigPanel = await evaluate(`(() => {
    const p = document.querySelector('[data-board-config-panel]');
    if (!p) return { found: false };
    return {
      found: true,
      sections: [...p.querySelectorAll('[data-board-config-section]')].map((s) => s.getAttribute('data-board-config-section')),
      widths: [...p.querySelectorAll('[data-board-config-width]')].map((w) => w.getAttribute('data-board-config-width')),
      widthPresets: [...p.querySelectorAll('[data-board-config-width]')][0]?.querySelectorAll('[data-board-config-width-preset]').length ?? 0,
    };
  })()`);
  await capture('desktop-1440-board-config-widths', '看板设置新增「列宽」：每列 窄/中/宽/自动 预设');

  // 应用列宽预设：open = 宽 420px；
  await evaluate(`(() => { const b = document.querySelector('[data-board-config-width="open"] [data-board-config-width-preset="wide"]'); b && b.click(); return true; })()`);
  await sleep(350);
  report.checks.widthsAfterPreset = await evaluate(`(() => ({
    stored: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null')?.columnWidths ?? null,
    columnsPref: localStorage.getItem('shiguang_columns_todo'),
  }))()`);
  await clickByAttr('[data-board-config-collapse]');
  await sleep(300);
  const boardAfterPreset = await boardMetrics();
  report.checks.boardAfterPreset = boardAfterPreset;
  await capture('desktop-1440-board-width-wide', '列宽预设「宽」：未开始列 420px（其余自适应），与表格偏好隔离');

  // 拖拽列右边界调宽（open 列 resizer +70px）
  const resizerRect = await evaluate(`(() => {
    const h = document.querySelector('[data-board-column-resizer="open"]');
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
  report.checks.resizerRect = resizerRect;
  if (resizerRect) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: resizerRect.x, y: resizerRect.y, button: 'none', buttons: 0 });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: resizerRect.x, y: resizerRect.y, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 6; i += 1) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: resizerRect.x + i * 12, y: resizerRect.y, button: 'left', buttons: 1 });
      await sleep(30);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: resizerRect.x + 72, y: resizerRect.y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(500);
  }
  report.checks.afterDrag = await evaluate(`(() => ({
    stored: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null')?.columnWidths ?? null,
    wrapperWidth: document.querySelector('[data-board-column-wrapper="open"]')?.getAttribute('data-board-column-width') ?? null,
    columnsPref: localStorage.getItem('shiguang_columns_todo'),
  }))()`);
  await capture('desktop-1440-board-width-dragged', '拖拽列右边界调宽（本地预览 → 松手持久化到 shiguang_board_todo）');

  // 刷新后列宽保持
  await load('desktop-reload-width');
  await openObjectPage('待办');
  await clickTextIn('[data-object-toolbar]', '看板');
  await sleep(700);
  report.checks.afterReloadWidths = await evaluate(`(() => ({
    stored: JSON.parse(localStorage.getItem('shiguang_board_todo') || 'null')?.columnWidths ?? null,
    wrapperWidth: document.querySelector('[data-board-column-wrapper="open"]')?.getAttribute('data-board-column-width') ?? null,
  }))()`);

  // 空列占位：按优先级筛选「高优先级」→ 仅进行中列有卡片，其余 3 列为空显示占位
  await evaluate(`(() => { const b = document.querySelector('[data-todo-quick-filters] [data-filter-select="todo-priority-quick"] button'); b && b.click(); return true; })()`);
  await sleep(350);
  await evaluate(`(() => { const o = [...document.querySelectorAll('[role=listbox] [role=option]')].find(e => e.textContent.trim().startsWith('高')); o && o.click(); return true; })()`);
  await sleep(450);
  const boardFiltered = await boardMetrics();
  report.checks.boardEmptyColumns = boardFiltered.cols;
  await capture('desktop-1440-board-empty-columns', '空列占位：按状态明确文案（暂无未开始/已完成的待办…）');
  await clickByAttr('[data-filter-clear-all]');
  await sleep(450);

  // 折叠列：完成列折叠 → 明确禁用提示（不可拖入）
  await clickByAttr('[data-board-column-toggle="done"]');
  await sleep(350);
  report.checks.collapsedColumn = await evaluate(`(() => {
    const col = document.querySelector('[data-board-column="done"]');
    return {
      collapsed: col?.getAttribute('data-board-collapsed'),
      hint: col?.querySelector('[data-board-collapsed-hint]')?.textContent?.trim() ?? null,
      cards: col?.querySelectorAll('[data-board-card]').length ?? 0,
      aria: col?.getAttribute('aria-label') ?? null,
    };
  })()`);
  await capture('desktop-1440-board-collapsed-hint', '折叠列：明确提示「已折叠 · 不可拖入，展开后可接收卡片」');
  await clickByAttr('[data-board-column-toggle="done"]');
  await sleep(300);

  // 4) 看板「新建待办」→ 一行式复合输入（聚焦展开），Enter 创建不跳转
  await clickByAttr('[data-todo-create]');
  await sleep(350);
  report.checks.boardQuickAddExpanded = await evaluate(`(() => {
    const el = document.querySelector('[data-todo-quick-add]');
    const input = el?.querySelector('[data-todo-quick-add-input]');
    return {
      found: Boolean(el),
      expanded: el?.getAttribute('data-quick-add-expanded') === 'true',
      hasOptions: Boolean(el?.querySelector('[data-todo-quick-add-options]')),
      focused: document.activeElement === input,
      advancedEntry: Boolean(el?.querySelector('[data-quick-add-advanced]')),
      modalOpen: Boolean(document.querySelector('[data-object-form-ai-input]')),
    };
  })()`);
  await capture('desktop-1440-board-quickadd-expanded', '看板「新建待办」= 一行式复合输入（展开优先级/截止/标签/更多字段），不弹完整弹窗');

  const cardsBefore = boardFiltered?.cardCount ?? 0;
  await setInputValue('[data-todo-quick-add-input]', 'Item115 看板一行新建');
  await setInputValue('[data-todo-quick-add-tags]', '验收');
  await evaluate(`(() => { document.querySelector('[data-todo-quick-add-input]')?.focus(); return true; })()`);
  await pressKey('Enter');
  await sleep(1100);
  report.checks.boardQuickAddCreated = await evaluate(`(() => {
    const cards = [...document.querySelectorAll('[data-board-card]')];
    const hit = cards.find((c) => c.textContent.includes('Item115 看板一行新建'));
    return {
      cards: cards.length,
      found: Boolean(hit),
      absCol: hit?.closest('[data-board-column]')?.getAttribute('data-board-column') ?? null,
      stillOnBoard: Boolean(document.querySelector('[data-todo-board]')),
      inputCleared: (document.querySelector('[data-todo-quick-add-input]')?.value ?? '') === '',
    };
  })()`);
  await capture('desktop-1440-board-quickadd-created', '看板 Enter 创建成功：新卡片进入对应列，仍停留在看板（不跳转）');

  // 5) 二级入口：更多字段 → 完整弹窗（标题随规格 + 无 ISO/RFC3339）
  await clickByAttr('[data-todo-quick-add] [data-quick-add-advanced]');
  await sleep(500);
  report.checks.todoModal = await modalMetrics();
  await capture('desktop-1440-modal-new-todo', '二级入口弹窗：标题「新建待办」，字段提示自然语言（无 ISO 8601/RFC3339）');
  await clickTextIn('[role=dialog] [role=tablist]', '笔记');
  await sleep(400);
  report.checks.noteModal = await modalMetrics();
  await capture('desktop-1440-modal-new-note', '弹窗切换规格：标题随规格「新建笔记」');
  await evaluate(`(() => { const b = document.querySelector('[role=dialog] button[aria-label="关闭"]'); b && b.click(); return true; })()`);
  await sleep(350);

  // 6) 其它对象页：账单/剪藏日期列对齐 + 一行式复合新建
  report.checks.navBill = await openObjectPage('账单');
  await sleep(500);
  report.checks.billTable = await borderMetrics();
  report.checks.billQuickAdd = await evaluate(`(() => {
    const el = document.querySelector('[data-object-quick-add="urn:shiguang:object:bill:1"]');
    return el ? { found: true, placeholder: el.querySelector('[data-object-quick-add-input]')?.getAttribute('placeholder') } : { found: false };
  })()`);
  await capture('desktop-1440-bill-table', '账单表格：扣款日列右对齐 + tabular-nums；底部一行式复合新建');

  report.checks.navClip = await openObjectPage('剪藏');
  await sleep(500);
  report.checks.clipTable = await borderMetrics();
  await capture('desktop-1440-clip-table', '剪藏表格：收藏于列右对齐 + tabular-nums');

  // 其它对象页一行式新建：笔记页 Enter 创建
  report.checks.navNote = await openObjectPage('笔记');
  await sleep(500);
  await evaluate(`(() => { document.querySelector('[data-object-quick-add="urn:shiguang:object:note:1"] [data-object-quick-add-input]')?.focus(); return true; })()`);
  await sleep(350);
  report.checks.noteQuickAdd = await evaluate(`(() => {
    const el = document.querySelector('[data-object-quick-add="urn:shiguang:object:note:1"]');
    return {
      found: Boolean(el),
      expanded: el?.getAttribute('data-quick-add-expanded') === 'true',
      fields: [...(el?.querySelectorAll('[data-object-quick-add-field]') ?? [])].map((f) => f.getAttribute('data-object-quick-add-field')),
      hasTags: Boolean(el?.querySelector('[data-object-quick-add-tags]')),
      advanced: Boolean(el?.querySelector('[data-quick-add-advanced]')),
    };
  })()`);
  await setInputValue('[data-object-quick-add="urn:shiguang:object:note:1"] [data-object-quick-add-input]', 'Item115 笔记一行新建');
  await evaluate(`(() => { document.querySelector('[data-object-quick-add="urn:shiguang:object:note:1"] [data-object-quick-add-input]')?.focus(); return true; })()`);
  await capture('desktop-1440-note-quickadd-expanded', '笔记页一行入口：聚焦展开 分类/标签/更多字段（复用同一 QuickAddShell 原语）');
  await pressKey('Enter');
  await sleep(1100);
  report.checks.noteQuickAddCreated = await evaluate(`(() => ({
    created: document.body.textContent.includes('Item115 笔记一行新建'),
    stillOnPage: Boolean(document.querySelector('[data-object-quick-add]')),
  }))()`);
  await capture('desktop-1440-note-quickadd-created', '笔记页 Enter 创建成功（不跳弹窗/不跳详情）');

  // ── 手机 390×844 ─────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await evaluate(
    `(() => { localStorage.removeItem('shiguang_board_todo'); localStorage.removeItem('shiguang_columns_todo'); localStorage.removeItem('shiguang_view_urn:shiguang:object:todo:1'); localStorage.removeItem('shiguang_filters_urn:shiguang:object:todo:1'); return true; })()`
  );
  await load('mobile-fresh');
  await clickByAttr('[data-mobile-tab="objects"]');
  await evaluate(`(async () => {
    const el = document.querySelector('[data-mobile-object-type="todo"]');
    if (el) { el.click(); await new Promise(r => setTimeout(r, 700)); }
    return Boolean(el);
  })()`);
  await sleep(600);
  await clickTextIn('[data-object-toolbar]', '看板');
  await sleep(800);
  report.checks.mobileBoard = await boardMetrics();
  report.checks.mobileMenuTrigger = await evaluate(`(() => {
    const b = document.querySelector('[data-card-menu-trigger]');
    return b ? { opacity: getComputedStyle(b).opacity, visible: b.getBoundingClientRect().width > 0 } : null;
  })()`);
  await capture('mobile-390-todo-board', '手机 390：看板卡片 ≤4 行 ≤120px，⋯ 常显可点');

  await clickByAttr('[data-card-menu-trigger]');
  await sleep(350);
  report.checks.mobileCardMenu = await evaluate(`(() => {
    const menu = document.querySelector('[data-card-menu]');
    return menu ? { found: true, items: [...menu.querySelectorAll('[data-card-action]')].map((b) => b.getAttribute('data-card-action')) } : { found: false };
  })()`);
  await capture('mobile-390-card-menu', '手机 390：卡片 ⋯ 菜单（开始/完成/取消）');
  await pressKey('Escape', 'Escape', 27);
  await sleep(200);

  await clickByAttr('[data-todo-create]');
  await sleep(400);
  report.checks.mobileBoardQuickAdd = await evaluate(`(() => {
    const el = document.querySelector('[data-todo-quick-add]');
    const input = el?.querySelector('[data-todo-quick-add-input]');
    return el ? { found: true, expanded: el.getAttribute('data-quick-add-expanded') === 'true', focused: document.activeElement === input, inputFont: input ? getComputedStyle(input).fontSize : null } : { found: false };
  })()`);
  await capture('mobile-390-board-quickadd', '手机 390：看板「新建待办」聚焦一行式复合输入（展开优先级/截止/标签）');

  await clickByAttr('[data-board-config-trigger]');
  await sleep(400);
  report.checks.mobileBoardConfig = await evaluate(`(() => {
    const sheet = document.querySelector('[data-board-config-sheet]');
    return {
      sheet: Boolean(sheet),
      hasWidthSection: Boolean(sheet?.querySelector('[data-board-config-section="column-widths"]')),
    };
  })()`);
  await capture('mobile-390-board-config-widths', '手机 390：看板设置 MobileSheet 含「列宽」预设区');

  // ── 汇总 checks ──────────────────────────────────────────────
  const checks = report.checks;
  const rightAligned = (m, id) => m?.headers?.find((h) => h.id === id)?.align === 'right'
    && m?.headers?.find((h) => h.id === id)?.textAlign === 'right';
  const allBordersReadable = (m) =>
    m?.found === true &&
    m?.headers?.slice(0, -1)?.every((h) => {
      const match = /rgba?\(([^)]+)\)/.exec(h.border.color || '');
      if (!match) return false;
      const parts = match[1].split(',').map((n) => Number(n.trim()));
      const alpha = parts.length === 4 ? parts[3] : 1;
      return alpha >= 0.12;
    }) === true &&
    m?.cells?.slice(0, -1)?.every((c) => /rgba?\(([^)]+)\)/.test(c.border.color || '')) === true;
  const results = {
    '1_cardCompactAndMenu': (
      checks.boardInitial?.found === true &&
      checks.boardInitial?.maxCardHeight <= 120 &&
      checks.boardInitial?.cardBlocks?.title === true &&
      checks.boardInitial?.menuTriggerCount > 0 &&
      checks.boardInitial?.resizerCount === 4 &&
      checks.cardMenuTriggerIdle?.opacity === '0' &&
      checks.cardMenuTriggerHover?.opacity === '1' &&
      checks.cardMenu?.found === true &&
      checks.cardMenu?.role === 'menu' &&
      checks.cardMenu?.items?.length >= 2 &&
      checks.cardMenu?.items?.some((i) => i.action === 'in_progress') === true &&
      checks.cardMenu?.items?.some((i) => i.action === 'cancelled') === true &&
      checks.cardMenuDone?.found === true &&
      checks.cardMenuDone?.items?.some((i) => i.action === 'open') === true &&
      checks.mobileMenuTrigger?.opacity === '1' &&
      checks.mobileCardMenu?.found === true &&
      checks.mobileBoard?.maxCardHeight <= 120
    ),
    '2_columnWidthsAndPersistence': (
      checks.boardConfigPanel?.sections?.includes('column-widths') === true &&
      checks.boardConfigPanel?.widths?.length === 4 &&
      checks.boardConfigPanel?.widthPresets === 4 &&
      checks.widthsAfterPreset?.stored?.open === 420 &&
      checks.widthsAfterPreset?.columnsPref === null &&
      checks.boardAfterPreset?.wrappers?.find((w) => w.id === 'open')?.w === 420 &&
      checks.afterDrag?.stored?.open >= 460 &&
      checks.afterDrag?.wrapperWidth === String(checks.afterDrag?.stored?.open) &&
      checks.afterDrag?.columnsPref === null &&
      checks.afterReloadWidths?.stored?.open === checks.afterDrag?.stored?.open &&
      checks.afterReloadWidths?.wrapperWidth === checks.afterDrag?.wrapperWidth &&
      checks.mobileBoardConfig?.sheet === true &&
      checks.mobileBoardConfig?.hasWidthSection === true
    ),
    '3_emptyColumnPlaceholderAndCollapsedHint': (
      checks.boardEmptyColumns?.filter((c) => c.cards === 0).length >= 2 &&
      checks.boardEmptyColumns?.filter((c) => c.cards === 0).every((c) => c.emptyText && /暂无.*待办/.test(c.emptyText)) === true &&
      checks.boardEmptyColumns?.some((c) => c.cards === 0 && c.id === 'done') === true &&
      checks.collapsedColumn?.collapsed === 'true' &&
      checks.collapsedColumn?.cards === 0 &&
      /不可拖入/.test(checks.collapsedColumn?.hint ?? '')
    ),
    '4_boardQuickAddOneLine': (
      checks.boardQuickAddExpanded?.found === true &&
      checks.boardQuickAddExpanded?.expanded === true &&
      checks.boardQuickAddExpanded?.hasOptions === true &&
      checks.boardQuickAddExpanded?.focused === true &&
      checks.boardQuickAddExpanded?.advancedEntry === true &&
      checks.boardQuickAddExpanded?.modalOpen === false &&
      checks.boardQuickAddCreated?.found === true &&
      checks.boardQuickAddCreated?.stillOnBoard === true &&
      checks.boardQuickAddCreated?.inputCleared === true &&
      checks.mobileBoardQuickAdd?.found === true &&
      checks.mobileBoardQuickAdd?.expanded === true &&
      checks.mobileBoardQuickAdd?.focused === true &&
      checks.mobileBoardQuickAdd?.inputFont === '16px'
    ),
    '5_tableDividerReadable': (
      allBordersReadable(checks.todoTable) &&
      allBordersReadable(checks.billTable) &&
      allBordersReadable(checks.clipTable) &&
      checks.todoTable?.headers?.slice(0, -1)?.every((h) => h.border.width === '1px') === true
    ),
    '6_dateColumnsRightAligned': (
      rightAligned(checks.todoTable, 'due') &&
      rightAligned(checks.billTable, 'due') &&
      rightAligned(checks.clipTable, 'captured') &&
      checks.todoTable?.cells?.some((c) => c.textAlign === 'right' && c.fontVariantNumeric.includes('tabular-nums')) === true &&
      checks.billTable?.cells?.some((c) => c.textAlign === 'right') === true &&
      checks.clipTable?.cells?.some((c) => c.textAlign === 'right') === true &&
      checks.billQuickAdd?.found === true
    ),
    '7_modalTitlePerSpecAndNoTechHints': (
      checks.todoModal?.found === true &&
      checks.todoModal?.heading === '新建待办' &&
      checks.todoModal?.ariaLabel === '新建待办' &&
      checks.todoModal?.submitLabel === '创建待办' &&
      checks.todoModal?.hasIso === false &&
      checks.todoModal?.hasRfc === false &&
      checks.todoModal?.hasYmd === false &&
      checks.todoModal?.hasP1W === false &&
      checks.noteModal?.heading === '新建笔记' &&
      checks.noteModal?.submitLabel === '创建笔记'
    ),
    '8_objectPagesQuickAdd': (
      checks.noteQuickAdd?.found === true &&
      checks.noteQuickAdd?.expanded === true &&
      checks.noteQuickAdd?.hasTags === true &&
      checks.noteQuickAdd?.advanced === true &&
      checks.noteQuickAdd?.fields?.includes('category') === true &&
      checks.noteQuickAddCreated?.created === true &&
      checks.noteQuickAddCreated?.stillOnPage === true
    ),
  };
  report.results = results;
  report.ok = Object.values(results).every(Boolean);
  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item115] results:', JSON.stringify(results, null, 2));
  console.log('[item115] ok:', report.ok);
  chrome.kill();
  process.exit(report.ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error('[item115] failed:', err);
  try {
    chrome.kill();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
