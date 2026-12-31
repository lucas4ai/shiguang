/**
 * design.md v3.0 §22.14 / §24.7 / §29.5 useDataViewDrag（Item 133 · 阶段 1 共享层）。
 *
 * 四类拖拽（列重排 / 列宽 / 行排序 / 看板跨列）与右侧栏字段拖拽共用的统一手势：
 * - PointerSensor 6px 位移阈值起拖；触控长按 220ms（8px 容差）；起拖前不触发拖拽；
 * - 拖后 60ms 抑制合成 click（不误触打开详情 / 编辑字段）；
 * - Esc 取消并回到原位；
 * - 容器 / 视口边缘 40px 内自动滚动（rAF，≤12px/帧）；
 * - 键盘可达：Space/Enter 拿起 → 方向键移动 → Space/Enter 放下 → Esc 取消；
 * - `aria-live="polite"` 播报（可外部接管 `announce`）。
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

export const DRAG_GESTURE = {
  threshold: 6,
  longPressMs: 220,
  touchTolerance: 8,
  clickGuardMs: 60,
  autoscrollZone: 40,
  autoscrollMaxStep: 12,
} as const;

/** 边缘自动滚动步长（px/帧）：pointer 距边缘 zone 内线性加速，方向 sign（上/左负，下/右正）。 */
export function computeAutoScrollStep(
  pointer: number,
  viewportSize: number,
  zone: number = DRAG_GESTURE.autoscrollZone,
  maxStep: number = DRAG_GESTURE.autoscrollMaxStep
): number {
  if (!Number.isFinite(pointer) || !Number.isFinite(viewportSize) || viewportSize <= 0 || zone <= 0) return 0;
  if (pointer < zone) {
    const ratio = Math.min(1, Math.max(0, (zone - pointer) / zone));
    return -Math.round(maxStep * ratio);
  }
  if (pointer > viewportSize - zone) {
    const ratio = Math.min(1, Math.max(0, (pointer - (viewportSize - zone)) / zone));
    return Math.round(maxStep * ratio);
  }
  return 0;
}

/** 位移是否超过起拖阈值（主轴 / 任意方向取最大分量）。 */
export function exceedsDragThreshold(dx: number, dy: number, threshold: number = DRAG_GESTURE.threshold): boolean {
  return Math.abs(dx) >= threshold || Math.abs(dy) >= threshold;
}

/** 松手 / 取消后 60ms 内的合成 click 应被抑制。 */
export function isClickSuppressed(
  lastReleaseAt: number | null | undefined,
  now: number,
  guardMs: number = DRAG_GESTURE.clickGuardMs
): boolean {
  if (lastReleaseAt == null) return false;
  const elapsed = now - lastReleaseAt;
  return elapsed >= 0 && elapsed < guardMs;
}

export type DragAxis = 'x' | 'y';

export interface DragSessionInfo {
  id: string | null;
  axis: DragAxis;
  pointer: boolean;
  keyboard: boolean;
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  deltaX: number;
  deltaY: number;
  /** 主轴位移（axis 方向）。 */
  delta: number;
  /** 起拖源元素（可为 null）。 */
  source: HTMLElement | null;
}

export type DragAnnounceEvent = {
  type: 'grab' | 'move' | 'drop' | 'cancel';
  id: string | null;
  label?: string;
  step?: number;
};

export interface UseDataViewDragOptions {
  axis?: DragAxis;
  threshold?: number;
  longPressMs?: number;
  touchTolerance?: number;
  clickGuardMs?: number;
  autoScroll?: boolean;
  onDragStart?: (info: DragSessionInfo) => void;
  onDragMove?: (info: DragSessionInfo) => void;
  onDrop?: (info: DragSessionInfo) => void;
  onCancel?: (info: DragSessionInfo) => void;
  onKeyboardGrab?: (id: string | null) => void;
  onKeyboardMove?: (step: number, id: string | null) => void;
  onKeyboardDrop?: (id: string | null) => void;
  onKeyboardCancel?: (id: string | null) => void;
  /** 自定义播报文案（缺省：拿起 / 移动 / 放下 / 取消的通用文案）。 */
  formatAnnounce?: (event: DragAnnounceEvent) => string;
  /** 外部接管播报（提供后不渲染内置 live region）。 */
  announce?: (message: string) => void;
}

