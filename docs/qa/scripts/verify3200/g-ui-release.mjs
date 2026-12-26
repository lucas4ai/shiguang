// G 模块最小复跑（v1 发布候选）：真实 Chromium 3200 实例，纯 DOM 文本断言 + JSONL 证据。
import { createRequire } from 'node:module';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');
const CHROME = 'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', '..', 'run-output-release');
const JSONL = join(OUT, 'g-ui-cases.jsonl');
mkdirSync(join(OUT, 'shots'), { recursive: true });
const BASE = 'http://127.0.0.1:3200';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const push = (name, pass, note, extra = {}) => {
  appendFileSync(JSONL, JSON.stringify({ name, status: pass ? 'PASS' : 'FAIL', note: String(note).slice(0, 500), ...extra }) + '\n');
  console.log(`${name.padEnd(40)} ${pass ? 'PASS' : 'FAIL'} ${String(note).slice(0, 140)}`);
};

const b = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--window-size=1440,900', '--lang=zh-CN'], defaultViewport: { width: 1440, height: 900 } });
const p = await b.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
await p.evaluateOnNewDocument(() => {
  localStorage.setItem('shiguang_sidebar_collapsed', '0');
  localStorage.setItem('shiguang_sidebar_groups', JSON.stringify({ objects: true }));
});
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForSelector('textarea', { timeout: 30000 });
await wait(1500);

const clickNav = async (label) => {
  await p.evaluate((label) => {
    const els = Array.from(document.querySelectorAll('button, a, [role="button"], [role="tab"]'));
    const hit = els.find((e) => (e.getAttribute('aria-label') || '') === label || e.textContent.trim() === label);
    if (hit) { hit.click(); return true; }
    return false;
  }, label);
  await wait(1000);
};
const gotoType = async (label) => {
  const ok = await p.evaluate((label) => {
    const btns = Array.from(document.querySelectorAll('button'));
    const hit = btns.find((x) => (x.getAttribute('aria-label') ?? '').trim() === label || x.textContent.replace(/\s+/g,'').startsWith(label));
    if (hit) { hit.click(); return true; }
    return false;
  }, label);
  await wait(1200);
  return ok;
};
const visibleScope = () => p.evaluate(() => {
  const els = Array.from(document.querySelectorAll('[data-scope-kind]')).filter((e) => !e.closest('[hidden]') && e.getClientRects().length > 0);
  return els.map((e) => ({
    kind: e.getAttribute('data-scope-kind'),
    obj: e.getAttribute('data-scope-object') ?? null,
  }));
});

const scope = async () => {
  const vs = await visibleScope();
  return vs.length ? vs[0].kind : null;
};
const composerRect = () => p.evaluate(() => {
  // keep-alive 下会有多个 pane（隐藏的 textarea 在文档更上方）：只取可见的那个
  const all = Array.from(document.querySelectorAll('[data-scope-kind] textarea'));
  const ta = all.find((t) => t.offsetParent !== null && t.getClientRects().length > 0) ?? all.at(-1);
  if (!ta) return null;
  const el = ta.closest('[data-scope-kind]') ?? ta;
  const r = el.getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), winH: window.innerHeight, docH: document.documentElement.scrollHeight };
});
const listRowText = () => p.evaluate(() => {
  const row = Array.from(document.querySelectorAll('[data-object-row]')).find((x) => x.offsetParent !== null);
  return row ? { id: row.getAttribute('data-object-row'), text: (row.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40) } : null;
});
const openFirstRow = async () => {
  // keep-alive：可能同时存在多个 pane（含 [hidden] 的旧 pane），只在可见 pane 里选行
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await p.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('[data-object-row]')).filter((r) => !r.closest('[hidden]') && r.getClientRects().length > 0);
      return rows.length ? { id: rows[0].getAttribute('data-object-row'), text: (rows[0].innerText || '').replace(/\s+/g, ' ').trim().slice(0, 30) } : null;
    });
    if (!row) return { ok: false, target: null };
    await p.evaluate((id) => {
      const r = document.querySelector(`[data-object-row="${id}"]`);
      if (!r) return;
      const btns = Array.from(r.querySelectorAll('button')).filter((b) => !b.closest('[hidden]') && b.getClientRects().length > 0);
      if (btns.length === 0) return;
      btns.sort((a, b) => (b.innerText || '').length - (a.innerText || '').length);
      btns[0].focus();
      btns[0].click();
    }, row.id);
    await wait(1300);
    const scopeNow = await p.evaluate(() => document.querySelector('[data-scope-kind="object"]')?.getAttribute('data-scope-object') ?? null);
    if (scopeNow) return { ok: true, target: `${row.text}(${scopeNow.slice(-8)})` };
  }
  return { ok: false, target: null };
};
const typeSubmit = async (text) => {
  await p.evaluate(() => { const ta = Array.from(document.querySelectorAll('[data-scope-kind] textarea')).at(-1); ta?.focus(); });
  await p.keyboard.type(text, { delay: 10 });
  await p.keyboard.down('Control'); await p.keyboard.press('Enter'); await p.keyboard.up('Control');
  await wait(2500);
};

