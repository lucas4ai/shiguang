// 第二轮手机端 UI 打磨 DOM 断言验证（零截图）。
// 覆盖：375×667 / 390×844 两档（排版密度 / 无横向溢出 / 空态不被 composer 遮挡 /
// 原生「更多」页 / 键盘 844→544 不变形 / 手机短占位 / 「+」附件菜单），
// 以及 768×1024 / 1440×900 桌面无回归（侧栏 64→216 零位移、桌面 composer 与按钮不变）。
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

const FAKE_VV = () => {
  const listeners = { resize: [], scroll: [] };
  const state = { height: null, offsetTop: 0 };
  const real = window.visualViewport;
  const fake = {
    get width() {
      return window.innerWidth;
    },
    get height() {
      return state.height == null ? (real ? real.height : window.innerHeight) : state.height;
    },
    get offsetTop() {
      return state.offsetTop;
    },
    get offsetLeft() {
      return 0;
    },
    get pageTop() {
      return 0;
    },
    get pageLeft() {
      return 0;
    },
    get scale() {
      return 1;
    },
    addEventListener(type, cb) {
      if (listeners[type]) listeners[type].push(cb);
    },
    removeEventListener(type, cb) {
      const arr = listeners[type];
      if (!arr) return;
      const i = arr.indexOf(cb);
      if (i >= 0) arr.splice(i, 1);
    },
  };
  Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
  window.__kb = {
    set(height, offsetTop = 0) {
      state.height = height;
      state.offsetTop = offsetTop;
      for (const cb of [...listeners.resize]) {
        try {
          cb(new Event('resize'));
        } catch {}
      }
      for (const cb of [...listeners.scroll]) {
        try {
          cb(new Event('scroll'));
        } catch {}
      }
    },
  };
};

async function openPage(width, height, options = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, isMobile: width < 768, hasTouch: width < 768 });
  if (width < 768) {
    await page.setUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    );
  }
  await page.evaluateOnNewDocument(FAKE_VV);
  await page.evaluateOnNewDocument((lastView) => {
    try {
      localStorage.clear();
      localStorage.setItem('shiguang_last_view', lastView);
    } catch {}
  }, options.lastView ?? 'capture');
  if (options.emptyObjects) {
    await page.setRequestInterception(true);
    page.on('request', (req) => {
      try {
        const url = new URL(req.url());
        if (req.method() === 'GET' && url.pathname === '/api/repo/objects') {
          return req.respond({ status: 200, contentType: 'application/json', body: '[]' });
        }
      } catch {}
      req.continue();
    });
  }
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  await wait(options.emptyObjects ? 1800 : 1500);
  return page;
}

const visibleFn = `
  const isVisible = (el) => {
    if (!el) return false;
    if (el.closest('[hidden]')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  };
  const visibleAll = (sel) => Array.from(document.querySelectorAll(sel)).filter(isVisible);
`;

const MOBILE_TAB_IDS = { capture: 'capture', todo: 'todo', event: 'event' };

async function navMobile(page, id) {
  if (MOBILE_TAB_IDS[id]) {
    await page.evaluate((tabId) => document.querySelector(`[data-mobile-tab="${tabId}"]`)?.click(), id);
    await wait(750);
    return;
  }
  await page.evaluate(() => document.querySelector('[data-mobile-tab="more"]')?.click());
  await wait(250);
  await page.evaluate((itemId) => {
    const page = document.querySelector('[data-mobile-more]');
    page?.querySelector(`[data-more-item="${itemId}"]`)?.click();
  }, id);
  await wait(900);
}

