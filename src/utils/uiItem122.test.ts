import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COLOR_SEMANTICS,
  BORDER,
  DESIGN_RADIUS,
  DESIGN_TOKENS,
  FOCUS_RING,
  HAIRLINE,
  SURFACE_LADDER,
  UNIFIED_SIZE_TOKENS,
  DENSITY,
  CONTROL_TOKENS,
} from '../design/designTokens';
import { UI_BADGE, UI_BUTTON, UI_FOCUS, UI_INPUT, UI_SURFACE, UI_TABS } from '../design/uiKit';
import {
  DESIGN_FOCUS_RING,
  DESIGN_FONT_MONO_STACK,
  DESIGN_HAIRLINES,
  DESIGN_RADII_EXT,
  DESIGN_SPACING_LAYOUT,
  DESIGN_SURFACE_LADDER,
} from './typography';

/**
 * Item 122 回归锁定（docs/design/design.md v2.0 整合版落库）：
 * A. 规范落库：design.md v2.0（来源与优先级 §0 + [S]/[L]/[M] 标注 + 与 v1.1 差异表 §19）；
 *    detail-panel.md / typography.md / AGENTS.md 指向 v2.0；验收文档 ui-item122-acceptance.md 存在。
 * B. CSS token：四层表面阶梯（surface-1..4，深/浅各一套，surface-4 补档）、hairline 三级（含 tertiary）、
 *    焦点环（2px accent 50%）、圆角 xs/xxl/full、间距 48/96、accent-pressed；@theme 同步（bg-surface-1..4 / border-hairline）。
 * C. TS 镜像同源：SURFACE_LADDER / HAIRLINE / FOCUS_RING / DESIGN_* / UI_SURFACE。
 * D. 应用：全局 :focus-visible 2px accent 50% 兜底；卡片=surface-1+hairline；菜单=surface-menu+hairline-strong；
 *    Sheet=surface-1；按钮 hover/pressed/focus 三态；文本输入 focused 2px 环 + px-3；Tab/pill-toggle 选中=surface-2 抬升；
 *    status-badge pill 2px 8px + 11/600；全仓不再残留 ring-accent/30 或 /40。
 * E. 手机与 PC 同一套 token（不覆盖颜色/字阶，输入 16 平台例外、触控 40/44 保留）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const design = read('docs/design/design.md');
const rootIdx = css.indexOf(':root {');
const rootBlock = css.slice(rootIdx, css.indexOf('.dark,', rootIdx));
const darkBlock = css.slice(css.indexOf('.dark,', rootIdx), css.indexOf('@layer base'));
const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('/* docs/design/design.md v1.1 §8'));
const mobileBlock = css.slice(css.indexOf('Item 117 手机断点'));

const pick = (block: string, name: string) =>
  new RegExp(`\\n\\s*${name}:\\s*(#[0-9a-fA-F]{6});`).exec(block)?.[1]?.toLowerCase() ?? '';

test('122-A: 规范落库 — design.md v2.x 来源标注 + 差异表；旧文档与 AGENTS.md 指向 v2.x（Item 123 起为 v2.1）', () => {
  assert.match(design, /版本\*\*：v2\.[01]/);
  assert.match(design, /## 0\. 来源与优先级/);
  // 合并规则三条 + 三种来源标记
  assert.match(design, /A 没有涉及的 → 采用 B/);
  assert.match(design, /A 涉及且属特别处理的 → 保留 A/);
  assert.match(design, /A 涉及但只是通用 \/ 可优化的/);
  for (const marker of ['`[S]`', '`[L]`', '`[M]`']) assert.ok(design.includes(marker), `缺少来源标记 ${marker}`);
  // 合并定案要点落库
  for (const needle of [
    '四层表面阶梯',
    'hairline 三级',
    '焦点环',
    '`2px`',
    '50% 不透明度',
    'Do\'s & Don\'ts',
    '响应式断点与触控目标',
    'Iteration Guide',
    'Known Gaps',
    '与 v1.1 的差异表',
    '落地页 / marketing 可选档',
    '12 / 600',
    '2px 8px',
  ]) {
    assert.ok(design.includes(needle), `design.md 缺少合并要点：${needle}`);
  }
  // 应用内禁用 Linear 大 display / 负字距（只在 §16 附录出现）
  assert.match(design, /80px display、负字距、spotlight 卡）\*\*不进入应用内\*\*/, '应用内仍禁用 Linear 营销语汇');
  assert.match(design, /调色板.*自 v2\.1 起进入应用内/, '调色板自 v2.1 起进入应用内');
  // 旧两份文档顶部指向 v2.0
  for (const doc of ['docs/design/typography.md', 'docs/design/detail-panel.md']) {
    const head = read(doc).split(/\r?\n/).slice(0, 8).join('\n');
    assert.match(head, /design\.md/, `${doc} 顶部应指向 design.md`);
    assert.match(head, /v2\.[01]/, `${doc} 顶部应标注 v2.x`);
  }
  // AGENTS.md 必读表指向 v2.0
  const agents = read('AGENTS.md');
  assert.match(agents, /docs\/design\/design\.md/, 'AGENTS.md 必读表应列 design.md');
  assert.match(agents, /v3\.[0-9]/, 'AGENTS.md 应标注 design.md v3.x（Item 164 升级）');
  assert.ok(!/Owner v1\.1 设计规范是唯一权威/.test(agents), 'AGENTS.md 不应再写 v1.1');
  // 验收文档存在
  assert.ok(fs.existsSync(path.join(root, 'docs/design/ui-item122-acceptance.md')), '缺少 ui-item122-acceptance.md');
});

