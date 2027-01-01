/**
 * Item 147 验收脚本共享执行壳（harness.mjs）。
 *
 * 职责：
 *  - 独立端口 + 隔离 SHIGUANG_DATA_DIR 启动 `server.js`（缺 `server.js` 时自动 `pnpm build`）；
 *  - 调用 `scenarios/seed.mjs` 灌入隔离种子；
 *  - headless Chrome + CDP 客户端（evaluate 带「可见 pane 作用域」助手，避免 keep-alive 隐藏面板污染）；
 *  - 断言记录器：ok/fail 明细 + metrics.json + 截图；`--fail-baseline` 只报告不非零退出。
 *
 * 用法约定（每个 verify-v3-*.mjs）：
 *   const h = await createHarness({ key: 'viewset', outDir, accKey: 'acc147-viewset' });
 *   h.report.check('viewset', '默认视图集 == table', ok, detail);
 *   await h.browser.shot('01-todo-default');
 *   await h.finish();   // 写 metrics.json + 退出码
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { seedAcceptance } from './seed.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv = process.argv.slice(2)) {
  const args = argv;
  const arg = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] ?? fallback : fallback;
  };
  const flag = (name) => args.includes(name);
  return { arg, flag };
}

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

async function ensureServerJs(root) {
  if (fs.existsSync(path.join(root, 'server.js'))) return;
  console.log('[acc] server.js 缺失，先执行 pnpm build …');
  const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const built = spawnSync(pnpm, ['build'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (built.status !== 0 || !fs.existsSync(path.join(root, 'server.js'))) {
    throw new Error('server.js 不存在且 pnpm build 失败：请先手动 pnpm build');
  }
}

async function waitForServer(url) {
  for (let i = 0; i < 160; i += 1) {
    try {
      const res = await fetch(`${url}/api/repo/objects`);
      if (res.ok) return true;
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error(`server not ready at ${url}`);
}

async function startIsolatedServer({ root }) {
  await ensureServerJs(root);
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const port = 4100 + Math.floor(Math.random() * 600);
    const baseUrl = `http://127.0.0.1:${port}`;
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-acc147-data-'));
    const proc = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: {
        ...process.env,
        PORT: String(port),
        HOST: '127.0.0.1',
        NODE_ENV: 'production',
        SHIGUANG_DATA_DIR: dataDir,
        APP_URL: baseUrl,
      },
      stdio: 'ignore',
    });
    try {
      await waitForServer(baseUrl);
      return { baseUrl, dataDir, proc, port };
    } catch (err) {
      lastErr = err;
      try {
        proc.kill();
      } catch {
        /* ignore */
      }
    }
  }
  throw lastErr ?? new Error('failed to start isolated server');
}

const PRELUDE = `
const __sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const __ap = () => document.querySelector('.sg-view-pane:not([hidden])') || document.body;
const __g = (sel, root) => (root || document).querySelector(sel);
const __ga = (sel, root) => [...(root || document).querySelectorAll(sel)];
const __q = (sel) => __ap().querySelector(sel);
const __qa = (sel) => [...__ap().querySelectorAll(sel)];
const __vis = (el) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
};
`;

class Browser {
  constructor({ ws, baseUrl, outDir, accKey, report }) {
    this.ws = ws;
    this.baseUrl = baseUrl;
    this.outDir = outDir;
    this.accKey = accKey;
    this.report = report;
    this.nextId = 1;
    this.pending = new Map();
    this.shots = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  async evaluate(expression) {
    const wrapped = `(() => {\n${PRELUDE}\nreturn (${expression});\n})()`;
    const result = await this.send('Runtime.evaluate', {
      expression: wrapped,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      const desc =
        result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? 'unknown';
      throw new Error(`eval failed: ${desc}\n--- expr ---\n${expression.slice(0, 600)}`);
    }
    return result.result?.value;
  }

  async shot(name, note) {
    try {
      const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(this.outDir, `${name}.png`), Buffer.from(data, 'base64'));
      this.shots.push({ name, note: note ?? '' });
      this.report.shots.push({ name, note: note ?? '' });
      return name;
    } catch (err) {
      this.report.shots.push({ name, note: `screenshot failed: ${err.message}` });
      return null;
    }
  }

  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    await sleep(420);
  }