async function auditMobilePage(page, viewport, id) {
  const data = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const doc = document.documentElement;
      const body = document.body;
      const main = visibleAll('main')[0] || null;
      const header = visibleAll('[data-page-header]')[0] || null;
      const pageTitle = header?.querySelector('[data-page-title]') || visibleAll('[data-page-title]')[0] || null;
      const pageDesc = header?.querySelector('[data-page-desc]') || null;
      const meta = header?.querySelector('[data-page-meta]') || null;
      const cta = header?.querySelector('.sg-page-cta') || null;
      const ctaLabel = cta?.querySelector('.sg-page-cta-label') || null;
      const strip = visibleAll('[data-header-strip]')[0] || null;
      // 可见文本节点最大字号（排除 aria-hidden 装饰）
      const textNodes = [];
      if (main) {
        main.querySelectorAll('*').forEach((el) => {
          if (el.closest('[aria-hidden="true"]')) return;
          if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length > 0)) return;
          const rect = el.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const style = getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return;
          textNodes.push({
            tag: el.tagName,
            fs: parseFloat(style.fontSize),
            text: (el.textContent || '').trim().slice(0, 24),
          });
        });
      }
      const tooBig = textNodes.filter((n) => n.fs > 20);
      const maxFont = textNodes.length ? Math.max(...textNodes.map((n) => n.fs)) : 0;

      // 手机端所有可见 main 按钮触摸目标 ≥ 44（几何排除紧凑复选框）
      // 信息密度 v2：composer chips / 工具栏图标视觉 32px，靠伪元素扩展 44px 热区（单独断言）
      const smallButtons = visibleAll('main button')
        .filter((b) => !b.closest('.sg-composer-suggestions') && !b.closest('.sg-reveal-toolbar'))
        .filter((b) => !b.classList.contains('sg-todo-check') && !b.classList.contains('sg-card-check'))
        .filter((b) => b.getBoundingClientRect().height < 44 - 0.5)
        .map((b) => ({ text: (b.textContent || '').trim().slice(0, 12), h: Math.round(b.getBoundingClientRect().height) }));

      // 固定骨架类型页的滚动内容区与 composer
      const scopeWrap = visibleAll('[data-scope-kind]').pop() || null;
      const tabbar = visibleAll('[data-mobile-tabbar]')[0] || null;
      let scroller = null;
      const pane = visibleAll('.sg-view-pane')[0] || null;
      if (pane) {
        const c = Array.from(pane.querySelectorAll('*')).find((el) => {
          const s = getComputedStyle(el);
          return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
        });
        if (c) {
          const r = c.getBoundingClientRect();
          scroller = {
            h: Math.round(r.height),
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            sh: c.scrollHeight,
            ch: c.clientHeight,
            oy: getComputedStyle(c).overflowY,
          };
        }
      }
      const rows = visibleAll('[data-object-row]');
      let visibleRows = 0;
      if (scroller) {
        visibleRows = rows.filter((r) => {
          const b = r.getBoundingClientRect();
          return b.top >= scroller.top - 1 && b.bottom <= scroller.bottom + 1;
        }).length;
      }
      const rowHeights = rows.map((r) => Math.round(r.getBoundingClientRect().height));
      return {
        overflow: {
          doc: doc.scrollWidth > doc.clientWidth + 1 ? `${doc.scrollWidth}>${doc.clientWidth}` : 'none',
          body: body.scrollWidth > body.clientWidth + 1 ? `${body.scrollWidth}>${body.clientWidth}` : 'none',
          main: main && main.scrollWidth > main.clientWidth + 1 ? `${main.scrollWidth}>${main.clientWidth}` : 'none',
        },
        header: header
          ? {
              h: Math.round(header.getBoundingClientRect().height),
              titleFs: pageTitle ? parseFloat(getComputedStyle(pageTitle).fontSize) : null,
              titleH: pageTitle ? Math.round(pageTitle.getBoundingClientRect().height) : null,
              descDisplay: pageDesc ? getComputedStyle(pageDesc).display : 'absent',
              metaFs: meta ? parseFloat(getComputedStyle(meta).fontSize) : null,
              cta: cta
                ? {
                    w: Math.round(cta.getBoundingClientRect().width),
                    h: Math.round(cta.getBoundingClientRect().height),
                    labelDisplay: ctaLabel ? getComputedStyle(ctaLabel).display : 'absent',
                    aria: cta.getAttribute('aria-label'),
                  }
                : null,
            }
          : null,
        strip: strip ? { h: Math.round(strip.getBoundingClientRect().height) } : null,
        maxFont,
        tooBig,
        smallButtons,
        scroller,
        scope: scopeWrap
          ? {
              top: Math.round(scopeWrap.getBoundingClientRect().top),
              bottom: Math.round(scopeWrap.getBoundingClientRect().bottom),
            }
          : null,
        tabbar: tabbar ? { top: Math.round(tabbar.getBoundingClientRect().top), bottom: Math.round(tabbar.getBoundingClientRect().bottom) } : null,
        rows: rows.length,
        visibleRows,
        rowHeights,
        hasMoreDrawer: Boolean(document.querySelector('[data-mobile-drawer]')),
        hasBurger: visibleAll('button[aria-label="打开导航菜单"]').length > 0,
      };
    },
    visibleFn
  );

  const overflowOk = data.overflow.doc === 'none' && data.overflow.body === 'none' && data.overflow.main === 'none';
  check(viewport, `${id} 无横向溢出`, overflowOk, JSON.stringify(data.overflow));
  check(
    viewport,
    `${id} 正文无 >20px 文本节点`,
    data.tooBig.length === 0 && data.maxFont <= 20.5,
    JSON.stringify({ maxFont: data.maxFont, tooBig: data.tooBig.slice(0, 3) })
  );
  if (data.header) {
    const ctaOk =
      !data.header.cta ||
      (data.header.cta.w <= 60 &&
        data.header.cta.w >= 44 &&
        data.header.cta.h >= 44 &&
        data.header.cta.h <= 56 &&
        data.header.cta.labelDisplay === 'none' &&
        Boolean(data.header.cta.aria));
    // 手机端单工具条页头（mobile-ui3 双页头合并）：无可见大标题（顶栏唯一），
    // titleFs=null 是该模式的合法形态；桌面页头仍按第二轮 17-20.5px 口径。
    const toolbarMode = data.header.titleFs === null;
    check(
      viewport,
      `${id} 页头紧凑（≤56 高 / 标题 ≤20px / 描述隐藏 / meta 11-12px / CTA 44 图标）`,
      data.header.h <= 56 &&
        (toolbarMode || (data.header.titleFs <= 20.5 && data.header.titleFs >= 17)) &&
        (data.header.descDisplay === 'none' || data.header.descDisplay === 'absent') &&
        (data.header.metaFs == null || (data.header.metaFs >= 10.5 && data.header.metaFs <= 12.5)) &&
        ctaOk,
      JSON.stringify(data.header)
    );
  }
  if (data.strip) {
    check(viewport, `${id} 摘要槽手机单行紧凑（≤60px）`, data.strip.h <= 60, JSON.stringify(data.strip));
  }
  check(
    viewport,
    `${id} 可见按钮触摸目标 ≥44`,
    data.smallButtons.length === 0,
    JSON.stringify(data.smallButtons.slice(0, 5))
  );
  if (data.scroller && data.scope) {
    check(
      viewport,
      `${id} 内容区滚动容器与 composer 不重叠`,
      data.scroller.oy === 'auto' && data.scroller.bottom <= data.scope.top + 1 && data.scope.bottom <= (data.tabbar?.top ?? 9999) + 1,
      JSON.stringify({ scroller: data.scroller, scope: data.scope, tabbar: data.tabbar })
    );
  }
  if (id === 'event') {
    const minRows = viewport === '390x844' ? 3 : 1;
    check(
      viewport,
      `event 首屏可见完整条目 ≥${minRows}（密度提升）`,
      data.visibleRows >= minRows && data.rowHeights.every((h) => h >= 56),
      JSON.stringify({ visibleRows: data.visibleRows, rows: data.rows, rowHeights: data.rowHeights })
    );
  }
  if (id === 'todo') {
    check(
      viewport,
      'todo 首屏可见完整条目 ≥1 且行高 ≥56',
      data.visibleRows >= 1 && data.rowHeights.length > 0 && data.rowHeights.every((h) => h >= 56),
      JSON.stringify({ visibleRows: data.visibleRows, rowHeights: data.rowHeights })
    );
  }
  check(viewport, `${id} 无侧栏抽屉/汉堡残留`, !data.hasMoreDrawer && !data.hasBurger, JSON.stringify({ drawer: data.hasMoreDrawer, burger: data.hasBurger }));
  return data;
}

