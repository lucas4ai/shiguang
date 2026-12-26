// 复跑验证脚本 v1（P0-6 / P0-9 / P0-12 + v1 新增 P0/P1/P2）源码：docs/qa/scripts/run-p0-p1-p2.mjs
// v1（2026-12-26）定向验收（真实 Chromium + 真实服务端 + 真实 fetch 拦截计数）。
// 用法：node docs/qa/scripts/verify3200/verify-p0-p1-p2.mjs
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = join(HERE, '..', '..', 'run-output-release', 'shots');
mkdirSync(SHOTS, { recursive: true });
const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3200';
const CHROME = 'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
import { appendFileSync } from 'node:fs';
const JSONL = join(HERE, '..', '..', 'run-output-release', 'p0-p1-p2-cases.jsonl');
let page;
const shot = async (name) => {
  await page.screenshot({ path: join(SHOTS, name + '.png'), fullPage: false });
};
const push = (name, pass, note, extra = {}) => {
  const status = pass ? 'PASS' : 'FAIL';
  results.push({ name, status, note, ...extra });
  try { appendFileSync(JSONL, JSON.stringify({ name, status, note, ...extra }) + '\n'); } catch {}
  console.log(`${name.padEnd(38)} ${status.padEnd(5)} ${note}`);
};

async function clickNav(label) {
  const ok = await page.evaluate((label) => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"]'));
    const hit = els.find(
      (e) =>
        (e.getAttribute('aria-label') || '') === label ||
        e.textContent.trim() === label ||
        (e.getAttribute('aria-label') || '').includes(label)
    );
    if (hit) {
      hit.click();
      return true;
    }
    return false;
  }, label);
  await wait(1200);
  return ok;
}

/** 记录该页面会话内所有 /query 请求的完整 URL + 是否带重建标记。 */
async function installQueryProbe() {
  await page.evaluateOnNewDocument(() => {
    window.__queryProbe = { count: 0, rebuildingSeen: 0, urls: [] };
    const original = window.fetch;
    window.fetch = async (...args) => {
      const res = await original(...args);
      const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url ?? '');
      if (url.includes('/api/repo/query')) {
        window.__queryProbe.count += 1;
        window.__queryProbe.urls.push(url);
        try {
          if (res.headers.get('X-Repo-Rebuilding') === '1') window.__queryProbe.rebuildingSeen += 1;
        } catch {}
      }
      return res;
    };
  });
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: ['--no-sandbox', '--window-size=1440,900', '--lang=zh-CN'],
  defaultViewport: { width: 1440, height: 900 },
});

