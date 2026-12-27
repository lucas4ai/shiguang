// 移动端适配 DOM 断言验证（零截图；375×667 / 390×844 / 768×1024 / 1440×900）。
// 复用 verify-d6-two-viewports.mjs 的 puppeteer-core 模式，需先在
// http://127.0.0.1:3300 启动服务（pnpm dev + SHIGUANG_DATA_DIR 指向测试数据目录）。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

// 注入一个可驱动的 visualViewport 代理：默认透传真实尺寸，测试时可模拟键盘高度 / offsetTop。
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

async function openPage(width, height) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, isMobile: width < 768, hasTouch: width < 768 });
  if (width < 768) {
    await page.setUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    );
  }
  await page.evaluateOnNewDocument(FAKE_VV);
  await page.evaluateOnNewDocument(() => {
    try {
      localStorage.removeItem('shiguang_last_view');
    } catch {}
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  await wait(1800);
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

async function auditOverflow(page) {
  return page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const doc = document.documentElement;
      const body = document.body;
      const visibleMain = visibleAll('main')[0] || null;
      const worst = [];
      if (doc.scrollWidth > doc.clientWidth) worst.push(`doc ${doc.scrollWidth}>${doc.clientWidth}`);
      if (body.scrollWidth > body.clientWidth) worst.push(`body ${body.scrollWidth}>${body.clientWidth}`);
      if (visibleMain && visibleMain.scrollWidth > visibleMain.clientWidth + 1) {
        worst.push(`main ${visibleMain.scrollWidth}>${visibleMain.clientWidth}`);
      }
      // 找出超出视口右边界且未被横向滚动容器包住的关键元素（诊断用）。
      return { ok: worst.length === 0, detail: worst.length ? worst.join(', ') : 'none' };
    },
    visibleFn
  );
}

async function auditShell(page, width) {
  return page.evaluate(
    (visibleSrc, vw) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shell = visibleAll('.sg-app-shell')[0];
      const header = visibleAll('header')[0];
      const tabbar = visibleAll('[data-mobile-tabbar]')[0];
      const aside = visibleAll('aside')[0];
      const tabs = visibleAll('[data-mobile-tab]').map((el) => {
        const r = el.getBoundingClientRect();
        return {
          id: el.getAttribute('data-mobile-tab'),
          w: Math.round(r.width),
          h: Math.round(r.height),
          selected: el.getAttribute('aria-selected'),
        };
      });
      return {
        shell: shell ? { h: Math.round(shell.getBoundingClientRect().height), w: Math.round(shell.getBoundingClientRect().width) } : null,
        headerTop: header ? Math.round(header.getBoundingClientRect().top) : null,
        keyboardInset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
        bodyOverflow: getComputedStyle(document.body).overflow,
        docScrollTop: document.documentElement.scrollTop,
        winScrollY: window.scrollY,
        tabbarVisible: Boolean(tabbar),
        tabbarRect: tabbar
          ? {
              top: Math.round(tabbar.getBoundingClientRect().top),
              bottom: Math.round(tabbar.getBoundingClientRect().bottom),
              h: Math.round(tabbar.getBoundingClientRect().height),
            }
          : null,
        asideVisible: Boolean(aside),
        asideW: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
        tabs,
        viewportW: vw,
      };
    },
    visibleFn,
    width
  );
}

async function auditComposer(page) {
  return page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shells = visibleAll('[data-scope-kind] .sg-composer-shell');
      const shell = shells[shells.length - 1];
      if (!shell) return { ok: false, detail: 'no visible composer' };
      const r = shell.getBoundingClientRect();
      const send = visibleAll('button[aria-label="发送"]').pop();
      const mic = visibleAll('button[aria-label="语音转文字"], button[aria-label="正在转文字"]').pop();
      const box = (el) => (el ? (({ width, height }) => ({ w: Math.round(width), h: Math.round(height) }))(el.getBoundingClientRect()) : null);
      // 信息密度 v2：手机发送 / 语音视觉 32px，靠 ::after 扩展 ≥44px 触摸命中区。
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
      const modal = visibleAll('[data-object-meta-drawer], [data-doc-preview-modal], [data-trash-confirm-sheet]');
      return {
        shell: { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width) },
        send: send ? { ...box(send), hit44: hit44(send) } : null,
        mic: mic ? { ...box(mic), hit44: hit44(mic) } : null,
        viewportH: window.innerHeight,
        modalCount: modal.length,
      };
    },
    visibleFn
  );
}