async function auditMorePage(page, viewport) {
  await page.evaluate(() => document.querySelector('[data-mobile-tab="more"]')?.click());
  await wait(300);
  const more = await page.evaluate(
    (visibleSrc, vw, vh) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const el = visibleAll('[data-mobile-more]')[0];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const items = Array.from(el.querySelectorAll('[data-more-item]'));
      const close = el.querySelector('button[aria-label="返回"]');
      const overflow =
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ||
        document.body.scrollWidth > document.body.clientWidth + 1;
      return {
        rect: { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
        vw,
        vh,
        itemCount: items.length,
        minItemH: Math.min(...items.map((i) => Math.round(i.getBoundingClientRect().height))),
        ids: items.map((i) => i.getAttribute('data-more-item')),
        groups: Array.from(el.querySelectorAll('[data-more-group]')).map((g) => g.getAttribute('data-more-group')),
        close: close ? { w: Math.round(close.getBoundingClientRect().width), h: Math.round(close.getBoundingClientRect().height) } : null,
        drawer: Boolean(document.querySelector('[data-mobile-drawer]')),
        asideVisible: visibleAll('aside').length > 0,
        overflow,
      };
    },
    visibleFn,
    390,
    844
  );
  check(
    viewport,
    '「更多」原生全屏页（非左侧 drawer）+ 分组条目 ≥56',
    Boolean(more) &&
      more.rect.left === 0 &&
      more.rect.top === 0 &&
      !more.drawer &&
      !more.asideVisible &&
      !more.overflow &&
      more.itemCount >= 14 &&
      more.minItemH >= 56 &&
      ['objects', 'tools', 'help'].every((g) => more.groups.includes(g)) &&
      ['objects', 'todo', 'note', 'media', 'idea', 'task', 'clip', 'bill', 'event', 'contact', 'search', 'history', 'trash', 'settings', 'shortcuts'].every((id) =>
        more.ids.includes(id)
      ) &&
      more.close?.w >= 44 &&
      more.close?.h >= 44,
    JSON.stringify(more)
  );
  // 关闭（返回按钮）
  await page.evaluate(() => document.querySelector('[data-mobile-more] button[aria-label="返回"]')?.click());
  await wait(250);
  const closed = await page.evaluate(() => !document.querySelector('[data-mobile-more]'));
  check(viewport, '「更多」页返回可关闭', closed, `closed=${closed}`);
}