export interface DataViewDragController {
  /** 指针拖拽已起拖（越过阈值）。 */
  dragging: boolean;
  /** 当前拖拽会话（未起拖为 null）。 */
  session: DragSessionInfo | null;
  /** 键盘拿起中的项 id（未拿起为 null）。 */
  keyboardId: string | null;
  /** 键盘会话激活中。 */
  keyboardActive: boolean;
  liveMessage: string;
  /** 内置 `aria-live="polite"` 播报节点（外部接管 announce 时为 null）。 */
  liveRegion: ReactNode;
  /** 播报一条消息（更新 voice-over / aria-live）。 */
  announceMessage: (message: string) => void;
  /** 绑定到 DragHandle.onPointerDown。 */
  startPointerDrag: (event: ReactPointerEvent, id: string | null) => void;
  /** 绑定到 DragHandle.onKeyDown（Space/Enter 拿起/放下，方向键移动，Esc 取消）。 */
  handleHandleKeyDown: (event: ReactKeyboardEvent, id: string | null, label?: string) => void;
  /** 取消当前指针 / 键盘拖拽（Esc 或外部触发）。 */
  cancelDrag: () => void;
  /** 松手后 60ms 内的合成 click 是否应被抑制（调用方在 onClick 首行判定）。 */
  shouldSuppressClick: (now?: number) => boolean;
  /** 读一次并消费 click 抑制状态（返回 true 表示本次 click 是拖拽尾巴）。 */
  consumeClickGuard: (now?: number) => boolean;
}

interface PendingPointer {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  id: string | null;
  label?: string;
  source: HTMLElement | null;
  armed: boolean;
  started: boolean;
  session: DragSessionInfo | null;
  longPressTimer: ReturnType<typeof setTimeout> | null;
  rafId: number | null;
}

