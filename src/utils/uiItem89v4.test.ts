import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { OBJECT_SPACING, UNIFIED_SIZE_TOKENS } from '../design/designTokens';

/**
 * Item 89 v4 移动端内容区边距 / checkbox 间距 / 字号收紧（390×844）回归：
 * - 页面左右 padding 12px，卡片/表格内部不再叠加 16px 缩进；
 * - checkbox 可见方框 16px + 20px 占位，手机 40px 热区绝对定位溢出（不挤压内容），行内 gap 收紧；
 * - 移动端字号在断点唯一数值源收口：meta 12/16 · body 12/19 · title 14/20 · reading 14/23 ·
 *   section 15/22 · display 18/25 · hero 22/28；输入控件仍 ≥16px。
 */
const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const css = read('src/index.css');

test('89v4-1: 移动端页面左右 12px，卡片/列表行内不再叠加 16px 缩进', () => {
  assert.equal(OBJECT_SPACING.pagePaddingX, 'px-3 sm:px-6 lg:px-8');
  assert.match(css, /\[data-todo-table-cards\] \[data-object-row\] > div\s*\{[\s\S]*?padding-left:\s*var\(--sg-space-2\);[\s\S]*?padding-right:\s*var\(--sg-space-2\);[\s\S]*?gap:\s*var\(--sg-space-1\)/);
  const todo = read('src/features/TodoView.tsx');
  assert.match(todo, /flex min-h-11 items-center gap-1 px-2 py-1/);
  assert.match(todo, /border-t border-line\/60 px-2 py-2/);
  for (const rel of [
    'src/features/NotesView.tsx',
    'src/features/idea/IdeaView.tsx',
    'src/features/task/TaskView.tsx',
    'src/features/bill/BillView.tsx',
    'src/features/event/EventView.tsx',
    'src/features/clip/ClipView.tsx',
    'src/features/contact/ContactView.tsx',
    'src/features/custom/GenericObjectView.tsx',
  ]) {
    const src = read(rel);
    assert.ok(!/px-3(?:\.5)? py-2\.?5? text-left/.test(src), `${rel} 移动端卡片行不应再叠加 px-3/3.5`);
    assert.ok(!/gap-2 px-3 py-1\.5/.test(src), `${rel} 移动端双行卡片应 px-2 + gap-1.5`);
  }
  assert.match(read('src/App.tsx'), /flex min-h-10 w-full items-center gap-2 px-2 py-1 text-left text-title/);
});

test('89v4-2: checkbox 紧贴内容 — 可见 16px + 20px 占位，40px 热区 ::after 溢出，行内 gap 收紧', () => {
  const checkbox = read('src/components/shared/ObjectCheckbox.tsx');
  assert.match(checkbox, /inline-flex h-5 w-5 shrink-0/);
  assert.match(checkbox, /inline-flex h-4 w-4 items-center justify-center rounded-\[3px\] border/);
  assert.match(checkbox, /h-3 w-3 stroke-\[3\]/);
  assert.match(css, /main button\[role='checkbox'\]\s*\{[\s\S]*?position:\s*relative;[\s\S]*?min-width:\s*20px !important;[\s\S]*?min-height:\s*20px !important;[\s\S]*?width:\s*20px;[\s\S]*?height:\s*20px;/);
  assert.match(css, /main button\[role='checkbox'\]::after\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*-10px;/);
  // 绝对定位伪元素不占布局，不挤压文本
  assert.match(read('src/features/TodoView.tsx'), /gap-1 px-2 py-1/);
});

test('89v4-3: 移动端字号再收紧一档 — 统一在断点 --text-* 数值源收口，中文最小 12px，输入 16px', () => {
  const typ = UNIFIED_SIZE_TOKENS.typography;
  assert.deepEqual(typ.meta.mobile, [12, 16]);
  assert.deepEqual(typ.body.mobile, [12, 19]);
  assert.deepEqual(typ.ui.mobile, [12, 19]);
  assert.deepEqual(typ.title.mobile, [14, 20]);
  assert.deepEqual(typ.reading.mobile, [14, 23]);
  assert.deepEqual(typ.section.mobile, [15, 22]);
  assert.deepEqual(typ.strong.mobile, [16, 24]);
  assert.deepEqual(typ.display.mobile, [18, 25]);
  assert.deepEqual(typ.hero.mobile, [22, 28]);
  for (const tier of ['meta', 'body', 'title', 'reading', 'section', 'display', 'hero'] as const) {
    assert.ok(typ[tier].mobile[0] >= 12, `${tier} 中文不得小于 12px`);
  }
  const mobile = css.slice(css.indexOf('Item 89 v4 移动端字号阶梯'));
  assert.match(mobile, /--text-body:\s*12px;[\s\S]*?--text-title:\s*14px;[\s\S]*?--text-display:\s*18px;[\s\S]*?--text-hero:\s*22px;/);
  // 行高保持舒适不压扁
  assert.ok(typ.body.mobile[1] / typ.body.mobile[0] >= 1.5);
  assert.ok(typ.title.mobile[1] / typ.title.mobile[0] >= 1.4);
  assert.match(css, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?font-size:\s*11px;/, 'Item 81 标签胶囊 11px 锁定不回归');
});

test('89v4-4: 桌面不劣化 — PC 阶梯 / 详情面板 / 设置 / 抽屉宽度 token（Item 109 默认 400px）保持 v3 定稿', () => {
  const typ = UNIFIED_SIZE_TOKENS.typography;
  assert.deepEqual(typ.body.desktop, [13, 20]);
  assert.deepEqual(typ.title.desktop, [15, 22]);
  assert.deepEqual(typ.reading.desktop, [15, 26]);
  assert.deepEqual(typ.section.desktop, [17, 24]);
  assert.deepEqual(typ.display.desktop, [22, 30]);
  assert.deepEqual(typ.hero.desktop, [28, 36]);
  // Item 109 校准：抽屉宽度 480px → --sg-detail-drawer-w（默认 400px，可拖拽调整）。
  assert.match(read('src/components/shared/ObjectDetailDrawer.tsx'), /max-w-\[var\(--sg-detail-drawer-w\)\]/);
  assert.match(css, /--sg-detail-drawer-w:\s*400px/);
  assert.match(css, /--sg-detail-panel-gap:\s*var\(--sg-space-5\)/);
  assert.match(css, /--sg-detail-row-min-h:\s*40px/);
});
