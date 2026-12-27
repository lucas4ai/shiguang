// 信息密度 v2 DOM 断言验证（零截图；1440×900 / 390×844）。
// 覆盖：页头→首条内容高度、非内容 chrome 垂直占比（手机 ≤20% / 桌面 ≤22%）、
// 首屏可见数据条数、说明文字归零/无重复、字号下限 11px、触摸命中区 ≥44（视觉可收紧）、
// 无横向溢出与 composer 底边不越界。
// 需先在 http://127.0.0.1:3300 启动服务（pnpm dev + 测试数据目录）。
import { createRequire } from 'node:module';
const require = createRequire('E:/Project/ORCA/workspace/shiguang/geoduck/package.json');
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const BASE = process.env.MOBILE_E2E_BASE || 'http://127.0.0.1:3300';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(scope, id, ok, detail) {
  results.push({ scope, id, verdict: ok ? 'PASS' : 'FAIL', detail });
  console.log(ok ? 'PASS' : 'FAIL', `[${scope}]`, id, '|', detail);
}

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});

const visibleFn = `
  const isVisible = (el) => {
    if (!el || el.closest('[hidden]') || el.closest('[aria-hidden="true"]')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const visibleAll = (sel) => Array.from(document.querySelectorAll(sel)).filter(isVisible);
`;

const FORBIDDEN_COPY = [
  '时间分组 / 优先级 / 三视图',
  '按本地日期统计',
  '建议先处理',
  '没有逾期',
  '共 0 条待办',
  '按周期折算一年',
  '稍后读 + 已回看',
  '读一遍再标记',
  '随手写、慢慢孵化',
  '可以拆成任务',
  '排队 + 执行中',
  '等待人工授权',
  '今天要赴约',
  '今天没有日程',
  '三组：数据（导出',
  '所有输入、AI 分流',
];

const LIST_PAGES = [
  'todo', 'event', 'bill', 'contact', 'note', 'media', 'idea', 'task', 'clip', 'objects',
];

async function openPage(width, height) {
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
  return page;
}

async function nav(page, width, id) {
  if (width < 768) {
    await page.evaluate(() => document.querySelector('[data-mobile-tab="more"]')?.click());
    await wait(250);
    await page.evaluate((target) => {
      document.querySelector(`[data-mobile-more] [data-more-item="${target}"]`)?.click();
    }, id);
  } else {
    await page.hover('aside');
    await wait(220);
    await page.evaluate((target) => {
      const labels = {
        todo: '待办', event: '日程', bill: '账单', contact: '联系人', note: '笔记',
        media: '视觉', idea: '灵感', task: '任务', clip: '剪藏', objects: '全部对象',
        search: '检索', history: '历史', settings: '设置',
      };
      const label = labels[target] ?? target;
      const els = Array.from(document.querySelectorAll('aside [aria-label]')).filter(
        (el) => el.getClientRects().length > 0
      );
      const hit = els.find((el) => el.getAttribute('aria-label') === label);
      if (!hit && target === 'objects') {
        // 对象子菜单收在「对象」父项下：先展开组，再等子项出现后点「全部对象」。
        const parent = els.find((el) => el.getAttribute('aria-label') === '对象');
        if (parent) (parent.closest('button') ?? parent).click();
      }
      if (hit) (hit.closest('button') ?? hit).click();
    }, id);
    if (id === 'objects') {
      await wait(350);
      await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('aside [aria-label="全部对象"]')).filter(
          (el) => el.getClientRects().length > 0
        );
        const hit = els[0];
        if (hit) (hit.closest('button') ?? hit).click();
      });
    }
  }
  await wait(900);
}

