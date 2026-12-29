// 弹出层（popover）不被父容器裁剪 —— 真实浏览器回归验证（R10 / owner 第八轮反馈）。
//
// 复用文档化的本机 QA 方式：puppeteer-core + 本机 Chromium/Chrome，零新依赖。
// 运行前提：已启动验证实例（默认 http://127.0.0.1:3110，见 scripts/run-verify.mjs）
//   QA_PORT=3110 node scripts/run-verify.mjs --fresh
//   node docs/qa/scripts/verify-popover-layout.mjs
//
// 脚本会先 reset 该实例的数据目录再播种（仅允许回环地址，避免误清线上/主工作区数据），
// 断言项：
//   1) 任务 1 行 / 多行、联系人 0 行时列配置 popover 完整可见、portal 到 body、fixed 定位、
//      不被表格 overflow-hidden 裁剪、不超出视口、不改变表格布局、内容无内部裁切；
//   2) 贴近视口底部自动向上翻转；窗口 resize / 内层滚动时跟随（锚点滚出视口自动隐藏）；
//   3) 筛选面板 + 嵌套排序下拉：点内层不关外层、Esc 只关最上层并归还焦点；
//   4) 作用域弹层 / 日历图例 / @ 引用 / 移动端「+」菜单 同样不被裁剪；
//   5) 全程 0 页面错误 / 0 非 HMR console error；并输出验收截图到 docs/design/ui-r9-shots/。
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(HERE, '../../design/ui-r9-shots');
mkdirSync(SHOTS, { recursive: true });

const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3110';
const CHROME_CANDIDATES = [
  'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
];
const CHROME = CHROME_CANDIDATES.find((p) => existsSync(p));

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const report = { base: BASE, started_at: new Date().toISOString(), checks: [], panels: {}, screenshots: [] };

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  report.checks.push({ name, ok: Boolean(ok), detail: detail ?? null });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  →  ${JSON.stringify(detail)}`}`);
  return Boolean(ok);
}

/* ------------------------------ 数据播种 ------------------------------ */
const NOW = '2026-12-28T10:00:00+08:00';
const TASK_URN = 'urn:shiguang:object:task:1';
const CONTACT_URN = 'urn:shiguang:object:contact:1';

function taskObject(i) {
  return {
    object_id: `task_seed_${i}`,
    spec_urn: TASK_URN,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: i % 2 ? ['工作'] : ['生活'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: `任务示例 ${i}：整理本周数据并输出复盘`,
      content: '把本周的数据整理成复盘文档',
      status: ['queued', 'running', 'awaiting_approval', 'completed', 'failed'][i % 5],
      permission_scope: ['local_write', 'network_read', 'exec'][i % 3],
      artifacts: i % 2 ? [{ name: 'report.md' }] : [],
      logs: ['已排队', '等待上下文'],
      created_at: NOW,
      updated_at: NOW,
    },
    field_locks: {},
    version_hlc: `0000000000001-0001${String(i).padStart(2, '0')}-seed`,
    created_at: NOW,
    updated_at: NOW,
  };
}

const CONTACT_SEED = {
  object_id: 'contact_seed_1',
  spec_urn: CONTACT_URN,
  schema_version: '1.0.0',
  raw_entry_ids: [],
  tags: ['朋友'],
  privacy: { local_only: false, allow_vector: true },
  payload: {
    title: '张三',
    phone: '13800000000',
    email: 'zhangsan@example.com',
    organization: '拾光工作室',
    category: '朋友',
    birthday: '1990-05-01',
    status: 'active',
  },
  field_locks: {},
  version_hlc: '0000000000001-000020-seed',
  created_at: NOW,
  updated_at: NOW,
};

