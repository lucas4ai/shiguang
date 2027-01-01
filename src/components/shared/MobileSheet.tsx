import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface MobileSheetProps {
  open: boolean;
  onClose: () => void;
  /** 居中标题（可选）。 */
  title?: ReactNode;
  /** 顶部右侧操作（如「重置」「完成」）。 */
  headerRight?: ReactNode;
  /** 底部固定操作区（如「重置 / 应用」），不参与内容滚动。 */
  footer?: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  /** 业务 data-* 钩子（写在面板根节点上，便于浏览器验收/单测锚点）。 */
  dataAttributes?: Record<string, string | undefined>;
  className?: string;
}

interface DragState {
  startX: number;
  startY: number;
  lastY: number;
  lastT: number;
  velocity: number;
  active: boolean;
}

/** Item 162（§28.4 · 修 R31 P1-6）：打开中的 Sheet 计数 —— 任一 Sheet 打开时给根元素写
 * `data-overlay-open="true"`，手机断点据此隐藏右下角 FAB（不再在 Sheet 下方露出蓝弧）。 */
let openSheetCount = 0;
function retainOverlayOpen(): () => void {
  openSheetCount += 1;
  document.documentElement.dataset.overlayOpen = 'true';
  return () => {
    openSheetCount = Math.max(0, openSheetCount - 1);
    if (openSheetCount === 0) delete document.documentElement.dataset.overlayOpen;
  };
}

/**
 * Apple HIG 底部 Sheet（<768px 的筛选 / 日期清单 / 类型选择容器）：
 * - portal 到 body + 停在底部 Tab 导航之上（Tab 保持可见可点），不受对象页 overflow-hidden 裁剪；
 * - 顶部 Drag 指示条 + 可选标题；中间内容区唯一滚动；底部操作区固定；
 * - 下滑手势关闭（把手 / 标题 / 内容区从 scrollTop=0 向下拖动跟手位移，
 *   过阈值或快速甩动关闭，否则回弹；保留右上关闭与遮罩点击）；
 * - 安全区 padding-bottom；Esc / 点背景 / 所在页签隐藏时关闭；打开时聚焦面板；
 * - 动画遵守 prefers-reduced-motion（见 index.css `.sg-mobile-sheet`）。
 */
