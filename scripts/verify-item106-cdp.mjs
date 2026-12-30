/**
 * Item 106 实测脚本（无依赖 CDP）：笔记表格去选择键 + 笔记流时间线 + 视觉时间线首条被日期遮挡修复。
 *
 * 用法：
 *   pnpm build
 *   PORT=3241 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离目录> node server.js
 *   node scripts/verify-item106-cdp.mjs --base-url http://127.0.0.1:3241 \
 *        --out docs/design/ui-item106-shots --phase before|after
 *
 * phase=before 时只跑视觉时间线几何测量 + 笔记表格选择列记录（用于对照）；
 * phase=after 跑完整验收（几何 / 笔记表格无选择键 / 笔记时间线复用 / 持久化 / 手机）。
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
const outDir = path.resolve(arg('--out', 'docs/design/ui-item106-shots'));
const phase = arg('--phase', 'after');
fs.mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
function isoDaysAgo(days, hour = 10, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}+08:00`;
}
function makeObject(id, specUrn, payload, iso, tags = []) {
  return {
    object_id: id,
    spec_urn: specUrn,
    schema_version: '1.3.0',
    raw_entry_ids: [],
    tags,
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000000001-00000-verify106',
    created_at: iso,
    updated_at: iso,
  };
}

function svgDataUrl(label, bg) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="${bg}"/><text x="160" y="170" font-size="26" text-anchor="middle" fill="#ffffff" font-family="sans-serif">${label}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

const MEDIA_SPEC = 'urn:shiguang:object:media:1';
const NOTE_SPEC = 'urn:shiguang:object:note:1';

async function seed() {
  const existing = await (await fetch(`${baseUrl}/api/repo/objects`)).json();
  if (existing.some((o) => o.object_id === 'obj_item106_media_1')) return { skipped: true };

  const blobs = [
    { blob_id: 'blob:item106:1', mime_type: 'image/svg+xml', size_bytes: 400, data_url: svgDataUrl('白板 1', '#5b7c99'), local_state: 'present', created_at: isoDaysAgo(0) },
    { blob_id: 'blob:item106:2', mime_type: 'image/svg+xml', size_bytes: 400, data_url: svgDataUrl('票据 2', '#8a6f4d'), local_state: 'present', created_at: isoDaysAgo(0) },
    { blob_id: 'blob:item106:3', mime_type: 'image/svg+xml', size_bytes: 400, data_url: svgDataUrl('照片 3', '#59705a'), local_state: 'present', created_at: isoDaysAgo(1) },
    { blob_id: 'blob:item106:4', mime_type: 'image/svg+xml', size_bytes: 400, data_url: svgDataUrl('文档 4', '#6b5b7b'), local_state: 'present', created_at: isoDaysAgo(2) },
  ];
  for (const blob of blobs) {
    const res = await fetch(`${baseUrl}/api/repo/blobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(blob),
    });
    if (!res.ok) throw new Error(`seed blob failed ${blob.blob_id}: ${res.status} ${await res.text()}`);
  }

  const objects = [
    makeObject('obj_item106_media_1', MEDIA_SPEC, {
      title: '晨会白板',
      caption: '晨会白板记录',
      media_kind: 'whiteboard',
      captured_at: isoDaysAgo(0, 9, 30),
      media_refs: ['blob:item106:1'],
      ocr_text: '',
      timestamps: [],
      reviewed_at: null,
    }, isoDaysAgo(0, 9, 30), ['会议']),
    makeObject('obj_item106_media_2', MEDIA_SPEC, {
      title: '午餐票据',
      caption: '午餐票据',
      media_kind: 'receipt',
      captured_at: isoDaysAgo(0, 12, 15),
      media_refs: ['blob:item106:2'],
      ocr_text: '',
      timestamps: [],
      reviewed_at: null,
    }, isoDaysAgo(0, 12, 15)),
    makeObject('obj_item106_media_3', MEDIA_SPEC, {
      title: '街边照片',
      caption: '街边照片',
      media_kind: 'photo',
      captured_at: isoDaysAgo(1, 17, 20),
      media_refs: ['blob:item106:3'],
      ocr_text: '',
      timestamps: [],
      reviewed_at: null,
    }, isoDaysAgo(1, 17, 20)),
    makeObject('obj_item106_media_4', MEDIA_SPEC, {
      title: '合同扫描',
      caption: '合同扫描',
      media_kind: 'document',
      captured_at: isoDaysAgo(2, 11, 0),
      media_refs: ['blob:item106:4'],
      ocr_text: '',
      timestamps: [],
      reviewed_at: null,
    }, isoDaysAgo(2, 11, 0)),
    ...[3, 4, 5, 6].map((days) =>
      makeObject(`obj_item106_media_${days + 2}`, MEDIA_SPEC, {
        title: `历史照片 ${days}`,
        caption: `历史照片 ${days}`,
        media_kind: 'photo',
        captured_at: isoDaysAgo(days, 14, 0),
        media_refs: ['blob:item106:3'],
        ocr_text: '',
        timestamps: [],
        reviewed_at: null,
      }, isoDaysAgo(days, 14, 0))
    ),
    makeObject('obj_item106_note_1', NOTE_SPEC, {
      title: '时间线设计笔记',
      content: '记录笔记流时间线的分组口径与卡片信息层级。',
      summary: '笔记流时间线分组口径与卡片信息层级',
      category: '产品设计',
      status: 'done',
      word_count: 24,
      reading_minutes: 1,
      media_refs: [],
      aliases: [],
      pinned_at: null,
      last_edited_at: isoDaysAgo(0, 10, 0),
    }, isoDaysAgo(0, 10, 0), ['设计', '时间线']),
    makeObject('obj_item106_note_2', NOTE_SPEC, {
      title: '例会纪要',
      content: '同步了视觉与笔记的改造范围。',
      summary: '同步视觉与笔记的改造范围',
      category: '会议',
      status: 'draft',
      word_count: 18,
      reading_minutes: 1,
      media_refs: [],
      aliases: [],
      pinned_at: null,
      last_edited_at: isoDaysAgo(1, 16, 30),
    }, isoDaysAgo(1, 16, 30), ['会议']),
    makeObject('obj_item106_note_3', NOTE_SPEC, {
      title: '灵感速记',
      content: '时间线首个分组头不要遮挡第一张卡片。',
      summary: '时间线首个分组头不要遮挡第一张卡片',
      category: '灵感',
      status: 'draft',
      word_count: 16,
      reading_minutes: 1,
      media_refs: [],
      aliases: [],
      pinned_at: null,
      last_edited_at: isoDaysAgo(1, 9, 10),
    }, isoDaysAgo(1, 9, 10)),
    ...[5, 7].map((days) =>
      makeObject(`obj_item106_note_${days}`, NOTE_SPEC, {
        title: `归档笔记 ${days}`,
        content: `较早的笔记（${days} 天前）。`,
        summary: `较早的笔记（${days} 天前）`,
        category: '归档',
        status: 'done',
        word_count: 10,
        reading_minutes: 1,
        media_refs: [],
        aliases: [],
        pinned_at: null,
        last_edited_at: isoDaysAgo(days, 11, 0),
      }, isoDaysAgo(days, 11, 0))
    ),
    makeObject('obj_item106_note_4', NOTE_SPEC, {
      title: '置顶总纲',
      content: '拾光对象视图统一约定。',
      summary: '拾光对象视图统一约定',
      category: '规范',
      status: 'done',
      word_count: 12,
      reading_minutes: 1,
      media_refs: [],
      aliases: [],
      pinned_at: isoDaysAgo(3),
      last_edited_at: isoDaysAgo(0, 8, 0),
    }, isoDaysAgo(3), ['规范', '置顶']),
  ];
  for (const obj of objects) {
    const res = await fetch(`${baseUrl}/api/repo/objects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj),
    });
    if (!res.ok) throw new Error(`seed failed ${obj.object_id}: ${res.status} ${await res.text()}`);
  }
  return { count: objects.length };
}

const cdpPort = 9700 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item106-cdp-${Date.now()}`);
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
  await send('Page.navigate', { url: `${baseUrl}/?item106=${tag}` });
  await sleep(3000);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(300);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1000, y: 700, button: 'none', buttons: 0 });
  await sleep(180);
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
    await new Promise(r=>setTimeout(r,550));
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
async function openPaneDesktop(label) {
  await hoverSidebar();
  await clickTab('对象');
  await hoverSidebar();
  return clickTab(label);
}

/** 时间线首条几何：分组头 bottom vs 首条内容 top，以及首条顶边中点命中的元素。 */
const timelineGeometry = () => evaluate(`(() => {
  // KeepAlivePane 会保留其它对象页的隐藏 DOM：只在可见的时间线根节点上测量。
  const vis = (el) => el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
  const roots = [...document.querySelectorAll('[data-object-timeline]')].filter(vis);
  const legacyRoots = [...document.querySelectorAll('section[aria-label$="时间线"]')]
    .filter(vis)
    .map((section) => section.parentElement)
    .filter(Boolean);
  const root = roots[0] ?? legacyRoots[0] ?? null;
  if (!root) return { found: false, timelineRoots: roots.length, legacyRoots: legacyRoots.length };
  const scroll = root.closest('[data-object-content]');
  const group = root.querySelector('[data-timeline-group], section[aria-label$="时间线"]');
  if (!group) return { found: false };
  const header = group.querySelector('[data-timeline-header]') ?? group.children[0];
  const items = group.querySelector('[data-timeline-items]') ?? group.children[1];
  const first = items?.firstElementChild;
  if (!header || !items || !first) return { found: false };
  const hr = header.getBoundingClientRect();
  const fr = first.getBoundingClientRect();
  const hit = document.elementFromPoint(fr.left + Math.round(fr.width / 2), fr.top + 2);
  const scrollRect = scroll ? scroll.getBoundingClientRect() : null;
  return {
    found: true,
    layout: root.getAttribute('data-timeline-layout') ?? 'legacy',
    stickyTopClass: header.className,
    headerTop: Math.round(hr.top * 10) / 10,
    headerBottom: Math.round(hr.bottom * 10) / 10,
    firstTop: Math.round(fr.top * 10) / 10,
    firstBottom: Math.round(fr.bottom * 10) / 10,
    overlapPx: Math.round((hr.bottom - fr.top) * 10) / 10,
    firstTopHitInHeader: Boolean(hit && header.contains(hit)),
    headerCenterHitInHeader: (() => {
      const hc = document.elementFromPoint(hr.left + Math.round(hr.width / 2), hr.top + Math.round(hr.height / 2));
      return Boolean(hc && header.contains(hc));
    })(),
    firstTopHitTag: hit ? hit.tagName + (header.contains(hit) ? '[timeline-header]' : '') : null,
    scrollTop: scroll ? scroll.scrollTop : null,
    scrollTopY: scrollRect ? Math.round(scrollRect.top * 10) / 10 : null,
    groupCount: root.querySelectorAll('[data-timeline-group], section[aria-label$="时间线"]').length,
    firstGroupLabel: header.textContent.replace(/\\s+/g, ' ').trim(),
  };
})()`);

