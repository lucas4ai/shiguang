import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  V3_CALENDAR,
  V3_CHIP,
  V3_DETAIL_PANEL,
  V3_DRAG,
  V3_FOCUS,
  V3_FONT_SIZES,
  V3_MOBILE,
  V3_SIDEBAR,
  V3_SPACING,
  V3_TABLE,
  V3_VIEW,
} from '../design/v3Tokens';
import { DETAIL_PANEL_WIDTH } from './detailPanelWidth';

/**
 * Item 133（design.md v3.0 §30 / §30.8 同源校验）：
 * ① CSS `--fs-*` 仅 6 个（11/12/14/16/18/20）；
 * ② 无 10/13/15/17/22/28px 字号字面量（token 文件外）；
 * ③ DETAIL_PANEL_WIDTH.twoColumnMinWidth === 520 与 --sg-detail-two-col-min 一致；
 * ④ 新增 token 在 index.css + v3Tokens.ts 双侧存在且值一致；
 * ⑤ --sg-space-5/6/8 = 20/24/32，--sg-space-1-5 = 6px。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const rootIdx = css.indexOf(':root {');
const rootBlock = css.slice(rootIdx, css.indexOf('.dark,', rootIdx));
const darkBlock = css.slice(css.indexOf('.dark,', rootIdx));
const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('/* docs/design/design.md v2'));

function cssVar(block: string, name: string): string {
  const match = new RegExp(`\\n\\s*${name}:\\s*([^;]+);`).exec(block);
  return match ? match[1].trim() : '';
}

/** 结构 token 分布在多个 `:root` 块（基础 / 详情 / 设置），统一在全文取首个声明。 */
function cssVarAny(name: string): string {
  const match = new RegExp(`\\n\\s*${name}:\\s*([^;]+);`).exec(css);
  return match ? match[1].trim() : '';
}

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(rel, out);
    else if (/\.(tsx?|css)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) out.push(rel);
  }
  return out;
}

test('uiV3Tokens: CSS --fs-* 仅 6 个且值 = 11/12/14/16/18/20', () => {
  const fsDefs = [...css.matchAll(/--fs-(\d+):\s*([^;]+);/g)].map((m) => ({ key: m[1], value: m[2].trim() }));
  assert.deepEqual(fsDefs.map((d) => d.key), ['11', '12', '14', '16', '18', '20'], '只允许 6 档字阶');
  for (const d of fsDefs) assert.equal(d.value, `${d.key}px`);
  assert.deepEqual(V3_FONT_SIZES, { tag: 11, meta: 12, body: 14, title: 16, display: 18, hero: 20 });
  assert.ok(!/--fs-(10|13|15|17|22|28):/.test(css), '禁用档位 primitive 必须不存在');
  assert.ok(!/--text-2xs:/.test(themeBlock), '--text-2xs（10px）已删除');
  assert.ok(!/--text-2xs--line-height:/.test(themeBlock));
  // Item 133：新增 --text-tag 11/14 语义档（等价 --fs-11）。同时规避 Tailwind v4 主题首档缺失
  // 会连带裁剪 .text-meta 工具类 / --text-meta 变量的问题（实测基线构建须保留该首档）。
  assert.match(themeBlock, /--text-tag:\s*11px;/);
  assert.match(themeBlock, /--text-tag--line-height:\s*14px;/);
});

