/**
 * 弹出层定位内核（R10 浮层通用基座，纯函数、零依赖、可单测）。
 *
 * 背景（owner 第八轮反馈）：对象页表格列配置 popover 原先用 `absolute right-0 top-full`
 * 挂在表格容器里，而表格容器为了圆角/零横滚带 `overflow-hidden`，数据 1 行时容器很矮，
 * 弹层超出表格的部分被裁掉。根因不是某一张表，而是「弹层被父容器裁剪」这一类问题：
 * 凡 `overflow-hidden` / `overflow-y-auto` 的祖先都会裁剪绝对定位弹层。
 *
 * 方案：弹层统一 portal 到 `document.body` + `position: fixed`，位置由本函数算出：
 * - 首选 side 放不下且另一侧空间更大 → 自动翻转（bottom ⇄ top）；
 * - 左右按 align（start / end / center）对齐后被钳制在视口内（留 viewportPadding）；
 * - 两侧都放不下 → 取空间更大的一侧并给出 `maxHeight`（内容内部滚动，不溢出视口）；
 * - `matchWidth` 让弹层宽度跟随锚点（筛选下拉 / @ 引用列表）。
 */

export type PopoverSide = 'bottom' | 'top';
export type PopoverAlign = 'start' | 'end' | 'center';

export interface PopoverRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface PopoverSize {
  width: number;
  height: number;
}

export interface PopoverPositionInput {
  /** 锚点（触发按钮）在视口坐标系里的矩形（getBoundingClientRect）。 */
  anchor: PopoverRect;
  /** 弹层自然尺寸（不受 maxHeight 限制的内容高度）。 */
  panel: PopoverSize;
  viewport: PopoverSize;
  /** 首选方向，默认 bottom。 */
  side?: PopoverSide;
  /** 水平对齐，默认 start。 */
  align?: PopoverAlign;
  /** 与锚点的间距 px，默认 6。 */
  offset?: number;
  /** 与视口边缘的最小留白 px，默认 8。 */
  viewportPadding?: number;
  /** 弹层宽度跟随锚点宽度（筛选下拉）。 */
  matchWidth?: boolean;
  /** 最小宽度 px（仅在超过自然宽度时生效）。 */
  minWidth?: number;
  /** 调用方显式限制的最大高度 px。 */
  maxHeight?: number;
  /**
   * 左边界下限 px（Item 143 · R31 P2-4）：弹层左缘不得越过内容区左缘
   * （如侧栏右缘 + 8 / 内容列左缘），避免 popover 压到左侧导航轨。
   * 与 `viewportPadding` 取较大值。
   */
  minLeft?: number;
}

export interface PopoverPosition {
  top: number;
  left: number;
  /** 计算后的固定宽度；undefined 表示沿用弹层自身 CSS 宽度。 */
  width?: number;
  /** 可用高度上限（始终给出，保证弹层不越出视口）。 */
  maxHeight: number;
  /** 实际落在锚点的哪一侧。 */
  side: PopoverSide;
  /** 是否发生了翻转。 */
  flipped: boolean;
  /** 内容是否被 maxHeight 限制（需要内部滚动）。 */
  constrained: boolean;
  /** 锚点已完全滚出视口：弹层应隐藏而不是贴在视口边缘。 */
  offscreen: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function roundPx(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isAnchorOffscreen(anchor: PopoverRect, viewport: PopoverSize): boolean {
  return (
    anchor.bottom <= 0 ||
    anchor.top >= viewport.height ||
    anchor.right <= 0 ||
    anchor.left >= viewport.width
  );
}

export interface PopoverLeftClampInput {
  /** 期望的弹层左缘（视口坐标）。 */
  left: number;
  panelWidth: number;
  viewportWidth: number;
  /** 与视口边缘的最小留白 px，默认 8。 */
  viewportPadding?: number;
  /** 左边界下限（内容区左缘 / 侧栏右缘 + 8），与 viewportPadding 取较大值。 */
  minLeft?: number;
}

/**
 * 弹层左缘钳制（纯函数 · Item 143 / R31 P2-4）：
 * 左边界 = max(viewportPadding, minLeft)，右边界 = viewportWidth - pad - panelWidth；
 * 可用宽度不足时优先保证左边界（不压导航轨 / 不越出左侧内容区）。
 */
export function clampPopoverLeft(input: PopoverLeftClampInput): number {
  const pad = input.viewportPadding ?? 8;
  const minLeft = Math.max(pad, input.minLeft ?? pad);
  const maxLeft = Math.max(minLeft, input.viewportWidth - pad - input.panelWidth);
  return roundPx(clamp(input.left, minLeft, maxLeft));
}

export function computePopoverPosition(input: PopoverPositionInput): PopoverPosition {
  const offset = input.offset ?? 6;
  const pad = input.viewportPadding ?? 8;
  const preferred = input.side ?? 'bottom';
  const align = input.align ?? 'start';
  const { anchor, panel, viewport } = input;

  const offscreen = isAnchorOffscreen(anchor, viewport);

  // 1. 宽度：matchWidth 跟随锚点；minWidth 只在更大时抬升；都被视口钳制。
  let width: number | undefined;
  if (input.matchWidth) width = anchor.width;
  if (input.minWidth !== undefined) width = Math.max(width ?? panel.width, input.minWidth);
  if (width !== undefined) {
    width = clamp(width, 0, Math.max(0, viewport.width - pad * 2));
  }
  const panelWidth = width ?? panel.width;

  // 2. 纵向：先看首选方向能不能放下整块；放不下且另一侧空间更大 → 翻转。
  const spaceBelow = Math.max(0, viewport.height - pad - (anchor.bottom + offset));
  const spaceAbove = Math.max(0, anchor.top - offset - pad);
  let side: PopoverSide = preferred;
  if (preferred === 'bottom') {
    if (panel.height > spaceBelow && spaceAbove > spaceBelow) side = 'top';
  } else if (panel.height > spaceAbove && spaceBelow > spaceAbove) {
    side = 'bottom';
  }
  const available = side === 'bottom' ? spaceBelow : spaceAbove;
  const cap = input.maxHeight !== undefined ? Math.min(input.maxHeight, available) : available;
  const constrained = panel.height > cap + 0.5;
  const renderedHeight = Math.min(panel.height, cap);

  // 3. 坐标 + 钳制（翻转后仍可能超出另一侧视口边缘，例如锚点在视口外）。
  let top =
    side === 'bottom'
      ? anchor.bottom + offset
      : anchor.top - offset - renderedHeight;
  top = clamp(top, pad, Math.max(pad, viewport.height - pad - renderedHeight));

  let left: number;
  if (align === 'end') left = anchor.right - panelWidth;
  else if (align === 'center') left = anchor.left + anchor.width / 2 - panelWidth / 2;
  else left = anchor.left;
  left = clampPopoverLeft({
    left,
    panelWidth,
    viewportWidth: viewport.width,
    viewportPadding: pad,
    minLeft: input.minLeft,
  });

  return {
    top: roundPx(top),
    left: roundPx(left),
    width: width === undefined ? undefined : roundPx(width),
    maxHeight: roundPx(Math.max(0, cap)),
    side,
    flipped: side !== preferred,
    constrained,
    offscreen,
  };
}
