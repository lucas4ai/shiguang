import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { UNIFIED_SIZE_TOKENS } from '../design/designTokens';

/**
 * Item 89 v3（设计专家团评审后视觉重做）回归锁定：
 * A. 视觉体系：压缩字号阶梯、三层表面、AA 对比度、单一实心主 CTA、统一组件语言；
 * B. PC 详情侧栏：宽度 token（Item 109 默认 400px，原 480px）、顶栏 ⋯ 溢出菜单 + 底部 sticky 主操作、17/24 标题、属性行 32、
 *    长文 15/26 无灰底、子任务列表行、列表行高 40；
 * C. 移动端：输入 ≥16px、详情 sheet 16 圆角 / 36×4 拖拽条、属性行 40、设置 inset-grouped、
 *    日历下半屏当日议程。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const drawer = read('src/components/shared/ObjectDetailDrawer.tsx');
const workspace = read('src/features/ObjectWorkspace.tsx');
const detailPanel = read('src/components/shared/DetailPanel.tsx');
const ideaView = read('src/features/idea/IdeaView.tsx');
const task = read('src/components/task/TaskDetailView.tsx');
const idea = read('src/components/idea/IdeaDetailView.tsx');
const calendar = read('src/features/GlobalCalendarView.tsx');
const settings = read('src/features/SettingsView.tsx');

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

test('89v3-A1（Item 123 校准）: 14px 正文基准阶梯 — 内容档 12/14/16/18/20（+ tag 11 / 装饰 10）', () => {
  const typ = UNIFIED_SIZE_TOKENS.typography;
  assert.deepEqual(typ['2xs'].desktop, [10, 14], '2xs 仅装饰（头像首字 / 数字徽标）');
  assert.deepEqual(typ.meta.desktop, [12, 17], 'meta 并入 12 档（Item 123）');
  assert.deepEqual(typ.label.desktop, [12, 17]);
  assert.deepEqual(typ.body.desktop, [14, 24], '正文基准 14px / 行高 1.7≈24');
  assert.deepEqual(typ.ui.desktop, [14, 24]);
  assert.deepEqual(typ.reading.desktop, [14, 24], 'reading 与正文同 14/1.7（长文 24px）');
  assert.deepEqual(typ.title.desktop, [16, 24], '标题档 16（原 14 并入）');
  assert.deepEqual(typ.brand.desktop, [16, 24], '品牌档 16（原 15 并入）');
  assert.deepEqual(typ.section.desktop, [16, 24]);
  assert.deepEqual(typ.strong.desktop, [16, 24]);
  assert.deepEqual(typ.display.desktop, [18, 24]);
  assert.deepEqual(typ.hero.desktop, [20, 28]);
  // Item 117：手机与桌面同一套阶梯（不再降档），输入档 strong 保持 16/24（iOS 防缩放平台例外）。
  for (const [tier, pair] of Object.entries(typ)) {
    assert.deepEqual(pair.mobile, pair.desktop, `${tier} 手机与桌面同规范`);
  }
  assert.deepEqual(typ.strong.mobile, [16, 24], '手机输入控件 16/24');
  const sizes = Object.values(typ).map((p) => p.desktop[0] as number);
  assert.ok(!sizes.includes(17) && !sizes.includes(22) && !sizes.includes(28), '旧 17/22/28 不再作为内容档');
});

test('89v3-A2（Item 117 校准）: design.md v1.1 深浅调色板 + WCAG AA 对比度（浅 / 深双主题）', () => {
  const pick = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)?.[1]?.toLowerCase() ?? '';
  const canvas = pick('--sg-canvas');
  const surface = pick('--sg-surface');
  const ink = pick('--sg-ink');
  const inkSecondary = pick('--sg-ink-secondary');
  const inkMuted = pick('--sg-ink-muted');
  const inkSubtle = pick('--sg-ink-subtle');
  const accent = pick('--sg-accent');
  const accentSolid = pick('--sg-accent-solid');
  // design.md §8 light 调色板（AA 安全校准值见 index.css :root 注释）
  // Item 123：Linear 调色板（浅色由 inverse 体系派生）
  assert.equal(canvas, '#ffffff');
  assert.equal(surface, '#f5f6f6');
  assert.equal(ink, '#0e0e10');
  assert.equal(inkSecondary, '#4b4e57');
  assert.equal(inkMuted, '#63666f');
  assert.equal(inkSubtle, '#6b6f7a');
  assert.equal(accent, '#3f4ab8');
  assert.equal(accentSolid, '#5e6ad2');
  assert.ok(contrast(ink, canvas) >= 12, `正文主色对比度不足: ${contrast(ink, canvas)}`);
  assert.ok(contrast(inkSecondary, canvas) >= 4.5, `ink-secondary 未过 AA: ${contrast(inkSecondary, canvas)}`);
  assert.ok(contrast(inkMuted, canvas) >= 4.5, `ink-muted 未过 AA: ${contrast(inkMuted, canvas)}`);
  assert.ok(contrast(inkSubtle, canvas) >= 4.5, `ink-subtle 未过 AA: ${contrast(inkSubtle, canvas)}`);
  assert.ok(contrast('#ffffff', accentSolid) >= 4.5, `实心 CTA 白字未过 AA: ${contrast('#ffffff', accentSolid)}`);
  assert.ok(contrast(accent, canvas) >= 4.5, `accent 文字未过 AA: ${contrast(accent, canvas)}`);
  for (const [name, value] of [['--sg-status-success', pick('--sg-status-success')], ['--sg-status-warning', pick('--sg-status-warning')], ['--sg-status-danger', pick('--sg-status-danger')], ['--sg-status-info', pick('--sg-status-info')]] as const) {
    assert.ok(contrast(value, canvas) >= 4.5, `${name} 未过 AA: ${contrast(value, canvas)}`);
  }
  // 深色主题（design.md §8 dark）
  const rootIdx = css.indexOf(':root {');
  const darkBlock = css.slice(css.indexOf('.dark,', rootIdx));
  const darkPick = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(darkBlock)?.[1]?.toLowerCase() ?? '';
  assert.equal(darkPick('--sg-canvas'), '#010102');
  assert.equal(darkPick('--sg-surface'), '#0f1011');
  assert.equal(darkPick('--sg-ink'), '#f7f8f8');
  assert.equal(darkPick('--sg-accent'), '#6b77e0');
  assert.equal(darkPick('--sg-accent-solid'), '#5e6ad2');
  assert.ok(contrast(darkPick('--sg-ink-muted'), darkPick('--sg-surface')) >= 4.5, '深色 ink-muted 未过 AA');
  assert.ok(contrast(darkPick('--sg-ink-secondary'), darkPick('--sg-surface')) >= 4.5, '深色 ink-secondary 未过 AA');
  assert.match(css, /--sg-surface-inset:\s*color-mix\(in srgb, #f0f1f1 55%, #f5f6f6\)/);
  assert.match(css, /--sg-shadow-card:\s*0 1px 3px rgba\(0, 0, 0, 0\.06\)/);
  assert.match(css, /--sg-accent-soft:\s*color-mix\(in srgb, #5e6ad2 12%, var\(--sg-surface\)\)/);
});

test('89v3-A3: 唯一实心主 CTA — 任务/待办/灵感 主操作用 primary，其余 ghost；删除收进 ⋯ 菜单', () => {
  assert.match(task, /renderTaskPrimary/);
  assert.match(task, /renderTaskSecondary/);
  // secondary 全部用 ghost，不得再出现 primary
  const secondaryBlock = task.slice(task.indexOf('const renderTaskSecondary'), task.indexOf('const renderTaskPrimary'));
  assert.ok(!secondaryBlock.includes('--primary'), '次要操作不再与主操作同权重');
  assert.match(task, /<DetailPanelStickyFooter>/);
  assert.match(idea, /<DetailPanelStickyFooter>/);
  assert.match(workspace, /<DetailPanelStickyFooter>/);
  // Item 107 / Item 112：抽屉顶栏右上角三个独立图标（元数据 / AI 整理 / 删除），删除红字 + 二次确认
  // 抽到共享原语 DetailPanelActions（所有对象侧边栏统一复用）。
  assert.match(detailPanel, /data-detail-action="metadata"/);
  assert.match(detailPanel, /data-detail-action="reparse"/);
  assert.match(detailPanel, /data-detail-action="delete"/);
  assert.match(detailPanel, /sg-detail-icon-btn--danger/);
  assert.match(detailPanel, /data-detail-delete-confirm/);
  assert.match(workspace, /<DetailPanelActions/);
  assert.match(workspace, /specLabel=\{getSpecLabel\(obj\.spec_urn\)\}/);
  assert.match(task, /<DetailPanelActions/);
  assert.match(idea, /<DetailPanelActions/);
  assert.match(ideaView, /onDelete=\{onDelete\}/, 'IdeaView 透传删除回调给详情三图标组');
  assert.ok(!workspace.includes('<DetailPanelDangerZone>'), '抽屉删除不常驻正文视线（收进顶栏图标 + 确认）');
  assert.ok(detailPanel.includes('删除{specLabel}'), '删除确认文案带对象类型语义');
});

test('89v3-A4: 统一组件语言 — 子任务列表行、长文无灰底、属性行 hover、分组标题 icon、ObjectCard 泄漏修复', () => {
  assert.match(css, /\.sg-detail-subtask-row\s*\{/);
  assert.match(css, /\.sg-detail-prose-field\s*\{[\s\S]*?background:\s*transparent/);
  assert.match(css, /\.sg-detail-prose-field\s*\{[\s\S]*?font-size:\s*var\(--sg-detail-reading-size\)/);
  assert.match(css, /\.sg-detail-prop:hover\s*\{/);
  assert.match(css, /\.sg-detail-section__head--icon/);
  assert.match(read('src/components/SchemaFieldEditor.tsx'), /sg-detail-subtask-row/);
  assert.match(task, /sg-detail-prose-field/);
  assert.match(idea, /sg-detail-prose-field/);
  assert.match(task, /icon=\{</);
  const card = read('src/components/ObjectCard.tsx');
  assert.ok(!/rowMeta\} text-ink-muted leading-relaxed/.test(card), 'ObjectCard rowMeta 不再泄漏 leading-relaxed');
});

test('89v3-B: PC 详情侧栏 — 宽度 token（Item 109 默认 400px） / 14% 遮罩 / 顶栏 ⋯ / 17-24 标题 / 行 32 / 段间 24 / 列表行 40', () => {
  // Item 109 校准：抽屉宽度 480px → --sg-detail-drawer-w（默认 400px，可拖拽 320–640）。
  assert.match(drawer, /max-w-\[var\(--sg-detail-drawer-w\)\]/);
  assert.match(css, /--sg-detail-drawer-w:\s*400px/);
  assert.match(drawer, /bg-black\/\[0\.14\]/);
  assert.match(css, /--sg-detail-title-size:\s*var\(--text-section\)/);
  assert.match(css, /--sg-detail-panel-gap:\s*var\(--sg-space-5\)/);
  assert.match(css, /--sg-detail-row-min-h:\s*32px/);
  assert.match(css, /--sg-detail-prop-label-w:\s*76px/);
  assert.match(css, /\.sg-detail-sticky-footer\s*\{[\s\S]*?position:\s*sticky/);
  assert.match(css, /\.sg-detail-menu-btn\s*\{/);
  // Item 128：日历右栏与对象抽屉共用同一 44px 顶栏 / 关闭按钮规则（选择器列表）。
  assert.match(css, /\[data-object-detail-drawer\] \[data-detail-scaffold-header\],[\s\S]{0,120}min-height:\s*44px/);
  assert.match(css, /\[data-calendar-detail-panel\] \[data-detail-scaffold-header\]\s*\{\s*min-height:\s*44px/);
  // Item 119 校准（design.md §4 表格规范）：行高不再硬编码 40px（走 --table-row-height 46 的 .sg-table-row），
  // 首列不再一刀切 ink/500（由 ObjectTable 列语义决定：主信息 13/500 · 日期计数 12/400）；表头颜色 secondary。
  assert.match(css, /\.sg-table-row\s*\{[\s\S]*?height:\s*var\(--table-row-height\)/);
  assert.match(css, /\[data-object-table\] thead th\s*\{[\s\S]*?color:\s*var\(--sg-ink-muted\)/);
  assert.ok(!/\[data-object-table\] tbody td\s*\{[\s\S]{0,40}height:\s*40px/.test(css), '表格行高不再硬编码 40px');
  assert.ok(!/\[data-object-table\] tbody td:first-child/.test(css), '首列不再一刀切 ink/500');
});

test('89v3-C: 移动端 — 输入 ≥16px、详情 sheet 16/36×4/行 40、设置 inset-grouped、日历当日议程', () => {
  assert.match(css, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(css, /\.sg-mobile-sheet\.sg-detail-sheet\s*\{\s*border-radius:\s*16px 16px 0 0/);
  assert.match(css, /\.sg-mobile-sheet\.sg-detail-sheet \.sg-mobile-sheet__handle\s*\{[\s\S]*?width:\s*36px;[\s\S]*?height:\s*4px/);
  assert.match(css, /--sg-detail-row-min-h:\s*40px/);
  assert.match(css, /\[data-mobile-tabbar\] button > span:last-child\s*\{[\s\S]*?font-size:\s*var\(--sg-text-meta\)/);
  assert.match(css, /\[data-settings-root\]\s*\{\s*gap:\s*var\(--sg-space-4\)/);
  assert.match(css, /\[data-settings-root\] \[data-settings-actions\]\s*\{[\s\S]*?flex-direction:\s*row/);
  assert.match(settings, /sg-settings-group/);
  assert.match(calendar, /data-calendar-mobile-agenda/);
  assert.match(calendar, /当日议程/);
  // Item 113：手机紧凑月历日期热区由 30px 圆 + ::after 改为整格按钮（≥44px），
  // 旧契约校准为「整格绝对定位热区 + 固定 44px 格高」。
  assert.match(read('src/components/calendar/Calendar.tsx'), /min-h-\[44px\]/);
  assert.match(
    read('src/components/calendar/Calendar.tsx'),
    /data-calendar-date=\{key\}[\s\S]{0,260}absolute inset-0/
  );
});