async function clickVisibleByText(page, selector, text) {
  return page.evaluate(
    (sel, txt) => {
      const els = Array.from(document.querySelectorAll(sel)).filter((el) => el.getClientRects().length > 0);
      const hit = els.find((el) => (el.textContent || '').trim().replace(/\s+/g, '') === txt.replace(/\s+/g, ''));
      if (hit) {
        hit.click();
        return true;
      }
      return false;
    },
    selector,
    text
  );
}

async function gotoNav(page, width, label) {
  if (width < 768) {
    // 优先底部 Tab；其余通过原生「更多」全屏页（data-mobile-more）。
    const tabId = { 记录: 'capture', 待办: 'todo', 日程: 'event' }[label];
    if (tabId) {
      await page.evaluate((id) => {
        const btn = document.querySelector(`[data-mobile-tab="${id}"]`);
        if (btn) btn.click();
      }, tabId);
      await wait(1200);
      return;
    }
    const moreId = {
      全部对象: 'objects',
      对象: 'objects',
      待办: 'todo',
      笔记: 'note',
      视觉: 'media',
      灵感: 'idea',
      任务: 'task',
      剪藏: 'clip',
      账单: 'bill',
      日程: 'event',
      联系人: 'contact',
      检索: 'search',
      历史: 'history',
      回收站: 'trash',
      设置: 'settings',
    }[label];
    await page.evaluate(() => {
      const more = document.querySelector('[data-mobile-tab="more"]');
      if (more) more.click();
    });
    await wait(500);
    await page.evaluate((id) => {
      const page = document.querySelector('[data-mobile-more]');
      if (!page) return;
      const hit = Array.from(page.querySelectorAll('[data-more-item]')).find(
        (b) => b.getAttribute('data-more-item') === id
      );
      if (hit) hit.click();
    }, moreId ?? label);
    await wait(1200);
  } else {
    // 侧栏悬停就地展开（与 docs/object-ui-contract §4.4 / 原 verify 脚本一致）
    try {
      await page.hover('aside');
    } catch {}
    await wait(700);
    await page.evaluate((txt) => {
      const els = Array.from(document.querySelectorAll('aside [aria-label]')).filter(
        (el) => el.getClientRects().length > 0
      );
      const hit = els.find((el) => el.getAttribute('aria-label') === txt);
      if (hit) (hit.closest('button') ?? hit).click();
    }, label);
    await wait(1200);
  }
}