export function useDataViewDrag(options: UseDataViewDragOptions = {}): DataViewDragController {
  const {
    axis = 'y',
    threshold = DRAG_GESTURE.threshold,
    longPressMs = DRAG_GESTURE.longPressMs,
    touchTolerance = DRAG_GESTURE.touchTolerance,
    clickGuardMs = DRAG_GESTURE.clickGuardMs,
  } = options;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [session, setSession] = useState<DragSessionInfo | null>(null);
  const [keyboardId, setKeyboardId] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState('');

  const pendingRef = useRef<PendingPointer | null>(null);
  const lastReleaseRef = useRef<number | null>(null);
  const keyboardRef = useRef<{ id: string | null; label?: string } | null>(null);
  const keyboardRefState = useRef(false);

  const axisRef = useRef(axis);
  axisRef.current = axis;

  const announceMessage = useCallback((message: string) => {
    setLiveMessage(message);
  }, []);

  const externalAnnounceRef = useRef(options.announce);
  externalAnnounceRef.current = options.announce;

  const emitAnnounce = useCallback(
    (event: DragAnnounceEvent, fallback: string) => {
      const opts = optionsRef.current;
      const text = opts.formatAnnounce ? opts.formatAnnounce(event) : fallback;
      if (opts.announce) opts.announce(text);
      else setLiveMessage(text);
    },
    []
  );

  const setBodyDragging = useCallback((on: boolean) => {
    if (typeof document === 'undefined') return;
    if (on) document.body.setAttribute('data-dataview-dragging', 'true');
    else document.body.removeAttribute('data-dataview-dragging');
  }, []);

  const clearPending = useCallback((notifyCancel: boolean) => {
    const pending = pendingRef.current;
    if (!pending) return;
    if (pending.longPressTimer) clearTimeout(pending.longPressTimer);
    if (pending.rafId != null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(pending.rafId);
    window.removeEventListener('pointermove', onPointerMoveRef.current);
    window.removeEventListener('pointerup', onPointerUpRef.current);
    window.removeEventListener('pointercancel', onPointerCancelRef.current);
    window.removeEventListener('keydown', onEscRef.current, true);
    if (pending.started) {
      if (notifyCancel && pending.session) optionsRef.current.onCancel?.(pending.session);
      lastReleaseRef.current = Date.now();
      setBodyDragging(false);
      setSession(null);
    }
    pendingRef.current = null;
  }, [setBodyDragging]);

  // ── 自动滚动 rAF ────────────────────────────────────────────────────────
  const autoScrollTick = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending || !pending.started || !pending.session) return;
    if (!optionsRef.current.autoScroll) return;
    const axisNow = axisRef.current;
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 0;
    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 0;
    const step =
      axisNow === 'y'
        ? computeAutoScrollStep(pending.session.clientY, viewportH)
        : computeAutoScrollStep(pending.session.clientX, viewportW);
    if (step !== 0) {
      if (axisNow === 'y') window.scrollBy(0, step);
      else window.scrollBy(step, 0);
      const opts = optionsRef.current;
      opts.onDragMove?.(pending.session);
    }
    pending.rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(autoScrollTick) : null;
  }, []);

  const startAutoScrollLoop = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending || pending.rafId != null) return;
    if (!optionsRef.current.autoScroll) return;
    if (typeof requestAnimationFrame !== 'function') return;
    pending.rafId = requestAnimationFrame(autoScrollTick);
  }, [autoScrollTick]);

  // ── pointer handlers ────────────────────────────────────────────────────
  const onPointerMoveRef = useRef<(event: PointerEvent) => void>(() => {});
  const onPointerUpRef = useRef<(event: PointerEvent) => void>(() => {});
  const onPointerCancelRef = useRef<(event: PointerEvent) => void>(() => {});
  const onEscRef = useRef<(event: KeyboardEvent) => void>(() => {});

  onPointerMoveRef.current = (event: PointerEvent) => {
    const pending = pendingRef.current;
    if (!pending || event.pointerId !== pending.pointerId) return;
    const dx = event.clientX - pending.startX;
    const dy = event.clientY - pending.startY;
    if (!pending.armed) {
      // 触控长按尚未到时：位移超出容差视为滚动，放弃拖拽。
      if (Math.hypot(dx, dy) > touchTolerance) clearPending(false);
      return;
    }
    if (!pending.started) {
      if (!exceedsDragThreshold(dx, dy, threshold)) return;
      pending.started = true;
      const axisNow = axisRef.current;
      const info: DragSessionInfo = {
        id: pending.id,
        axis: axisNow,
        pointer: true,
        keyboard: false,
        startX: pending.startX,
        startY: pending.startY,
        clientX: event.clientX,
        clientY: event.clientY,
        deltaX: dx,
        deltaY: dy,
        delta: axisNow === 'x' ? dx : dy,
        source: pending.source,
      };
      pending.session = info;
      setBodyDragging(true);
      setSession(info);
      optionsRef.current.onDragStart?.(info);
      emitAnnounce({ type: 'grab', id: pending.id, label: pending.label }, `已拿起 ${pending.label ?? pending.id ?? '项目'}`);
      startAutoScrollLoop();
    }
    const axisNow = axisRef.current;
    const info: DragSessionInfo = {
      ...(pending.session as DragSessionInfo),
      clientX: event.clientX,
      clientY: event.clientY,
      deltaX: dx,
      deltaY: dy,
      delta: axisNow === 'x' ? dx : dy,
    };
    pending.session = info;
    setSession(info);
    optionsRef.current.onDragMove?.(info);
  };

  onPointerUpRef.current = (event: PointerEvent) => {
    const pending = pendingRef.current;
    if (!pending || event.pointerId !== pending.pointerId) return;
    const sessionNow = pending.session;
    const started = pending.started;
    clearPending(false);
    if (started && sessionNow) {
      const finalInfo: DragSessionInfo = {
        ...sessionNow,
        clientX: event.clientX,
        clientY: event.clientY,
        deltaX: event.clientX - sessionNow.startX,
        deltaY: event.clientY - sessionNow.startY,
        delta: sessionNow.axis === 'x' ? event.clientX - sessionNow.startX : event.clientY - sessionNow.startY,
      };
      lastReleaseRef.current = Date.now();
      optionsRef.current.onDrop?.(finalInfo);
      emitAnnounce({ type: 'drop', id: finalInfo.id }, `已放下 ${finalInfo.id ?? '项目'}`);
    }
  };

  onPointerCancelRef.current = (event: PointerEvent) => {
    const pending = pendingRef.current;
    if (!pending || event.pointerId !== pending.pointerId) return;
    clearPending(true);
    emitAnnounce({ type: 'cancel', id: pending.id }, '已取消拖拽');
  };

  onEscRef.current = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    const pending = pendingRef.current;
    if (!pending) return;
    event.preventDefault();
    event.stopPropagation();
    clearPending(true);
    emitAnnounce({ type: 'cancel', id: pending.id }, '已取消拖拽');
  };

  const startPointerDrag = useCallback(
    (event: ReactPointerEvent, id: string | null) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (pendingRef.current) return;
      if (keyboardRefState.current) {
        // 指针打断键盘会话：先取消键盘拖拽。
        keyboardRef.current = null;
        keyboardRefState.current = false;
        setKeyboardId(null);
      }
      const label =
        (event.currentTarget as HTMLElement | null)?.getAttribute('aria-label')?.replace(/^拖拽移动\s*/, '') ?? undefined;
      const pending: PendingPointer = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        id,
        label,
        source: event.currentTarget as HTMLElement | null,
        armed: event.pointerType !== 'touch',
        started: false,
        session: null,
        longPressTimer: null,
        rafId: null,
      };
      if (event.pointerType === 'touch') {
        pending.longPressTimer = setTimeout(() => {
          const cur = pendingRef.current;
          if (!cur || cur.started) return;
          cur.armed = true;
          cur.longPressTimer = null;
        }, longPressMs);
      }
      pendingRef.current = pending;
      window.addEventListener('pointermove', onPointerMoveRef.current);
      window.addEventListener('pointerup', onPointerUpRef.current);
      window.addEventListener('pointercancel', onPointerCancelRef.current);
      window.addEventListener('keydown', onEscRef.current, true);
    },
    [longPressMs]
  );

  // ── keyboard ────────────────────────────────────────────────────────────
  const cancelDrag = useCallback(() => {
    if (pendingRef.current) {
      const id = pendingRef.current.id;
      clearPending(true);
      emitAnnounce({ type: 'cancel', id }, '已取消拖拽');
      return;
    }
    if (keyboardRefState.current) {
      const id = keyboardRef.current?.id ?? null;
      keyboardRef.current = null;
      keyboardRefState.current = false;
      setKeyboardId(null);
      optionsRef.current.onKeyboardCancel?.(id);
      emitAnnounce({ type: 'cancel', id }, '已取消拖拽');
    }
  }, [clearPending, emitAnnounce]);

  const handleHandleKeyDown = useCallback(
    (event: ReactKeyboardEvent, id: string | null, label?: string) => {
      const key = event.key;
      const active = keyboardRefState.current;
      const activeId = keyboardRef.current?.id ?? null;
      if (key === ' ' || key === 'Spacebar' || key === 'Enter') {
        event.preventDefault();
        if (active && activeId === id) {
          keyboardRef.current = null;
          keyboardRefState.current = false;
          setKeyboardId(null);
          optionsRef.current.onKeyboardDrop?.(id);
          emitAnnounce({ type: 'drop', id, label }, `已放下 ${label ?? id ?? '项目'}`);
        } else if (!active) {
          keyboardRef.current = { id, label };
          keyboardRefState.current = true;
          setKeyboardId(id);
          optionsRef.current.onKeyboardGrab?.(id);
          emitAnnounce({ type: 'grab', id, label }, `已拿起 ${label ?? id ?? '项目'}，使用方向键移动，Space 或 Enter 放下，Esc 取消`);
        }
        return;
      }
      if (!active || activeId !== id) return;
      if (key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelDrag();
        return;
      }
      const axisNow = axisRef.current;
      let step = 0;
      if (axisNow === 'y') {
        if (key === 'ArrowUp') step = -1;
        else if (key === 'ArrowDown') step = 1;
      } else {
        if (key === 'ArrowLeft') step = -1;
        else if (key === 'ArrowRight') step = 1;
      }
      if (step === 0) return;
      event.preventDefault();
      optionsRef.current.onKeyboardMove?.(step, id);
      emitAnnounce({ type: 'move', id, label, step }, `${label ?? id ?? '项目'} 移动中`);
    },
    [cancelDrag, emitAnnounce]
  );

  // 卸载清理
  useEffect(() => {
    return () => {
      if (pendingRef.current) clearPending(false);
      setBodyDragging(false);
    };
  }, [clearPending, setBodyDragging]);

  const shouldSuppressClick = useCallback(
    (now: number = Date.now()) => isClickSuppressed(lastReleaseRef.current, now, clickGuardMs),
    [clickGuardMs]
  );

  const consumeClickGuard = useCallback(
    (now: number = Date.now()) => {
      const suppressed = isClickSuppressed(lastReleaseRef.current, now, clickGuardMs);
      if (suppressed) lastReleaseRef.current = null;
      return suppressed;
    },
    [clickGuardMs]
  );

  const liveRegion: ReactNode = useMemo(() => {
    if (options.announce) return null;
    return (
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-drag-live-region>
        {liveMessage}
      </span>
    );
  }, [options.announce, liveMessage]);

  return {
    dragging: session !== null,
    session,
    keyboardId,
    keyboardActive: keyboardId !== null,
    liveMessage,
    liveRegion,
    announceMessage,
    startPointerDrag,
    handleHandleKeyDown,
    cancelDrag,
    shouldSuppressClick,
    consumeClickGuard,
  };
}