test('uiV3Tokens: 源码无禁用字号字面量（10/13/15/17/22/28px 与 em/rem 字面量）', () => {
  // CSS：去掉自定义属性声明与注释后，仅 .sg-tag 的 font-size: 11px 允许
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const cssNoDecls = cssNoComments.replace(/--[a-z0-9-]+:\s*[^;]+;/g, '');
  const literals = [...cssNoDecls.matchAll(/font-size:\s*(\d+(?:\.\d+)?)(px|rem|em)/g)].map((m) => `${m[1]}${m[2]}`);
  for (const lit of literals) {
    assert.ok(['11px', '1.06em'].includes(lit), `CSS 出现未收口字号 font-size: ${lit}`);
    assert.ok(!/^(10|13|15|17|22|28)px$/.test(lit));
  }
  // TSX / TS：不得出现 text-[Npx] / text-[N em] 硬编码字号；不出现 10/13/15/17/22/28 号 Tailwind 档
  const files = walkFiles('src').filter(
    (rel) =>
      rel !== 'src/index.css' &&
      !rel.startsWith('src/design/') &&
      !rel.startsWith('src/utils/fieldDisplay') &&
      !rel.startsWith('src/utils/uiV3Tokens') &&
      !rel.startsWith('src/utils/uiItem')
  );
  for (const rel of files) {
    const src = read(rel);
    assert.ok(!/text-\[\d+(?:\.\d+)?px\]/.test(src), `${rel} 出现 text-[Npx] 硬编码字号`);
    assert.ok(!/text-\[\d+(?:\.\d+)?(?:em|rem)\]/.test(src), `${rel} 出现 em/rem 字面量字号`);
  }
});

test('uiV3Tokens: space token 纠正 — --sg-space-5/6/8 = 20/24/32，半档 1-5 = 6px', () => {
  assert.equal(cssVarAny('--sg-space-1'), '4px');
  assert.equal(cssVarAny('--sg-space-1-5'), '6px');
  assert.equal(cssVarAny('--sg-space-2'), '8px');
  assert.equal(cssVarAny('--sg-space-3'), '12px');
  assert.equal(cssVarAny('--sg-space-4'), '16px');
  assert.equal(cssVarAny('--sg-space-5'), '20px');
  assert.equal(cssVarAny('--sg-space-6'), '24px');
  assert.equal(cssVarAny('--sg-space-8'), '32px');
  assert.deepEqual(V3_SPACING.scale, { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32 });
  assert.equal(V3_SPACING.half, 6);
  // 抽屉分组间距不借 --sg-space-5（显式 24）
  assert.equal(cssVarAny('--sg-detail-panel-gap'), '24px');
  assert.ok(!/--sg-detail-panel-gap:\s*var\(--sg-space-5\)/.test(css));
});

