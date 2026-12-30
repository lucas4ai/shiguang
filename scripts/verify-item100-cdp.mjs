/**
 * Item 100 / ADR-023 实测脚本（无依赖 CDP）：应用内 agent 日历工具 + 「长期循环落日程 event」。
 *
 * 用法：
 *   pnpm build
 *   PORT=3242 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js
 *   node scripts/verify-item100-cdp.mjs --base-url http://127.0.0.1:3242 \
 *        --out docs/design/ui-item100-shots
 *
 * 做的事：
 * 1. 播两条**日程 event**（农历生日 + 节假日循环，模拟「长期循环落 event」的落库结果）
 *    与一条短期 todo（daily + due_at，应留在 todo）；`start_at`/`reminder_at` 先留 null，
 *    等页面启动时每日结算派生（验证 event 侧 start_at 也钉到下一次触发）。
 * 2. 打开真实页面（PC 1440×900 / 移动 390×844）：
 *    - 日程列表：桌面「循环」列 + 移动端 chip（下次触发）；
 *    - 日程详情：RecurrenceSummary（规则 + 下次触发 + 未来 3 次 + 数据覆盖）+ 编辑器；
 *    - 过去 start_at 的循环日程不会被 event_ended 归档（status 仍 scheduled）。
 * 3. 并跑一遍 4 个日历工具的入参→出参（纯函数 CLI 证据写进 metrics.json）。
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item100-shots'));
fs.mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OWNER_RULE = {
  freq: 'holiday',
  holidayAnchor: 'before',
  offsetDays: 2,
  offsetUnit: 'day',
  dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
  time: { hour: 14, minute: 30 },
};

function pad(n) { return String(n).padStart(2, '0'); }

function makeObject(id, specUrn, payload, nowIso, tags = []) {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.3.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001-00000-verify100',
    created_at: nowIso,
    updated_at: nowIso,
  };
}

async function seed() {
  const now = new Date();
  const nowIso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}+08:00`;
  const objects = [
    // 长期循环（农历生日）→ 日程 event
    makeObject('obj_item100_lunar_event', 'urn:shiguang:object:event:1', {
      title: '妈妈农历生日',
      content: '每年农历八月十五提醒我给妈妈过生日',
      status: 'scheduled',
      priority: 'medium',
      start_at: nowIso,
      end_at: null,
      all_day: false,
      location: null,
      reminder_at: null,
      recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, lunarLeap: 'skip', time: { hour: 9, minute: 0 } },
      recurrence: '农历八月十五 09:00',
      captured_at: null,
      reviewed_at: null,
      key_points: [],
      media_refs: [],
    }, nowIso, ['家庭']),
    // 长期循环（节假日前 N 天）→ 日程 event；start_at 故意给一个过去时间，验证不被归档
    makeObject('obj_item100_holiday_event', 'urn:shiguang:object:event:1', {
      title: '国债逆回购',
      content: '每逢法定假期前2天 14:30 提醒（日常周末不算，落在法定节假日内的周末算）',
      status: 'scheduled',
      priority: 'high',
      start_at: '2025-09-29T14:30:00+08:00',
      end_at: null,
      all_day: false,
      location: null,
      reminder_at: null,
      recurrence_rule: OWNER_RULE,
      recurrence: '法定假期前2天 14:30（跳过普通周末，落在法定节假日内的周末保留）',
      captured_at: null,
      reviewed_at: null,
      key_points: [],
      media_refs: [],
    }, nowIso, ['财务']),
    // 短期循环（daily + due_at）→ 仍是 todo
    makeObject('obj_item100_short_todo', 'urn:shiguang:object:todo:1', {
      title: '英语学习',
      status: 'open',
      priority: 'medium',
      started_at: nowIso,
      due_at: '2027-01-06T23:59:00+08:00',
      completed_at: null,
      cancelled_at: null,
      reminder_at: null,
      recurrence_rule: { freq: 'daily', interval: 1, time: { hour: 20, minute: 0 } },
      recurrence: '每天 20:00',
      notes: '接下来一周每天 20 点提醒我学习（短期循环 → 待办）',
      subtasks: [],
      location: null,
    }, nowIso, ['学习']),
  ];
  for (const obj of objects) {
    const res = await fetch(`${baseUrl}/api/repo/objects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj),
    });
    if (!res.ok) throw new Error(`seed failed ${obj.object_id}: ${res.status} ${await res.text()}`);
  }
  return objects.length;
}

async function readObjects() {
  const res = await fetch(`${baseUrl}/api/repo/objects`);
  return res.json();
}

const cdpPort = 9500 + Math.floor(Math.random() * 300);
const userDataDir = path.join(os.tmpdir(), `shiguang-item100-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item100=${tag}` });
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
  await clickTab('日程');
  await moveAway();
  await sleep(500);
  await shot('desktop-1440-event-list');
  report.shots.push({ name: 'desktop-1440-event-list' });

  report.checks.desktopEventRowChips = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('tr[data-object-row]')];
    return rows.map(r => ({
      id: r.getAttribute('data-object-row'),
      repeat: r.querySelector('[data-recurrence-cell]')?.innerText?.replace(/\\s+/g,' ').trim() ?? null,
      startText: [...r.querySelectorAll('td')].map(td => td.innerText.replace(/\\s+/g,' ').trim()).slice(0, 4),
    }));
  })()`);

  // 详情：Owner 原句那条（规则 + 下次触发 + 未来 3 次 + 数据覆盖提示）
  await openTodoRow('obj_item100_holiday_event');
  await moveAway();
  await sleep(300);
  await shot('desktop-1440-event-detail-owner-rule');
  report.shots.push({ name: 'desktop-1440-event-detail-owner-rule' });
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
  await openTodoRow('obj_item100_lunar_event');
  await moveAway();
  await sleep(300);
  await shot('desktop-1440-event-detail-lunar-rule');
  report.shots.push({ name: 'desktop-1440-event-detail-lunar-rule' });
  report.checks.lunarRuleSummary = await evaluate(summaryInfo);
  await closeDetail();

  // ── 4 个日历工具的入参 → 出参（纯函数 CLI 证据）────────────────
  report.checks.calendarTools = await (async () => {
    const { runCalendarTool } = await import('../packages/core/src/calendar-tools.ts').catch(() => ({ runCalendarTool: null }));
    if (!runCalendarTool) return null;
    const ctx = { now: new Date('2026-12-30T01:00:00Z'), tzOffsetMinutes: 480 };
    const calls = [
      ['holiday_calendar', { date: '2026-02-17' }],
      ['holiday_calendar', { year: 2027 }],
      ['lunar_info', { date: '2026-09-25' }],
      ['lunar_convert', { lunar_year: 2027, lunar_month: 8, lunar_day: 15 }],
      ['recurrence_next', { rule: OWNER_RULE, count: 3, now: '2026-12-30T01:00:00Z' }],
      ['recurrence_next', { text: '每年农历八月十五 9点', count: 2, now: '2026-12-30T01:00:00Z' }],
      ['holiday_calendar', { date: '2028-01-01' }],
    ];
    return calls.map(([name, args]) => {
      const res = runCalendarTool(name, args, ctx);
      return { tool: name, args, ok: res?.ok, summary: res?.summary, error: res?.error ?? null };
    });
  })();

  // ── 移动端 390×844 ─────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  await clickMobileTab('objects');
  await clickStartsWith('日程', '[data-mobile-objects-overview] button');
  await sleep(500);
  await shot('mobile-390-event-list');
  report.shots.push({ name: 'mobile-390-event-list' });
  report.checks.mobileRowChips = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-event-table-cards] [data-object-row]')];
    return rows.map(r => {
      const rect = r.getBoundingClientRect();
      return {
        id: r.getAttribute('data-object-row'),
        chip: r.querySelector('[data-recurrence-chip]')?.innerText?.replace(/\\s+/g,' ').trim() ?? null,
        visible: rect.width > 0 && rect.height > 0,
      };
    });
  })()`);

  await openTodoRow('obj_item100_holiday_event');
  await moveAway();
  await sleep(400);
  await shot('mobile-390-event-detail');
  report.shots.push({ name: 'mobile-390-event-detail' });
  report.checks.mobileSummary = await evaluate(summaryInfo);

  // ── 结构化编辑实测：改规则 → system op 派生 reminder_at / 文案 ──────────
  await setViewport(1440, 900, false);
  await load('desktop-edit');
  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  await clickTab('日程');
  await openTodoRow('obj_item100_lunar_event');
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
  const edited = await (await fetch(`${baseUrl}/api/repo/objects/obj_item100_lunar_event`)).json();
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
  console.log('[item100] seeded', seeded, 'objects');
  await main();
  const objects = await readObjects();
  const derived = objects
    .map((o) => ({
      id: o.object_id,
      spec_urn: o.spec_urn,
      title: o.payload?.title,
      status: o.payload?.status ?? null,
      start_at: o.payload?.start_at ?? null,
      reminder_at: o.payload?.reminder_at ?? null,
      recurrence: o.payload?.recurrence ?? null,
    }))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  console.log('[item100] derived:', JSON.stringify(derived, null, 2));
  const metricsPath = path.join(outDir, 'metrics.json');
  const report = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
  report.checks.derivedObjects = derived;
  fs.writeFileSync(metricsPath, JSON.stringify(report, null, 2));
} catch (err) {
  console.error('[item100] FAILED', err);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill();
  await sleep(200);
  try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
}
