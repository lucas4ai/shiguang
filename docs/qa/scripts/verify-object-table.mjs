// 共享 ObjectTable（R12 / TanStack Table 接入）—— 真实浏览器截图与回归验证。
//
// 运行前提：已启动验证实例（默认 http://127.0.0.1:3115，独立数据目录）
//   QA_PORT=3115 node scripts/run-verify.mjs --fresh
//   node docs/qa/scripts/verify-object-table.mjs after     # 改后（全部新能力断言）
//   node docs/qa/scripts/verify-object-table.mjs before    # 改前（仅截图 + 通用不变量 + 性能对照）
//   node docs/qa/scripts/verify-object-table.mjs --seed-only
//
// 仅访问回环地址；截图落 docs/design/ui-r12-shots/，报告落 object-table-verify-<phase>.json。
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(HERE, '../../design/ui-r12-table-shots');
mkdirSync(SHOTS, { recursive: true });

const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3115';
const argv = process.argv.slice(2);
const PHASE = argv.find((a) => a === 'before' || a === 'after') || 'after';
const SEED_ONLY = argv.includes('--seed-only');
const CHROME_CANDIDATES = [
  'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const CHROME = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!CHROME) throw new Error('找不到本机 Chromium');
const url = new URL(BASE);
if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) {
  throw new Error('仅允许对回环地址运行');
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const report = {
  base: BASE,
  phase: PHASE,
  started_at: new Date().toISOString(),
  checks: [],
  metrics: {},
  screenshots: [],
  perf: {},
};

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  report.checks.push({ name, ok: Boolean(ok), detail: detail ?? null });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  →  ${JSON.stringify(detail)}`}`);
  return Boolean(ok);
}

// ---------------------------------------------------------------------------
// 验证数据（幂等：按 object_id 覆盖写；独立 QA 数据目录，绝不触碰真实数据）
// ---------------------------------------------------------------------------

const SPEC = {
  TODO: 'urn:shiguang:object:todo:1',
  NOTE: 'urn:shiguang:object:note:1',
  IDEA: 'urn:shiguang:object:idea:1',
  TASK: 'urn:shiguang:object:task:1',
  CLIP: 'urn:shiguang:object:clip:1',
  BILL: 'urn:shiguang:object:bill:1',
  EVENT: 'urn:shiguang:object:event:1',
  CONTACT: 'urn:shiguang:object:contact:1',
};
const VERSION = {
  [SPEC.TODO]: '1.2.1',
  [SPEC.NOTE]: '1.4.0',
  [SPEC.IDEA]: '1.1.0',
  [SPEC.TASK]: '1.2.0',
  [SPEC.CLIP]: '1.2.0',
  [SPEC.BILL]: '1.1.0',
  [SPEC.EVENT]: '1.0.0',
  [SPEC.CONTACT]: '1.0.0',
};

let hlcSeq = 0;
function makeObject(id, spec_urn, payload, { tags = [], updated, created } = {}) {
  hlcSeq += 1;
  const stamp = updated ?? new Date().toISOString();
  return {
    object_id: id,
    spec_urn,
    schema_version: VERSION[spec_urn],
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: `0000000000001-${String(hlcSeq).padStart(5, '0')}-qa`,
    created_at: created ?? stamp,
    updated_at: stamp,
  };
}