test('uiV3Tokens: 新增 token 双侧存在 — drag / chip / detail / view / sidebar / mobile / calendar', () => {
  // §30.2 推荐字 chip
  assert.equal(cssVarAny('--chip-height'), `${V3_CHIP.height}px`);
  assert.equal(V3_CHIP.height, 24);
  // §30.4 右侧栏
  assert.equal(cssVarAny('--sg-detail-two-col-min'), `${V3_DETAIL_PANEL.twoColMinWidth}px`);
  assert.equal(cssVarAny('--sg-drawer-overlay-max'), `${V3_DETAIL_PANEL.drawerOverlayMax}px`);
  assert.equal(DETAIL_PANEL_WIDTH.twoColumnMinWidth, 520);
  assert.equal(V3_DETAIL_PANEL.twoColMinWidth, 520);
  assert.equal(DETAIL_PANEL_WIDTH.twoColumnMinWidth, V3_DETAIL_PANEL.twoColMinWidth);
  assert.equal(cssVarAny('--sg-detail-drawer-w'), `${DETAIL_PANEL_WIDTH.default}px`);
  assert.equal(cssVarAny('--sg-detail-prop-label-w'), `${V3_DETAIL_PANEL.labelWidth.desktop}px`);
  assert.equal(cssVarAny('--sg-detail-row-min-h'), `${V3_DETAIL_PANEL.rowMinHeight.desktop}px`);
  // §30.5 拖拽
  assert.equal(cssVarAny('--sg-drag-handle-size'), `${V3_DRAG.handleSize}px`);
  assert.equal(cssVarAny('--sg-drag-handle-hit'), `${V3_DRAG.handleHit}px`);
  assert.equal(cssVarAny('--sg-drag-handle-hit-touch'), `${V3_DRAG.handleHitTouch}px`);
  assert.equal(cssVarAny('--sg-drop-indicator-width'), `${V3_DRAG.indicatorWidth}px`);
  assert.equal(cssVarAny('--sg-drop-indicator-color'), 'var(--sg-accent-solid)');
  assert.match(cssVarAny('--sg-drop-target-border'), /^1px solid color-mix\(in srgb, var\(--sg-accent\) 50%, transparent\)$/);
  assert.equal(cssVarAny('--sg-drag-source-opacity'), String(V3_DRAG.sourceOpacity));
  assert.equal(cssVarAny('--sg-drag-threshold'), `${V3_DRAG.threshold}px`);
  assert.equal(cssVarAny('--sg-drag-longpress-ms'), `${V3_DRAG.longPressMs}ms`);
  assert.equal(cssVarAny('--sg-drag-touch-tolerance'), `${V3_DRAG.touchTolerance}px`);
  assert.equal(cssVarAny('--sg-drag-click-guard'), `${V3_DRAG.clickGuardMs}ms`);
  assert.equal(cssVarAny('--sg-drag-autoscroll-zone'), `${V3_DRAG.autoscrollZone}px`);
  assert.equal(cssVarAny('--sg-drag-autoscroll-step'), `${V3_DRAG.autoscrollMaxStep}px`);
  assert.equal(V3_DRAG.icon, 'GripVertical');
  // §30.6 视图
  assert.equal(cssVarAny('--sg-view-toolbar-h'), `${V3_VIEW.toolbarHeight}px`);
  assert.equal(cssVarAny('--sg-view-toolbar-control-h'), `${V3_VIEW.toolbarControlHeight}px`);
  assert.equal(cssVarAny('--sg-view-tab-h'), `${V3_VIEW.tabHeight}px`);
  assert.equal(cssVarAny('--sg-view-panel-w'), `${V3_VIEW.panelWidth}px`);
  assert.equal(cssVarAny('--sg-view-list-row-h'), `${V3_VIEW.listRowHeight}px`);
  assert.equal(cssVarAny('--sg-view-list-row-meta-h'), `${V3_VIEW.listRowMetaHeight}px`);
  assert.deepEqual(V3_TABLE, V3_VIEW.table);
  assert.deepEqual(V3_TABLE, { headerHeight: 34, rowHeight: 36, compactRowHeight: 32, cellX: 12, cellY: 6 });
  // §30.7 侧栏 / 日历 / 移动端
  assert.equal(cssVarAny('--sg-sidebar-rail-w'), `${V3_SIDEBAR.railWidth}px`);
  assert.equal(cssVarAny('--sg-sidebar-w'), `${V3_SIDEBAR.width}px`);
  assert.equal(cssVarAny('--sg-sidebar-item-h'), `${V3_SIDEBAR.itemHeight}px`);
  assert.equal(cssVarAny('--sg-sidebar-subitem-h'), `${V3_SIDEBAR.subItemHeight}px`);
  assert.equal(cssVarAny('--sg-sidebar-section-h'), `${V3_SIDEBAR.sectionRowHeight}px`);
  assert.equal(cssVarAny('--sg-sidebar-header-h'), `${V3_SIDEBAR.headerHeight}px`);
  assert.equal(cssVarAny('--sg-sidebar-flyout-w'), `${V3_SIDEBAR.flyoutWidth}px`);
  assert.equal(cssVarAny('--sg-sidebar-cover-bg'), 'var(--sg-surface-1)');
  assert.equal(cssVarAny('--sg-mobile-fab-size'), `${V3_MOBILE.fabSize}px`);
  assert.equal(cssVarAny('--sg-settings-switch-w'), `${V3_MOBILE.switch.trackWidth}px`);
  assert.equal(cssVarAny('--sg-settings-switch-h'), `${V3_MOBILE.switch.trackHeight}px`);
  assert.equal(cssVarAny('--sg-settings-switch-knob'), `${V3_MOBILE.switch.knob}px`);
  assert.equal(cssVarAny('--sg-settings-row-h'), `${V3_MOBILE.switch.rowHeight}px`);
  assert.equal(cssVarAny('--sg-settings-btn-min-h'), `${V3_MOBILE.settingsBtnMinHeight.desktop}px`);
  assert.equal(cssVarAny('--sg-settings-btn-min-h-mobile'), `${V3_MOBILE.settingsBtnMinHeight.mobile}px`);
  assert.equal(cssVarAny('--sg-calendar-stage-max-w'), `${V3_CALENDAR.stageMaxWidth}px`);
  assert.equal(cssVarAny('--sg-calendar-row-h'), `${V3_CALENDAR.rowHeight}px`);
  assert.equal(cssVarAny('--sg-calendar-cell-pad'), `${V3_CALENDAR.cellPad}px`);
  assert.equal(cssVarAny('--sg-calendar-selected-circle'), `${V3_CALENDAR.selectedCircle}px`);
  // §29.2 焦点环
  assert.equal(cssVarAny('--sg-focus-ring-width'), `${V3_FOCUS.width}px`);
  assert.equal(cssVarAny('--sg-focus-ring-offset'), `${V3_FOCUS.offset}px`);
  assert.equal(cssVarAny('--sg-shadow-focus'), '0 0 0 var(--sg-focus-ring-width) var(--sg-focus-ring)');
  assert.equal(V3_FOCUS.accentOpacity, 0.5);
});