async function auditEmptyState(width, height) {
  const viewport = `${width}x${height}`;
  const page = await openPage(width, height, { lastView: 'event', emptyObjects: true });
  const audit = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const r = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { left: Math.round(b.left), top: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) };
      };
      const scope = visibleAll('[data-scope-kind]').pop() || null;
      const pane = visibleAll('.sg-view-pane')[0] || null;
      const scroller = pane
        ? Array.from(pane.querySelectorAll('*')).find((el) => {
            const s = getComputedStyle(el);
            return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
          })
        : null;
      const card = visibleAll('[role="status"]').find((el) => el.className.includes('border-dashed')) || null;
      const buttons = card ? Array.from(card.querySelectorAll('button')) : [];
      const header = visibleAll('[data-page-header]')[0] || null;
      const headerBtn = header?.querySelector('.sg-page-cta') || null;
      const overflow =
        document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 ||
        document.body.scrollWidth > document.body.clientWidth + 1;
      return {
        scope: r(scope),
        scroller: scroller ? { ...r(scroller), oy: getComputedStyle(scroller).overflowY } : null,
        card: r(card),
        cardText: (card?.textContent || '').trim().slice(0, 80),
        actionButtons: buttons.map((b) => ({
          text: (b.textContent || '').trim(),
          h: Math.round(b.getBoundingClientRect().height),
          accent: b.className.includes('bg-accent'),
        })),
        headerBtn: headerBtn ? { aria: headerBtn.getAttribute('aria-label'), ...r(headerBtn) } : null,
        overflow,
      };
    },
    visibleFn
  );
  check(viewport, '空态日程页无横向溢出', !audit.overflow, `overflow=${audit.overflow}`);
  check(
    viewport,
    '空态卡片紧凑且完全在 composer 之上（不遮挡）',
    Boolean(audit.card) &&
      audit.card.h <= 230 &&
      audit.card.bottom <= audit.scope.top + 1 &&
      audit.scroller?.bottom <= audit.scope.top + 1 &&
      audit.card.top >= audit.scroller?.top &&
      audit.card.bottom <= audit.scroller?.bottom + 1,
    JSON.stringify({ card: audit.card, scroller: audit.scroller, scope: audit.scope })
  );
  check(
    viewport,
    '空态无重复大新建按钮（仅文字链去记录）+ 页头 44 图标 CTA',
    audit.actionButtons.length === 1 &&
      audit.actionButtons.every((b) => !b.accent && b.h >= 44) &&
      audit.actionButtons[0].text === '去记录' &&
      audit.headerBtn?.aria === '新建日程' &&
      audit.headerBtn.w >= 44 &&
      audit.headerBtn.h >= 44 &&
      audit.headerBtn.w <= 60,
    JSON.stringify({ actionButtons: audit.actionButtons, headerBtn: audit.headerBtn })
  );
  await page.close();
}

