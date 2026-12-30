/**
 * Item 114 实测（记录页去重/层级 + 待确认修复 + 设置收口 + composer 统一 + 视图恢复，无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3262 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/verify-item114-cdp.mjs --base-url http://127.0.0.1:3262 \
 *        --out docs/design/ui-item114-shots
 *
 * 覆盖：待确认 F5 恢复 / 记录页「今日结算」去重与层级（PC + 手机）/ 10 类对象页 dock gap=16 /
 *       设置页（主题外观组 / 运行状态无路径 Blob / 高级分组折叠 / 自定义对象无 URN / 配方表单 13px /
 *       每日结算默认折叠）/ 待确认（去内部 ID / 升级项置顶 / 手机操作行换行且按钮全可见热区 ≥40）。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3262');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item114-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item114-cdp-${Date.now()}`);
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
const closeToast = () =>
  evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item114=${tag}` });
  await sleep(2800);
  await closeToast();
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(320);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 700, button: 'none', buttons: 0 });
  await sleep(180);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 600));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 550));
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
async function putMeta(key, value) {
  const res = await fetch(`${baseUrl}/api/repo/meta/${key}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ value }),
  });
  return res.ok;
}
async function post(pathname, body) {
  const res = await fetch(`${baseUrl}/api/repo${pathname}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: baseUrl },
    body: JSON.stringify(body),
  });
  return res.ok;
}

/** 注入隔离验收数据（书单自定义对象 / 待确认 3 条含升级置顶 / 撤销台账 / 每日结算摘要 + 提醒日志）。 */
async function prepareData() {
  // 9 类对象（日程/账单/联系人/任务/笔记/灵感/剪藏/视觉 + 3 待办）。
  spawnSync('node', ['scripts/seed-item104-calendar.mjs', '--base-url', baseUrl], {
    cwd: process.cwd(),
    encoding: 'utf8',
  });

  const customSpec = {
    spec_urn: 'urn:shiguang:object:custom:obj-dsj3:1',
    schema_version: '1.0.0',
    title: '书单',
    description: '用户自定义对象：书单',
    payload_schema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', title: '标题', description: '书单标题' },
        author: { type: 'string', title: '作者', description: '作者' },
        status: { type: 'string', enum: ['想读', '在读', '已读'], title: '状态', description: '状态' },
        rating: { type: 'number', title: '评分', description: '评分' },
      },
      additionalProperties: true,
    },
    actions: [{ name: 'edit', label: '编辑字段', mode: 'sync', permission: 'local_write' }],
    search_index: { title_field: 'title', body_fields: ['author', 'status'], facet_fields: ['rating'] },
    merge_rules: { title: 'lww', author: 'lww', status: 'lww', rating: 'lww' },
  };
  await post('/custom-specs', customSpec);

  const now = Date.now();
  const iso = (daysAgo) => new Date(now - daysAgo * 86_400_000).toISOString();
  const customObj = {
    object_id: 'item114_book_1',
    spec_urn: customSpec.spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '设计心理学', author: '唐·诺曼', status: '在读', rating: 5 },
    field_locks: {},
    version_hlc: 'hlc-item114-book',
    created_at: iso(0),
    updated_at: iso(0),
  };
  await post('/objects', customObj);

  // 待确认：升级项（高优待办）asked_at 最新，但必须排在最前；其余按 asked_at 升序。
  const state = {
    pending: {
      item104_todo_1: { rule_id: 'todo_overdue_ask', asked_at: iso(1), defer_count: 0 },
      item104_todo_2: { rule_id: 'todo_overdue_ask', asked_at: iso(3), defer_count: 0 },
      item104_bill_1: { rule_id: 'bill_overdue_ask', asked_at: iso(2), defer_count: 0 },
    },
    deferCounts: {},
  };
  await putMeta('expiry_policy_state_v1', state);
  await putMeta('expiry_policy_last_run_v1', new Date(now).toISOString());
  await putMeta('expiry_policy_config_v1', { version: 1, enabled: true, mode: 'ask', tz_offset_minutes: null, max_auto_actions_per_run: 50, rules: null });

  // 撤销台账：只应显示中文规则名 + 对象标题/类型，不暴露 rule_id / expiry: / urn。
  const undoEntry = {
    entries: [
      {
        id: 'expu_item114_1',
        object_id: 'item104_event_1',
        spec_urn: 'urn:shiguang:object:event:1',
        rule_id: 'event_ended_done',
        reason: 'expiry:event_ended_done:timeout',
        at: iso(0.01),
        before: { 'payload.status': 'scheduled' },
        ops: [{ path: 'payload.status', value: 'done' }],
      },
      {
        id: 'expu_item114_2',
        object_id: 'item104_todo_3',
        spec_urn: 'urn:shiguang:object:todo:1',
        rule_id: 'todo_overdue_ask',
        reason: 'expiry:todo_overdue_ask:auto',
        at: iso(0.02),
        before: { 'payload.status': 'open' },
        ops: [{ path: 'payload.status', value: 'archived' }],
      },
    ],
  };
  await putMeta('expiry_policy_undo_v1', undoEntry);

  // 每日结算摘要 + 到点提醒日志（提醒计数应并入同一行，页面「今日结算」只出现一次）。
  const sweepSummary = {
    at: new Date(now - 3_600_000).toISOString(),
    trigger: 'scheduled',
    patchCount: 2,
    archivedEvents: 2,
    completedTodos: 0,
    derivedContactReminders: 0,
    overdueTodos: 11,
    dueBills: 2,
    longOverdueBills: 0,
    staleClips: 1,
    skipped: [],
    notices: ['已归档 2 个日程', '11 个待办已逾期', '2 个账单已过到期日'],
    text: '今日结算：已归档 2 个日程 · 11 个待办已逾期 · 2 个账单已过到期日 · 1 条剪藏待读',
  };
  await putMeta('daily_sweep_last_summary', sweepSummary);
  await putMeta('daily_sweep_last_at', new Date(now).toISOString());
  await putMeta('daily_sweep_enabled', true);
  await post('/activity-logs', {
    log_id: 'log_item114_reminder_1',
    kind: 'system',
    created_at: new Date(now - 1_800_000).toISOString(),
    actor_kind: 'system',
    text: '提醒：待办「核对十二月同步协议快照」已到提醒时间',
    scope: 'due_reminder',
    spec_urn: 'urn:shiguang:object:todo:1',
    hit_count: 1,
    object_ids: ['item104_todo_1'],
  });
  return { ok: true, customUrn: customSpec.spec_urn };
}

const OBJECT_TYPE_TABS = ['待办', '笔记', '视觉', '灵感', '任务', '剪藏', '账单', '日程', '联系人', '书单'];

async function measureDock(round) {
  await hoverSidebar();
  const expanded = await clickTab('对象');
  await hoverSidebar();
  const out = {};
  for (const label of OBJECT_TYPE_TABS) {
    await hoverSidebar();
    const clicked = await clickTab(label);
    await sleep(500);
    out[label] = await evaluate(`(() => {
      // KeepAlivePane 会把多个对象页 composer 留在 DOM，只量当前可见的那个。
      const shell = [...document.querySelectorAll('.sg-composer-shell')].find(el => el.getClientRects().length > 0);
      const dock = shell?.closest('.shrink-0');
      const rect = shell?.getBoundingClientRect();
      const drect = dock?.getBoundingClientRect();
      const main = document.querySelector('main');
      return {
        clicked: ${JSON.stringify(clicked)},
        hasDock: !!dock,
        dockBottom: drect ? Math.round(drect.bottom) : null,
        composerBottom: rect ? Math.round(rect.bottom) : null,
        viewportH: window.innerHeight,
        gap: drect ? Math.round(window.innerHeight - drect.bottom) : null,
        gapComposer: rect ? Math.round(window.innerHeight - rect.bottom) : null,
        dockPadBottom: dock ? getComputedStyle(dock).paddingBottom : null,
        viewportGap: ${JSON.stringify(round)},
        mainPadBottom: main ? getComputedStyle(main).paddingBottom : null,
        docScrollW: document.documentElement.scrollWidth,
      };
    })()`);
  }
  return { expanded, pages: out };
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
    console.log(`[item114] shot ${name}: ${note}`);
  };

  // ── 0) 首次加载触发 demo 种子 → 注入隔离验收数据 ──────────────────────
  await setViewport(1440, 900, false);
  await load('boot');
  report.checks.seed = await prepareData();

  // ── 1) PC 1440×900 ────────────────────────────────────────────────────
  await load('desktop-record');
  await hoverSidebar();
  report.checks.navCapture = await clickTab('记录');
  await sleep(350);
  await capture('desktop-1440-record', '记录页（今日结算去重 + 层级 + 一屏不滚动）');
  report.checks.recordPc = await evaluate(`(() => {
    const main = document.querySelector('main');
    const text = main?.innerText ?? '';
    const digest = document.querySelector('[data-home-digest]');
    const facts = document.querySelector('[data-home-digest-facts]');
    const composer = document.querySelector('.sg-composer-shell');
    const todayHead = document.querySelector('#home-digest-today-title');
    const rowTitle = document.querySelector('[data-home-digest-row] span.text-title');
    const recentLine = document.querySelector('[data-home-digest-recent-line] p span:last-child, [data-home-digest-recent-line] button span:last-child');
    const sections = [...document.querySelectorAll('[data-home-digest-facts] > section')];
    const csOf = (el) => { if (!el) return null; const c = getComputedStyle(el); return { size: c.fontSize, lineHeight: c.lineHeight, weight: c.fontWeight }; };
    const lineCs = recentLine ? getComputedStyle(recentLine) : null;
    const lastBlock = sections[sections.length - 1]?.getBoundingClientRect();
    const composerRect = composer?.getBoundingClientRect();
    return {
      sweepCount: (text.match(/今日结算/g) ?? []).length,
      hasResultDock: !!document.querySelector('[data-result-dock]'),
      hasAdvance: !!document.querySelector('[data-result-dock-advance]'),
      hasReminderCount: text.includes('条提醒已响'),
      factsSectionCount: sections.length,
      blockCount: sections.length + (document.querySelector('[data-home-digest-ask]') ? 1 : 0),
      recentText: recentLine?.textContent?.trim()?.slice(0, 120) ?? null,
      todayHeadFont: csOf(todayHead),
      recentHeadFont: csOf(document.querySelector('#home-digest-recent-title')),
      rowTitleFont: csOf(rowTitle),
      recentLineFont: csOf(recentLine),
      recentClamp: lineCs ? { display: lineCs.display, clamp: lineCs.webkitLineClamp, h: recentLine.clientHeight, lh: lineCs.lineHeight } : null,
      clampedTwoLines: lineCs ? recentLine.clientHeight <= parseFloat(lineCs.lineHeight) * 2 + 2 : null,
      docH: document.documentElement.scrollHeight,
      docW: document.documentElement.scrollWidth,
      viewportH: window.innerHeight,
      mainOverflow: main ? getComputedStyle(main).overflowY : null,
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight } : null,
      factsScroll: facts ? { scrollH: facts.scrollHeight, clientH: facts.clientHeight } : null,
      composerBottom: composerRect ? Math.round(composerRect.bottom) : null,
      factsToComposerGap: lastBlock && composerRect ? Math.round(composerRect.top - lastBlock.bottom) : null,
      glyphVariants: [...new Set([...document.querySelectorAll('[data-home-digest] h1,[data-home-digest] h2,[data-home-digest] p,[data-home-digest] button,[data-home-digest] span')].filter(e => e.textContent.trim() && e.getClientRects().length).map(e => { const c = getComputedStyle(e); return c.fontSize + '/' + c.lineHeight; }))],
    };
  })()`);

  // 2) 待确认（排序 / 台账去 ID / F5 刷新恢复）
  await hoverSidebar();
  report.checks.navPending = await clickTab('待确认');
  await sleep(500);
  await capture('desktop-1440-pending', '待确认（升级项置顶 + 中文规则名台账 + 热区）');
  report.checks.pendingPc = await evaluate(`(() => {
    const root = document.querySelector('[data-pending-review-view]');
    const items = [...(root?.querySelectorAll('[data-pending-item]') ?? [])];
    const undoItems = [...(root?.querySelectorAll('[data-expiry-undo-item]') ?? [])];
    const undoText = undoItems.map(i => i.innerText.replace(/\\s+/g, ' ').trim());
    const buttons = [...(root?.querySelectorAll('button') ?? [])].filter(b => b.getClientRects().length);
    return {
      found: !!root,
      order: items.map(i => ({
        id: i.getAttribute('data-pending-item'),
        escalated: !!i.querySelector('[aria-label="需要优先处理"]'),
        text: i.innerText.split('\\n')[0].slice(0, 24),
      })),
      undoText,
      undoHasRawRuleId: undoText.some(t => /_[a-z]+_/.test(t) || /event_ended_done|todo_overdue_ask|bill_overdue_ask/.test(t)),
      undoHasUrn: undoText.some(t => /urn:/.test(t)),
      undoHasExpiryPrefix: undoText.some(t => /expiry:/.test(t)),
      undoShowsChineseRule: undoText.some(t => t.includes('日程结束归档')) && undoText.some(t => t.includes('待办逾期待确认')),
      undoShowsObjectTitle: undoText.some(t => t.includes('周四架构评审')) && undoText.some(t => t.includes('整理报销凭证与发票')),
      minButtonH: buttons.length ? Math.min(...buttons.map(b => Math.round(b.getBoundingClientRect().height))) : null,
      lastView: localStorage.getItem('shiguang_last_view'),
    };
  })()`);
  // F5：真实刷新后仍停留待确认
  await send('Page.reload', { ignoreCache: true });
  await sleep(2800);
  await closeToast();
  report.checks.pendingAfterF5 = await evaluate(`(() => {
    const root = document.querySelector('[data-pending-review-view]');
    return {
      stillPending: !!root,
      lastView: localStorage.getItem('shiguang_last_view'),
      items: root?.querySelectorAll('[data-pending-item]').length ?? 0,
      captureShown: !!document.querySelector('[data-home-digest]'),
    };
  })()`);

  // 3) 设置页
  await hoverSidebar();
  report.checks.navSettings = await clickTab('设置');
  await sleep(600);
  await capture('desktop-1440-settings', '设置页（外观组 + 运行状态无内部实现 + 三组折叠）');
  report.checks.settingsPc = await evaluate(`(() => {
    const root = document.querySelector('[data-settings-root]');
    const text = root?.innerText ?? '';
    const groups = [...(root?.querySelectorAll('[data-settings-group]') ?? [])].map(g => g.getAttribute('data-settings-group'));
    const themeToggle = root?.querySelector('[data-settings-theme-toggle]');
    const themeGroup = themeToggle?.closest('[data-settings-group]')?.getAttribute('data-settings-group');
    const advanced = root?.querySelector('[data-settings-advanced]');
    const diag = root?.querySelector('[data-repo-diagnostics]');
    const sweep = root?.querySelector('[data-daily-sweep-details]');
    const sweepSummary = root?.querySelector('[data-daily-sweep-summary]');
    const sRect = sweepSummary?.getBoundingClientRect();
    return {
      groups,
      themeGroup,
      themeLabel: themeToggle?.textContent?.trim(),
      advancedOpen: advanced?.open,
      advancedGroups: [...(root?.querySelectorAll('[data-advanced-group]') ?? [])].map(d => ({ id: d.getAttribute('data-advanced-group'), open: d.open, title: d.querySelector('summary')?.textContent?.trim() })),
      diagOpen: diag?.open,
      hasAbsPath: /[A-Za-z]:\\\\|\\\\.qa-item114|\\.qa-item114/.test(text),
      hasUrn: /urn:/.test(text),
      hasHlc: /HLC/.test(text),
      hasBlobLocal: /Blob local|local（本机数据目录）/.test(text),
      hasCopyDiagnostics: !!root?.querySelector('[data-settings-copy-diagnostics]'),
      sweepOpen: sweep?.open,
      sweepSummaryLine: sweepSummary ? { text: sweepSummary.textContent.trim().slice(0, 80), h: Math.round(sRect.height), truncate: getComputedStyle(sweepSummary).textOverflow } : null,
      groupOrder: groups,
      hasRewriteData: text.includes('重建检索索引'),
    };
  })()`);

  // 3b) 展开「高级」→ 分组默认折叠 → 展开自定义对象 → 列表无 URN + 配方表单 13px
  report.checks.settingsAdvanced = await evaluate(`(async () => {
    const root = document.querySelector('[data-settings-root]');
    const advanced = root?.querySelector('[data-settings-advanced]');
    advanced?.querySelector('summary')?.click();
    await new Promise(r => setTimeout(r, 300));
    const groups = [...(root?.querySelectorAll('[data-advanced-group]') ?? [])].map(d => ({ id: d.getAttribute('data-advanced-group'), open: d.open, title: d.querySelector('summary')?.textContent?.trim() }));
    const diag = root?.querySelector('[data-repo-diagnostics]');
    return {
      advancedOpen: advanced?.open,
      groups,
      diagOpenAfterAdvance: diag?.open,
    };
  })()`);
  await capture('desktop-1440-settings-advanced', '高级折叠（按主题分组，默认全折叠）');

  report.checks.settingsCustom = await evaluate(`(async () => {
    const root = document.querySelector('[data-settings-root]');
    const customGroup = root?.querySelector('[data-advanced-group="custom"]');
    customGroup?.querySelector('summary')?.click();
    await new Promise(r => setTimeout(r, 350));
    const panel = [...(root?.querySelectorAll('section') ?? [])].find(s => s.textContent?.includes('自定义对象配方'));
    const listItems = [...(root?.querySelectorAll('li') ?? [])].filter(li => li.textContent?.includes('书单') && li.querySelector('[data-custom-spec-copy]'));
    const listText = listItems.map(li => li.innerText.replace(/\\s+/g, ' ').trim());
    const nameInput = root?.querySelector('#custom-object-name');
    const slugInput = root?.querySelector('#custom-object-slug');
    const fieldInputs = [...(root?.querySelectorAll('input[aria-label^="字段 "]') ?? [])];
    const fontOf = (el) => { if (!el) return null; const c = getComputedStyle(el); return c.fontSize + '/' + c.lineHeight; };
    const diag = root?.querySelector('[data-repo-diagnostics]');
    return {
      customGroupOpen: customGroup?.open,
      listText,
      listHasUrn: listText.some(t => /urn:/.test(t)),
      listShowsFields: listText.some(t => /个字段/.test(t) && /条存量对象/.test(t)),
      copyBtn: !!listItems[0]?.querySelector('[data-custom-spec-copy]'),
      nameFont: fontOf(nameInput),
      slugFont: fontOf(slugInput),
      fieldFonts: fieldInputs.map(fontOf),
      formHasUrnText: (panel?.innerText ?? '').includes('urn:shiguang'),
      pageTextAfterOpen: root?.innerText ?? '',
      hasUrnAfterOpen: /urn:shiguang/.test(root?.innerText ?? ''),
      diagTextVisible: diag ? getComputedStyle(diag).display : null,
    };
  })()`);
  await capture('desktop-1440-settings-custom', '自定义对象（无 URN + 配方表单 13/20）');

  // 展开诊断信息（确认内部路径仅折叠内可见）
  report.checks.settingsDiagnostics = await evaluate(`(async () => {
    const root = document.querySelector('[data-settings-root]');
    const diag = root?.querySelector('[data-repo-diagnostics]');
    diag?.querySelector('summary')?.click();
    await new Promise(r => setTimeout(r, 250));
    return { open: diag?.open, text: diag?.innerText.replace(/\\s+/g, ' ').trim().slice(0, 160) };
  })()`);
  // 收起高级（回到默认态，避免影响 dock 测量）
  await evaluate(`(() => { const a = document.querySelector('[data-settings-advanced]'); if (a?.open) a.querySelector('summary')?.click(); return true; })()`);

  // 4) 9 类（+自定义）对象页 dock gap = 16
  await load('desktop-dock');
  await hoverSidebar();
  report.checks.dockPc = await measureDock('desktop');
  // 截图代表性对象页
  await hoverSidebar();
  await clickTab('待办');
  await sleep(400);
  await capture('desktop-1440-dock-todo', '待办对象页（dock gap 16）');
  await hoverSidebar();
  await clickTab('笔记');
  await sleep(400);
  await capture('desktop-1440-dock-note', '笔记对象页（dock gap 16）');
  await hoverSidebar();
  await clickTab('书单');
  await sleep(400);
  await capture('desktop-1440-dock-custom', '自定义对象页（dock gap 16）');

  // ── 5) 手机 390×844 ──────────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile-record');
  await clickMobileTab('capture');
  await sleep(400);
  await capture('mobile-390-record', '手机记录页（去重 + 层级 + 两行长句 + 一屏）');
  report.checks.recordMobile = await evaluate(`(() => {
    const main = document.querySelector('main');
    const text = main?.innerText ?? '';
    const composer = document.querySelector('.sg-composer-shell');
    const todayHead = document.querySelector('#home-digest-today-title');
    const rowTitle = document.querySelector('[data-home-digest-row] span.text-title');
    const recentLine = document.querySelector('[data-home-digest-recent-line] p span:last-child, [data-home-digest-recent-line] button span:last-child');
    const sections = [...document.querySelectorAll('[data-home-digest] section')];
    const csOf = (el) => { if (!el) return null; const c = getComputedStyle(el); return c.fontSize + '/' + c.lineHeight + ' w' + c.fontWeight; };
    const lineCs = recentLine ? getComputedStyle(recentLine) : null;
    return {
      sweepCount: (text.match(/今日结算/g) ?? []).length,
      hasAdvance: !!document.querySelector('[data-result-dock-advance]'),
      hasResultDock: !!document.querySelector('[data-result-dock]'),
      hasReminderCount: text.includes('条提醒已响'),
      sectionCount: sections.length,
      blockCount: sections.length + (document.querySelector('[data-home-digest-ask]') ? 1 : 0),
      todayHeadFont: csOf(todayHead),
      rowTitleFont: csOf(rowTitle),
      rowTitleSizePx: rowTitle ? parseFloat(getComputedStyle(rowTitle).fontSize) : null,
      recentClamp: lineCs ? { clamp: lineCs.webkitLineClamp, h: recentLine.clientHeight, lh: lineCs.lineHeight } : null,
      clampedTwoLines: lineCs ? recentLine.clientHeight <= parseFloat(lineCs.lineHeight) * 2 + 2 : null,
      docH: document.documentElement.scrollHeight,
      docW: document.documentElement.scrollWidth,
      viewportH: window.innerHeight,
      composerBottom: composer ? Math.round(composer.getBoundingClientRect().bottom) : null,
      mainScroll: main ? { scrollH: main.scrollHeight, clientH: main.clientHeight } : null,
    };
  })()`);

  // 手机待确认：操作行换行 + 按钮全部在视口内 + 热区 ≥40 + F5
  await clickMobileTab('objects');
  await clickSelector('[data-mobile-objects-tool="pending"]', 700);
  await capture('mobile-390-pending', '手机待确认（操作行换行、按钮全可见、升级置顶）');
  report.checks.pendingMobile = await evaluate(`(() => {
    const root = document.querySelector('[data-pending-review-view]');
    const items = [...(root?.querySelectorAll('[data-pending-item]') ?? [])];
    const actionRows = [...(root?.querySelectorAll('[data-pending-actions]') ?? [])];
    const buttons = [...(root?.querySelectorAll('[data-pending-actions] button') ?? [])].filter(b => b.getClientRects().length);
    const rects = buttons.map(b => b.getBoundingClientRect());
    const undoText = [...(root?.querySelectorAll('[data-expiry-undo-item]') ?? [])].map(i => i.innerText.replace(/\\s+/g, ' ').trim());
    return {
      found: !!root,
      itemCount: items.length,
      escalatedOrder: items.map(i => ({ id: i.getAttribute('data-pending-item'), escalated: !!i.querySelector('[aria-label="需要优先处理"]') })),
      actionRowWrap: actionRows.map(r => ({ wrap: getComputedStyle(r).flexWrap, overflowX: getComputedStyle(r).overflowX, scrollW: r.scrollWidth, clientW: r.clientWidth })),
      buttonsAllInViewport: rects.every(r => r.left >= -0.5 && r.right <= window.innerWidth + 0.5),
      buttonCount: buttons.length,
      minButtonH: rects.length ? Math.min(...rects.map(r => Math.round(r.height))) : null,
      buttonRects: rects.slice(0, 6).map(r => ({ x: Math.round(r.left), right: Math.round(r.right), h: Math.round(r.height) })),
      undoHasInternalId: undoText.some(t => /urn:|expiry:|_[a-z]+_/.test(t)),
      undoText,
      docScrollW: document.documentElement.scrollWidth,
    };
  })()`);
  // 手机 F5
  await send('Page.reload', { ignoreCache: true });
  await sleep(2800);
  await closeToast();
  report.checks.pendingMobileAfterF5 = await evaluate(`(() => ({
    stillPending: !!document.querySelector('[data-pending-review-view]'),
    lastView: localStorage.getItem('shiguang_last_view'),
  }))()`);

  // 手机设置页
  await clickMobileTab('objects');
  await clickSelector('[data-mobile-objects-tool="settings"]', 700);
  await capture('mobile-390-settings', '手机设置页（外观组 + 无路径/URN）');
  report.checks.settingsMobile = await evaluate(`(() => {
    const root = document.querySelector('[data-settings-root]');
    const text = root?.innerText ?? '';
    const themeToggle = root?.querySelector('[data-settings-theme-toggle]');
    return {
      found: !!root,
      groups: [...(root?.querySelectorAll('[data-settings-group]') ?? [])].map(g => g.getAttribute('data-settings-group')),
      themeGroup: themeToggle?.closest('[data-settings-group]')?.getAttribute('data-settings-group'),
      hasAbsPath: /[A-Za-z]:\\\\|\\\\.qa-item114/.test(text),
      hasUrn: /urn:/.test(text),
      hasHlc: /HLC/.test(text),
      advancedOpen: root?.querySelector('[data-settings-advanced]')?.open,
      docScrollW: document.documentElement.scrollWidth,
    };
  })()`);

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item114] metrics written:', path.join(outDir, 'metrics.json'));
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
