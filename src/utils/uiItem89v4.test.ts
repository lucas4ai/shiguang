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
  // Item 134：手机卡片降级由 DataViewTable <md 分支渲染（px-3 = 12，不再叠加 16px 缩进）
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  assert.match(dvTable, /data-dataview-table-cards/);
  assert.match(dvTable, /flex min-h-11 w-full items-start gap-2 px-3 py-2/);
  assert.ok(!/px-3\.5|px-4/.test(dvTable.slice(dvTable.indexOf('data-dataview-table-cards'), dvTable.indexOf('桌面 ≥md'))), '手机卡片行内不叠加 16px 缩进');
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
  assert.match(read('src/App.tsx'), /flex min-h-10 w-full items-center gap-2 px-2 py-1 text-left text-body/);
});

test('89v4-2: checkbox 紧贴内容 — 可见 16px + 20px 占位，40px 热区 ::after 溢出，行内 gap 收紧', () => {
  const checkbox = read('src/components/shared/ObjectCheckbox.tsx');
  assert.match(checkbox, /inline-flex h-5 w-5 shrink-0/);
  assert.match(checkbox, /inline-flex h-4 w-4 items-center justify-center rounded-\[3px\] border/);
  assert.match(checkbox, /h-3 w-3 stroke-\[3\]/);
  assert.match(css, /main button\[role='checkbox'\]\s*\{[\s\S]*?position:\s*relative;[\s\S]*?min-width:\s*20px !important;[\s\S]*?min-height:\s*20px !important;[\s\S]*?width:\s*20px;[\s\S]*?height:\s*20px;/);
  assert.match(css, /main button\[role='checkbox'\]::after\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?inset:\s*-10px;/);
  // 绝对定位伪元素不占布局，不挤压文本（Item 134：待办手机卡片由 DataViewTable 渲染）
  assert.match(read('src/components/dataview/DataViewTable.tsx'), /data-dataview-table-cards/);
});

test('89v4-3（Item 117 校准）: 手机断点不再覆盖字号阶梯（全站同规范），输入控件 16px 平台例外', () => {
  const typ = UNIFIED_SIZE_TOKENS.typography;
  assert.deepEqual(typ.meta.mobile, [12, 17]);
  assert.deepEqual(typ.label.mobile, [12, 17]);
  assert.deepEqual(typ.body.mobile, [14, 24]);
  assert.deepEqual(typ.ui.mobile, [14, 24]);
  assert.deepEqual(typ.reading.mobile, [14, 24]);
  assert.deepEqual(typ.title.mobile, [16, 24]);
  assert.deepEqual(typ.brand.mobile, [16, 24]);
  assert.deepEqual(typ.section.mobile, [16, 24]);
  assert.deepEqual(typ.strong.mobile, [16, 24]);
  assert.deepEqual(typ.display.mobile, [18, 24]);
  assert.deepEqual(typ.hero.mobile, [20, 28]);
  const mobile = css.slice(css.indexOf('Item 117 手机断点'));
  assert.ok(mobile.length > 0, '缺少 Item 117 手机断点区段');
  // 手机断点内不得再重复定义 --text-* 数值（全站同一套阶梯，杜绝双源漂移）
  assert.ok(!/--text-(meta|label|body|ui|reading|title|brand|strong|section|display|hero):\s*\d+px/.test(mobile), '手机断点不得覆盖语义字号数值');
  // 行高保持舒适不压扁
  assert.ok(typ.body.mobile[1] / typ.body.mobile[0] >= 1.6);
  assert.ok(typ.title.mobile[1] / typ.title.mobile[0] >= 1.4);
  assert.match(css, /input:not\(\[type='checkbox'\]\)[\s\S]{0,260}font-size:\s*var\(--sg-text-strong\)/);
  assert.match(css, /\.sg-tag\s*\{[\s\S]*?font-size:\s*var\(--text-tag\);/, '标签胶囊 11/14/500 锁定不回归（§21.1.1 硬规则 4）');
});

test('89v4-4（Item 117 校准）: 桌面阶梯按 design.md v1.1 落库 / 详情面板与抽屉宽度 token 保持', () => {
  const typ = UNIFIED_SIZE_TOKENS.typography;
  assert.deepEqual(typ.body.desktop, [14, 24]);
  assert.deepEqual(typ.title.desktop, [16, 24]);
  assert.deepEqual(typ.reading.desktop, [14, 24]);
  assert.deepEqual(typ.section.desktop, [16, 24]);
  assert.deepEqual(typ.display.desktop, [18, 24]);
  assert.deepEqual(typ.hero.desktop, [20, 28]);
  // Item 109 校准：抽屉宽度 480px → --sg-detail-drawer-w（默认 400px，可拖拽调整）。
  assert.match(read('src/components/shared/ObjectDetailDrawer.tsx'), /max-w-\[var\(--sg-detail-drawer-w\)\]/);
  assert.match(css, /--sg-detail-drawer-w:\s*400px/);
  assert.match(css, /--sg-detail-panel-gap:\s*24px;/);
  assert.match(css, /--sg-detail-row-min-h:\s*40px/);
});