const notesTableState = () => evaluate(`(() => {
  const table = document.querySelector('[data-object-table]');
  if (!table) return { found: false };
  const checkboxes = table.querySelectorAll('[role=checkbox], input[type=checkbox], [data-object-checkbox]');
  const ths = [...table.querySelectorAll('thead th')];
  return {
    found: true,
    selectableAttr: table.getAttribute('data-table-selectable'),
    checkboxCount: checkboxes.length,
    headerCells: ths.map(th => th.textContent.replace(/\\s+/g, ' ').trim().slice(0, 12)),
    selectionBar: Boolean(document.querySelector('[data-table-selection-bar]')),
    tableClass: table.className,
    rows: table.querySelectorAll('tbody tr').length,
  };
})()`);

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

  const report = { at: new Date().toISOString(), baseUrl, phase, shots: [], checks: {} };
  const capture = async (name, note) => {
    await moveAway();
    await sleep(150);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item106] shot ${name}: ${note}`);
  };

  const seeded = await seed();
  report.checks.seed = seeded;
  console.log('[item106] seed', JSON.stringify(seeded));

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('desktop');

  // 1) 视觉时间线（首条遮挡 bug before/after 对照）
  report.checks.mediaNav = await openPaneDesktop('视觉');
  report.checks.mediaTimelineTab = await clickTab('时间线');
  await moveAway();
  await sleep(400);
  report.checks.mediaTimelineTop = await timelineGeometry();
  await capture(`media-timeline-${phase}-top`, `视觉时间线首屏（${phase}）：首条卡片 vs 日期分组头`);

  // 滚动后 sticky 分组头仍吸顶在内容区顶边
  await evaluate(`(() => {
    const vis = (el) => el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
    const root = [...document.querySelectorAll('[data-object-timeline]')].filter(vis)[0]
      ?? [...document.querySelectorAll('section[aria-label$="时间线"]')].filter(vis).map(s => s.parentElement)[0]
      ?? null;
    const scroll = root?.closest('[data-object-content]');
    if (scroll) scroll.scrollTop = 120;
    return scroll ? scroll.scrollTop : null;
  })()`);
  await sleep(350);
  report.checks.mediaTimelineScrolled = await timelineGeometry();
  await capture(`media-timeline-${phase}-scrolled`, `视觉时间线滚动后（${phase}）：分组头吸顶`);
  await evaluate(`(() => {
    const vis = (el) => el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
    const root = [...document.querySelectorAll('[data-object-timeline]')].filter(vis)[0]
      ?? [...document.querySelectorAll('section[aria-label$="时间线"]')].filter(vis).map(s => s.parentElement)[0]
      ?? null;
    const scroll = root?.closest('[data-object-content]');
    if (scroll) scroll.scrollTop = 0;
    return true;
  })()`);
  await sleep(250);

  // 2) 笔记：表格视图（选择键检查） + 时间线视图
  report.checks.noteNav = await openPaneDesktop('笔记');
  // 切到表格（before/after 都存在）
  report.checks.noteTableTab = await clickTab('表格');
  await moveAway();
  await sleep(350);
  report.checks.notesTable = await notesTableState();
  await capture(`notes-table-${phase}`, `笔记表格视图（${phase}）：左侧行选择键状态`);

  if (phase !== 'before') {
    report.checks.noteTimelineTab = await clickTab('时间线');
    await moveAway();
    await sleep(450);
    report.checks.noteTimelineTop = await timelineGeometry();
    report.checks.noteTimelineView = await evaluate(`(() => ({
      cards: document.querySelectorAll('[data-note-timeline-card]').length,
      hasTitle: Boolean(document.querySelector('[data-note-timeline-card] .text-title')),
      hasTags: document.querySelectorAll('[data-note-timeline-card] .sg-tag').length,
      storedView: localStorage.getItem('shiguang_view_urn:shiguang:object:note:1'),
    }))()`);
    await capture('notes-timeline-desktop-1440', '笔记流时间线（PC 1440）：复用视觉时间线分组头 + 卡片信息');

    // 滚动后 sticky 正常
    await evaluate(`(() => {
      const root = document.querySelector('[data-object-timeline]') ?? document.querySelector('section[aria-label$="时间线"]')?.parentElement ?? null;
      const scroll = root?.closest('[data-object-content]');
      if (scroll) scroll.scrollTop = 120;
      return true;
    })()`);
    await sleep(300);
    report.checks.noteTimelineScrolled = await timelineGeometry();
    await capture('notes-timeline-desktop-scrolled', '笔记流时间线滚动后：分组头吸顶，卡片不被遮挡');
    await evaluate(`(() => {
      const root = document.querySelector('[data-object-timeline]') ?? document.querySelector('section[aria-label$="时间线"]')?.parentElement ?? null;
      const scroll = root?.closest('[data-object-content]');
      if (scroll) scroll.scrollTop = 0;
      return true;
    })()`);

    // 粒度切换（筛选与排序弹层里的 [data-timeline-granularity]）
    report.checks.granularity = await evaluate(`(async () => {
      const vis = (el) => el && el.getClientRects().length > 0 && el.getBoundingClientRect().width > 0;
      const trigger = [...document.querySelectorAll('[data-list-tools-trigger]')].filter(vis)[0];
      trigger && trigger.click();
      await new Promise(r => setTimeout(r, 400));
      const control = [...document.querySelectorAll('[data-timeline-granularity]')].filter(vis)[0];
      if (!control) return { found: false };
      const readLabels = () => {
        const root = [...document.querySelectorAll('[data-object-timeline]')].filter(vis)[0];
        return root
          ? [...root.querySelectorAll('[data-timeline-header]')].map(h => h.textContent.replace(/\\s+/g,' ').trim())
          : [];
      };
      const dayLabels = readLabels();
      const monthBtn = [...control.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g,'') === '月');
      if (!monthBtn) return { found: true, monthBtn: false };
      monthBtn.click();
      await new Promise(r => setTimeout(r, 500));
      const labels = readLabels();
      const stored = localStorage.getItem('shiguang_note_timeline_granularity');
      // 恢复日粒度，便于后续刷新/手机截图保持默认口径
      const dayBtn = [...control.querySelectorAll('button')].find(b => b.textContent.replace(/\\s+/g,'') === '日');
      dayBtn && dayBtn.click();
      await new Promise(r => setTimeout(r, 300));
      trigger && trigger.click();
      await new Promise(r => setTimeout(r, 250));
      return { found: true, monthBtn: true, dayLabels, labels, stored };
    })()`);
    await capture('notes-timeline-month-granularity', '笔记流时间线「月」粒度分组');

    // 恢复日粒度 + 刷新后视图偏好持久化
    report.checks.viewPersistenceBeforeReload = await evaluate(`(() => ({
      view: localStorage.getItem('shiguang_view_urn:shiguang:object:note:1'),
      mediaView: localStorage.getItem('shiguang_view_urn:shiguang:object:media:1'),
    }))()`);
    await load('desktop-reload');
    await openPaneDesktop('笔记');
    report.checks.viewPersistenceAfterReload = await evaluate(`(() => ({
      view: localStorage.getItem('shiguang_view_urn:shiguang:object:note:1'),
      activeTab: [...document.querySelectorAll('[role=tab]')].find(t => t.getAttribute('aria-selected') === 'true')?.textContent.replace(/\\s+/g,' ').trim() ?? null,
      timelinePresent: Boolean(document.querySelector('[data-object-timeline]')),
    }))()`);

    // 表单无选择键且筛选后批量条不出现
    await clickTab('表格');
    await moveAway();
    await sleep(350);
    report.checks.notesTableAfterReload = await notesTableState();

    // ── 手机 390×844 ────────────────────────────────────────────
    await setViewport(390, 844, true);
    await load('mobile');
    await clickMobileTab('objects');
    report.checks.mobileOverview = await evaluate(`(async () => {
      const norm = (s) => s.replace(/\\s+/g, '');
      const btn = [...document.querySelectorAll('[data-mobile-objects-overview] button')].find(b => norm(b.textContent).startsWith('笔记'));
      if (btn) btn.click();
      await new Promise(r => setTimeout(r, 700));
      return Boolean(btn);
    })()`);
    report.checks.mobileTimelineTab = await clickTab('时间线');
    await moveAway();
    await sleep(450);
    await capture('mobile-390-note-timeline', '手机 390：笔记流时间线');
    report.checks.mobileTimeline = await timelineGeometry();
  }

  report.ok = true;
  if (phase !== 'before') {
    const mt = report.checks.mediaTimelineTop;
    const ms = report.checks.mediaTimelineScrolled;
    const nt = report.checks.noteTimelineTop;
    const ns = report.checks.noteTimelineScrolled;
    const tbl = report.checks.notesTable;
    const tpl = report.checks.noteTimelineView;
    const persist = report.checks.viewPersistenceAfterReload;
    const checks = {
      mediaFirstCardNotCovered: mt.found && mt.overlapPx <= 0 && mt.firstTopHitInHeader === false,
      mediaHeaderStickyTop: ms.found && Math.abs(ms.headerTop - ms.scrollTopY) <= 1.5,
      mediaHeaderStillVisibleWhenScrolled: ms.found && ms.headerCenterHitInHeader === true,
      notesTableNoSelectableAttr: tbl.found && tbl.selectableAttr === null,
      notesTableNoCheckboxes: tbl.found && tbl.checkboxCount === 0,
      notesTableNoSelectionBar: tbl.found && tbl.selectionBar === false,
      noteTimelineTabExists: report.checks.noteTimelineTab !== 'no-tab',
      noteTimelineFirstCardNotCovered: nt.found && nt.overlapPx <= 0 && nt.firstTopHitInHeader === false,
      noteTimelineStickyTop: ns.found && Math.abs(ns.headerTop - ns.scrollTopY) <= 1.5,
      noteTimelineCardsRendered: tpl.cards >= 4,
      noteTimelineLayoutColumn: nt.found && nt.layout === 'column',
      granularityToggleWorks: report.checks.granularity?.found === true && report.checks.granularity?.monthBtn === true
        && Array.isArray(report.checks.granularity.labels) && report.checks.granularity.labels.length >= 1
        && report.checks.granularity.labels.every((l) => /年.*月/.test(l))
        && Array.isArray(report.checks.granularity.dayLabels)
        && report.checks.granularity.dayLabels.length > report.checks.granularity.labels.length
        && report.checks.granularity.stored === 'month',
      noteViewPersisted: persist.view === 'timeline' && persist.timelinePresent === true
        && report.checks.viewPersistenceBeforeReload.view === 'timeline',
      noteTableStillNoSelection: report.checks.notesTableAfterReload.found && report.checks.notesTableAfterReload.checkboxCount === 0,
      mobileTimelineVisible: report.checks.mobileTimeline.found === true,
    };
    report.checks.assertions = checks;
    report.ok = Object.values(checks).every(Boolean);
    console.log(`[item106] assertions: ${Object.values(checks).filter(Boolean).length}/${Object.keys(checks).length} pass`);
    const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
    if (failed.length) console.log('[item106] failed:', failed.join(', '));
  }

  const metricsName = phase === 'before' ? 'metrics-before.json' : 'metrics.json';
  fs.writeFileSync(path.join(outDir, metricsName), JSON.stringify(report, null, 2));
  console.log(`[item106] wrote ${path.join(outDir, metricsName)}`);
}

main()
  .catch((err) => {
    console.error('[item106] failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try { ws?.close(); } catch { /* ignore */ }
    try { chrome.kill(); } catch { /* ignore */ }
    await sleep(200);
  });
