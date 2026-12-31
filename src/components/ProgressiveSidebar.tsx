import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Moon, Pin, PinOff, Sun } from 'lucide-react';
import { ShiguangLogo } from './logo/ShiguangLogo';
import { SidebarFlyout, type SidebarFlyoutAnchor } from './shared/SidebarFlyout';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  section?: string;
  count?: number;
  children?: Array<SidebarNavItem<T>>;
}

interface ProgressiveSidebarProps<T extends string> {
  items: Array<SidebarNavItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  /** 当前主题：底部工具区「深浅色切换」按钮的图标态（对象 UI 反馈 R3）。 */
  theme?: 'light' | 'dark';
  /** 切换主题（与设置页「外观」开关同一路径）。 */
  onToggleTheme?: () => void;
}

const RAIL_WIDTH = 64;
const HOVER_OPEN_DELAY_MS = 120;
const HOVER_CLOSE_DELAY_MS = 120;
const FLYOUT_GAP = 4;
const FLYOUT_MAX_HEIGHT = 276;

/**
 * 左侧栏（design.md v3.0 §27 · Item 142）。
 *
 * 三态：① 展开固定（`collapsed=0`，`aside` 宽 = 偏好宽）；
 *      ② 折叠（`collapsed=1`，`aside` 恒 64，内层覆盖层 64 起）；
 *      ③ 折叠 · hover / focus-within 展开（覆盖层 64 → 偏好宽，不写偏好、不推挤主区）。
 *
 * 垂直位不变铁律：折叠态与 hover 展开态的每个一级项 / 分区标题 / 品牌区 / 底部项
 * 的 y 坐标与行高完全相同（项 44 / gap 4 / 分区 28 / 头部 56 / padding-top 12）。
 * hover 展开覆盖层**不做内联分组展开**（子项走 `SidebarFlyout`），因此不产生任何垂直位移；
 * 覆盖层用不透明 `surface-1`（`bg-surface`）而非半透明材质（修 R31 P2-1 叠字）。
 */