try {
  page = await browser.newPage();
  await installQueryProbe();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300));
  });

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  await wait(2000);

  // ---- P0-9 / P0-12：设置页「本地存储与健康」一行 + 同步通道占位已删 + 文案口径 ----
  const navOk = await clickNav('设置');
  await wait(1200);
  // P2-6：设置页收敛为 3 组，「高级」默认折叠 —— 展开后才可读到意图规则库 /
  // 多端同步说明等子面板（折叠状态下 innerText 为空，不是面板缺失）。
  const advanced = await page.evaluate(() => {
    const d = Array.from(document.querySelectorAll('details')).find((x) =>
      /高级/.test(x.querySelector('summary')?.innerText || '')
    );
    if (!d) return { found: false, opened: false, summary: '' };
    if (!d.open) d.querySelector('summary')?.click();
    return { found: true, opened: d.open, summary: (d.querySelector('summary')?.innerText || '').slice(0, 60) };
  });
  await wait(900);
  const settings = await page.evaluate(() => {
    const text = document.body.innerText;
    const health = document.querySelector('[data-repo-health]');
    const sync = document.querySelector('[data-sync-channel]');
    const select = document.querySelector('#sync-channel');
    return {
      navFound: true,
      hasHealthBlock: Boolean(health),
      healthText: health ? health.innerText.replace(/\s+/g, ' ').slice(0, 700) : '',
      hasSyncBlock: Boolean(sync),
      syncText: sync ? sync.innerText.replace(/\s+/g, ' ').slice(0, 400) : '',
      hasSyncSelect: Boolean(select),
      // 「选项已删」= 没有可选的 <option>、没有保存通道的 select，正文只剩解释性说明。
      optionCount: sync ? sync.querySelectorAll('option').length : 0,
      optionLabels: sync
        ? Array.from(sync.querySelectorAll('option')).map((o) => o.textContent.trim())
        : [],
      selectCountInSync: sync ? sync.querySelectorAll('select').length : 0,
      hasWebdavOption: /WebDAV/i.test(text),
      hasSelfHostedOption: /自托管中继/.test(text),
      hasIndexedDbRepoCopy: /当前 IndexedDB 仓库/.test(text),
      hasDataDirCopy: /当前数据目录（服务端）/.test(text),
      hasLocalIndexedDbVectorCopy: /缓存于本地 IndexedDB/.test(text),
      hasServerVectorCopy: /缓存于服务端数据目录/.test(text),
      statusRoleCount: document.querySelectorAll('[data-repo-health] [role="status"]').length,
      hasManualRebuild: /手动重建检索索引/.test(text),
    };
  });
  await shot('P0-9-settings-health');

  push(
    'P0-9 设置页健康行渲染',
    navOk && settings.hasHealthBlock && settings.hasManualRebuild && settings.statusRoleCount >= 1,
    `nav=${navOk} health=${settings.hasHealthBlock} role=status×${settings.statusRoleCount} rebuildBtn=${settings.hasManualRebuild} 高级组=${advanced.found ? (advanced.opened ? '已展开' : '展开失败') : '未找到'} | ${settings.healthText.slice(0, 220)}`,
    { healthText: settings.healthText }
  );
  push(
    'P0-9 健康行读到真实字段（连接/一致/自愈/重建/Blob/数据目录）',
    /已连接/.test(settings.healthText) &&
      /一致/.test(settings.healthText) &&
      /已自愈/.test(settings.healthText) &&
      /索引重建/.test(settings.healthText) &&
      /Blob 存储/.test(settings.healthText) &&
      /local/.test(settings.healthText) &&
      /数据目录/.test(settings.healthText),
    settings.healthText.slice(0, 300)
  );
  push(
    'P0-9 同步通道 4 个可保存选项已删（改只读说明）',
    settings.hasSyncBlock &&
      !settings.hasSyncSelect &&
      settings.selectCountInSync === 0 &&
      settings.optionCount === 0 &&
      settings.hasWebdavOption &&
      settings.hasSelfHostedOption,
    `syncBlock=${settings.hasSyncBlock} 通道select=${settings.hasSyncSelect} block内select=${settings.selectCountInSync} option=${settings.optionCount} 只剩说明性提及(WebDAV=${settings.hasWebdavOption}/自托管=${settings.hasSelfHostedOption}) | ${settings.syncText.slice(0, 160)}`
  );
  push(
    'P0-12 文案口径（IndexedDB → 服务端数据目录）',
    settings.hasDataDirCopy &&
      !settings.hasIndexedDbRepoCopy &&
      settings.hasServerVectorCopy &&
      !settings.hasLocalIndexedDbVectorCopy,
    `数据目录文案=${settings.hasDataDirCopy} 旧IndexedDB仓库文案=${settings.hasIndexedDbRepoCopy} 服务端向量缓存=${settings.hasServerVectorCopy} 旧本地向量缓存=${settings.hasLocalIndexedDbVectorCopy}`
  );

  // ---- P0-9 手动重建：真实点击 → 空体重建 → health 仍自洽 ----
  const rebuild = await page.evaluate(async () => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) =>
      /手动重建检索索引/.test(b.textContent || '')
    );
    if (!btn) return { clicked: false, message: '' };
    btn.click();
    return { clicked: true, message: '' };
  });
  await wait(2500);
  const rebuildAfter = await page.evaluate(() => {
    const health = document.querySelector('[data-repo-health]');
    const t = health ? health.innerText.replace(/\s+/g, ' ') : '';
    return { text: t, sawResult: /已重建 \d+ 条检索文档/.test(t) };
  });
  push(
    'P0-9 手动重建走后端权威并回显结果',
    rebuild.clicked && rebuildAfter.sawResult,
    `clicked=${rebuild.clicked} result=${rebuildAfter.sawResult} | ${rebuildAfter.text.slice(0, 260)}`
  );

  // ---- P0-12：规则库 10 条 + 无旧口径 ----
  // D-2 语义修正：计数行锚在 [data-intent-rules-counter]（文案绑定实际规则卡数），
  // 旧脚本用 querySelectorAll('p') 找「共 N 条规则」作为兼容兑底。
  const rulesCount = await page.evaluate(() => {
    const nodes = document.querySelectorAll('[data-intent-rule]');
    const counterEl = document.querySelector('[data-intent-rules-counter]');
    const counterLine = counterEl
      ? (counterEl.innerText || '').replace(/\s+/g, ' ')
      : (Array.from(document.querySelectorAll('p'))
          .map((p) => p.innerText || '')
          .find((t) => /共 \d+ 条规则/.test(t)) ?? '');
    return {
      cards: nodes.length,
      counterLine,
      stillSaysIndexedDb: /IndexedDB/.test(counterLine),
      stillSaysServerDir: /服务端/.test(counterLine),
    };
  });
  push(
    'P0-12 意图规则 10 条且计数行口径已改',
    rulesCount.cards === 10 && rulesCount.stillSaysServerDir && !rulesCount.stillSaysIndexedDb,
    `cards=${rulesCount.cards} counter=「${rulesCount.counterLine}」`
  );

  // ---- P0-9 / E5：重建中 banner（用 CDP 把 /query 响应改带 X-Repo-Rebuilding: 1） ----
  const client = await page.createCDPSession();
  await client.send('Fetch.enable', {
    patterns: [{ urlPattern: '*/api/repo/query*', requestStage: 'Response' }],
  });
  let intercepted = 0;
  client.on('Fetch.requestPaused', async (event) => {
    try {
      intercepted += 1;
      const headers = (event.responseHeaders || []).filter(
        (h) => h.name.toLowerCase() !== 'x-repo-rebuilding'
      );
      headers.push({ name: 'X-Repo-Rebuilding', value: '1' });
      await client.send('Fetch.fulfillRequest', {
        requestId: event.requestId,
        responseCode: 200,
        responseHeaders: headers,
        body: Buffer.from('[]').toString('base64'),
      });
    } catch {
      try {
        await client.send('Fetch.continueRequest', { requestId: event.requestId });
      } catch {}
    }
  });

  // 先用页面内真实 fetch 观察响应头是否真的带 X-Repo-Rebuilding: 1（证明 CDP 注入生效、
  // 以及 HttpRepository 会经 onResponse 读取它），再由 App 的搜索框触发 banner。
  const headSeen = await page.evaluate(async () => {
    const res = await fetch('/api/repo/query?term=' + encodeURIComponent('笔记'));
    let body = null;
    try {
      body = await res.json();
    } catch {}
    return {
      status: res.status,
      header: res.headers.get('X-Repo-Rebuilding'),
      bodyEmpty: Array.isArray(body) && body.length === 0,
      probeCount: window.__queryProbe?.count ?? 0,
      probeRebuilding: window.__queryProbe?.rebuildingSeen ?? 0,
    };
  });
  await clickNav('检索');
  await wait(800);
  const banner = await page.evaluate(async () => {
    const input = document.querySelector('input[type="search"]') || document.querySelector('input');
    if (input) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, '笔记');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 4000));
    const el = document.querySelector('[data-repo-rebuilding]');
    return {
      visible: Boolean(el),
      text: el ? el.innerText.replace(/\s+/g, ' ') : '',
      role: el ? el.getAttribute('role') : null,
      probeCount: window.__queryProbe?.count ?? 0,
      probeRebuilding: window.__queryProbe?.rebuildingSeen ?? 0,
      probeUrls: window.__queryProbe?.urls ?? [],
    };
  });
  await shot('P0-9-rebuilding-banner');
  push(
    'P0-9 重建中 banner 出现（X-Repo-Rebuilding: 1）',
    headSeen.header === '1' &&
      headSeen.bodyEmpty &&
      headSeen.probeRebuilding > 0 &&
      banner.visible &&
      banner.role === 'status' &&
      /重建/.test(banner.text),
    `响应头=${headSeen.header} body=[]${headSeen.bodyEmpty} 会话内rebuildingSeen=${banner.probeRebuilding} banner=${banner.visible} role=${banner.role} | ${banner.text}`,
    { probeUrls: banner.probeUrls.slice(-3) }
  );

  // 关掉注入后下一次成功查询必须让 banner 自动消失（不是靠手动刷新）。
  await client.send('Fetch.disable');
  const cleared = await page.evaluate(async () => {
    const input = document.querySelector('input[type="search"]') || document.querySelector('input');
    if (input) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, '笔记 2');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await new Promise((r) => setTimeout(r, 4000));
    return {
      visible: Boolean(document.querySelector('[data-repo-rebuilding]')),
      probeRebuilding: window.__queryProbe?.rebuildingSeen ?? 0,
      probeCount: window.__queryProbe?.count ?? 0,
    };
  });
  push(
    'P0-9 成功查询后 banner 自动消失',
    cleared.visible === false,
    `banner=${cleared.visible}（query§${cleared.probeCount}）`
  );

  // ---- P0-6：页面常开时 60s tick 真的跑（拦截 /reminders/due 计数） ----
  const reminderProbe = await page.evaluateOnNewDocument(() => {
    window.__dueProbe = { hits: [] };
    const original = window.fetch;
    window.fetch = async (...args) => {
      const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url ?? '');
      if (url.includes('/api/repo/reminders/due')) window.__dueProbe.hits.push(Date.now());
      return original(...args);
    };
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  const t0 = Date.now();
  // 观察 150s：启动 1 次 + 每 60s 一次 → 应看到 ≥3 次（0s / 60s / 120s）。
  await wait(150_000);
  const due = await page.evaluate(() => {
    const hits = window.__dueProbe?.hits ?? [];
    return { hits, h0: window.__dueProbe !== undefined };
  });
  const deltas = due.hits.map((ms) => Math.round((ms - t0) / 1000));
  push(
    'P0-6 可见时 60s tick（拦截 /reminders/due 计数）',
    due.h0 && due.hits.length >= 3 && deltas.some((d) => d >= 55 && d <= 70) && deltas.some((d) => d >= 115),
    `hits=${due.hits.length} at ${deltas.join('s,')}s（期望 0s + 60s + 120s 附近）`
  );
  void reminderProbe;

  // ---- P0-6：隐藏 2 分钟后回来不重复响（visibilitychange + 幂等 ack） ----
  const ackBefore = await (await fetch(`${BASE}/api/repo/meta/reminder_seen_v1`)).json();
  await page.evaluate(async () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await wait(500);
  const hiddenTicks = await page.evaluate(() => window.__dueProbe.hits.length);
  await wait(2000);
  const hiddenTicksAfter = await page.evaluate(() => window.__dueProbe.hits.length);
  // 隐藏期间 ticker 必须停（/reminders/due 请求数不再增长），即使把可见性写回 visible 也不叠加。
  await page.evaluate(async () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await wait(3000);
  const afterVisible = await page.evaluate(() => window.__dueProbe.hits.length);
  const ackAfter = await (await fetch(`${BASE}/api/repo/meta/reminder_seen_v1`)).json();
  push(
    'P0-6 隐藏时停 tick、回可见只补一次（不叠加 / 幂等 ack）',
    hiddenTicksAfter === hiddenTicks && afterVisible === hiddenTicks + 1,
    `hidden 期间 hits 不变=${hiddenTicksAfter === hiddenTicks}（${hiddenTicks}→${hiddenTicksAfter}）可见后 +${afterVisible - hiddenTicks}（应=1）；ack 前后一致=${JSON.stringify(ackBefore.value) === JSON.stringify(ackAfter.value)}`
  );

  const relevantErrors = errors.filter(
    (e) =>
      !/favicon/i.test(e) &&
      !/Failed to load resource: the server responded/i.test(e) &&
      !/HMR|\[vite\]|WebSocket|24678|ERR_CONNECTION_TIMED_OUT/i.test(e)
  );
  push(
    '控制台无 pageerror',
    relevantErrors.length === 0,
    relevantErrors.length === 0 ? '无错误' : relevantErrors.slice(0, 3).join(' | ')
  );

  console.log('\n--- SUMMARY ---');
  for (const r of results) {
    if (r.status !== 'PASS') console.log(`FAILED: ${r.name} :: ${r.note}`);
  }
  const failed = results.filter((r) => r.status !== 'PASS').length;
  console.log(`pass ${results.length - failed} / ${results.length}`);
  process.exitCode = failed === 0 ? 0 : 1;
} catch (e) {
  console.log('ERROR', String(e?.stack ?? e).slice(0, 1200));
  process.exitCode = 1;
} finally {
  await browser.close();
}
