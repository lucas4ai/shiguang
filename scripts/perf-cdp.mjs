/**
 * R12 数据视图性能实测（无依赖 CDP 脚本：headless Chrome + Node 内置 WebSocket）。
 *
 * 用法：node scripts/perf-cdp.mjs [--base-url http://127.0.0.1:3013] [--out docs/design/r12-perf.json]
 *
 * 实测项：
 * 1. 表格 1000 行：切到表格视图的挂载耗时（click→commit）与搜索过滤耗时；
 * 2. 看板 1000 卡：切到看板视图耗时、分批后的 DOM 卡片数、拖拽期间 rAF 帧间隔；
 * 3. 图谱 200 节点：worker 布局耗时、切到图谱耗时、拖拽节点帧间隔、缩放/平移/适应响应；
 * 4. 内存：各视图 JS 堆占用（performance.memory，Chromium 专属）。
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
const baseUrl = arg('--base-url', 'http://127.0.0.1:3013');
const outPath = arg('--out', 'docs/design/r12-perf.json');
const port = 9333 + Math.floor(Math.random() * 200);
const userDataDir = path.join(os.tmpdir(), `shiguang-r12-cdp-${Date.now()}`);

const CHROME_CANDIDATES = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
const chromePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chromePath) {
  console.error('No Chrome/Edge binary found');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForDevtools() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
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
    `--remote-debugging-port=${port}`,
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

async function evaluate(expression, awaitPromise = true) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(`eval failed: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
  }
  return result.result?.value;
}

async function mouse(type, x, y, extra = {}) {
  await send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: 1,
    ...extra,
  });
}

async function drag(x0, y0, x1, y1, steps = 30) {
  await mouse('mouseMoved', x0, y0, { buttons: 0, button: 'none' });
  await mouse('mousePressed', x0, y0);
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await mouse('mouseMoved', x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
    await sleep(16);
  }
  await mouse('mouseReleased', x1, y1);
}

async function main() {
  const wsUrl = await waitForDevtools();
  ws = new WebSocket(wsUrl);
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
  await send('Page.navigate', { url: baseUrl });
  await sleep(3000);
  await evaluate(`document.readyState`);
  // 关闭引导/提示（如有）
  await evaluate(`(() => { const b = document.querySelector('button[aria-label="关闭提示"]'); b && b.click(); return true; })()`);

  const results = { at: new Date().toISOString(), baseUrl, node: await evaluate('navigator.userAgent') };

  const openObjectTab = async (labelPrefix) => {
    // 侧栏是渐进式（悬停展开）：先把指针移到侧栏触发展开，对象子导航才在 DOM 里
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 420, button: 'none', buttons: 0 });
    await sleep(400);
    return evaluate(`(async () => {
      const find = (p) => [...document.querySelectorAll('[role=tab]')].find(e => e.textContent.trim().startsWith(p));
      const nav = find('对象'); if (nav && !find(${JSON.stringify(labelPrefix)})) { nav.click(); await new Promise(r=>setTimeout(r,700)); }
      const tab = find(${JSON.stringify(labelPrefix)});
      if (!tab) return 'no-tab:' + [...document.querySelectorAll('[role=tab]')].map(e => e.textContent.trim()).join('|');
      tab.click();
      await new Promise(r=>setTimeout(r,500));
      return tab.textContent.trim();
    })()`);
  };

  const switchView = async (label) => {
    return evaluate(`(async () => {
      const tab = [...document.querySelectorAll('[role=tab]')].find(e => e.textContent.trim() === ${JSON.stringify(label)});
      if (!tab) return 'no-tab';
      const t0 = performance.now();
      tab.click();
      // React 19 并发调度：轮询到目标视图 DOM 就位（宏任务 0ms 间隔）后强制布局一次
      const ready = () => {
        if (${JSON.stringify(label)} === '表格') return !document.querySelector('[data-board-column]') && document.querySelectorAll('table tbody tr, [data-object-row]').length > 0;
        if (${JSON.stringify(label)} === '看板') return document.querySelectorAll('[data-board-column]').length > 0;
        if (${JSON.stringify(label)} === '图谱') return Boolean(document.querySelector('[data-idea-graph-canvas]'));
        return true;
      };
      while (!ready() && performance.now() - t0 < 8000) await new Promise(r => setTimeout(r, 0));
      const mounted = performance.now() - t0;
      void document.body.scrollHeight;
      const laidOut = performance.now() - t0;
      await new Promise(r=>setTimeout(r,${JSON.stringify(label)} === '图谱' ? 1500 : 450));
      return JSON.stringify({ label: ${JSON.stringify(label)}, mountMs: Math.round(mounted), layoutMs: Math.round(laidOut), cards: document.querySelectorAll('[data-board-card]').length, rows: document.querySelectorAll('[data-object-row]').length });
    })()`);
  };

  const startFrameSampler = () =>
    evaluate(`(async () => {
      window.__frames = [];
      window.__sampling = true;
      const loop = (t) => { if (!window.__sampling) return; window.__frames.push(t); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
      return true;
    })()`);
  const stopFrameSampler = () =>
    evaluate(`(() => {
      window.__sampling = false;
      const f = window.__frames || [];
      const d = f.slice(1).map((v, i) => v - f[i]).sort((a, b) => a - b);
      const sum = d.reduce((a, b) => a + b, 0);
      return JSON.stringify({
        frames: d.length,
        avgMs: +(sum / Math.max(d.length, 1)).toFixed(1),
        p95Ms: +(d[Math.floor(d.length * 0.95)] ?? 0).toFixed(1),
        maxMs: +(d[d.length - 1] ?? 0).toFixed(1),
        over33ms: d.filter((v) => v > 33.4).length,
        over50ms: d.filter((v) => v > 50).length,
      });
    })()`);
  const memory = () =>
    evaluate(`(() => { const m = performance.memory; return m ? { usedMB: +(m.usedJSHeapSize/1048576).toFixed(1), totalMB: +(m.totalJSHeapSize/1048576).toFixed(1) } : null; })()`);

  // ---------- 待办：表格 1000 行 / 看板 1000 卡 ----------
  results.todoTab = await openObjectTab('待办');
  console.error('[debug] todoTab =', results.todoTab, 'tabs =', await evaluate(`[...document.querySelectorAll('[role=tab]')].map(e=>e.textContent.trim()).join('|')`));
  results.memoryBaseline = await memory();
  results.table1000 = JSON.parse(await switchView('表格'));
  results.memoryTable = await memory();
  // 搜索过滤（在待办页搜索框输入关键词）
  results.tableFilter = JSON.parse(
    await evaluate(`(async () => {
      const input = document.querySelector('input[aria-label="在待办中搜索"]');
      if (!input) return 'no-search-input';
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      const t0 = performance.now();
      setter.call(input, '压测待办 #9');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r=>setTimeout(r, 60));
      const dt = performance.now() - t0;
      const rows = document.querySelectorAll('[data-object-row]').length;
      setter.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r=>setTimeout(r, 300));
      return JSON.stringify({ filterMs: Math.round(dt), rowsAfterFilter: rows });
    })()`)
  );

  results.board1000 = JSON.parse(await switchView('看板'));
  results.memoryBoard = await memory();
  results.boardBatch = JSON.parse(
    await evaluate(`JSON.stringify({
      cards: document.querySelectorAll('[data-board-card]').length,
      moreButtons: document.querySelectorAll('[data-board-more]').length,
      columns: document.querySelectorAll('[data-board-column]').length,
      moreLabel: document.querySelector('[data-board-more]')?.textContent.trim() ?? null
    })`)
  );
  // 拖拽第一列第一张卡到第二列，采样帧率
  const boardDrag = JSON.parse(
    await evaluate(`(() => {
      const card = document.querySelector('[data-board-card]');
      const target = [...document.querySelectorAll('[data-board-column]')][2];
      if (!card || !target) return JSON.stringify({ error: 'no card/column' });
      const r = card.getBoundingClientRect();
      const t = target.getBoundingClientRect();
      return JSON.stringify({ from: [Math.round(r.x + r.width / 2), Math.round(r.y + 30)], to: [Math.round(t.x + t.width / 2), Math.round(t.y + 160)], cardId: card.getAttribute('data-board-card') });
    })()`)
  );
  await startFrameSampler();
  await drag(boardDrag.from[0], boardDrag.from[1], boardDrag.to[0], boardDrag.to[1], 35);
  await sleep(300);
  results.boardDragFrames = JSON.parse(await stopFrameSampler());
  results.boardDragResult = JSON.parse(
    await evaluate(`JSON.stringify({
      moved: document.querySelector('[data-board-card="${boardDrag.cardId}"]')?.closest('[data-board-column]')?.getAttribute('data-board-column') ?? null
    })`)
  );
  // 滚轮滚动看板容器帧率
  await startFrameSampler();
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: 400 });
  await sleep(400);
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: 400, deltaX: 0, deltaY: -400 });
  await sleep(400);
  results.boardScrollFrames = JSON.parse(await stopFrameSampler());
  // 表格挂载（从看板切回，1008 行）
  results.tableSwitch = JSON.parse(await switchView('表格'));
  await switchView('看板');
  // 显示更多
  results.boardShowMore = JSON.parse(
    await evaluate(`(async () => {
      const before = document.querySelectorAll('[data-board-card]').length;
      const btn = document.querySelector('[data-board-more]');
      if (!btn) return JSON.stringify({ before, after: before });
      btn.click();
      await new Promise(r => setTimeout(r, 250));
      return JSON.stringify({ before, after: document.querySelectorAll('[data-board-card]').length });
    })()`)
  );

  // ---------- 灵感：图谱 200 节点 ----------
  results.ideaTab = await openObjectTab('灵感');
  results.memoryIdeaTable = await memory();
  results.graphSwitch = JSON.parse(await switchView('图谱'));
  await sleep(1800);
  results.graphMetrics = JSON.parse(
    await evaluate(`(() => {
      const el = document.querySelector('[data-idea-graph-canvas]');
      if (!el) return JSON.stringify({ error: 'no canvas' });
      const cy = el.__sgCy;
      return JSON.stringify({
        nodes: Number(el.dataset.graphNodes), edges: Number(el.dataset.graphEdges),
        layoutMs: Number(el.dataset.layoutMs), engine: el.dataset.layoutEngine,
        zoom: cy ? +cy.zoom().toFixed(2) : null,
        renderedNodes: cy ? cy.nodes().length : 0,
      });
    })()`)
  );
  results.memoryGraph = await memory();
  // 图谱拖拽节点帧率
  const nodeDrag = JSON.parse(
    await evaluate(`(() => {
      const el = document.querySelector('[data-idea-graph-canvas]');
      const cy = el.__sgCy; if (!cy) return JSON.stringify({ error: 'no cy' });
      let best = null, deg = -1;
      cy.nodes().forEach(n => { const d = n.connectedEdges().length; if (d > deg) { deg = d; best = n; } });
      const p = best.renderedPosition();
      const r = el.getBoundingClientRect();
      return JSON.stringify({ id: best.id(), from: [Math.round(r.x + p.x), Math.round(r.y + p.y)], to: [Math.round(r.x + p.x + 110), Math.round(r.y + p.y + 70)], before: { x: Math.round(best.position('x')), y: Math.round(best.position('y')) } });
    })()`)
  );
  await startFrameSampler();
  await drag(nodeDrag.from[0], nodeDrag.from[1], nodeDrag.to[0], nodeDrag.to[1], 30);
  await sleep(250);
  results.graphDragFrames = JSON.parse(await stopFrameSampler());
  results.graphDragResult = JSON.parse(
    await evaluate(`(() => {
      const el = document.querySelector('[data-idea-graph-canvas]'); const cy = el.__sgCy;
      const n = cy.getElementById(${JSON.stringify(nodeDrag.id)});
      return JSON.stringify({ after: { x: Math.round(n.position('x')), y: Math.round(n.position('y')) }, selectedOpened: Boolean(document.querySelector('[data-idea-graph-detail]')) });
    })()`)
  );
  // 滚轮缩放图谱 + 页面不滚动
  const zoomBefore = await evaluate(`(() => { const el = document.querySelector('[data-idea-graph-canvas]'); return +el.__sgCy.zoom().toFixed(2); })()`);
  const pageScrollBefore = await evaluate(`document.querySelector('main')?.scrollTop ?? window.scrollY`);
  const canvasBox = JSON.parse(await evaluate(`(() => { const r = document.querySelector('[data-idea-graph-canvas]').getBoundingClientRect(); return JSON.stringify({x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2)}); })()`));
  for (let i = 0; i < 4; i += 1) {
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: canvasBox.x, y: canvasBox.y, deltaX: 0, deltaY: -120 });
    await sleep(80);
  }
  await sleep(350);
  const zoomAfter = await evaluate(`(() => { const el = document.querySelector('[data-idea-graph-canvas]'); return +el.__sgCy.zoom().toFixed(2); })()`);
  const pageScrollAfter = await evaluate(`document.querySelector('main')?.scrollTop ?? window.scrollY`);
  // 按钮缩放 / 适应
  const zoomBtn = await evaluate(`(async () => {
    const zoomOut = document.querySelector('button[aria-label="缩小图谱"]');
    const zoomIn = document.querySelector('button[aria-label="放大图谱"]');
    const fit = document.querySelector('button[aria-label="适应视图"]');
    const el = document.querySelector('[data-idea-graph-canvas]');
    zoomOut.click(); await new Promise(r=>setTimeout(r,220));
    const z1 = +el.__sgCy.zoom().toFixed(2);
    zoomIn.click(); await new Promise(r=>setTimeout(r,220));
    const z2 = +el.__sgCy.zoom().toFixed(2);
    fit.click(); await new Promise(r=>setTimeout(r,350));
    const z3 = +el.__sgCy.zoom().toFixed(2);
    const label = document.querySelector('[data-idea-graph-zoom]')?.textContent.trim() ?? null;
    return JSON.stringify({ afterZoomOut: z1, afterZoomIn: z2, afterFit: z3, label });
  })()`);
  // 平移画布（空白处拖拽）
  const panBefore = await evaluate(`(() => { const el = document.querySelector('[data-idea-graph-canvas]'); const p = el.__sgCy.pan(); return JSON.stringify({x: Math.round(p.x), y: Math.round(p.y)}); })()`);
  await drag(canvasBox.x - 300, canvasBox.y + 120, canvasBox.x - 200, canvasBox.y + 60, 12);
  await sleep(250);
  const panAfter = await evaluate(`(() => { const el = document.querySelector('[data-idea-graph-canvas]'); const p = el.__sgCy.pan(); return JSON.stringify({x: Math.round(p.x), y: Math.round(p.y)}); })()`);
  results.graphWheelZoom = { zoomBefore, zoomAfter, pageScrollBefore, pageScrollAfter };
  results.graphButtons = JSON.parse(zoomBtn);
  results.graphPan = { panBefore: JSON.parse(panBefore), panAfter: JSON.parse(panAfter) };
  // 搜索定位
  results.graphLocate = JSON.parse(
    await evaluate(`(async () => {
      const input = document.querySelector('input[aria-label="定位灵感节点"]');
      if (!input) return JSON.stringify({ error: 'no locate input' });
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, '压测灵感 #42');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r=>setTimeout(r,60));
      input.closest('form').requestSubmit();
      await new Promise(r=>setTimeout(r,400));
      const cy = document.querySelector('[data-idea-graph-canvas]').__sgCy;
      const detail = document.querySelector('[data-idea-graph-detail]')?.textContent?.slice(0, 40) ?? null;
      return JSON.stringify({ zoom: +cy.zoom().toFixed(2), detail });
    })()`)
  );
  results.memoryEnd = await memory();

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

main()
  .catch((error) => {
    console.error('perf run failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      ws?.close();
    } catch {
      /* ignore */
    }
    chrome.kill();
    await sleep(300);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });
