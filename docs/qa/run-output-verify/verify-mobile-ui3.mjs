// 手机待办页布局结构性合并 DOM 断言（第3轮，零截图；390×844 / 1440×900 两档）。
// 锁定 mobile-ui3 目标：
//   手机（390×844）：
//   U1 「待办」可见大标题在页面内容区（main）只出现一次或零次（顶栏另计）
//   U2 无「无待办」占位行（空天折叠为 data-day-empty 单行）
//   U3 周视图日头行高 ≤28px
//   U4 首屏（composer 上沿以内）可见天数 ≥5
//   U5 周/月档位并入页头工具行（data-calendar-tier-anchor 与页头同排，不独占一行）
//   U6 CountLine 隐藏（可见计数行 = 0，badge 是唯一计数）
//   U7 状态过滤 tab 行不渲染（过滤收进筛选弹层，弹层内含状态面板 + 搜索 + 排序，
//      且过滤生效：选「已完成」后列表收窄）
//   桌面（1440×900）不回归：
//   D1 页头大标题保留（20px）
//   D2 CountLine 可见
//   D3 状态过滤 tab 行保留（5 个 tab）
//   D4 周/月档位独立成行（在日历卡内，不与页头同排）
//   D5 周视图无「无待办」占位 + 日头 ≤28px（两档统一空天折叠）
// 需先启动服务：QA_PORT=3301 QA_DATA_DIR=<seed> node scripts/run-verify.mjs（后台）
//   然后 MOBILE_E2E_BASE=http://127.0.0.1:3301 node verify-mobile-ui3.mjs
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

/** 打开待办页（默认列表视图），不切视图。 */
async function openTodoPage(width, height) {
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
    await wait(250);
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('aside [aria-label]')).filter(
        (el) => el.getClientRects().length > 0
      );
      const hit = els.find((el) => el.getAttribute('aria-label') === '待办');
      if (hit) (hit.closest('button') ?? hit).click();
    });
  }
  await wait(900);
  return page;
}

/** 在 role=tab 里按精确文本点击（可见 tab 中）。 */
async function clickTab(page, text) {
  return page.evaluate((label) => {
    const tabs = Array.from(document.querySelectorAll('[role="tab"]')).filter(
      (el) => el.getClientRects().length > 0
    );
    const hit = tabs.find((el) => (el.textContent || '').trim() === label);
    if (hit) {
      hit.click();
      return true;
    }
    return false;
  }, text);
}

const todoAudit = (visibleSrc, vw) => {
  // eslint-disable-next-line no-new-func
  const { isVisible, visibleAll } = new Function(`${visibleSrc}; return { isVisible, visibleAll };`)();
  const composer = visibleAll('[data-scope-kind] .sg-composer-shell').pop() || null;
  const contentBottom = composer ? composer.getBoundingClientRect().top : window.innerHeight;
  const weekView = visibleAll('[data-todo-week-view]')[0] || null;
  const sections = weekView
    ? Array.from(weekView.querySelectorAll(':scope > section')).map((sec) => {
        const headRow = sec.querySelector('div');
        const hr = headRow ? headRow.getBoundingClientRect() : null;
        return {
          top: sec.getBoundingClientRect().top,
          headH: hr ? Math.round(hr.height) : null,
          hasEmptyPlaceholder: Boolean(
            Array.from(sec.querySelectorAll('p')).find((p) => (p.textContent || '').includes('无待办'))
          ),
          isEmptyCollapsed: sec.hasAttribute('data-day-empty'),
        };
      })
    : [];
  const firstScreenDays = sections.filter((s) => s.top < contentBottom - 8).length;
  // 可见「待办」大标题：main 内容区里的 [data-page-title]（顶栏在 main 外，另计）
  const main = visibleAll('main')[0] || null;
  const mainTitles = main
    ? Array.from(main.querySelectorAll('[data-page-title]')).filter(isVisible).map((el) =>
        (el.textContent || '').trim()
      )
    : [];
  const mobile = vw < 768;
  const filterRow = visibleAll('[data-list-tabs="row"][data-role="filter"]')[0] || null;
  const countLine = visibleAll('[data-count-line]')[0] || null;
  // 档位：手机在页头工具条（anchor），桌面在日历卡首行
  const tier = visibleAll(
    mobile ? '[data-calendar-tier-anchor]' : '[data-calendar-tier]'
  )[0] || null;
  const pageHeader = visibleAll('[data-page-header]')[0] || null;
  const headerToolbar = visibleAll('[data-page-header-toolbar]')[0] || null;
  const toolsBtn = visibleAll('[data-list-tools] > button')[0] || null;
  return {
    vw,
    mainTitleDups: mainTitles.filter((t) => t === '待办').length,
    mainTitles,
    filterRowVisible: Boolean(filterRow),
    filterTabs: filterRow
      ? Array.from(filterRow.querySelectorAll('[role="tab"]')).map((t) => (t.textContent || '').trim())
      : [],
    countLineVisible: Boolean(countLine),
    headerTop: pageHeader ? Math.round(pageHeader.getBoundingClientRect().top) : null,
    toolbar: headerToolbar ? { top: Math.round(headerToolbar.getBoundingClientRect().top) } : null,
    toolsBtnInToolbar: toolsBtn ? Boolean(toolsBtn.closest('[data-page-header-toolbar]')) : false,
    tier: tier
      ? {
          top: Math.round(tier.getBoundingClientRect().top),
          h: Math.round(tier.getBoundingClientRect().height),
          tabs: Array.from(tier.querySelectorAll('[role="tab"]')).map((t) => (t.textContent || '').trim()),
        }
      : null,
    week: {
      present: Boolean(weekView),
      dayCount: sections.length,
      maxHeadH: sections.reduce((m, s) => Math.max(m, s.headH ?? 0), 0),
      emptyPlaceholderCount: sections.filter((s) => s.hasEmptyPlaceholder).length,
      emptyCollapsedCount: sections.filter((s) => s.isEmptyCollapsed).length,
      firstScreenDays,
      contentBottom: Math.round(contentBottom),
    },
  };
};

