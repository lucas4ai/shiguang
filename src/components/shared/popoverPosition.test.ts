import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampPopoverLeft,
  computePopoverPosition,
  isAnchorOffscreen,
  type PopoverRect,
} from './popoverPosition';

function rect(top: number, left: number, width: number, height: number): PopoverRect {
  return { top, left, width, height, right: left + width, bottom: top + height };
}

const VIEWPORT = { width: 1440, height: 900 };

test('bottom placement: 贴在锚点下方并按 align 对齐（start / end / center）', () => {
  const anchor = rect(80, 400, 60, 28);
  const start = computePopoverPosition({
    anchor,
    panel: { width: 224, height: 200 },
    viewport: VIEWPORT,
    align: 'start',
    offset: 4,
  });
  assert.equal(start.side, 'bottom');
  assert.equal(start.flipped, false);
  assert.equal(start.top, anchor.bottom + 4);
  assert.equal(start.left, 400);
  assert.equal(start.maxHeight, VIEWPORT.height - 8 - (anchor.bottom + 4));

  const end = computePopoverPosition({
    anchor,
    panel: { width: 224, height: 200 },
    viewport: VIEWPORT,
    align: 'end',
    offset: 4,
  });
  assert.equal(end.left, anchor.right - 224);

  const center = computePopoverPosition({
    anchor,
    panel: { width: 200, height: 200 },
    viewport: VIEWPORT,
    align: 'center',
  });
  assert.equal(center.left, anchor.left + anchor.width / 2 - 100);
});

test('贴视口底部自动向上翻转（1 行表格列配置弹层的场景）', () => {
  // 视口底部锚点：下方只剩 6px，上方 836px。
  const anchor = rect(850, 1180, 60, 30);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 224, height: 320 },
    viewport: VIEWPORT,
    side: 'bottom',
    align: 'end',
    offset: 6,
  });
  assert.equal(pos.side, 'top');
  assert.equal(pos.flipped, true);
  assert.equal(pos.top, anchor.top - 6 - 320);
  assert.equal(pos.left, anchor.right - 224);
  assert.equal(pos.constrained, false);
  assert.equal(pos.offscreen, false);
});

test('空间充足时不翻转（即使另一侧更大）', () => {
  const anchor = rect(100, 100, 60, 28);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 224, height: 320 },
    viewport: VIEWPORT,
    side: 'bottom',
  });
  assert.equal(pos.side, 'bottom');
  assert.equal(pos.flipped, false);
});

test('两侧都放不下：取空间更大的一侧并限制 maxHeight（内部滚动，不溢出视口）', () => {
  const anchor = rect(140, 100, 60, 30);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 224, height: 400 },
    viewport: { width: 800, height: 300 },
    side: 'bottom',
    offset: 6,
  });
  const spaceBelow = 300 - 8 - (170 + 6);
  const spaceAbove = 140 - 6 - 8;
  assert.ok(spaceAbove > spaceBelow);
  assert.equal(pos.side, 'top');
  assert.equal(pos.maxHeight, spaceAbove);
  assert.equal(pos.constrained, true);
  assert.ok(pos.top >= 8, 'top 不得越过视口上边距');
  assert.ok(pos.top + pos.maxHeight <= 300 - 8 + 0.01, '弹层整体落在视口内');
});

test('首选 top 但上方放不下 → 翻转到底部', () => {
  const anchor = rect(20, 100, 60, 30);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 220, height: 200 },
    viewport: VIEWPORT,
    side: 'top',
  });
  assert.equal(pos.side, 'bottom');
  assert.equal(pos.flipped, true);
  assert.equal(pos.top, anchor.bottom + 6);
});

test('横向钳制在视口内（左右各留 padding）', () => {
  // 贴右边缘，align=start 会超出 → 钳制到 viewport - pad - width。
  const anchorRight = rect(100, 1390, 40, 28);
  const posRight = computePopoverPosition({
    anchor: anchorRight,
    panel: { width: 224, height: 200 },
    viewport: VIEWPORT,
    align: 'start',
  });
  assert.equal(posRight.left, 1440 - 8 - 224);

  // 贴左边缘，align=end 会变成负值 → 钳制到 pad。
  const anchorLeft = rect(100, 2, 40, 28);
  const posLeft = computePopoverPosition({
    anchor: anchorLeft,
    panel: { width: 224, height: 200 },
    viewport: VIEWPORT,
    align: 'end',
  });
  assert.equal(posLeft.left, 8);
});

