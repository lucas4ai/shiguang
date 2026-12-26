/**
 * 模块 G（+ E 浏览器用例）：UI 冒烟（真实 Chromium + 真实 3200 服务端）。
 * 截图存 docs/qa/run-output-release/shots/。
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildObject, getObject, jget, jpost, record, writeSummary, SPEC_URNS } from './harness';

const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');
const CHROME = 'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'run-output-release');
const SHOTS = join(OUT, 'shots');
mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3200';

const only = new Set(process.argv.slice(2));
const rec: typeof record = (m, id, t, i, e, fn) =>
  only.size === 0 || only.has(id) ? record(m, id, t, i, e, fn) : Promise.resolve(null);

let page: any = null;
const netLog: any[] = [];
const shot = async (name: string) => { await page.screenshot({ path: join(SHOTS, name + '.png') }); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const results: any[] = [];
async function run(name: string, title: string, input: string, expected: string, fn: () => Promise<{ actual: string; verdict: string; note?: string; raw?: unknown }>) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--window-size=1440,900', '--lang=zh-CN'], defaultViewport: { width: 1440, height: 900 } });
  page = await browser.newPage();
  netLog.length = 0;
  page.on('pageerror', (e: Error) => netLog.push({ kind: 'pageerror', msg: String(e).slice(0, 300) }));
  page.on('console', (m: any) => { if (m.type() === 'error') netLog.push({ kind: 'console.error', msg: m.text().slice(0, 200) }); });
  try {
    // 侧边栏默认折叠（localStorage 缺省 = 折叠）：先展开才能点到对象类型子菜单
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('shiguang_sidebar_collapsed', '0');
      localStorage.setItem('shiguang_sidebar_groups', JSON.stringify({ objects: true }));
    });
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea', { timeout: 30000 });
    await wait(1500);
    const out = await fn();
    const r = { id: name, module: 'G', title, input, expected, ...out, evidence: `${name}.json`, at: new Date().toISOString() };
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ ...r, net: netLog.slice(0, 10) }, null, 2));
    results.push(r);
    const mark = { PASS: '✅', WARN: '⚠️', FAIL: '❌', SKIP: '⏭️' }[out.verdict] ?? '·';
    console.log(`${mark} ${name.padEnd(22)} ${out.actual.slice(0, 150)}`);
  } catch (e: any) {
    console.log(`❌ ${name.padEnd(22)} ERROR ${String(e?.message ?? e).slice(0, 200)}`);
    results.push({ id: name, module: 'G', title, input, expected, actual: `执行异常：${String(e?.stack ?? e).slice(0, 500)}`, verdict: 'FAIL', evidence: `${name}.json`, at: new Date().toISOString() });
    writeFileSync(join(OUT, `${name}.json`), JSON.stringify(results.at(-1), null, 2));
  } finally {
    await browser.close();
    page = null;
  }
}

const clickNav = async (label: string) => {
  const ok = await page.evaluate((label: string) => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"]'));
    const hit = els.find((e) => (e.getAttribute('aria-label') || '') === label || e.textContent.trim() === label);
    if (hit) { hit.click(); return true; }
    return false;
  }, label);
  await wait(900);
  return ok;
};

/** 展开侧边栏「对象」分组并进入某个对象类型页 */
const gotoTypeView = async (label: string) => {
  const clicked = await page.evaluate((label: string) => {
    const els = Array.from(document.querySelectorAll('button'));
    const hit = els.find((b) => (b.getAttribute('aria-label') ?? '').trim() === label);
    if (hit) { hit.click(); return true; }
    return false;
  }, label);
  await wait(1200);
  return clicked;
};

const openDetail = async (title: string) => {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.evaluate((title: string) => {
      let el = Array.from(document.querySelectorAll('[title]')).find((e) => e.getAttribute('title') === title);
      if (!el) {
        el = Array.from(document.querySelectorAll('*')).find((e) => Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim() === title));
      }
      if (!el) return;
      let node = el;
      for (let i = 0; i < 8 && node; i += 1) {
        if (node.matches?.('button, a, [role="button"], li')) { node.click(); return; }
        node = node.parentElement;
      }
      el.click();
    }, title);
    await wait(1400);
    const scope = await page.evaluate(() => document.querySelector('[data-scope-kind="object"]')?.getAttribute('data-scope-object') ?? null);
    if (scope) return scope;
  }
  return null;
};