test('122-B: CSS token — 四层表面阶梯 / hairline 三级 / 焦点环 / 圆角 xs·xxl·full / 间距 48·96 / accent-pressed', () => {
  // 表面阶梯（浅色）
  assert.equal(pick(rootBlock, '--sg-surface-4'), '#e9eaeb', '浅色 surface-4（Item 123 Linear inverse）');
  assert.match(rootBlock, /--sg-surface-1:\s*var\(--sg-surface\);/);
  assert.match(rootBlock, /--sg-surface-2:\s*var\(--sg-surface-raised\);/);
  assert.match(rootBlock, /--sg-surface-3:\s*var\(--sg-surface-muted\);/);
  assert.equal(pick(rootBlock, '--sg-surface-menu'), '#ffffff');
  // 表面阶梯（深色）
  assert.equal(pick(darkBlock, '--sg-surface-4'), '#191a1b', '深色 surface-4（Item 123 Linear 原值）');
  // 与 v1.1 现有档位向上兼容
  assert.equal(pick(rootBlock, '--sg-surface'), '#f5f6f6');
  assert.equal(pick(darkBlock, '--sg-surface'), '#0f1011');
  assert.equal(pick(darkBlock, '--sg-surface-raised'), '#141516');
  assert.equal(pick(darkBlock, '--sg-surface-muted'), '#18191a');
  // hairline 三级
  assert.equal(pick(rootBlock, '--sg-line-tertiary'), '#c4c6cc');
  assert.equal(pick(darkBlock, '--sg-line-tertiary'), '#3e3e44');
  assert.match(rootBlock, /--sg-hairline-tertiary:\s*#c4c6cc;/);
  assert.match(darkBlock, /--sg-hairline-tertiary:\s*#3e3e44;/);
  assert.match(rootBlock, /--sg-hairline:\s*var\(--sg-line\);/);
  assert.match(rootBlock, /--sg-hairline-strong:\s*var\(--sg-line-strong\);/);
  // 焦点环：2px accent 50%
  assert.match(rootBlock, /--sg-focus-ring:\s*color-mix\(in srgb, var\(--sg-accent\) 50%, transparent\);/);
  assert.match(rootBlock, /--sg-focus-ring-width:\s*2px;/);
  assert.match(rootBlock, /--sg-focus-ring-offset:\s*1px;/);
  assert.match(rootBlock, /--sg-shadow-focus:\s*0 0 0 var\(--sg-focus-ring-width\) var\(--sg-focus-ring\);/);
  // accent-pressed 补档（深/浅同色相）
  assert.equal(pick(rootBlock, '--sg-accent-pressed'), '#3a44a0');
  assert.equal(pick(darkBlock, '--sg-accent-pressed'), '#5e69d1');
  // 顶部高光（深色有、浅色 none）
  assert.match(rootBlock, /--sg-elevated-highlight:\s*none;/);
  assert.match(darkBlock, /--sg-elevated-highlight:\s*inset 0 1px 0 rgba\(255, 255, 255, 0\.04\);/);
  // 圆角扩展 + 间距
  assert.match(themeBlock, /--radius-xs:\s*4px;/);
  assert.match(themeBlock, /--radius-xxl:\s*24px;/);
  assert.match(themeBlock, /--radius-full:\s*9999px;/);
  assert.match(rootBlock, /--space-xxl:\s*48px;/);
  assert.match(rootBlock, /--space-section:\s*96px;/);
  assert.match(rootBlock, /--sg-space-xxl:\s*48px;/);
  assert.match(rootBlock, /--sg-space-section:\s*96px;/);
  // @theme 语义色同步（Tailwind 可用 bg-surface-1..4 / border-hairline*）
  for (const [name, value] of [
    ['--color-surface-1', 'var(--sg-surface-1)'],
    ['--color-surface-4', 'var(--sg-surface-4)'],
    ['--color-hairline', 'var(--sg-hairline)'],
    ['--color-hairline-strong', 'var(--sg-hairline-strong)'],
    ['--color-hairline-tertiary', 'var(--sg-hairline-tertiary)'],
    ['--color-accent-pressed', 'var(--sg-accent-pressed)'],
  ] as const) {
    assert.ok(themeBlock.includes(`${name}: ${value};`), `@theme 缺少 ${name}`);
  }
  // 工具类
  for (const cls of ['.sg-surface-1', '.sg-surface-2', '.sg-surface-3', '.sg-surface-4', '.sg-hairline', '.sg-hairline-strong', '.sg-hairline-tertiary', '.sg-focus-ring']) {
    assert.ok(css.includes(`${cls} {`) || css.includes(`${cls}:focus-visible {`), `缺少层级工具类 ${cls}`);
  }
});

test('122-C: TS 镜像同源 — 表面阶梯 / hairline / 焦点环 / 圆角扩展 / 间距布局档', () => {
  assert.deepEqual(DESIGN_SURFACE_LADDER.dark, {
    canvas: '#010102',
    surface1: '#0F1011',
    surface2: '#141516',
    surface3: '#18191A',
    surface4: '#191A1B',
  });
  assert.deepEqual(DESIGN_SURFACE_LADDER.light, {
    canvas: '#FFFFFF',
    surface1: '#F5F6F6',
    surface2: '#F6F7F7',
    surface3: '#F0F1F1',
    surface4: '#E9EAEB',
  });
  assert.deepEqual(DESIGN_HAIRLINES.dark, { hairline: '#23252A', strong: '#34343A', tertiary: '#3E3E44' });
  assert.deepEqual(DESIGN_HAIRLINES.light, { hairline: '#E6E6E8', strong: '#D5D6D9', tertiary: '#C4C6CC' });
  assert.deepEqual(DESIGN_FOCUS_RING, { width: 2, offset: 1, accentOpacity: 0.5 });
  assert.deepEqual(DESIGN_RADII_EXT, { xs: 4, xxl: 24, full: 9999 });
  assert.deepEqual(DESIGN_SPACING_LAYOUT, { xxl: 48, section: 96 });
  // v1.1 阶梯不变量未被破坏
  assert.deepEqual(UNIFIED_SIZE_TOKENS.spacingScale, [4, 8, 12, 16, 20, 24, 32]);
  assert.equal(UNIFIED_SIZE_TOKENS.radii.sm, 6);
  assert.equal(UNIFIED_SIZE_TOKENS.radii.xl, 16);
  assert.equal(UNIFIED_SIZE_TOKENS.radiiExt.xxl, 24);
  assert.equal(UNIFIED_SIZE_TOKENS.radiiExt.full, 9999);
  assert.equal(DESIGN_RADIUS.xxl, 24);
  assert.equal(DESIGN_RADIUS.full, 9999);
  // mono 栈并入 ui-monospace / Menlo
  assert.equal(DESIGN_FONT_MONO_STACK, '"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace');
  assert.equal(DESIGN_TOKENS.surface.surface1, 'var(--sg-surface-1)');
  assert.equal(SURFACE_LADDER.surface4, 'var(--sg-surface-4)');
  assert.equal(HAIRLINE.tertiary, 'var(--sg-hairline-tertiary)');
  assert.equal(FOCUS_RING.shadow, 'var(--sg-shadow-focus)');
  assert.equal(BORDER.tertiary, 'border border-hairline-tertiary');
  assert.equal(COLOR_SEMANTICS.surface1, 'var(--sg-surface-1)');
  assert.equal(COLOR_SEMANTICS.surface4, 'var(--sg-surface-4)');
  assert.equal(COLOR_SEMANTICS.hairlineTertiary, 'var(--sg-hairline-tertiary)');
  assert.equal(COLOR_SEMANTICS.accentPressed, 'var(--sg-accent-pressed)');
  assert.equal(COLOR_SEMANTICS.focusRing, 'var(--sg-focus-ring)');
  // UI kit 表面层级
  assert.equal(UI_SURFACE.card, 'sg-card');
  assert.match(UI_SURFACE.menu, /sg-popover/);
  assert.match(UI_SURFACE.nested, /bg-surface-4/);
});

test('122-D: 应用 — 全局焦点环兜底 / surface 层级 / 按钮三态 / 输入 focused / pill toggle 选中 / badge 间距', () => {
  // 全局 :focus-visible 兜底（2px accent 50%）
  const baseLayer = css.slice(css.indexOf('@layer base'));
  assert.match(baseLayer, /:where\(a, button, input, select, textarea, summary, \[tabindex\]:not\(\[tabindex='-1'\]\)\):focus-visible\s*\{\s*outline:\s*var\(--sg-focus-ring-width\) solid var\(--sg-focus-ring\);[\s\S]{0,60}outline-offset:\s*var\(--sg-focus-ring-offset\);/, '缺少全局焦点环兜底');
  // 焦点环统一 2px accent 50%（TS 侧）
  assert.match(UI_FOCUS, /focus-visible:ring-2 focus-visible:ring-accent\/50/);
  assert.match(BORDER.focusRing, /focus-visible:ring-2 focus-visible:ring-accent\/50/);
  // 全仓不再残留旧 1px/40% 或 30% 焦点环
  const files = ['src/components', 'src/features', 'src/design'].flatMap((dir) => {
    const out: string[] = [];
    const walk = (d: string) => {
      for (const entry of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
        const rel = `${d}/${entry.name}`;
        if (entry.isDirectory()) walk(rel);
        else if (/\.(ts|tsx)$/.test(entry.name)) out.push(rel);
      }
    };
    walk(dir);
    return out;
  });
  for (const rel of files) {
    const src = read(rel);
    assert.ok(!/focus-visible:ring-1\b/.test(src), `${rel} 残留 1px 焦点环`);
    assert.ok(!/focus-visible:ring-accent\/(30|40)/.test(src), `${rel} 残留 30% / 40% 焦点环`);
  }
  // 输入聚焦态：focused 保持表面 + 2px 环（搜索框 / composer / 抽屉属性）
  assert.match(css, /\.sg-search-field:focus-within\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  assert.match(css, /\.sg-composer-shell:focus-within\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  assert.match(css, /\.sg-settings-btn:focus-visible\s*\{[\s\S]*?outline:\s*var\(--sg-focus-ring-width\) solid var\(--sg-focus-ring\);/);
  // Item 133（§22.3）：设置输入聚焦即显示 2px accent 50% 焦点环（不再仅 :focus-visible + 边框色）。
  assert.match(css, /\.sg-settings-input:focus\s*\{[\s\S]*?box-shadow:\s*var\(--sg-shadow-focus\);/);
  assert.match(css, /\.sg-detail-btn:focus-visible,\s*\n\.sg-detail-icon-btn:focus-visible\s*\{[\s\S]*?outline:\s*var\(--sg-focus-ring-width\) solid var\(--sg-focus-ring\);/);
  // 卡片 / 菜单 / Sheet 的 surface 层级
  assert.match(css, /\.sg-card\s*\{[\s\S]*?background:\s*var\(--sg-surface-1\);[\s\S]*?border:\s*1px solid var\(--sg-hairline\);[\s\S]*?border-radius:\s*var\(--sg-radius-card\);/);
  assert.match(css, /\.sg-popover\s*\{[\s\S]*?background:\s*var\(--sg-surface-menu\);[\s\S]*?border:\s*1px solid var\(--sg-hairline-strong\);/);
  assert.match(css, /\.sg-sheet\s*\{[\s\S]*?background:\s*var\(--sg-surface-1\);[\s\S]*?border-top:\s*1px solid var\(--sg-hairline\);/);
  // 按钮 hover / pressed / focus 三态
  assert.match(UI_BUTTON.variant.primary, /hover:bg-accent-hover/);
  assert.match(UI_BUTTON.variant.primary, /active:bg-accent-pressed/);
  assert.match(UI_BUTTON.variant.secondary, /hover:bg-surface-3/);
  assert.match(UI_BUTTON.variant.secondary, /active:bg-surface-4/);
  assert.match(UI_BUTTON.variant.ghost, /hover:bg-surface-3/);
  assert.match(UI_BUTTON.variant.ghost, /active:bg-surface-4/);
  assert.match(CONTROL_TOKENS.trigger, /active:bg-surface-4/);
  assert.match(DENSITY.button.primary, /active:bg-accent-pressed/);
  assert.match(DENSITY.button.secondary, /active:bg-surface-4/);
  assert.match(css, /\.sg-detail-btn--primary:active\s*\{[\s\S]*?background:\s*var\(--sg-accent-pressed\);/);
  assert.match(css, /\.sg-detail-btn:active,\s*\n\.sg-detail-btn--ghost:active\s*\{[\s\S]*?background:\s*var\(--sg-surface-4\);/);
  // 文本输入（§10.2）
  assert.match(UI_INPUT.base, /bg-surface-1 px-3 text-body/);
  assert.match(UI_INPUT.base, /focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent\/50/);
  assert.match(UI_INPUT.invalid, /focus-visible:ring-status-danger\/50/);
  // status-badge（§10.4）：pill + 2px 8px + 11/600
  assert.match(UI_BADGE.base, /rounded-full border px-2 py-0\.5 text-meta font-semibold/);
  // pill toggle / tab 选中 = surface-2 表面抬升 + ink（不再 accent-soft / accent）
  assert.match(UI_TABS.triggerActive, /bg-surface-2 font-medium text-ink/);
  assert.ok(!/bg-accent-soft/.test(UI_TABS.triggerActive), 'Tab 选中态不再用 accent-soft');
  const underline = read('src/components/UnderlineTabBar.tsx');
  assert.match(underline, /active\s*\n?\s*\?\s*'border border-hairline-strong bg-surface-2 text-ink/);
  assert.match(underline, /'text-ink-muted hover:bg-surface-3 hover:text-ink active:bg-surface-4'/);
  assert.ok(!/active \? 'text-accent font-semibold'/.test(underline), '分段控件计数不再用强调色');
  const tabs = read('src/components/ui/Tabs.tsx');
  assert.match(tabs, /data-\[state=active\]:bg-surface-2/);
  assert.ok(!/data-\[state=active\]:bg-accent-soft/.test(tabs));
});

test('122-E: 手机与 PC 同一套 token（字阶不覆盖 · 输入 16 平台例外 · 触控 40/44 · 深浅同源）', () => {
  // 手机断点不覆盖字阶 / 表面颜色（唯一覆盖 = 输入 16px 与热区/间距）
  const head = mobileBlock.slice(0, mobileBlock.indexOf('底部 Tab Bar'));
  assert.ok(!/--text-(meta|label|body|ui|reading|title|brand|strong|section|display|hero):\s*\d+px/.test(head), '手机断点不得覆盖语义字号');
  assert.ok(!/--sg-surface|--sg-hairline|--sg-focus-ring|--sg-accent/.test(head), '手机断点不得覆盖颜色 / 表面 / 焦点环 token');
  // 输入控件 16px 平台例外
  assert.match(mobileBlock, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(mobileBlock, /\.sg-composer-shell \.sg-composer-textarea,\s*\n\s*\.sg-composer-shell \.sg-composer-mirror\s*\{[\s\S]{0,60}font-size:\s*var\(--sg-text-strong\)/);
  // 触控目标：最小 40 / 主操作与输入 44
  assert.equal(UNIFIED_SIZE_TOKENS.controlHeights.touchMin, 40);
  assert.match(rootBlock, /--sg-touch-min:\s*40px;/);
  assert.match(UI_BUTTON.size.md, /h-11 sm:h-\[var\(--control-height-lg\)\]/, '主操作按钮手机 44 热区');
  assert.match(UI_INPUT.size.sm, /h-11 sm:h-\[var\(--control-height-lg\)\]/, '输入框手机 44 热区');
  assert.match(UI_BUTTON.iconSize.sm, /h-11 w-11/, '图标按钮手机 44×44');
  // 深浅两套调色板都定义新 token（表面对称）
  for (const name of ['--sg-surface-4', '--sg-line-tertiary', '--sg-accent-pressed', '--sg-elevated-highlight']) {
    assert.ok(new RegExp(`\\n\\s*${name}:`).test(rootBlock), `浅色缺少 ${name}`);
    assert.ok(new RegExp(`\\n\\s*${name}:`).test(darkBlock), `深色缺少 ${name}`);
  }
});