  async dismissToast() {
    for (let i = 0; i < 3; i += 1) {
      const n = await this.evaluate(`(() => {
        for (const b of __ga('[data-toast-expand][aria-expanded="false"]')) b.click();
        for (const b of __ga('[data-toast-dismiss], button[aria-label="关闭提示"]')) b.click();
        return __ga('[data-toast]').length;
      })()`);
      if (!n) break;
      await sleep(180);
    }
  }

  async navigate(tag = '') {
    const url = `${this.baseUrl}/?${this.accKey}=${encodeURIComponent(tag)}&t=${Date.now()}`;
    await this.send('Page.navigate', { url });
    await sleep(2600);
    await this.dismissToast();
  }

  async reload() {
    await this.send('Page.reload', { ignoreCache: true });
    await sleep(2400);
    await this.dismissToast();
  }

  async rect(selector, scoped = true) {
    const fn = scoped ? '__q' : '__g';
    return this.evaluate(`(() => {
      const el = ${fn}(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2, right: r.right, bottom: r.bottom };
    })()`);
  }

  async moveTo(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    await sleep(120);
  }

  /**
   * hover 元素（Item 161 口径校准）：落点取「元素矩形 ∩ 视口」的可视点（留 4px 安全边距）。
   * 宽表（tableW > 2×视口）下整行 `<tr>` 的矩形中心 x 落在视口外，CDP mouseMoved 不会派发
   * 任何事件（`:hover` 物理不可达）；元素完全可见时结果与旧「矩形中心」等价。
   * 返回 rect + `hover` 落点信息（`clamped` 标明是否发生可视点换算）。
   */
  async hoverSelector(selector, scoped = true) {
    const r = await this.rect(selector, scoped);
    if (!r) return null;
    const vp = await this.evaluate(`({ w: window.innerWidth, h: window.innerHeight })`);
    const pad = 4;
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    const left = Math.max(r.x, pad);
    const top = Math.max(r.y, pad);
    const right = Math.min(r.right, vp.w - pad);
    const bottom = Math.min(r.bottom, vp.h - pad);
    let x;
    let y;
    if (right - left > 0 && bottom - top > 0) {
      x = (left + right) / 2;
      y = (top + bottom) / 2;
    } else {
      x = clamp(r.cx, pad, vp.w - pad);
      y = clamp(r.cy, pad, vp.h - pad);
    }
    const clamped = Math.abs(x - r.cx) > 0.5 || Math.abs(y - r.cy) > 0.5;
    await this.moveTo(x, y);
    await sleep(260);
    return {
      ...r,
      hover: { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, clamped, viewport: vp },
    };
  }

