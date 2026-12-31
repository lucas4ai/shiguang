import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  computePopoverPosition,
  type PopoverAlign,
  type PopoverPosition,
  type PopoverSide,
} from './popoverPosition';

/**
 * 共享弹层基座（R10）：portal 到 `document.body` + `position: fixed`。
 *
 * 为什么必须 portal：对象页固定骨架里 `main` / 表格容器 / 滚动数据区都是
 * `overflow-hidden` / `overflow-y-auto`，任何 `absolute` 弹层都会被祖先裁剪
 * （owner 第八轮：任务表格只有 1 行时，列配置弹窗只剩表格框内一小条）。
 * portal 之后弹层不再有裁剪祖先，位置由 `computePopoverPosition` 纯函数计算：
 * 视口边界钳制、贴底自动向上翻转、空间不足时限制高度并内部滚动、
 * scroll / resize / 内容尺寸变化时跟随重算。
 *
 * 同时统一：Esc / 点外关闭（嵌套弹层只关最上层、点内层不关外层）、
 * 打开时焦点管理、关闭后焦点归还触发按钮、aria-controls 目标 id。
 */

interface PopoverContextValue {
  id: string;
  depth: number;
}

const PopoverParentContext = createContext<PopoverContextValue | null>(null);

/** 已挂载弹层面板注册表：嵌套弹层「点内层不算点外」的链式判定。 */
const panelRegistry = new Map<string, HTMLElement>();
/** 当前打开的弹层栈（后进先出）：Esc 只关最上层。 */
const openStack: string[] = [];

function removeFromStack(id: string): void {
  const index = openStack.lastIndexOf(id);
  if (index >= 0) openStack.splice(index, 1);
}

/**
 * 事件目标是否落在嵌套弹层链上（自己或自己的子弹层）。
 * 纯 DOM 查询；供点外关闭判定使用，避免点筛选下拉选项时把外层筛选面板一起关掉。
 */
export function isInsidePopoverChain(target: Node | null, selfId: string): boolean {
  if (!target) return false;
  const el: Element | null =
    typeof Element !== 'undefined' && target instanceof Element
      ? target
      : target.parentElement;
  if (!el) return false;
  let layer = el.closest('[data-sg-popover]') as HTMLElement | null;
  let guard = 0;
  while (layer && guard < 16) {
    if (layer.getAttribute('data-sg-popover') === selfId) return true;
    const parentId = layer.getAttribute('data-sg-popover-parent');
    if (!parentId) return false;
    layer = panelRegistry.get(parentId) ?? null;
    guard += 1;
  }
  return false;
}

function samePosition(a: PopoverPosition, b: PopoverPosition): boolean {
  return (
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.maxHeight === b.maxHeight &&
    a.side === b.side &&
    a.flipped === b.flipped &&
    a.constrained === b.constrained &&
    a.offscreen === b.offscreen
  );
}

export interface PopoverProps {
  open: boolean;
  /** Esc / 点击弹层与锚点之外时调用；不传则只做定位不自动关闭。 */
  onClose?: () => void;
  /** 锚点（触发按钮 / 触发器容器）。 */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** 首选方向，空间不够自动翻转；默认 'bottom'。 */
  side?: PopoverSide;
  /** 水平对齐；默认 'start'。 */
  align?: PopoverAlign;
  /** 与锚点间距 px；默认 6。 */
  offset?: number;
  /** 与视口边缘最小留白 px；默认 8。 */
  viewportPadding?: number;
  /** 弹层宽度跟随锚点宽度（筛选下拉 / @ 引用列表）。 */
  matchWidth?: boolean;
  /** 最小宽度 px。 */
  minWidth?: number;
  /** 显式最大高度上限 px。 */
  maxHeight?: number;
  /** 左边界下限 px（Item 143 · P2-4）：不压左侧导航轨 / 内容区左缘。 */
  minLeft?: number;
  /** 关闭时保持挂载（`hidden`）：保留内部输入状态（如筛选面板的搜索框）。 */
  keepMounted?: boolean;
  /** 是否点外关闭；默认 true。 */
  closeOnOutsidePointer?: boolean;
  /** 是否 Esc 关闭；默认 true。 */
  closeOnEscape?: boolean;
  /** 打开后的焦点落点：panel（容器）/ first（首个可聚焦控件）/ none；默认 panel。 */
  autoFocus?: 'none' | 'panel' | 'first';
  /**
   * R18 右侧折叠侧栏：`dock="right"` 时弹层贴视口右侧全高展开（固定宽度、内部滚动），
   * 不再依赖锚点定位（锚点仅作为收起态入口与隐藏检测）。
   */
  dock?: 'right';
  /** dock 模式宽度（px，默认 320）。 */
  dockWidth?: number;
  /** 弹层节点 className（去掉原来的 absolute/top/z 定位类）。 */
  className?: string;
  style?: React.CSSProperties;
  role?: string;
  id?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>;
  onMouseEnter?: React.MouseEventHandler<HTMLDivElement>;
  onMouseLeave?: React.MouseEventHandler<HTMLDivElement>;
  /** 业务侧可传入自己的 panelRef 以查询/聚焦内部控件。 */
  panelRef?: React.RefObject<HTMLDivElement | null>;
  /** 额外 data-* 钩子（保留测试 / QA 锚点）。 */
  dataAttributes?: Record<string, string | undefined>;
  children: React.ReactNode;
}