test('matchWidth：弹层宽度跟随锚点（筛选下拉 / @ 引用）', () => {
  const anchor = rect(100, 300, 180, 28);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 420, height: 200 },
    viewport: VIEWPORT,
    matchWidth: true,
    align: 'start',
  });
  assert.equal(pos.width, 180);
  assert.equal(pos.left, 300);
});

test('minWidth 抬升宽度但不超过视口可用宽度', () => {
  const anchor = rect(100, 300, 60, 28);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 120, height: 100 },
    viewport: { width: 200, height: 600 },
    minWidth: 300,
  });
  assert.equal(pos.width, 200 - 16);
});

test('maxHeight 显式上限 + 可用空间取小值', () => {
  const anchor = rect(100, 100, 60, 28);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 224, height: 400 },
    viewport: VIEWPORT,
    maxHeight: 320,
  });
  assert.equal(pos.maxHeight, 320);
  assert.equal(pos.constrained, true);
});

test('锚点滚出视口 → offscreen（弹层隐藏而不是贴在视口边）', () => {
  assert.equal(isAnchorOffscreen(rect(-40, 100, 60, 30), VIEWPORT), true);
  assert.equal(isAnchorOffscreen(rect(905, 100, 60, 30), VIEWPORT), true);
  assert.equal(isAnchorOffscreen(rect(100, 100, 60, 30), VIEWPORT), false);
  const pos = computePopoverPosition({
    anchor: rect(-40, 100, 60, 30),
    panel: { width: 224, height: 200 },
    viewport: VIEWPORT,
  });
  assert.equal(pos.offscreen, true);
});

test('Item 143 · 左边界约束 minLeft：弹层左缘不小于内容区左缘（不压左侧导航轨）', () => {
  // 侧栏 rail 64 + 8 = 72 内容区左缘；锚点在左缘附近、align=end 时原本会算到负值。
  const anchor = rect(80, 84, 40, 28);
  const pos = computePopoverPosition({
    anchor,
    panel: { width: 300, height: 240 },
    viewport: VIEWPORT,
    align: 'end',
    minLeft: 72,
  });
  assert.equal(pos.left, 72, '左缘被钳制到内容区左缘 minLeft（不是 8）');

  // 右缘对齐时若面板右缘减 300 仍越过 minLeft，也钳到 minLeft。
  const anchor2 = rect(80, 180, 40, 28);
  const pos2 = computePopoverPosition({
    anchor: anchor2,
    panel: { width: 300, height: 240 },
    viewport: VIEWPORT,
    align: 'end',
    minLeft: 72,
  });
  assert.equal(pos2.left, 72);

  // 可用宽度不足（面板宽 300 > 视口 360 - 两侧留白）：优先保证左边界 minLeft，不越到左侧。
  const pos3 = computePopoverPosition({
    anchor: rect(80, 90, 40, 28),
    panel: { width: 300, height: 200 },
    viewport: { width: 360, height: 640 },
    align: 'end',
    minLeft: 72,
  });
  assert.equal(pos3.left, 72);
  assert.ok(pos3.left >= 72);

  // minLeft 小于 viewportPadding 时以 viewportPadding 为准。
  assert.equal(clampPopoverLeft({ left: 2, panelWidth: 200, viewportWidth: 1440, minLeft: 4 }), 8);
  // 纯函数边界：正常居中位置不受影响。
  assert.equal(clampPopoverLeft({ left: 400, panelWidth: 300, viewportWidth: 1440, minLeft: 72 }), 400);
  // 右侧溢出仍按视口右留白钳制。
  assert.equal(clampPopoverLeft({ left: 1390, panelWidth: 300, viewportWidth: 1440, minLeft: 72 }), 1440 - 8 - 300);
});