async function auditComposerMobile(width, height) {
  const viewport = `${width}x${height}`;
  const page = await openPage(width, height, { lastView: 'event' });
  const info = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const ta = visibleAll('textarea').pop();
      const placeholder = ta?.getAttribute('placeholder') || '';
      const plus = visibleAll('[data-mobile-add]')[0];
      const shell = visibleAll('.sg-composer-shell').pop();
      const desktopBtns = shell
        ? Array.from(shell.querySelectorAll('.sg-reveal-toolbar > div:first-child > button')).filter(
            (b) => b.getClientRects().length > 0 && b.getAttribute('data-mobile-add') == null
          )
        : [];
      const hit44 = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        return [-20, 20].every((dy) => {
          const hit = document.elementFromPoint(x, y + dy);
          return hit === el || el.contains(hit);
        });
      };
      const chip = visibleAll('[data-composer-suggestions] button')[0];
      return {
        placeholder,
        len: placeholder.length,
        plus: plus
          ? {
              w: Math.round(plus.getBoundingClientRect().width),
              h: Math.round(plus.getBoundingClientRect().height),
              hit44: hit44(plus),
            }
          : null,
        chip: chip
          ? {
              h: Math.round(chip.getBoundingClientRect().height),
              hit44: hit44(chip),
            }
          : null,
        desktopVisible: desktopBtns.length,
        chips: (() => {
          const c = visibleAll('[data-composer-suggestions]')[0];
          if (!c) return null;
          const s = getComputedStyle(c);
          return { ox: s.overflowX, flexWrap: s.flexWrap, h: Math.round(c.getBoundingClientRect().height) };
        })(),
      };
    },
    visibleFn
  );
  check(
    viewport,
    'composer 手机短占位（≤20 字）+ 单行 chips 视觉 28-32px / 热区 44 + 「+」视觉 32 / 热区 44',
    info.len > 0 &&
      info.len <= 20 &&
      info.plus?.w >= 32 &&
      info.plus?.h >= 32 &&
      info.plus?.hit44 &&
      info.chip?.h >= 28 &&
      info.chip?.h <= 32 &&
      info.chip?.hit44 &&
      info.desktopVisible === 0 &&
      info.chips?.flexWrap === 'nowrap' &&
      info.chips?.ox === 'auto',
    JSON.stringify(info)
  );
  await page.evaluate(() => document.querySelector('[data-mobile-add]')?.click());
  await wait(200);
  const menu = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const m = visibleAll('[data-mobile-add-menu]')[0];
      if (!m) return null;
      const r = m.getBoundingClientRect();
      return {
        rect: { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) },
        vw: window.innerWidth,
        vh: window.innerHeight,
        items: Array.from(m.querySelectorAll('[data-mobile-add-item]')).map((b) => ({
          id: b.getAttribute('data-mobile-add-item'),
          h: Math.round(b.getBoundingClientRect().height),
          text: (b.textContent || '').trim(),
        })),
      };
    },
    visibleFn
  );
  check(
    viewport,
    '「+」附件菜单可用（拍摄/音频/文件，条目 ≥44 且在视口内）',
    Boolean(menu) &&
      menu.items.length === 3 &&
      ['camera', 'audio', 'file'].every((id) => menu.items.some((i) => i.id === id)) &&
      menu.items.every((i) => i.h >= 44) &&
      menu.rect.left >= 0 &&
      menu.rect.top >= 0 &&
      menu.rect.right <= menu.vw &&
      menu.rect.bottom <= menu.vh,
    JSON.stringify(menu)
  );
  await page.keyboard.press('Escape');
  await wait(200);
  const closed = await page.evaluate(() => !document.querySelector('[data-mobile-add-menu]'));
  check(viewport, '「+」附件菜单 Esc 可关闭', closed, `closed=${closed}`);
  await page.close();
  return { placeholder: info.placeholder, desktopVisible: info.desktopVisible, plusVisible: Boolean(info.plus) };
}

