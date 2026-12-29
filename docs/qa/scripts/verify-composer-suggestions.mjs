// 输入框上方快捷推荐样式收敛 —— 真实浏览器截图与回归验证（R10 / composer-suggestions-quiet）。
//
// 运行前提：已启动验证实例（默认 http://127.0.0.1:3112）
//   QA_PORT=3112 node scripts/run-verify.mjs --fresh
//   node docs/qa/scripts/verify-composer-suggestions.mjs before
//   node docs/qa/scripts/verify-composer-suggestions.mjs after
//
// 仅访问回环地址；截图落 docs/design/ui-r10-shots/，报告落 composer-suggestions-verify.json。
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const puppeteer = require('C:/Users/zhangyj/AppData/Roaming/npm/node_modules/puppeteer-core');

const HERE = dirname(fileURLToPath(import.meta.url));
const SHOTS = resolve(HERE, '../../design/ui-r10-shots');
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
  { name: 'mobile-390-light', width: 390, height: 844, dark: false },
  { name: 'mobile-390-dark', width: 390, height: 844, dark: true },
  { name: 'mobile-375-light', width: 375, height: 812, dark: false },
  { name: 'mobile-375-dark', width: 375, height: 812, dark: true },
];

async function shot(page, name) {
  const file = join(SHOTS, `${PHASE}-${name}.png`);
  await page.screenshot({ path: file });
  report.screenshots.push(`docs/design/ui-r10-shots/${PHASE}-${name}.png`);
  console.log(`  shot → ${PHASE}-${name}.png`);
}