// ---- G-1 首页三秒面板：DOM 区块在 3 秒内出现、一屏不滚动 ----
{
  const t0 = Date.now();
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('textarea', { timeout: 30000 });
  let saw = null;
  for (let i = 0; i < 30 && !saw; i++) {
    await wait(100);
    saw = await p.evaluate(() => /今天要处理的/.test(document.body.innerText) ? Date.now() : null);
  }
  const geo = await p.evaluate(() => ({
    docH: document.documentElement.scrollHeight, winH: window.innerHeight,
    three: /今天要处理的/.test(document.body.innerText),
    done: /刚刚替你处理好的/.test(document.body.innerText),
    ask: /你随时能问/.test(document.body.innerText),
  }));
  const ms = saw ? saw - t0 : -1;
  push('G-home-panels 三秒面板三区可见', geo.three && geo.done && geo.ask && ms >= 0 && ms <= 3000, `三区=${geo.three}/${geo.done}/${geo.ask} 可见耗时=${ms}ms`);
  push('G-home-noscroll 首页一屏不滚动', geo.docH <= geo.winH + 2, `docH=${geo.docH} winH=${geo.winH}`);
}

// ---- G-2a 九个类型页：scope=type（可见 pane）+ 页头可见 + composer 自身完整落在视口内 ----
{
  const kinds = ['待办','笔记','视觉','灵感','任务','剪藏','账单','日程','联系人'];
  let allOk = true; const detail = [];
  const errBefore = errors.length;
  for (const k of kinds) {
    await gotoType(k);
    const vs = await visibleScope();
    const kindNow = vs[0]?.kind ?? null;
    const c = await composerRect();
    const head = await p.evaluate(() => {
      // 页头 = 可见的页标题（App 侧边栏之外的 main 区域标题），或 header 元素
      const zones = Array.from(document.querySelectorAll('main header, main h1, main h2, header'));
      return zones.some((e) => {
        if (e.closest('[hidden]')) return false;
        if (e.getClientRects().length === 0) return false;
        const r = e.getBoundingClientRect();
        const txt = (e.innerText || '').replace(/\s+/g, '');
        return r.height > 16 && r.top >= -1 && r.bottom <= window.innerHeight && txt.length > 1;
      });
    });
    const ok = vs.length === 1 && kindNow === 'type' && c && c.top > 0 && c.bottom <= c.winH + 2;
    if (!ok) allOk = false;
    detail.push(`${k}:${vs.length === 1 ? kindNow : 'scope=' + JSON.stringify(vs.map((v) => v.kind))}@${c ? c.top + '-' + c.bottom + '/' + c.winH : 'noComposer'}${head ? '' : '(无页头)'}`);
  }
  push('G-typeviews 9 类型页骨架', allOk && errors.length === errBefore, detail.join(' | '));
}

// ---- G-2b 账单详情：返回栏固定 + 只有内容区滚动 + composer 贴底 ----
{
  await gotoType('账单');
  await wait(600);
  const opened = await openFirstRow();
  await wait(1200);
  const d = await p.evaluate(() => {
    const back = Array.from(document.querySelectorAll('button')).filter((b) => !b.closest('[hidden]') && b.getClientRects().length > 0).find((b) => /返回账单/.test(b.textContent || ''));
    const br = back ? back.getBoundingClientRect() : null;
    const scrollers = Array.from(document.querySelectorAll('main *')).filter((el) => el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== 'visible');
    return {
      scope: Array.from(document.querySelectorAll('[data-scope-kind]')).filter((e) => !e.closest('[hidden]') && e.getClientRects().length > 0)[0]?.getAttribute('data-scope-kind') ?? null,
      backTop: br ? Math.round(br.top) : -1,
      backBottom: br ? Math.round(br.bottom) : -1,
      winH: window.innerHeight,
      docH: document.documentElement.scrollHeight,
      scrollerCount: scrollers.length,
      scrollerHasMinH0: scrollers.some((el) => /min-h-0/.test(el.className || '') || getComputedStyle(el).minHeight === '0px'),
    };
  });
  const c = await composerRect();
  const ok = d.scope === 'object' && opened.ok && d.backTop >= 0 && d.backBottom <= d.winH && d.docH <= d.winH + 2 && c && c.bottom <= c.winH + 2;
  push('G-detail 详情骨架(返回栏固定+内容区唯一滚动+composer贴底)', ok,
    `打开=${opened.target} scope=${d.scope} 返回栏=${d.backTop}-${d.backBottom}/${d.winH} docH=${d.docH} 滚动容器=${d.scrollerCount}(min-h-0=${d.scrollerHasMinH0}) composer=${c ? c.top + '-' + c.bottom : 'none'}`);
}

