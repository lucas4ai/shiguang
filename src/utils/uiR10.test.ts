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
const objectTable = read('src/components/shared/ObjectTable.tsx');

/** 曾用 `absolute ... top-full/bottom-full` 贴在父容器的弹层文件（全部已迁到 Popover）。 */
const PORTALED_POPOVERS: Array<{ file: string; marker: string }> = [
  // R18 → Item 79：列配置/排序配置入口改为与「筛选」同层级的工具条控件（TableConfigControl），
  // 表格右侧不再有任何配置控件/侧栏。弹层仍走共享 Popover 基座（portal 到 body）。
  { file: 'src/components/shared/ListTools.tsx', marker: '<Popover' },
  { file: 'src/components/shared/TableConfigControl.tsx', marker: '<Popover' },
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

test('R10/Item79: 表格配置归位到工具条（与筛选同层级），表格右侧不再有配置控件', () => {
  // Item 79：右侧折叠侧栏（TableSidePanel / data-table-side-panel / 竖条入口）已移除。
  const tableConfig = read('src/components/shared/TableConfigControl.tsx');
  const pageShell = read('src/components/shared/ObjectPageShell.tsx');
  assert.ok(!objectTable.includes('TableSidePanel'), '表格右侧配置侧栏已移除');
  assert.ok(!objectTable.includes('data-table-side-panel'), '不再有表格右侧侧栏锚点');
  assert.ok(!objectTable.includes('data-table-side-toggle'), '不再有表格右缘配置入口');
  assert.ok(!objectTable.includes('PanelRightOpen'), '不再使用右侧展开图标');
  assert.ok(!objectTable.includes('PanelRightClose'), '不再使用右侧收起图标');
  assert.ok(
    !objectTable.includes('flex min-w-0 items-stretch'),
    '表格不再与右侧侧栏同 flex 行（表格独占整行宽度）'
  );
  // 配置入口与筛选同一层级：ObjectPageShell 工具条中紧邻 tools/ListTools 渲染。
  assert.ok(pageShell.indexOf('<TableConfigControl') > pageShell.indexOf('{tools}'), '表格配置与筛选并列在工具条内');
  assert.match(tableConfig, /export function TableConfigControl/);
  assert.match(tableConfig, /data-table-config-trigger/, '配置入口按钮');
  assert.match(tableConfig, /data-table-config-panel/, '配置弹层/Sheet');
  assert.match(tableConfig, /<Popover/, '桌面端配置弹层走共享 Popover（portal 到 body）');
  assert.match(tableConfig, /<MobileSheet/, '移动端配置面板走底部 Sheet');
  assert.ok(
    !/absolute right-0 top-full/.test(objectTable + tableConfig),
    '配置面板不得用 absolute right-0 top-full 贴在表格容器里'
  );
  assert.ok(
    !/absolute right-2 top-1 z-10/.test(objectTable),
    '旧表头右上角绝对定位控件已移除'
  );
  // 表格本体仍可 overflow-hidden 做圆角裁剪（只裁表格，不裁弹层）。
  assert.match(objectTable, /relative hidden min-w-0 overflow-hidden rounded-xl/, '表格容器保留圆角裁剪');
  // 空表（0 行）仍有占位行，不塌陷、不留奇大空白。
  assert.match(objectTable, /colSpan=\{safeColumns\.length\}[\s\S]{0,140}py-6/, '空表占位行保留 py-6 占位');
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

test('R10/Item79: 表格配置面板走 portal 弹层（不被表格 overflow-hidden 裁剪）', () => {
  const tableConfig = read('src/components/shared/TableConfigControl.tsx');
  // 表格本体仍可 overflow-hidden 做圆角裁剪；配置弹层 portal 到 body，不会被裁剪。
  assert.match(objectTable, /relative hidden min-w-0 overflow-hidden rounded-xl/, '表格容器保留圆角裁剪');
  assert.ok(
    !/hidden=\{!open\}\s*\n\s*className=\{`absolute/.test(objectTable),
    '不得用 hidden + absolute 保留旧浮层'
  );
  // 排序清除入口位于工具条配置面板（data-clear-sorting 保留）。
  assert.match(tableConfig, /data-clear-sorting/);
});
