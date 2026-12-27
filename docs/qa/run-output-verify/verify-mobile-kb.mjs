// 移动端键盘适配（ADR-020 / Orca mobile-web inset 模型）专用 DOM 断言（零截图）。
// 覆盖：390×844 / 375×667 模拟 visualViewport 键盘 300px（844→544 / 667→367）：
//   - --keyboard-inset ≈ 300，app shell 高度保持 100dvh 不变（padding-bottom = 300 过渡）
//   - header rect.top 不动、文档/window scrollY 全程 0
//   - 内容区可滚动；聚焦底部列表项后只滚它所在的滚动容器，元素进入可视带（bottom ≤ 键盘上沿）
//   - offsetTop 折进键盘高度公式、不 translate
//   - 键盘收起 padding-bottom 回 0 且不做多余滚动
//   - 桌面 1440×900 无回归
// 需先在 http://127.0.0.1:3300 启动服务（pnpm dev + 种子数据目录）。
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

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});

const FAKE_VV = () => {
  const listeners = { resize: [], scroll: [] };
  const state = { height: null, offsetTop: 0, scale: 1 };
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
      return state.scale;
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
    set(height, offsetTop = 0, scale = 1) {
      state.height = height;
      state.offsetTop = offsetTop;
      state.scale = scale;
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
  const mobile = width < 768;
  await page.setViewport({ width, height, isMobile: mobile, hasTouch: mobile });
  if (mobile) await page.setUserAgent(IPHONE_UA);
  await page.evaluateOnNewDocument(FAKE_VV);
  await page.evaluateOnNewDocument((lastView) => {
    try {
      localStorage.clear();
      localStorage.setItem('shiguang_last_view', lastView);
    } catch {}
  }, options.lastView ?? 'event');
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('textarea', { timeout: 30000 });
  await wait(1500);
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

async function auditMobileKeyboard(width, height) {
  const scope = `${width}x${height}`;
  const kbHeight = 300;
  const visibleBottom = height - kbHeight;
  const page = await openPage(width, height, { lastView: 'event' });

  const before = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shell = visibleAll('.sg-app-shell')[0];
      const header = visibleAll('header')[0];
      const cs = getComputedStyle(shell);
      return {
        shellH: Math.round(shell.getBoundingClientRect().height),
        shellTop: Math.round(shell.getBoundingClientRect().top),
        paddingBottom: cs.paddingBottom,
        transition: cs.transitionProperty,
        duration: cs.transitionDuration,
        transform: cs.transform,
        headerTop: Math.round(header.getBoundingClientRect().top),
        inset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
        winScrollY: window.scrollY,
        docScrollTop: document.documentElement.scrollTop,
        bodyOverflow: getComputedStyle(document.body).overflow,
      };
    },
    visibleFn
  );
  check(
    scope,
    '键盘前：shell=100dvh / padding-bottom=0 / --keyboard-inset=0 / header top=0 / 无文档滚动',
    before.shellH === height &&
      before.shellTop === 0 &&
      before.paddingBottom === '0px' &&
      before.inset === '0px' &&
      before.headerTop === 0 &&
      before.winScrollY === 0 &&
      before.docScrollTop === 0 &&
      before.bodyOverflow === 'hidden',
    JSON.stringify(before)
  );
  check(
    scope,
    'shell padding-bottom 有 ~220ms 过渡（不是瞬跳 / 不改 root 高度）',
    before.transition.includes('padding-bottom') && before.duration.includes('0.22s') && before.transform === 'none',
    JSON.stringify({ transition: before.transition, duration: before.duration, transform: before.transform })
  );

  // 模拟键盘弹起 300px：innerHeight 不变（resizes-visual），只缩 visualViewport.height。
  await page.evaluate(({ h }) => window.__kb?.set(h, 0), { h: visibleBottom });
  await wait(400);

  const kb = await page.evaluate(
    (visibleSrc, expectedBottom) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shell = visibleAll('.sg-app-shell')[0];
      const header = visibleAll('header')[0];
      const tabbar = visibleAll('[data-mobile-tabbar]')[0];
      const composer = visibleAll('.sg-composer-shell').pop();
      const rect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) };
      };
      return {
        inset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
        shell: rect(shell),
        paddingBottom: getComputedStyle(shell).paddingBottom,
        header: rect(header),
        tabbar: rect(tabbar),
        composer: rect(composer),
        expectedBottom,
        winScrollY: window.scrollY,
        docScrollTop: document.documentElement.scrollTop,
        appHeightVar: getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim(),
        offsetVar: getComputedStyle(document.documentElement).getPropertyValue('--app-offset-top').trim(),
      };
    },
    visibleFn,
    visibleBottom
  );
  check(
    scope,
    `键盘弹起 300：--keyboard-inset=300px / shell 高度仍=${height}（未变形）/ padding-bottom=300px`,
    kb.inset === '300px' &&
      kb.paddingBottom === '300px' &&
      kb.shell?.h === height &&
      kb.shell?.top === 0 &&
      kb.appHeightVar === '' &&
      kb.offsetVar === '',
    JSON.stringify(kb)
  );
  check(
    scope,
    'header 位置不动（top=0）且 window.scrollY=0 / doc.scrollTop=0 全程',
    kb.header?.top === 0 && kb.winScrollY === 0 && kb.docScrollTop === 0,
    JSON.stringify({ header: kb.header, winScrollY: kb.winScrollY, docScrollTop: kb.docScrollTop })
  );
  check(
    scope,
    `内容区与 composer 被抬到键盘上方（tabbar.bottom=${visibleBottom} / composer.bottom ≤ ${visibleBottom}）`,
    kb.tabbar?.bottom === visibleBottom && kb.composer && kb.composer.bottom <= visibleBottom && kb.composer.top >= kb.header.bottom,
    JSON.stringify({ tabbar: kb.tabbar, composer: kb.composer })
  );

  // 内容区可滚动 + 聚焦底部列表项：用 preventScroll 屏蔽浏览器默认滚动，只验证我们的 reveal。
  const reveal = await page.evaluate(
    (visibleSrc, expectedBottom) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const pane = visibleAll('.sg-view-pane')[0];
      const scroller = pane
        ? Array.from(pane.querySelectorAll('*')).find((el) => {
            const s = getComputedStyle(el);
            return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
          })
        : null;
      if (!scroller) return { found: false };
      scroller.scrollTop = 0;
      const rows = visibleAll('[data-object-row]').filter(
        (row) => scroller.contains(row) && !row.closest('[data-open="false"]')
      );
      const rowsBefore = rows.length;
      const lastRow = rows[rows.length - 1];
      const target =
        (lastRow && (lastRow.matches('button, [tabindex]') ? lastRow : lastRow.querySelector('button, a[href], [tabindex]'))) ||
        Array.from(scroller.querySelectorAll('button, a[href], [tabindex]')).pop();
      if (!target) return { found: false, rowsBefore, scrollable: scroller.scrollHeight > scroller.clientHeight };
      const scrollTopBefore = scroller.scrollTop;
      const targetBottomBefore = Math.round(target.getBoundingClientRect().bottom);
      target.focus({ preventScroll: true });
      return {
        found: true,
        rowsBefore,
        scrollable: scroller.scrollHeight > scroller.clientHeight,
        scrollTopBefore,
        targetBottomBefore,
        targetTag: target.tagName,
        activeIsTarget: document.activeElement === target,
      };
    },
    visibleFn,
    visibleBottom
  );
  await wait(350);
  const afterReveal = await page.evaluate(
    (visibleSrc, expectedBottom) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const active = document.activeElement;
      const header = visibleAll('header')[0];
      const scroller = active ? active.closest('.sg-view-pane')?.querySelector('*') : null;
      // 重新找唯一滚动容器（同 reveal 查询）
      const pane = visibleAll('.sg-view-pane')[0];
      const scrollEl = pane
        ? Array.from(pane.querySelectorAll('*')).find((el) => {
            const s = getComputedStyle(el);
            return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
          })
        : null;
      void scroller;
      if (!scrollEl || !active) return { missing: true };
      const ar = active.getBoundingClientRect();
      const sr = scrollEl.getBoundingClientRect();
      return {
        scrollTop: Math.round(scrollEl.scrollTop),
        scrollMax: Math.round(scrollEl.scrollHeight - scrollEl.clientHeight),
        activeTag: active.tagName,
        activeBottom: Math.round(ar.bottom),
        activeTop: Math.round(ar.top),
        scrollerBottom: Math.round(sr.bottom),
        expectedBottom,
        headerTop: Math.round(header.getBoundingClientRect().top),
        winScrollY: window.scrollY,
        docScrollTop: document.documentElement.scrollTop,
      };
    },
    visibleFn,
    visibleBottom
  );
  check(
    scope,
    '内容区可滚动，聚焦底部列表项后只滚其滚动容器（scrollTop>0）、元素进入可视带（bottom ≤ 键盘上沿）',
    reveal.found &&
      reveal.scrollable &&
      reveal.activeIsTarget &&
      afterReveal.scrollTop > reveal.scrollTopBefore &&
      afterReveal.scrollTop <= afterReveal.scrollMax &&
      afterReveal.activeBottom <= visibleBottom &&
      afterReveal.activeBottom <= afterReveal.scrollerBottom + 1 &&
      afterReveal.activeTop >= 0 &&
      afterReveal.headerTop === 0 &&
      afterReveal.winScrollY === 0 &&
      afterReveal.docScrollTop === 0,
    JSON.stringify({ reveal, afterReveal })
  );

  // offsetTop > 0：Orca pOe 把 offsetTop 折进 kb；不 translate 根容器。
  await page.evaluate(({ h }) => window.__kb?.set(h, 0), { h: visibleBottom });
  await page.evaluate(({ h, off }) => window.__kb?.set(h, off), { h: height - kbHeight - 80, off: 80 });
  await wait(320);
  const offset = await page.evaluate(() => {
    const shell = document.querySelector('.sg-app-shell');
    const cs = getComputedStyle(shell);
    return {
      inset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
      paddingBottom: cs.paddingBottom,
      transform: cs.transform,
      shellTop: Math.round(shell.getBoundingClientRect().top),
      shellH: Math.round(shell.getBoundingClientRect().height),
      winScrollY: window.scrollY,
    };
  });
  check(
    scope,
    'offsetTop=80 折进 kb（844-(464+80)=300）：inset=300 / 不 translate（transform=none, top=0）',
    offset.inset === '300px' &&
      offset.paddingBottom === '300px' &&
      offset.transform === 'none' &&
      offset.shellTop === 0 &&
      offset.shellH === height &&
      offset.winScrollY === 0,
    JSON.stringify(offset)
  );

  // 键盘收起：padding-bottom 回 0；不做多余滚动（scrollTop 不变）。
  const scrollBeforeClose = afterReveal.scrollTop;
  await page.evaluate(({ h }) => window.__kb?.set(h, 0), { h: height });
  await wait(380);
  const restored = await page.evaluate(
    (visibleSrc, prevScroll) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shell = visibleAll('.sg-app-shell')[0];
      const header = visibleAll('header')[0];
      const pane = visibleAll('.sg-view-pane')[0];
      const scrollEl = pane
        ? Array.from(pane.querySelectorAll('*')).find((el) => {
            const s = getComputedStyle(el);
            return s.overflowY === 'auto' && el.getBoundingClientRect().height > 80;
          })
        : null;
      return {
        inset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
        paddingBottom: getComputedStyle(shell).paddingBottom,
        shellH: Math.round(shell.getBoundingClientRect().height),
        shellTop: Math.round(shell.getBoundingClientRect().top),
        headerTop: Math.round(header.getBoundingClientRect().top),
        scrollTop: scrollEl ? Math.round(scrollEl.scrollTop) : null,
        maxScroll: scrollEl ? Math.round(scrollEl.scrollHeight - scrollEl.clientHeight) : null,
        prevScroll,
        winScrollY: window.scrollY,
        docScrollTop: document.documentElement.scrollTop,
      };
    },
    visibleFn,
    scrollBeforeClose
  );
  check(
    scope,
    '键盘收起：padding-bottom=0 / inset=0 / shell 仍=full / 不做多余滚动（仅浏览器按新 maxScroll 钳制）',
    restored.inset === '0px' &&
      restored.paddingBottom === '0px' &&
      restored.shellH === height &&
      restored.shellTop === 0 &&
      restored.headerTop === 0 &&
      restored.scrollTop === Math.min(restored.prevScroll, restored.maxScroll) &&
      restored.winScrollY === 0 &&
      restored.docScrollTop === 0,
    JSON.stringify(restored)
  );

  await page.close();
}