async function api(path, init) {
  const res = await fetch(new URL(path, BASE), {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${await res.text()}`);
  return res.json().catch(() => ({}));
}

async function seed(objects) {
  for (const obj of objects) await api('/api/repo/objects', { method: 'POST', body: JSON.stringify(obj) });
}

/* ------------------------------ 浏览器辅助 ------------------------------ */
let page;
const HMR_NOISE = /WebSocket|\[vite\]|Failed to send error to Vite/;
const pageErrors = [];

async function gotoNav(label) {
  await page.mouse.move(30, 400);
  await wait(250);
  const hasChild = await page.$(`button[aria-label="${label}"]`);
  const isGroup = ['对象', '记录', '日历', '检索', '历史', '回收站', '设置'].includes(label);
  if (!hasChild && isGroup) {
    await page.evaluate((l) => document.querySelector(`button[aria-label="${l}"]`)?.click(), label);
    await wait(350);
  }
  if (isGroup) {
    await page.evaluate((l) => document.querySelector(`button[aria-label="${l}"]`)?.click(), label);
    await wait(500);
    return;
  }
  // 对象子项：侧栏必须先展开「对象」分组且处于 hover 展开态。
  if (!hasChild) {
    await page.evaluate(() => document.querySelector('button[aria-label="对象"]')?.click());
    await wait(350);
  }
  await page.evaluate((l) => document.querySelector(`button[aria-label="${l}"]`)?.click(), label);
  await wait(900);
}

/** KeepAlivePane 会把访问过的对象页留在 DOM（祖先 hidden）→ 选择器必须挑可见元素。 */
async function findVisible(selector) {
  const handles = await page.$$(selector);
  for (const handle of handles) {
    const box = await handle.boundingBox();
    if (box && box.width > 0 && box.height > 0) return handle;
  }
  return null;
}

async function clickVisible(selector) {
  const handle = await findVisible(selector);
  if (!handle) throw new Error(`找不到可见可点击元素：${selector}`);
  await handle.click();
  return handle;
}

async function shot(name) {
  const file = join(SHOTS, `${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(`docs/design/ui-r9-shots/${name}.png`);
  console.log(`  shot → ${name}.png`);
}

/** 弹层几何 + 裁剪/遮挡判定。 */
function inspectPanel(selector, label) {
  return page.evaluate((sel) => {
    const panel = document.querySelector(sel);
    if (!panel) return { found: false };
    const r = panel.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const style = getComputedStyle(panel);
    const inset = 18; // 避开 14px 圆角，取面板实心区内侧
    const probePoints = [
      [r.left + inset, r.top + inset],
      [r.right - inset, r.top + inset],
      [r.left + inset, r.bottom - inset],
      [r.right - inset, r.bottom - inset],
      [r.left + r.width / 2, r.top + r.height / 2],
    ];
    const hits = probePoints.map(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      return Boolean(el && (el === panel || panel.contains(el)));
    });
    // 内容是否被面板自身裁切：所有可见后代的矩形都应落在面板内（±1px）。
    const clippedChildren = Array.from(panel.querySelectorAll('button, [role="option"], [role="menuitem"]'))
      .filter((el) => {
        const cr = el.getBoundingClientRect();
        if (cr.width === 0 || cr.height === 0) return false;
        return cr.top < r.top - 1 || cr.bottom > r.bottom + 1 || cr.left < r.left - 1 || cr.right > r.right + 1;
      })
      .map((el) => (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 16));
    // KeepAlivePane 里旧对象页的表是 hidden → 只取当前可见表格。
    const table = Array.from(document.querySelectorAll('[data-object-table]')).find(
      (el) => el.getClientRects().length > 0
    );
    const tableRect = table ? table.getBoundingClientRect() : null;
    return {
      found: true,
      rect: { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      viewport: { width: vw, height: vh },
      inViewport: r.left >= 0 && r.top >= 0 && r.right <= vw && r.bottom <= vh,
      parentTag: panel.parentElement?.tagName ?? null,
      portalToBody: panel.parentElement === document.body,
      position: style.position,
      visibility: style.visibility,
      overflowY: style.overflowY,
      maxHeight: style.maxHeight,
      side: panel.getAttribute('data-popover-side'),
      insideTable: Boolean(table && table.contains(panel)),
      tableRect: tableRect
        ? { top: tableRect.top, bottom: tableRect.bottom, left: tableRect.left, right: tableRect.right, width: tableRect.width, height: tableRect.height }
        : null,
      extendsBelowTable: Boolean(tableRect && r.bottom > tableRect.bottom + 1),
      hitTestOk: hits.every(Boolean),
      hitTests: hits,
      clippedChildren,
      contentScrollable: panel.scrollHeight > panel.clientHeight + 1,
      activeElementIsTrigger: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
    };
  }, selector);
}

function assertPopoverHealthy(prefix, info, opts = {}) {
  check(`${prefix}：弹层已挂载`, info.found);
  if (!info.found) return;
  check(`${prefix}：portal 到 body`, info.portalToBody, { parent: info.parentTag });
  check(`${prefix}：position: fixed`, info.position === 'fixed', { position: info.position });
  check(`${prefix}：不在表格容器内（不被 overflow-hidden 裁剪）`, info.insideTable === false);
  check(`${prefix}：完整落在视口内`, info.inViewport, { rect: info.rect, viewport: info.viewport });
  check(`${prefix}：四角+中心命中自身（未被遮挡/裁切）`, info.hitTestOk, { hits: info.hitTests });
  check(`${prefix}：子项未被面板裁切`, info.clippedChildren.length === 0, { clipped: info.clippedChildren });
  if (opts.side) check(`${prefix}：方向 = ${opts.side}`, info.side === opts.side, { side: info.side });
  if (opts.extendsBelowTable) {
    check(`${prefix}：内容超出表格底部仍完整可见`, info.extendsBelowTable, { rect: info.rect, table: info.tableRect });
  }
}

/* ------------------------------ 主流程 ------------------------------ */
const url = new URL(BASE);
if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) {
  console.error('拒绝运行：该脚本会 reset 数据目录，仅允许对回环地址运行。');
  process.exit(2);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  page = await browser.newPage();
  page.on('pageerror', (e) => {
    if (!HMR_NOISE.test(String(e))) pageErrors.push(String(e).slice(0, 300));
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !HMR_NOISE.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 300)}`);
  });
  await page.setViewport({ width: 1440, height: 900 });

  // 重置 + 播种：1 条任务（1 行场景）、1 个联系人（0 行场景：搜索无命中）
  await api('/api/repo/reset', { method: 'POST', body: JSON.stringify({ confirm: 'RESET' }) });
  await seed([taskObject(1), CONTACT_SEED]);

  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
  await wait(1000);
  await gotoNav('任务');

  /* ---------- A. 任务 1 行：列配置 popover ---------- */
  const baseA = await page.evaluate(() => ({
    rows: document.querySelectorAll('[data-object-table="task"] tbody tr[data-object-row]').length,
    table: document.querySelector('[data-object-table="task"]').getBoundingClientRect().toJSON(),
    count: document.querySelector('[data-page-count]')?.textContent,
  }));
  check('A: 任务页只有 1 行数据', baseA.rows === 1, baseA);

  await clickVisible('[data-table-column-config] button');
  await wait(350);
  const cfg1 = await inspectPanel('[data-sg-popover]:not([hidden])[role="dialog"][aria-label="配置表格字段"]', 'colconfig');
  report.panels.task1Row = cfg1;
  assertPopoverHealthy('A 任务 1 行列配置', cfg1, { side: 'bottom', extendsBelowTable: true });
  check('A：表格高度在弹层打开后不变（布局不被改变）', cfg1.tableRect && Math.abs(cfg1.tableRect.height - baseA.table.height) < 0.5, { before: baseA.table, after: cfg1.tableRect });
  await shot('task-column-config-1row-light');

  // 勾选列（日志）→ 列生效；再恢复，验证控件在 portal 内可交互
  const toggleRes = await page.evaluate(() => {
    const panel = document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]');
    const cb = panel?.querySelector('[role="checkbox"][aria-label="显示日志列"]');
    if (!cb) return { error: 'no checkbox' };
    const before = document.querySelectorAll('[data-object-table="task"] thead th').length;
    cb.click();
    return { before };
  });
  await wait(250);
  const afterToggle = await page.evaluate(() => ({
    cols: document.querySelectorAll('[data-object-table="task"] thead th').length,
    panelOpen: !!document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]'),
    inViewport: (() => {
      const p = document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]');
      const r = p.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    })(),
  }));
  check('A：点选列配置勾选框生效且弹层保持打开', afterToggle.cols === toggleRes.before + 1 && afterToggle.panelOpen, { toggleRes, afterToggle });
  await page.evaluate(() => {
    const panel = document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]');
    panel?.querySelector('[role="checkbox"][aria-label="显示日志列"]')?.click();
  });
  await wait(200);

  // Esc 关闭 + 焦点归还触发按钮
  await page.keyboard.press('Escape');
  await wait(250);
  const escRes = await page.evaluate(() => ({
    panelGone: !document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]'),
    activeLabel: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
  }));
  check('A：Esc 关闭列配置并归还焦点到「配置表格字段」按钮', escRes.panelGone && escRes.activeLabel === '配置表格字段', escRes);

  // 点外关闭
  await clickVisible('[data-table-column-config] button');
  await wait(300);
  await page.mouse.click(700, 600);
  await wait(300);
  check(
    'A：点外部关闭列配置',
    await page.evaluate(() => !document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]'))
  );

  /* ---------- B. 深色 1 行截图 ---------- */
  await page.evaluate(() => document.querySelector('[data-sidebar-utility] button')?.click());
  await wait(350);
  await clickVisible('[data-table-column-config] button');
  await wait(350);
  await shot('task-column-config-1row-dark');
  await page.keyboard.press('Escape');
  await wait(200);
  await page.evaluate(() => document.querySelector('[data-sidebar-utility] button')?.click());
  await wait(300);
  check('B：已切回浅色主题', await page.evaluate(() => !document.documentElement.classList.contains('dark')));

  /* ---------- C. 贴视口底部自动向上翻转 + 视口约束 ---------- */
  await clickVisible('[data-table-column-config] button');
  await wait(250);
  await page.setViewport({ width: 1440, height: 240 });
  await wait(500);
  const flip = await inspectPanel('[data-sg-popover]:not([hidden])[role="dialog"][aria-label="配置表格字段"]', 'flip');
  report.panels.flip = flip;
  check('C：空间不足时自动向上翻转（side=top）', flip.found && flip.side === 'top', { side: flip.side, rect: flip.rect });
  check('C：翻转后仍完整落在视口内', flip.inViewport, { rect: flip.rect, viewport: flip.viewport });
  check('C：内容超高时面板内部滚动（overflow-y auto）', flip.overflowY === 'auto' && flip.contentScrollable, { overflowY: flip.overflowY, maxHeight: flip.maxHeight });
  check('C：面板 maxHeight 受可用空间约束', parseFloat(flip.maxHeight) <= flip.viewport.height, { maxHeight: flip.maxHeight, vh: flip.viewport.height });
  await shot('task-column-config-flip-light');
  await page.setViewport({ width: 1440, height: 900 });
  await wait(450);
  const afterResize = await inspectPanel('[data-sg-popover]:not([hidden])[role="dialog"][aria-label="配置表格字段"]', 'afterResize');
  check('C：视口恢复后弹层回到锚点下方且仍完整可见', afterResize.found && afterResize.side === 'bottom' && afterResize.inViewport, { side: afterResize.side, rect: afterResize.rect });
  await page.keyboard.press('Escape');
  await wait(200);

  /* ---------- D. 多行 + 内层滚动跟随 ---------- */
  await seed(Array.from({ length: 20 }, (_, idx) => taskObject(idx + 2)));
  await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
  await wait(1200);
  await gotoNav('任务');
  const manyRows = await page.evaluate(() => document.querySelectorAll('[data-object-table="task"] tbody tr[data-object-row]').length);
  check('D：任务页多行数据已就绪（≥20 行）', manyRows >= 20, { rows: manyRows });
  await clickVisible('[data-table-column-config] button');
  await wait(350);
  const many = await inspectPanel('[data-sg-popover]:not([hidden])[role="dialog"][aria-label="配置表格字段"]', 'many');
  report.panels.taskManyRows = many;
  assertPopoverHealthy('D 任务多行列配置', many);
  await shot('task-column-config-many-light');

  const scrollFollow = await page.evaluate(async () => {
    const table = Array.from(document.querySelectorAll('[data-object-table="task"]')).find(
      (el) => el.getClientRects().length > 0
    );
    const scroller = Array.from(document.querySelectorAll('*')).find((el) => {
      const s = getComputedStyle(el);
      return (
        (s.overflowY === 'auto' || s.overflowY === 'scroll') &&
        el.scrollHeight > el.clientHeight + 2 &&
        Boolean(table && el.contains(table))
      );
    });
    if (!scroller) return { error: 'no scroller' };
    const panel = document.querySelector('[data-sg-popover]:not([hidden])[aria-label="配置表格字段"]');
    const trigger = document.querySelector('[data-table-column-config] button');
    const read = () => {
      const tr = trigger.getBoundingClientRect();
      const pr = panel.getBoundingClientRect();
      return {
        triggerTop: tr.top,
        triggerBottom: tr.bottom,
        panelTop: pr.top,
        panelVisibility: getComputedStyle(panel).visibility,
        panelInViewport: pr.top >= 0 && pr.bottom <= innerHeight && pr.left >= 0 && pr.right <= innerWidth,
      };
    };
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const before = read();
    scroller.scrollTop = 36;
    await frame();
    const mid = read();
    scroller.scrollTop = 600;
    await frame();
    const far = read();
    scroller.scrollTop = 0;
    await frame();
    const back = read();
    return { before, mid, far, back };
  });
  report.panels.scrollFollow = scrollFollow;
  check(
    'D：内层滚动 36px 后弹层跟随锚点（间距不变）',
    scrollFollow.mid &&
      Math.abs(
        (scrollFollow.mid.triggerBottom - scrollFollow.before.triggerBottom) -
          (scrollFollow.mid.panelTop - scrollFollow.before.panelTop)
      ) < 1.5 &&
      scrollFollow.mid.panelVisibility === 'visible' &&
      scrollFollow.mid.panelInViewport,
    scrollFollow.mid
  );
  check('D：锚点滚出视口后弹层隐藏（不贴在视口边缘）', scrollFollow.far && scrollFollow.far.panelVisibility === 'hidden', scrollFollow.far);
  check('D：滚回后弹层恢复可见', scrollFollow.back && scrollFollow.back.panelVisibility === 'visible' && scrollFollow.back.panelInViewport, scrollFollow.back);
  await page.keyboard.press('Escape');
  await wait(200);

  /* ---------- E. 0 行表格（联系人搜索无命中） ---------- */
  await gotoNav('联系人');
  const contactInit = await page.evaluate(() => ({
    table: !!document.querySelector('[data-object-table="contact"]'),
    rows: document.querySelectorAll('[data-object-table="contact"] tbody tr[data-object-row]').length,
  }));
  check('E：联系人页初始 1 行', contactInit.table && contactInit.rows === 1, contactInit);
  await clickVisible('[data-list-tools-trigger]');
  await wait(350);
  const searchSel = '[data-list-tools-panel]:not([hidden]) input[type="search"]';
  const searchInput = await findVisible(searchSel);
  if (!searchInput) throw new Error('找不到可见搜索输入框');
  await searchInput.click();
  await page.keyboard.type('zzzz', { delay: 25 });
  await wait(450);
  await page.mouse.click(700, 620); // 点外关闭筛选面板
  await wait(400);
  const zeroRow = await page.evaluate(() => {
    const table = document.querySelector('[data-object-table="contact"]');
    const tbody = table?.querySelector('tbody');
    return {
      rows: table?.querySelectorAll('tbody tr').length,
      tbodyText: tbody?.textContent?.trim(),
      height: table?.getBoundingClientRect().height,
      count: document.querySelector('[data-page-count]')?.textContent,
    };
  });
  report.panels.zeroRowTable = zeroRow;
  check('E：0 行表格不塌陷且有占位行（py-6 空态行）', zeroRow.rows === 1 && /没有匹配的联系人/.test(zeroRow.tbodyText ?? '') && zeroRow.height > 60, zeroRow);

  await clickVisible('[data-table-column-config] button');
  await wait(400);
  const cfg0 = await inspectPanel('[data-sg-popover]:not([hidden])[role="dialog"][aria-label="配置表格字段"]', 'zero');
  report.panels.contact0Row = cfg0;
  assertPopoverHealthy('E 联系人 0 行列配置', cfg0, { extendsBelowTable: true });
  await shot('contact-column-config-0row-light');
  await page.keyboard.press('Escape');
  await wait(200);

  /* ---------- F. 筛选面板 + 嵌套排序下拉 ---------- */
  await gotoNav('任务');
  await clickVisible('[data-list-tools-trigger]');
  await wait(350);
  const tools = await inspectPanel('[data-list-tools-panel]:not([hidden])', 'tools');
  report.panels.listTools = tools;
  assertPopoverHealthy('F 筛选面板', tools, { side: 'bottom' });

  await clickVisible('[data-sort-select] button');
  await wait(400);
  const nested = await inspectPanel('[data-sg-popover]:not([hidden])[role="listbox"]', 'sortListbox');
  report.panels.sortListbox = nested;
  assertPopoverHealthy('F 嵌套排序下拉', nested, { side: 'bottom' });
  const nestedMeta = await page.evaluate(() => {
    const listbox = document.querySelector('[data-sg-popover]:not([hidden])[role="listbox"]');
    const trigger = document.querySelector('[data-sort-select] button').getBoundingClientRect();
    const lb = listbox.getBoundingClientRect();
    const panel = document.querySelector('[data-list-tools-panel]:not([hidden])');
    return {
      parentId: listbox.getAttribute('data-sg-popover-parent'),
      toolsPanelId: panel.getAttribute('data-sg-popover'),
      widthMatchesTrigger: Math.abs(lb.width - trigger.width) < 1.5,
      focusRole: document.activeElement?.getAttribute('role'),
      options: listbox.querySelectorAll('[role="option"]').length,
    };
  });
  check('F：嵌套下拉宽度跟随触发按钮', nestedMeta.widthMatchesTrigger, nestedMeta);
  check('F：嵌套下拉记录父弹层 id（点内层不关外层）', nestedMeta.parentId === nestedMeta.toolsPanelId, nestedMeta);
  check('F：打开后焦点落在选中项', nestedMeta.focusRole === 'option', nestedMeta);
  await shot('task-filter-nested-light');

  await page.keyboard.press('Escape');
  await wait(300);
  const escNested = await page.evaluate(() => {
    const panel = document.querySelector('[data-list-tools-panel]:not([hidden])');
    return {
      listboxOpen: !!document.querySelector('[data-sg-popover]:not([hidden])[role="listbox"]'),
      toolsOpen: !!panel && !panel.hasAttribute('hidden'),
      focusLabel: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
    };
  });
  check('F：Esc 只关最上层下拉（外层筛选面板保持打开）', !escNested.listboxOpen && escNested.toolsOpen, escNested);
  check('F：下拉关闭后焦点归还排序按钮', escNested.focusLabel === '任务排序方式', escNested);

  // 选一个筛选值：内层点选不应把外层筛选面板关掉
  await clickVisible('[data-filter-select="state"] button');
  await wait(350);
  const picked = await page.evaluate(() => {
    const listbox = document.querySelector('[data-sg-popover]:not([hidden])[role="listbox"]');
    const options = Array.from(listbox.querySelectorAll('[role="option"]'));
    const target = options.find((o) => !/全部/.test(o.textContent)) ?? options[0];
    target.click();
    return target.textContent.trim();
  });
  await wait(500);
  const afterPick = await page.evaluate(() => {
    const panel = document.querySelector('[data-list-tools-panel]:not([hidden])');
    return {
      listboxOpen: !!document.querySelector('[data-sg-popover]:not([hidden])[role="listbox"]'),
      toolsOpen: !!panel && !panel.hasAttribute('hidden'),
      panelInViewport: (() => {
        const p = document.querySelector('[data-list-tools-panel]:not([hidden])');
        const r = p.getBoundingClientRect();
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      })(),
      count: document.querySelector('[data-page-count]')?.textContent,
      focusLabel: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
    };
  });
  check('F：选择筛选项后外层筛选面板保持打开且仍在视口内', !afterPick.listboxOpen && afterPick.toolsOpen && afterPick.panelInViewport, { picked, afterPick });
  check('F：筛选真实生效（计数出现 shown / total）', /共 \d+ \/ \d+ 条|共 \d+ 条/.test(afterPick.count ?? ''), { picked, count: afterPick.count });
  await page.keyboard.press('Escape');
  await wait(250);
  const escTools = await page.evaluate(() => {
    const panel = document.querySelector('[data-list-tools-panel]:not([hidden])');
    return { toolsOpen: !!panel && !panel.hasAttribute('hidden'), focusLabel: document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.slice(0, 10) };
  });
  check('F：Esc 关闭筛选面板并归还焦点到筛选按钮', !escTools.toolsOpen && escTools.focusLabel === '筛选与排序', escTools);

  /* ---------- G. 首页作用域弹层（底部 composer 向上）+ @ 引用 ---------- */
  await gotoNav('记录');
  await wait(600);
  await clickVisible('[aria-label^="输入范围"]');
  await wait(350);
  const scope = await inspectPanel('[role="dialog"]:not([hidden])[aria-label="选择输入作用的对象范围"]', 'scope');
  report.panels.scope = scope;
  assertPopoverHealthy('G 作用域弹层', scope, { side: 'top' });
  await page.keyboard.press('Escape');
  await wait(250);
  check(
    'G：Esc 关闭作用域弹层并归还焦点',
    await page.evaluate(() => {
      const open = !!document.querySelector('[role="dialog"]:not([hidden])[aria-label="选择输入作用的对象范围"]');
      return !open && /输入范围/.test(document.activeElement?.getAttribute('aria-label') ?? '');
    })
  );

  const textarea = await findVisible('textarea');
  if (!textarea) throw new Error('找不到可见 composer textarea');
  await textarea.click();
  await page.keyboard.type('@');
  await wait(500);
  const mention = await inspectPanel('[role="listbox"]:not([hidden])[aria-label="引用对象"]', 'mention');
  report.panels.mention = mention;
  assertPopoverHealthy('G @ 引用列表', mention, { side: 'top' });
  const mentionFocus = await page.evaluate(() => document.activeElement?.tagName);
  check('G：@ 引用列表打开时焦点仍在 textarea', mentionFocus === 'TEXTAREA', { focus: mentionFocus });
  await page.keyboard.press('Escape');
  await wait(300);
  check(
    'G：Esc 关闭 @ 引用列表（textarea 保留焦点）',
    await page.evaluate(() => ({
      open: !!document.querySelector('[role="listbox"]:not([hidden])[aria-label="引用对象"]'),
      active: document.activeElement?.tagName,
    })).then((r) => !r.open && r.active === 'TEXTAREA')
  );

  /* ---------- H. 日历图例面板 ---------- */
  await page.mouse.move(700, 400);
  await gotoNav('日历');
  await wait(800);
  const legendBtn = await page.evaluate(() => {
    const legend = document.querySelector('[data-calendar-legend]');
    const btn = legend?.querySelector('button[aria-haspopup="dialog"]');
    if (!btn) return null;
    const r = btn.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: btn.getAttribute('aria-label') };
  });
  check('H：日历图例已渲染', Boolean(legendBtn), legendBtn);
  if (legendBtn) {
    await page.mouse.move(legendBtn.x, legendBtn.y);
    await wait(400);
    const legend = await inspectPanel('[data-calendar-legend="hover"]:not([hidden])', 'legend');
    report.panels.legend = legend;
    assertPopoverHealthy('H 日历图例面板', legend, { side: 'bottom' });
    await shot('calendar-legend-panel-light');
    // 指针移入面板：保持打开（hover 不受 portal 影响）
    await page.mouse.move(legend.rect.left + 30, legend.rect.top + 40);
    await wait(350);
    const stays = await page.evaluate(() => {
      const p = document.querySelector('[data-calendar-legend="hover"]:not([hidden])');
      return !!p && !p.hasAttribute('hidden');
    });
    check('H：鼠标从图例 icon 移入面板仍保持打开', stays);
    await page.mouse.move(760, 700);
    await wait(350);
    const closed = await page.evaluate(() => !document.querySelector('[data-calendar-legend="hover"]:not([hidden])'));
    check('H：鼠标移出后关闭', closed);
  }

  /* ---------- I. 移动端（390×844）：筛选面板 + 「+」菜单 ---------- */
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await wait(500);
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
  await wait(1000);
  await page.evaluate(() => document.querySelector('[data-mobile-tab="todo"]')?.click());
  await wait(900);
  await clickVisible('[data-list-tools-trigger]');
  await wait(400);
  const mTools = await inspectPanel('[data-list-tools-panel]:not([hidden])', 'mobileTools');
  report.panels.mobileTools = mTools;
  assertPopoverHealthy('I 移动端筛选面板', mTools, { side: 'bottom' });
  await page.keyboard.press('Escape');
  await wait(250);

  await page.evaluate(() => document.querySelector('[data-mobile-tab="capture"]')?.click());
  await wait(900);
  // 移动端「+」附件菜单（默认在 md 以下显示）
  const addBtn = await findVisible('[data-mobile-add]');
  check('I：移动端「+」附件按钮存在', Boolean(addBtn));
  if (addBtn) {
    await addBtn.click();
    await wait(400);
    const menu = await inspectPanel('[data-mobile-add-menu]:not([hidden])', 'mobileAdd');
    report.panels.mobileAdd = menu;
    assertPopoverHealthy('I 移动端「+」菜单', menu, { side: 'top' });
    const menuItems = await page.evaluate(() => {
      const m = document.querySelector('[data-mobile-add-menu]:not([hidden])');
      const r = m.getBoundingClientRect();
      const els = Array.from(m.querySelectorAll('[role="menuitem"]'));
      return {
        count: els.length,
        allInside: els.every((e) => {
          const b = e.getBoundingClientRect();
          return b.top >= r.top - 1 && b.bottom <= r.bottom + 1 && b.left >= r.left - 1 && b.right <= r.right + 1;
        }),
      };
    });
    check('I：菜单 3 项完整落在面板内未被裁剪', menuItems.count === 3 && menuItems.allInside, menuItems);
    await shot('mobile-390-composer-add-menu-light');
    await page.keyboard.press('Escape');
    await wait(250);
    check('I：Esc 关闭移动端「+」菜单', await page.evaluate(() => !document.querySelector('[data-mobile-add-menu]:not([hidden])')));
  }

  /* ---------- J. 控制台干净 ---------- */
  check('J：全程 0 页面错误 / 0 非 HMR console error', pageErrors.length === 0, pageErrors.slice(0, 5));

  report.page_errors = pageErrors;
  report.failed = results.filter((r) => !r.ok).length;
  report.passed = results.filter((r) => r.ok).length;
  report.finished_at = new Date().toISOString();
  writeFileSync(join(SHOTS, 'popover-verify.json'), JSON.stringify(report, null, 2));
  console.log(`\n结果：${report.passed} 通过 / ${report.failed} 失败；报告 → docs/design/ui-r9-shots/popover-verify.json`);
  process.exitCode = report.failed === 0 ? 0 : 1;
} catch (err) {
  console.error('验证脚本异常：', err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