const layoutMetrics = () => page.evaluate(() => {
  const composer = document.querySelector('[data-scope-kind]');
  const rect = composer?.getBoundingClientRect();
  return {
    scopeKind: composer?.getAttribute('data-scope-kind') ?? null,
    docScrollHeight: document.documentElement.scrollHeight,
    winHeight: window.innerHeight,
    bodyScrollOverflow: document.documentElement.scrollHeight - window.innerHeight,
    composer: rect ? { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height), center: Math.round(rect.top + rect.height / 2) } : null,
    viewportCenter: Math.round(window.innerHeight / 2),
  };
});

// ---------------------------------------------------------------- G-01 首页

await run('G-home-1', '首页 capture：一屏不滚动、composer 垂直居中', '打开首页（记录）',
  'documentElement.scrollHeight ≤ innerHeight；composer 在视口内垂直居中（中心 ≈ 视口中心 ±120px）；scope=home',
  async () => {
    const m = await layoutMetrics();
    const problems: string[] = [];
    if (m.scopeKind !== 'home') problems.push(`scope=${m.scopeKind}`);
    if (m.bodyScrollOverflow > 2) problems.push(`页面出现外层滚动 ${m.bodyScrollOverflow}px`);
    if (!m.composer) problems.push('composer 未找到');
    else if (Math.abs(m.composer.center - m.viewportCenter) > 140) problems.push(`composer 中心 ${m.composer.center} 偏离视口中心 ${m.viewportCenter} >140px`);
    if (m.composer && m.composer.bottom > m.winHeight + 2) problems.push('composer 超出视口底部');
    await shot('G-home-1');
    return { actual: problems.length === 0 ? `一屏（doc ${m.docScrollHeight}=win ${m.winHeight}）；composer 中心 ${m.composer?.center} vs 视口 ${m.viewportCenter}` : problems.join('；'), verdict: problems.length === 0 ? 'PASS' : 'FAIL', raw: m };
  });

// ---------------------------------------------------------------- G-02 对象类型页

const TYPE_LABELS = ['待办', '笔记', '视觉', '灵感', '任务', '剪藏', '账单', '日程', '联系人'];
await run('G-type-views', '九个对象类型页渲染 + 固定骨架 + composer 贴底', '逐个进入 9 个内置类型页',
  '每页 scope=type、页头 + 数据区 + 底部 composer 完整落在视口内；无 JS 错误',
  async () => {
    const problems: string[] = [];
    const per: any[] = [];
    for (const label of TYPE_LABELS) {
      const ok = await gotoTypeView(label);
      const m = await layoutMetrics();
      const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 200));
      const errors = netLog.filter((n) => n.kind === 'pageerror' && !/WebSocket|vite/i.test(n.msg ?? '')).length;
      const issues: string[] = [];
      if (!ok) issues.push('导航点击失败');
      if (m.scopeKind !== 'type') issues.push(`scope=${m.scopeKind}`);
      if (m.composer && m.composer.bottom > m.winHeight + 2) issues.push(`composer 底 ${m.composer.bottom} 超视口`);
      if (errors > 0) issues.push(`pageerror×${errors}`);
      per.push({ label, scope: m.scopeKind, composerBottom: m.composer?.bottom, issues });
      if (issues.length > 0) problems.push(`${label}: ${issues.join(',')}`);
    }
    await shot('G-type-bill');
    return { actual: problems.length === 0 ? `9 页全部 ok（scope=type，composer 贴底，无 pageerror）` : problems.join('；'), verdict: problems.length === 0 ? 'PASS' : 'FAIL', raw: { per } };
  });

// ---------------------------------------------------------------- G-03 详情页骨架