async function auditViewport(width, height, label) {
  const page = await openPage(width, height);
  const isMobile = width < 768;

  // 1. shell / nav
  const shell = await auditShell(page, width);
  check(label, 'body 锁定滚动（overflow hidden）', shell.bodyOverflow === 'hidden', `body overflow=${shell.bodyOverflow}`);
  const headerBlur = await page.evaluate(() => {
    const header = Array.from(document.querySelectorAll('header')).find((el) => el.getClientRects().length > 0);
    return header ? getComputedStyle(header).backdropFilter : '';
  });
  check(
    label,
    isMobile ? '移动端 header 关闭 backdrop-blur（性能）' : '桌面端 header 保留 backdrop-blur',
    isMobile ? headerBlur === 'none' : headerBlur !== 'none',
    `backdropFilter=${headerBlur}`
  );
  check(
    label,
    '底部导航可见性符合断点（<768 显示 / ≥768 隐藏）',
    isMobile ? shell.tabbarVisible : !shell.tabbarVisible,
    `tabbarVisible=${shell.tabbarVisible}`
  );
  if (isMobile) {
    check(
      label,
      '底部导航 4 项且触摸目标 ≥44×44',
      shell.tabs.length === 4 && shell.tabs.every((t) => t.w >= 44 && t.h >= 44),
      JSON.stringify(shell.tabs)
    );
    const active = shell.tabs.find((t) => t.selected === 'true');
    check(label, '底部导航当前项高亮（记录）', active?.id === 'capture', `active=${active?.id}`);
  } else {
    check(label, '桌面/平板侧栏可见（≥768）', shell.asideVisible, `asideVisible=${shell.asideVisible} width=${shell.asideW}`);
  }

  // 2. home composer
  const overflowHome = await auditOverflow(page);
  check(label, '首页无横向溢出', overflowHome.ok, overflowHome.detail);
  const comp = await auditComposer(page);
  check(label, '首页 composer 可见且不超出视口', comp.shell && comp.shell.bottom <= height + 1 && comp.shell.top >= 0, JSON.stringify(comp.shell));
  if (isMobile) {
    check(
      label,
      'composer 位于底部导航上方且贴底',
      comp.shell.bottom <= (shell.tabbarRect?.top ?? height) + 1 &&
        comp.shell.bottom >= (shell.tabbarRect?.top ?? height) - 120,
      `composerBottom=${comp.shell.bottom} tabbarTop=${shell.tabbarRect?.top}`
    );
    check(
      label,
      '发送/语音按钮视觉 32px、触摸命中区 ≥44',
      comp.send?.w >= 32 &&
        comp.send?.h >= 32 &&
        comp.send?.hit44 &&
        comp.mic?.w >= 32 &&
        comp.mic?.h >= 32 &&
        comp.mic?.hit44,
      `send=${JSON.stringify(comp.send)} mic=${JSON.stringify(comp.mic)}`
    );
  }

  // 3. todo list
  await gotoNav(page, width, '待办');
  const overflowTodo = await auditOverflow(page);
  check(label, '待办页无横向溢出', overflowTodo.ok, overflowTodo.detail);
  const todoAudit = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const rows = visibleAll('[data-object-row]').map((el) => Math.round(el.getBoundingClientRect().height));
      const filterTabs = visibleAll('[role="tablist"] [role="tab"]').map((el) => {
        const r = el.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || '').trim().slice(0, 8) };
      });
      const tablist = visibleAll('[role="tablist"]').find((el) => el.scrollWidth > 0);
      return {
        rows,
        filterTabs,
        minRow: rows.length ? Math.min(...rows) : 0,
        tabRowOk: filterTabs.length > 0 && filterTabs.every((t) => t.h >= 44),
        filterScrollable: tablist ? tablist.scrollWidth >= tablist.clientWidth : false,
      };
    },
    visibleFn
  );
  if (isMobile) {
    check(label, '待办列表行高 ≥56px', todoAudit.rows.length > 0 && todoAudit.minRow >= 56, `rows=${JSON.stringify(todoAudit.rows.slice(0, 6))}`);
    check(label, '筛选条按钮 ≥44px 且可横向滚动', todoAudit.tabRowOk && todoAudit.filterScrollable, `tabs=${JSON.stringify(todoAudit.filterTabs.slice(0, 6))}`);
  }
  const todoComp = await auditComposer(page);
  check(label, '待办页 composer 可见', todoComp.shell && todoComp.shell.bottom <= height + 1, JSON.stringify(todoComp.shell));

  // 4. todo board (horizontal scroll inside container, no page overflow)
  const switchedBoard = await clickVisibleByText(page, '[role="tab"]', '看板');
  await wait(600);
  if (switchedBoard) {
    const board = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const el = visibleAll('[data-board-scroll]')[0];
        return el
          ? { scrollW: el.scrollWidth, clientW: el.clientWidth, overflowX: getComputedStyle(el).overflowX }
          : null;
      },
      visibleFn
    );
    const overflowBoard = await auditOverflow(page);
    check(
      label,
      '看板横向滚动只在容器内（不撑破页面）',
      overflowBoard.ok &&
        board &&
        board.overflowX === 'auto' &&
        board.scrollW >= board.clientW,
      `board=${JSON.stringify(board)} overflow=${overflowBoard.detail}`
    );
    await clickVisibleByText(page, '[role="tab"]', '列表');
    await wait(400);
  }

  // 5. detail page: scroll container + fixed header + composer + meta drawer
  await page.evaluate(() => {
    const row = Array.from(document.querySelectorAll('[data-object-row]')).find((el) => {
      if (el.closest('[hidden]')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (row) row.click();
  });
  await wait(1000);
  const detail = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const header = visibleAll('[data-detail-scaffold-header]')[0];
      const scroll = visibleAll('[data-detail-scroll]')[0];
      const actions = visibleAll('[data-detail-actions]')[0];
      const btns = visibleAll('[data-detail-actions] button').map((b) => {
        const r = b.getBoundingClientRect();
        return { text: (b.textContent || '').trim().slice(0, 8), w: Math.round(r.width), h: Math.round(r.height) };
      });
      let scrolled = 0;
      if (scroll) {
        const before = scroll.scrollTop;
        scroll.scrollTop = 160;
        scrolled = scroll.scrollTop - before;
        scroll.scrollTop = before;
      }
      return {
        hasHeader: Boolean(header),
        headerTop: header ? Math.round(header.getBoundingClientRect().top) : null,
        hasScroll: Boolean(scroll),
        scrollable: scroll ? scroll.scrollHeight > scroll.clientHeight : false,
        scrolledDelta: scrolled,
        scrollOverflowY: scroll ? getComputedStyle(scroll).overflowY : null,
        actionsScrollX: actions ? getComputedStyle(actions).overflowX : null,
        actionButtons: btns,
      };
    },
    visibleFn
  );
  check(label, '详情页返回/操作条固定区存在', detail.hasHeader && detail.headerTop >= 0, JSON.stringify({ hasHeader: detail.hasHeader, headerTop: detail.headerTop }));
  check(label, '详情页内容区为唯一可滚动容器', detail.hasScroll && detail.scrollOverflowY === 'auto' && (detail.scrollable ? detail.scrolledDelta > 0 : true), JSON.stringify({ scrollable: detail.scrollable, scrolledDelta: detail.scrolledDelta }));
  if (isMobile) {
    check(label, '详情页操作条单行横向滚动（≤md）', detail.actionsScrollX === 'auto', `overflowX=${detail.actionsScrollX}`);
  }
  const detailComp = await auditComposer(page);
  check(label, '详情页 composer 恒底可见', detailComp.shell && detailComp.shell.bottom <= height + 1, JSON.stringify(detailComp.shell));

  // meta drawer (bottom sheet on mobile / right drawer on desktop)
  const openedMeta = await clickVisibleByText(page, 'button', '元数据');
  await wait(500);
  if (openedMeta) {
    const drawer = await page.evaluate(
      (visibleSrc, vw) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const wrap = visibleAll('[data-object-meta-drawer]')[0];
        const sheet = wrap ? wrap.querySelector('.sg-drawer-enter') : null;
        const close = visibleAll('[aria-label="关闭元数据档案"]')[0];
        if (!wrap || !sheet) return null;
        const r = sheet.getBoundingClientRect();
        const cr = close ? close.getBoundingClientRect() : null;
        return {
          sheet: { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) },
          close: cr ? { w: Math.round(cr.width), h: Math.round(cr.height) } : null,
          vw,
          vh: window.innerHeight,
        };
      },
      visibleFn,
      width
    );
    if (drawer) {
      if (isMobile) {
        check(
          label,
          '元数据抽屉手机化（贴底底部抽屉 + 关闭 ≥44）',
          drawer.sheet.bottom >= drawer.vh - 2 &&
            drawer.sheet.w >= width - 2 &&
            drawer.sheet.h <= drawer.vh * 0.92 &&
            drawer.close?.w >= 44 &&
            drawer.close?.h >= 44,
          JSON.stringify(drawer)
        );
      } else {
        check(
          label,
          '桌面端元数据抽屉保持右侧（无回归）',
          drawer.sheet.w <= 422 && drawer.sheet.h >= drawer.vh - 2 && drawer.sheet.right >= width - 2,
          JSON.stringify(drawer.sheet)
        );
      }
      await page.evaluate(() => {
        const close = document.querySelector('[aria-label="关闭元数据档案"]');
        if (close) close.click();
      });
      await wait(300);
    } else {
      check(label, '元数据抽屉可打开', false, 'drawer query returned null');
    }
  }

  // back to list
  await clickVisibleByText(page, 'button', '返回待办');
  await wait(600);

  // 6. mobile native "More" page (replaces desktop sidebar drawer) + trash confirm bottom sheet
  if (isMobile) {
    const burgerVisible = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        return visibleAll('button[aria-label="打开导航菜单"]').length;
      },
      visibleFn
    );
    check(label, '手机端顶部汉堡按钮已移除', burgerVisible === 0, `burger=${burgerVisible}`);
    await page.evaluate(() => document.querySelector('[data-mobile-tab="more"]')?.click());
    await wait(400);
    const moreAudit = await page.evaluate(
      (visibleSrc, vw, vh) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const more = visibleAll('[data-mobile-more]')[0];
        const drawer = visibleAll('[data-mobile-drawer]')[0];
        const aside = visibleAll('main ~ aside, aside')[0];
        const close = visibleAll('[data-mobile-more] button[aria-label="返回"]')[0];
        const items = more ? Array.from(more.querySelectorAll('[data-more-item]')) : [];
        const heights = items.map((el) => Math.round(el.getBoundingClientRect().height));
        const r = more ? more.getBoundingClientRect() : null;
        return {
          more: more
            ? {
                role: more.getAttribute('role'),
                rect: { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
                items: items.length,
                itemIds: items.map((el) => el.getAttribute('data-more-item')),
                groups: Array.from(more.querySelectorAll('[data-more-group]')).map((el) => el.getAttribute('data-more-group')),
                minItemH: heights.length ? Math.min(...heights) : 0,
                close: close ? { w: Math.round(close.getBoundingClientRect().width), h: Math.round(close.getBoundingClientRect().height) } : null,
              }
            : null,
          drawerVisible: Boolean(drawer),
          asideVisible: Boolean(aside),
          vw,
          vh,
        };
      },
      visibleFn,
      width,
      height
    );
    check(
      label,
      '「更多」= 原生全屏页（data-mobile-more，非左侧 drawer）',
      moreAudit.more &&
        moreAudit.more.role === 'dialog' &&
        moreAudit.more.rect.left === 0 &&
        moreAudit.more.rect.top === 0 &&
        moreAudit.more.rect.w >= moreAudit.vw - 1 &&
        moreAudit.more.rect.h >= moreAudit.vh - 1 &&
        !moreAudit.drawerVisible &&
        !moreAudit.asideVisible,
      JSON.stringify({ more: moreAudit.more, drawerVisible: moreAudit.drawerVisible, asideVisible: moreAudit.asideVisible })
    );
    check(
      label,
      '「更多」分组条目 ≥56px 且含对象/工具/帮助（全部对象+9 类型+检索/历史/回收站/设置/快捷键）',
      moreAudit.more &&
        moreAudit.more.minItemH >= 56 &&
        moreAudit.more.items >= 14 &&
        ['objects', 'tools', 'help'].every((g) => moreAudit.more.groups.includes(g)) &&
        ['objects', 'todo', 'note', 'media', 'idea', 'task', 'clip', 'bill', 'event', 'contact', 'search', 'history', 'trash', 'settings', 'shortcuts'].every((id) =>
          moreAudit.more.itemIds.includes(id)
        ) &&
        moreAudit.more.close?.w >= 44 &&
        moreAudit.more.close?.h >= 44,
      JSON.stringify(moreAudit.more)
    );
    // Go to trash from more page
    await page.evaluate(() => {
      const page = document.querySelector('[data-mobile-more]');
      const hit = page?.querySelector('[data-more-item="trash"]');
      if (hit) hit.click();
    });
    await wait(1000);
    const trashAudit = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        return {
          view: Boolean(visibleAll('[data-trash-view]')[0]),
          rows: visibleAll('[data-trash-row]').map((el) => Math.round(el.getBoundingClientRect().height)),
          purgeBtns: visibleAll('[data-trash-purge]').map((el) => {
            const r = el.getBoundingClientRect();
            return { w: Math.round(r.width), h: Math.round(r.height) };
          }),
        };
      },
      visibleFn
    );
    const overflowTrash = await auditOverflow(page);
    check(
      label,
      '回收站页无溢出且行高 ≥56 / 操作按钮 ≥44',
      overflowTrash.ok &&
        trashAudit.rows.length > 0 &&
        Math.min(...trashAudit.rows) >= 56 &&
        trashAudit.purgeBtns.every((b) => b.h >= 44),
      JSON.stringify({ overflow: overflowTrash.detail, rows: trashAudit.rows, purge: trashAudit.purgeBtns })
    );
    const clickedPurge = await page.evaluate(() => {
      const b = document.querySelector('[data-trash-purge]');
      if (b) b.click();
      return Boolean(b);
    });
    await wait(400);
    if (clickedPurge) {
      const confirm = await page.evaluate(
        (visibleSrc, vw) => {
          // eslint-disable-next-line no-new-func
          const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
          const sheet = visibleAll('[data-trash-confirm-sheet]')[0];
          if (!sheet) return null;
          const panel = sheet.querySelector('div');
          const r = panel.getBoundingClientRect();
          const btns = Array.from(sheet.querySelectorAll('button')).filter((b) => b.getClientRects().length > 0).map((b) => {
            const br = b.getBoundingClientRect();
            return { w: Math.round(br.width), h: Math.round(br.height) };
          });
          return {
            role: sheet.getAttribute('role'),
            panel: { left: Math.round(r.left), bottom: Math.round(r.bottom), w: Math.round(r.width) },
            vw,
            vh: window.innerHeight,
            btns,
          };
        },
        visibleFn,
        width
      );
      check(
        label,
        '回收站彻底删除确认 = 底部抽屉（role=dialog，按钮 ≥44）',
        Boolean(confirm) &&
          confirm.role === 'dialog' &&
          confirm.panel.w >= width - 2 &&
          confirm.panel.bottom >= confirm.vh - 2 &&
          confirm.btns.every((b) => b.h >= 44),
        JSON.stringify(confirm)
      );
      // Esc 关闭确认弹层
      await page.keyboard.press('Escape');
      await wait(300);
      const closed = await page.evaluate(() => !document.querySelector('[data-trash-confirm-sheet]'));
      check(label, '回收站确认弹层 Esc 可关闭', closed, `closed=${closed}`);
    }

    // 7. settings mobile
    await gotoNav(page, width, '设置');
    const overflowSettings = await auditOverflow(page);
    const settingsAudit = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const controls = visibleAll('main input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), main select, main textarea');
        const fontSizes = controls.map((el) => parseFloat(getComputedStyle(el).fontSize)).filter((n) => Number.isFinite(n));
        const smallButtons = visibleAll('main button')
          .filter((b) => !b.closest('.sg-composer-shell') && !b.closest('.sg-composer-suggestions'))
          .filter((b) => b.getBoundingClientRect().height < 44).length;
        return {
          controls: controls.length,
          minFont: fontSizes.length ? Math.min(...fontSizes) : null,
          smallButtons,
        };
      },
      visibleFn
    );
    check(
      label,
      '设置页无横向溢出 / 输入控件字号 ≥16px / 按钮 ≥44px',
      overflowSettings.ok && settingsAudit.minFont >= 16 && settingsAudit.smallButtons === 0,
      JSON.stringify({ overflow: overflowSettings.detail, ...settingsAudit })
    );

    // 联系人列表手机化
    await gotoNav(page, width, '联系人');
    const contactSwitched = await clickVisibleByText(page, '[role="tab"]', '列表');
    await wait(600);
    if (contactSwitched) {
      const contact = await page.evaluate(
        (visibleSrc) => {
          // eslint-disable-next-line no-new-func
          const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
          const rows = visibleAll('[data-contact-list] [data-object-row]').map((el) => Math.round(el.getBoundingClientRect().height));
          return { rows, min: rows.length ? Math.min(...rows) : 0, hasList: Boolean(visibleAll('[data-contact-list]')[0]) };
        },
        visibleFn
      );
      const overflowContact = await auditOverflow(page);
      check(
        label,
        '联系人列表手机两行卡片（行高 ≥56 且无页面溢出）',
        overflowContact.ok && contact.hasList && contact.rows.length > 0 && contact.min >= 56,
        JSON.stringify({ overflow: overflowContact.detail, contact })
      );
    }

    // 新建对象弹层（dialog 按钮 >=44 / 不溢出）
    await gotoNav(page, width, '待办');
    const created = await clickVisibleByText(page, 'button', '新建待办');
    await wait(500);
    if (created) {
      const modal = await page.evaluate(
        (visibleSrc) => {
          // eslint-disable-next-line no-new-func
          const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
          const dialog = visibleAll('[role="dialog"]').find((el) => el.getAttribute('aria-label') === '新建结构化对象');
          if (!dialog) return null;
          const r = dialog.getBoundingClientRect();
          const btns = Array.from(dialog.querySelectorAll('button')).filter((b) => b.getClientRects().length > 0).map((b) => Math.round(b.getBoundingClientRect().height));
          return { w: Math.round(r.width), h: Math.round(r.height), minBtnH: btns.length ? Math.min(...btns) : 0 };
        },
        visibleFn
      );
      check(
        label,
        '新建对象弹层可用（按钮 ≥44，宽高不溢出）',
        Boolean(modal) && modal.w <= width && modal.h <= height && modal.minBtnH >= 44,
        JSON.stringify(modal)
      );
      await page.keyboard.press('Escape');
      await wait(300);
      // Close by button if Esc not wired
      await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"][aria-label="新建结构化对象"]');
        const closeBtn = dlg?.querySelector('button[aria-label="关闭"]');
        if (closeBtn) closeBtn.click();
      });
      await wait(300);
    }
  }

  // 7b. 长文笔记详情：确认内容区可滚动（唯一滚动容器），header/composer 仍固定
  if (width === 390 && isMobile) {
    await gotoNav(page, width, '笔记');
    const overflowNote = await auditOverflow(page);
    check(label, '笔记页无横向溢出', overflowNote.ok, overflowNote.detail);
    const openedNote = await page.evaluate(() => {
      const row = Array.from(document.querySelectorAll('[data-object-row]')).find((el) => {
        if (el.closest('[hidden]')) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (row) row.click();
      return Boolean(row);
    });
    await wait(1000);
    const noteDetail = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const header = visibleAll('[data-detail-scaffold-header]')[0];
        const scroll = visibleAll('[data-detail-scroll]')[0];
        const headerTopBefore = header ? Math.round(header.getBoundingClientRect().top) : null;
        let delta = 0;
        if (scroll) {
          scroll.scrollTop = 200;
          delta = scroll.scrollTop;
          scroll.scrollTop = 0;
        }
        const headerTopAfter = header ? Math.round(header.getBoundingClientRect().top) : null;
        const composer = visibleAll('[data-scope-kind="object"] .sg-composer-shell').pop();
        return {
          opened: Boolean(scroll),
          headerTop: headerTopAfter,
          headerTopBefore,
          scrollH: scroll ? scroll.scrollHeight : 0,
          clientH: scroll ? scroll.clientHeight : 0,
          delta: Math.round(delta),
          composerBottom: composer ? Math.round(composer.getBoundingClientRect().bottom) : null,
        };
      },
      visibleFn
    );
    check(
      label,
      '笔记详情内容区可滚动且 header 固定 / composer 恒底',
      openedNote &&
        noteDetail.opened &&
        noteDetail.scrollH > noteDetail.clientH &&
        noteDetail.delta > 0 &&
        noteDetail.headerTop === noteDetail.headerTopBefore &&
        noteDetail.headerTop >= 56 &&
        noteDetail.headerTop <= 120 &&
        noteDetail.composerBottom <= height - 46,
      JSON.stringify(noteDetail)
    );
    await clickVisibleByText(page, 'button', '返回笔记');
    await wait(500);
  }

  // 8. keyboard simulation (only 390x844, representative phone)
  if (width === 390) {
    await gotoNav(page, width, '记录');
    const beforeKb = await auditShell(page, width);
    check(
      label,
      '键盘前：--keyboard-inset=0 & shell 高=视口高 & header 贴顶 & 文档无滚动',
      beforeKb.shell?.h === height && beforeKb.headerTop === 0 && beforeKb.winScrollY === 0 && beforeKb.docScrollTop === 0 && beforeKb.keyboardInset === '0px',
      JSON.stringify(beforeKb)
    );
    await page.evaluate(() => window.__kb?.set(544, 0));
    await wait(350);
    const kb = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const shell = visibleAll('.sg-app-shell')[0];
        const header = visibleAll('header')[0];
        const tabbar = visibleAll('[data-mobile-tabbar]')[0];
        const composer = visibleAll('[data-scope-kind="home"] .sg-composer-shell').pop();
        const rect = (el) => (el ? el.getBoundingClientRect() : null);
        const cr = rect(composer);
        const sr = rect(shell);
        const hr = rect(header);
        const tr = rect(tabbar);
        return {
          keyboardInsetVar: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
          shell: sr ? { top: Math.round(sr.top), bottom: Math.round(sr.bottom), h: Math.round(sr.height) } : null,
          shellPaddingBottom: shell ? getComputedStyle(shell).paddingBottom : null,
          headerTop: hr ? Math.round(hr.top) : null,
          tabbar: tr ? { top: Math.round(tr.top), bottom: Math.round(tr.bottom) } : null,
          composer: cr ? { top: Math.round(cr.top), bottom: Math.round(cr.bottom) } : null,
          docScrollTop: document.documentElement.scrollTop,
          winScrollY: window.scrollY,
          bodyScrollTop: document.body.scrollTop,
        };
      },
      visibleFn
    );
    check(
      label,
      '键盘弹起（visualViewport 高度 844→544）：shell 高度仍 844（未 resize），padding-bottom=300 内容区变矮',
      kb.keyboardInsetVar === '300px' && kb.shell?.h === 844 && kb.shell?.top === 0 && kb.shellPaddingBottom === '300px',
      JSON.stringify(kb)
    );
    check(
      label,
      '键盘弹起：header 仍贴顶（top=0）且页面无滚动（scrollTop/scrollY=0）',
      kb.headerTop === 0 && kb.docScrollTop === 0 && kb.winScrollY === 0,
      JSON.stringify({ headerTop: kb.headerTop, docScrollTop: kb.docScrollTop, winScrollY: kb.winScrollY })
    );
    check(
      label,
      '键盘弹起：composer 不被键盘盖住（底边 ≤ 544，位于底部 Tab 上方）',
      kb.composer && kb.composer.bottom <= 544 && kb.composer.top >= 0 && kb.tabbar?.bottom === 544,
      JSON.stringify({ composer: kb.composer, tabbar: kb.tabbar })
    );
    // 聚焦 composer：不触发页面滚动/跳动
    await page.evaluate(() => {
      const ta = Array.from(document.querySelectorAll('textarea')).find((el) => el.getClientRects().length > 0);
      ta?.focus();
    });
    await wait(420);
    const focused = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const header = visibleAll('header')[0];
        const composer = visibleAll('[data-scope-kind="home"] .sg-composer-shell').pop();
        return {
          headerTop: Math.round(header.getBoundingClientRect().top),
          composerBottom: Math.round(composer.getBoundingClientRect().bottom),
          winScrollY: window.scrollY,
          docScrollTop: document.documentElement.scrollTop,
          activeTag: document.activeElement?.tagName,
        };
      },
      visibleFn
    );
    check(
      label,
      '聚焦输入框后页面不跳动（header top=0 / scroll=0 / composer 仍可见）',
      focused.headerTop === 0 && focused.winScrollY === 0 && focused.docScrollTop === 0 && focused.composerBottom <= 544 && focused.activeTag === 'TEXTAREA',
      JSON.stringify(focused)
    );
    // offsetTop 折叠进键盘高度（Orca pOe：kb = innerHeight − (vv.height + vv.offsetTop)），
    // 不再 translate 根容器（避免与底 inset 双重补偿把 composer 压到键盘下）。
    await page.evaluate(() => window.__kb?.set(464, 80));
    await wait(250);
    const offset = await page.evaluate(
      (visibleSrc) => {
        // eslint-disable-next-line no-new-func
        const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
        const shell = visibleAll('.sg-app-shell')[0];
        const header = visibleAll('header')[0];
        const sr = shell.getBoundingClientRect();
        const hr = header.getBoundingClientRect();
        const cs = getComputedStyle(shell);
        return {
          keyboardInsetVar: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
          offsetVar: getComputedStyle(document.documentElement).getPropertyValue('--app-offset-top').trim(),
          shellTop: Math.round(sr.top),
          shellHeight: Math.round(sr.height),
          paddingBottom: cs.paddingBottom,
          transform: cs.transform,
          headerVisualTop: Math.round(hr.top),
          winScrollY: window.scrollY,
        };
      },
      visibleFn
    );
    check(
      label,
      'offsetTop 折进键盘高度（464+80 → inset=300），不 translate / 不写 --app-offset-top',
      offset.keyboardInsetVar === '300px' &&
        offset.offsetVar === '' &&
        offset.shellTop === 0 &&
        offset.shellHeight === 844 &&
        offset.paddingBottom === '300px' &&
        offset.transform === 'none' &&
        offset.headerVisualTop === 0 &&
        offset.winScrollY === 0,
      JSON.stringify(offset)
    );
    // restore
    await page.evaluate(() => window.__kb?.set(844, 0));
    await wait(300);
    const restored = await auditShell(page, width);
    check(
      label,
      '键盘收起后恢复（shell 高=视口高 / padding-bottom=0 / inset=0 / 无残留 offset）',
      restored.shell?.h === height && restored.headerTop === 0 && restored.keyboardInset === '0px',
      JSON.stringify(restored)
    );
  }

  // 9. images / manifest / viewport meta static checks
  const meta = await page.evaluate(() => ({
    viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? '',
    appleCapable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content') ?? '',
    rootHeight: Math.round(document.querySelector('.sg-app-shell')?.getBoundingClientRect().height ?? 0),
  }));
  check(
    label,
    'viewport meta 含 viewport-fit=cover 且无 interactive-widget=resizes-content（对齐 Orca）',
    meta.viewport.includes('viewport-fit=cover') && !meta.viewport.includes('interactive-widget'),
    meta.viewport
  );
  check(label, 'PWA manifest 与 apple-mobile-web-app meta 存在', meta.manifest === '/manifest.webmanifest' && meta.appleCapable === 'yes', JSON.stringify(meta));
  const manifestCheck = await page.evaluate(async () => {
    try {
      const res = await fetch('/manifest.webmanifest');
      const json = await res.json();
      return { status: res.status, display: json.display, icons: (json.icons || []).length, start: json.start_url };
    } catch (err) {
      return { error: String(err) };
    }
  });
  check(
    label,
    'manifest.webmanifest 可访问（display=standalone / icons）',
    manifestCheck.status === 200 && manifestCheck.display === 'standalone' && manifestCheck.icons >= 1,
    JSON.stringify(manifestCheck)
  );

  await page.close();
}

