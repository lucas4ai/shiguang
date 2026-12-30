/**
 * Item 107 实测（待确认 / 设置 / 记录页 / 侧边栏细节核查修复，无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3247 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录副本> node server.js
 *   node scripts/verify-item107-cdp.mjs --base-url http://127.0.0.1:3247 \
 *        --out docs/design/ui-item107-shots
 *
 * 输出：PC 1440×900 + 手机 390×844 截图与 metrics.json（computed 字号 / 间距 / 抽屉让位 /
 * 三图标 / 参与者单行与自动收起 / 描述文本域定高滚动 / 待确认移动端热区）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3247');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item107-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item107-cdp-${Date.now()}`);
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
  await sleep(250);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item107=${tag}` });
  await sleep(2600);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 700, button: 'none', buttons: 0 });
  await sleep(200);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 550));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 500));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
async function clickSelector(sel, wait = 450) {
  return evaluate(`(async () => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return false;
    el.click();
    await new Promise(r => setTimeout(r, ${wait}));
    return true;
  })()`);
}
async function preparePending() {
  const objects = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  const todo = objects.find((o) => o.spec_urn === 'urn:shiguang:object:todo:1' && !o.deleted_at);
  const bill = objects.find((o) => o.spec_urn === 'urn:shiguang:object:bill:1' && !o.deleted_at);
  if (!todo || !bill) return { ok: false };
  const now = Date.now();
  const state = {
    pending: {
      [todo.object_id]: {
        rule_id: 'todo_overdue_ask',
        asked_at: new Date(now - 2 * 86_400_000).toISOString(),
        defer_count: 0,
      },
      [bill.object_id]: {
        rule_id: 'bill_overdue_ask',
        asked_at: new Date(now - 1 * 86_400_000).toISOString(),
        defer_count: 1,
      },
    },
    deferCounts: { [bill.object_id]: 1 },
  };
  const res = await fetch(`${baseUrl}/api/repo/meta/expiry_policy_state_v1`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: state }),
  });
  // 避免启动惰性扫描覆盖注入的 pending（lastRun 设为刚刚）。
  await fetch(`${baseUrl}/api/repo/meta/expiry_policy_last_run_v1`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: new Date().toISOString() }),
  });
  // 注入一条可撤销台账，验证「最近自动处理（可撤销）」区块与撤销动作。
  const undoEntry = {
    entries: [
      {
        id: 'expu_test107',
        object_id: bill.object_id,
        spec_urn: bill.spec_urn,
        rule_id: 'bill_overdue_ask',
        reason: '过期自动归档',
        at: new Date(now - 3600_000).toISOString(),
        before: { 'payload.status': bill.payload?.status ?? 'active' },
        ops: [{ path: 'payload.status', value: 'archived' }],
      },
    ],
  };
  await fetch(`${baseUrl}/api/repo/meta/expiry_policy_undo_v1`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value: undoEntry }),
  });
  return { ok: res.ok, todo: todo.object_id, bill: bill.object_id, todoTitle: todo.payload?.title, billTitle: bill.payload?.title };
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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {}, consoleErrors: [] };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      report.consoleErrors.push(msg.params?.exceptionDetails?.exception?.description ?? 'exception');
    }
  });
  const capture = async (name, note) => {
    await moveAway();
    await sleep(150);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item107] shot ${name}: ${note}`);
  };

  report.checks.pendingSeed = await preparePending();

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');

  // 1) 记录页
  await hoverSidebar();
  report.checks.navCapture = await clickTab('记录');
  await sleep(300);
  await capture('desktop-1440-record', '记录页（事实流 + composer 固定末成员）');
  report.checks.recordPc = await evaluate(`(() => {
    const root = document.querySelector('[data-home-digest]');
    const facts = document.querySelector('[data-home-digest-facts]');
    const head = document.querySelector('#home-digest-today-title');
    const composer = document.querySelector('.sg-composer-shell');
    const main = document.querySelector('main');
    const cs = head ? getComputedStyle(head) : null;
    return {
      hasRoot: !!root,
      factsClass: facts?.className ?? null,
      factsScroll: facts ? { scrollH: facts.scrollHeight, clientH: facts.clientHeight, overflowY: getComputedStyle(facts).overflowY } : null,
      headFont: cs ? { size: cs.fontSize, lineHeight: cs.lineHeight, weight: cs.fontWeight } : null,
      composerBottom: composer ? Math.round(composer.getBoundingClientRect().bottom) : null,
      viewportH: window.innerHeight,
      mainScrollH: main?.scrollHeight, mainClientH: main?.clientHeight,
      docScrollW: document.documentElement.scrollWidth,
      variants: [...new Set([...document.querySelectorAll('[data-home-digest] h1,[data-home-digest] h2,[data-home-digest] p,[data-home-digest] button,[data-home-digest] span')].filter(e=>e.textContent.trim()&&e.getClientRects().length).map(e=>{const c=getComputedStyle(e);return c.fontSize+'/'+c.lineHeight;}))],
    };
  })()`);

  // 2) 待确认
  await load('pending');
  await hoverSidebar();
  report.checks.navPending = await clickTab('待确认');
  await sleep(500);
  await capture('desktop-1440-pending', '待确认页（统一控件语言，无冗余说明段落）');
  report.checks.pendingPc = await evaluate(`(() => {
    const root = document.querySelector('[data-pending-review-view]');
    const h2 = root?.querySelector('h2');
    const items = [...document.querySelectorAll('[data-pending-item]')];
    const first = items[0];
    const btn = first?.querySelector('[data-pending-accept]');
    const cs = btn ? getComputedStyle(btn) : null;
    const h2cs = h2 ? getComputedStyle(h2) : null;
    return {
      count: items.length,
      countText: document.querySelector('[data-pending-count]')?.textContent?.trim(),
      h2Font: h2cs ? { size: h2cs.fontSize, lineHeight: h2cs.lineHeight, weight: h2cs.fontWeight } : null,
      hasLongIntro: document.body.innerText.includes('过期对象会在这里问一次'),
      acceptBtn: cs ? { h: Math.round(btn.getBoundingClientRect().height), font: cs.fontSize + '/' + cs.lineHeight, radius: cs.borderRadius, bg: cs.backgroundColor } : null,
      applyAll: document.querySelector('[data-pending-apply-all]')?.textContent?.trim(),
      selectValue: document.querySelector('[aria-label="过期信息默认策略"]')?.value,
      undoItems: document.querySelectorAll('[data-expiry-undo-item]').length,
    };
  })()`);
  // 交互：选一条「已完成」→ 条目减少；策略下拉切换仍可用
  report.checks.pendingInteraction = await evaluate(`(async () => {
    const before = document.querySelectorAll('[data-pending-item]').length;
    const accept = document.querySelector('[data-pending-accept]');
    if (accept) { accept.click(); await new Promise(r => setTimeout(r, 900)); }
    const after = document.querySelectorAll('[data-pending-item]').length;
    const scan = [...document.querySelectorAll('[data-pending-review-view] button')].find(b => b.textContent.includes('立即扫描'));
    const scanOk = !!scan && !scan.disabled;
    const undoBefore = document.querySelectorAll('[data-expiry-undo-item]').length;
    const undoBtn = document.querySelector('[data-expiry-undo-item] button');
    undoBtn?.click();
    await new Promise(r => setTimeout(r, 900));
    const undoAfter = document.querySelectorAll('[data-expiry-undo-item]').length;
    return { before, after, acceptedRemoved: after < before, scanOk, undoBefore, undoAfter, undoWorked: undoBefore > 0 && undoAfter < undoBefore };
  })()`);

  // 3) 设置
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
  await hoverSidebar();
  report.checks.navSettings = await clickTab('设置');
  await sleep(500);
  await capture('desktop-1440-settings', '设置页（数据 / 自动化 / 高级 三组，控件 token 化）');
  report.checks.settingsPc = await evaluate(`(() => {
    const root = document.querySelector('[data-settings-root]');
    const groups = [...root.querySelectorAll('[data-settings-group]')].map(g => g.getAttribute('data-settings-group'));
    const cards = [...root.querySelectorAll('.sg-settings-card')];
    const firstBtn = root.querySelector('.sg-settings-btn');
    const input = root.querySelector('.sg-settings-input');
    const bcs = firstBtn ? getComputedStyle(firstBtn) : null;
    const ics = input ? getComputedStyle(input) : null;
    return {
      groups,
      cards: cards.length,
      rows: root.querySelectorAll('.sg-settings-row').length,
      inputs: root.querySelectorAll('.sg-settings-input').length,
      firstBtnPadding: bcs ? bcs.paddingTop + ' ' + bcs.paddingBottom : null,
      input: ics ? { fontSize: ics.fontSize, lineHeight: ics.lineHeight, borderRadius: ics.borderRadius } : null,
      feedbackGroup: root.querySelector('[data-feedback-panel]')?.closest('[data-settings-group]')?.getAttribute('data-settings-group') ?? null,
      hasSyncNote: !!root.querySelector('[data-sync-channel]'),
      docScrollW: document.documentElement.scrollWidth,
    };
  })()`);

  // 4) 侧边栏（日程：参与者 + 描述）
  await load('sidebar');
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
  await hoverSidebar();
  report.checks.navObjects = await clickTab('对象');
  await hoverSidebar();
  report.checks.navEvent = await clickTab('日程');
  await sleep(500);
  report.checks.openEvent = await evaluate(`(async () => {
    const rows = [...document.querySelectorAll('[data-object-row]')];
    const target = rows.find(r => (r.textContent || '').includes('和贝塔季度复盘')) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    target.click();
    await new Promise(r => setTimeout(r, 700));
    return { opened: !!document.querySelector('[data-object-detail-drawer]'), rows: rows.length, text: target.textContent.slice(0, 20) };
  })()`);
  await capture('desktop-1440-sidebar-event', '侧边栏（让位 480px + 三图标 + 描述定高 + 参与者）');
  report.checks.sidebarPc = await evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    const panel = drawer?.querySelector('.sg-detail-drawer-panel');
    const main = document.querySelector('main');
    const mainCol = document.querySelector('.sg-app-main');
    const actions = [...(drawer?.querySelectorAll('[data-detail-action]') ?? [])];
    const deleteBtn = drawer?.querySelector('[data-detail-action="delete"]');
    const textarea = drawer?.querySelector('.sg-detail-prop textarea');
    const tcs = textarea ? getComputedStyle(textarea) : null;
    const grid = drawer?.querySelector('.sg-detail-prop-grid');
    const props = [...(drawer?.querySelectorAll('.sg-detail-prop') ?? [])];
    const shell = document.querySelector('.sg-app-shell');
    const pr = panel?.getBoundingClientRect();
    const mr = mainCol?.getBoundingClientRect();
    const drawerLeft = pr?.left ?? null;
    const propsInfo = props.map(p => ({ label: p.querySelector('.sg-detail-prop__label')?.textContent?.trim(), stack: p.classList.contains('sg-detail-prop--stack'), h: Math.round(p.getBoundingClientRect().height) }));
    const tcsPanel = panel ? getComputedStyle(panel) : null;
    return {
      drawerOpen: !!drawer,
      shellAttr: shell?.getAttribute('data-detail-drawer-open'),
      panelWidth: pr ? Math.round(pr.width) : null,
      mainColPaddingRight: mainCol ? getComputedStyle(mainCol).paddingRight : null,
      mainColWidth: mr ? Math.round(mr.width) : null,
      contentFits: (() => { const m = main?.getBoundingClientRect(); return m && pr ? Math.round(m.right) <= Math.round(pr.left) + 1 : null; })(),
      mainWidth: main ? Math.round(main.getBoundingClientRect().width) : null,
      mainRight: main ? Math.round(main.getBoundingClientRect().right) : null,
      drawerLeft: pr ? Math.round(pr.left) : null,
      docScrollW: document.documentElement.scrollWidth,
      actionsCount: actions.length,
      actionKinds: actions.map(a => a.getAttribute('data-detail-action')),
      deleteColor: deleteBtn ? getComputedStyle(deleteBtn).color : null,
      textarea: textarea && tcs ? {
        h: Math.round(textarea.getBoundingClientRect().height),
        font: tcs.fontSize + '/' + tcs.lineHeight,
        overflowY: tcs.overflowY,
        resize: tcs.resize,
        scrollH: textarea.scrollHeight,
        clientH: textarea.clientHeight,
      } : null,
      gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns : null,
      pairRows: propsInfo.filter(p => p.stack).map(p => p.label),
      rowLabels: propsInfo.map(p => p.label),
      titleFont: (() => { const t = drawer?.querySelector('.sg-detail-panel__title'); if (!t) return null; const c = getComputedStyle(t); return c.fontSize + '/' + c.lineHeight + ' w' + c.fontWeight; })(),
      drawerFonts: [...new Set([...(drawer?.querySelectorAll('h1,h2,h3,h4,p,span,button,label,input,textarea,select') ?? [])].filter(e => e.textContent.trim() && e.getClientRects().length).map(e => { const c = getComputedStyle(e); return c.fontSize + '/' + c.lineHeight; }))],
      bodyFont: tcsPanel ? tcsPanel.fontSize : null,
    };
  })()`);

  // 三图标：删除图标弹确认（不直接执行）
  report.checks.deleteConfirm = await evaluate(`(async () => {
    const btn = document.querySelector('[data-detail-action="delete"]');
    if (!btn) return { ok: false };
    btn.click();
    await new Promise(r => setTimeout(r, 350));
    const pop = document.querySelector('[data-detail-delete-confirm]');
    const text = pop?.textContent ?? '';
    const cancel = pop ? [...pop.querySelectorAll('button')].find(b => b.textContent.includes('取消')) : null;
    cancel?.click();
    await new Promise(r => setTimeout(r, 250));
    return { ok: !!pop, text: text.slice(0, 40), closed: !document.querySelector('[data-detail-delete-confirm]') };
  })()`);

  // 参与者选择器：单行展示 + 选完自动收起
  report.checks.attendeePicker = await evaluate(`(async () => {
    const section = document.querySelector('[data-object-detail-drawer] section[aria-label="参与者"]');
    if (!section) return { ok: false, reason: 'no attendee section' };
    const toggle = [...section.querySelectorAll('button')].find(b => b.textContent.includes('添加参与者') || b.textContent.includes('收起选择器'));
    toggle?.click();
    await new Promise(r => setTimeout(r, 300));
    const options = [...section.querySelectorAll('[data-attendee-option]')];
    const rows = options.map(o => { const r = o.getBoundingClientRect(); return { text: o.textContent.replace(/\\s+/g, ' ').trim(), h: Math.round(r.height) }; });
    return { ok: options.length > 0, rows, pickerOpenBefore: options.length > 0 };
  })()`);
  await capture('desktop-1440-sidebar-attendee-picker', '参与者选择器（姓名 + 分类/机构同一行）');
  report.checks.attendeeAutoClose = await evaluate(`(async () => {
    const section = document.querySelector('[data-object-detail-drawer] section[aria-label="参与者"]');
    const option = section?.querySelector('[data-attendee-option] input[type="checkbox"]');
    if (!option) return { ok: false };
    const wasChecked = option.checked;
    // 选一个未勾选的联系人（若已勾选先取消再勾选会触发 checked=true 收起）
    const target = [...(section?.querySelectorAll('[data-attendee-option] input[type="checkbox"]') ?? [])].find(i => !i.checked) || option;
    target.click();
    await new Promise(r => setTimeout(r, 500));
    const stillOpen = !!section?.querySelector('[data-attendee-option]');
    const chips = section?.querySelectorAll('[data-attendee-chip]').length ?? 0;
    return { ok: true, wasChecked, stillOpen, chips };
  })()`);

  // 描述文本域滚动条可用（注入长文测滚动，仅隔离副本）
  report.checks.textareaScroll = await evaluate(`(async () => {
    const ta = document.querySelector('[data-object-detail-drawer] .sg-detail-prop textarea');
    if (!ta) return { ok: false };
    const cs = getComputedStyle(ta);
    const before = ta.scrollHeight;
    ta.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(ta, ta.value + '\\n' + '长描述行用于验证内部滚动。'.repeat(20));
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 200));
   return { ok: ta.scrollHeight > ta.clientHeight, height: Math.round(ta.getBoundingClientRect().height), font: cs.fontSize + '/' + cs.lineHeight, overflowY: cs.overflowY, resize: cs.resize, scrollH: ta.scrollHeight, clientH: ta.clientHeight, before };
  })()`);

  // 点主视图空白关闭侧边栏（并保留主视图交互）
  report.checks.clickMainClose = await evaluate(`(async () => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    if (!drawer) return { ok: false, reason: 'no drawer' };
    const main = document.querySelector('main');
    const mr = main.getBoundingClientRect();
    // 主视图内左上角空白处（避开按钮/行）
    const x = mr.left + 16;
    const y = mr.top + mr.height - 24;
    const target = document.elementFromPoint(x, y);
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    await new Promise(r => setTimeout(r, 350));
    return { ok: !document.querySelector('[data-object-detail-drawer]'), target: target?.tagName + '.' + (target?.className || '').toString().slice(0, 20) };
  })()`);

  // ── 手机 390×844 ───────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');

  // 记录页手机
  await clickMobileTab('capture');
  await sleep(350);
  await capture('mobile-390-record', '手机记录页（一屏不滚动，composer 贴底）');
  report.checks.recordMobile = await evaluate(`(() => {
    const composer = document.querySelector('.sg-composer-shell');
    return {
      hasDigest: !!document.querySelector('[data-home-digest]'),
      composerBottom: composer ? Math.round(composer.getBoundingClientRect().bottom) : null,
      viewportH: window.innerHeight,
      docScrollW: document.documentElement.scrollWidth,
    };
  })()`);

  // 待确认手机
  await clickMobileTab('objects');
  await clickSelector('[data-mobile-objects-tool="pending"]', 600);
  await capture('mobile-390-pending', '手机待确认（操作热区 ≥40px）');
  report.checks.pendingMobile = await evaluate(`(() => {
    const root = document.querySelector('[data-pending-review-view]');
    const buttons = [...(root?.querySelectorAll('button') ?? [])].filter(b => b.getClientRects().length);
    const select = root?.querySelector('select');
    return {
      found: !!root,
      minButtonH: buttons.length ? Math.min(...buttons.map(b => Math.round(b.getBoundingClientRect().height))) : null,
      selectH: select ? Math.round(select.getBoundingClientRect().height) : null,
      actionRowOverflowX: [...(root?.querySelectorAll('[data-pending-actions]') ?? [])].map(r => ({ scrollW: r.scrollWidth, clientW: r.clientWidth, wrap: getComputedStyle(r).flexWrap })),
      docScrollW: document.documentElement.scrollWidth,
      h2Font: (() => { const h = root?.querySelector('h2'); if (!h) return null; const c = getComputedStyle(h); return c.fontSize + '/' + c.lineHeight; })(),
    };
  })()`);

  // 设置手机
  await clickMobileTab('objects');
  await clickSelector('[data-mobile-objects-tool="settings"]', 600);
  await capture('mobile-390-settings', '手机设置页（inset-grouped 紧凑）');
  report.checks.settingsMobile = await evaluate(`(() => {
    const root = document.querySelector('[data-settings-root]');
    const cards = [...(root?.querySelectorAll('.sg-settings-card') ?? [])].filter(c => c.getClientRects().length);
    const btns = [...(root?.querySelectorAll('button') ?? [])].filter(b => b.getClientRects().length);
    return {
      found: !!root,
      groups: root ? root.querySelectorAll('[data-settings-group]').length : 0,
      minBtnH: btns.length ? Math.min(...btns.map(b => Math.round(b.getBoundingClientRect().height))) : null,
      firstCardPad: cards[0] ? getComputedStyle(cards[0]).padding : null,
      docScrollW: document.documentElement.scrollWidth,
    };
  })()`);

  // 手机侧边栏（日程详情 sheet：参与者 + 描述）
  await clickMobileTab('objects');
  await clickSelector('[data-mobile-object-type="event"]', 600);
  await evaluate(`(async () => {
    const rows = [...document.querySelectorAll('[data-object-row]')];
    const target = rows.find(r => (r.textContent || '').includes('和贝塔季度复盘')) || rows[0];
    target?.click();
    await new Promise(r => setTimeout(r, 700));
    return true;
  })()`);
  report.checks.sidebarMobile = await evaluate(`(() => {
    const sheet = document.querySelector('[data-object-detail-sheet]');
    const panel = sheet?.querySelector('.sg-detail-drawer-panel') || sheet;
    const ta = sheet?.querySelector('.sg-detail-prop textarea');
    const iconBtns = [...(sheet?.querySelectorAll('[data-detail-action]') ?? [])];
    return {
      sheetOpen: !!sheet,
      width: panel ? Math.round(panel.getBoundingClientRect().width) : null,
      actions: iconBtns.length,
      iconH: iconBtns[0] ? Math.round(iconBtns[0].getBoundingClientRect().height) : null,
      textarea: ta ? { h: Math.round(ta.getBoundingClientRect().height), font: getComputedStyle(ta).fontSize + '/' + getComputedStyle(ta).lineHeight, overflowY: getComputedStyle(ta).overflowY } : null,
      docScrollW: document.documentElement.scrollWidth,
    };
  })()`);
  await capture('mobile-390-sidebar-event', '手机日程详情 Sheet（参与者 + 描述）');
  // 手机参与者选择器单行 + 选完自动收起
  await evaluate(`(async () => {
    const section = document.querySelector('[data-object-detail-sheet] section[aria-label="参与者"]');
    const toggle = [...(section?.querySelectorAll('button') ?? [])].find(b => b.textContent.includes('添加参与者') || b.textContent.includes('收起选择器'));
    toggle?.click();
    await new Promise(r => setTimeout(r, 300));
    return true;
  })()`);
  report.checks.attendeeMobileRows = await evaluate(`(() => {
    const section = document.querySelector('[data-object-detail-sheet] section[aria-label="参与者"]');
    const opts = [...(section?.querySelectorAll('[data-attendee-option]') ?? [])];
    return opts.map(o => ({ text: o.textContent.replace(/\\s+/g, ' ').trim(), h: Math.round(o.getBoundingClientRect().height) }));
  })()`);
  await capture('mobile-390-sidebar-attendee-picker', '手机参与者选择器单行');
  report.checks.attendeeMobile = await evaluate(`(async () => {
    const section = document.querySelector('[data-object-detail-sheet] section[aria-label="参与者"]');
    if (!section) return { ok: false };
    const target = [...section.querySelectorAll('[data-attendee-option] input[type="checkbox"]')].find(i => !i.checked) || section.querySelector('[data-attendee-option] input[type="checkbox"]');
    target?.click();
    await new Promise(r => setTimeout(r, 500));
    return { ok: true, autoClosed: !section.querySelector('[data-attendee-option]') };
  })()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item107] metrics written');
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