  async clickAt(x, y, { button = 'left', clickCount = 1 } = {}) {
    await this.moveTo(x, y);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button,
      buttons: button === 'left' ? 1 : button === 'right' ? 2 : 0,
      clickCount,
    });
    await sleep(60);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button,
      buttons: 0,
      clickCount,
    });
    await sleep(240);
  }

  async clickSelector(selector, { scoped = true, settle = 320 } = {}) {
    const fn = scoped ? '__q' : '__g';
    const ok = await this.evaluate(`(() => {
      const el = ${fn}(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    if (ok) await sleep(settle);
    return Boolean(ok);
  }

  async realClickSelector(selector, { scoped = true, settle = 300, button = 'left' } = {}) {
    const r = await this.rect(selector, scoped);
    if (!r) return false;
    await this.clickAt(r.cx, r.cy, { button });
    await sleep(settle);
    return true;
  }

  async dblClickSelector(selector, { scoped = true, settle = 320 } = {}) {
    const r = await this.rect(selector, scoped);
    if (!r) return false;
    await this.clickAt(r.cx, r.cy, { clickCount: 1 });
    await this.clickAt(r.cx, r.cy, { clickCount: 2 });
    await sleep(settle);
    return true;
  }

  async rightClickSelector(selector, { scoped = true, settle = 320 } = {}) {
    const r = await this.rect(selector, scoped);
    if (!r) return false;
    await this.clickAt(r.cx, r.cy, { button: 'right' });
    await sleep(settle);
    return true;
  }

  async pressKey(key, { modifiers = 0 } = {}) {
    const map = {
      Enter: { code: 'Enter', keyCode: 13 },
      Escape: { code: 'Escape', keyCode: 27 },
      Tab: { code: 'Tab', keyCode: 9 },
      ArrowRight: { code: 'ArrowRight', keyCode: 39 },
      ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
      ArrowDown: { code: 'ArrowDown', keyCode: 40 },
      ArrowUp: { code: 'ArrowUp', keyCode: 38 },
      Space: { code: 'Space', keyCode: 32 },
    };
    const info = map[key] ?? { code: key, keyCode: 0 };
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code: info.code,
      windowsVirtualKeyCode: info.keyCode,
      nativeVirtualKeyCode: info.keyCode,
      modifiers,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code: info.code,
      windowsVirtualKeyCode: info.keyCode,
      nativeVirtualKeyCode: info.keyCode,
      modifiers,
    });
    await sleep(240);
  }

  async insertText(text) {
    await this.send('Input.insertText', { text });
    await sleep(200);
  }

  async setInput(selector, value, { scoped = true } = {}) {
    const fn = scoped ? '__q' : '__g';
    const ok = await this.evaluate(`(() => {
      const el = ${fn}(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(value)});
      else el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(260);
    return Boolean(ok);
  }

  async setSelect(selector, value, { scoped = true } = {}) {
    const fn = scoped ? '__q' : '__g';
    const ok = await this.evaluate(`(() => {
      const el = ${fn}(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(value)});
      else el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await sleep(360);
    return Boolean(ok);
  }

  async hoverSidebar() {
    // 折叠 rail：需渐进移动触发 mouseenter（hover 展开 → 子项 flyout 才出现）。
    for (const x of [8, 24, 38]) {
      await this.moveTo(x, 266);
      await sleep(260);
    }
    await sleep(520);
  }

  async moveAway() {
    await this.moveTo(820, 560);
    await sleep(300);
  }

  /** 打开对象页（侧栏「对象」flyout；回退：直接 rail/flyout 项）。 */
  async openObject(objectDef) {
    await this.hoverSidebar();
    const res = await this.evaluate(`(async () => {
      const id = ${JSON.stringify(objectDef.viewId)};
      const label = ${JSON.stringify(objectDef.label)};
      const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
      let el = __g('[data-sidebar-flyout-item="' + id + '"]') || __g('[data-sidebar-item-id="' + id + '"]');
      if (!el) {
        el = __ga('[data-sidebar-flyout] button, aside [role=tab]').find((e) => norm(e.getAttribute('aria-label')) === norm(label));
      }
      if (!el) {
        // 折叠 rail 的 flyout 最多列 8 项（联系人 / 自定义超出）：临时固定展开侧栏后取内联子项。
        const pin = __g('[aria-label="固定侧边栏"]');
        if (pin) {
          pin.click();
          await __sleep(520);
          el = __g('[data-sidebar-item-id="' + id + '"]') || __ga('[data-progressive-sidebar] [role=tab]').find((e) => norm(e.getAttribute('aria-label')) === norm(label));
        }
      }
      const pinnedByUs = Boolean(__g('[aria-label="取消固定侧边栏"]'));
      if (!el) return 'missing';
      el.click();
      await __sleep(900);
      if (pinnedByUs) {
        const unpin = __g('[aria-label="取消固定侧边栏"]');
        if (unpin) { unpin.click(); await __sleep(420); }
      }
      return 'clicked';
    })()`);
    await this.moveAway();
    await this.dismissToast();
    await sleep(520);
    return res;
  }

  /** 打开「对象总览」页（记录页「最近活动 · 查看全部 →」→ objects 视图）。 */
  async openObjectsOverview() {
    await this.evaluate(`(async () => {
      const block = __g('[data-home-block="activity"]');
      if (!block) return 'no-block';
      const btn = [...block.querySelectorAll('button')].find((b) => (b.textContent || '').includes('查看全部'));
      if (!btn) return 'no-btn';
      btn.click();
      await __sleep(900);
      return 'clicked';
    })()`);
    await this.dismissToast();
    await sleep(520);
    return this.evaluate(`Boolean(__q('[data-overview-card], [data-object-overview-grid]'))`);
  }

  async openObjectMobile(objectDef) {
    const res = await this.evaluate(`(async () => {
      let tab = __g('[data-mobile-tab="objects"]');
      if (tab) {
        tab.click();
        await __sleep(500);
      }
      const viewId = ${JSON.stringify(objectDef.viewId)};
      const label = ${JSON.stringify(objectDef.label)};
      let el = __g('[data-mobile-object-type="' + viewId + '"]');
      if (!el) {
        el = __ga('[data-mobile-object-type]').find((e) => (e.getAttribute('aria-label') || e.textContent || '').includes(label));
      }
      if (!el) return 'missing';
      el.click();
      await __sleep(950);
      return 'clicked';
    })()`);
    await this.dismissToast();
    await sleep(520);
    return res;
  }

  async openNavItem(viewId, label) {
    const res = await this.evaluate(`(async () => {
      const norm = (s) => (s || '').replace(/\\s+/g, '').trim();
      let el = __g('[data-sidebar-item-id="' + ${JSON.stringify(viewId)} + '"]');
      if (!el && ${JSON.stringify(label)} ) el = __ga('[data-progressive-sidebar] [role=tab]').find((e) => norm(e.getAttribute('aria-label')) === norm(${JSON.stringify(label)}));
      if (!el) return 'missing';
      el.click();
      await __sleep(950);
      return 'clicked';
    })()`);
    await this.dismissToast();
    await sleep(520);
    return res;
  }

  async clickViewTab(viewId) {
    const ok = await this.clickSelector(`[data-dataview-tab="${viewId}"]`, { settle: 560 });
    return ok;
  }

  /** 通过「+ 新增视图」创建指定类型视图；返回 tabs 里新出现的 view id 或错误字符串。 */
  async createViewType(type, name) {
    const before = await this.evaluate(`__qa('[data-dataview-tab]').map((e) => e.getAttribute('data-dataview-tab'))`);
    let panelOpen = await this.evaluate(`Boolean(__q('[data-dataview-create-panel]'))`);
    if (!panelOpen) {
      if (!(await this.clickSelector('[data-dataview-tab-add]', { settle: 300 }))) return { ok: false, reason: 'tab-add missing' };
      panelOpen = await this.evaluate(`Boolean(__q('[data-dataview-create-panel]'))`);
    }
    if (!panelOpen) return { ok: false, reason: 'create-panel missing' };
    if (name) await this.setInput('[data-create-view-name]', name);
    const typeBtn = await this.evaluate(`(() => {
      const b = __q('[data-create-view-type="${type}"]');
      if (!b) return { found: false };
      return { found: true, disabled: b.disabled === true || b.getAttribute('aria-disabled') === 'true', title: b.getAttribute('title') || '' };
    })()`);
    if (!typeBtn.found) return { ok: false, reason: `type option ${type} missing` };
    if (typeBtn.disabled) return { ok: false, reason: `type ${type} disabled: ${typeBtn.title}` };
    await this.clickSelector(`[data-create-view-type="${type}"]`, { settle: 200 });
    await this.clickSelector('[data-create-view-submit]', { settle: 700 });
    const after = await this.evaluate(`__qa('[data-dataview-tab]').map((e) => e.getAttribute('data-dataview-tab'))`);
    const created = after.find((id) => !before.includes(id));
    const active = await this.evaluate(`(() => { const t = __qa('[data-dataview-tab]').find((e) => e.getAttribute('data-active') === 'true'); return t ? t.getAttribute('data-dataview-tab') : null; })()`);
    return { ok: Boolean(created), id: created, active, reason: created ? '' : 'no new tab after create' };
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      /* ignore */
    }
  }
}

export function createReport({ key, outDir, baseUrl, dataDir }) {
  const checks = [];
  const shots = [];
  const extra = {};
  const report = {
    key,
    baseUrl,
    dataDir,
    checks,
    shots,
    extra,
    check(group, name, ok, detail) {
      const entry = { group, name, ok: Boolean(ok), detail: detail === undefined ? undefined : detail };
      checks.push(entry);
      const mark = entry.ok ? 'ok  ' : 'FAIL';
      const suffix = entry.detail !== undefined ? ` — ${typeof entry.detail === 'string' ? entry.detail : JSON.stringify(entry.detail)}` : '';
      console.log(`${mark} [${group}] ${name}${suffix}`);
      return entry.ok;
    },
    fail(group, name, detail) {
      return this.check(group, name, false, detail);
    },
    summary() {
      const pass = checks.filter((c) => c.ok).length;
      const fail = checks.length - pass;
      const byGroup = {};
      for (const c of checks) {
        byGroup[c.group] = byGroup[c.group] ?? { pass: 0, fail: 0 };
        if (c.ok) byGroup[c.group].pass += 1;
        else byGroup[c.group].fail += 1;
      }
      return { total: checks.length, pass, fail, byGroup };
    },
    writeExtra(namespace, value) {
      extra[namespace] = value;
    },
  };
  return report;
}

export async function createHarness({ key, accKey, outDir, seed = true, width = 1440, height = 900 }) {
  const { arg, flag } = parseArgs();
  const root = process.cwd();
  const failBaseline = flag('--fail-baseline');
  const resolvedOut = path.resolve(arg('--out', outDir));
  fs.mkdirSync(resolvedOut, { recursive: true });

  let baseUrl = arg('--base-url', '').replace(/\/$/, '');
  let dataDir = '(external --base-url)';
  let serverProc = null;
  let external = Boolean(baseUrl);
  if (!external) {
    const started = await startIsolatedServer({ root });
    baseUrl = started.baseUrl;
    dataDir = started.dataDir;
    serverProc = started.proc;
    console.log(`[acc147:${key}] isolated server ${baseUrl} data=${dataDir}`);
  }
  let seedResult = null;
  if (seed) {
    seedResult = await seedAcceptance(baseUrl);
    console.log(`[acc147:${key}] seed created=${seedResult.created}`);
  }

  const report = createReport({ key, outDir: resolvedOut, baseUrl, dataDir });
  report.writeExtra('seed', seedResult);

  const cdpPort = 9250 + Math.floor(Math.random() * 450);
  const userDataDir = path.join(os.tmpdir(), `shiguang-acc147-cdp-${key}-${Date.now()}`);
  const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!chromePath) throw new Error('No Chrome/Edge binary found');
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      `--window-size=${width},${height}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-features=Translate,msEdgeIdentity',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let wsUrl = null;
  for (let i = 0; i < 120; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  if (!wsUrl) throw new Error('devtools endpoint not ready');
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  const browser = new Browser({ ws, baseUrl, outDir: resolvedOut, accKey: accKey ?? `acc147-${key}`, report });
  browser.shots = report.shots;
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  if (width !== 1440 || height !== 900) await browser.setViewport(width, height, false);
  // 首个页面（about:blank → 应用首页），保证 localStorage 与 DOM 就绪。
  await browser.navigate('boot');

  const finish = async () => {
    const summary = report.summary();
    const payload = {
      script: `verify-v3-${key}-cdp.mjs`,
      generatedAt: new Date().toISOString(),
      baseUrl,
      dataDir,
      summary,
      checks: report.checks,
      shots: report.shots,
      ...report.extra,
    };
    fs.writeFileSync(path.join(resolvedOut, 'metrics.json'), JSON.stringify(payload, null, 2));
    console.log(`\n[acc147:${key}] total=${summary.total} pass=${summary.pass} fail=${summary.fail}`);
    console.log(`[acc147:${key}] metrics → ${path.relative(root, path.join(resolvedOut, 'metrics.json'))}`);
    try {
      browser.close();
    } catch {
      /* ignore */
    }
    try {
      chrome.kill();
    } catch {
      /* ignore */
    }
    if (serverProc) {
      try {
        serverProc.kill();
      } catch {
        /* ignore */
      }
    }
    if (!failBaseline && summary.fail > 0) {
      process.exitCode = 1;
    } else {
      process.exitCode = 0;
    }
    return summary;
  };

  return { browser, report, baseUrl, dataDir, outDir: resolvedOut, failBaseline, finish, sleep };
}

/** 安全步骤包装：捕获异常并记为 fail（不崩溃）。 */
export async function step(report, group, name, fn) {
  try {
    const res = await fn();
    if (res && typeof res === 'object' && 'ok' in res) {
      report.check(group, name, Boolean(res.ok), res.detail);
      return res;
    }
    report.check(group, name, Boolean(res), undefined);
    return res;
  } catch (err) {
    report.fail(group, name, `exception: ${err.message}`);
    return null;
  }
}

export { sleep };