export function MobileSheet({
  open,
  onClose,
  title,
  headerRight,
  footer,
  children,
  ariaLabel,
  dataAttributes,
  className = '',
}: MobileSheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const dragRef = useRef<DragState | null>(null);
  const offsetRef = useRef(0);
  const suppressClickRef = useRef(false);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);

  const setOffset = (y: number) => {
    offsetRef.current = y;
    setDragY(y);
  };

  const beginDrag = (clientX: number, clientY: number, allowFromContent: boolean) => {
    if (closing || !allowFromContent) return;
    dragRef.current = {
      startX: clientX,
      startY: clientY,
      lastY: clientY,
      lastT: performance.now(),
      velocity: 0,
      active: false,
    };
  };

  const moveDrag = (clientX: number, clientY: number): boolean => {
    const d = dragRef.current;
    if (!d) return false;
    const dy = clientY - d.startY;
    const dx = clientX - d.startX;
    if (!d.active) {
      if (dy < -6) {
        dragRef.current = null;
        return false;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        dragRef.current = null;
        return false;
      }
      if (dy <= 6 || Math.abs(dy) < Math.abs(dx)) return false;
      d.active = true;
      d.startY = clientY - (dy - 6);
      setDragging(true);
    }
    const now = performance.now();
    const dt = Math.max(now - d.lastT, 1);
    d.velocity = (clientY - d.lastY) / dt;
    d.lastY = clientY;
    d.lastT = now;
    setOffset(Math.max(0, clientY - d.startY));
    return true;
  };

  const endDrag = () => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d?.active) return;
    suppressClickRef.current = true;
    setDragging(false);
    const height = panelRef.current?.getBoundingClientRect().height ?? 360;
    const threshold = Math.min(120, height * 0.3);
    const shouldClose =
      offsetRef.current > threshold || d.velocity > 0.55;
    if (shouldClose) {
      setClosing(true);
      setOffset(height + 40);
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.setTimeout(() => {
        setClosing(false);
        setOffset(0);
        suppressClickRef.current = false;
        onCloseRef.current();
      }, reduced ? 0 : 180);
    } else {
      setOffset(0);
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    return retainOverlayOpen();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setOffset(0);
      setDragging(false);
      setClosing(false);
      dragRef.current = null;
      return;
    }
    panelRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);

    // 所在页签/视图被隐藏（KeepAlivePane 切换 hidden 属性）时同步关闭，
    // 避免 portal 面板留在 body 上继续遮挡新视图。
    const el = anchorRef.current;
    const checkVisible = () => {
      if (!el) return;
      let parent: HTMLElement | null = el;
      while (parent && parent !== document.body) {
        if (parent.hidden || getComputedStyle(parent).display === 'none') {
          onCloseRef.current();
          return;
        }
        parent = parent.parentElement;
      }
    };
    const observer = new MutationObserver(checkVisible);
    let parent: HTMLElement | null = el;
    while (parent && parent !== document.body) {
      observer.observe(parent, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
      parent = parent.parentElement;
    }
    const raf = window.requestAnimationFrame(checkVisible);

    // 原生 touchmove（passive:false）：scrollTop=0 时下滑可 preventDefault 并跟手拖动；
    // 上滑或在内容中部滚动时不拦截原生滚动。
    const panel = panelRef.current;
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (!touch) return;
      const target = event.target as HTMLElement | null;
      const inScroll = Boolean(scrollRef.current?.contains(target ?? null));
      const allowFromContent =
        !inScroll || (scrollRef.current?.scrollTop ?? 0) <= 0;
      beginDrag(touch.clientX, touch.clientY, allowFromContent);
    };
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      if (moveDrag(touch.clientX, touch.clientY)) event.preventDefault();
    };
    const onTouchEnd = () => endDrag();
    panel?.addEventListener('touchstart', onTouchStart, { passive: true });
    panel?.addEventListener('touchmove', onTouchMove, { passive: false });
    panel?.addEventListener('touchend', onTouchEnd);
    panel?.addEventListener('touchcancel', onTouchEnd);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      observer.disconnect();
      window.cancelAnimationFrame(raf);
      panel?.removeEventListener('touchstart', onTouchStart);
      panel?.removeEventListener('touchmove', onTouchMove);
      panel?.removeEventListener('touchend', onTouchEnd);
      panel?.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const attrs: Record<string, string | undefined> = {
    ...(dataAttributes ?? {}),
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return; // 触摸走上面的原生 touch 监听
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select')) return;
    const inScroll = Boolean(scrollRef.current?.contains(target ?? null));
    const allowFromContent =
      !inScroll || (scrollRef.current?.scrollTop ?? 0) <= 0;
    beginDrag(event.clientX, event.clientY, allowFromContent);
    if (dragRef.current) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* 合成事件 / 不支持 pointer capture 时忽略 */
      }
    }
  };

  return (
    <>
      <span
        ref={anchorRef}
        aria-hidden="true"
        className="pointer-events-none absolute h-px w-px opacity-0"
        data-mobile-sheet-anchor
      />
      {createPortal(
        <div className="sg-mobile-sheet-root fixed inset-x-0 top-0 z-[70] flex flex-col justify-end md:hidden" data-mobile-sheet-root>
          <div
            className="absolute inset-0 bg-black/35 dark:bg-black/60"
            onClick={onClose}
            aria-hidden="true"
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel ?? (typeof title === 'string' ? title : '底部面板')}
            tabIndex={-1}
            onClickCapture={(event) => {
              if (!suppressClickRef.current) return;
              event.preventDefault();
              event.stopPropagation();
              suppressClickRef.current = false;
            }}
            onPointerDown={onPointerDown}
            onPointerMove={(event) => {
              if (event.pointerType === 'touch') return;
              if (moveDrag(event.clientX, event.clientY)) event.preventDefault();
            }}
            onPointerUp={(event) => {
              if (event.pointerType !== 'touch') endDrag();
            }}
            onPointerCancel={(event) => {
              if (event.pointerType !== 'touch') endDrag();
            }}
            style={{
              animation: dragging ? 'none' : undefined,
              transform: dragY ? `translateY(${dragY}px)` : undefined,
              transition: dragging
                ? 'none'
                : 'transform 200ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            className={`sg-mobile-sheet relative focus:outline-none ${className}`.trim()}
            {...attrs}
          >
            <div className="sg-mobile-sheet__handle" aria-hidden="true" />
            {(title || headerRight) && (
              <div className="flex shrink-0 touch-none items-center justify-between gap-2 px-2.5 pb-1 pt-0">
                <h2 className="min-w-0 flex-1 truncate text-title font-semibold text-ink">
                  {title ?? ''}
                </h2>
                {headerRight ? (
                  <div className="flex shrink-0 items-center gap-2">{headerRight}</div>
                ) : null}
              </div>
            )}
            <div
              ref={scrollRef}
              className="sg-overlay-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-1"
            >
              {children}
            </div>
            {footer ? (
              <div className="flex shrink-0 items-center justify-between gap-1.5 border-t border-line px-2.5 pt-1.5">
                {footer}
              </div>
            ) : null}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