export function Popover({
  open,
  onClose,
  anchorRef,
  side = 'bottom',
  align = 'start',
  offset = 6,
  viewportPadding = 8,
  matchWidth = false,
  minWidth,
  maxHeight,
  minLeft,
  dock,
  dockWidth = 320,
  keepMounted = false,
  closeOnOutsidePointer = true,
  closeOnEscape = true,
  autoFocus = 'panel',
  className = '',
  style,
  role = 'dialog',
  id,
  ariaLabel,
  ariaDescribedBy,
  onKeyDown,
  onMouseDown,
  onMouseEnter,
  onMouseLeave,
  panelRef: externalPanelRef,
  dataAttributes,
  children,
}: PopoverProps) {
  const parent = useContext(PopoverParentContext);
  const layerId = useId();
  const ownRef = useRef<HTMLDivElement | null>(null);
  const panelRef = externalPanelRef ?? ownRef;
  const [position, setPosition] = useState<PopoverPosition | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFocusInsideRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const docked = dock === 'right';
  const reposition = useCallback(() => {
    const anchorEl = anchorRef.current;
    if (!anchorEl || anchorEl.getClientRects().length === 0) {
      // 锚点被隐藏/卸载（KeepAlivePane 切走、断点隐藏表格等）：关闭而不是让弹层悬浮在其他视图上。
      onCloseRef.current?.();
      return;
    }
    if (docked) return;
    const panelEl = panelRef.current;
    if (!panelEl) return;
    const rect = anchorEl.getBoundingClientRect();
    const viewport = {
      width: document.documentElement.clientWidth || window.innerWidth,
      height: window.innerHeight,
    };
    const anchor = {
      top: rect.top,
      left: rect.left,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };
    // 先把目标宽度落到节点上再量高（matchWidth 时宽度影响换行→高度）。
    const first = computePopoverPosition({
      anchor,
      panel: { width: panelEl.offsetWidth, height: panelEl.offsetHeight },
      viewport,
      side,
      align,
      offset,
      viewportPadding,
      matchWidth,
      minWidth,
      maxHeight,
      minLeft,
    });
    if (first.width !== undefined && Math.abs(panelEl.offsetWidth - first.width) > 0.5) {
      panelEl.style.width = `${first.width}px`;
    }
    // scrollHeight = 未被 maxHeight 截断的自然高度（用于稳定判断是否翻转）。
    const naturalHeight = Math.max(panelEl.scrollHeight, panelEl.offsetHeight);
    const next = computePopoverPosition({
      anchor,
      panel: { width: panelEl.offsetWidth, height: naturalHeight },
      viewport,
      side,
      align,
      offset,
      viewportPadding,
      matchWidth,
      minWidth,
      maxHeight,
      minLeft,
    });
    setPosition((prev) => (prev && samePosition(prev, next) ? prev : next));
  }, [
    anchorRef,
    panelRef,
    side,
    align,
    offset,
    viewportPadding,
    matchWidth,
    minWidth,
    maxHeight,
    minLeft,
    docked,
  ]);

  // 打开时：注册面板（嵌套判定 / Esc 栈）+ 同帧定位 + 初始焦点。
  useLayoutEffect(() => {
    if (!open) return;
    const panelEl = panelRef.current;
    if (panelEl) panelRegistry.set(layerId, panelEl);
    openStack.push(layerId);
    lastFocusInsideRef.current = false;
    reposition();
    if (autoFocus === 'first') {
      const firstFocusable = panelEl?.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      (firstFocusable ?? panelEl)?.focus({ preventScroll: true });
      // 焦点已进入弹层：关闭时要归还锚点（focusin 监听是 passive effect，晚于本次 layout effect）。
      lastFocusInsideRef.current = true;
    } else if (autoFocus === 'panel') {
      panelEl?.focus({ preventScroll: true });
      lastFocusInsideRef.current = true;
    }
    return () => {
      removeFromStack(layerId);
      if (panelRegistry.get(layerId) === panelEl) panelRegistry.delete(layerId);
      if (lastFocusInsideRef.current) {
        lastFocusInsideRef.current = false;
        const anchorEl = anchorRef.current;
        if (anchorEl?.isConnected) anchorEl.focus({ preventScroll: true });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, layerId]);

  // 打开期间：点外 / Esc 关闭、滚动与尺寸变化重算位置、焦点归属跟踪。
  useEffect(() => {
    if (!open) return;
    const schedule = () => {
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        reposition();
      });
    };
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(schedule);
      if (panelRef.current) observer.observe(panelRef.current);
      if (anchorRef.current) observer.observe(anchorRef.current);
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!closeOnOutsidePointer) return;
      const target = event.target as Node | null;
      if (!target) return;
      if (anchorRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      if (isInsidePopoverChain(target, layerId)) return;
      lastFocusInsideRef.current = false;
      onCloseRef.current?.();
    };
    const onKeyDownDoc = (event: KeyboardEvent) => {
      if (!closeOnEscape) return;
      if (event.key !== 'Escape') return;
      if (openStack[openStack.length - 1] !== layerId) return;
      removeFromStack(layerId);
      onCloseRef.current?.();
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as Node | null;
      if (target && panelRef.current?.contains(target)) lastFocusInsideRef.current = true;
      else if (target && anchorRef.current?.contains(target)) lastFocusInsideRef.current = false;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDownDoc);
    document.addEventListener('focusin', onFocusIn, true);
    // capture 监听：内层数据区（表格滚动容器）滚动也能跟上。
    document.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      observer?.disconnect();
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDownDoc);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [
    open,
    closeOnOutsidePointer,
    closeOnEscape,
    layerId,
    reposition,
    anchorRef,
    panelRef,
  ]);

  if (typeof document === 'undefined') return null;
  if (!open && !keepMounted) return null;

  const depth = parent ? parent.depth + 1 : 0;
  const contextValue: PopoverContextValue = { id: layerId, depth };
  const panelStyle: React.CSSProperties = docked
    ? {
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: 'auto',
        width: dockWidth,
        maxWidth: 'calc(100vw - 2rem)',
        maxHeight: 'none',
        overflowY: 'auto',
        zIndex: 55 + depth * 5,
        visibility: 'visible',
        ...style,
      }
    : {
        position: 'fixed',
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        zIndex: 55 + depth * 5,
        // 首次打开时 position 尚未算出（同帧 layout effect 写入），此时保持 visible
        // 才能把焦点落到面板上（visibility:hidden 的元素不可聚焦）；offscreen 才隐藏。
        visibility: position?.offscreen ? 'hidden' : 'visible',
        ...(position?.width !== undefined ? { width: position.width } : null),
        ...(position ? { maxHeight: position.maxHeight } : null),
        ...(position?.constrained ? { overflowY: 'auto' as const } : null),
        ...style,
      };

  const panel = (
    <div
      ref={panelRef}
      id={id}
      role={role}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      hidden={!open}
      tabIndex={-1}
      data-sg-popover={layerId}
      data-sg-popover-parent={parent?.id}
      data-popover-side={docked ? 'right' : position?.side}
      data-popover-align={align}
      data-docked={docked ? 'right' : undefined}
      className={`${docked ? 'sg-dock-right ' : ''}outline-none ${className}`.trim()}
      style={panelStyle}
      onKeyDown={onKeyDown}
      onMouseDown={onMouseDown}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      {...dataAttributes}
    >
      <PopoverParentContext.Provider value={contextValue}>{children}</PopoverParentContext.Provider>
    </div>
  );

  return createPortal(panel, document.body);
}

/** 供同页其它组件判断自己是否渲染在某个弹层里（嵌套层级 / z-index 参考）。 */
export function usePopoverDepth(): number {
  const parent = useContext(PopoverParentContext);
  return parent ? parent.depth + 1 : 0;
}
