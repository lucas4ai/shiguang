// 第3轮手机待办页布局精修 · 基线/验收探测（纯 DOM 文本，无截图）。
// 用法：MOBILE_E2E_BASE=http://127.0.0.1:3301 node docs/qa/run-output-verify/probe-ui3.mjs [390|1440]
import { createRequire } from 'node:module';
const require = createRequire('E:/Project/ORCA/workspace/shiguang/geoduck/package.json');
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const BASE = process.env.MOBILE_E2E_BASE || 'http://127.0.0.1:3301';
const width = Number(process.argv[2] || 390);
const height = width < 768 ? 844 : 900;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const page = await browser.newPage();
await page.setViewport({ width, height, isMobile: width < 768, hasTouch: width < 768 });
await page.evaluateOnNewDocument(() => {
  try {
    localStorage.clear();
    localStorage.setItem('shiguang_last_view', 'capture');
  } catch {}
});
await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('textarea', { timeout: 30000 });
await wait(1600);

if (width < 768) {
  await page.evaluate(() => document.querySelector('[data-mobile-tab="todo"]')?.click());
} else {
  await page.hover('aside');
  await wait(220);
  await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('aside [aria-label]')).filter(
      (el) => el.getClientRects().length > 0
    );
    const hit = els.find((el) => el.getAttribute('aria-label') === '待办');
    if (hit) (hit.closest('button') ?? hit).click();
  });
}
await wait(1000);

// 切到日历视图（周视图测量需要）
await page.evaluate(() => {
  const tabs = Array.from(document.querySelectorAll('[role="tab"]')).filter(
    (el) => el.getClientRects().length > 0
  );
  const hit = tabs.find((el) => (el.textContent || '').trim() === '日历');
  if (hit) hit.click();
});
await wait(900);

const data = await page.evaluate(
  (vh, vw) => {
  const isVisible = (el) => {
    if (!el || el.closest('[hidden]') || el.closest('[aria-hidden="true"]')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const visibleAll = (sel) => Array.from(document.querySelectorAll(sel)).filter(isVisible);
  const r = (el) => {
    const b = el.getBoundingClientRect();
    return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) };
  };
  const pane = visibleAll('.sg-view-pane')[0] || null;
  const scroller = pane
    ? Array.from(pane.querySelectorAll('*')).find((el) => {
        const s = getComputedStyle(el);
        return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
      })
    : null;
  const sc = scroller ? r(scroller) : null;

  const headers = visibleAll('[data-page-header]');
  const titleEls = visibleAll('[data-page-title]');
  const tabsRow = visibleAll('[data-list-tabs="row"]')[0] || null;
  const countLine = visibleAll('[data-count-line]')[0] || null;
  const weekView = visibleAll('[data-todo-week-view]')[0] || null;
  const tierTabs = visibleAll('[role="tablist"][aria-label="待办日历档位"]')[0] || null;
  const tools = visibleAll('[data-list-tools]')[0] || null;

  // 大标题「待办」出现位置（页面内容区）
  const titlePlaces = titleEls.map((el) => ({
    fs: parseFloat(getComputedStyle(el).fontSize),
    text: (el.textContent || '').trim(),
    top: Math.round(el.getBoundingClientRect().top),
    visible: true,
  }));
  // main 里「待办」独立文本节点（顶栏 header 在 main 外，不计）
  const main = visibleAll('main')[0] || null;
  const todosInMain = main ? (main.innerText.match(/待办/g) || []).length : 0;

  // 周视图天区段
  const sections = weekView
    ? Array.from(weekView.querySelectorAll(':scope > section')).map((sec) => {
        const rr = r(sec);
        const label = sec.getAttribute('aria-label') || '';
        const headEl = sec.querySelector('h3');
        const headRow = sec.querySelector('div');
        const headH = headRow ? Math.round(headRow.getBoundingClientRect().height) : 0;
        const headTop = headRow ? Math.round(headRow.getBoundingClientRect().top) : 0;
        return {
          label,
          top: rr.top,
          bottom: rr.bottom,
          h: rr.h,
          headH,
          headTop,
          hasEmptyCopy: Boolean(Array.from(sec.querySelectorAll('p')).find((p) => (p.textContent || '').includes('无待办'))),
          rows: Array.from(sec.querySelectorAll('[data-object-row]')).map((row) => Math.round(row.getBoundingClientRect().height)),
        };
      })
    : [];
  // 首屏可见天数：scroller 内容底 = composer 顶（视口内）
  const composer = visibleAll('[data-scope-kind] .sg-composer-shell').pop() || null;
  const contentBottom = composer ? Math.round(composer.getBoundingClientRect().top) : vh;
  const firstScreenDays = sections.filter((s) => s.top < contentBottom - 8).length;
  const fullyVisible = sections.filter((s) => s.bottom <= contentBottom + 1).length;

  return {
    viewport: `${vw}x${vh}`,
    scroller: sc,
    headers: headers.map((h) => ({ ...r(h), h2: h.querySelector('h2') ? (h.querySelector('h2').textContent || '').trim() : null })),
    titlePlaces,
    todosInMain,
    tabsRow: tabsRow ? { ...r(tabsRow), tabs: Array.from(tabsRow.querySelectorAll('[role="tab"]')).map((t) => (t.textContent || '').trim()) } : null,
    toolsTop: tools ? Math.round(tools.getBoundingClientRect().top) : null,
    toolsH: tools ? Math.round(tools.getBoundingClientRect().height) : null,
    countLine: countLine ? { ...r(countLine), display: getComputedStyle(countLine).display } : null,
    tierTabs: tierTabs ? { ...r(tierTabs), tabs: Array.from(tierTabs.querySelectorAll('[role="tab"]')).map((t) => (t.textContent || '').trim()) } : null,
    week: {
      present: Boolean(weekView),
      dayCount: sections.length,
      sections: sections.map((s) => ({ label: s.label, h: s.h, headH: s.headH, headTop: s.headTop, empty: s.hasEmptyCopy, rows: s.rows })),
      firstScreenDays,
      fullyVisible,
      contentBottom,
    },
  };
  },
  height,
  width
);

console.log(JSON.stringify(data, null, 1));
await browser.close();
