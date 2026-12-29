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
  { file: 'src/components/shared/ObjectTable.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ListTools.tsx', marker: '<Popover' },
  { file: 'src/components/shared/FilterSelect.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ScopeSelector.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ScopeTargetSelector.tsx', marker: '<Popover' },
  { file: 'src/components/shared/ObjectMentionPopover.tsx', marker: '<Popover' },
  { file: 'src/features/CaptureComposer.tsx', marker: '<Popover' },
  { file: 'src/features/GlobalCalendarView.tsx', marker: '<Popover' },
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
  assert.match(position, /clamp\(left,\s*pad,/, '横向钳制在视口内');
  assert.match(position, /constrained/, '空间不足时限制高度并内部滚动');
  assert.match(position, /offscreen/, '锚点滚出视口时隐藏弹层');
});

test('R10: 列配置弹层（0/1/多行共用 ObjectTable）不再被表格 overflow-hidden 裁剪', () => {
  // 面板由 Popover 渲染（portal 到 body），不再是表格容器里的 absolute 子节点。
  assert.match(objectTable, /<Popover[\s\S]*?ariaLabel="配置表格字段"/, '列配置弹层走 Popover');
  assert.match(objectTable, /anchorRef=\{triggerRef\}/, '锚点 = 触发按钮（关闭后焦点可归还）');
  assert.match(objectTable, /className="w-56 sg-popover p-1"/);
  assert.ok(
    !/role="dialog"[\s\S]{0,200}className=\{`absolute right-0 top-full/.test(objectTable),
    '列配置面板不得再用 absolute right-0 top-full 贴在表格容器里'
  );
  assert.ok(
    !/absolute right-0 top-full z-50 mt-1 w-56/.test(objectTable),
    '旧定位类已移除'
  );
  // 表格本体仍可 overflow-hidden 做圆角裁剪（只裁表格，不裁弹层）。
  assert.match(objectTable, /relative hidden min-w-0 overflow-hidden rounded-xl/, '表格容器保留圆角裁剪');
  // 空表（0 行）仍有占位行，不塌陷、不留奇大空白。
  assert.match(objectTable, /colSpan=\{safeColumns\.length\}[\s\S]{0,120}px-3 py-6/, '空表占位行保留 px-3 py-6');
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

test('R10: 表格容器只裁表格本体（popover 不再改变布局 / 不再撑开或裁切）', () => {
  // 触发器仍固定在表头右上角（仅按钮本身定位，弹层已 portal）。
  assert.match(objectTable, /<div className="absolute right-2 top-1 z-10 flex items-center gap-1">/);
  // 弹层不使用 hidden 常驻在表格容器里（keepMounted 仅 ListTools 保留输入态）。
  assert.ok(!/hidden=\{!open\}\s*\n\s*className=\{`absolute/.test(objectTable));
});
