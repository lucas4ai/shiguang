import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { UNIFIED_SIZE_TOKENS, DESIGN_PRIMITIVES } from '../design/designTokens';
import {
  DESIGN_FONT_STACK,
  DESIGN_FONT_MONO_STACK,
  DESIGN_FONT_SIZES,
  DESIGN_FONT_WEIGHTS,
  DESIGN_SPACING,
  DESIGN_RADII,
  DESIGN_CONTROL_HEIGHTS,
  DESIGN_TABLE_METRICS,
  DESIGN_MARKDOWN_SCALE,
  TYPE_SCALE,
} from './typography';

/**
 * Item 117 回归锁定（docs/design/design.md v1.1 落库 + 全局 token / 基础层）：
 * A. 规范落库：design.md 成为唯一权威，typography.md / detail-panel.md 顶部醒目取代声明，AGENTS.md 必读表指向 design.md；
 * B. 字体栈：全站 --font-sans 按 Owner 指定顺序（Inter → Apple → Segoe UI → PingFang SC → Microsoft YaHei），
 *    --font-mono 按 design.md，旧栈残留（SF Pro / Hiragino / Noto / HarmonyOS）清零，自托管 Inter 保留；
 * C. Primitive token：--fs-11..20 / --weight-* / --space-1..8 / --radius-sm..pill / --control-height-sm/md/lg /
 *    --table-header-height 38 / --table-header-px 13 / --table-row-height 46，CSS + TS（typography.ts / designTokens.ts）同源；
 * D. 语义字号阶梯：meta 11/16 · label 12/17 · body·reading·ui 13/22(1.7) · title 14/21 · brand 15/22 ·
 *    strong·section 16/24 · display 18/24(1.35) · hero 20/28；旧 10/17/22/28 不再作为内容档；
 * E. 颜色与主题：design.md §8 light/dark 调色板映射进 --sg-*，文本对比度 WCAG AA（light + dark 双主题）；
 * F. Markdown 渲染（design.md §6）：.markdown-body 规则齐备 + MarkdownRenderer / NoteBodyPanel 实际挂载；
 * G. 手机输入控件 16px 平台例外；字距统一 0（旧页标题 tracking-tight 清零）；tag 11/500 胶囊。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const css = read('src/index.css');
const tokensTs = read('src/design/designTokens.ts');
const typographyTs = read('src/utils/typography.ts');
const markdown = read('src/components/MarkdownRenderer.tsx');
const noteBody = read('src/features/NoteBodyPanel.tsx');

const rootIdx = css.indexOf(':root {');
const themeBlock = css.slice(css.indexOf('@theme {'), css.indexOf('/* docs/design/design.md v1.1 §8'));
const rootBlock = css.slice(rootIdx, css.indexOf('.dark,', rootIdx));
const darkBlock = css.slice(css.indexOf('.dark,', rootIdx));
const mobileBlock = css.slice(css.indexOf('Item 117 手机断点'));

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgb.map(f);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const pick = (block: string, name: string) =>
  new RegExp(`\\n\\s*${name}:\\s*(#[0-9a-fA-F]{6});`).exec(block)?.[1]?.toLowerCase() ?? '';

test('117-A: 规范落库 — design.md 为唯一权威，旧两份规范顶部加取代声明，AGENTS.md 必读表指向 design.md', () => {
  const design = read('docs/design/design.md');
  // Item 123：规范升到 v2.1（Linear 调色板 + 表格紧凑/对齐/字体统一 + 右侧栏统一）；版本号与全部章节仍必须落库。
  assert.match(design, /版本\*\*：v2\.1/);
  assert.match(design, /全局正文 \*\*14px\*\*/);
  assert.match(design, /本文是拾光唯一设计规范/);
  // v2.0 全量章节（§1–§19，含 Linear 并入的 §9/§10/§11/§13/§14/§15/§16）
  for (const heading of [
    '## 1. 核心设计原则',
    '## 2. 字体与数字规则',
    '## 3. 基础字号体系',
    '## 4. 表格规范',
    '## 5. 提示与辅助字段语义表',
    '## 6. 内容页 Markdown 渲染规范',
    '## 7. 间距、圆角、控件尺寸与图标',
    '## 8. 颜色与主题 Token',
    '## 9. 层级与深度',
    '## 10. 组件规范',
    '## 11. 响应式断点与触控目标',
    '## 12. 平台例外与落库补充',
    '## 13. Do\'s & Don\'ts',
    '## 14. Iteration Guide',
    '## 15. Known Gaps',
    '## 16. 落地页 / marketing 可选档',
    '## 17. 可直接粘贴的 CSS Tokens 与 Markdown 样式',
    '## 18. 上线验收清单',
    '## 19. 与 v1.1 的差异表',
    '## 20. 与 v2.0 的差异表',
  ]) {
    assert.ok(design.includes(heading), `design.md 缺少章节 ${heading}`);
  }
  // 来源标注：每节 / 关键条目带 [S] / [L] / [M] 标记与「来源与优先级」说明
  assert.match(design, /## 0\. 来源与优先级/);
  for (const marker of ['[S]', '[L]', '[M]']) assert.ok(design.includes(marker), `design.md 缺少来源标记 ${marker}`);
  // 字体栈一节已按 Owner 校准（不再带 Hiragino / Noto）
  assert.ok(
    design.includes('--font-sans: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI",\n    "PingFang SC", "Microsoft YaHei", sans-serif;'),
    'design.md 字体栈应按 Owner 指定顺序'
  );
  const designSans = [...design.matchAll(/--font-sans:\s*([\s\S]*?);/g)].map((m) => m[1]).join('\n');
  assert.ok(designSans.length > 0 && !/Hiragino|Noto Sans CJK/.test(designSans), 'design.md 字体栈声明不得残留 Hiragino / Noto');
  // 平台例外登记（v2.0 升为 §12）
  assert.match(design, /## 12\. 平台例外与落库补充/);
  assert.match(design, /iOS Safari 聚焦时 <16px 会自动放大页面/);

  for (const doc of ['docs/design/typography.md', 'docs/design/detail-panel.md']) {
    const head = read(doc).split(/\r?\n/).slice(0, 8).join('\n');
    assert.match(head, /已被 `docs\/design\/design\.md`/, `${doc} 顶部应有醒目取代声明`);
    assert.match(head, /数值.*以 `design\.md` 为准|一律以 `design\.md` 为准/, `${doc} 应声明数值以 design.md 为准`);
  }
  const agents = read('AGENTS.md');
  assert.match(agents, /\| \[docs\/design\/design\.md\]\(docs\/design\/design\.md\) \|/, 'AGENTS.md 必读表应列入 design.md');
  assert.match(agents, /design\.md v3\.0/, 'AGENTS.md 应将 design.md v3.0 标为 UI 权威规范（Item 164 升级）');
});

