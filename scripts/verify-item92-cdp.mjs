/**
 * Item 92 / ADR-023 实测脚本（无依赖 CDP）：节假日/工作日/农历感知的长期提醒。
 *
 * 用法：
 *   pnpm build
 *   PORT=3242 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js
 *   node scripts/verify-item92-cdp.mjs --base-url http://127.0.0.1:3242 \
 *        --out docs/design/ui-item92-shots
 *
 * 做的事：
 * 1. 通过 `/api/repo/objects` 播种 4 条 todo（模拟服务端 triage 落库后的形态：
 *    带 `recurrence_rule`、`reminder_at: null`，等每日结算派生）；
 *    外加一条「1 分钟后到点」的 daily 规则用于看到点提醒 toast。
 * 2. 打开真实页面（PC 1440×900 / 移动 390×844）：启动时每日结算会派生
 *    `reminder_at`（纯函数 `deriveRecurrenceReminderAt`）——回查 API 断言。
 * 3. 截图：待办行循环 chip（两端）、详情 RecurrenceSummary（规则 + 下次触发 +
 *    未来 3 次 + 数据覆盖提示）、规则编辑器、到点提醒 toast。
 * 4. 写 metrics.json。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3242');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item92-shots'));
fs.mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------------------------------------------ 播种 */

const OWNER_RULE = {
  freq: 'holiday',
  holidayAnchor: 'before',
  offsetDays: 2,
  offsetUnit: 'day',
  dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
  time: { hour: 14, minute: 30 },
};

function localParts(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    hhmmss: `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
  };
}

function makeTodo(id, title, payload, nowIso, tags = []) {
  return {
    object_id: id,
    spec_urn: 'urn:shiguang:object:todo:1',
    schema_version: '1.2.1',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `0000000000001-00000-verify92`,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

async function seed() {
  const now = new Date();
  const { hhmmss, date } = localParts(now);
  const nowIso = `${date}T${hhmmss}+08:00`;

  // 1 分钟后的钟点（用于看到点提醒 toast）
  const soon = new Date(now.getTime() + 75_000);
  const soonClock = { hour: soon.getHours(), minute: soon.getMinutes() };

  const objects = [
    makeTodo(
      'obj_item92_inverse_repo',
      '国债逆回购',
      {
        title: '国债逆回购',
        status: 'open',
        priority: 'high',
        started_at: nowIso,
        due_at: null,
        completed_at: null,
        cancelled_at: null,
        reminder_at: null,
        recurrence_rule: OWNER_RULE,
        recurrence: '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）',
        notes: '日常周末不算，但是日常周末包含节假日就算',
        subtasks: [],
        location: null,
      },
      nowIso,
      ['财务']
    ),
    makeTodo(
      'obj_item92_lunar_birthday',
      '妈妈农历生日',
      {
        title: '妈妈农历生日',
        status: 'open',
        priority: 'medium',
        started_at: nowIso,
        due_at: null,
        completed_at: null,
        cancelled_at: null,
        reminder_at: null,
        recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, lunarLeap: 'skip', time: { hour: 9, minute: 0 } },
        recurrence: '农历八月十五 09:00',
        notes: '',
        subtasks: [],
        location: null,
      },
      nowIso,
      ['家庭']
    ),
    makeTodo(
      'obj_item92_workday_standup',
      '每工作日站会复盘',
      {
        title: '每工作日站会复盘',
        status: 'open',
        priority: 'medium',
        started_at: nowIso,
        due_at: null,
        completed_at: null,
        cancelled_at: null,
        reminder_at: null,
        recurrence_rule: { freq: 'workday', interval: 1, time: { hour: 9, minute: 30 } },
        recurrence: '每个工作日 09:30',
        notes: '',
        subtasks: [],
        location: null,
      },
      nowIso,
      ['工作']
    ),
    makeTodo(
      'obj_item92_legacy',
      '每天喝水（老数据）',
      {
        title: '每天喝水（老数据）',
        status: 'open',
        priority: 'low',
        started_at: nowIso,
        due_at: null,
        completed_at: null,
        cancelled_at: null,
        reminder_at: null,
        recurrence: '每天',
        notes: '',
        subtasks: [],
        location: null,
      },
      nowIso,
      []
    ),
    makeTodo(
      'obj_item92_due_soon',
      '整点提醒演示',
      {
        title: '整点提醒演示',
        status: 'open',
        priority: 'medium',
        started_at: nowIso,
        due_at: null,
        completed_at: null,
        cancelled_at: null,
        reminder_at: null,
        recurrence_rule: { freq: 'daily', interval: 1, time: soonClock },
        recurrence: '每天 演示钟点',
        notes: '',
        subtasks: [],
        location: null,
      },
      nowIso,
      []
    ),
  ];

  for (const obj of objects) {
    const res = await fetch(`${baseUrl}/api/repo/objects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj),
    });
    if (!res.ok) {
      throw new Error(`seed failed ${obj.object_id}: ${res.status} ${await res.text()}`);
    }
  }
  return { soonClock, objects };
}