async function auditMobileKeyboard() {
  const viewport = '390x844';
  const page = await openPage(390, 844, { lastView: 'event' });
  const before = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shell = visibleAll('.sg-app-shell')[0];
      return { shell: Math.round(shell.getBoundingClientRect().height) };
    },
    visibleFn
  );
  await page.evaluate(() => window.__kb?.set(544, 0));
  await wait(350);
  const kb = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const r = (el) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { left: Math.round(b.left), top: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) };
      };
      const doc = document.documentElement;
      const body = document.body;
      const main = visibleAll('main')[0];
      const shell = visibleAll('.sg-app-shell')[0];
      const header = visibleAll('header')[0];
      const tabbar = visibleAll('[data-mobile-tabbar]')[0];
      const scope = visibleAll('[data-scope-kind]').pop();
      const shellC = visibleAll('.sg-composer-shell').pop();
      const ta = visibleAll('textarea').pop();
      const title = visibleAll('[data-page-title]')[0];
      const chipsEl = document.querySelector('[data-composer-suggestions]');
      const chips = chipsEl && visibleAll('[data-composer-suggestions]').length > 0 ? chipsEl : null;
      const pane = visibleAll('.sg-view-pane')[0];
      const scroller = pane
        ? Array.from(pane.querySelectorAll('*')).find((el) => {
            const s = getComputedStyle(el);
            return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
          })
        : null;
      let scrollDelta = 0;
      if (scroller) {
        scroller.scrollTop = 120;
        scrollDelta = scroller.scrollTop;
        scroller.scrollTop = 0;
      }
      const toolbar = visibleAll('.sg-reveal-toolbar').pop();
      const plus = visibleAll('[data-mobile-add]')[0];
      const overflowEls = Array.from(main.querySelectorAll('*'))
        .filter((el) => {
          if (el.closest('.no-scrollbar') || el.closest('[data-composer-suggestions]')) return false;
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden') return false;
          const b = el.getBoundingClientRect();
          return b.width > 0 && b.height > 0 && b.right > window.innerWidth + 1;
        })
        .slice(0, 5)
        .map((el) => ({ tag: el.tagName, text: (el.textContent || '').trim().slice(0, 16) }));
      return {
        keyboardInset: getComputedStyle(doc).getPropertyValue('--keyboard-inset').trim(),
        docOverflow: doc.scrollWidth > doc.clientWidth + 1 || body.scrollWidth > body.clientWidth + 1,
        mainOverflow: main.scrollWidth > main.clientWidth + 1,
        shell: r(shell),
        shellPaddingBottom: shell ? getComputedStyle(shell).paddingBottom : null,
        header: r(header),
        tabbar: r(tabbar),
        scope: r(scope),
        shellC: r(shellC),
        ta: r(ta),
        taPlaceholder: ta?.getAttribute('placeholder') || '',
        title: r(title),
        titleFs: title ? parseFloat(getComputedStyle(title).fontSize) : null,
        titleWhiteSpace: title ? getComputedStyle(title).whiteSpace : null,
        chipsDisplay: chips ? getComputedStyle(chips).display : (chipsEl ? getComputedStyle(chipsEl).display : 'absent'),
        scroller: scroller
          ? {
              ...r(scroller),
              oy: getComputedStyle(scroller).overflowY,
              sh: scroller.scrollHeight,
              ch: scroller.clientHeight,
              scrollDelta,
            }
          : null,
        toolbar: r(toolbar),
        plus: plus
          ? {
              ...r(plus),
              hit44: (() => {
                const rect = plus.getBoundingClientRect();
                const x = rect.left + rect.width / 2;
                const y = rect.top + rect.height / 2;
                return [-20, 20].every((dy) => {
                  const hit = document.elementFromPoint(x, y + dy);
                  return hit === plus || plus.contains(hit);
                });
              })(),
            }
          : null,
        overflowEls,
      };
    },
    visibleFn
  );
  check(viewport, '键盘前 shell 高度 = 844', before.shell === 844, JSON.stringify(before));
  check(
    viewport,
    '键盘弹起 844→544：--keyboard-inset=300px / shell 高仍=844（padding-bottom=300）/ header 贴顶 / 无横向溢出',
    kb.keyboardInset === '300px' &&
      kb.shell?.h === 844 &&
      kb.shell?.top === 0 &&
      kb.shellPaddingBottom === '300px' &&
      kb.header?.top === 0 &&
      !kb.docOverflow &&
      !kb.mainOverflow &&
      kb.overflowEls.length === 0,
    JSON.stringify({ keyboardInset: kb.keyboardInset, shell: kb.shell, shellPaddingBottom: kb.shellPaddingBottom, header: kb.header, docOverflow: kb.docOverflow, mainOverflow: kb.mainOverflow, overflowEls: kb.overflowEls })
  );
  check(
    viewport,
    '键盘弹起：标题不变形（不换行成竖条 / 字号 ≤20）',
    kb.title && kb.title.h <= 28 && kb.title.w >= 24 && kb.titleFs <= 20.5 && kb.titleWhiteSpace === 'nowrap',
    JSON.stringify({ title: kb.title, titleFs: kb.titleFs, whiteSpace: kb.titleWhiteSpace })
  );
  check(
    viewport,
    '键盘弹起：composer 贴 Tab 上方 / chips 保留（不再隐藏内容）/ 输入框保底可见',
    kb.shellC &&
      kb.scope &&
      kb.tabbar &&
      kb.shellC.bottom <= kb.tabbar.top + 1 &&
      kb.scope.bottom <= kb.tabbar.top + 1 &&
      kb.tabbar.bottom === 544 &&
      kb.shellC.top >= kb.header.bottom &&
      kb.ta &&
      kb.ta.h >= 28 &&
      kb.ta.h <= 120 &&
      kb.taPlaceholder.length <= 20 &&
      kb.chipsDisplay !== 'none' &&
      kb.chipsDisplay !== 'absent' &&
      kb.toolbar &&
      kb.toolbar.h <= 60 &&
      kb.plus?.w >= 32 &&
      kb.plus?.h >= 32 &&
      kb.plus?.hit44,
    JSON.stringify({ scope: kb.scope, shellC: kb.shellC, ta: kb.ta, taPlaceholder: kb.taPlaceholder, chipsDisplay: kb.chipsDisplay, toolbar: kb.toolbar, plus: kb.plus, tabbar: kb.tabbar })
  );
  check(
    viewport,
    '键盘弹起：内容区仍独立可滚动（高度 = 剩余空间，底部在 composer 之上）',
    kb.scroller &&
      kb.scroller.oy === 'auto' &&
      kb.scroller.h >= 180 &&
      kb.scroller.bottom <= kb.scope.top + 1 &&
      kb.scroller.sh > kb.scroller.ch &&
      kb.scroller.scrollDelta > 0,
    JSON.stringify(kb.scroller)
  );
  await page.evaluate(() => window.__kb?.set(844, 0));
  await wait(300);
  const restored = await page.evaluate(() => {
    const shell = document.querySelector('.sg-app-shell');
    return {
      h: Math.round(shell?.getBoundingClientRect().height ?? 0),
      paddingBottom: shell ? getComputedStyle(shell).paddingBottom : null,
      inset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
      chipsVisible: Boolean(document.querySelector('[data-composer-suggestions]')?.getClientRects().length),
    };
  });
  check(
    viewport,
    '键盘收起恢复（shell=844 / padding-bottom=0 / inset=0 / chips 仍在）',
    restored.h === 844 && restored.paddingBottom === '0px' && restored.inset === '0px' && restored.chipsVisible,
    JSON.stringify(restored)
  );
  await page.close();
}

