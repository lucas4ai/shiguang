// 首页去拥挤 + 快捷推荐重设计（R12 / home-composer-breathing）—— 真实浏览器截图与回归验证。
//
// 运行前提：已启动验证实例（默认 http://127.0.0.1:3112）并播过首页内容
//   QA_PORT=3112 node scripts/run-verify.mjs --fresh
//   node docs/qa/scripts/seed-home-verify.mjs
//   node docs/qa/scripts/verify-home-breathing.mjs before
//   node docs/qa/scripts/verify-home-breathing.mjs after
//
// 仅访问回环地址；截图落 docs/design/ui-r12-shots/，报告落 home-breathing-verify-<phase>.json。
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(HERE, '../../design/ui-r12-shots');
mkdirSync(SHOTS, { recursive: true });

const BASE = process.env.QA_BASE_URL || 'http://127.0.0.1:3112';
const PHASE = process.argv[2] || 'after';
const CHROME_CANDIDATES = [
  'C:/Users/zhangyj/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
];
const CHROME = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!CHROME) throw new Error('找不到本机 Chromium');
const url = new URL(BASE);
if (!['127.0.0.1', 'localhost', '::1'].includes(url.hostname)) {
  throw new Error('仅允许对回环地址运行');
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const report = { base: BASE, phase: PHASE, started_at: new Date().toISOString(), checks: [], metrics: {}, screenshots: [] };

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  report.checks.push({ name, ok: Boolean(ok), detail: detail ?? null });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  →  ${JSON.stringify(detail)}`}`);
  return Boolean(ok);
}

const SCENARIOS = [
  { name: 'desktop-1440-light', width: 1440, height: 900, dark: false },
  { name: 'desktop-1440-dark', width: 1440, height: 900, dark: true },
  { name: 'desktop-1280-light', width: 1280, height: 800, dark: false },
  { name: 'desktop-1280-dark', width: 1280, height: 800, dark: true },
  { name: 'mobile-390-light', width: 390, height: 844, dark: false, mobile: true },
  { name: 'mobile-390-dark', width: 390, height: 844, dark: true, mobile: true },
  { name: 'mobile-375-light', width: 375, height: 812, dark: false, mobile: true },
  { name: 'mobile-375-dark', width: 375, height: 812, dark: true, mobile: true },
];