test('117-B: 字体栈 — Owner 指定 sand 栈（Inter 起头、无旧栈残留）+ design.md mono + 自托管 Inter 保留', () => {
  const expected = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
  const sans = /--font-sans:\s*([^;]+);/.exec(css)?.[1]?.trim() ?? '';
  const display = /--font-display:\s*([^;]+);/.exec(css)?.[1]?.trim() ?? '';
  assert.equal(sans, expected);
  assert.equal(display, expected, '--font-display 与 --font-sans 同序');
  assert.equal(DESIGN_FONT_STACK, expected);
  assert.equal(UNIFIED_SIZE_TOKENS.fontStack, expected);
  assert.equal(DESIGN_PRIMITIVES.fontStack, expected);
  assert.match(css, /--font-mono:\s*"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace;/);
  assert.equal(DESIGN_FONT_MONO_STACK, '"SFMono-Regular", ui-monospace, Consolas, "Liberation Mono", Menlo, monospace');
  assert.equal(UNIFIED_SIZE_TOKENS.fontMonoStack, DESIGN_FONT_MONO_STACK);
  // 旧栈残留清零（只允许出现在「已移除」类注释中：检查声明行）；Item 122：mono 栈已并入 ui-monospace / Menlo
  const decls = [...css.matchAll(/--font-[a-z-]+:\s*[^;]+;/g)].map((m) => m[0]).join('\n');
  assert.ok(!/SF Pro|Hiragino|Noto|HarmonyOS|JetBrains Mono|system-ui/.test(decls), '旧字体栈残留应清零');
  // 自托管 Inter 仍正常加载（@font-face + preload）
  assert.match(css, /@font-face\s*\{[\s\S]*?font-family:\s*"Inter"[\s\S]*?url\("\/assets\/fonts\/inter-latin-var\.woff2"\)/);
  assert.ok(fs.existsSync(path.join(root, 'public/assets/fonts/inter-latin-var.woff2')));
  // 旧页标题 tracking-tight 清零（字距统一 0；tracking-wide 仅限 uppercase 英文微标签）
  for (const file of ['src/features/SettingsView.tsx', 'src/features/ObjectWorkspace.tsx', 'src/components/MarkdownRenderer.tsx', 'src/components/idea/IdeaDetailView.tsx', 'src/components/task/TaskDetailView.tsx']) {
    assert.ok(!/tracking-tight/.test(read(file)), `${file} 不得再用 tracking-tight`);
  }
  assert.match(themeBlock, /--tracking-tight:\s*0em;[\s\S]*?--tracking-normal:\s*0em;[\s\S]*?--tracking-wide:\s*0\.02em;/);
  assert.match(rootBlock, /--sg-tracking-display:\s*0em;/);
});

test('117-C: Primitive token 落库 — CSS :root 与 TS 同源镜像（字号 / 字重 / 间距 / 圆角 / 控件与表格尺寸）', () => {
  // CSS
  for (const [name, value] of [
    ['--fs-11', '11px'], ['--fs-12', '12px'], ['--fs-14', '14px'],
    ['--fs-16', '16px'], ['--fs-18', '18px'], ['--fs-20', '20px'],
    ['--weight-regular', '400'], ['--weight-medium', '500'], ['--weight-semibold', '600'],
    ['--space-1', '4px'], ['--space-2', '8px'], ['--space-3', '12px'], ['--space-4', '16px'],
    ['--space-5', '20px'], ['--space-6', '24px'], ['--space-8', '32px'],
    ['--radius-pill', '999px'],
    ['--control-height-sm', '28px'], ['--control-height-md', '32px'], ['--control-height-lg', '34px'],
    ['--table-header-height', '34px'], ['--table-header-px', '12px'], ['--table-row-height', '36px'],
  ] as const) {
    assert.match(rootBlock, new RegExp(`${name}:\\s*${value};`), `:root 缺少 primitive ${name}: ${value}`);
  }
  // @theme 圆角阶梯（sm6 / md8 / lg12 / xl16）
  assert.match(themeBlock, /--radius-sm:\s*6px;[\s\S]*?--radius-md:\s*8px;[\s\S]*?--radius-lg:\s*12px;[\s\S]*?--radius-xl:\s*16px;/);

  // TS 同源镜像
  assert.deepEqual(DESIGN_FONT_SIZES, { 11: 11, 12: 12, 14: 14, 16: 16, 18: 18, 20: 20 });
  assert.deepEqual(DESIGN_FONT_WEIGHTS, { regular: 400, medium: 500, semibold: 600 });
  assert.deepEqual([...DESIGN_SPACING], [4, 8, 12, 16, 20, 24, 32]);
  assert.deepEqual(DESIGN_RADII, { sm: 6, md: 8, lg: 12, xl: 16, pill: 999 });
  assert.deepEqual(DESIGN_CONTROL_HEIGHTS, { sm: 28, md: 32, lg: 34 });
  assert.deepEqual(DESIGN_TABLE_METRICS, { headerHeight: 34, headerPx: 12, rowHeight: 36, cellPy: 6 });
  assert.deepEqual(UNIFIED_SIZE_TOKENS.spacingScale, [4, 8, 12, 16, 20, 24, 32]);
  assert.equal(UNIFIED_SIZE_TOKENS.radii.sm, 6);
  assert.equal(UNIFIED_SIZE_TOKENS.radii.xl, 16);
  assert.equal(UNIFIED_SIZE_TOKENS.controlHeights.md, 32);
  assert.equal(UNIFIED_SIZE_TOKENS.controlHeights.lg, 34);
  assert.equal(UNIFIED_SIZE_TOKENS.table.headerHeight, 34);
  assert.equal(UNIFIED_SIZE_TOKENS.table.headerPx, 12);
  assert.equal(UNIFIED_SIZE_TOKENS.table.rowHeight, 36);
  assert.match(tokensTs, /export const DESIGN_PRIMITIVES/);
  assert.match(typographyTs, /export const DESIGN_FONT_SIZES/);
  // 共享类同源
  assert.match(css, /--sg-table-header-h:\s*34px;/);
  assert.match(css, /--sg-table-row-h:\s*36px;/);
});

test('117-D: 语义字号阶梯 — 14px 正文基准（v2.1），内容档收敛 12/14/16/18/20（+ tag 11 / 装饰 10）', () => {
  /* Item 123（Owner 2026-12-31）：正文 14 基准，内容档收敛 12 / 14 / 16 / 18 / 20
     （meta 并入 12、title/brand 并入 16；2xs 10 为装饰档）。 */
  const expected: Record<string, [number, number]> = {
    meta: [12, 17],
    label: [12, 17],
    body: [14, 24],
    ui: [14, 24],
    reading: [14, 24],
    title: [16, 24],
    brand: [16, 24],
    strong: [16, 24],
    section: [16, 24],
    display: [18, 24],
    hero: [20, 28],
  };
  for (const [tier, [size, lead]] of Object.entries(expected)) {
    assert.deepEqual(UNIFIED_SIZE_TOKENS.typography[tier as keyof typeof UNIFIED_SIZE_TOKENS.typography].desktop, [size, lead], `${tier} 阶梯`);
    assert.match(themeBlock, new RegExp(`--text-${tier}:\\s*${size}px;`), `@theme --text-${tier}`);
    assert.match(themeBlock, new RegExp(`--text-${tier}--line-height:\\s*${lead}px;`), `@theme --text-${tier} 行高`);
    assert.match(rootBlock, new RegExp(`--sg-text-${tier}:\\s*var\\(--text-${tier}\\);`), `--sg-text-${tier} 别名`);
  }
  // 正文基准 14/1.7（≈24px）；reading 与 body 同 14
  assert.equal(expected.body[0], 14);
  assert.ok(Math.abs(expected.body[1] / expected.body[0] - 1.7) < 0.03, '正文行高 1.7（14×1.7≈24）');
  assert.deepEqual(expected.reading, expected.body, 'reading 与 body 同 14/1.7');
  assert.ok(Math.abs(expected.display[1] / expected.display[0] - 1.35) < 0.02, 'doc-title 行高 1.35（18/24）');
  // Item 133（design.md v3.0 §21.1）：严格 6 档 11/12/14/16/18/20；装饰档 10/9 并入 11（tag = 11/14）
  assert.deepEqual(UNIFIED_SIZE_TOKENS.typography.tag.desktop, [11, 14], 'tag / 数字徽标 / 头像首字并入 11');
  const sizes = Object.entries(expected).map(([, [s]]) => s);
  assert.ok(sizes.every((n) => [12, 14, 16, 18, 20].includes(n)), `内容档越界: ${sizes.join(',')}`);
  assert.ok(!/--text-2xs:/.test(themeBlock), '--text-2xs（10px 装饰档）已删除');
  assert.match(rootBlock, /--sg-text-2xs:\s*var\(--fs-11\);/);
  assert.match(rootBlock, /--sg-leading-2xs:\s*14px;/);
  // 语义工具类：.sg-meta 12/17（metadata）/ .sg-field-label 12/17 500（filter label）
  assert.match(css, /\.sg-meta\s*\{[\s\S]*?font-size:\s*var\(--sg-text-meta\);[\s\S]*?line-height:\s*var\(--sg-leading-meta\);/);
  assert.match(css, /\.sg-field-label\s*\{[\s\S]*?font-size:\s*var\(--sg-text-label\);[\s\S]*?font-weight:\s*500;/);
  // 字重：400/500/600 为主；700 仅品牌字标（ProgressiveSidebar 唯一 font-bold）
  assert.equal((read('src/components/ProgressiveSidebar.tsx').match(/\bfont-bold\b/g) ?? []).length, 1);
  assert.match(read('src/components/ProgressiveSidebar.tsx'), /text-brand font-bold/);
  // tag 胶囊 11/14/500（--text-tag，§21.1.1 硬规则 4）；.sg-tag__mark 并入 11（Item 133，9px 装饰档删除）
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?font-size:\s*var\(--text-tag\);[\s\S]*?font-weight:\s*500;/);
  assert.match(css, /\.sg-tag__mark\s*\{[\s\S]*?font-size:\s*var\(--sg-text-tag-mark\);/);
  assert.match(rootBlock, /--sg-text-tag-mark:\s*11px;/);
  // TS 别名同步
  assert.match(TYPE_SCALE.pageTitle, /text-hero/);
  assert.match(TYPE_SCALE.docTitle, /text-display/);
  assert.match(TYPE_SCALE.rowMeta, /text-meta/);
});

test('117-E: 颜色与主题 — design.md §8.1 Linear 调色板（Item 123）映射进 --sg-*，文本对比度 WCAG AA（双主题）', () => {
  // light（Linear inverse 体系派生）
  assert.equal(pick(rootBlock, '--sg-canvas'), '#ffffff');
  assert.equal(pick(rootBlock, '--sg-surface'), '#f5f6f6');
  assert.equal(pick(rootBlock, '--sg-surface-raised'), '#f6f7f7');
  assert.equal(pick(rootBlock, '--sg-surface-muted'), '#f0f1f1');
  assert.equal(pick(rootBlock, '--sg-line'), '#e6e6e8');
  assert.equal(pick(rootBlock, '--sg-line-strong'), '#d5d6d9');
  assert.equal(pick(rootBlock, '--sg-ink'), '#0e0e10');
  assert.equal(pick(rootBlock, '--sg-ink-secondary'), '#4b4e57');
  assert.equal(pick(rootBlock, '--sg-ink-muted'), '#63666f');
  assert.equal(pick(rootBlock, '--sg-accent'), '#3f4ab8');
  assert.equal(pick(rootBlock, '--sg-accent-solid'), '#5e6ad2');
  assert.equal(pick(rootBlock, '--sg-accent-hover'), '#4c57c4');
  assert.equal(pick(rootBlock, '--sg-accent-pressed'), '#3a44a0');
  assert.equal(pick(rootBlock, '--sg-on-primary'), '#ffffff');
  assert.equal(pick(rootBlock, '--sg-status-success'), '#147d3a');
  assert.equal(pick(rootBlock, '--sg-status-warning'), '#8f6000');
  assert.equal(pick(rootBlock, '--sg-status-danger'), '#cf222e');
  assert.equal(pick(rootBlock, '--sg-status-info'), '#1a6ac0');
  // dark（Linear 原值）
  assert.match(darkBlock, /^\.dark,\r?\n\[data-theme='dark'\] \{/, '深色主题兼容 .dark 类与 data-theme="dark"');
  assert.equal(pick(darkBlock, '--sg-canvas'), '#010102');
  assert.equal(pick(darkBlock, '--sg-surface'), '#0f1011');
  assert.equal(pick(darkBlock, '--sg-surface-raised'), '#141516');
  assert.equal(pick(darkBlock, '--sg-surface-muted'), '#18191a');
  assert.equal(pick(darkBlock, '--sg-surface-4'), '#191a1b');
  assert.equal(pick(darkBlock, '--sg-line'), '#23252a');
  assert.equal(pick(darkBlock, '--sg-line-strong'), '#34343a');
  assert.equal(pick(darkBlock, '--sg-line-tertiary'), '#3e3e44');
  assert.equal(pick(darkBlock, '--sg-ink'), '#f7f8f8');
  assert.equal(pick(darkBlock, '--sg-ink-secondary'), '#d0d6e0');
  assert.equal(pick(darkBlock, '--sg-ink-muted'), '#8a8f98');
  assert.equal(pick(darkBlock, '--sg-ink-tertiary'), '#62666d');
  assert.equal(pick(darkBlock, '--sg-accent'), '#6b77e0');
  assert.equal(pick(darkBlock, '--sg-accent-solid'), '#5e6ad2');
  // Item 133（design.md v3.0 §8.1 P2-6）：深色 CTA hover AA 安全值 #4c57c4（白字 ≥4.5）。
  assert.equal(pick(darkBlock, '--sg-accent-hover'), '#4c57c4');
  assert.equal(pick(darkBlock, '--sg-accent-pressed'), '#5e69d1');
  assert.equal(pick(darkBlock, '--sg-on-primary'), '#ffffff');
  assert.equal(pick(darkBlock, '--sg-status-success'), '#27a644');
  assert.equal(pick(darkBlock, '--sg-status-warning'), '#f5b944');
  assert.equal(pick(darkBlock, '--sg-status-danger'), '#f2555a');
  assert.equal(pick(darkBlock, '--sg-status-info'), '#4ea7fc');
  // AA：light（对 canvas #ffffff 与 surface-1 #f5f6f6）
  const lightBg = '#f5f6f6';
  for (const name of ['--sg-ink', '--sg-ink-secondary', '--sg-ink-muted', '--sg-ink-subtle', '--sg-accent', '--sg-status-success', '--sg-status-warning', '--sg-status-danger', '--sg-status-info']) {
    const v = pick(rootBlock, name);
    assert.ok(contrast(v, lightBg) >= 4.5, `light ${name} ${v} 对 surface-1 未过 AA: ${contrast(v, lightBg).toFixed(2)}`);
    assert.ok(contrast(v, '#ffffff') >= 4.5, `light ${name} ${v} 对 canvas 未过 AA: ${contrast(v, '#ffffff').toFixed(2)}`);
  }
  assert.ok(contrast(pick(rootBlock, '--sg-on-primary'), pick(rootBlock, '--sg-accent-solid')) >= 4.5, 'light 实心主按钮白字未过 AA');
  // AA：dark（对 canvas #010102 与 surface-1 #0f1011）
  const darkBg = '#0f1011';
  for (const name of ['--sg-ink', '--sg-ink-secondary', '--sg-ink-muted', '--sg-ink-subtle', '--sg-accent', '--sg-status-success', '--sg-status-warning', '--sg-status-danger', '--sg-status-info']) {
    const v = pick(darkBlock, name);
    assert.ok(contrast(v, darkBg) >= 4.5, `dark ${name} ${v} 对 surface-1 未过 AA: ${contrast(v, darkBg).toFixed(2)}`);
  }
  assert.ok(contrast(pick(darkBlock, '--sg-on-primary'), pick(darkBlock, '--sg-accent-solid')) >= 4.5, 'dark 实心主按钮白字未过 AA');
  assert.ok(contrast(pick(darkBlock, '--sg-canvas'), pick(darkBlock, '--sg-ink')) >= 12, 'dark 主文字对比度不足');
  // ink-tertiary 仅装饰（Linear 原值，低于 AA）——不列入正文 AA 断言，语义登记见 design.md §8.1 AA 规则 2
  assert.equal(pick(darkBlock, '--sg-ink-tertiary'), '#62666d');
  assert.equal(pick(rootBlock, '--sg-ink-tertiary'), '#9a9da6');
  // 旧 shiguang 棕金 accent 全量退出
  assert.ok(!/#96681f|#e7b45d|#b9812f/i.test(css), '旧棕金 accent（#96681f / #e7b45d / #b9812f）应已退出 index.css');
  // Tailwind @theme 同步（语义色 = var(--sg-*)）
  for (const [name, value] of [['--color-canvas', 'var(--sg-canvas)'], ['--color-surface', 'var(--sg-surface)'], ['--color-surface-raised', 'var(--sg-surface-raised)'], ['--color-ink', 'var(--sg-ink)'], ['--color-accent', 'var(--sg-accent)'], ['--color-status-danger', 'var(--sg-status-danger)']] as const) {
    assert.match(themeBlock, new RegExp(`${name}:\\s*${escapeRe(value)};`), `@theme ${name} 应与 --sg-* 同源`);
  }
});

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('117-F: Markdown 渲染（design.md §6/§9）— .markdown-body 规则齐备并挂到真实渲染点', () => {
  const md = DESIGN_MARKDOWN_SCALE;
  assert.deepEqual(md.docTitle.size, 18);
  assert.equal(md.docTitle.leadingPx, 24, 'doc-title 18/24（§21.1.1 fs-18 无例外；原 1.35=24.3 未登记已删除）');
  assert.ok(Math.abs(md.docTitle.leading - 24 / 18) < 1e-9);
  assert.equal(md.h1.size, 16);
  assert.equal(md.h2.size, 16);
  assert.equal(md.h3.size, 14);
  assert.equal(md.h4.size, 14);
  assert.equal(md.body.leading, 1.7);
  assert.equal(md.inlineCode.size, 12);
  assert.equal(md.preCode.size, 12);
  assert.equal(md.caption.size, 12);

  // CSS：.markdown-body 系列（design.md §9）
  const mdCss = css.slice(css.indexOf('.markdown-body {'), css.indexOf('/* Article Markdown typography refinements */'));
  assert.ok(mdCss.length > 0, '缺少 .markdown-body 规则区段');
  assert.match(css, /\.doc-title,\s*\.markdown-body \.doc-title\s*\{[\s\S]*?font-size:\s*var\(--fs-18\);[\s\S]*?line-height:\s*var\(--sg-leading-display\);[\s\S]*?margin:\s*0 0 16px;/);
  assert.match(mdCss, /\.markdown-body \{[\s\S]*?font-size:\s*var\(--fs-14\);[\s\S]*?line-height:\s*1\.7;[\s\S]*?letter-spacing:\s*0;/);
  assert.match(mdCss, /\.markdown-body h1 \{[\s\S]*?font-size:\s*var\(--fs-16\);[\s\S]*?line-height:\s*1\.4;[\s\S]*?margin:\s*24px 0 10px;/);
  assert.match(mdCss, /\.markdown-body h2 \{[\s\S]*?font-size:\s*var\(--fs-16\);[\s\S]*?line-height:\s*1\.45;[\s\S]*?margin:\s*20px 0 8px;/);
  assert.match(mdCss, /\.markdown-body h3 \{[\s\S]*?font-size:\s*var\(--fs-14\);[\s\S]*?line-height:\s*1\.5;[\s\S]*?margin:\s*16px 0 6px;/);
  assert.match(mdCss, /\.markdown-body h4 \{[\s\S]*?font-size:\s*var\(--fs-14\);[\s\S]*?line-height:\s*1\.55;[\s\S]*?margin:\s*14px 0 4px;/);
  assert.match(mdCss, /\.markdown-body p,\s*\.markdown-body ul,\s*\.markdown-body ol\s*\{[\s\S]*?margin:\s*0 0 10px;[\s\S]*?line-height:\s*1\.7;/);
  assert.match(mdCss, /\.markdown-body blockquote\s*\{[\s\S]*?padding:\s*2px 0 2px 12px;[\s\S]*?border-left:\s*3px solid var\(--sg-line-strong\);/);
  assert.match(mdCss, /\.markdown-body code\s*\{[\s\S]*?font-family:\s*var\(--font-mono\);[\s\S]*?font-size:\s*var\(--fs-12\);[\s\S]*?line-height:\s*1\.5;[\s\S]*?border-radius:\s*4px;/);
  assert.match(mdCss, /\.markdown-body pre\s*\{[\s\S]*?padding:\s*12px;[\s\S]*?border-radius:\s*var\(--radius-md\);[\s\S]*?background:\s*var\(--sg-surface-raised\);/);
  assert.match(mdCss, /\.markdown-body pre code\s*\{[\s\S]*?font-size:\s*var\(--fs-12\);[\s\S]*?line-height:\s*1\.6;/);
  assert.match(mdCss, /\.markdown-body figcaption,\s*\.markdown-body \.meta\s*\{[\s\S]*?font-size:\s*var\(--fs-12\);[\s\S]*?line-height:\s*1\.5;/);
  assert.match(mdCss, /\.markdown-body thead th\s*\{[\s\S]*?height:\s*var\(--table-header-height\);[\s\S]*?padding-inline:\s*var\(--table-header-px\);[\s\S]*?font-size:\s*var\(--fs-12\);[\s\S]*?font-weight:\s*var\(--weight-semibold\);/);
  assert.match(mdCss, /\.markdown-body tbody tr\s*\{[\s\S]*?height:\s*var\(--table-row-height\);/);
  assert.match(mdCss, /\.markdown-body tbody td\s*\{[\s\S]*?font-size:\s*var\(--fs-14\);[\s\S]*?font-weight:\s*var\(--weight-regular\);/);
  // 渲染点：文档包裹 .markdown-body，标题不再散落 Tailwind 字号类
  assert.match(markdown, /sg-md markdown-body/);
  assert.match(markdown, /<pre>\s*\n?\s*<code>\{codeLines/);
  assert.match(markdown, /className="meta absolute/);
  assert.ok(!/text-hero font-semibold|text-display font-semibold|text-section font-semibold text-ink pt-2/.test(markdown), '标题层级交给 .markdown-body CSS，不再硬编码 Tailwind 字号');
  assert.ok(!/text-\[0\.85em\]/.test(markdown), '行内 code 不再用相对 em 字号（design.md 12/1.5）');
  const clip = read('src/components/clip/ClipDetailView.tsx');
  assert.match(clip, /<MarkdownRenderer /);
  assert.match(noteBody, /<MarkdownRenderer/);
  assert.ok(!/text-reading leading-7/.test(noteBody), '笔记源码编辑器随 reading 13/22，不再硬钉 28px 行高');
});

test('117-G: 手机输入控件 16px 平台例外 + 手机不覆盖语义字号阶梯', () => {
  assert.match(mobileBlock, /@media \(max-width: 767px\)/);
  assert.match(mobileBlock, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(mobileBlock, /\.sg-composer-shell \.sg-composer-textarea[\s\S]{0,80}font-size:\s*var\(--sg-text-strong\)/);
  assert.equal(UNIFIED_SIZE_TOKENS.typography.strong.mobile[0], 16, '手机输入控件 16px 防 iOS 缩放');
  const head = mobileBlock.slice(0, mobileBlock.indexOf('底部 Tab Bar'));
  assert.ok(!/--text-(meta|label|body|ui|reading|title|brand|strong|section|display|hero):\s*\d+px/.test(head), '手机断点不得覆盖语义字号数值（全站同规范）');
  for (const [tier, pair] of Object.entries(UNIFIED_SIZE_TOKENS.typography)) {
    assert.deepEqual(pair.mobile, pair.desktop, `${tier} 手机与桌面同值`);
  }
});
