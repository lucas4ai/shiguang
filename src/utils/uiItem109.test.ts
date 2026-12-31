import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DETAIL_PANEL_WIDTH,
  DETAIL_PANEL_WIDTH_STORAGE_KEY,
  clampDetailPanelWidth,
  isDetailPanelNarrow,
  parseDetailPanelWidth,
  persistDetailPanelWidth,
  readDetailPanelWidth,
  resizeDetailPanelWidth,
  stepDetailPanelWidth,
} from './detailPanelWidth';

/**
 * Item 109（右侧详情侧边栏收窄 + 宽度可调 + 允许上下滚动）回归锁定：
 * A. 宽度模型：默认 400px / 范围 320–640px / localStorage 持久化 / 拖拽方向 / 键盘步进 / 窄面板单列阈值；
 * B. 源码契约：--sg-detail-drawer-w 默认值与主内容区让位实时跟随；
 *    抽屉共用宽度 token 与左缘 8px 手柄（role=separator + 键盘 + 双击重置）；
 *    Item 118 校准：日历右侧当日详情面板改为常驻固定宽 320px（范围 300–360）；
 *    **Item 128 修订（取代上条）**：日历右栏回到与对象侧栏**共享同一宽度偏好**
 *    （`--sg-calendar-day-panel-w: min(var(--sg-detail-drawer-w), 40vw)` + 同一 `useDetailPanelWidth`
 *    与 `DetailPanelResizeHandle`），不再各自写死 320px；
 *    窄面板回落单列；手机仍走 MobileSheet 不套用手柄；
 * C. 布局铁律：内容区唯一滚动容器，顶栏与底部 sticky 主操作不滚。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');
const resizer = read('src/components/shared/DetailPanelResizer.tsx');
const scaffold = read('src/components/shared/DetailScaffold.tsx');
const calendarDayPanel = read('src/features/calendar/CalendarDayPanel.tsx');
const calendarPage = read('src/features/GlobalCalendarView.tsx');

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('109-A1: 宽度模型数值 — 默认 400 / min 320 / max 640 / 两列阈值 520（Item 133 §23.5） / 存储键', () => {
  assert.equal(DETAIL_PANEL_WIDTH.default, 400);
  assert.equal(DETAIL_PANEL_WIDTH.min, 320);
  assert.equal(DETAIL_PANEL_WIDTH.max, 640);
  assert.equal(DETAIL_PANEL_WIDTH.twoColumnMinWidth, 520);
  assert.equal(DETAIL_PANEL_WIDTH.keyStep, 8);
  assert.equal(DETAIL_PANEL_WIDTH.doublePressMs, 400);
  assert.equal(DETAIL_PANEL_WIDTH.gestureGuardMs, 300);
  assert.equal(DETAIL_PANEL_WIDTH_STORAGE_KEY, 'shiguang_detail_panel_width');
});

test('109-A2: 夹区间 — 低于 320 回 320、高于 640 回 640、非法值回默认 400', () => {
  assert.equal(clampDetailPanelWidth(400), 400);
  assert.equal(clampDetailPanelWidth(100), 320);
  assert.equal(clampDetailPanelWidth(9999), 640);
  assert.equal(clampDetailPanelWidth(399.6), 400);
  assert.equal(clampDetailPanelWidth('420'), 420);
  assert.equal(clampDetailPanelWidth('abc'), 400);
  assert.equal(clampDetailPanelWidth(NaN), 400);
  assert.equal(clampDetailPanelWidth(null), 400);
  assert.equal(clampDetailPanelWidth(undefined), 400);
});

test('109-A3: localStorage 持久化 — 写入后读回、越界值读回被夹、垃圾值回默认', () => {
  const storage = fakeStorage();
  assert.equal(readDetailPanelWidth(storage), 400, '未写入时默认 400px');

  persistDetailPanelWidth(520, storage);
  assert.deepEqual(storage.dump(), { [DETAIL_PANEL_WIDTH_STORAGE_KEY]: '520' });
  assert.equal(readDetailPanelWidth(storage), 520);

  // 越界持久化值（手改 localStorage）读回被夹到合法区间
  storage.setItem(DETAIL_PANEL_WIDTH_STORAGE_KEY, '1200');
  assert.equal(readDetailPanelWidth(storage), 640);
  storage.setItem(DETAIL_PANEL_WIDTH_STORAGE_KEY, '10');
  assert.equal(readDetailPanelWidth(storage), 320);

  // 垃圾值 / 空值回落默认
  storage.setItem(DETAIL_PANEL_WIDTH_STORAGE_KEY, 'oops');
  assert.equal(readDetailPanelWidth(storage), 400);
  storage.setItem(DETAIL_PANEL_WIDTH_STORAGE_KEY, '');
  assert.equal(readDetailPanelWidth(storage), 400);
  assert.equal(parseDetailPanelWidth('480px'), 480);
  assert.equal(parseDetailPanelWidth(null), null);

  // persist 入参越界也会被夹
  assert.equal(persistDetailPanelWidth(9999, storage), 640);
  assert.equal(storage.getItem(DETAIL_PANEL_WIDTH_STORAGE_KEY), '640');
});

test('109-A4: 拖拽方向 — 左缘指针左移变宽、右移变窄，且夹在 320–640', () => {
  assert.equal(resizeDetailPanelWidth(400, -60), 460, '左移 60px → 变宽 60px');
  assert.equal(resizeDetailPanelWidth(400, 60), 340, '右移 60px → 变窄 60px');
  assert.equal(resizeDetailPanelWidth(400, -9999), 640, '宽到上限 640');
  assert.equal(resizeDetailPanelWidth(400, 9999), 320, '窄到下限 320');
  assert.equal(resizeDetailPanelWidth(400, 0), 400);
});

test('109-A5: 键盘 ←/→ 步进 — ← 变宽、→ 变窄，Shift 加速，且夹在区间内', () => {
  assert.equal(stepDetailPanelWidth(400, 'ArrowLeft'), 408);
  assert.equal(stepDetailPanelWidth(400, 'ArrowRight'), 392);
  assert.equal(stepDetailPanelWidth(400, 'ArrowLeft', true), 432);
  assert.equal(stepDetailPanelWidth(400, 'ArrowRight', true), 368);
  assert.equal(stepDetailPanelWidth(636, 'ArrowLeft'), 640, '上限夹住');
  assert.equal(stepDetailPanelWidth(324, 'ArrowRight'), 320, '下限夹住');
  assert.equal(stepDetailPanelWidth(400, 'Enter'), 400, '其他按键不变');
});

test('109-A6: 两列阈值 — 默认 400 单列，≥520 两列（Item 133：460 → 520）', () => {
  assert.equal(isDetailPanelNarrow(400), true);
  assert.equal(isDetailPanelNarrow(320), true);
  assert.equal(isDetailPanelNarrow(519), true);
  assert.equal(isDetailPanelNarrow(520), false);
  assert.equal(isDetailPanelNarrow(640), false);
});

test('109-B1: 默认宽度 token 与 TS 模型双向一致 + 主内容区让位实时跟随', () => {
  assert.match(css, /--sg-detail-drawer-w:\s*400px/);
  const cssDefault = Number(/--sg-detail-drawer-w:\s*(\d+)px/.exec(css)?.[1]);
  assert.equal(cssDefault, DETAIL_PANEL_WIDTH.default, 'CSS 默认宽度与 DETAIL_PANEL_WIDTH.default 同源');
  // 让位宽度继续吃同一个变量 → 拖拽时（:root 内联改写）实时跟随
  assert.match(
    css,
    /\.sg-app-shell\[data-detail-drawer-open='true'\] \.sg-app-main\s*\{\s*padding-right:\s*var\(--sg-detail-drawer-w\)/
  );
  assert.match(resizer, /document\.documentElement\.style\.setProperty\('--sg-detail-drawer-w'/);
  // 窄面板回落单列（CSS 侧）
  assert.match(css, /\[data-detail-panel-narrow='true'\] \.sg-detail-prop-grid\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\)/);
  // 手机断点仍保持单列
  assert.match(css, /@media \(max-width: 767px\)[\s\S]{0,120}\.sg-detail-prop-grid\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\)/);
});

test('109-B2: 抽屉复用宽度 token + 左缘手柄 + 窄面板标记；手机仍走 MobileSheet 不套用手柄', () => {
  assert.match(drawer, /max-w-\[var\(--sg-detail-drawer-w\)\]/);
  assert.ok(!/max-w-\[480px\]/.test(drawer), '旧硬编码 480px 已移除');
  assert.match(drawer, /data-detail-panel-narrow=\{panelNarrow \? 'true' : undefined\}/);
  assert.match(drawer, /<DetailPanelResizeHandle/);
  assert.match(drawer, /useDetailPanelWidth\(\)/);
  // 手柄只在桌面分支（早返回 MobileSheet 之后）渲染
  const mobileReturn = drawer.indexOf('<MobileSheet');
  const handleRender = drawer.indexOf('<DetailPanelResizeHandle');
  assert.ok(mobileReturn > 0 && handleRender > mobileReturn, '手机 Sheet 分支不渲染拖拽手柄');
  assert.match(drawer, /data-object-detail-sheet/);
});

test('109-B3: 日历当日详情面板与对象侧栏共享同一宽度模型（Item 128 修订，取代旧固定 320px）', () => {
  // 宽度令牌：日历右栏引用同一 `--sg-detail-drawer-w`（默认 400px，<1024 按 40vw 夹持），与对象侧栏同源。
  assert.match(
    css,
    /\.sg-calendar\s*\{[^}]*--sg-calendar-day-panel-w:\s*min\(var\(--sg-detail-drawer-w\), 40vw\);/s
  );
  assert.match(css, /:root\s*\{[^}]*--sg-detail-drawer-w:\s*400px/s);
  assert.match(css, /\.sg-calendar__panel\s*\{[^}]*width:\s*var\(--sg-calendar-day-panel-w\);[^}]*flex:\s*0 0 var\(--sg-calendar-day-panel-w\)/s);
  assert.ok(!/max-w-\[480px\]/.test(calendarDayPanel), '旧硬编码 480px 已移除');
  assert.ok(!/--sg-calendar-day-panel-w:\s*320px/.test(css), '旧固定 320px 已移除（改共享宽度偏好）');
  // 共享宽度模型：页面挂 useDetailPanelWidth（持久化宽度即时生效），面板挂同一左缘拖拽手柄。
  assert.match(calendarPage, /useDetailPanelWidth\(\)/);
  assert.match(calendarPage, /onPanelWidthChange=\{setPanelWidth\}/);
  assert.match(calendarPage, /onPanelWidthReset=\{resetPanelWidth\}/);
  assert.match(calendarDayPanel, /<DetailPanelResizeHandle/);
  assert.match(calendarDayPanel, /panelWidth: number;/);
  assert.match(calendarDayPanel, /data-calendar-detail-panel/);
  assert.match(calendarDayPanel, /sg-calendar__panel relative flex min-h-0 flex-col overflow-hidden/);
  // 面板内二级详情仍复用同一套 drawer 详情语境（返回回到当日列表）。
  assert.match(calendarDayPanel, /<DetailPresentationProvider value="drawer" drawerBackLabel=/);
  assert.match(calendarDayPanel, /renderDetail\(detailObj, \{/);
});

test('109-B4: 手柄交互语汇对齐 item 95 表格列宽手柄 — separator + 键盘 + 双击重置 + 竖条态', () => {
  assert.match(resizer, /role="separator"/);
  assert.match(resizer, /aria-orientation="vertical"/);
  assert.match(resizer, /aria-valuemin=\{DETAIL_PANEL_WIDTH\.min\}/);
  assert.match(resizer, /aria-valuemax=\{DETAIL_PANEL_WIDTH\.max\}/);
  assert.match(resizer, /aria-valuenow=\{Math\.round\(width\)\}/);
  assert.match(resizer, /aria-keyshortcuts="ArrowLeft ArrowRight"/);
  assert.match(resizer, /tabIndex=\{0\}/);
  assert.match(resizer, /data-detail-panel-resize/);
  assert.match(resizer, /data-resizing=\{resizing \? 'true' : undefined\}/);
  // 8px 热区（w-2）+ 可视竖条 + col-resize 光标
  assert.match(resizer, /absolute inset-y-0 left-0 z-20 flex w-2 cursor-col-resize/);
  assert.match(resizer, /h-full w-0\.5 rounded-full/);
  assert.match(resizer, /bg-accent-solid/);
  // 拖拽：pointer capture + 拖拽期间禁选文本 / 全局 col-resize
  assert.match(resizer, /setPointerCapture\(event\.pointerId\)/);
  assert.match(resizer, /document\.body\.style\.cursor = 'col-resize'/);
  assert.match(resizer, /document\.body\.style\.userSelect = 'none'/);
  assert.match(resizer, /resizeDetailPanelWidth\(drag\.startWidth, event\.clientX - drag\.startX\)/);
  // 双击重置（<400ms 二次按下）+ 手势后的合成 click 保护（避免让位式抽屉被误关闭）
  assert.match(resizer, /now - last < DETAIL_PANEL_WIDTH\.doublePressMs/);
  assert.match(resizer, /onReset\(\)/);
  assert.match(drawer, /isDetailPanelResizeGestureRecent\(\)/);
  assert.match(resizer, /export function isDetailPanelResizeGestureRecent/);
  // 键盘 ←/→
  assert.match(resizer, /event\.key !== 'ArrowLeft' && event\.key !== 'ArrowRight'/);
  assert.match(resizer, /stepDetailPanelWidth\(width, event\.key, event\.shiftKey\)/);
});

test('109-C: 布局铁律 — 内容区唯一滚动容器，顶栏固定、底部 sticky 主操作不滚', () => {
  // DetailScaffold：外壳 flex-col 不滚动，内容区 min-h-0 flex-1 overflow-y-auto 是唯一滚动容器
  assert.match(scaffold, /className="flex h-full min-h-0 flex-col"/);
  assert.match(scaffold, /data-detail-scaffold-header[\s\S]{0,120}shrink-0/);
  assert.match(scaffold, /data-detail-scroll className="min-h-0 flex-1 overflow-y-auto/);
  // 底部主操作 sticky（在内容滚动容器内吸底，不随正文滚走；Item 109 吸底基准改 0，主按钮完整可见）
  assert.match(css, /\.sg-detail-sticky-footer\s*\{[\s\S]*?position:\s*sticky/);
  assert.match(css, /\.sg-detail-sticky-footer\s*\{[\s\S]*?bottom:\s*0;/);
  assert.ok(!/\.sg-detail-sticky-footer\s*\{[\s\S]*?bottom:\s*calc\(-1 \* var\(--sg-detail-panel-pad\)\)/.test(css), '吸底负偏移会把主操作裁出视口');
  // 抽屉面板自身不滚动（flex-col + 内部由 DetailScaffold 承载滚动）
  assert.match(drawer, /flex h-full w-full max-w-\[var\(--sg-detail-drawer-w\)\] flex-col/);
  assert.ok(!/sg-detail-drawer-panel[^\n]*overflow-y-auto/.test(drawer), '抽屉外壳不做滚动容器');
});