async function shot(page, name) {
  const file = join(SHOTS, `${PHASE}-${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(`docs/design/ui-r12-shots/${PHASE}-${name}.png`);
  console.log(`  shot → ${PHASE}-${name}.png`);
}

function homeMetrics() {
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) };
  };
  const digest = document.querySelector('[data-home-digest]');
  const facts = document.querySelector('[data-home-digest-facts]');
  const shell = document.querySelector('.sg-composer-shell');
  const main = document.querySelector('main');
  const rows = [...document.querySelectorAll('[data-home-digest-row]')].map((li) => {
    const title = li.querySelector('span.min-w-0');
    return {
      w: Math.round(li.getBoundingClientRect().width),
      h: Math.round(li.getBoundingClientRect().height),
      titleClientW: title ? Math.round(title.clientWidth) : null,
      titleScrollW: title ? Math.round(title.scrollWidth) : null,
      titleTruncated: title ? title.scrollWidth > title.clientWidth + 1 : false,
    };
  });
  return {
    digestState: digest?.getAttribute('data-home-digest'),
    digest: rect(digest),
    facts: rect(facts),
    shell: rect(shell),
    main: rect(main),
    mainScroll: main ? { scrollHeight: main.scrollHeight, clientHeight: main.clientHeight, scrollable: main.scrollHeight > main.clientHeight + 1 } : null,
    factsScroll: facts ? { scrollHeight: facts.scrollHeight, clientHeight: facts.clientHeight } : null,
    rows,
    rowsTruncated: rows.filter((r) => r.titleTruncated).length,
    docScrollW: document.documentElement.scrollWidth,
    innerW: window.innerWidth,
    innerH: window.innerHeight,
  };
}

function suggestionMetrics() {
  const box = document.querySelector('[data-composer-suggestions="true"]');
  if (!box) return { found: false };
  const chips = [...box.querySelectorAll('button[data-suggestion]')];
  const cs = (el, pseudo) => getComputedStyle(el, pseudo);
  const boxRect = box.getBoundingClientRect();
  const shellRect = document.querySelector('.sg-composer-shell')?.getBoundingClientRect();
  const chipInfos = chips.map((b) => {
    const s = cs(b);
    const dot = b.querySelector('[data-suggestion-dot]');
    const label = b.querySelector('span.truncate') || b;
    const head = label.querySelector('span.text-ink-secondary');
    const tail = label.querySelector('span.text-ink-muted');
    const ls = cs(head || label);
    const ts = tail ? cs(tail) : null;
    const r = b.getBoundingClientRect();
    return {
      label: b.getAttribute('data-suggestion'),
      template: b.getAttribute('data-suggestion-template'),
      primary: b.getAttribute('data-suggestion-primary'),
      icon: b.getAttribute('data-suggestion-icon'),
      borderWidth: s.borderTopWidth,
      borderColor: s.borderTopColor,
      backgroundColor: s.backgroundColor,
      borderRadius: s.borderRadius,
      boxShadow: s.boxShadow,
      fontSize: ls.fontSize,
      fontWeight: ls.fontWeight,
      isPrimaryStyle: false,
      headColor: ls.color,
      tailColor: ts ? ts.color : null,
      headFontSize: ls.fontSize,
      headFontWeight: ls.fontWeight,
      tailFontSize: ts ? ts.fontSize : null,
      tailFontWeight: ts ? ts.fontWeight : null,
      textContent: label.textContent,
      dot: dot
        ? {
            w: Math.round(dot.getBoundingClientRect().width),
            h: Math.round(dot.getBoundingClientRect().height),
            bg: cs(dot).backgroundColor,
            color: cs(dot).color,
            borderRadius: cs(dot).borderRadius,
            ariaHidden: dot.getAttribute('aria-hidden'),
          }
        : null,
      height: Math.round(r.height),
      rect: { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) },
      beforeInset: cs(b, '::before').inset,
      beforeHeight: cs(b, '::before').height,
    };
  });
  return {
    found: true,
    ariaLabel: box.getAttribute('aria-label'),
    role: box.getAttribute('role'),
    box: {
      borderTopWidth: cs(box).borderTopWidth,
      backgroundColor: cs(box).backgroundColor,
      borderRadius: cs(box).borderRadius,
      boxShadow: cs(box).boxShadow,
      flexWrap: cs(box).flexWrap,
      scrollbarWidth: cs(box).scrollbarWidth,
      scrollWidth: box.scrollWidth,
      clientWidth: box.clientWidth,
      rect: { top: Math.round(boxRect.top), bottom: Math.round(boxRect.bottom), left: Math.round(boxRect.left), right: Math.round(boxRect.right) },
      shellGap: shellRect ? Math.round(shellRect.top - boxRect.bottom) : null,
    },
    rows: new Set(chipInfos.map((c) => c.rect.top)).size,
    chips: chipInfos,
  };
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const pageErrors = [];
const HMR_NOISE = /WebSocket|\[vite\]|Failed to send error to Vite/;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { if (!HMR_NOISE.test(String(e))) pageErrors.push(String(e).slice(0, 300)); });
  page.on('console', (m) => { if (m.type() === 'error' && !HMR_NOISE.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 300)}`); });

  for (const sc of SCENARIOS) {
    await page.setViewport({ width: sc.width, height: sc.height, isMobile: Boolean(sc.mobile), hasTouch: Boolean(sc.mobile) });
    await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.evaluate((dark) => {
      localStorage.setItem('shiguang_theme', dark ? 'dark' : 'light');
      localStorage.removeItem('shiguang_last_view');
    }, sc.dark);
    await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await wait(800);
    await shot(page, `${sc.name}-home`);
    const hm = await page.evaluate(homeMetrics);
    let sm = await page.evaluate(suggestionMetrics);
    report.metrics[`${sc.name}-home`] = { home: hm, suggestions: sm };
    const desktop = sc.width > 767;
    console.log(`  metrics ${sc.name}-home: col=${hm.digest?.w} factsH=${hm.facts?.h} suggH=${sm.box?.rect ? Math.round(sm.box.rect.bottom - sm.box.rect.top) : null} rows=${sm.rows} composer=${hm.shell?.w}x${hm.shell?.h} truncated=${hm.rowsTruncated}`);

    if (PHASE === 'after') {
      const p = `${sc.name}-home`;
      check(`${p}: 首页有事实（今天要处理的 + 刚刚替你处理好的）`, hm.digestState === 'facts' && hm.rows.length >= 1, { state: hm.digestState, rows: hm.rows.length });
      check(`${p}: 无横向溢出（docScrollW === innerW）`, hm.docScrollW === hm.innerW, { docScrollW: hm.docScrollW, innerW: hm.innerW });
      check(`${p}: 首页一页不滚动（main 不可滚动）`, hm.mainScroll && hm.mainScroll.scrollable === false, hm.mainScroll);
      check(`${p}: composer 完整落在视口内`, hm.shell && hm.shell.bottom <= hm.innerH - 4 && hm.shell.top >= 0, { shell: hm.shell, innerH: hm.innerH });
      check(`${p}: 事实区不把 composer 顶出视口（facts 可在内部滚动）`, hm.facts && hm.facts.bottom <= hm.shell.top, { facts: hm.facts, shell: hm.shell });
      if (desktop) {
        check(`${p}: 首页内容列宽 896px（max-w-4xl）`, hm.digest.w === 896 && hm.shell.w === 896, { digestW: hm.digest.w, shellW: hm.shell.w });
        check(`${p}: 「今天要处理的」标题不再被截断`, hm.rowsTruncated === 0, hm.rows);
        check(`${p}: 推荐区单行（不折行，高 ≤ 32px）`, sm.rows === 1 && (sm.box.rect.bottom - sm.box.rect.top) <= 32, { rows: sm.rows, h: sm.box.rect.bottom - sm.box.rect.top });
      } else {
        check(`${p}: 移动端列宽贴合视口（无横向溢出）`, hm.digest.right <= hm.innerW && hm.digest.left >= 0 && hm.digest.w >= hm.innerW - 48, { digest: hm.digest, innerW: hm.innerW });
        check(`${p}: 移动端推荐区单行横滚 + 隐藏滚动条`, sm.box.flexWrap === 'nowrap' && sm.box.scrollbarWidth === 'none' && sm.box.scrollWidth > sm.box.clientWidth, { flexWrap: sm.box.flexWrap, scrollbarWidth: sm.box.scrollbarWidth, scrollWidth: sm.box.scrollWidth, clientWidth: sm.box.clientWidth });
        check(`${p}: R9/R12 视觉 32px + 44px 热区`, sm.chips.every((c) => c.height === 32 && c.beforeHeight === '44px'), sm.chips.map((c) => ({ h: c.height, beforeH: c.beforeHeight, inset: c.beforeInset })));
      }
      // 推荐区视觉（R12）
      check(`${p}: 推荐区容器仍无外框/无卡片底/无圆角`, sm.box.borderTopWidth === '0px' && sm.box.backgroundColor === 'rgba(0, 0, 0, 0)' && sm.box.borderRadius === '0px', sm.box);
      check(`${p}: 推荐区紧贴输入框上沿（gap 0–12px）`, sm.box.shellGap >= 0 && sm.box.shellGap <= 12, { gap: sm.box.shellGap });
      check(`${p}: chip = 1px 发丝线 + 无常驻底色 + 非卡片圆角`, sm.chips.every((c) => c.borderWidth === '1px' && c.backgroundColor === 'rgba(0, 0, 0, 0)' && c.borderRadius === '12px'), sm.chips.map((c) => ({ border: c.borderWidth, bg: c.backgroundColor, radius: c.borderRadius })));
      check(`${p}: chip 文案 12px / 400（head 与 tail 同档）`, sm.chips.every((c) => c.fontSize === '12px' && c.fontWeight === '400' && c.tailFontSize === '12px' && c.tailFontWeight === '400'), sm.chips.map((c) => ({ font: c.fontSize, weight: c.fontWeight, tail: c.tailFontSize })));
      const INK_SECONDARY = ['rgb(66, 66, 69)', 'rgb(229, 229, 234)'];
      const INK_MUTED = ['rgb(110, 110, 115)', 'rgb(161, 161, 166)'];
      check(`${p}: 双色调层级（head = ink-secondary，tail = ink-muted）`, sm.chips.every((c) => INK_SECONDARY.includes(c.headColor) && INK_MUTED.includes(c.tailColor) && c.headColor !== c.tailColor), sm.chips.map((c) => ({ head: c.headColor, tail: c.tailColor })).slice(0, 2));
      check(`${p}: primary 无单独高亮样式（与其余项同色同底）`, new Set(sm.chips.map((c) => `${c.borderColor}|${c.backgroundColor}|${c.backgroundColor}`)).size === 1, sm.chips.map((c) => ({ primary: c.primary, border: c.borderColor })));
      check(`${p}: 语义小圆点（6px rounded-full + 对象色，aria-hidden）`, sm.chips.every((c) => c.dot && c.dot.w === 6 && c.dot.h === 6 && parseFloat(c.dot.borderRadius) >= 6 && c.dot.ariaHidden === 'true' && c.dot.bg !== 'rgba(0, 0, 0, 0)'), sm.chips.map((c) => ({ icon: c.icon, dot: c.dot })));
      check(`${p}: aria / 测试钩子完整`, sm.role === 'group' && sm.ariaLabel === '快捷指令推荐' && sm.chips.every((c) => c.icon && c.template && c.primary === (c === sm.chips[0] ? 'true' : 'false')), { role: sm.role, aria: sm.ariaLabel, n: sm.chips.length });
      const dotColors = new Set(sm.chips.map((c) => c.dot?.bg));
      check(`${p}: 圆点按对象语义着色（不同对象不同色）`, dotColors.size >= 2, [...dotColors]);
    }

    // 待办类型页（bottom 变体 composer）：同一套 chip 在底部输入条上也要成立
    if (desktop) {
      await page.mouse.move(30, 400);
      await wait(350);
      await page.evaluate(() => document.querySelector('button[aria-label="待办"]')?.click());
    } else {
      await page.evaluate(() => {
        [...document.querySelectorAll('nav button')].find((b) => b.textContent.includes('待办'))?.click();
      });
    }
    await wait(800);
    if (desktop) {
      await page.mouse.move(900, 300);
      await wait(400);
    }
    await shot(page, `${sc.name}-todo`);
    const tm = await page.evaluate(suggestionMetrics);
    report.metrics[`${sc.name}-todo`] = { suggestions: tm };
    if (PHASE === 'after') {
      const p = `${sc.name}-todo`;
      check(`${p}: bottom 变体推荐区无外框 / chip 发丝线 + 圆点`, tm.found && tm.box.borderTopWidth === '0px' && tm.box.backgroundColor === 'rgba(0, 0, 0, 0)' && tm.chips.every((c) => c.borderWidth === '1px' && c.dot && c.dot.w === 6), { box: tm.box?.borderTopWidth, chips: tm.chips?.length });
      check(`${p}: bottom 变体单行横滚、无 scrollbar`, tm.box.flexWrap === 'nowrap' && tm.box.scrollbarWidth === 'none', { flexWrap: tm.box.flexWrap, scrollbarWidth: tm.box.scrollbarWidth });
      check(`${p}: bottom 变体 12px/400 + 双色调`, tm.chips.every((c) => c.fontSize === '12px' && c.fontWeight === '400' && (c.tailColor === 'rgb(110, 110, 115)' || c.tailColor === 'rgb(161, 161, 166)')), tm.chips.map((c) => ({ font: c.fontSize, weight: c.fontWeight, tail: c.tailColor })).slice(0, 2));
    }
  }

  // hover / focus 才有轻填充（桌面浅色 + 深色）
  for (const sc of [SCENARIOS[0], SCENARIOS[1]]) {
    await page.setViewport({ width: sc.width, height: sc.height });
    await page.evaluate((dark) => localStorage.setItem('shiguang_theme', dark ? 'dark' : 'light'), sc.dark);
    await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
    await wait(600);
    const chip = await page.$('[data-suggestion]');
    const box = await chip.boundingBox();
    const before = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector('[data-suggestion]'));
      return { bg: s.backgroundColor, border: s.borderTopColor };
    });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await wait(260);
    const hover = await page.evaluate(() => {
      const s = getComputedStyle(document.querySelector('[data-suggestion]'));
      return { bg: s.backgroundColor, border: s.borderTopColor };
    });
    report.metrics[`${sc.name}-hover`] = { before, hover };
    if (PHASE === 'after') {
      check(`${sc.name}: hover 才出现轻填充 + 发丝线加深`, hover.bg !== before.bg && hover.bg !== 'rgba(0, 0, 0, 0)' && hover.border !== before.border, { before, hover });
    }
  }

  // 点击只填模板并聚焦，不自动提交（桌面 1440 + 移动 390）
  if (PHASE === 'after') {
    for (const sc of [SCENARIOS[0], SCENARIOS[4]]) {
      await page.setViewport({ width: sc.width, height: sc.height, isMobile: Boolean(sc.mobile), hasTouch: Boolean(sc.mobile) });
      await page.evaluate((dark) => localStorage.setItem('shiguang_theme', dark ? 'dark' : 'light'), sc.dark);
      await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
      await wait(700);
      const before = await page.evaluate(() => ({
        count: document.querySelectorAll('[data-home-digest-row]').length,
        text: document.querySelector('textarea')?.value ?? '',
      }));
      const target = await page.$('[data-suggestion]');
      const expected = await page.evaluate(() => document.querySelector('[data-suggestion]')?.getAttribute('data-suggestion-template'));
      await target.click();
      await wait(350);
      const after = await page.evaluate(() => ({
        count: document.querySelectorAll('[data-home-digest-row]').length,
        text: document.querySelector('textarea')?.value ?? '',
        focused: document.activeElement?.tagName === 'TEXTAREA',
      }));
      check(`${sc.name}: click 填入模板并聚焦且未提交`, after.text === expected && after.focused && after.count === before.count, { expected, before, after });
    }
  }

  check('全程 0 页面错误 / console error', pageErrors.length === 0, pageErrors);
} finally {
  await browser.close();
}
const reportFile = join(SHOTS, `home-breathing-verify-${PHASE}.json`);
writeFileSync(reportFile, JSON.stringify(report, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${PHASE}: ${results.length - failed.length}/${results.length} checks passed; report → ${reportFile}`);
if (failed.length) process.exitCode = 1;
