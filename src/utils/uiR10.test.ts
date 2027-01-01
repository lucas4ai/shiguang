import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * R10 回归锁定（owner 第八轮反馈）：弹出层不得再被父容器 `overflow-hidden`
 * 裁剪 —— 所有表头 / 工具栏 / 输入框浮层统一走 `Popover` 基座（portal 到 body +
 * fixed 定位 + 视口边界翻转/钳制）。
 */

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

const popover = read('src/components/shared/Popover.tsx');
const position = read('src/components/shared/popoverPosition.ts');

/** 曾用 `absolute ... top-full/bottom-full` 贴在父容器的弹层文件（全部已迁到 Popover）。 */
const PORTALED_POPOVERS: Array<{ file: string; marker: string }> = [
  { file: 'src/components/shared/FilterSelect.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ScopeSelector.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ScopeTargetSelector.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ObjectMentionPopover.tsx', marker: '<Popover' },
  { file: 'src/features/CaptureComposer.tsx', marker: '<Popover' },
  { file: 'src/features/calendar/CalendarCellGroups.tsx', marker: '<Popover' },
];

test('R10: 共享弹层基座 — portal 到 body + fixed 定位 + 滚动/resize 跟随 + Esc/点外关闭', () => {
  assert.match(popover, /createPortal\(panel,\s*document\.body\)/, '弹层必须 portal 到 document.body');
  assert.match(popover, /position:\s*'fixed'/, '弹层用 fixed 定位，脱离裁剪祖先');
  assert.match(popover, /computePopoverPosition/, '定位交给纯函数内核');
  assert.match(popover, /document\.addEventListener\('scroll',\s*schedule,\s*true\)/, '内层滚动容器滚动时跟随');
  assert.match(popover, /window\.addEventListener\('resize',\s*schedule\)/, '窗口 resize 时重算');
  assert.match(popover, /ResizeObserver/, '弹层/锚点尺寸变化时重算');
  assert.match(popover, /event\.key !== 'Escape'/, 'Esc 关闭');
  assert.match(popover, /openStack\[openStack\.length - 1\] !== layerId/, '嵌套弹层 Esc 只关最上层');
  assert.match(popover, /isInsidePopoverChain\(target,\s*layerId\)/, '点内层弹层不关外层');
  assert.match(popover, /data-sg-popover-parent/, '弹层面板记录父层 id');
  assert.match(popover, /anchorEl\.focus\(\{\s*preventScroll:\s*true\s*\}\)/, '关闭后焦点归还触发按钮');
  assert.match(popover, /requestAnimationFrame/, '滚动重算按帧节流');
  assert.match(popover, /anchorEl\.getClientRects\(\)\.length === 0/, '锚点被隐藏/卸载时关闭弹层（不悬浮到其他视图）');

  // 定位内核：翻转 / 钳制 / 视口约束
  assert.match(position, /panel\.height > spaceBelow && spaceAbove > spaceBelow/);
  // Item 143：横向钳制抽成 clampPopoverLeft（新增 minLeft 左边界约束），仍保证视口内钳制。
  assert.match(position, /export function clampPopoverLeft\(/, '横向钳制在视口内（clampPopoverLeft 纯函数）');
  assert.match(position, /left = clampPopoverLeft\(\{/, 'computePopoverPosition 左缘走 clampPopoverLeft');
  assert.match(position, /constrained/, '空间不足时限制高度并内部滚动');
  assert.match(position, /offscreen/, '锚点滚出视口时隐藏弹层');
});

test('R10/Item79（Item 164 校准）: 字段/筛选/排序在 DataView 工具条 fixed 弹层，表格右侧无配置控件', () => {
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.ok(!dvTable.includes('TableSidePanel'), 'DataViewTable 无右侧配置侧栏');
  assert.ok(!dvTable.includes('data-table-side-panel') && !dvTable.includes('data-table-side-toggle'));
  assert.match(toolbar, /data-dataview-toolbar-btn="filter"/);
  assert.match(toolbar, /data-dataview-toolbar-btn="sort"/);
  assert.match(toolbar, /data-dataview-toolbar-btn="fields"/);
  assert.match(toolbar, /data-dataview-panel=\{panel\}/);
  assert.match(toolbar, /clampPopoverLeft/, '弹层横向钳制在视口 content 区（不压导航轨）');
  assert.match(toolbar, /css\.max-w-\[calc\(100vw-16px\)\]|max-h-\[80vh\]/, '弹层限高/不溢出视口');
  // Item 164：旧 TableConfigControl / ObjectPageShell 已删
  assert.equal(fs.existsSync(path.join(root, 'src/components/shared/TableConfigControl.tsx')), false);
  assert.equal(fs.existsSync(path.join(root, 'src/components/shared/ObjectPageShell.tsx')), false);
  // 表格本体仍可圆角裁剪（只裁表格，不裁弹层）
  assert.match(dvTable, /rounded-lg border border-line bg-surface/, '表格容器保留圆角裁剪');
});

test('R10: 同类浮层一次查干净 — 表头/筛选/排序/作用域/@引用/移动端菜单/日历图例全部 portal', () => {
  for (const { file, marker } of PORTALED_POPOVERS) {
    const src = read(file);
    assert.ok(src.includes(marker), `${file} 应改用共享 Popover 基座`);
    // 残留的「绝对定位贴父容器」弹层（top-full / bottom-full 面板）一律不允许。
    const legacy = src
      .split('\n')
      .filter((line) => /className=.*absolute/.test(line) && /(top-full|bottom-full)/.test(line));
    assert.deepEqual(legacy, [], `${file} 仍有被父容器裁剪风险的绝对定位弹层: ${legacy.join(' | ')}`);
    assert.ok(
      !/absolute[^"'`\n]*(top-full|bottom-full)[^"'`\n]*z-\d/.test(src),
      `${file} 仍残留 absolute + top-full/bottom-full + z-index 的旧弹层写法`
    );
  }
});

test('R10/Item79（Item 164 校准）: 字段配置面板走 DataView 工具条弹层（不被表格 overflow-hidden 裁剪）', () => {
  const dvTable = read('src/components/dataview/DataViewTable.tsx');
  // 表格本体仍可 overflow-hidden 做圆角裁剪；配置弹层在工具条层（表格外），不会被裁剪。
  assert.match(dvTable, /relative min-w-0/, 'DataViewTable 根锚点保留');
  assert.match(dvTable, /rounded-lg border border-line bg-surface/, '表格容器保留圆角裁剪');
  // Item 164：旧 TableConfigControl 已删；字段配置入口在 DataViewToolbar
  const toolbar = read('src/components/dataview/DataViewToolbar.tsx');
  assert.match(toolbar, /data-dataview-toolbar-btn="fields"/);
  assert.match(read('src/components/dataview/DataViewFieldConfig.tsx'), /data-dataview-field-config/);
});