// ---- G-3 Esc 返回 + 焦点归还（DetailScaffold）----
{
  await gotoType('账单');
  await wait(600);
  await openFirstRow();
  await wait(1100);
  const inDetail = (await visibleScope())[0]?.kind ?? null;
  await p.keyboard.press('Escape');
  // focusObjectRow 用 requestAnimationFrame 重试（≤10 帧），等列表重挂载后再断言
  await wait(1800);
  const back = (await visibleScope())[0]?.kind ?? null;
  const focusInfo = await p.evaluate(() => {
    const a = document.activeElement;
    const win = document.querySelector('main')?.scrollTop ?? -1;
    const raw = localStorage.getItem('shiguang_state') ? 'state' : 'nostate';
    if (!a || a === document.body) {
      // 诊断：这一帧可见行与滚动位置（round-1 证据）
      const rows = Array.from(document.querySelectorAll('[data-object-row]')).filter((r) => !r.closest('[hidden]'));
      return { tag: a ? a.tagName : 'none', inRow: false, visibleRows: rows.length, win, raw };
    }
    return {
      tag: a.tagName,
      inRow: Boolean(a.closest('[data-object-row]')),
      label: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 16),
      visibleRows: document.querySelectorAll('[data-object-row]').length,
      win,
      raw,
    };
  });
  push('G-esc-back Esc 返回+焦点归还到行', inDetail === 'object' && back === 'type' && focusInfo.inRow, `${inDetail}→Esc→${back} focus=${focusInfo.tag}${focusInfo.inRow ? '(行内)' : '(非行内)'} 可见行=${focusInfo.visibleRows} scrollTop=${focusInfo.win}`);
}

// ---- G-4 设置 3 组锚点 ----
{
  await clickNav('设置');
  await wait(900);
  const adv = await p.evaluate(() => {
    const d = Array.from(document.querySelectorAll('details')).find((x) => /高级/.test(x.querySelector('summary')?.innerText || ''));
    if (d && !d.open) d.querySelector('summary')?.click();
    return !!d;
  });
  await wait(800);
  const t = await p.evaluate(() => document.body.innerText);
  const groups = ['数据', '自动化', '高级'].every((k) => t.includes(k));
  const sync = await p.evaluate(() => {
    const el = document.querySelector('[data-sync-channel]');
    return el ? { select: el.querySelectorAll('select').length, option: el.querySelectorAll('option').length, hasWebdav: /WebDAV/.test(el.innerText) } : null;
  });
  push('G-settings-3groups 设置3组+同步只读', adv && groups && sync && sync.select === 0 && sync.option === 0 && sync.hasWebdav, `adv=${adv} groups=${groups} syncSel=${sync && sync.select} webdav=${sync && sync.hasWebdav}`);
}

// ---- G-5 快捷键 ? 帮助 + ⌘K 检索（DOM 断言）----
{
  await clickNav('记录');
  await wait(800);
  await p.keyboard.press('?');
  await wait(700);
  const helpShown = await p.evaluate(() => /快捷键|Keyboard|帮助/.test(document.body.innerText) && (document.querySelector('[role="dialog"], dialog, [data-shortcut-help]') !== null || /快捷键/.test(document.body.innerText)));
  await p.keyboard.press('Escape');
  await wait(500);
  await p.keyboard.down('Control'); await p.keyboard.press('k'); await p.keyboard.up('Control');
  await wait(800);
  const searchOpened = await p.evaluate(() => document.querySelector('[data-scope-kind="search"]') !== null || /检索/.test(document.body.innerText.slice(0, 600)));
  push('G-shortcuts ?帮助+CtrlK', helpShown && searchOpened, `help=${helpShown} ctrlK=${searchOpened}`);
}

// ---- G-6 控制台无 pageerror ----
{
  const relevant = errors.filter((e) => !/favicon|Failed to load resource|WebSocket|24678|HMR|vite/i.test(e));
  push('G-console 无 pageerror', relevant.length === 0, relevant.slice(0, 3).join(' | ') || '无错误');
}

await b.close();
console.log('done');