async function readObjects() {
  const res = await fetch(`${baseUrl}/api/repo/objects?spec_urn=urn:shiguang:object:todo:1`);
  return res.json();
}

/* ------------------------------------------------------------------ CDP */

const cdpPort = 9400 + Math.floor(Math.random() * 300);
const userDataDir = path.join(os.tmpdir(), `shiguang-item92-cdp-${Date.now()}`);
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

async function waitForDevtools() {
  for (let i = 0; i < 120; i += 1) {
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
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(250);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item92=${tag}` });
  await sleep(3200);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(300);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 700, button: 'none', buttons: 0 });
  await sleep(200);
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
    await new Promise(r=>setTimeout(r,500));
    return tab.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r=>setTimeout(r,500));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
async function clickStartsWith(text, selector = 'button, [role=tab], summary') {
  return evaluate(`(async () => {
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})]
      .find(e => e.textContent.replace(/\\s+/g,'').trim().startsWith(${JSON.stringify(text)}));
    if (!el) return 'not-found';
    el.click();
    await new Promise(r=>setTimeout(r,500));
    return el.textContent.replace(/\\s+/g,' ').trim().slice(0, 24);
  })()`);
}

async function openTodoRow(objectId) {
  return evaluate(`(async () => {
    const els = [...document.querySelectorAll('[data-object-row=${JSON.stringify(objectId)}]')]
      .filter(e => e.getClientRects().length > 0);
    const row = els.find(e => e.tagName === 'TR') ?? els[0];
    if (!row) return 'no-row';
    if (row.tagName === 'TR') row.click();
    else (row.querySelector('button.min-w-0') ?? row).click();
    await new Promise(r=>setTimeout(r,900));
    return row.tagName;
  })()`);
}

async function closeDetail() {
  await evaluate(`(async () => {
    const candidates = [...document.querySelectorAll('button')];
    const btn = candidates.find(b => /^(返回|关闭)$/.test(b.textContent.replace(/\\s+/g,'').trim()) || b.getAttribute('aria-label') === '关闭');
    btn?.click();
    await new Promise(r=>setTimeout(r,500));
    return Boolean(btn);
  })()`);
}

const summaryInfo = `(() => {
  const root = document.querySelector('[data-recurrence-summary]');
  if (!root) return { found: false };
  const rect = root.getBoundingClientRect();
  return {
    found: true,
    visible: rect.width > 0 && rect.height > 0,
    text: (root.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 400),
    next: root.querySelector('[data-recurrence-next]')?.textContent.trim() ?? null,
    occurrences: [...root.querySelectorAll('[data-recurrence-occurrences] li')].map(li => li.textContent.replace(/\\s+/g,' ').trim()),
    warning: root.querySelector('[data-recurrence-warning]')?.textContent.trim() ?? null,
    hasEditor: Boolean(root.querySelector('[data-recurrence-editor]')),
  };
})()`;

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

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {} };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');

  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  await clickTab('待办');
  await moveAway();
  await sleep(400);
  await shot('desktop-1440-todo-list');
  report.shots.push({ name: 'desktop-1440-todo-list' });

  report.checks.desktopRowChips = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('tr[data-object-row]')];
    return rows.map(r => ({
      id: r.getAttribute('data-object-row'),
      repeat: r.querySelector('[data-recurrence-cell]')?.innerText?.replace(/\\s+/g,' ').trim() ?? null,
    }));
  })()`);

  // 详情：Owner 原句那条（规则 + 下次触发 + 未来 3 次 + 数据覆盖提示）
  await openTodoRow('obj_item92_inverse_repo');
  await moveAway();
  await sleep(300);
  await shot('desktop-1440-detail-owner-rule');
  report.shots.push({ name: 'desktop-1440-detail-owner-rule' });
  report.checks.ownerRuleSummary = await evaluate(summaryInfo);

  // 规则编辑态
  await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('[data-recurrence-summary] button')]
      .find(b => b.textContent.replace(/\\s+/g,'').includes('改规则'));
    btn?.click();
    await new Promise(r=>setTimeout(r,400));
    return Boolean(btn);
  })()`);
  await sleep(300);
  await shot('desktop-1440-rule-editor');
  report.shots.push({ name: 'desktop-1440-rule-editor' });
  report.checks.editor = await evaluate(summaryInfo);

  // 农历生日那条
  await closeDetail();
  await openTodoRow('obj_item92_lunar_birthday');
  await moveAway();
  await sleep(300);
  await shot('desktop-1440-detail-lunar-rule');
  report.shots.push({ name: 'desktop-1440-detail-lunar-rule' });
  report.checks.lunarRuleSummary = await evaluate(summaryInfo);
  await closeDetail();

  // ── 到点提醒（规则推导出的 reminder_at 真的响一次）──────────────
  report.checks.dueReminderToast = await (async () => {
    for (let i = 0; i < 40; i += 1) {
      const hit = await evaluate(`(() => {
        const hit = (txt) => txt.includes('已到提醒时间') || txt.includes('到点提醒');
        const t = [...document.querySelectorAll('[data-toast]')].map(e => e.textContent.replace(/\\s+/g,' ').trim()).find(hit);
        if (t) return t;
        return hit(document.body.innerText) ? document.body.innerText.slice(0, 240) : null;
      })()`);
      if (hit) {
        await moveAway();
        await sleep(700);
        await shot('desktop-1440-due-reminder-toast');
        report.shots.push({ name: 'desktop-1440-due-reminder-toast' });
        return hit.slice(0, 200);
      }
      await sleep(5000);
    }
    return null;
  })();

  // ── 移动端 390×844 ─────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await clickMobileTab('objects');
  await clickStartsWith('待办', '[data-mobile-objects-overview] button');
  await sleep(500);
  await shot('mobile-390-todo-list');
  report.shots.push({ name: 'mobile-390-todo-list' });
  report.checks.mobileRowChips = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-todo-table-cards] [data-object-row]')];
    return rows.map(r => {
      const rect = r.getBoundingClientRect();
      return {
        id: r.getAttribute('data-object-row'),
        chip: r.querySelector('[data-recurrence-chip]')?.innerText?.replace(/\\s+/g,' ').trim() ?? null,
        visible: rect.width > 0 && rect.height > 0,
      };
    });
  })()`);

  await openTodoRow('obj_item92_inverse_repo');
  await moveAway();
  await sleep(400);
  await shot('mobile-390-detail-owner-rule');
  report.shots.push({ name: 'mobile-390-detail-owner-rule' });
  report.checks.mobileSummary = await evaluate(summaryInfo);

  // ── 结构化编辑实测：改规则 → system op 派生 reminder_at / 文案 ──────────
  await setViewport(1440, 900, false);
  await load('desktop-edit');
  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  await clickTab('待办');
  await openTodoRow('obj_item92_lunar_birthday');
  const editOpened = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('[data-recurrence-summary] button')].find(b => b.textContent.includes('改规则'));
    btn?.click();
    await new Promise(r=>setTimeout(r,450));
    const cb = [...document.querySelectorAll('[data-recurrence-editor] input[type=checkbox]')]
      .find(c => c.parentElement.textContent.includes('每月'));
    if (!cb) return { opened: Boolean(btn), toggled: false };
    cb.click();
    await new Promise(r=>setTimeout(r,250));
    const save = [...document.querySelectorAll('[data-recurrence-editor] button')].find(b => b.textContent.includes('保存规则'));
    save?.click();
    await new Promise(r=>setTimeout(r,1400));
    return { opened: Boolean(btn), toggled: cb.checked, saved: Boolean(save) };
  })()`);
  report.checks.ruleEdit = editOpened;
  await shot('desktop-1440-after-rule-edit');
  report.shots.push({ name: 'desktop-1440-after-rule-edit' });
  const edited = await (await fetch(`${baseUrl}/api/repo/objects/obj_item92_lunar_birthday`)).json();
  report.checks.ruleEditResult = {
    recurrence_rule: edited.payload?.recurrence_rule ?? null,
    recurrence: edited.payload?.recurrence ?? null,
    reminder_at: edited.payload?.reminder_at ?? null,
    field_locks: Object.keys(edited.field_locks ?? {}),
  };

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.checks, null, 2));
}

try {
  const seeded = await seed();
  console.log('[item92] seeded', seeded.soonClock, seeded.objects.length, 'todos');
  await main();
  const objects = await readObjects();
  const derived = objects
    .map((o) => ({
      id: o.object_id,
      title: o.payload?.title,
      reminder_at: o.payload?.reminder_at ?? null,
      recurrence: o.payload?.recurrence ?? null,
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  console.log('[item92] derived reminder_at:', JSON.stringify(derived, null, 2));
  const metricsPath = path.join(outDir, 'metrics.json');
  const report = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  report.checks.derivedReminderAt = derived;
  fs.writeFileSync(metricsPath, JSON.stringify(report, null, 2));
} catch (err) {
  console.error('[item92] FAILED', err);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {
    /* ignore */
  }
  chrome.kill();
  await sleep(200);
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