function metricsScript() {
  const box = document.querySelector('[data-composer-suggestions="true"]');
  if (!box) return { found: false };
  const chips = Array.from(box.querySelectorAll('button[data-suggestion]'));
  const cs = (el, pseudo) => getComputedStyle(el, pseudo);
  const boxStyle = cs(box);
  const bar = document.querySelector('.sg-composer-shell');
  const boxRect = box.getBoundingClientRect();
  const barRect = bar?.getBoundingClientRect();
  const chipInfos = chips.map((b) => {
    const s = cs(b);
    const label = b.querySelector('span:last-child') || b;
    const ls = cs(label);
    const r = b.getBoundingClientRect();
    return {
      label: b.getAttribute('data-suggestion'),
      template: b.getAttribute('data-suggestion-template'),
      primary: b.getAttribute('data-suggestion-primary'),
      borderWidth: s.borderTopWidth,
      borderBottomWidth: s.borderTopWidth,
      backgroundColor: s.backgroundColor,
      borderRadius: s.borderRadius,
      boxShadow: s.boxShadow,
      fontSize: ls.fontSize,
      fontWeight: ls.fontWeight,
      color: ls.color,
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
      borderTopWidth: boxStyle.borderTopWidth,
      borderBottomWidth: boxStyle.borderTopWidth,
      backgroundColor: boxStyle.backgroundColor,
      borderRadius: boxStyle.borderRadius,
      boxShadow: boxStyle.boxShadow,
      flexWrap: boxStyle.flexWrap,
      overflowX: boxStyle.overflowX,
      scrollbarWidth: boxStyle.scrollbarWidth,
      scrollWidth: box.scrollWidth,
      clientWidth: box.clientWidth,
      rect: { top: Math.round(boxRect.top), bottom: Math.round(boxRect.bottom), left: Math.round(boxRect.left), right: Math.round(boxRect.right) },
      shellGap: barRect ? Math.round(barRect.top - boxRect.bottom) : null,
    },
    chips: chipInfos,
    textareaValue: document.querySelector('textarea')?.value ?? null,
  };
}

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const page = await browser.newPage();
const HMR_NOISE = /WebSocket|\[vite\]|Failed to send error to Vite/;
const pageErrors = [];
  page.on('pageerror', (e) => { if (!HMR_NOISE.test(String(e))) pageErrors.push(String(e).slice(0, 300)); });
  page.on('console', (m) => {
    if (m.type() === 'error' && !HMR_NOISE.test(m.text())) pageErrors.push(`console: ${m.text().slice(0, 300)}`);
  });

  for (const sc of SCENARIOS) {
    await page.setViewport({ width: sc.width, height: sc.height });
    await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.evaluate((dark) => {
      localStorage.setItem('shiguang_theme', dark ? 'dark' : 'light');
      localStorage.removeItem('shiguang_last_view');
    }, sc.dark);
    await page.reload({ waitUntil: 'networkidle2', timeout: 30000 });
    await wait(700);
    await shot(page, `${sc.name}-home`);
    const m = await page.evaluate(metricsScript);
    report.metrics[`${sc.name}-home`] = m;
    console.log(`  metrics ${sc.name}-home: chips=${m.chips?.length}, boxBorder=${m.box?.borderTopWidth}, boxBg=${m.box?.backgroundColor}, chipFont=${m.chips?.[0]?.fontSize}/${m.chips?.[0]?.fontWeight}, chipBorder=${m.chips?.[0]?.borderWidth}, chipBg=${m.chips?.[0]?.backgroundColor}`);

    if (PHASE === 'after') {
      const p = `${sc.name}-home`;
      check(`${p}: 推荐区存在且 aria/role 完整`, m.found && m.ariaLabel === '快捷指令推荐' && m.role === 'group', { ariaLabel: m.ariaLabel, role: m.role });
      check(`${p}: 推荐区无外框/无卡片底/无圆角`, m.box.borderTopWidth === '0px' && m.box.backgroundColor === 'rgba(0, 0, 0, 0)' && m.box.borderRadius === '0px', m.box);
      check(`${p}: 推荐区紧贴输入框上沿且在其外部上方`, m.box.shellGap >= 0 && m.box.shellGap <= 12, { shellGap: m.box.shellGap });
      check(`${p}: 移动端单行不换行、隐藏滚动条`, sc.width > 767 || (m.box.flexWrap === 'nowrap' && m.box.scrollbarWidth === 'none'), { flexWrap: m.box.flexWrap, scrollbarWidth: m.box.scrollbarWidth, scrollWidth: m.box.scrollWidth, clientWidth: m.box.clientWidth });
      check(`${p}: 无 chip 描边/卡片底`, m.chips.every((c) => c.borderWidth === '0px' && c.backgroundColor === 'rgba(0, 0, 0, 0)' && c.boxShadow === 'none'), m.chips.map((c) => ({ border: c.borderWidth, bg: c.backgroundColor, shadow: c.boxShadow })));
      check(`${p}: 最小档 12px + 常规字重`, m.chips.every((c) => c.fontSize === '12px' && c.fontWeight === '400'), m.chips.map((c) => ({ font: c.fontSize, weight: c.fontWeight })));
      check(`${p}: primary 与其他项无高亮差异`, new Set(m.chips.map((c) => `${c.color}|${c.backgroundColor}|${c.fontWeight}`)).size === 1, m.chips.map((c) => ({ primary: c.primary, color: c.color, bg: c.backgroundColor })));
      check(`${p}: 字色为弱化 token`, m.chips.every((c) => c.color === 'rgb(110, 110, 115)' || c.color === 'rgb(161, 161, 166)'), m.chips.map((c) => c.color));
      if (sc.width <= 767) {
        check(`${p}: R9 视觉 32px + ::before 44px 热区`, m.chips.every((c) => c.height === 32 && c.beforeInset.includes('-6px')), m.chips.map((c) => ({ height: c.height, beforeInset: c.beforeInset })));
      }
    }

    // 对象类型页（bottom 变体 composer）：先展开侧栏并进入「待办」类型页。
    if (sc.width > 767) {
      await page.mouse.move(30, 400);
      await wait(350);
      await page.evaluate(() => document.querySelector('button[aria-label="待办"]')?.click());
    } else {
      await page.evaluate(() => {
        Array.from(document.querySelectorAll('nav button')).find((b) => b.textContent.includes('待办'))?.click();
      });
    }
    await wait(800);
    if (sc.width > 767) {
      await page.mouse.move(900, 300);
      await wait(400);
    }
    await shot(page, `${sc.name}-todo`);
    const tm = await page.evaluate(metricsScript);
    report.metrics[`${sc.name}-todo`] = tm;
    if (PHASE === 'after') {
      const p = `${sc.name}-todo`;
      check(`${p}: bottom 变体推荐区无外框/卡片底`, tm.found && tm.box.borderTopWidth === '0px' && tm.box.backgroundColor === 'rgba(0, 0, 0, 0)' && tm.box.borderRadius === '0px', tm.box);
      check(`${p}: bottom 变体单行横滚、无 chip 描边`, tm.box.flexWrap === 'nowrap' && tm.box.scrollbarWidth === 'none' && tm.chips.every((c) => c.borderWidth === '0px' && c.backgroundColor === 'rgba(0, 0, 0, 0)'), { flexWrap: tm.box.flexWrap, chips: tm.chips.length });
      check(`${p}: bottom 变体 12px/400 弱化色`, tm.chips.every((c) => c.fontSize === '12px' && c.fontWeight === '400' && (c.color === 'rgb(110, 110, 115)' || c.color === 'rgb(161, 161, 166)')), tm.chips.map((c) => ({ font: c.fontSize, weight: c.fontWeight, color: c.color })));
    }
  }

  // 桌面 + 移动：点 chip 只填模板并聚焦，不自动提交
  if (PHASE === 'after') {
    for (const sc of [SCENARIOS[0], SCENARIOS[2]]) {
      await page.setViewport({ width: sc.width, height: sc.height });
      await page.evaluate((dark) => localStorage.setItem('shiguang_theme', dark ? 'dark' : 'light'), sc.dark);
      await page.goto(BASE, { waitUntil: 'networkidle2', timeout: 30000 });
      await wait(600);
      const before = await page.evaluate(() => ({
        count: document.querySelectorAll('[data-object-row]').length,
        text: document.querySelector('textarea')?.value ?? '',
      }));
      const target = await page.$('[data-suggestion]');
      const expected = await page.evaluate(() => document.querySelector('[data-suggestion]')?.getAttribute('data-suggestion-template'));
      await target.click();
      await wait(350);
      const after = await page.evaluate(() => ({
        count: document.querySelectorAll('[data-object-row]').length,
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
const reportFile = join(SHOTS, `composer-suggestions-verify-${PHASE}.json`);
writeFileSync(reportFile, JSON.stringify(report, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${PHASE}: ${results.length - failed.length}/${results.length} checks passed; report → ${reportFile}`);
if (failed.length) process.exitCode = 1;