async function auditDesktop() {
  const scope = '1440x900';
  const page = await openPage(1440, 900, { lastView: 'capture' });
  const data = await page.evaluate(
    (visibleSrc) => {
      // eslint-disable-next-line no-new-func
      const { visibleAll } = new Function(`${visibleSrc}; return { visibleAll };`)();
      const shell = visibleAll('.sg-app-shell')[0];
      const header = visibleAll('header')[0];
      const aside = visibleAll('aside')[0];
      const composer = visibleAll('[data-scope-kind="home"] .sg-composer-shell').pop();
      const cs = getComputedStyle(shell);
      return {
        shellH: Math.round(shell.getBoundingClientRect().height),
        shellPaddingBottom: cs.paddingBottom,
        transform: cs.transform,
        inset: getComputedStyle(document.documentElement).getPropertyValue('--keyboard-inset').trim(),
        headerTop: Math.round(header.getBoundingClientRect().top),
        asideW: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
        composerBottom: composer ? Math.round(composer.getBoundingClientRect().bottom) : null,
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        winScrollY: window.scrollY,
      };
    },
    visibleFn
  );
  check(
    scope,
    '桌面无回归：shell=900 / padding-bottom=0 / inset=0 / transform none / 侧栏 64 / composer 在视口内',
    data.shellH === 900 &&
      data.shellPaddingBottom === '0px' &&
      data.inset === '0px' &&
      data.transform === 'none' &&
      data.headerTop === 0 &&
      data.asideW === 64 &&
      data.composerBottom != null &&
      data.composerBottom <= 900 &&
      !data.overflow &&
      data.winScrollY === 0,
    JSON.stringify(data)
  );
  await page.close();
}

await auditMobileKeyboard(390, 844);
await auditMobileKeyboard(375, 667);
await auditDesktop();

console.log(
  '\nSUMMARY',
  JSON.stringify(
    results.reduce((acc, r) => {
      acc[r.verdict] = (acc[r.verdict] || 0) + 1;
      return acc;
    }, {})
  )
);
const failed = results.filter((r) => r.verdict === 'FAIL');
if (failed.length) process.exitCode = 1;
await browser.close();