async function auditDesktop(width, height) {
  const viewport = `${width}x${height}`;
  const page = await openPage(width, height, { lastView: 'capture' });
  const home = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const tabbar = visibleAll('[data-mobile-tabbar]')[0];
      const aside = visibleAll('aside')[0];
      const comp = visibleAll('[data-scope-kind="home"] .sg-composer-shell').pop();
      const doc = document.documentElement;
      return {
        overflow: doc.scrollWidth > doc.clientWidth + 1 || document.body.scrollWidth > document.body.clientWidth + 1,
        tabbar: Boolean(tabbar),
        aside: Boolean(aside),
        asideW: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
        compBottom: comp ? Math.round(comp.getBoundingClientRect().bottom) : null,
        plusVisible: visibleAll('[data-mobile-add]').length,
      };
    },
    visibleFn
  );
  check(
    viewport,
    '桌面/平板：无横向溢出 / 底部 Tab 隐藏 / 侧栏可见 / 「+」隐藏 / 首页 composer 在视口内',
    !home.overflow &&
      !home.tabbar &&
      home.aside &&
      home.asideW === 64 &&
      home.plusVisible === 0 &&
      home.compBottom != null &&
      home.compBottom <= height + 1,
    JSON.stringify(home)
  );
  if (width === 1440) {
    // 侧栏 hover 展开 64→216 且 logo 零位移
    const before = await page.evaluate(() => {
      const logo = document.querySelector('aside button[aria-label="回到记录页"]');
      const r = logo?.getBoundingClientRect();
      return { left: r ? Math.round(r.left) : null, top: r ? Math.round(r.top) : null };
    });
    await page.hover('aside');
    await wait(360);
    const expanded = await page.evaluate(() => {
      const aside = document.querySelector('aside');
      const inner = aside?.querySelector('div');
      const logo = document.querySelector('aside button[aria-label="回到记录页"]');
      const r = logo?.getBoundingClientRect();
      return {
        expandW: inner ? Math.round(inner.getBoundingClientRect().width) : 0,
        left: r ? Math.round(r.left) : null,
        top: r ? Math.round(r.top) : null,
      };
    });
    check(
      viewport,
      '侧栏 64→216 悬停展开且 logo 零位移',
      expanded.expandW === 216 && expanded.left === before.left && expanded.top === before.top,
      JSON.stringify({ before, expanded })
    );
    // 通过展开侧栏点击日程
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('aside [aria-label]')).filter(
        (el) => el.getClientRects().length > 0
      );
      const hit = els.find((el) => el.getAttribute('aria-label') === '日程');
      if (hit) (hit.closest('button') ?? hit).click();
    });
    await wait(900);
    const event = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const doc = document.documentElement;
        const header = visibleAll('[data-page-header]')[0];
        const desc = header?.querySelector('[data-page-desc]');
        const h2 = header?.querySelector('[data-page-title]');
        const cta = header?.querySelector('.sg-page-cta');
        const label = cta?.querySelector('.sg-page-cta-label');
        const shell = visibleAll('.sg-composer-shell').pop();
        const ta = visibleAll('textarea').pop();
        const plus = visibleAll('[data-mobile-add]')[0];
        const desktopBtns = shell
          ? Array.from(shell.querySelectorAll('.sg-reveal-toolbar > div:first-child > button')).filter(
              (b) => b.getClientRects().length > 0 && b.getAttribute('data-mobile-add') == null
            )
          : [];
        return {
          overflow: doc.scrollWidth > doc.clientWidth + 1 || document.body.scrollWidth > document.body.clientWidth + 1,
          descDisplay: desc ? getComputedStyle(desc).display : 'absent',
          titleFs: h2 ? parseFloat(getComputedStyle(h2).fontSize) : null,
          cta: cta
            ? {
                w: Math.round(cta.getBoundingClientRect().width),
                labelDisplay: label ? getComputedStyle(label).display : 'absent',
              }
            : null,
          placeholder: ta?.getAttribute('placeholder') || '',
          plusVisible: Boolean(plus),
          desktopBtns: desktopBtns.map((b) => (b.textContent || '').trim()),
        };
      },
      visibleFn
    );
    check(
      viewport,
      '桌面日程页无回归：说明归零 / 标题 18-20px / CTA 带文字 / 长占位 / 桌面附件按钮保留',
      !event.overflow &&
        (event.descDisplay === 'absent' || event.descDisplay === 'none') &&
        event.titleFs >= 18.5 &&
        event.titleFs <= 20.5 &&
        event.cta &&
        event.cta.w > 60 &&
        event.cta.labelDisplay !== 'none' &&
        event.placeholder.length > 20 &&
        !event.plusVisible &&
        ['拍摄', '音频', '文件'].every((t) => event.desktopBtns.includes(t)),
      JSON.stringify(event)
    );
  } else {
    // 768 平板：侧栏可见，日程页无横向溢出
    await page.evaluate(() => {
      try {
        document.querySelector('aside')?.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      } catch {}
    });
    await wait(250);
    await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('aside [aria-label]')).filter(
        (el) => el.getClientRects().length > 0
      );
      const hit = els.find((el) => el.getAttribute('aria-label') === '日程');
      if (hit) (hit.closest('button') ?? hit).click();
    });
    await wait(900);
    const tablet = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const doc = document.documentElement;
        const main = visibleAll('main')[0];
        return {
          overflow: doc.scrollWidth > doc.clientWidth + 1 || document.body.scrollWidth > document.body.clientWidth + 1,
          mainOverflow: main ? main.scrollWidth > main.clientWidth + 1 : false,
          more: Boolean(document.querySelector('[data-mobile-more]')),
        };
      },
      visibleFn
    );
    check(
      viewport,
      '768 平板日程页无横向溢出 / 无移动端「更多」页挂载',
      !tablet.overflow && !tablet.mainOverflow && !tablet.more,
      JSON.stringify(tablet)
    );
  }
  await page.close();
}

