/**
 * Item 112 实测（侧边栏一致性修复，无依赖 CDP 脚本）。
 *
 * 用法：
 *   pnpm build
 *   PORT=3297 NODE_ENV=production SHIGUANG_DATA_DIR=<隔离数据目录> node server.js
 *   node scripts/seed-item112.mjs --base-url http://127.0.0.1:3297
 *   node scripts/verify-item112-cdp.mjs --base-url http://127.0.0.1:3297 \
 *        --out docs/design/ui-item112-shots
 *
 * 输出：PC 1440×900 + 手机 390×844 截图与 metrics.json：
 * - 8 类对象侧边栏：固定右上角 元数据 / AI 整理 / 删除 三图标（无 ⋯ 菜单；无 raw 时禁用置灰 + title 原因；删除 danger 红 + 二次确认）；
 * - 长标题（≥40 字）非聚焦 2 行可读 + title 全量 + 点击编辑 blur 提交落库；
 * - 手机详情 Sheet 描述文本域 16/24、88px 定高内部滚动；事件字段序（提醒 → 描述/议程 → 采集/回看）；
 * - 联系人头像 xs 首字 10/14；元数据/历史/各对象侧边栏可见文本 lww/crdt 零残留。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? fallback : fallback;
};
const baseUrl = arg('--base-url', 'http://127.0.0.1:3297').replace(/\/$/, '');
const outDir = path.resolve(arg('--out', 'docs/design/ui-item112-shots'));
fs.mkdirSync(outDir, { recursive: true });

const cdpPort = 9340 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-item112-cdp-${Date.now()}`);
const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromePath) throw new Error('No Chrome/Edge binary found');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForDevtools() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const page = (await res.json()).find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  throw new Error('devtools endpoint not ready');
}

const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-features=Translate,msEdgeIdentity',
    '--hide-scrollbars',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

let ws;
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(`eval failed: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
  }
  return result.result?.value;
}
async function shot(name) {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
  return name;
}
const setViewport = async (width, height, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await sleep(300);
};
const load = async (tag) => {
  await send('Page.navigate', { url: `${baseUrl}/?item112=${tag}&t=${Date.now()}` });
  await sleep(2800);
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);
};
const hoverSidebar = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
  await sleep(380);
};
const moveAway = async () => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 900, y: 700, button: 'none', buttons: 0 });
  await sleep(180);
};
async function clickTab(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const el = tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent) === norm(${JSON.stringify(label)}))
      || tabs.find(e => norm(e.getAttribute('aria-label') || e.textContent).startsWith(norm(${JSON.stringify(label)})));
    if (!el) return 'no-tab';
    el.click();
    await new Promise(r => setTimeout(r, 650));
    return el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileTab(id) {
  return evaluate(`(async () => {
    const b = document.querySelector('[data-mobile-tab=${JSON.stringify(id)}]');
    if (!b) return 'no-tab';
    b.click();
    await new Promise(r => setTimeout(r, 550));
    return b.textContent.trim().slice(0, 24);
  })()`);
}
async function clickMobileObjectType(label) {
  return evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const btns = [...document.querySelectorAll('[data-mobile-object-type]')];
    const el = btns.find(b => norm(b.textContent).includes(norm(${JSON.stringify(label)})));
    if (!el) return { ok: false, available: btns.map(b => b.textContent.trim()) };
    el.click();
    await new Promise(r => setTimeout(r, 700));
    return { ok: true, id: el.getAttribute('data-mobile-object-type') };
  })()`);
}
async function openRow(rowText) {
  return evaluate(`(async () => {
    // 桌面表格与手机卡片在 DOM 中同时存在（另一份隐藏），只点可见行。
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const rows = [...document.querySelectorAll('[data-object-row]')].filter(visible);
    const target = rows.find(r => (r.textContent || '').includes(${JSON.stringify(rowText)})) || rows[0];
    if (!target) return { opened: false, rows: rows.length };
    // 手机卡片行本身不可点，标题 button 才是 onSelect 入口；桌面表格 tr 整行可点。
    const clickable = target.tagName === 'TR'
      ? target
      : (target.tagName === 'BUTTON' ? target : (target.querySelector('button:not([role="checkbox"])') || target));
    clickable.click();
    await new Promise(r => setTimeout(r, 900));
    return { opened: true, rows: rows.length, text: target.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40) };
  })()`);
}
async function closeDrawer(kind) {
  return evaluate(`(async () => {
    const root = document.querySelector(${JSON.stringify(kind === 'sheet' ? '[data-object-detail-sheet]' : '[data-object-detail-drawer]')});
    const btn = root?.querySelector('[data-detail-close]') || root?.querySelector('[data-detail-close="true"]');
    if (!btn) return false;
    btn.click();
    await new Promise(r => setTimeout(r, 500));
    return true;
  })()`);
}

const TYPES = [
  { key: 'todo', label: '待办', mobileLabel: '待办', row: '超长标题测试' },
  { key: 'event', label: '日程', mobileLabel: '日程', row: '和贝塔季度复盘' },
  { key: 'bill', label: '账单', mobileLabel: '账单', row: '十二月房租' },
  { key: 'contact', label: '联系人', mobileLabel: '联系人', row: '欧阳娜娜' },
  { key: 'custom', label: '书单', mobileLabel: '书单', row: '设计心理学' },
  { key: 'task', label: '任务', mobileLabel: '任务', row: '复核侧边栏三图标在任务详情' },
  { key: 'idea', label: '灵感', mobileLabel: '灵感', row: '把侧边栏三图标抽成共享原语' },
  { key: 'media', label: '视觉', mobileLabel: '视觉', row: '架构评审玻璃白板拓扑' },
];

const SCAN_RE = /\blww\b|\bcrdt\b/i;

async function main() {
  ws = new WebSocket(await waitForDevtools());
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error.message));
      else item.resolve(msg.result);
    }
  });
  await send('Page.enable');
  await send('Runtime.enable');

  const report = { at: new Date().toISOString(), baseUrl, shots: [], checks: {}, consoleErrors: [] };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      report.consoleErrors.push(msg.params?.exceptionDetails?.exception?.description ?? 'exception');
    }
  });
  const capture = async (name, note) => {
    await moveAway();
    await sleep(150);
    await shot(name);
    report.shots.push({ name, note });
    console.log(`[item112] shot ${name}: ${note}`);
  };

  // ── PC 1440×900 ────────────────────────────────────────────────
  await setViewport(1440, 900, false);
  await load('pc');
  await hoverSidebar();
  report.checks.navObjects = await clickTab('对象');
  await hoverSidebar();

  report.checks.pcTypes = {};
  for (const type of TYPES) {
    await hoverSidebar();
    const nav = await clickTab(type.label);
    await sleep(300);
    if (type.key === 'contact') {
      report.checks.contactAvatarXs = await evaluate(`(() => {
        const el = document.querySelector('[data-contact-avatar][data-contact-avatar-size="xs"]');
        if (!el) return { found: false };
        const cs = getComputedStyle(el);
        return {
          found: true,
          size: el.getAttribute('data-contact-avatar-size'),
          fontSize: cs.fontSize,
          lineHeight: cs.lineHeight,
          box: Math.round(el.getBoundingClientRect().width) + 'x' + Math.round(el.getBoundingClientRect().height),
        };
      })()`);
    }
    const opened = await openRow(type.row);
    await sleep(200);
    const metrics = await evaluate(`(() => {
      const drawer = document.querySelector('[data-object-detail-drawer]');
      if (!drawer) return { drawerOpen: false };
      const actions = [...drawer.querySelectorAll('[data-detail-action]')].map(b => {
        const cs = getComputedStyle(b);
        return {
          action: b.getAttribute('data-detail-action'),
          disabled: b.disabled,
          ariaDisabled: b.getAttribute('aria-disabled'),
          title: b.getAttribute('title'),
          color: cs.color,
          opacity: cs.opacity,
        };
      });
      const titleDisplay = drawer.querySelector('[data-detail-title-display]');
      const titleInput = drawer.querySelector('#workspace-title, #task-detail-title, #idea-detail-title');
      const titleEl = titleDisplay || drawer.querySelector('.sg-detail-panel__title');
      const tcs = titleEl ? getComputedStyle(titleEl) : null;
      const ta = drawer.querySelector('.sg-detail-prop textarea');
      const tacs = ta ? getComputedStyle(ta) : null;
      return {
        drawerOpen: true,
        actions,
        overflowMenu: drawer.querySelectorAll('[data-detail-overflow-menu]').length,
        lwwHits: (drawer.innerText.match(/\\blww\\b|\\bcrdt\\b/gi) || []),
        title: titleEl ? {
          tag: titleEl.tagName,
          text: titleEl.textContent,
          titleAttr: titleEl.getAttribute('title'),
          fontSize: tcs.fontSize,
          lineHeight: tcs.lineHeight,
          scrollWidth: titleEl.scrollWidth,
          clientWidth: titleEl.clientWidth,
          clientHeight: titleEl.clientHeight,
          scrollHeight: titleEl.scrollHeight,
          clamp: tcs.webkitLineClamp || tcs.getPropertyValue('-webkit-line-clamp'),
          isDisplayButton: titleEl.hasAttribute('data-detail-title-display'),
        } : null,
        hasEditingInput: !!titleInput,
        textarea: ta ? {
          font: tacs.fontSize + '/' + tacs.lineHeight,
          h: Math.round(ta.getBoundingClientRect().height),
          overflowY: tacs.overflowY,
          scrollH: ta.scrollHeight,
          clientH: ta.clientHeight,
        } : null,
        fieldLabels: [...drawer.querySelectorAll('.sg-detail-prop__label')].map(el => el.textContent.replace(/\\s+/g, ' ').trim()),
        sheetOrDrawerW: Math.round((drawer.querySelector('.sg-detail-drawer-panel') || drawer).getBoundingClientRect().width),
        docScrollW: document.documentElement.scrollWidth,
      };
    })()`);
    report.checks.pcTypes[type.key] = { nav, opened, ...metrics };
    await capture(`pc-1440-${type.key}`, `${type.label}详情侧边栏（三图标 / 长标题 / 字段序 / lww 零残留）`);

    // 灵感：验证删除二次确认 popover（danger 红 + 取消不删除）
    if (type.key === 'idea') {
      report.checks.deleteConfirm = await evaluate(`(async () => {
        const drawer = document.querySelector('[data-object-detail-drawer]');
        const del = drawer?.querySelector('[data-detail-action="delete"]');
        del?.click();
        await new Promise(r => setTimeout(r, 350));
        const pop = document.querySelector('[data-detail-delete-confirm]');
        const dangerColor = del ? getComputedStyle(del).color : null;
        const text = pop?.innerText?.replace(/\\s+/g, ' ').trim() ?? null;
        window.__i112Pop = { opened: !!pop, text, dangerColor };
        return window.__i112Pop;
      })()`);
      await capture('pc-1440-delete-confirm', '灵感删除二次确认 popover（danger 红 + 取消/删除）');
      const popResult = await evaluate(`(async () => {
        const before = await (await fetch('/api/repo/objects/i112_idea')).json();
        const pop = document.querySelector('[data-detail-delete-confirm]');
        const cancel = [...(pop?.querySelectorAll('button') ?? [])].find(b => b.textContent.trim() === '取消');
        cancel?.click();
        await new Promise(r => setTimeout(r, 350));
        const after = await (await fetch('/api/repo/objects/i112_idea')).json();
        return {
          stillThere: !!document.querySelector('[data-object-detail-drawer]'),
          popClosed: !document.querySelector('[data-detail-delete-confirm]'),
          notDeleted: !before.deleted_at && !after.deleted_at,
        };
      })()`);
      report.checks.deleteConfirm = { ...report.checks.deleteConfirm, ...popResult };
    }

    // 待办：长标题（详情）已在 metrics；验证点击进入编辑 + blur 提交落库
    if (type.key === 'todo') {
      report.checks.longTitleEdit = await evaluate(`(async () => {
        const drawer = document.querySelector('[data-object-detail-drawer]');
        const display = drawer?.querySelector('[data-detail-title-display]');
        display?.click();
        await new Promise(r => setTimeout(r, 350));
        const input = document.querySelector('#workspace-title');
        if (!input) return { edited: false, reason: 'no-input' };
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        const next = input.value.endsWith('（复核）') ? input.value : input.value + '（复核）';
        setter.call(input, next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 120));
        input.blur();
        await new Promise(r => setTimeout(r, 1200));
        const stored = await (await fetch('/api/repo/objects/i112_todo_long')).json();
        const displayAfter = drawer?.querySelector('[data-detail-title-display]');
        return {
          edited: true,
          storedEndsWithSuffix: String(stored.payload?.title ?? '').endsWith('（复核）'),
          storedTitleLen: String(stored.payload?.title ?? '').length,
          displayBack: !!displayAfter,
          displayTitleAttr: displayAfter?.getAttribute('title')?.slice(-8) ?? null,
          displayTextEnds: displayAfter?.textContent?.slice(-8) ?? null,
        };
      })()`);
      await capture('pc-1440-long-title-display', '待办长标题非聚焦 2 行截断 + title 全量');

      // 元数据面板操作日志：lww/crdt 映射为中文
      report.checks.metaOps = await evaluate(`(async () => {
        const drawer = document.querySelector('[data-object-detail-drawer]');
        drawer?.querySelector('[data-detail-action="metadata"]')?.click();
        await new Promise(r => setTimeout(r, 650));
        const meta = document.querySelector('[data-object-meta-drawer]');
        if (!meta) return { opened: false };
        const tab = [...meta.querySelectorAll('button')].find(b => b.textContent.trim().includes('操作日志'));
        tab?.click();
        await new Promise(r => setTimeout(r, 400));
        const text = meta.innerText.replace(/\\s+/g, ' ').trim();
        return {
          opened: true,
          lwwHits: (text.match(/\\blww\\b|\\bcrdt\\b/gi) || []),
          hasLastWrite: text.includes('合并策略：最后写入生效'),
          hasTextMerge: text.includes('文本合并'),
          sample: text.slice(0, 260),
        };
      })()`);
      await capture('pc-1440-meta-ops', '元数据面板操作日志（合并策略中文化）');
      await evaluate(`(async () => {
        document.querySelector('[aria-label="关闭元数据档案"]')?.click();
        await new Promise(r => setTimeout(r, 350));
        return true;
      })()`);
    }

    await closeDrawer('drawer');
  }

  // 待办（带 raw_entry_ids）：AI 整理可点
  await hoverSidebar();
  await clickTab('待办');
  await sleep(250);
  await openRow('待办带原始输入');
  report.checks.reparseEnabled = await evaluate(`(() => {
    const drawer = document.querySelector('[data-object-detail-drawer]');
    const btn = drawer?.querySelector('[data-detail-action="reparse"]');
    if (!btn) return { found: false };
    const cs = getComputedStyle(btn);
    return { found: true, disabled: btn.disabled, title: btn.getAttribute('title'), opacity: cs.opacity };
  })()`);
  await closeDrawer('drawer');

  // 历史 OpLog 页签：lww/crdt 地化 + 零残留
  await hoverSidebar();
  report.checks.navHistory = await clickTab('历史');
  await sleep(500);
  report.checks.historyOps = await evaluate(`(async () => {
    const norm = (s) => s.replace(/\\s+/g, '').trim();
    const tabs = [...document.querySelectorAll('[role=tab]')];
    const t = tabs.find(e => norm(e.textContent).includes('OpLog'));
    t?.click();
    await new Promise(r => setTimeout(r, 500));
    const main = document.querySelector('main');
    const text = (main?.innerText ?? '').replace(/\\s+/g, ' ').trim();
    return {
      tabClicked: !!t,
      lwwHits: (text.match(/\\blww\\b|\\bcrdt\\b/gi) || []),
      hasLastWrite: text.includes('最后写入生效'),
      hasTextMerge: text.includes('文本合并'),
      hasAppend: text.includes('追加合并'),
      sample: text.slice(0, 300),
    };
  })()`);
  await capture('pc-1440-history-oplog', '历史 OpLog 页签（合并策略中文化）');

  // ── 手机 390×844 ───────────────────────────────────────────────
  await setViewport(390, 844, true);
  await load('mobile');
  report.checks.mobileTypes = {};
  for (const type of TYPES) {
    await clickMobileTab('objects');
    await sleep(250);
    const typeClick = await clickMobileObjectType(type.mobileLabel);
    await sleep(250);
    const opened = await openRow(type.row);
    await sleep(250);
    const metrics = await evaluate(`(() => {
      const sheet = document.querySelector('[data-object-detail-sheet]');
      if (!sheet) return { sheetOpen: false };
      const actions = [...sheet.querySelectorAll('[data-detail-action]')].map(b => {
        const cs = getComputedStyle(b);
        const r = b.getBoundingClientRect();
        return {
          action: b.getAttribute('data-detail-action'),
          disabled: b.disabled,
          title: b.getAttribute('title'),
          size: Math.round(r.width) + 'x' + Math.round(r.height),
          color: cs.color,
          opacity: cs.opacity,
        };
      });
      const titleDisplay = sheet.querySelector('[data-detail-title-display]');
      const titleEl = titleDisplay || sheet.querySelector('.sg-detail-panel__title');
      const tcs = titleEl ? getComputedStyle(titleEl) : null;
      const ta = sheet.querySelector('.sg-detail-prop textarea');
      const tacs = ta ? getComputedStyle(ta) : null;
      return {
        sheetOpen: true,
        actions,
        overflowMenu: sheet.querySelectorAll('[data-detail-overflow-menu]').length,
        lwwHits: (sheet.innerText.match(/\\blww\\b|\\bcrdt\\b/gi) || []),
        title: titleEl ? {
          text: titleEl.textContent,
          titleAttr: titleEl.getAttribute('title'),
          fontSize: tcs.fontSize,
          lineHeight: tcs.lineHeight,
          scrollWidth: titleEl.scrollWidth,
          clientWidth: titleEl.clientWidth,
          clientHeight: titleEl.clientHeight,
          clamp: tcs.webkitLineClamp || tcs.getPropertyValue('-webkit-line-clamp'),
        } : null,
        textarea: ta ? {
          font: tacs.fontSize + '/' + tacs.lineHeight,
          h: Math.round(ta.getBoundingClientRect().height),
          overflowY: tacs.overflowY,
          scrollH: ta.scrollHeight,
          clientH: ta.clientHeight,
        } : null,
        fieldLabels: [...sheet.querySelectorAll('.sg-detail-prop__label')].map(el => el.textContent.replace(/\\s+/g, ' ').trim()),
        docScrollW: document.documentElement.scrollWidth,
      };
    })()`);
    report.checks.mobileTypes[type.key] = { typeClick, opened, ...metrics };
    await capture(`mobile-390-${type.key}`, `手机${type.label}详情 Sheet（三图标 / 描述 16-24 / 字段序）`);
    await closeDrawer('sheet');
  }

  fs.writeFileSync(path.join(outDir, 'metrics.json'), JSON.stringify(report, null, 2));
  console.log('[item112] metrics written');
  const allLww = [
    ...Object.values(report.checks.pcTypes).flatMap((v) => v.lwwHits ?? []),
    ...Object.values(report.checks.mobileTypes).flatMap((v) => v.lwwHits ?? []),
    ...(report.checks.metaOps?.lwwHits ?? []),
    ...(report.checks.historyOps?.lwwHits ?? []),
  ];
  console.log(`[item112] lww/crdt hits across sidebars+meta+history: ${allLww.length}`);
  console.log(`[item112] console errors: ${report.consoleErrors.length}`);
  ws.close();
  chrome.kill();
}

main().catch((err) => {
  console.error(err);
  chrome.kill();
  process.exit(1);
});
