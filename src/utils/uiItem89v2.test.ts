import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { UNIFIED_SIZE_TOKENS } from '../design/designTokens';

/**
 * Item 89 v2 返工回归（Owner 看截图反馈）：
 * - 右侧栏清理无关技术字段 + 文本比主内容降一档（共用同一 token 阶梯）；
 * - 设置页控件/分组/卡片间距收紧并复用共享 token 类；
 * - 移动端字号阶梯整体下调，正文仍 ≥13px，输入与 composer 镜像保持 16px 同档。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const workspace = read('src/features/ObjectWorkspace.tsx');
const detailPanel = read('src/components/shared/DetailPanel.tsx');
const settings = read('src/features/SettingsView.tsx');

test('89v2-1: 右侧栏文本降一档，全部复用 @theme 阶梯，无独立字面量字号', () => {
  const start = css.indexOf('Item 89 v2 视觉尺寸校准');
  assert.ok(start > 0, '缺少 Item 89 v2 视觉尺寸校准区段');
  const block = css.slice(start, css.indexOf('设置页共享紧凑节奏 token', start));
  assert.match(block, /\[data-object-detail-drawer\][\s\S]*?\.text-display[\s\S]*?font-size:\s*var\(--sg-drawer-title\)/);
  assert.match(block, /\[data-object-detail-drawer\][\s\S]*?\.text-title[\s\S]*?font-size:\s*var\(--sg-drawer-body\)/);
  assert.match(block, /--sg-drawer-title:\s*var\(--text-title\)/);
  assert.match(block, /--sg-drawer-body:\s*var\(--text-body\)/);
  assert.ok(!/\bfont-size:\s*\d+px/.test(block), '右侧栏不得新增独立 px 字号');
  assert.match(css, /--sg-detail-title-size:\s*var\(--text-section\)/);
  assert.match(css, /--sg-detail-panel-gap:\s*24px;/);
  assert.match(block, /\[data-object-detail-drawer\] \[data-detail-content-card\] input[\s\S]*?padding:\s*var\(--sg-space-1\) var\(--sg-space-2\)/);
});

test('89v2-2: 右侧栏字段裁剪 + 商业详情面板重做 — 属性行/分区，隐藏技术字段', () => {
  assert.match(workspace, /useDetailPresentation\(\)/);
  assert.match(workspace, /const inDrawer = useDetailPresentation\(\) === 'drawer'/);
  assert.match(workspace, /!isNote && !inDrawer && \([\s\S]{0,160}条操作/);
  assert.match(workspace, /\{!inDrawer && \(\s*<div className="flex flex-wrap items-center gap-2 text-meta text-ink-muted">[\s\S]{0,260}v\{obj\.schema_version\}/);
  assert.match(workspace, /model\.spec && readonlyFields\.length > 0 && !inDrawer/);
  assert.match(workspace, /<DetailPanelBody>/);
  assert.match(workspace, /<DetailPanelSection[\s\S]{0,200}title="状态与属性"/);
  // Item 140：抽屉属性分区改为 DetailPanelFieldSection（= DetailPanelSection + DetailPanelFieldList + 恢复默认入口）
  assert.match(workspace, /<DetailPanel(Field)?Section[\s\S]{0,200}title="属性"[\s\S]{0,80}divided/);
  // Item 107 / Item 112：顶栏右上角改为三个独立图标操作（元数据 / AI 整理 / 删除）+ 删除确认，
  // 抽成共享原语 DetailPanelActions。
  assert.match(detailPanel, /data-detail-action="metadata"/);
  assert.match(detailPanel, /data-detail-action="delete"/);
  assert.match(workspace, /<DetailPanelActions/);
  assert.match(workspace, /<DetailPanelStickyFooter>/);
  // 抽屉分支不再渲染字段内部 key / hint 徽标 / 协议版本
  const branchStart = workspace.indexOf('if (inDrawer) {');
  const branchEnd = workspace.indexOf('className="group border-t border-line pt-4', branchStart);
  assert.ok(branchStart > 0 && branchEnd > branchStart);
  const drawerFieldBranch = workspace.slice(branchStart, branchEnd);
  assert.ok(!/内部字段/.test(drawerFieldBranch), '抽屉属性行不显示内部 key');
  assert.ok(!/mergeHints|hint/.test(drawerFieldBranch), '抽屉属性行不显示 hint 徽标');
  assert.match(drawerFieldBranch, /<DetailPanelProp/);
});

test('89v2-3: 设置页紧凑节奏 — 共享 token 类替换散落 padding/gap', () => {
  assert.match(css, /--sg-settings-group-gap:\s*var\(--sg-space-3\)/);
  assert.match(css, /--sg-settings-card-gap:\s*var\(--sg-space-3\)/);
  assert.match(css, /--sg-settings-btn-py:\s*var\(--sg-space-1\)/);
  assert.match(css, /\.sg-settings-card\s*\{[\s\S]*?padding:\s*var\(--sg-card-pad\)/);
  assert.match(css, /\.sg-settings-btn\s*\{[\s\S]*?padding:\s*var\(--sg-settings-btn-py\) var\(--sg-settings-btn-px\)/);
  assert.match(settings, /sg-settings-group/);
  assert.match(settings, /sg-settings-card/);
  assert.match(settings, /sg-settings-btn/);
  assert.ok(!/px-3\.5 py-2/.test(settings), '不再散落 14px/8px 按钮内边距');
  assert.ok(!/\bsg-card-pad space-y-/.test(settings), '卡片内间距统一走 sg-settings-card');
});

test('89v2-4（Item 117 校准）: 手机与桌面同一套字号阶梯（不再降档），输入仍 ≥16px 平台例外', () => {
  const typ = UNIFIED_SIZE_TOKENS.typography;
  for (const [, pair] of Object.entries(typ)) {
    assert.deepEqual(pair.mobile, pair.desktop, '手机与桌面同一套语义字号（design.md v1.1）');
  }
  assert.equal(typ.body.mobile[0], 14, '正文基准 14px 全站一致（Item 123）');
  assert.equal(typ.title.mobile[0], 16);
  assert.equal(typ.display.mobile[0], 18);
  // 行高保持舒适（不压扁）：正文 1.7、标题 ≥1.4、阅读 1.7。
  const ratio = (tier: 'body' | 'title' | 'reading') => typ[tier].mobile[1] / typ[tier].mobile[0];
  assert.ok(ratio('body') >= 1.6, `正文行高过紧: ${ratio('body')}`);
  assert.ok(ratio('title') >= 1.4, `行标题行高过紧: ${ratio('title')}`);
  assert.equal(typ.meta.mobile[0], 12, 'meta 并入 12 档（Item 123）');
  assert.ok(ratio('reading') >= 1.6, `阅读行高过紧: ${ratio('reading')}`);
  assert.equal(typ.hero.mobile[0], 20);
  assert.equal(typ.strong.mobile[0], 16, 'composer / 输入档保持 16px（iOS 防缩放平台例外 + §4.5 镜像同档）');
  const mobile = css.slice(css.indexOf('Item 117 手机断点'));
  assert.match(mobile, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(mobile, /\.sg-composer-shell \.sg-composer-textarea[\s\S]{0,80}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?font-size:\s*var\(--text-tag\);/, '标签胶囊 11/14/500 不回归（§21.1.1 硬规则 4）');
});