// ---- 手机两档：逐页排版 / 溢出 / 密度 / 触摸目标 ----
const MOBILE_PAGES = [
  'capture',
  'todo',
  'event',
  'bill',
  'contact',
  'note',
  'media',
  'idea',
  'task',
  'clip',
  'objects',
  'search',
  'history',
  'trash',
  'settings',
];
const mobilePlaceholders = {};
for (const [width, height] of [
  [375, 667],
  [390, 844],
]) {
  const viewport = `${width}x${height}`;
  const page = await openPage(width, height, { lastView: 'capture' });
  for (const id of MOBILE_PAGES) {
    // capture 初始已在首页
    if (id === 'capture') {
      const isCapture = await page.evaluate(() => Boolean(document.querySelector('[data-scope-kind="home"]')));
      if (!isCapture) await navMobile(page, 'capture');
    } else {
      await navMobile(page, id);
    }
    await auditMobilePage(page, viewport, id);
  }
  await navMobile(page, 'event');
  await auditMorePage(page, viewport);
  const composer = await auditComposerMobile(width, height);
  mobilePlaceholders[viewport] = composer;
  await page.close();
  await auditEmptyState(width, height);
}
check(
  '375x667/390x844',
  '两档手机占位一致且均 ≤20 字',
  Object.values(mobilePlaceholders).every((p) => p.placeholder.length > 0 && p.placeholder.length <= 20),
  JSON.stringify(mobilePlaceholders)
);

// ---- 键盘 844→544 不变形（390×844） ----
await auditMobileKeyboard();

// ---- 桌面 / 平板无回归 ----
await auditDesktop(1440, 900);
await auditDesktop(768, 1024);

console.log('\nSUMMARY', JSON.stringify(results.reduce((acc, r) => { acc[r.verdict] = (acc[r.verdict] || 0) + 1; return acc; }, {})));
await browser.close();