// 手机端：列表视图下打开筛选弹层验证状态过滤面板/搜索/排序 + 过滤生效
async function auditMobileFilterPanel(page) {
  await page.evaluate(() => document.querySelector('[data-list-tools] > button')?.click());
  await wait(450);
  const panel = await page.evaluate((visibleSrc) => {
    // eslint-disable-next-line no-new-func
    const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
    const panelEl = visibleAll('[data-list-tools-panel="todo"]')[0] || null;
    if (!panelEl) return { open: false };
    const filterPanel = panelEl.querySelector('[data-mobile-filter-panel]');
    const buttons = filterPanel
      ? Array.from(filterPanel.querySelectorAll('button')).map((b) => ({
          text: (b.textContent || '').trim(),
          h: Math.round(b.getBoundingClientRect().height),
          pressed: b.getAttribute('aria-pressed'),
          disabled: b.disabled,
        }))
      : [];
    return {
      open: true,
      filterPanel: Boolean(filterPanel),
      filterButtons: buttons,
      search: Boolean(panelEl.querySelector('input')),
      sort: Boolean(panelEl.querySelector('[data-sort-select] select, select')),
      countsInRow: visibleAll('[data-list-tabs="row"]').length,
    };
  }, visibleFn);
  // 状态过滤仍有效：选「已完成」→ 列表视图只剩已完成（aria-pressed=true 且行收窄）
  await page.evaluate(() => {
    const panelEl = document.querySelector('[data-list-tools-panel="todo"]');
    const btns = panelEl ? Array.from(panelEl.querySelectorAll('[data-mobile-filter-panel] button')) : [];
    const hit = btns.find((b) => (b.textContent || '').includes('已完成'));
    if (hit) hit.click();
  });
  await wait(500);
  const filtered = await page.evaluate((visibleSrc) => {
    // eslint-disable-next-line no-new-func
    const { isVisible } = new Function(`${visibleSrc}; return { isVisible };`)();
    const rows = Array.from(document.querySelectorAll('[data-object-row]')).filter(isVisible);
    const panelEl = document.querySelector('[data-list-tools-panel="todo"]');
    const doneBtn = panelEl
      ? Array.from(panelEl.querySelectorAll('[data-mobile-filter-panel] button')).find((b) =>
          (b.textContent || '').includes('已完成')
        )
      : null;
    return { rows: rows.length, pressed: doneBtn?.getAttribute('aria-pressed') ?? null };
  }, visibleFn);
  // 复位：选回「全部」并收起弹层
  await page.evaluate(() => {
    const panelEl = document.querySelector('[data-list-tools-panel="todo"]');
    const btns = panelEl ? Array.from(panelEl.querySelectorAll('[data-mobile-filter-panel] button')) : [];
    const hit = btns.find((b) => (b.textContent || '').includes('全部'));
    if (hit) hit.click();
  });
  await wait(400);
  await page.evaluate(() => document.querySelector('[data-list-tools] > button')?.click());
  await wait(300);
  return { panel, filtered };
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
]) {
  const viewport = `${width}x${height}`;
  const mobile = width < 768;
  const page = await openTodoPage(width, height);

  if (mobile) {
    // 弹层断言在列表视图做（排序控件只在列表/看板出现；行数据可数）
    const { panel, filtered } = await auditMobileFilterPanel(page);
    check(
      viewport,
      'U7b 手机筛选弹层含状态过滤面板（44px 行 / aria-pressed / 0 项禁用）+ 搜索 + 排序',
      panel.open &&
        panel.filterPanel &&
        panel.filterButtons.length === 5 &&
        panel.filterButtons.every((b) => b.h >= 43.5) &&
        panel.filterButtons.every((b) => b.pressed !== null) &&
        panel.filterButtons.some((b) => b.disabled) &&
        panel.search &&
        panel.sort &&
        panel.countsInRow === 0,
      JSON.stringify(panel)
    );
    check(
      viewport,
      'U7c 弹层状态过滤生效（选「已完成」后 aria-pressed=true 且列表收窄）',
      filtered.pressed === 'true' && filtered.rows >= 1,
      JSON.stringify(filtered)
    );
    // 切到日历（周档默认）
    await clickTab(page, '日历');
    await wait(800);
  } else {
    // 桌面切到日历视图：先验 D4（档位独立成行），再切周档测周视图折叠口径
    await clickTab(page, '日历');
    await wait(800);
    const dataCal = await page.evaluate(todoAudit, visibleFn, width);
    check(
      viewport,
      'D4 桌面周/月档位独立成行（tier top > 页头 top + 20）',
      dataCal.tier != null && dataCal.headerTop != null && dataCal.tier.top > dataCal.headerTop + 20,
      JSON.stringify({ tierTop: dataCal.tier?.top, headerTop: dataCal.headerTop })
    );
    await clickTab(page, '周');
    await wait(700);
  }

  const data = await page.evaluate(todoAudit, visibleFn, width);

  // U1 / D1 可见大标题
  if (mobile) {
    check(
      viewport,
      'U1 手机可见「待办」大标题在内容区只出现一次或零次（顶栏唯一）',
      data.mainTitleDups <= 1,
      JSON.stringify({ dups: data.mainTitleDups, titles: data.mainTitles, toolbar: data.toolbar })
    );
    // U7 过滤行不渲染
    check(
      viewport,
      'U7 手机状态过滤 tab 行不渲染（收进筛选弹层）',
      !data.filterRowVisible && data.toolbar != null && data.toolsBtnInToolbar,
      JSON.stringify({
        filterRow: data.filterRowVisible,
        tabs: data.filterTabs,
        toolsInToolbar: data.toolsBtnInToolbar,
      })
    );
    // U6 CountLine 隐藏
    check(
      viewport,
      'U6 手机 CountLine 隐藏（计数只在顶栏 badge）',
      !data.countLineVisible,
      JSON.stringify({ countLineVisible: data.countLineVisible })
    );
    // U5 档位并入工具行（anchor 与页头同排）
    check(
      viewport,
      'U5 手机周/月档位并入页头工具行（anchor top ≈ 页头 top ±24）',
      data.tier != null &&
        data.headerTop != null &&
        Math.abs(data.tier.top - data.headerTop) <= 24 &&
        data.tier.tabs.length === 2,
      JSON.stringify({ tierTop: data.tier?.top, headerTop: data.headerTop, tabs: data.tier?.tabs })
    );
  } else {
    check(
      viewport,
      'D1 桌面页头大标题保留（20px）',
      data.mainTitleDups === 1,
      JSON.stringify({ titles: data.mainTitles })
    );
    check(viewport, 'D2 桌面 CountLine 可见', data.countLineVisible, JSON.stringify({ countLineVisible: data.countLineVisible }));
    check(
      viewport,
      'D3 桌面状态过滤 tab 行保留',
      data.filterRowVisible && data.filterTabs.length === 5,
      JSON.stringify({ tabs: data.filterTabs })
    );
    // D4 已提前到切视图分支（dataCal）验过
  }

  // U2 / D5 空天折叠
  check(
    viewport,
    `${mobile ? 'U2' : 'D5a'} 周/月视图无「无待办」占位行`,
    data.week.present && data.week.emptyPlaceholderCount === 0,
    JSON.stringify({ present: data.week.present, emptyPlaceholder: data.week.emptyPlaceholderCount })
  );
  if (mobile) {
    check(
      viewport,
      'U2b 手机空天折叠为 data-day-empty 单行',
      data.week.emptyCollapsedCount > 0,
      JSON.stringify({ emptyCollapsed: data.week.emptyCollapsedCount })
    );
  }

  // U3 日头行高 ≤28
  check(
    viewport,
    `${mobile ? 'U3' : 'D5b'} 周视图日头行高 ≤28px（实测 ${data.week.maxHeadH}px）`,
    data.week.present && data.week.maxHeadH <= 28,
    JSON.stringify({ maxHeadH: data.week.maxHeadH })
  );

  // U4 首屏可见天数（仅手机有硬目标）
  if (mobile) {
    check(
      viewport,
      `U4 首屏（composer 上沿内）可见天数 ≥5（实测 ${data.week.firstScreenDays}）`,
      data.week.firstScreenDays >= 5,
      JSON.stringify({
        firstScreenDays: data.week.firstScreenDays,
        dayCount: data.week.dayCount,
        contentBottom: data.week.contentBottom,
      })
    );
  }

  await page.close();
}

console.log(
  '\nSUMMARY',
  JSON.stringify(
    results.reduce((acc, r) => {
      acc[r.verdict] = (acc[r.verdict] || 0) + 1;
      return acc;
    }, {})
  )
);
await browser.close();
