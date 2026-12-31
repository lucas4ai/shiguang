import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DETAIL_PANEL_WIDTH,
  clampDetailPanelWidth,
  isDetailPanelNarrow,
  persistDetailPanelWidth,
  readDetailPanelWidth,
  resizeDetailPanelWidth,
  stepDetailPanelWidth,
} from '../../utils/detailPanelWidth';

/**
 * Item 109：详情侧边栏宽度可调（左缘 8px 拖拽手柄 + 键盘 ←/→ + 双击恢复默认）。
 *
 * 交互语汇对齐 item 95 表格列宽手柄（`ObjectTable` 的 `role="separator"` 手柄）：
 * pointer capture 拖拽、`<400ms` 二次按下视为双击重置（pointerdown 已 preventDefault，
 * 浏览器不再派发 dblclick，这里自行判定）、键盘 ←/→（Shift 加速）、
 * hover / focus / 拖拽态可见竖条与 `col-resize` 光标、拖拽期间全局禁选文本。
 *
 * 宽度同时写入 `:root --sg-detail-drawer-w`：抽屉面板 `max-w-[var(--sg-detail-drawer-w)]`
 * 与主内容区让位 `padding-right: var(--sg-detail-drawer-w)` 共用同一变量，拖拽时实时跟随。
 */

let liveWidthCache: number | null = null;
const widthSubscribers = new Set<(width: number) => void>();
/**
 * 拖拽 / 双击复原手势后的点击保护窗口：指针在按下与松开之间面板宽度已变，
 * 松开时指针可能落到面板之外（如双击复原把面板收窄、或拖到夹持下限），
 * 浏览器会把 click 派发到 mousedown/mouseup 的公共祖先（= body）——
 * 让位式抽屉的「点主视图空白关闭」捕获监听器会误判为关闭而把抽屉关掉。
 */
let lastGestureAt = -Infinity;

function markGesture(): void {
  lastGestureAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** 最近是否发生过手柄手势（供抽屉的「点主视图空白关闭」忽略这一次合成 click）。 */
export function isDetailPanelResizeGestureRecent(): boolean {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return now - lastGestureAt < DETAIL_PANEL_WIDTH.gestureGuardMs;
}

/** 把宽度写到 `:root` 变量（主内容区让位 + 抽屉面板宽度实时跟随）。 */
function applyDetailPanelWidthVar(width: number): void {
  if (typeof document === 'undefined') return;
  document.documentElement.style.setProperty('--sg-detail-drawer-w', `${width}px`);
}

/** 广播新宽度：夹区间 → 持久化 → 写 CSS 变量 → 通知同屏挂载的侧边栏实例。 */
function publishDetailPanelWidth(raw: number): number {
  const width = persistDetailPanelWidth(clampDetailPanelWidth(raw));
  liveWidthCache = width;
  applyDetailPanelWidthVar(width);
  for (const notify of widthSubscribers) notify(width);
  return width;
}

export interface DetailPanelWidthController {
  /** 当前宽度（px，已夹到 320–640）。 */
  width: number;
  /** 非两列态（<520px，design.md v3.0 §23.5）：仅作 `data-detail-panel-narrow` 状态标记。 */
  narrow: boolean;
  setWidth: (width: number) => void;
  resetWidth: () => void;
}

/** 读取持久化宽度并挂载到 `:root` 变量；同屏多个侧边栏实例保持同步。 */
export function useDetailPanelWidth(): DetailPanelWidthController {
  const [width, setWidthState] = useState<number>(() => liveWidthCache ?? readDetailPanelWidth());

  useEffect(() => {
    widthSubscribers.add(setWidthState);
    applyDetailPanelWidthVar(liveWidthCache ?? width);
    return () => {
      widthSubscribers.delete(setWidthState);
    };
    // 只订阅一次：挂载时同步当前生效宽度（liveWidthCache 或持久化值）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyDetailPanelWidthVar(width);
  }, [width]);

  const setWidth = useCallback((next: number) => {
    publishDetailPanelWidth(next);
  }, []);

  const resetWidth = useCallback(() => {
    publishDetailPanelWidth(DETAIL_PANEL_WIDTH.default);
  }, []);

  return { width, narrow: isDetailPanelNarrow(width), setWidth, resetWidth };
}

export interface DetailPanelResizeHandleProps {
  width: number;
  onWidthChange: (width: number) => void;
  onReset: () => void;
}

/**
 * 侧边栏左缘 8px 拖拽手柄（仅桌面渲染；手机仍是底部 Sheet，不套用手柄）。
 * 父面板需为 `relative` 定位上下文。
 */
export function DetailPanelResizeHandle({
  width,
  onWidthChange,
  onReset,
}: DetailPanelResizeHandleProps) {
  const dragRef = useRef<{ startX: number; startWidth: number; pointerId: number } | null>(null);
  const lastDownRef = useRef<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  // 拖拽期间禁选文本并保持 col-resize 光标（pointer capture 之外仍覆盖整页）。
  useEffect(() => {
    if (!resizing || typeof document === 'undefined') return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };
  }, [resizing]);

  const onPointerDown = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (event.button !== 0) return;
    markGesture();
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const last = lastDownRef.current;
    // pointerdown 被 preventDefault 后浏览器不再派发 dblclick，这里自行判定双击重置。
    if (last !== null && now - last < DETAIL_PANEL_WIDTH.doublePressMs) {
      lastDownRef.current = null;
      event.preventDefault();
      event.stopPropagation();
      // 仍要捕获指针：宽度突变后松开事件 / click 不会落到面板之外。
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      onReset();
      return;
    }
    lastDownRef.current = now;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 某些环境不支持 pointer capture，退化为普通 pointermove */
    }
    setResizing(true);
    dragRef.current = { startX: event.clientX, startWidth: width, pointerId: event.pointerId };
  };

  const onPointerMove = (event: React.PointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    onWidthChange(resizeDetailPanelWidth(drag.startWidth, event.clientX - drag.startX));
  };

  const onPointerEnd = (event: React.PointerEvent<HTMLSpanElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    markGesture();
    setResizing(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    onWidthChange(stepDetailPanelWidth(width, event.key, event.shiftKey));
  };

  // 竖条：常驻静默可见（可发现性）→ hover / focus 加强 → 拖拽实心 accent。
  const barClass = resizing
    ? 'bg-accent-solid'
    : hovered || focused
      ? 'bg-accent-solid/70'
      : 'bg-line-strong/50';

  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label="调整详情侧边栏宽度"
      aria-valuemin={DETAIL_PANEL_WIDTH.min}
      aria-valuemax={DETAIL_PANEL_WIDTH.max}
      aria-valuenow={Math.round(width)}
      aria-valuetext={`${Math.round(width)} 像素`}
      aria-keyshortcuts="ArrowLeft ArrowRight"
      title={`拖动调整侧边栏宽度（双击恢复默认 ${DETAIL_PANEL_WIDTH.default}px，键盘 ←/→）`}
      tabIndex={0}
      data-detail-panel-resize
      data-resizing={resizing ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={onKeyDown}
      className="absolute inset-y-0 left-0 z-20 flex w-2 cursor-col-resize touch-none items-center justify-start focus-visible:outline-none"
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none h-full w-0.5 rounded-full transition-colors ${barClass}`}
      />
    </span>
  );
}
