import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildToastSummary, compactToastLineText } from '../components/shared/toastState';
import { shouldKeyboardChromeCollapse } from './mobileKeyboard';
import { OBJECT_SPACING, DENSITY, UNIFIED_SIZE_TOKENS } from '../design/designTokens';

/**
 * R17 回归锁定（Owner 2026-12-29 追加 A/B/C）：
 * A. AI 处理结果卡片默认一行摘要 + 行内小图标操作 + 展开详情；去掉重复拒绝与长说明；
 * B. 键盘 / 输入聚焦：隐藏底部 Tab Bar，composer 贴键盘上沿，首页卡片/chips 收起；
 * C. 全站统一尺寸 token（PC 与手机共用一套，移动端降一档）+ 关键组件使用 token class。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');
const toast = read('src/components/shared/Toast.tsx');
const dock = read('src/components/shared/ResultDock.tsx');
const keyboard = read('src/utils/mobileKeyboard.ts');
const tokens = read('src/design/designTokens.ts');
const shell = read('src/components/shared/ObjectPageShell.tsx');
const settings = read('src/features/SettingsView.tsx');
const objectTable = read('src/components/shared/ObjectTable.tsx');
const app = read('src/App.tsx');

test('A: 结果摘要纯函数 — 单对象 `已建待办：标题 · 截止 12-30 23:59` / 多对象计数 / 纯文本去套话', () => {
  assert.equal(
    compactToastLineText({ text: '论文查重（截止 12-30 23:59）' }),
    '论文查重 · 截止 12-30 23:59'
  );
  assert.equal(
    buildToastSummary({
      text: '已完成 AI 处理：新建 1 条（新建待办「论文查重」）。（原件已保存，可回溯）',
      lines: [{ action: 'created', specLabel: '待办', text: '论文查重（截止 12-30 23:59）', objectId: 'o1' }],
    }),
    '已建待办：论文查重 · 截止 12-30 23:59'
  );
  const multi = buildToastSummary({
    text: '已完成 AI 处理：新建 2 条，更新 1 条。',
    lines: [
      { action: 'created', specLabel: '待办', text: '论文查重（截止 12-30）' },
      { action: 'created', specLabel: '账单', text: 'OpenAI（20 CNY）' },
      { action: 'updated', specLabel: '笔记', text: '周会纪要' },
    ],
  });
  assert.match(multi, /^新增 2 · 更新 1：待办「论文查重」、账单「OpenAI」 等 3 项$/);
  assert.equal(
    buildToastSummary({ text: '已完成 AI 处理：新建 1 条（新建待办「论文查重」）。（原件已保存，可回溯）' }),
    '新建 1 条（新建待办「论文查重」）'
  );
  assert.ok(buildToastSummary({ text: 'x'.repeat(100) }).length <= 64);
});

test('A: 结果卡默认一行摘要 + 行内小图标（查看 / 撤销 / 反馈）+ 细进度条，展开才看详情；不再重复拒绝 / 长说明', () => {
  assert.match(toast, /buildToastSummary/);
  assert.match(toast, /data-toast-summary/);
  assert.match(toast, /data-toast-expand/);
  assert.match(toast, /aria-expanded=\{expanded\}/);
  assert.match(toast, /data-toast-progress/);
  assert.match(toast, /data-toast-detail/);
  assert.match(toast, /data-toast-footnote/);
  assert.match(toast, /30s 内可整批撤销，过期自动接受；原件已保存，可回溯。/);
  // 整卡只有一个撤销按钮（行内小图标），不再每行重复「拒绝」
  assert.equal((toast.match(/data-toast-reject/g) ?? []).length, 1, '整卡只保留一个撤销入口');
  assert.ok(!toast.includes('剩余 ${secondsLeft}s 可拒绝'), '移除长倒计时文案');
  assert.ok(!/>\s*拒绝\s*</.test(toast), '不再有「拒绝」文字按钮');
  assert.match(toast, /sg-toast-icon-btn/);
  assert.ok(!dock.includes('结果条内'), '结果条不再有「结果条内 30s…」长提示');
  assert.ok(!dock.includes('UNDO_WINDOW_MS'), 'ResultDock 不再自行算倒计时文案');
  // 桌面 / 手机共用同一张卡；小图标视觉 30 + 热区 40
  assert.match(css, /\[data-toast\] \.sg-toast-icon-btn\s*\{[\s\S]*?width:\s*30px;[\s\S]*?height:\s*30px/);
  assert.match(css, /\[data-toast\] \.sg-toast-icon-btn::after\s*\{[\s\S]*?inset:\s*-5px/);
});

test('B: 键盘 / 输入聚焦 — 手机隐藏 Tab Bar、composer 贴键盘上沿、首页卡片/chips 收起，桌面不受影响', () => {
  // 纯函数：桌面永不收起；手机可输入聚焦或键盘 inset>0 收起
  assert.equal(shouldKeyboardChromeCollapse({ viewportWidth: 1440, editableFocused: true, keyboardInset: 300 }), false);
  assert.equal(shouldKeyboardChromeCollapse({ viewportWidth: 390, editableFocused: false, keyboardInset: 0 }), false);
  assert.equal(shouldKeyboardChromeCollapse({ viewportWidth: 390, editableFocused: true, keyboardInset: 0 }), true);
  assert.equal(shouldKeyboardChromeCollapse({ viewportWidth: 390, editableFocused: false, keyboardInset: 300 }), true);
  // 回归（r18 整屏黑）：键盘出现过又收起后即使焦点残留也必须放回 chrome
  assert.equal(
    shouldKeyboardChromeCollapse({
      viewportWidth: 390,
      editableFocused: true,
      keyboardInset: 0,
      keyboardSeen: true,
      focusedForMs: 10,
    }),
    false
  );
  assert.match(keyboard, /rootEl\.setAttribute\('data-keyboard-open', 'true'\)/);
  assert.match(keyboard, /syncChrome\(/);
  assert.match(keyboard, /isEditableFocusTarget\(target\)\) \{\s*editableFocused = true/);
  assert.match(keyboard, /keyboardSeen/);
  assert.match(keyboard, /clampKeyboardInset\(/);
  assert.match(keyboard, /rootEl\.removeAttribute\('data-keyboard-open'\)/);
  // CSS：隐藏 Tab Bar / chips / 首页卡片 / 标题；composer 贴键盘上沿；无过渡跳动
  const kbCss = css.slice(css.indexOf("html[data-keyboard-open='true'] [data-mobile-tabbar]"));
  assert.ok(kbCss.length > 0, '缺少 R17-B 键盘 CSS 区段');
  assert.match(kbCss, /\[data-mobile-tabbar\][\s\S]{0,120}display:\s*none !important/);
  assert.match(kbCss, /\.sg-composer-suggestions/);
  assert.match(kbCss, /\[data-home-digest-facts\] > section:not\(\[data-home-digest-ask\]\)/);
  assert.match(kbCss, /\.sg-app-shell\s*\{\s*transition:\s*none/);
  assert.match(kbCss, /\.sg-safe-bottom\s*\{\s*padding-bottom:\s*0;/);
  assert.match(kbCss, /\.sg-fixed-bottom\s*\{\s*bottom:\s*calc\(var\(--keyboard-inset, 0px\) \+ 0px\)/);
  assert.match(kbCss, /\[data-result-dock\]\s*\{\s*display:\s*none !important/);
  assert.match(kbCss, /main:has\(\[data-home-digest\]\)\s*\{\s*justify-content:\s*flex-end/);
  assert.match(kbCss, /\.sg-composer-shell\s*\{[\s\S]*?border-bottom-left-radius:\s*0/);
});

test('C: 统一尺寸 token — :root 定义字号/字重/间距 4-6-8-12-16-24/圆角/控件高度/图标/卡片内边距/区块间距，移动端降一档', () => {
  const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('.dark {'));
  assert.match(rootBlock, /--sg-font-weight|--sg-weight-regular:\s*400/);
  assert.match(rootBlock, /--sg-weight-medium:\s*500/);
  assert.match(rootBlock, /--sg-weight-semibold:\s*600/);
  assert.match(rootBlock, /--sg-weight-bold:\s*700/);
  for (const [name, value] of [
    ['--sg-space-1', '4px'],
    ['--sg-space-1-5', '6px'],
    ['--sg-space-2', '8px'],
    ['--sg-space-3', '12px'],
    ['--sg-space-4', '16px'],
    ['--sg-space-5', '20px'],
    ['--sg-space-6', '24px'],
    ['--sg-space-8', '32px'],
  ] as const) {
    assert.match(rootBlock, new RegExp(`${name}:\\s*${value}`));
  }
  assert.match(rootBlock, /--sg-control-h:\s*32px/);
  assert.match(rootBlock, /--sg-control-h-sm:\s*28px/);
  assert.match(rootBlock, /--sg-touch-min:\s*40px/);
  assert.match(rootBlock, /--sg-icon-xs:\s*12px/);
  assert.match(rootBlock, /--sg-icon-sm:\s*14px/);
  assert.match(rootBlock, /--sg-icon-md:\s*16px/);
  assert.match(rootBlock, /--sg-icon-lg:\s*20px/);
  assert.match(rootBlock, /--sg-card-pad:\s*12px/);
  assert.match(rootBlock, /--sg-section-gap:\s*12px/);
  assert.match(rootBlock, /--sg-list-row-h:\s*44px/);
  assert.match(rootBlock, /--sg-radius-control:\s*8px/);
  assert.match(rootBlock, /--sg-radius-card:\s*12px/);
  // 移动端同语义 token 降一档
  const r16 = css.slice(css.indexOf('R17-C 统一尺寸 token：移动端在 PC 基准上整体降一档'));
  assert.match(r16, /--sg-control-h:\s*36px/);
  assert.match(r16, /--sg-card-pad:\s*10px/);
  assert.match(r16, /--sg-section-gap:\s*8px/);
  assert.match(r16, /--sg-icon-lg:\s*18px/);
  // 语义工具类
  assert.match(css, /\.sg-card-pad\s*\{\s*padding:\s*var\(--sg-card-pad\)/);
  assert.match(css, /\.sg-section-stack\s*\{[\s\S]*?gap:\s*var\(--sg-section-gap\)/);
  assert.match(css, /\.sg-section-gap\s*\{\s*gap:\s*var\(--sg-section-gap\)/);
  assert.match(css, /\.sg-text-2xs\s*\{/);
  assert.match(css, /\.sg-icon-sm\s*\{/);
  // TS 侧唯一来源与 CSS 对齐
  assert.match(tokens, /export const UNIFIED_SIZE_TOKENS/);
  assert.deepEqual([...UNIFIED_SIZE_TOKENS.spacing], [4, 6, 8, 12, 16, 20, 24, 32]);
  assert.equal(UNIFIED_SIZE_TOKENS.cardPadding.desktop, 12);
  assert.equal(UNIFIED_SIZE_TOKENS.cardPadding.mobile, 10);
  assert.equal(UNIFIED_SIZE_TOKENS.sectionGap.desktop, 12);
  assert.equal(UNIFIED_SIZE_TOKENS.sectionGap.mobile, 8);
  assert.equal(UNIFIED_SIZE_TOKENS.control.mobile.touchMin, 40);
});

test('C: 关键组件改用统一 token class / 变量（PC 同步收紧），硬编码尺寸不散落', () => {
  assert.equal(OBJECT_SPACING.cardPadding, 'sg-card-pad');
  assert.equal(OBJECT_SPACING.sectionGap, 'sg-section-stack');
  assert.equal(OBJECT_SPACING.pagePaddingY, 'py-3 sm:py-4');
  // Item 123（design.md §4 终版）：表格单元格垂直 6px（行高 36 token 生效）
  assert.equal(OBJECT_SPACING.tableCellY, 'py-[6px]');
  assert.equal(DENSITY.rowPadding, 'px-3 py-2');
  // 关键组件使用 token
  assert.match(shell, /sg-section-gap/);
  assert.match(settings, /sg-section-stack/);
  assert.match(settings, /sg-settings-card/);
  assert.match(objectTable, /OBJECT_SPACING\.tableCellX/);
  assert.match(objectTable, /OBJECT_SPACING\.tableCellY/);
  assert.match(app, /OBJECT_SPACING\.pagePaddingX/);
  assert.match(app, /OBJECT_SPACING\.pagePaddingY/);
  assert.match(toast, /sg-icon-sm/);
  assert.match(toast, /sg-icon-xs/);
  // 审计：src 下不再有 text-[Npx] 裸字号 / Settings 与面板不再有 p-3 sm:p-4 硬编码卡片内边距
  const tsxFiles = [
    'src/App.tsx',
    'src/features/SettingsView.tsx',
    'src/features/settings/ExternalServicesPanel.tsx',
    'src/features/ocr/OcrPanel.tsx',
    'src/components/shared/ObjectTable.tsx',
    'src/components/shared/Toast.tsx',
    'src/components/shared/ResultDock.tsx',
    'src/components/shared/ObjectPageShell.tsx',
    'src/components/shared/DetailScaffold.tsx',
    'src/components/shared/MobileSheet.tsx',
    'src/features/SearchView.tsx',
    'src/features/home/HomeDigestPanel.tsx',
    'src/components/MobileTabBar.tsx',
  ];
  for (const file of tsxFiles) {
    const src = read(file);
    assert.ok(!/text-\[[^\]]*px\]/.test(src), `${file} 不得出现 text-[Npx] 硬编码字号`);
    assert.ok(!/\bp-3 sm:p-4\b/.test(src), `${file} 卡片内边距应改用 sg-card-pad token`);
    assert.ok(!/\btext-(xs|sm|base|lg|xl)\b/.test(src), `${file} 不得使用 Tailwind 裸字号`);
  }
});