function buildBaseObjects() {
  hlcSeq = 0;
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const dateOnly = (ms) => new Date(ms).toISOString().slice(0, 10);
  const objects = [];

  // notes: 12 行（A–L），updated_at 按字母递增（默认 updated desc → 首行 L，表头升序 → 首行 A）
  const categories = ['产品', '技术', '生活', '读书'];
  const noteStatuses = ['draft', 'writing', 'done'];
  const longTitle =
    'G-超长标题用于验证长文本截断不撑破表格列宽以及 hover 时通过 title 属性展示完整标题的场景说明';
  for (let i = 0; i < 12; i += 1) {
    const letter = String.fromCharCode(65 + i);
    const title = letter === 'G' ? longTitle : `${letter}-${['周会纪要', '系统设计笔记', '阅读摘录', '旅行计划', '灵感清单', '复盘总结'][i % 6]}`;
    const body = `# ${letter} 笔记正文\n\n${'这是一段用于验证长文本截断与摘要展示的正文内容。'.repeat(6)}`;
    objects.push(
      makeObject(
        `qa_r12_note_${letter.toLowerCase()}`,
        SPEC.NOTE,
        {
          title,
          content: body,
          summary:
            i % 3 === 0
              ? `${letter} 摘要：${'用于验证长文本截断的较长摘要文本，超过一列宽度时显示省略号且保留全文 title。'.repeat(2)}`
              : `${letter} 摘要`,
          category: categories[i % categories.length],
          status: noteStatuses[i % noteStatuses.length],
          render_mode: 'markdown',
          pin: undefined,
          pinned_at: i === 11 ? iso(now - 1000) : null,
          key_points: [],
          aliases: [],
          media_refs: [],
          cover_ref: null,
          word_count: 120 + i * 10,
          reading_minutes: 1 + Math.floor(i / 4),
        },
        { tags: i % 2 === 0 ? ['工作', '复盘'] : ['技术'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  }

  // todos: 覆盖全部 6 个时间分组 + 子任务层级 + 长标题
  objects.push(
    makeObject(
      'qa_r12_todo_overdue_1',
      SPEC.TODO,
      {
        title: 'A-逾期的季度复盘',
        status: 'open',
        priority: 'urgent',
        due_at: iso(now - 2 * 86400000),
        reminder_at: iso(now - 2 * 86400000),
        subtasks: [
          { id: 's1', text: '梳理验收口径', done: false },
          { id: 's2', text: '补齐截图', done: true },
        ],
        notes: '逾期示例',
      },
      { tags: ['工作'], updated: iso(now - 7 * 3600000) }
    ),
    makeObject(
      'qa_r12_todo_overdue_2',
      SPEC.TODO,
      { title: 'B-逾期进行中：客户回访', status: 'in_progress', priority: 'high', due_at: iso(now - 86400000), subtasks: [], notes: '' },
      { tags: ['客户'], updated: iso(now - 6 * 3600000) }
    ),
    makeObject(
      'qa_r12_todo_today_1',
      SPEC.TODO,
      { title: 'C-今天要交的周报与下周排期（超长标题用于验证截断不撑破列宽）', status: 'open', priority: 'high', due_at: iso(now + 2 * 3600000), subtasks: [], notes: '' },
      { tags: ['工作', '周报'], updated: iso(now - 5 * 3600000) }
    ),
    makeObject(
      'qa_r12_todo_tomorrow_1',
      SPEC.TODO,
      {
        title: 'D-明天评审',
        status: 'open',
        priority: 'normal',
        due_at: iso(now + 86400000),
        subtasks: [
          { id: 's1', text: '准备演示数据', done: false },
          { id: 's2', text: '确认会议室', done: false },
        ],
        notes: '',
      },
      { tags: ['评审'], updated: iso(now - 4 * 3600000) }
    ),
    makeObject(
      'qa_r12_todo_future_1',
      SPEC.TODO,
      { title: 'E-下周的版本发布', status: 'open', priority: 'low', due_at: iso(now + 5 * 86400000), subtasks: [], notes: '' },
      { tags: ['发布'], updated: iso(now - 3 * 3600000) }
    ),
    makeObject(
      'qa_r12_todo_none_1',
      SPEC.TODO,
      { title: 'F-没有截止日期的想法', status: 'open', priority: 'normal', due_at: null, subtasks: [], notes: '' },
      { tags: [], updated: iso(now - 2 * 3600000) }
    ),
    makeObject(
      'qa_r12_todo_done_1',
      SPEC.TODO,
      { title: 'G-已经完成的旧任务', status: 'done', priority: 'normal', due_at: iso(now - 3 * 86400000), completed_at: iso(now - 86400000), subtasks: [], notes: '' },
      { tags: [], updated: iso(now - 3600000) }
    )
  );

  // tasks
  const taskStates = ['queued', 'awaiting_approval', 'running', 'completed', 'failed', 'queued'];
  taskStates.forEach((state, i) => {
    objects.push(
      makeObject(
        `qa_r12_task_${i + 1}`,
        SPEC.TASK,
        {
          title: `${String.fromCharCode(65 + i)}-执行任务 ${i + 1}`,
          content: `任务 ${i + 1} 的执行目标与验收口径`,
          status: state,
          permission_scope: 'local_read',
          summary: `摘要 ${i + 1}`,
          artifacts: i % 2 === 0 ? [{ kind: 'file', path: `docs/a${i}.md` }] : [],
          logs: i % 3 === 0 ? [{ at: iso(now - i * 60000), text: '步骤日志' }] : [],
          requested_by: 'lucas',
          estimate_minutes: 15 + i * 5,
        },
        { tags: ['任务'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  });

  // ideas
  const ideaStates = ['spark', 'growing', 'ready', 'archived', 'growing', 'spark'];
  ideaStates.forEach((state, i) => {
    objects.push(
      makeObject(
        `qa_r12_idea_${i + 1}`,
        SPEC.IDEA,
        {
          title: `${String.fromCharCode(65 + i)}-灵感 ${i + 1}`,
          content: `灵感内容 ${i + 1}：${'多模态输入与结构化对象的中枢设计。'.repeat(2)}`,
          trigger_context: ['通勤', '会议', '阅读'][i % 3],
          next_question: '下一步验证什么？',
          status: state,
          pinned_at: null,
        },
        { tags: ['灵感'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  });

  // bills
  const billStates = ['unpaid', 'paid', 'unpaid', 'cancelled', 'paid', 'unpaid'];
  billStates.forEach((state, i) => {
    objects.push(
      makeObject(
        `qa_r12_bill_${i + 1}`,
        SPEC.BILL,
        {
          title: `${String.fromCharCode(65 + i)}-账单 ${i + 1}`,
          amount: [39.9, 128, 15, 268, 8.5, 999][i],
          currency: 'CNY',
          billing_cycle: i % 2 === 0 ? 'monthly' : 'one_time',
          due_at: dateOnly(now + (i - 1) * 3 * 86400000),
          status: state,
          category: ['订阅', '餐饮', '交通'][i % 3],
          account: '招商银行',
          auto_renew: i % 2 === 0,
          notes: '',
        },
        { tags: ['账单'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  });

  // events
  const eventStates = ['scheduled', 'done', 'scheduled', 'cancelled', 'scheduled', 'scheduled'];
  eventStates.forEach((state, i) => {
    objects.push(
      makeObject(
        `qa_r12_event_${i + 1}`,
        SPEC.EVENT,
        {
          title: `${String.fromCharCode(65 + i)}-日程 ${i + 1}`,
          start_at: iso(now + (i - 1) * 86400000),
          end_at: iso(now + (i - 1) * 86400000 + 3600000),
          content: `日程议程 ${i + 1}`,
          status: state,
          priority: 'normal',
          all_day: false,
          location: i % 2 === 0 ? '会议室 A' : null,
          key_points: [],
          media_refs: [],
        },
        { tags: ['日程'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  });

  // contacts
  for (let i = 0; i < 6; i += 1) {
    const letter = String.fromCharCode(65 + i);
    objects.push(
      makeObject(
        `qa_r12_contact_${i + 1}`,
        SPEC.CONTACT,
        {
          title: `${letter}-联系人 ${i + 1}`,
          summary: `关系摘要 ${i + 1}`,
          content: `备注 ${i + 1}`,
          status: i === 5 ? 'archived' : 'active',
          category: ['朋友', '同事', '家人'][i % 3],
          phone: `1380000000${i}`,
          email: `contact${i}@example.com`,
          organization: i % 2 === 0 ? '拾光实验室' : null,
          location: '上海',
          birthday: null,
          anniversaries: [],
          media_refs: [],
          key_points: [],
        },
        { tags: ['联系人'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  }

  // clips
  for (let i = 0; i < 6; i += 1) {
    const letter = String.fromCharCode(65 + i);
    objects.push(
      makeObject(
        `qa_r12_clip_${i + 1}`,
        SPEC.CLIP,
        {
          title: `${letter}-剪藏 ${i + 1}`,
          source_url: `https://example.com/articles/${i + 1}`,
          content: `剪藏正文快照 ${i + 1}`,
          key_points: [`高亮 ${i + 1}`],
          site_name: ['Example', '技术周刊', '设计博客'][i % 3],
          reviewed_at: i % 2 === 0 ? iso(now - 3600000) : null,
          captured_at: iso(now - (12 - i) * 60000),
          progress: i % 2 === 0 ? 0.5 : 0,
        },
        { tags: ['剪藏'], updated: iso(now - (12 - i) * 60000) }
      )
    );
  }
  return objects;
}

function buildPerfNotes(count = 500) {
  const now = Date.now();
  const objects = [];
  for (let i = 0; i < count; i += 1) {
    const letter = String.fromCharCode(65 + (i % 26));
    objects.push(
      makeObject(
        `qa_r12_perf_note_${String(i).padStart(3, '0')}`,
        SPEC.NOTE,
        {
          title: `${letter}-性能测试笔记 ${String(i).padStart(3, '0')}`,
          content: `性能测试正文 ${i}`,
          summary: `性能测试摘要 ${i}`,
          category: '性能',
          status: 'draft',
          render_mode: 'markdown',
          pinned_at: null,
          key_points: [],
          aliases: [],
          media_refs: [],
          cover_ref: null,
          word_count: 80,
          reading_minutes: 1,
        },
        { tags: ['性能'], updated: new Date(now - (count - i) * 1000).toISOString() }
      )
    );
  }
  return objects;
}

async function api(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) throw new Error(`${opts.method || 'GET'} ${path} → ${res.status}: ${text.slice(0, 300)}`);
  return body;
}

async function putObjects(objects) {
  const CHUNK = 100;
  for (let i = 0; i < objects.length; i += CHUNK) {
    const chunk = objects.slice(i, i + CHUNK);
    const res = await api('/api/repo/batch', {
      method: 'POST',
      body: JSON.stringify({ ops: chunk.map((o) => ({ op: 'putObject', args: o })) }),
    });
    if (!res?.ok) throw new Error(`batch seed failed: ${JSON.stringify(res).slice(0, 300)}`);
    const failed = (res.results || []).filter((r) => r && r.ok === false);
    if (failed.length) throw new Error(`batch seed partial failure: ${JSON.stringify(failed[0]).slice(0, 300)}`);
  }
}

async function resetRepo() {
  await api('/api/repo/reset', { method: 'POST', body: JSON.stringify({ confirm: 'RESET' }) });
  console.log('[seed] repo reset');
}

async function ensureBaseSeed() {
  const existing = await api('/api/repo/objects');
  const ids = new Set(existing.map((o) => o.object_id));
  const base = buildBaseObjects().filter((o) => !ids.has(o.object_id));
  if (base.length > 0) {
    await putObjects(base);
    console.log(`[seed] base objects +${base.length}`);
  } else {
    console.log('[seed] base objects already present');
  }
  // 阻止 App ensureSeeded 再注入演示数据（确定性数据基线）。
  await api('/api/repo/meta/seeded_v1', { method: 'PUT', body: JSON.stringify({ value: true }) });
  await api('/api/repo/meta/seeded_notes_v2', { method: 'PUT', body: JSON.stringify({ value: true }) });
}

async function ensurePerfSeed() {
  const existing = await api('/api/repo/objects');
  const ids = new Set(existing.map((o) => o.object_id));
  const perf = buildPerfNotes(500).filter((o) => !ids.has(o.object_id));
  if (perf.length > 0) {
    await putObjects(perf);
    console.log(`[seed] perf notes +${perf.length}`);
  } else {
    console.log('[seed] perf notes already present');
  }
}

if (SEED_ONLY) {
  await resetRepo();
  await ensureBaseSeed();
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 浏览器验证
// ---------------------------------------------------------------------------

const SCENARIOS = [
  { name: 'desktop-1440-light', width: 1440, height: 900, dark: false },
  { name: 'desktop-1440-dark', width: 1440, height: 900, dark: true },
  { name: 'desktop-1280-light', width: 1280, height: 800, dark: false },
  { name: 'mobile-390-light', width: 390, height: 844, dark: false },
  { name: 'mobile-390-dark', width: 390, height: 844, dark: true },
  { name: 'mobile-375-light', width: 375, height: 812, dark: false },
  { name: 'mobile-375-dark', width: 375, height: 812, dark: true },
];

async function shot(page, name) {
  const file = join(SHOTS, `${PHASE}-${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(`docs/design/ui-r12-shots/${PHASE}-${name}.png`);
  console.log(`  shot → ${PHASE}-${name}.png`);
}

async function domClick(page, selector) {
  return page.evaluate((sel) => {
    const el = Array.from(document.querySelectorAll(sel)).find((node) => node.offsetParent !== null || node === document.body);
    if (!el) return false;
    el.click();
    return true;
  }, selector);
}

async function openObject(page, viewId) {
  if (page.viewport().width > 767) {
    await page.mouse.move(30, 400);
    await wait(350);
    await page.evaluate((id) => {
      const btn = document.querySelector(`button[aria-label="${id}"]`);
      if (btn) btn.click();
    }, { todo: '待办', note: '笔记', task: '任务', idea: '灵感', bill: '账单', event: '日程', contact: '联系人', clip: '剪藏' }[viewId]);
  } else {
    if (viewId === 'todo' || viewId === 'event') {
      await page.evaluate((id) => document.querySelector(`[data-mobile-tab="${id}"]`)?.click(), viewId);
    } else {
      await page.evaluate(() => document.querySelector('[data-mobile-tab="more"]')?.click());
      await wait(400);
      await page.evaluate((id) => document.querySelector(`[data-more-item="${id}"]`)?.click(), viewId);
    }
  }
  await wait(700);
  if (page.viewport().width > 767) {
    await page.mouse.move(1000, 420);
    await wait(350);
  }
}

function tableMetricsScript(tableSelector) {
  const table = document.querySelector(tableSelector);
  if (!table) return { found: false };
  const wrap = table.querySelector('table')?.parentElement;
  const rows = table.querySelectorAll('tbody tr[data-object-row]');
  const cols = Array.from(table.querySelectorAll('col')).map((c) => c.style.width);
  const colPct = cols.map((w) => parseFloat(w)).filter((n) => Number.isFinite(n));
  const ths = Array.from(table.querySelectorAll('thead th'));
  const headerTextsRaw = ths.map((th) => th.textContent?.trim() ?? '');
  const titleIdx = headerTextsRaw.findIndex((t) => t.includes('标题'));
  const truncated = Array.from(table.querySelectorAll('td .truncate'));
  return {
    found: true,
    rows: rows.length,
    cols: cols.length,
    colWidths: cols,
    titleIdx,
    titleWidth: titleIdx >= 0 && cols[titleIdx] ? parseFloat(cols[titleIdx]) : null,
    colSum: Math.round(colPct.reduce((a, b) => a + b, 0) * 100) / 100,
    tableScrollWidth: table.scrollWidth,
    tableClientWidth: table.clientWidth,
    wrapScrollWidth: wrap?.scrollWidth ?? 0,
    wrapClientWidth: wrap?.clientWidth ?? 0,
    pageScrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
    truncatedCount: truncated.length,
    truncatedEllipsis: truncated.every((el) => {
      const cs = getComputedStyle(el);
      return cs.overflow === 'hidden' && cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap';
    }),
    truncatedWithTitle: truncated.filter((el) => el.getAttribute('title')).length,
    headers: ths.map((th) => ({
      text: th.textContent?.trim() ?? '',
      ariaSort: th.getAttribute('aria-sort'),
      sortBtn: th.querySelector('[data-sort-button]')?.getAttribute('data-sort-button') ?? null,
      resizeHandle: th.querySelector('[data-column-resize]')?.getAttribute('data-column-resize') ?? null,
    })),
    firstRowText: rows[0]?.textContent?.trim().slice(0, 80) ?? '',
    checkboxCount: table.querySelectorAll('[role="checkbox"]').length,
  };
}

const reportFile = join(SHOTS, `object-table-verify-${PHASE}.json`);

await resetRepo();
await ensureBaseSeed();

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage();
  const HMR_NOISE = /WebSocket|\[vite\]|Failed to send error to Vite/;
  const pageErrors = [];
  page.on('pageerror', (e) => {
    if (!HMR_NOISE.test(String(e))) pageErrors.push(String(e).slice(0, 300));
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !HMR_NOISE.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 300)}`);
  });

  // 每次场景前清空列配置，保证可重复运行。
  async function resetTablePrefs() {
    await page.evaluate(() => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('shiguang_columns_') || k.startsWith('shiguang_filters_'))
        .forEach((k) => localStorage.removeItem(k));
    });
  }

  // ---- 1. 各场景截图 + 通用不变量 ----
  for (const sc of SCENARIOS) {
    await page.setViewport({ width: sc.width, height: sc.height });
    await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.evaluate((dark) => {
      localStorage.setItem('shiguang_theme', dark ? 'dark' : 'light');
    }, sc.dark);
    await resetTablePrefs();
    await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await wait(600);

    // 笔记表格（桌面表格 / 移动卡片降级）
    await openObject(page, 'note');
    await shot(page, `${sc.name}-note`);
    const noteMetrics = await page.evaluate(tableMetricsScript, '[data-object-table="note"]');
    report.metrics[`${sc.name}-note`] = noteMetrics;
    if (sc.width > 767) {
      check(`${sc.name}: 笔记表格渲染（12 行）`, noteMetrics.found && noteMetrics.rows === 12, { rows: noteMetrics.rows });
      check(
        `${sc.name}: 列宽百分比恒和 100`,
        Math.abs(noteMetrics.colSum - 100) < 0.05,
        { colSum: noteMetrics.colSum, cols: noteMetrics.colWidths }
      );
      check(
        `${sc.name}: 表格无横向滚动（容器/页面）`,
        noteMetrics.tableScrollWidth <= noteMetrics.tableClientWidth + 1 &&
          noteMetrics.pageScrollWidth <= noteMetrics.viewportWidth + 1,
        {
          tableScrollWidth: noteMetrics.tableScrollWidth,
          tableClientWidth: noteMetrics.tableClientWidth,
          pageScrollWidth: noteMetrics.pageScrollWidth,
          viewportWidth: noteMetrics.viewportWidth,
        }
      );
      check(`${sc.name}: 长文本截断（truncate + title 全文）`, noteMetrics.truncatedEllipsis && noteMetrics.truncatedWithTitle > 0, {
        truncated: noteMetrics.truncatedCount,
        withTitle: noteMetrics.truncatedWithTitle,
      });
    } else {
      const cards = await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('[data-note-card-grid], [data-object-row]'));
        return {
          visibleRows: document.querySelectorAll('[data-object-table="note"]:not(.hidden)').length,
          cardRows: document.querySelectorAll('button[data-object-row]').length,
          pageScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        };
      });
      report.metrics[`${sc.name}-note-mobile`] = cards;
      check(`${sc.name}: 移动端表格隐藏 + 卡片降级`, cards.visibleRows === 0 && cards.cardRows >= 12, cards);
      check(`${sc.name}: 移动端无横向溢出`, cards.pageScrollWidth <= cards.viewportWidth + 1, cards);
    }

    // 待办分组表
    await openObject(page, 'todo');
    await shot(page, `${sc.name}-todo`);
    if (sc.width > 767) {
      const todoMetrics = await page.evaluate(() => {
        const tables = Array.from(document.querySelectorAll('[data-object-table]')).filter((t) => t.offsetParent !== null);
        return {
          tableCount: tables.length,
          names: tables.map((t) => t.getAttribute('data-object-table')),
          configButtons: Array.from(document.querySelectorAll('[data-table-column-config]')).filter((b) => b.offsetParent !== null).length,
          overflow: tables.every((t) => t.scrollWidth <= t.clientWidth + 1),
          pageScrollWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        };
      });
      report.metrics[`${sc.name}-todo`] = todoMetrics;
      check(`${sc.name}: 待办分组表（≥2 组，首组才有列配置）`, todoMetrics.tableCount >= 2 && todoMetrics.configButtons === 1, todoMetrics);
      check(`${sc.name}: 待办分组表无横向溢出`, todoMetrics.overflow && todoMetrics.pageScrollWidth <= todoMetrics.viewportWidth + 1, todoMetrics);
    }

    // 其余对象页冒烟（仅桌面截图 1 次主场景）
    if (sc.name === 'desktop-1440-light' || sc.name === 'desktop-1440-dark') {
      for (const viewId of ['task', 'idea', 'bill', 'event', 'contact', 'clip']) {
        await openObject(page, viewId);
        await shot(page, `${sc.name}-${viewId}`);
        const m = await page.evaluate(
          (id) => {
            const tables = Array.from(document.querySelectorAll('[data-object-table]'));
            return {
              found: tables.length > 0,
              rows: tables.reduce((acc, t) => acc + t.querySelectorAll('tbody tr[data-object-row]').length, 0),
              overflow: tables.every((t) => t.scrollWidth <= t.clientWidth + 1),
              pageScrollWidth: document.documentElement.scrollWidth,
              viewportWidth: window.innerWidth,
            };
          },
          viewId
        );
        report.metrics[`${sc.name}-${viewId}`] = m;
        check(`${sc.name}-${viewId}: 表格渲染且无横向溢出`, m.found && m.rows > 0 && m.overflow && m.pageScrollWidth <= m.viewportWidth + 1, m);
      }
    }
  }

  // ---- 2. 改后专项交互验证（桌面 1440 浅色） ----
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
  await page.evaluate(() => {
    localStorage.setItem('shiguang_theme', 'light');
    Object.keys(localStorage)
      .filter((k) => k.startsWith('shiguang_columns_') || k.startsWith('shiguang_filters_'))
      .forEach((k) => localStorage.removeItem(k));
  });
  await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
  await wait(600);
  await openObject(page, 'note');

  if (PHASE === 'after') {
    // 2.1 表头排序三态 + aria-sort
    const sortInitial = await page.evaluate(() => ({
      firstRow: document.querySelector('[data-object-table="note"] tbody tr[data-object-row]')?.textContent?.trim().slice(0, 6) ?? '',
      asc: document.querySelector('[data-object-table="note"] th[aria-sort="ascending"]') !== null,
      btn: document.querySelector('[data-object-table="note"] [data-sort-button="标题"]') !== null,
    }));
    await domClick(page, '[data-object-table="note"] [data-sort-button="标题"]');
    await wait(250);
    const sortAsc = await page.evaluate(() => {
      const t = document.querySelector('[data-object-table="note"]');
      const th = t.querySelector('th[aria-sort]');
      const first = t.querySelector('tbody tr[data-object-row]')?.textContent?.trim().slice(0, 6) ?? '';
      return { ariaSort: th?.getAttribute('aria-sort'), firstRow: first, iconUp: !!th?.querySelector('svg') };
    });
    await shot(page, 'interact-sort-asc');
    await domClick(page, '[data-object-table="note"] [data-sort-button="标题"]');
    await wait(250);
    const sortDesc = await page.evaluate(() => {
      const t = document.querySelector('[data-object-table="note"]');
      const th = t.querySelector('th[aria-sort]');
      const rows = Array.from(t.querySelectorAll('tbody tr[data-object-row]')).map((r) => r.textContent?.trim().slice(0, 6) ?? '');
      return { ariaSort: th?.getAttribute('aria-sort'), firstRow: rows[0] ?? '', lastRow: rows[rows.length - 1] ?? '' };
    });
    await shot(page, 'interact-sort-desc');
    await domClick(page, '[data-object-table="note"] [data-sort-button="标题"]');
    await wait(250);
    const sortNone = await page.evaluate(() => {
      const t = document.querySelector('[data-object-table="note"]');
      return {
        ariaSort: t.querySelector('[data-sort-button="标题"]')?.closest('th')?.getAttribute('aria-sort'),
        firstRow: t.querySelector('tbody tr[data-object-row]')?.textContent?.trim().slice(0, 6) ?? '',
      };
    });
    report.metrics['interact-sort'] = { sortInitial, sortAsc, sortDesc, sortNone };
    check('排序：可排序列有表头按钮', sortInitial.btn, sortInitial);
    check('排序：首次点击 asc（aria-sort=ascending）且首行变为 A-', sortAsc.ariaSort === 'ascending' && sortAsc.firstRow.includes('A-'), sortAsc);
    check('排序：再次点击 desc（aria-sort=descending）且首行变为 L-', sortDesc.ariaSort === 'descending' && sortDesc.firstRow.includes('L-'), sortDesc);
    check('排序：第三次点击清除排序（aria-sort=none，恢复默认序）', sortNone.ariaSort === 'none' && sortNone.firstRow === sortInitial.firstRow, sortNone);

    // 2.2 字段筛选（ListTools FilterSelect + 表格行数联动）
    await openObject(page, 'todo');
    await domClick(page, '[data-list-tools-trigger]');
    await wait(350);
    await domClick(page, '[data-filter-select="status"] button');
    const filterTrigger = true;
    if (filterTrigger) {
      await wait(300);
      await page.evaluate(() => {
        const opts = Array.from(document.querySelectorAll('[role="option"]'));
        const done = opts.find((o) => o.textContent?.includes('已完成'));
        done?.click();
      });
      await wait(400);
      const filtered = await page.evaluate(() => {
        const tables = Array.from(document.querySelectorAll('[data-object-table]')).filter((t) => t.offsetParent !== null);
        return {
          rows: tables.reduce((acc, t) => acc + t.querySelectorAll('tbody tr[data-object-row]').length, 0),
          activeBadge: document.querySelector('[data-active-filters], [data-filter-active]')?.textContent ?? null,
        };
      });
      await shot(page, 'interact-filter-done');
      report.metrics['interact-filter'] = filtered;
      check('筛选：按状态=已完成 过滤后仅剩 1 行', filtered.rows === 1, filtered);
      // 清除筛选（恢复全部）
      const clearBtn = await domClick(page, 'button[aria-label*="清除筛选"]');
      if (clearBtn) {
        await wait(400);
      } else {
        await page.evaluate(() => {
          const trigger = document.querySelector('[data-filter-select="status"] button');
          trigger?.click();
        });
        await wait(250);
        await page.evaluate(() => {
          const opt = Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent?.includes('全部'));
          opt?.click();
        });
        await wait(400);
      }
    } else {
      check('筛选：找到状态筛选控件', false, null);
    }
    await openObject(page, 'note');

    // 2.3 列配置：弹层 portal 不被裁剪 + 显示/隐藏 + 上下移 + 持久化 + 恢复默认
    await domClick(page, '[data-object-table="note"] [data-table-column-config] button[aria-label="配置表格字段"]');
    await wait(300);
    const cfgOpen = await page.evaluate(() => {
      const panel = document.querySelector('[role="dialog"][aria-label="配置表格字段"]');
      if (!panel) return { open: false };
      const rect = panel.getBoundingClientRect();
      return {
        open: true,
        portalParent: panel.parentElement === document.body,
        inViewport: rect.top >= 0 && rect.left >= 0 && rect.bottom <= window.innerHeight && rect.right <= window.innerWidth,
        clippedByTable: !document.querySelector('[data-object-table="note"]').contains(panel),
      };
    });
    await shot(page, 'interact-column-config');
    check('列配置：弹层 portal 到 body、视口内、不被表格裁剪', cfgOpen.open && cfgOpen.portalParent && cfgOpen.inViewport && cfgOpen.clippedByTable, cfgOpen);
    await page.evaluate(() => {
      const btn = document.querySelector('[role="dialog"][aria-label="配置表格字段"] button[role="checkbox"][aria-label="显示摘要列"]');
      btn?.click();
    });
    await wait(350);
    const afterShow = await page.evaluate(() => {
      const ths = Array.from(document.querySelectorAll('[data-object-table="note"] thead th')).map((th) => th.textContent?.trim() ?? '');
      return { headers: ths };
    });
    check('列配置：勾选「摘要」后表头出现该列', afterShow.headers.some((h) => h.includes('摘要')), afterShow);
    // 上下移：把「分类」下移（aria-label 下移分类）
    await page.evaluate(() => {
      document.querySelector('[role="dialog"][aria-label="配置表格字段"] button[aria-label="下移分类"]')?.click();
    });
    await wait(300);
    const orderAfterMove = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-object-table="note"] thead th')).map((th) => th.textContent?.trim() ?? '')
    );
    check('列配置：下移「分类」后表头顺序变化', orderAfterMove.indexOf('分类') > afterShow.headers.indexOf('分类'), {
      before: afterShow.headers,
      after: orderAfterMove,
    });
    // 刷新后持久化（localStorage shiguang_columns_note 保持兼容）
    await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await wait(600);
    await openObject(page, 'note');
    const persisted = await page.evaluate(() => ({
      headers: Array.from(document.querySelectorAll('[data-object-table="note"] thead th')).map((th) => th.textContent?.trim() ?? ''),
      storage: localStorage.getItem('shiguang_columns_note'),
    }));
    check(
      '列配置：刷新后保持（摘要可见、顺序保留、storage 键兼容）',
      persisted.headers.some((h) => h.includes('摘要')) &&
        persisted.headers.indexOf('摘要') > persisted.headers.indexOf('状态') &&
        persisted.headers.indexOf('摘要') < persisted.headers.indexOf('分类') &&
        typeof persisted.storage === 'string' &&
        persisted.storage.includes('"hidden"') &&
        persisted.storage.includes('"order"'),
      persisted
    );
    // 恢复默认
    await domClick(page, '[data-object-table="note"] [data-table-column-config] button[aria-label="配置表格字段"]');
    await wait(250);
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('[role="dialog"][aria-label="配置表格字段"] button'));
      btns.find((b) => b.textContent?.includes('恢复默认'))?.click();
    });
    await wait(350);
    await page.keyboard.press('Escape');
    await wait(250);
    const afterReset = await page.evaluate(() => ({
      headers: Array.from(document.querySelectorAll('[data-object-table="note"] thead th')).map((th) => th.textContent?.trim() ?? ''),
      panelOpen: document.querySelector('[role="dialog"][aria-label="配置表格字段"]') !== null,
    }));
    check(
      '列配置：恢复默认（摘要隐藏、顺序还原）+ Esc 关闭弹层',
      !afterReset.headers.some((h) => h.includes('摘要')) && !afterReset.panelOpen,
      afterReset
    );

    // 2.4 列宽拖拽 + 键盘调整（无横向溢出、和恒 100）
    const beforeResize = await page.evaluate(tableMetricsScript, '[data-object-table="note"]');
    await page.mouse.move(1000, 420);
    await wait(350);
    const handleInfo = await page.evaluate(() => {
      const el = document.querySelector('[data-object-table="note"] [data-column-resize="标题"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height };
    });
    if (handleInfo) {
      const box = { x: handleInfo.x, y: handleInfo.y, width: 2, height: handleInfo.height };
      await page.mouse.move(box.x, box.y);
      await page.mouse.down();
      await page.mouse.move(box.x + 90, box.y, { steps: 8 });
      await page.mouse.up();
      await wait(350);
      const afterDrag = await page.evaluate(tableMetricsScript, '[data-object-table="note"]');
      await shot(page, 'interact-column-resize');
      const beforeTitle = beforeResize.titleWidth;
      const afterTitle = afterDrag.titleWidth;
      report.metrics['interact-resize'] = { beforeResize, afterDrag };
      check('列宽：拖拽标题列手柄后列宽增加', afterTitle > beforeTitle + 1, { beforeTitle, afterTitle });
      check('列宽：拖拽后仍恒和 100 且无横向溢出', Math.abs(afterDrag.colSum - 100) < 0.05 && afterDrag.tableScrollWidth <= afterDrag.tableClientWidth + 1, {
        colSum: afterDrag.colSum,
        tableScrollWidth: afterDrag.tableScrollWidth,
        tableClientWidth: afterDrag.tableClientWidth,
      });
      // 键盘 ArrowRight 微调
      await page.focus('[data-object-table="note"] [data-column-resize="标题"]');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await wait(300);
      const afterKey = await page.evaluate(tableMetricsScript, '[data-object-table="note"]');
      const keyTitle = afterKey.titleWidth;
      check('列宽：键盘 → 调宽生效且仍无横滚', keyTitle >= afterTitle && Math.abs(afterKey.colSum - 100) < 0.05 && afterKey.tableScrollWidth <= afterKey.tableClientWidth + 1, {
        keyTitle,
        colSum: afterKey.colSum,
      });
      // 恢复默认重置列宽
      await domClick(page, '[data-object-table="note"] [data-table-column-config] button[aria-label="配置表格字段"]');
      await wait(200);
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('[role="dialog"][aria-label="配置表格字段"] button'));
        btns.find((b) => b.textContent?.includes('恢复默认'))?.click();
      });
      await wait(300);
      await page.keyboard.press('Escape');
      await wait(200);
      const afterWidthReset = await page.evaluate(tableMetricsScript, '[data-object-table="note"]');
      check('列宽：恢复默认后回到默认比例（≈29.2% / 均分）', Math.abs(afterWidthReset.titleWidth - beforeResize.titleWidth) < 0.5, {
        before: beforeResize.titleWidth,
        after: afterWidthReset.titleWidth,
        colWidths: afterWidthReset.colWidths,
      });
    } else {
      check('列宽：找到标题列宽手柄', false, null);
    }

    // 2.5 行选择（全选 / 半选 / 单行 / 清除）
    const selInitial = await page.evaluate(() => ({
      selectable: document.querySelector('[data-object-table="note"]')?.getAttribute('data-table-selectable'),
      headerBox: !!document.querySelector('[data-object-table="note"] thead [role="checkbox"]'),
      rows: document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row]').length,
      rowBoxes: document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row] [role="checkbox"]').length,
    }));
    check('选择：opt-in 选择列渲染（表头全选 + 每行复选框）', selInitial.selectable === 'true' && selInitial.headerBox && selInitial.rowBoxes === selInitial.rows, selInitial);
    // 全选
    await domClick(page, '[data-object-table="note"] thead [role="checkbox"]');
    await wait(300);
    const selectAll = await page.evaluate(() => ({
      headerState: document.querySelector('[data-object-table="note"] thead [role="checkbox"]')?.getAttribute('aria-checked'),
      checkedRows: document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row][data-selected="true"]').length,
      barText: document.querySelector('[data-table-selection-bar]')?.textContent?.trim() ?? '',
    }));
    await shot(page, 'interact-selection-all');
    check('选择：全选 → 12 行选中 + 选择条显示已选 12 条', selectAll.headerState === 'true' && selectAll.checkedRows === 12 && selectAll.barText.includes('已选 12 条'), selectAll);
    // 取消其中一行 → 半选
    await domClick(page, '[data-object-table="note"] tbody tr[data-object-row] [role="checkbox"]');
    await wait(300);
    const partial = await page.evaluate(() => ({
      headerState: document.querySelector('[data-object-table="note"] thead [role="checkbox"]')?.getAttribute('aria-checked'),
      checkedRows: document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row][data-selected="true"]').length,
      barText: document.querySelector('[data-table-selection-bar]')?.textContent?.trim() ?? '',
      hasMinusIcon: !!document.querySelector('[data-object-table="note"] thead [role="checkbox"] svg'),
    }));
    await shot(page, 'interact-selection-indeterminate');
    check('选择：取消一行 → 表头半选（aria-checked=mixed）且已选 11 条', partial.headerState === 'mixed' && partial.checkedRows === 11 && partial.barText.includes('已选 11 条'), partial);
    // 清除选择
    await page.evaluate(() => document.querySelector('[data-table-selection-bar] button')?.click());
    await wait(350);
    const cleared = await page.evaluate(() => ({
      checkedRows: document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row][data-selected="true"]').length,
      headerState: document.querySelector('[data-object-table="note"] thead [role="checkbox"]')?.getAttribute('aria-checked'),
      bar: !!document.querySelector('[data-table-selection-bar]'),
    }));
    check('选择：清除选择 → 0 选中、表头恢复未选、选择条消失', cleared.checkedRows === 0 && cleared.headerState === 'false' && !cleared.bar, cleared);

    // 2.6 空态（无结果）占位行保留
    await page.evaluate(() => {
      const input = document.querySelector('input[type="search"]');
      if (input) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(input, '不存在的关键词zzzz');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await wait(600);
    const empty = await page.evaluate(() => {
      const table = document.querySelector('[data-object-table="note"]');
      if (!table) {
        // 空结果时视图可能切到 EmptyState；也算通过（空态可见）
        return { table: false, emptyVisible: document.body.textContent.includes('没有') };
      }
      const td = table.querySelector('tbody td[colspan]');
      return { table: true, colSpan: td?.getAttribute('colspan'), text: td?.textContent?.trim() ?? '' };
    });
    await shot(page, 'interact-empty-state');
    check('空态：空结果展示占位/空态文案，不塌陷', empty.table ? Number(empty.colSpan) >= 1 && empty.text.length > 0 : empty.emptyVisible === true, empty);
    await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await wait(500);

    // 2.7 待办：分组表 + 子任务展开/折叠
    await openObject(page, 'todo');
    const expandInfo = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('[data-object-table="todo-overdue"] tbody tr[data-object-row] button[aria-expanded]'))[0];
      return { found: !!btn, label: btn?.getAttribute('aria-label') ?? null };
    });
    if (expandInfo.found) {
      await page.evaluate(() => {
        Array.from(document.querySelectorAll('[data-object-table="todo-overdue"] tbody tr[data-object-row] button[aria-expanded]'))[0]?.click();
      });
      await wait(350);
      const expanded = await page.evaluate(() => {
        const row = document.querySelector('[data-object-table="todo-overdue"] tr[data-subtask-expanded-row]');
        return { shown: !!row, text: row?.textContent?.trim().slice(0, 60) ?? '' };
      });
      await shot(page, 'interact-todo-subtasks-expanded');
      check('展开：子任务展开行出现且渲染内容', expanded.shown && expanded.text.length > 0, expanded);
      await page.evaluate(() => {
        Array.from(document.querySelectorAll('[data-object-table="todo-overdue"] tbody tr[data-object-row] button[aria-expanded]'))[0]?.click();
      });
      await wait(300);
      const collapsed = await page.evaluate(() => ({
        rows: document.querySelectorAll('[data-object-table="todo-overdue"] tr[data-subtask-expanded-row]').length,
      }));
      check('展开：再次点击折叠（展开行移除）', collapsed.rows === 0, collapsed);
    } else {
      check('展开：找到子任务展开按钮', false, expandInfo);
    }

    // 2.8 表格行键盘可达（Enter 打开详情 + 返回）
    const rowFocus = await page.evaluate(() => {
      const row = document.querySelector('[data-object-table="todo-overdue"] tbody tr[data-object-row]');
      if (!row) return false;
      row.focus();
      return document.activeElement === row;
    });
    if (rowFocus) {
      await page.keyboard.press('Enter');
      await wait(700);
    }
    const openedDetail = await page.evaluate(() => document.body.textContent.includes('返回') || !!document.querySelector('[data-detail], [data-object-workspace]'));
    check('键盘：行 Enter 可打开详情', rowFocus && openedDetail, { rowFocus, openedDetail });
  } else {
    // before 阶段：仅记录改前基线截图/指标（不含新能力断言）
    console.log('[before] 仅采集改前截图与通用指标，跳过 R12 新能力断言');
  }

  // ---- 3. 性能：>数百行表格（500 行性能笔记） ----
  await ensurePerfSeed();
  await page.setViewport({ width: 1440, height: 900 });
  const perfRuns = [];
  for (let run = 0; run < 2; run += 1) {
    await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.evaluate(() => localStorage.removeItem('shiguang_last_view'));
    await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await wait(600);
    await page.mouse.move(30, 400);
    await wait(450);
    const perf = await page.evaluate(async () => {
      const waitFor = (cond, timeout = 20000) =>
        new Promise((resolve) => {
          const start = performance.now();
          const tick = () => {
            if (cond()) return resolve(performance.now() - start);
            if (performance.now() - start > timeout) return resolve(-1);
            requestAnimationFrame(tick);
          };
          tick();
        });
      const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
      const visible = (sel) => Array.from(document.querySelectorAll(sel)).find((el) => el.offsetParent !== null);
      const sidebarBtn = visible('button[aria-label="笔记"]');
      const t0 = performance.now();
      sidebarBtn?.click();
      const mountMs = await waitFor(
        () => document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row]').length >= 500
      );
      await nextFrame();
      await nextFrame();
      const rows = document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row]').length;
      const tMountTotal = performance.now() - t0;

      // 共用基线：工具栏 SortSelect（改前/改后同路径）切换「标题 A→Z」/「最近更新」
      const toolbarSortRuns = [];
      const ensureToolsOpen = async () => {
        const tools = visible('[data-list-tools-trigger]');
        if (tools && tools.getAttribute('aria-expanded') !== 'true') {
          tools.click();
          await nextFrame();
          await nextFrame();
        }
      };
      const currentNoteSort = localStorage.getItem('shiguang_note_sort');
      const firstLabel = currentNoteSort === 'title_asc' ? '最近更新' : '标题 A→Z';
      const secondLabel = firstLabel === '标题 A→Z' ? '最近更新' : '标题 A→Z';
      for (let i = 0; i < 3; i += 1) {
        await ensureToolsOpen();
        const trigger = visible('[data-filter-select="sort"] button');
        if (!trigger) break;
        trigger.click();
        await nextFrame();
        const label = i % 2 === 0 ? firstLabel : secondLabel;
        const option = Array.from(document.querySelectorAll('[role="option"]'))
          .filter((o) => o.offsetParent !== null)
          .find((o) => o.textContent?.includes(label));
        if (!option) break;
        const lastRowText = () => {
          const rows = document.querySelectorAll('[data-object-table="note"] tbody tr[data-object-row]');
          return rows[rows.length - 1]?.textContent?.slice(0, 8) ?? '';
        };
        const before = lastRowText();
        const s0 = performance.now();
        option.click();
        await waitFor(() => lastRowText() !== before);
        await nextFrame();
        toolbarSortRuns.push(Math.round((performance.now() - s0) * 10) / 10);
      }
      // 关闭面板
      const openTools = visible('[data-list-tools-trigger]');
      if (openTools?.getAttribute('aria-expanded') === 'true') openTools.click();
      await nextFrame();

      // 改后新能力：表头点击排序（after 才有 data-sort-button）
      const headerSortRuns = [];
      const sortBtn = document.querySelector('[data-object-table="note"] [data-sort-button="标题"]');
      if (sortBtn) {
        const firstRowText = () =>
          document.querySelector('[data-object-table="note"] tbody tr[data-object-row]')?.textContent?.slice(0, 8) ?? '';
        for (let i = 0; i < 3; i += 1) {
          const before = firstRowText();
          const s0 = performance.now();
          sortBtn.click();
          await waitFor(() => firstRowText() !== before);
          await nextFrame();
          headerSortRuns.push(Math.round((performance.now() - s0) * 10) / 10);
        }
      }
      const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10 : -1);
      return {
        rows,
        mountMs: Math.round(mountMs * 10) / 10,
        tMountTotal: Math.round(tMountTotal * 10) / 10,
        toolbarSortRuns,
        toolbarSortMsAvg: avg(toolbarSortRuns),
        headerSortRuns,
        headerSortMsAvg: avg(headerSortRuns),
      };
    });
    perfRuns.push(perf);
  }
  const perfFinal = perfRuns[perfRuns.length - 1];
  report.perf['500-rows-note'] = { runs: perfRuns, chosen: perfFinal };
  await shot(page, 'perf-500-rows-note');
  check(
    '性能：500 行笔记表格挂载/工具栏排序可测（DOM 行数 = 500+）',
    perfFinal && perfFinal.rows >= 500 && perfFinal.mountMs > 0 && perfFinal.toolbarSortMsAvg > 0,
    perfFinal
  );
  if (PHASE === 'after') {
    check(
      '性能：表头点击排序可测（三态切换）',
      perfFinal.headerSortMsAvg > 0,
      { headerSortRuns: perfFinal.headerSortRuns, headerSortMsAvg: perfFinal.headerSortMsAvg }
    );
  }
  const overflow500 = await page.evaluate(() => {
    const t = document.querySelector('[data-object-table="note"]');
    return {
      rows: t?.querySelectorAll('tbody tr[data-object-row]').length ?? 0,
      overflow: t ? t.scrollWidth <= t.clientWidth + 1 : false,
      pageOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
    };
  });
  report.metrics['perf-500-overflow'] = overflow500;
  check('性能：500 行时表格仍无横向溢出', overflow500.overflow && overflow500.pageOverflow, overflow500);

  check('全程 0 页面错误 / console error', pageErrors.length === 0, pageErrors);
} finally {
  await browser.close();
}

writeFileSync(reportFile, JSON.stringify(report, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${PHASE}: ${results.length - failed.length}/${results.length} checks passed; report → ${reportFile}`);
if (failed.length) process.exitCode = 1;