export function ProgressiveSidebar<T extends string>({
  items,
  activeId,
  onSelect,
  theme = 'light',
  onToggleTheme,
}: ProgressiveSidebarProps<T>) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('shiguang_sidebar_collapsed');
      return saved === null ? true : saved === '1';
    }
    return true;
  });

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = Number(window.localStorage.getItem('shiguang_sidebar_width'));
      if (Number.isFinite(saved) && saved >= 180 && saved <= 340) return saved;
    }
    return 216;
  });

  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return true;
  });

  const [isHovered, setIsHovered] = useState(false);
  const [isFocusWithin, setIsFocusWithin] = useState(false);
  /** Esc 收起 hover 展开后抑制 focus-within 再次展开（离开焦点后复位）。 */
  const [focusSuppressed, setFocusSuppressed] = useState(false);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const hoverEnterTimerRef = useRef<number | null>(null);
  const hoverLeaveTimerRef = useRef<number | null>(null);

  // 折叠态子项 flyout（§27.2）：仅折叠 / hover 覆盖层使用；固定展开态走内联子项。
  const [flyoutItemId, setFlyoutItemId] = useState<string | null>(null);
  const [flyoutAnchor, setFlyoutAnchor] = useState<SidebarFlyoutAnchor>({ left: RAIL_WIDTH + FLYOUT_GAP, top: 0 });
  const [flyoutFocusOnMount, setFlyoutFocusOnMount] = useState(false);
  const flyoutOpenTimerRef = useRef<number | null>(null);
  const flyoutCloseTimerRef = useRef<number | null>(null);
  const pendingFlyoutItemRef = useRef<string | null>(null);

  // Collapsible sub-menus (keyed by item id, e.g. 'objects') —— 仅固定展开态内联使用。
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = window.localStorage.getItem('shiguang_sidebar_groups');
        if (saved) return JSON.parse(saved);
      } catch {
        // ignore
      }
    }
    return { objects: true };
  });

  const toggleGroup = useCallback((id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setExpandedGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      window.localStorage.setItem('shiguang_sidebar_groups', JSON.stringify(next));
      return next;
    });
  }, []);

  const expandGroup = useCallback((id: string) => {
    setExpandedGroups((prev) => {
      if (prev[id]) return prev;
      const next = { ...prev, [id]: true };
      window.localStorage.setItem('shiguang_sidebar_groups', JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    window.localStorage.setItem('shiguang_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

  useEffect(() => {
    window.localStorage.setItem('shiguang_sidebar_width', String(sidebarWidth));
  }, [sidebarWidth]);

  // Keyboard shortcut: Ctrl/Cmd+B toggles collapse
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'b') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          target.closest?.('[contenteditable="true"]'))
      ) {
        return;
      }
      if (!isDesktop) return;
      e.preventDefault();
      setSidebarCollapsed((v) => !v);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop]);

  // Resizing handler
  useEffect(() => {
    if (!resizingSidebar) return;
    const onMove = (e: MouseEvent) => {
      const clamped = Math.max(180, Math.min(340, Math.round(e.clientX)));
      setSidebarWidth(clamped);
    };
    const onUp = () => setResizingSidebar(false);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [resizingSidebar]);

  const effectiveCollapsed = !isDesktop || sidebarCollapsed;
  const isVisuallyExpanded = !effectiveCollapsed || isHovered || (isFocusWithin && !focusSuppressed);
  const isOverlay = effectiveCollapsed;
  /** 只有固定展开态允许内联分组子项（hover 覆盖层 / 折叠态一律不新增行 → 垂直位不变）。 */
  const inlineChildrenVisible = !effectiveCollapsed;

  // Refs mirror for timers / geometry (callbacks read latest values without re-subscribing).
  const isVisuallyExpandedRef = useRef(isVisuallyExpanded);
  isVisuallyExpandedRef.current = isVisuallyExpanded;
  const visibleWidthRef = useRef(isVisuallyExpanded ? sidebarWidth : RAIL_WIDTH);
  visibleWidthRef.current = isVisuallyExpanded ? sidebarWidth : RAIL_WIDTH;

  const asideRef = useRef<HTMLElement>(null);
  const navContainerRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const lastVisitedChildRef = useRef<Record<string, string>>({});

  // Remember last visited child per group so clicking a collapsed parent lands on a familiar item.
  useEffect(() => {
    for (const item of items) {
      if (item.children?.some((child) => child.id === activeId)) {
        lastVisitedChildRef.current[item.id] = activeId;
        break;
      }
    }
  }, [activeId, items]);

  // Check if active item is inside a collapsed group; if so, auto-expand it (fixed expanded inline list).
  useEffect(() => {
    for (const item of items) {
      if (item.children?.some((child) => child.id === activeId)) {
        expandGroup(item.id);
        break;
      }
    }
  }, [activeId, expandGroup, items]);

  const flyoutItemIdRef = useRef<string | null>(null);
  flyoutItemIdRef.current = flyoutItemId;

  const clearFlyoutTimers = useCallback(() => {
    if (flyoutOpenTimerRef.current) {
      window.clearTimeout(flyoutOpenTimerRef.current);
      flyoutOpenTimerRef.current = null;
    }
    if (flyoutCloseTimerRef.current) {
      window.clearTimeout(flyoutCloseTimerRef.current);
      flyoutCloseTimerRef.current = null;
    }
    pendingFlyoutItemRef.current = null;
  }, []);

  const closeFlyout = useCallback((returnFocus = false) => {
    clearFlyoutTimers();
    const current = flyoutItemIdRef.current;
    setFlyoutItemId(null);
    setFlyoutFocusOnMount(false);
    if (returnFocus && current) {
      const target = itemRefs.current[current];
      target?.focus();
    }
  }, [clearFlyoutTimers]);

  const openFlyout = useCallback((itemId: string, focusOnMount = false) => {
    const aside = asideRef.current;
    const btn = itemRefs.current[itemId];
    if (!aside || !btn) return;
    clearFlyoutTimers();
    const asideRect = aside.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const rawTop = Math.round(btnRect.top - asideRect.top);
    const maxTop = Math.max(8, Math.round(asideRect.height - FLYOUT_MAX_HEIGHT));
    setFlyoutAnchor({
      left: Math.round(visibleWidthRef.current + FLYOUT_GAP),
      top: Math.min(Math.max(8, rawTop), maxTop),
    });
    setFlyoutFocusOnMount(focusOnMount);
    setFlyoutItemId(itemId);
  }, [clearFlyoutTimers]);

  const scheduleFlyoutOpen = useCallback(
    (itemId: string) => {
      if (flyoutItemIdRef.current === itemId) return;
      if (pendingFlyoutItemRef.current === itemId && flyoutOpenTimerRef.current) return;
      if (flyoutCloseTimerRef.current) {
        window.clearTimeout(flyoutCloseTimerRef.current);
        flyoutCloseTimerRef.current = null;
      }
      pendingFlyoutItemRef.current = itemId;
      const attempt = () => {
        flyoutOpenTimerRef.current = null;
        const pendingId = pendingFlyoutItemRef.current;
        if (!pendingId) return;
        // 等待 hover 展开生效后再定位（flyout 锚点 = 可见侧栏右缘 + 4）。
        if (!isVisuallyExpandedRef.current) {
          flyoutOpenTimerRef.current = window.setTimeout(attempt, 60);
          return;
        }
        pendingFlyoutItemRef.current = null;
        openFlyout(pendingId, false);
      };
      flyoutOpenTimerRef.current = window.setTimeout(attempt, HOVER_OPEN_DELAY_MS);
    },
    [openFlyout]
  );

  const scheduleFlyoutClose = useCallback(() => {
    if (flyoutOpenTimerRef.current) {
      window.clearTimeout(flyoutOpenTimerRef.current);
      flyoutOpenTimerRef.current = null;
    }
    pendingFlyoutItemRef.current = null;
    if (!flyoutItemIdRef.current) return;
    if (flyoutCloseTimerRef.current) return;
    flyoutCloseTimerRef.current = window.setTimeout(() => {
      flyoutCloseTimerRef.current = null;
      setFlyoutItemId(null);
      setFlyoutFocusOnMount(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (!effectiveCollapsed) return;
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
    setFocusSuppressed(false);
    if (isHovered) return;
    hoverEnterTimerRef.current = window.setTimeout(() => {
      setIsHovered(true);
      hoverEnterTimerRef.current = null;
    }, HOVER_OPEN_DELAY_MS);
  }, [effectiveCollapsed, isHovered]);

  const handleMouseLeave = useCallback(() => {
    if (hoverEnterTimerRef.current) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    scheduleFlyoutClose();
    if (!effectiveCollapsed || !isHovered) return;
    hoverLeaveTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
      hoverLeaveTimerRef.current = null;
    }, HOVER_CLOSE_DELAY_MS);
  }, [effectiveCollapsed, isHovered, scheduleFlyoutClose]);

  useEffect(() => {
    return () => {
      if (hoverEnterTimerRef.current) window.clearTimeout(hoverEnterTimerRef.current);
      if (hoverLeaveTimerRef.current) window.clearTimeout(hoverLeaveTimerRef.current);
      if (flyoutOpenTimerRef.current) window.clearTimeout(flyoutOpenTimerRef.current);
      if (flyoutCloseTimerRef.current) window.clearTimeout(flyoutCloseTimerRef.current);
    };
  }, []);

  const goHome = useCallback(() => {
    setIsHovered(false);
    onSelect(items[0]?.id ?? activeId);
  }, [activeId, items, onSelect]);

  const defaultChildFor = useCallback(
    (item: SidebarNavItem<T>): SidebarNavItem<T> | null => {
      const children = item.children;
      if (!children || children.length === 0) return null;
      const activeChild = children.find((child) => child.id === activeId);
      if (activeChild) return activeChild;
      const last = lastVisitedChildRef.current[item.id];
      const visited = last ? children.find((child) => child.id === last) : undefined;
      return visited ?? children[0] ?? null;
    },
    [activeId]
  );

  // 展开瞬间：若当前 active 项不在 nav 视口内 → 仅把 nav.scrollTop 调到 nearest 一次（不滚页面 / 其它项）。
  const wasExpandedRef = useRef(isVisuallyExpanded);
  useEffect(() => {
    const was = wasExpandedRef.current;
    wasExpandedRef.current = isVisuallyExpanded;
    if (!isVisuallyExpanded || was) return;
    const nav = navContainerRef.current;
    const activeEl = itemRefs.current[activeId];
    if (!nav || !activeEl) return;
    const navRect = nav.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    if (elRect.top < navRect.top) {
      nav.scrollTop -= navRect.top - elRect.top + 8;
    } else if (elRect.bottom > navRect.bottom) {
      nav.scrollTop += elRect.bottom - navRect.bottom + 8;
    }
  }, [activeId, isVisuallyExpanded]);

  const itemIds: string[] = items.map((item) => item.id);
  const focusItemById = useCallback((id: string | undefined) => {
    if (!id) return;
    const el = itemRefs.current[id];
    el?.focus();
  }, []);

  const handleNavKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    const button = target?.closest?.('button[role="tab"]') as HTMLButtonElement | null;
    if (!button) return;
    const currentId = button.getAttribute('data-sidebar-item-id');
    const topIndex = currentId ? itemIds.indexOf(currentId) : -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (topIndex < 0) return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex = (topIndex + delta + itemIds.length) % itemIds.length;
      focusItemById(itemIds[nextIndex]);
    } else if (event.key === 'ArrowRight') {
      const item = items.find((entry) => entry.id === currentId);
      if (!item?.children?.length) return;
      event.preventDefault();
      if (inlineChildrenVisible) {
        if (!expandedGroups[item.id]) expandGroup(item.id);
        const first = item.children[0];
        if (first) window.setTimeout(() => focusItemById(first.id), 0);
      } else {
        openFlyout(item.id, true);
      }
    } else if (event.key === 'ArrowLeft') {
      const item = items.find((entry) => entry.id === currentId);
      if (inlineChildrenVisible && item?.children?.length && expandedGroups[item.id]) {
        event.preventDefault();
        toggleGroup(item.id);
      }
    }
  };

  // Esc 立即收起 hover 展开（焦点不在侧栏内时也能响应；flyout 打开时由 flyout 自己处理）。
  useEffect(() => {
    if (!(effectiveCollapsed && isVisuallyExpanded)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (flyoutItemIdRef.current) return;
      event.preventDefault();
      setIsHovered(false);
      setFocusSuppressed(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveCollapsed, isVisuallyExpanded]);

  const handleSurfaceKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    if (event.defaultPrevented) return;
    if (flyoutItemIdRef.current) {
      event.preventDefault();
      event.stopPropagation();
      closeFlyout(true);
      return;
    }
    if (effectiveCollapsed && isVisuallyExpanded) {
      event.preventDefault();
      event.stopPropagation();
      setIsHovered(false);
      setFocusSuppressed(true);
    }
  };

  const handleFocusCapture = (event: React.FocusEvent<HTMLElement>) => {
    const fromInside = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
    if (!fromInside) setFocusSuppressed(false);
    setIsFocusWithin(true);
  };

  const handleBlurCapture = (event: React.FocusEvent<HTMLElement>) => {
    const toInside = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
    if (toInside) return;
    setIsFocusWithin(false);
    setFocusSuppressed(false);
    closeFlyout(false);
  };

  const flyoutItem = flyoutItemId ? items.find((item) => item.id === flyoutItemId) ?? null : null;

  return (
      <aside
        ref={asideRef}
        data-progressive-sidebar
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        onKeyDown={handleSurfaceKeyDown}
        style={{ width: effectiveCollapsed ? RAIL_WIDTH : sidebarWidth }}
        className={`hidden md:block relative shrink-0 sticky top-0 h-full select-none z-30 ${
          resizingSidebar ? '' : 'transition-[width] duration-200 ease-out motion-reduce:transition-none'
        }`}
      >
        {/*
          Inner surface: base rail is fixed 64px; on hover / focus-within the absolutely
          positioned overlay widens to `sidebarWidth` (never pushes main, never shifts items).
          Background is opaque `surface-1` (`bg-surface`) — no translucent material (P2-1).
        */}
        <div
          data-sidebar-surface
          data-sidebar-expanded={isVisuallyExpanded ? 'true' : 'false'}
          data-sidebar-overlay={isOverlay ? 'true' : 'false'}
          style={{
            width: isVisuallyExpanded ? sidebarWidth : RAIL_WIDTH,
          }}
          className={`absolute left-0 top-0 bottom-0 flex flex-col bg-surface border-r border-line z-30 transition-[width] duration-200 ease-out motion-reduce:transition-none overflow-x-hidden ${
            isOverlay && isVisuallyExpanded ? 'shadow-[var(--sg-shadow-popover)]' : ''
          }`}
        >
          {/* Header with Logo and Pin button. */}
          <div
            data-sidebar-header
            className="h-14 flex items-center border-b border-line shrink-0 justify-between pl-3 pr-2"
          >
            <button
              type="button"
              onClick={goHome}
              aria-label="回到记录页"
              title="拾光 · 回到记录页"
              className="flex items-center gap-2.5 h-10 pl-[9px] pr-2 rounded-lg text-accent hover:bg-surface-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <ShiguangLogo size={22} className="shrink-0" />
              {isVisuallyExpanded && (
                <span className="font-display text-brand font-bold text-ink whitespace-nowrap">
                  拾光
                </span>
              )}
            </button>

            {isDesktop && isVisuallyExpanded && (
              <button
                type="button"
                data-sidebar-pin
                onClick={() => {
                  setSidebarCollapsed((v) => !v);
                  setIsHovered(false);
                }}
                aria-label={sidebarCollapsed ? '固定侧边栏' : '取消固定侧边栏'}
                title={sidebarCollapsed ? '固定侧边栏（展开并保留宽度）' : '取消固定（折叠+悬浮伸缩）'}
                className="rounded-md p-1.5 text-ink-muted hover:bg-surface-3 hover:text-ink transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                {sidebarCollapsed ? (
                  <Pin className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <PinOff className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>

          {/* Navigation list */}
          <nav
            ref={navContainerRef}
            data-sidebar-nav
            role="tablist"
            aria-orientation="vertical"
            aria-label="主导航"
            onKeyDown={handleNavKeyDown}
            className="relative flex-1 py-3 px-2 space-y-1 overflow-y-auto no-scrollbar overflow-x-hidden"
          >
            {items.map((item, index) => {
              const Icon = item.icon;
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const isGroupExpanded = Boolean(expandedGroups[item.id]);
              const active = activeId === item.id;
              const isChildActive = Boolean(item.children?.some((child) => child.id === activeId));
              const showSection = Boolean(item.section) && item.section !== items[index - 1]?.section;
              const count = item.count;

              return (
                <React.Fragment key={item.id}>
                  {showSection && (
                    <div data-sidebar-section className="h-7 flex items-center px-2.5">
                      {isVisuallyExpanded ? (
                        <div className="text-label font-semibold text-ink-muted">
                          {item.section}
                        </div>
                      ) : (
                        <div className="w-full h-px bg-line" />
                      )}
                    </div>
                  )}

                  {/* Parent Item */}
                  <div
                    className="relative flex items-center group"
                    onMouseEnter={hasChildren && !inlineChildrenVisible ? () => scheduleFlyoutOpen(item.id) : undefined}
                    onMouseLeave={hasChildren && !inlineChildrenVisible ? scheduleFlyoutClose : undefined}
                  >
                    <button
                      ref={(el) => {
                        itemRefs.current[item.id] = el;
                      }}
                      data-sidebar-item-id={item.id}
                      data-sidebar-item
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={item.label}
                      aria-expanded={hasChildren ? (inlineChildrenVisible ? isGroupExpanded : flyoutItemId === item.id) : undefined}
                      title={!isVisuallyExpanded ? item.label : undefined}
                      onClick={() => {
                        if (hasChildren && !inlineChildrenVisible) {
                          const fallback = defaultChildFor(item);
                          const targetId = fallback ? fallback.id : item.id;
                          closeFlyout(false);
                          onSelect(targetId);
                          return;
                        }
                        onSelect(item.id);
                        if (hasChildren && !isGroupExpanded) {
                          expandGroup(item.id);
                        }
                      }}
                      className={`relative w-full h-11 flex items-center justify-between pl-3 pr-2 rounded-lg text-body font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                        active
                          ? 'bg-surface-2 text-ink font-semibold'
                          : isChildActive
                            ? 'bg-surface-muted/80 text-ink'
                            : 'text-ink-secondary hover:bg-surface-3 hover:text-ink'
                      }`}
                    >
                      {active && (
                        <span
                          data-sidebar-active-bar
                          aria-hidden="true"
                          className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-accent-solid"
                        />
                      )}
                      <div className="flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {isVisuallyExpanded && (
                          <span className="truncate text-left">{item.label}</span>
                        )}
                      </div>

                      {/* Right Slot: Count Badge or Expand Toggle */}
                      {isVisuallyExpanded && (
                        <div className="flex items-center gap-1.5 shrink-0 ml-2">
                          {typeof count === 'number' && count > 0 && (
                            <span
                              className={`rounded-full px-1.5 py-0.2 sg-text-2xs font-medium tabular-nums ${
                                active
                                  ? 'bg-surface-3 text-ink'
                                  : 'bg-surface-muted text-ink-muted'
                              }`}
                            >
                              {count}
                            </span>
                          )}
                          {hasChildren && (
                            <span
                              role="button"
                              tabIndex={0}
                              aria-label={isGroupExpanded ? `折叠${item.label}` : `展开${item.label}`}
                              aria-expanded={
                                inlineChildrenVisible ? isGroupExpanded : flyoutItemId === item.id
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                if (inlineChildrenVisible) {
                                  toggleGroup(item.id, e);
                                } else if (flyoutItemId === item.id) {
                                  closeFlyout(true);
                                } else {
                                  openFlyout(item.id, true);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (inlineChildrenVisible) {
                                    toggleGroup(item.id);
                                  } else if (flyoutItemId === item.id) {
                                    closeFlyout(true);
                                  } else {
                                    openFlyout(item.id, true);
                                  }
                                }
                              }}
                              className="p-1 rounded hover:bg-surface hover:text-ink text-ink-muted transition-colors cursor-pointer"
                            >
                              {inlineChildrenVisible ? (
                                isGroupExpanded ? (
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                                )
                              ) : flyoutItemId === item.id ? (
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  </div>

                  {/* Sub-menu (Children) — 仅固定展开态内联（§27.2：hover 覆盖层不新增行） */}
                  {hasChildren && isGroupExpanded && inlineChildrenVisible && (
                    <div className="ml-4 pl-2 space-y-0.5 border-l border-line my-1">
                      {item.children!.map((child) => {
                        const ChildIcon = child.icon;
                        const childActive = activeId === child.id;
                        return (
                          <button
                            key={child.id}
                            ref={(el) => {
                              itemRefs.current[child.id] = el;
                            }}
                            data-sidebar-item-id={child.id}
                            data-sidebar-item
                            type="button"
                            role="tab"
                            aria-selected={childActive}
                            aria-label={child.label}
                            onClick={() => onSelect(child.id)}
                            className={`relative w-full h-8 flex items-center justify-between rounded-md px-2.5 text-body transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                              childActive
                                ? 'bg-surface-2 text-ink font-medium'
                                : 'text-ink-secondary hover:bg-surface-3 hover:text-ink'
                            }`}
                          >
                            {childActive && (
                              <span
                                data-sidebar-active-bar
                                aria-hidden="true"
                                className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-accent-solid"
                              />
                            )}
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ChildIcon className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                              <span className="truncate text-left">{child.label}</span>
                            </div>
                            {typeof child.count === 'number' && child.count > 0 && (
                              <span
                                className={`rounded-full px-1.5 py-0.2 sg-text-2xs font-medium tabular-nums ${
                                  childActive
                                    ? 'bg-surface-3 text-ink'
                                    : 'bg-surface-muted text-ink-muted'
                                }`}
                              >
                                {child.count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </nav>

          {/* Bottom utility area: theme toggle（对象 UI 反馈 R3：从顶部条挪到侧栏底）。 */}
          <div
            data-sidebar-utility
            className="shrink-0 border-t border-line px-2 py-2"
          >
            {onToggleTheme ? (
              <button
                type="button"
                data-theme-toggle-sidebar
                data-sidebar-item-id="__theme"
                aria-label={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
                aria-pressed={theme === 'dark'}
                title={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
                onClick={onToggleTheme}
                className={`flex w-full h-11 items-center rounded-lg text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  isVisuallyExpanded ? 'justify-start gap-3 pl-4 pr-3' : 'justify-center'
                } ${
                  theme === 'dark'
                    ? 'text-amber-400/90 hover:bg-surface-3 hover:text-amber-300'
                    : 'text-ink-secondary hover:bg-surface-3 hover:text-ink'
                }`}
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {isVisuallyExpanded && (
                  <span className="whitespace-nowrap">{theme === 'dark' ? '浅色模式' : '深色模式'}</span>
                )}
              </button>
            ) : null}
          </div>
        </div>

        {/* 折叠态子项 flyout（§27.2 · SidebarFlyout） */}
        {flyoutItem && flyoutItem.children && flyoutItem.children.length > 0 && (
          <SidebarFlyout
            items={flyoutItem.children}
            activeId={activeId}
            anchor={flyoutAnchor}
            parentLabel={flyoutItem.label}
            focusOnMount={flyoutFocusOnMount}
            onSelect={(id) => {
              closeFlyout(false);
              onSelect(id);
            }}
            onMouseEnter={() => {
              if (flyoutCloseTimerRef.current) {
                window.clearTimeout(flyoutCloseTimerRef.current);
                flyoutCloseTimerRef.current = null;
              }
            }}
            onMouseLeave={scheduleFlyoutClose}
            onClose={() => closeFlyout(true)}
          />
        )}

        {/* Desktop Sidebar Resize Drag Handle */}
        {!effectiveCollapsed && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="调整侧边栏宽度"
            title="拖动调整侧边栏宽度，双击重置"
            onMouseDown={(e) => {
              e.preventDefault();
              setResizingSidebar(true);
            }}
            onDoubleClick={() => setSidebarWidth(216)}
            className="absolute top-0 right-[-3px] h-full w-[6px] cursor-col-resize group z-40 focus:outline-none"
          >
            <span
              className={`absolute inset-y-0 left-[2px] w-[2px] transition-colors ${
                resizingSidebar
                  ? 'bg-accent-solid'
                  : 'bg-transparent group-hover:bg-accent-solid/55 group-focus-visible:bg-accent-solid'
              }`}
            />
          </div>
        )}
      </aside>

  );
}