test('uiV3Tokens: index.css 纠正项 — composer 12 / figcaption 12 / settings 14+环 / 16 手机 / 手机字阶', () => {
  assert.match(css, /\.sg-composer-card\s*\{[\s\S]*?border-radius:\s*var\(--radius-lg\);/);
  assert.ok(!/\.sg-composer-card\s*\{[\s\S]{0,80}border-radius:\s*15px/.test(css), 'composer 圆角 15 已改 12');
  assert.match(css, /\.markdown-body figcaption,\s*\n\.markdown-body \.meta\s*\{[\s\S]*?font-size:\s*var\(--fs-12\);/);
  // 设置按钮 min-h 28 / 输入 14/24 + 34 + 聚焦 2px 环 + 手机 16/24
  assert.match(css, /\.sg-settings-btn\s*\{[\s\S]*?min-height:\s*var\(--sg-settings-btn-min-h\);/);
  assert.match(css, /--sg-settings-btn-min-h:\s*28px;/);
  assert.match(css, /\.sg-settings-input\s*\{[\s\S]*?min-height:\s*var\(--control-height-lg\);[\s\S]*?font-size:\s*var\(--sg-text-body\);[\s\S]*?line-height:\s*var\(--sg-leading-body\);/);
  assert.match(css, /\.sg-settings-input:focus\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);[\s\S]*?outline:\s*none;/);
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.sg-settings-input\s*\{\s*font-size:\s*var\(--sg-text-strong\);\s*line-height:\s*var\(--sg-leading-strong\);\s*min-height:\s*var\(--sg-touch-min\);/);
  // 共享 SearchInput 输入 14（text-body）
  assert.match(read('src/components/shared/SearchInput.tsx'), /text-body text-ink placeholder:text-ink-muted focus:outline-none/);
  // QuickAddShell 外壳 focus-within 2px 环 + 内联输入 14
  const quickAdd = read('src/components/shared/QuickAddShell.tsx');
  assert.match(quickAdd, /focus-within:shadow-\[var\(--sg-shadow-focus\)\]/);
  assert.match(quickAdd, /text-body text-ink placeholder:text-ink-muted/);
  // 装饰档 10 / 9 统一为 11
  assert.equal(cssVar(rootBlock, '--sg-text-2xs'), 'var(--fs-11)');
  assert.equal(cssVar(rootBlock, '--sg-leading-2xs'), '14px');
  assert.equal(cssVar(rootBlock, '--sg-text-tag-mark'), '11px');
  assert.match(css, /\.sg-tag__mark\s*\{[\s\S]*?font-size:\s*var\(--sg-text-tag-mark\);/);
  // 深色 CTA hover AA
  assert.equal(cssVar(rootBlock, '--sg-accent-hover'), '#4c57c4');
  assert.equal(cssVar(darkBlock, '--sg-accent-hover'), '#4c57c4');
});