// 静态检查：无法在种子数据下打开的 DocPreviewModal / 改判行组件结构 + manifest 内容。
{
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const docSrc = fs.readFileSync(path.join(root, 'src/components/shared/DocPreviewModal.tsx'), 'utf8');
  check(
    'static',
    'DocPreviewModal ≤md 全屏（p-0 / rounded-none / sm: 复原）',
    docSrc.includes('p-0 sm:bg-black/55 sm:p-5') && docSrc.includes('rounded-none border-0'),
    'source classes ok'
  );
  const routeSrc = fs.readFileSync(path.join(root, 'src/features/CaptureRoutePrompt.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  check(
    'static',
    '改判行 ≤md 底部 result sheet + 关闭/操作 ≥44',
    routeSrc.includes('min-h-11 min-w-11') && cssSrc.includes('.sg-route-prompt'),
    'source classes + .sg-route-prompt ok'
  );
  check(
    'static',
    '移动端关闭 backdrop-blur 与装饰性光晕（CSS）',
    cssSrc.includes("[class*='backdrop-blur']") && cssSrc.includes('backdrop-filter: none !important'),
    'mobile perf rules present'
  );
}

await auditViewport(375, 667, '375x667');
await auditViewport(390, 844, '390x844');
await auditViewport(768, 1024, '768x1024');
await auditViewport(1440, 900, '1440x900');

console.log('\nSUMMARY', JSON.stringify(results.reduce((acc, r) => { acc[r.verdict] = (acc[r.verdict] || 0) + 1; return acc; }, {})));
await browser.close();