let detailTargetId = '';
await run('G-detail-1', '详情页：返回栏 + 标题固定，只有正文滚动，composer 贴底', '账单页打开一条详情',
  'scope=object；composer bottom ≤ 视口高度；页内滚动发生在数据区（外层 doc 不长）',
  async () => {
    await gotoTypeView('账单');
    const liveBills = await (await fetch(`${BASE}/api/repo/objects?spec_urn=${encodeURIComponent(SPEC_URNS.BILL)}`)).json();
    const target = liveBills.find((o: any) => !o.deleted_at);
    if (!target) return { actual: '库中没有 live 账单可打开', verdict: 'SKIP' };
    detailTargetId = target.object_id;
    const scope = await openDetail(target.payload?.title ?? '');
    const m = await layoutMetrics();
    const problems: string[] = [];
    if (!scope) problems.push('未能打开详情页（scope=object 未出现）');
    if (m.scopeKind !== 'object') problems.push(`scope=${m.scopeKind}`);
    if (m.composer && m.composer.bottom > m.winHeight + 2) problems.push(`composer 底 ${m.composer.bottom} 超出视口`);
    const headerVisible = await page.evaluate(() => {
      const el = Array.from(document.querySelectorAll('button')).find((b) => /返回/.test(b.textContent ?? ''));
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    if (!headerVisible) problems.push('返回栏不在视口内（页头未固定）');
    await shot('G-detail-bill');
    return {
      actual: problems.length === 0
        ? `详情页打开「${target.payload?.title}」；scope=object；composer 底=${m.composer?.bottom}/${m.winHeight}；返回栏在视口内`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { targetId: target.object_id, ...m, headerVisible },
    };
  });

// ---------------------------------------------------------------- G-04/G-05/G-06

await run('G-search-1', '检索页：词法命中渲染 + activity_log 留痕', '检索页输入「石墨烯」',
  'scope=search；结果列表出现命中对象标题；activity_log 记录该词',
  async () => {
    await clickNav('检索');
    await wait(600);
    const kind = await page.evaluate(() => document.querySelector('[data-scope-kind]')?.getAttribute('data-scope-kind'));
    await page.evaluate(() => { const ta = Array.from(document.querySelectorAll('[data-scope-kind] textarea')).at(-1); ta?.focus(); });
    await page.keyboard.type('石墨烯', { delay: 20 });
    await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
    await wait(2200);
    const text = await page.evaluate(() => document.body.innerText);
    const logs = await jget('/api/repo/activity-logs');
    const searchLogs = (Array.isArray(logs.json) ? logs.json : []).filter((l: any) => l.kind === 'search');
    const hit = /石墨烯超导研究/.test(text);
    await shot('G-search-1');
    const problems: string[] = [];
    if (kind !== 'search') problems.push(`scope=${kind}`);
    if (!hit) problems.push('结果未出现「石墨烯超导研究」');
    if (searchLogs.length === 0) problems.push('activity_log 无 search 行');
    return { actual: problems.length === 0 ? `词法命中渲染 ok；activity_log search 行=${searchLogs.length}` : problems.join('；'), verdict: problems.length === 0 ? 'PASS' : 'FAIL', raw: { kind, hit, searchLogs: searchLogs.slice(-2) } };
  });

await run('G-history-1', '历史页渲染', '打开「历史」',
  '页面渲染 raw entries / 处理记录 / 时间线（非空）',
  async () => {
    await clickNav('历史');
    await wait(900);
    const text = await page.evaluate(() => document.body.innerText);
    const hasContent = text.length > 100;
    await shot('G-history-1');
    return { actual: hasContent ? `历史页渲染 ok（页面文本 ${text.length} 字）` : '历史页内容过短/为空', verdict: hasContent ? 'PASS' : 'FAIL', raw: { length: text.length, sample: text.slice(0, 150) } };
  });

await run('G-settings-1', '设置页：调试日志 / 偏好 / 每日结算 / 语义开关 / 8 条意图规则', '打开「设置」',
  '五个面板齐备；[data-intent-rule] 恰 8 条；切换一条规则后 reload 仍持久化',
  async () => {
    await clickNav('设置');
    await wait(1000);
    const text = await page.evaluate(() => document.body.innerText);
    const ruleCount = await page.evaluate(() => document.querySelectorAll('[data-intent-rule]').length);
    const before = await page.evaluate(() => Array.from(document.querySelectorAll('[data-intent-rule]')).map((el) => el.getAttribute('data-intent-rule-enabled')));
    await page.evaluate(() => document.querySelector('[data-intent-rule-toggle]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await wait(900);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea', { timeout: 30000 });
    await wait(1200);
    await clickNav('设置');
    await wait(900);
    const after = await page.evaluate(() => Array.from(document.querySelectorAll('[data-intent-rule]')).map((el) => el.getAttribute('data-intent-rule-enabled')));
    await shot('G-settings-1');
    const problems: string[] = [];
    for (const key of ['AI 调试日志', '偏好学习', '每日结算', '语义召回', '意图规则']) {
      if (!text.includes(key)) problems.push(`缺面板「${key}」`);
    }
    if (ruleCount < 8) problems.push(`规则条数=${ruleCount}（至少 8）`);
    if (JSON.stringify(before) === JSON.stringify(after)) problems.push('规则切换未持久化');
    return {
      actual: problems.length === 0
        ? `面板齐备（调试日志/偏好/每日结算/语义/规则）；${ruleCount} 条内置规则（ADR-006 后 8→10）；切换后重载持久化 ok`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { ruleCount, before, after },
    };
  });

// ---------------------------------------------------------------- G-07/G-08 toast + composer 恒定

await run('G-toast-1', 'Toast：分组模板行数 + 按钮齐备', '账单类型页「把所有未付账单标记为已付」',
  'toast 出现（含行分组或文本 + 操作按钮）；可见行数 ≤4 且超出显示「等 N 条」；含 拒绝/查看对象/反馈 按钮',
  async () => {
    // 先造 3 条未付账单，确保批量命令命中多对象（toast 分组模板行数才有意义）
    const stamp = Date.now().toString(36);
    for (let i = 0; i < 3; i += 1) {
      await jpost('/api/repo/objects', buildObject(SPEC_URNS.BILL, {
        title: `QA 批量账单${stamp}-${i}`, amount: 10 + i, currency: 'CNY', billing_cycle: 'monthly',
        due_at: '2027-01-15', status: 'unpaid', category: 'QA', account: '', auto_renew: false, reminder_at: null, notes: '',
      }, { tags: ['QA'] }));
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea', { timeout: 30000 });
    await wait(1500);
    await gotoTypeView('账单');
    await page.evaluate(() => { const ta = Array.from(document.querySelectorAll('[data-scope-kind] textarea')).at(-1); ta?.focus(); });
    await page.keyboard.type('把所有未付账单标记为已付', { delay: 10 });
    await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
    await wait(2500);
    const toastInfo = await page.evaluate(() => {
      const toasts = Array.from(document.querySelectorAll('[data-toast]'));
      return toasts.map((t) => ({
        id: t.getAttribute('data-toast'),
        kind: t.getAttribute('data-toast-kind'),
        text: t.innerText.slice(0, 300),
        lines: t.querySelectorAll('[data-toast-line]').length,
        buttons: Array.from(t.querySelectorAll('button')).map((b) => b.textContent.trim()),
      }));
    });
    await shot('G-toast-1');
    const problems: string[] = [];
    if (toastInfo.length === 0) problems.push('toast 未出现');
    const t = toastInfo[0];
    if (t && t.kind === 'error') problems.push(`toast 为 error：${t.text.slice(0, 120)}`);
    if (t && !t.buttons.some((b: string) => /拒绝|查看|反馈/.test(b))) problems.push(`toast 按钮=${JSON.stringify(t.buttons)}`);
    if (t && t.lines > 4) problems.push(`toast 行数 ${t.lines} 超模板上限 4`);
    return {
      actual: problems.length === 0
        ? `toast ok：kind=${t.kind} 行=${t.lines || '（单条文本）'} 按钮=${t.buttons.join('/')}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : (toastInfo.length ? 'WARN' : 'FAIL'),
      note: problems.length && toastInfo.length ? 'toast 出现但按钮/分组与模板不完全一致' : '',
      raw: { toastInfo },
    };
  });

await run('G-composer-1', '底部 composer 恒定：滚动数据区时几何不动', '账单类型页滚动列表后对比 composer 位置',
  '滚动前后 composer bounding box 完全一致（±2px）；composer 仍完整在视口内',
  async () => {
    await gotoTypeView('账单');
    const before = await layoutMetrics();
    await page.evaluate(() => {
      const scrollable = Array.from(document.querySelectorAll('*')).find((el) => el.scrollHeight > el.clientHeight + 40 && /overflow|scroll/i.test(getComputedStyle(el).overflowY));
      if (scrollable) scrollable.scrollTop = scrollable.scrollHeight;
      else window.scrollTo(0, document.body.scrollHeight);
    });
    await wait(700);
    const after = await layoutMetrics();
    const problems: string[] = [];
    if (!before.composer || !after.composer) problems.push('composer 未找到');
    else {
      const dx = Math.abs(before.composer.top - after.composer.top);
      if (dx > 2) problems.push(`composer 移动了 ${dx}px（top ${before.composer.top}→${after.composer.top}）`);
      if (after.composer.bottom > after.winHeight + 2) problems.push('滚动后 composer 超出视口');
    }
    await shot('G-composer-1');
    return {
      actual: problems.length === 0
        ? `composer top ${before.composer?.top}→${after.composer?.top}（几何不动）；bottom=${after.composer?.bottom}/${after.winHeight}`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { before, after },
    };
  });

// ---------------------------------------------------------------- G-08 拒绝撤销（浏览器实测）

await run('G-undo-1', 'Toast「拒绝」→ 整批撤销 → 数据恢复（浏览器实测）',
  '详情页「改金额为 321」→ toast 拒绝按钮 → 点击拒绝',
  '点击后金额恢复到改前值；toast 消失；30s 内撤销语义与 HTTP 快照回滚一致',
  async () => {
    await gotoTypeView('账单');
    const target = detailTargetId ? await getObject(detailTargetId) : null;
    const bill = target && !target.deleted_at ? target : (await (await fetch(`${BASE}/api/repo/objects?spec_urn=${encodeURIComponent(SPEC_URNS.BILL)}`)).json()).find((o: any) => !o.deleted_at);
    if (!bill) return { actual: '无可用账单', verdict: 'SKIP' };
    await openDetail(bill.payload?.title ?? '');
    const beforeAmount = Number((bill.payload as any).amount);
    await page.evaluate(() => { const ta = Array.from(document.querySelectorAll('[data-scope-kind] textarea')).at(-1); ta?.focus(); });
    await page.keyboard.type('改金额为 321', { delay: 10 });
    await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
    await wait(2000);
    let toastInfo = await page.evaluate(() => Array.from(document.querySelectorAll('[data-toast]')).map((t) => ({ text: t.innerText.slice(0, 200), buttons: Array.from(t.querySelectorAll('button')).map((b) => b.textContent.trim()) })));
    const rejectToast = toastInfo.find((t: any) => t.buttons.some((b: string) => b === '拒绝'));
    if (!rejectToast) {
      // 兜底：等一拍再抓
      await wait(1500);
      toastInfo = await page.evaluate(() => Array.from(document.querySelectorAll('[data-toast]')).map((t) => ({ text: t.innerText.slice(0, 200), buttons: Array.from(t.querySelectorAll('button')).map((b) => b.textContent.trim()) })));
    }
    const clicked = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('[data-toast] button')).find((b) => b.textContent.trim() === '拒绝');
      if (btn) { btn.click(); return true; }
      return false;
    });
    await wait(1800);
    const after = await getObject(bill.object_id);
    const toastAfter = await page.evaluate(() => Array.from(document.querySelectorAll('[data-toast]')).map((t) => t.innerText.slice(0, 120)));
    const restored = Number((after?.payload as any).amount) === beforeAmount;
    await shot('G-undo-1');
    const problems: string[] = [];
    if (!clicked) problems.push('未点到「拒绝」按钮');
    if (!restored) problems.push(`金额未恢复：${(after?.payload as any).amount}（改前 ${beforeAmount}）`);
    // 拒绝后原 toast 消失；允许出现一条「已撤销/已恢复」提示
    const leftover = toastAfter.filter((t: string) => !/撤销|恢复|拒绝/.test(t));
    if (leftover.length > 0) problems.push(`拒绝后仍有未撤销 toast：${leftover.join(' | ').slice(0, 120)}`);
    return {
      actual: problems.length === 0
        ? `改前=${beforeAmount} → toast 拒绝按钮存在 → 点击后恢复=${Number((after?.payload as any).amount)}；toast 清空`
        : `${problems.join('；')}｜toast=${JSON.stringify(toastInfo).slice(0, 200)}`,
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { beforeAmount, toastInfo, clicked, after: after?.payload, toastAfter },
    };
  });

// ---------------------------------------------------------------- G-09 到点提醒 toast

await run('G-reminder-1', '到点提醒：reminder_at 已到 → 启动/可见性触发 toast + ActivityLog + ack',
  'HTTP 造一条 reminder_at=2 分钟前的 todo → 刷新页面',
  '页面出现「提醒」toast；meta reminder_seen_v1 记录 + system ActivityLog；对象字段零改动',
  async () => {
    const now = new Date();
    const rem = new Date(now.getTime() - 120_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(rem.getHours())}:${pad(rem.getMinutes())}:00+08:00`;
    const todo = buildObject(SPEC_URNS.TODO, {
      title: `QA 浏览器提醒 ${Date.now().toString(36)}`, status: 'open', priority: 'normal',
      started_at: iso, due_at: iso, reminder_at: iso, completed_at: null, cancelled_at: null,
      recurrence: null, location: null, subtasks: [], notes: '',
    }, { tags: ['QA'] });
    await jpost('/api/repo/objects', todo);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('textarea', { timeout: 30000 });
    let toastText = '';
    for (let i = 0; i < 12; i += 1) {
      await wait(1000);
      toastText = await page.evaluate(() => Array.from(document.querySelectorAll('[data-toast]')).map((t) => t.innerText).join(' | '));
      if (toastText.includes('提醒')) break;
    }
    const meta = await jget('/api/repo/meta/reminder_seen_v1');
    const logs = await jget('/api/repo/activity-logs');
    const sysLog = (Array.isArray(logs.json) ? logs.json : []).find((l: any) => l.scope === 'due_reminder' && (l.text ?? '').includes(todo.payload.title as string));
    const after = await getObject(todo.object_id);
    const problems: string[] = [];
    if (!toastText.includes('提醒')) problems.push(`toast 未出现（${toastText.slice(0, 120)}）`);
    if (!(meta.json?.value as any)?.[todo.object_id]) problems.push('meta reminder_seen_v1 未记录');
    if (!sysLog) problems.push('system ActivityLog 未写');
    if ((after?.payload as any).reminder_at !== iso) problems.push('对象 reminder_at 被改写');
    await shot('G-reminder-1');
    return {
      actual: problems.length === 0
        ? `toast=「${toastText.slice(0, 120)}」；meta 记录=${!!(meta.json?.value as any)?.[todo.object_id]}；system 日志=「${String(sysLog?.text ?? '').slice(0, 60)}」`
        : problems.join('；'),
      verdict: problems.length === 0 ? 'PASS' : 'FAIL',
      raw: { toastText: toastText.slice(0, 300), meta: meta.json, sysLog },
    };
  });

writeFileSync(join(OUT, 'G.json'), JSON.stringify(results, null, 2));
writeSummary('G');