async function auditPage(page, viewport, width, height, id) {
  const data = await page.evaluate(
    (visibleSrc, forbiddenSrc, vpW, height) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll, isVisible } = new Function(`${visibleSrc}; return { visibleAll, isVisible };`)();
      const forbidden = new Function(`return ${forbiddenSrc};`)();
      const doc = document.documentElement;
      const body = document.body;
      const main = visibleAll('main')[0] || null;
      const shell = visibleAll('.sg-app-shell')[0] || null;
      const tabbar = visibleAll('[data-mobile-tabbar]')[0] || null;
      const composer = visibleAll('[data-scope-kind] .sg-composer-shell').pop() || null;
      const header = visibleAll('[data-page-header]')[0] || null;
      const chromeEls = visibleAll('[data-chrome]').filter((el) => main && main.contains(el));
      const rows = visibleAll('[data-object-row]');
      const firstRow = rows[0] || visibleAll('[data-empty-state], [data-home-digest-row], [data-search-result]')[0] || null;
      const firstRowTop = firstRow ? firstRow.getBoundingClientRect().top : null;

      // 非内容 chrome 垂直跨度（所有 chrome 元素的外接上下界，且必须位于首条内容之前）。
      const above = chromeEls.filter((el) => firstRowTop === null || el.getBoundingClientRect().top < firstRowTop);
      const chromeTop = above.length ? Math.min(...above.map((el) => el.getBoundingClientRect().top)) : null;
      const chromeBottom = above.length ? Math.max(...above.map((el) => el.getBoundingClientRect().bottom)) : null;
      const chromeH = chromeTop !== null && chromeBottom !== null ? Math.round(chromeBottom - chromeTop) : 0;

      const firstChromeTop = header
        ? header.getBoundingClientRect().top
        : chromeEls.length
          ? Math.min(...chromeEls.map((el) => el.getBoundingClientRect().top))
          : null;
      const headerToFirst = firstChromeTop !== null && firstRowTop !== null
        ? Math.round(firstRowTop - firstChromeTop)
        : null;

      const bottomLimit = Math.min(height, composer ? composer.getBoundingClientRect().top : height);
      const visibleRows = rows.filter((r) => {
        const b = r.getBoundingClientRect();
        return b.top >= 0 && b.top < bottomLimit - 20;
      }).length;

      const text = main ? (main.innerText || '') : '';
      const hits = forbidden.filter((s) => text.includes(s));
      const descNodes = main ? main.querySelectorAll('[data-page-desc]').length : 0;

      const fontNodes = [];
      if (main) {
        main.querySelectorAll('*').forEach((el) => {
          if (el.closest('[aria-hidden="true"]') || el.closest('[hidden]')) return;
          const hasText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0);
          if (!hasText) return;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const style = getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return;
          fontNodes.push({ fs: parseFloat(style.fontSize), text: (el.textContent || '').trim().slice(0, 20) });
        });
      }
      const minFont = fontNodes.length ? Math.min(...fontNodes.map((n) => n.fs)) : null;
      const maxFont = fontNodes.length ? Math.max(...fontNodes.map((n) => n.fs)) : null;
      const tinyText = fontNodes.filter((n) => n.fs < 10.9).slice(0, 4);

      const hit44 = (el) => {
        if (!el) return false;
        const b = el.getBoundingClientRect();
        const x = b.left + b.width / 2;
        const y = b.top + b.height / 2;
        return [-20, 20].every((dy) => {
          const hit = document.elementFromPoint(x, y + dy);
          return hit === el || el.contains(hit);
        });
      };
      const buttons = main ? Array.from(main.querySelectorAll('button')).filter(isVisible) : [];
      const badTouch = buttons
        .filter((b) => !b.classList.contains('sg-todo-check') && !b.classList.contains('sg-card-check'))
        .filter((b) => {
          const bRect = b.getBoundingClientRect();
          // 桌面是鼠标指针目标，按 WCAG 2.2 AA 下限 24×24；手机仍是 44 热区体系。
          if (vpW >= 768) return bRect.height < 24;
          const inComposer = Boolean(b.closest('.sg-composer-shell') || b.closest('.sg-composer-suggestions'));
          if (inComposer) return !hit44(b);
          return bRect.height < 43.5 && !hit44(b);
        })
        .map((b) => ({ text: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 16), h: Math.round(b.getBoundingClientRect().height) }));

      const chip = visibleAll('[data-composer-suggestions] button')[0];
      const composerBox = composer ? composer.getBoundingClientRect() : null;
      return {
        overflow: {
          doc: doc.scrollWidth > doc.clientWidth + 1 ? `${doc.scrollWidth}>${doc.clientWidth}` : 'none',
          body: body.scrollWidth > body.clientWidth + 1 ? `${body.scrollWidth}>${body.clientWidth}` : 'none',
          main: main && main.scrollWidth > main.clientWidth + 1 ? `${main.scrollWidth}>${main.clientWidth}` : 'none',
        },
        pageScroll: body.scrollHeight > height + 2 ? `${body.scrollHeight}>${height}` : 'none',
        chromeH,
        chromePct: Math.round((chromeH / height) * 1000) / 10,
        headerToFirst,
        visibleRows,
        totalRows: rows.length,
        rowHeights: rows.slice(0, 5).map((r) => Math.round(r.getBoundingClientRect().height)),
        forbiddenHits: hits,
        descNodes,
        minFont,
        maxFont,
        tinyText,
        badTouch: badTouch.slice(0, 5),
        chip: chip ? { h: Math.round(chip.getBoundingClientRect().height), hit44: hit44(chip) } : null,
        composerBottom: composerBox ? Math.round(composerBox.bottom) : null,
        tabbarTop: tabbar ? Math.round(tabbar.getBoundingClientRect().top) : null,
        titleFs: header?.querySelector('[data-page-title]')
          ? parseFloat(getComputedStyle(header.querySelector('[data-page-title]')).fontSize)
          : null,
      };
    },
    visibleFn,
    JSON.stringify(FORBIDDEN_COPY),
    width,
    height
  );

  const overflowOk = Object.values(data.overflow).every((v) => v === 'none');
  check(viewport, `${id} 无横向溢出`, overflowOk, JSON.stringify(data.overflow));
  check(viewport, `${id} 无整页滚动`, data.pageScroll === 'none', data.pageScroll);
  check(viewport, `${id} 无冗余说明文字`, data.forbiddenHits.length === 0 && data.descNodes === 0, JSON.stringify({ hits: data.forbiddenHits, descNodes: data.descNodes }));
  check(viewport, `${id} 字号 ≥11px 且 ≤20px`, data.minFont === null || (data.minFont >= 10.9 && data.maxFont <= 20.5), JSON.stringify({ minFont: data.minFont, maxFont: data.maxFont, tinyText: data.tinyText }));
  check(viewport, `${id} 触摸目标 / 热区达标`, data.badTouch.length === 0, JSON.stringify(data.badTouch));
  if (data.titleFs !== null) {
    const expected = width < 768 ? 18 : 20;
    check(viewport, `${id} 页头标题 ${expected}px`, Math.abs(data.titleFs - expected) <= 0.5, `${data.titleFs}px`);
  }
  if (data.chip) {
    // chips 热区 44 + 视觉 28-32 只对手机有意义；桌面鼠标指针目标只要求 ≥24
    // （桌面 chips 是 11px 小胶囊，h≈27，热区 44 断言不合理）。
    if (width < 768) {
      check(viewport, `${id} chips 视觉 28-32px / 热区 44`, data.chip.h >= 28 && data.chip.h <= 32 && data.chip.hit44, JSON.stringify(data.chip));
    } else {
      check(viewport, `${id} chips 桌面视觉 ≥24px`, data.chip.h >= 24, JSON.stringify(data.chip));
    }
  }
  if (LIST_PAGES.includes(id)) {
    const limit = width < 768 ? 20 : 22;
    check(
      viewport,
      `${id} 非内容 chrome 垂直占比 ≤${limit}%（实测 ${data.chromePct}% / ${data.chromeH}px）`,
      data.chromeH > 0 && data.chromePct <= limit,
      JSON.stringify({ chromeH: data.chromeH, chromePct: data.chromePct, headerToFirst: data.headerToFirst })
    );
  }
  if (data.composerBottom !== null && width < 768) {
    check(
      viewport,
      `${id} composer 在视口与底栏内`,
      data.composerBottom <= (data.tabbarTop ?? height) + 1,
      JSON.stringify({ composerBottom: data.composerBottom, tabbarTop: data.tabbarTop })
    );
  }
  return data;
}

const summary = {};
for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  const viewport = `${width}x${height}`;
  const page = await openPage(width, height);
  for (const id of [...LIST_PAGES, 'search', 'history', 'settings']) {
    // todo 也走 nav：之前 if (id !== 'todo') 跳过导致 last_view=capture 首页被当成 todo 页量（chromeH=0 / rows=0）。
    await nav(page, width, id);
    const data = await auditPage(page, viewport, width, height, id);
    summary[viewport] = summary[viewport] || {};
    summary[viewport][id] = {
      chromeH: data.chromeH,
      chromePct: data.chromePct,
      headerToFirst: data.headerToFirst,
      visibleRows: data.visibleRows,
      rowHeights: data.rowHeights,
    };
  }
  await page.close();
}

console.log('\nDENSITY_SUMMARY', JSON.stringify(summary, null, 1));
const counts = results.reduce((acc, r) => {
  acc[r.verdict] = (acc[r.verdict] || 0) + 1;
  return acc;
}, {});
console.log('SUMMARY', JSON.stringify(counts));
await browser.close();
process.exitCode = counts.FAIL ? 1 : 0;
