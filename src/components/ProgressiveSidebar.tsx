import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pin, PinOff, X } from 'lucide-react';
import { getNextTabIndex } from '../utils/progressiveNav';

/**
 * Shared nav metrics so the collapsed rail and the hover overlay panel keep
 * every item at exactly the same vertical offset (B: icon alignment).
 * Section rows and item buttons have fixed heights in both trees.
 */
const NAV_ITEM_CLASS =
  'w-full h-10 flex items-center rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';
const NAV_SECTION_CLASS =
  'h-7 px-3.5 flex items-center text-[10px] font-semibold uppercase tracking-wide text-ink-muted/80';
import { ShiguangLogo } from './logo/ShiguangLogo';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Optional section/group heading rendered before this item. */
  section?: string;
  /** Optional count badge; zero is hidden to keep the rail quiet. */
  count?: number;
}

interface ProgressiveSidebarProps<T extends string> {
  items: Array<SidebarNavItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function ProgressiveSidebar<T extends string>({
  items,
  activeId,
  onSelect,
  mobileOpen,
  onCloseMobile,
}: ProgressiveSidebarProps<T>) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('shiguang_sidebar_collapsed');
      // No saved preference: default to the collapsed rail (hover to peek, pin to fix).
      return saved === null ? true : saved === '1';
    }
    return true;
  });
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = Number(window.localStorage.getItem('shiguang_sidebar_width'));
      if (Number.isFinite(saved) && saved >= 168 && saved <= 340) return saved;
    }
    return 208;
  });
  const [isDesktop, setIsDesktop] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth >= 1024;
    }
    return true;
  });
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const [hoverPanelOpen, setHoverPanelOpen] = useState(false);
  const hoverEnterTimerRef = useRef<number | null>(null);
  const hoverLeaveTimerRef = useRef<number | null>(null);
  const panelTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const panelNavRef = useRef<HTMLElement>(null);
  const [panelIndicator, setPanelIndicator] = useState<{ y: number; height: number; ready: boolean }>({
    y: 0,
    height: 0,
    ready: false,
  });

  const navListRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [indicator, setIndicator] = useState<{ y: number; height: number; ready: boolean }>({
    y: 0,
    height: 0,
    ready: false,
  });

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

  // Keyboard shortcut: Ctrl/Cmd+B toggles desktop collapse/expand, never while typing.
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

  useEffect(() => {
    if (!resizingSidebar) return;
    const onMove = (e: MouseEvent) => {
      const clamped = Math.max(168, Math.min(340, Math.round(e.clientX)));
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

  // Progressive adaptation: full rail on lg+ (unless collapsed), compact 64px icon rail on md (768..1023px)
  const effectiveCollapsed = !isDesktop || sidebarCollapsed;

  const clearHoverTimers = useCallback(() => {
    if (hoverEnterTimerRef.current) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
  }, []);

  const scheduleHoverOpen = useCallback(() => {
    if (!effectiveCollapsed) return;
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
    if (hoverPanelOpen || hoverEnterTimerRef.current) return;
    hoverEnterTimerRef.current = window.setTimeout(() => {
      hoverEnterTimerRef.current = null;
      setHoverPanelOpen(true);
    }, 180);
  }, [effectiveCollapsed, hoverPanelOpen]);

  const scheduleHoverClose = useCallback(() => {
    if (hoverEnterTimerRef.current) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    if (!hoverPanelOpen && !hoverLeaveTimerRef.current) return;
    if (hoverLeaveTimerRef.current) window.clearTimeout(hoverLeaveTimerRef.current);
    hoverLeaveTimerRef.current = window.setTimeout(() => {
      hoverLeaveTimerRef.current = null;
      setHoverPanelOpen(false);
    }, 200);
  }, [hoverPanelOpen]);

  const cancelHoverClose = useCallback(() => {
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!effectiveCollapsed) {
      clearHoverTimers();
      setHoverPanelOpen(false);
    }
  }, [clearHoverTimers, effectiveCollapsed]);

  useEffect(() => {
    return () => clearHoverTimers();
  }, [clearHoverTimers]);

  useEffect(() => {
    if (!hoverPanelOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      clearHoverTimers();
      setHoverPanelOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearHoverTimers, hoverPanelOpen]);

  // Logo / brand entry: always lands on the capture (记录) view.
  const goHome = useCallback(() => {
    clearHoverTimers();
    setHoverPanelOpen(false);
    onSelect(items[0]?.id ?? activeId);
  }, [activeId, clearHoverTimers, items, onSelect]);

  const handlePanelTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const mapped =
      e.key === 'ArrowDown'
        ? 'ArrowRight'
        : e.key === 'ArrowUp'
          ? 'ArrowLeft'
          : e.key;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return;
    const next = getNextTabIndex(index, mapped, items.length);
    if (next === null) return;
    e.preventDefault();
    panelTabRefs.current[next]?.focus();
  };

  const syncIndicator = useCallback(() => {
    const list = navListRef.current;
    if (!list) return;
    const idx = items.findIndex((item) => item.id === activeId);
    const el = idx >= 0 ? tabRefs.current[idx] : null;
    if (!el) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const y = el.offsetTop + 7;
    const height = Math.max(16, el.offsetHeight - 14);
    const ready = height > 0;
    setIndicator((prev) =>
      prev.y === y && prev.height === height && prev.ready === ready
        ? prev
        : { y, height, ready }
    );
  }, [activeId, items]);

  useLayoutEffect(() => {
    syncIndicator();
    const list = navListRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncIndicator);
    ro.observe(list);
    return () => ro.disconnect();
  }, [syncIndicator, effectiveCollapsed]);

  // Active indicator for the hover overlay panel, matching the expanded aside.
  useLayoutEffect(() => {
    if (!hoverPanelOpen) return;
    const list = panelNavRef.current;
    if (!list) return;
    const idx = items.findIndex((item) => item.id === activeId);
    const el = idx >= 0 ? panelTabRefs.current[idx] : null;
    if (!el) {
      setPanelIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const y = el.offsetTop + 7;
    const height = Math.max(16, el.offsetHeight - 14);
    const ready = height > 0;
    setPanelIndicator((prev) =>
      prev.y === y && prev.height === height && prev.ready === ready
        ? prev
        : { y, height, ready }
    );
  }, [activeId, hoverPanelOpen, items, sidebarWidth]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const mapped =
      e.key === 'ArrowDown'
        ? 'ArrowRight'
        : e.key === 'ArrowUp'
          ? 'ArrowLeft'
          : e.key;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return;
    const next = getNextTabIndex(index, mapped, items.length);
    if (next === null) return;
    e.preventDefault();
    const target = items[next];
    if (target) {
      onSelect(target.id);
      tabRefs.current[next]?.focus();
    }
  };

  return (
    <>
      {/* Desktop & Tablet Progressive Left Sidebar */}
      <aside
        style={{ width: effectiveCollapsed ? 64 : sidebarWidth }}
        onMouseEnter={scheduleHoverOpen}
        onMouseLeave={() => {
          // While the overlay covers the rail, only the panel's own leave closes it.
          if (!hoverPanelOpen) scheduleHoverClose();
        }}
        className={`hidden md:flex relative shrink-0 flex-col border-r border-line bg-surface sticky top-0 h-screen ${
          resizingSidebar ? '' : 'transition-[width] duration-200 ease-out'
        }`}
      >
        <div
          className={`h-14 flex items-center border-b border-line ${
            effectiveCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {effectiveCollapsed ? (
            <button
              type="button"
              onClick={goHome}
              aria-label="回到记录页"
              title="拾光 · 回到记录页"
              className="flex items-center justify-center rounded-lg p-1.5 text-accent hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <ShiguangLogo size={22} />
            </button>
          ) : (
            <button
              type="button"
              onClick={goHome}
              aria-label="回到记录页"
              title="回到记录页"
              className="flex items-center gap-2 text-left font-display text-base font-bold tracking-tight text-ink whitespace-nowrap truncate hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-md"
            >
              <ShiguangLogo size={20} className="text-accent shrink-0" />
              <span>拾光</span>
            </button>
          )}
          {isDesktop && !effectiveCollapsed && (
            <button
              type="button"
              onClick={() => {
                clearHoverTimers();
                setHoverPanelOpen(false);
                setSidebarCollapsed(true);
              }}
              aria-label="取消固定（回到折叠+悬浮）"
              aria-keyshortcuts="Control+B Meta+B"
              title="取消固定（回到折叠+悬浮）"
              className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors shrink-0"
            >
              <PinOff className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav
          ref={navListRef}
          id="sg-sidebar-nav"
          role="tablist"
          aria-orientation="vertical"
          aria-label="主导航"
          className={`relative flex-1 py-4 space-y-1 overflow-y-auto no-scrollbar ${effectiveCollapsed ? 'px-2' : 'px-3'}`}
        >
          {/* GPU-composited sliding active vertical bar */}
          <span
            aria-hidden="true"
            className="sg-sidebar-indicator"
            style={{
              left: effectiveCollapsed ? 4 : 6,
              opacity: indicator.ready ? 1 : 0,
              transform: `translate3d(0, ${indicator.y}px, 0) scaleY(${Math.max(1, indicator.height)})`,
            }}
          />

          {items.map((item, index) => {
            const Icon = item.icon;
            const active = activeId === item.id;
            const showSection = Boolean(item.section) && item.section !== items[index - 1]?.section;
            const showCount = typeof item.count === 'number' && item.count > 0;
            return (
              <React.Fragment key={item.id}>
                {showSection &&
                  (effectiveCollapsed ? (
                    <div
                      className="h-7 mx-3.5 flex items-center"
                      role="separator"
                      aria-hidden="true"
                    >
                      <span className="h-px w-full bg-line" />
                    </div>
                  ) : (
                    <div className={NAV_SECTION_CLASS}>{item.section}</div>
                  ))}
                <button
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={
                    showCount ? `${item.label}（${item.count}）` : item.label
                  }
                  tabIndex={active ? 0 : -1}
                  onClick={() => {
                    clearHoverTimers();
                    onSelect(item.id);
                  }}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`${NAV_ITEM_CLASS} ${
                    effectiveCollapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
                  } ${
                    active
                      ? 'bg-accent-soft text-accent'
                      : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  {!effectiveCollapsed && (
                    <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                  )}
                  {!effectiveCollapsed && showCount && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                        active ? 'bg-accent/10 text-accent' : 'bg-surface-muted text-ink-muted'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        {/* Drag handle to resize desktop expanded sidebar */}
        {!effectiveCollapsed && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="调整侧边栏宽度"
            aria-valuemin={168}
            aria-valuemax={340}
            aria-valuenow={sidebarWidth}
            title="拖动调整宽度，双击重置"
            onMouseDown={(e) => {
              e.preventDefault();
              setResizingSidebar(true);
            }}
            onDoubleClick={() => setSidebarWidth(208)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                setSidebarWidth((w) => Math.max(168, w - 12));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                setSidebarWidth((w) => Math.min(340, w + 12));
              }
            }}
            className="absolute top-0 right-[-3px] h-full w-[6px] cursor-col-resize group z-30 focus:outline-none"
          >
            <span
              className={`absolute inset-y-0 left-[2px] w-[2px] transition-colors ${
                resizingSidebar
                  ? 'bg-accent'
                  : 'bg-transparent group-hover:bg-accent/55 group-focus-visible:bg-accent'
              }`}
            />
          </div>
        )}
      </aside>

      {/* Hover-expanded overlay panel: covers the rail from the left edge like the
          expanded sidebar, but never changes the content column width. */}
      {effectiveCollapsed && (
        <div
          id="sg-hover-nav-panel"
          onMouseEnter={cancelHoverClose}
          onMouseLeave={scheduleHoverClose}
          style={{ width: sidebarWidth }}
          aria-hidden={!hoverPanelOpen || undefined}
          inert={!hoverPanelOpen}
          className={`sg-hover-panel ${
            hoverPanelOpen ? 'sg-hover-panel--open' : ''
          } fixed inset-y-0 left-0 z-40 hidden md:flex flex-col border-r border-line bg-surface shadow-2xl`}
        >
          <div className="h-14 flex items-center justify-between border-b border-line px-4">
            <button
              type="button"
              onClick={goHome}
              aria-label="回到记录页"
              title="回到记录页"
              className="flex items-center gap-2 text-left font-display text-base font-bold tracking-tight text-ink whitespace-nowrap truncate hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-md"
            >
              <ShiguangLogo size={20} className="text-accent shrink-0" />
              <span>拾光</span>
            </button>
            <button
              type="button"
              onClick={() => {
                clearHoverTimers();
                setHoverPanelOpen(false);
                setSidebarCollapsed(false);
              }}
              aria-label="固定侧边栏（展开并挤压内容）"
              title="固定侧边栏（展开并挤压内容）"
              className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors shrink-0"
            >
              <Pin className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <nav
            ref={panelNavRef}
            role="tablist"
            aria-orientation="vertical"
            aria-label="主导航悬浮面板"
            className="relative flex-1 px-3 py-4 space-y-1 overflow-y-auto no-scrollbar"
          >
            <span
              aria-hidden="true"
              className="sg-sidebar-indicator"
              style={{
                left: 6,
                opacity: panelIndicator.ready ? 1 : 0,
                transform: `translate3d(0, ${panelIndicator.y}px, 0) scaleY(${Math.max(1, panelIndicator.height)})`,
              }}
            />
            {items.map((item, index) => {
              const Icon = item.icon;
              const active = activeId === item.id;
              const showSection = Boolean(item.section) && item.section !== items[index - 1]?.section;
              const showCount = typeof item.count === 'number' && item.count > 0;
              return (
                <React.Fragment key={item.id}>
                  {showSection && (
                    <div className={NAV_SECTION_CLASS}>
                      {item.section}
                    </div>
                  )}
                  <button
                    ref={(el) => {
                      panelTabRefs.current[index] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={showCount ? `${item.label}（${item.count}）` : item.label}
                    onClick={() => {
                      clearHoverTimers();
                      setHoverPanelOpen(false);
                      onSelect(item.id);
                    }}
                    onKeyDown={(e) => handlePanelTabKeyDown(e, index)}
                    className={`${NAV_ITEM_CLASS} gap-3 px-3.5 ${
                      active
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                    {showCount && (
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                          active ? 'bg-accent/10 text-accent' : 'bg-surface-muted text-ink-muted'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>
      )}

      {/* Mobile Navigation Drawer (< md) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-surface border-r border-line flex flex-col h-full">
            <div className="flex items-center justify-between px-5 py-4 border-b border-line">
              <button
                type="button"
                onClick={() => {
                  onSelect(items[0]?.id ?? activeId);
                  onCloseMobile();
                }}
                aria-label="回到记录页"
                title="回到记录页"
                className="flex items-center gap-2 text-left font-display text-base font-bold tracking-tight text-ink whitespace-nowrap truncate hover:text-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-md"
              >
                <ShiguangLogo size={20} className="text-accent shrink-0" />
                <span>拾光</span>
              </button>
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={onCloseMobile}
                className="p-1.5 text-ink-muted hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav role="tablist" aria-orientation="vertical" aria-label="移动端导航" className="p-3 space-y-1 overflow-y-auto no-scrollbar">
              {items.map((item, index) => {
                const Icon = item.icon;
                const active = activeId === item.id;
                const showSection = Boolean(item.section) && item.section !== items[index - 1]?.section;
                const showCount = typeof item.count === 'number' && item.count > 0;
                return (
                  <React.Fragment key={item.id}>
                    {showSection && (
                      <div className="px-3.5 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-muted/80">
                        {item.section}
                      </div>
                    )}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={
                        showCount ? `${item.label}（${item.count}）` : item.label
                      }
                      onClick={() => {
                        onSelect(item.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-accent-soft text-accent'
                          : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate text-left">{item.label}</span>
                      {showCount && (
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                            active ? 'bg-accent/10 text-accent' : 'bg-surface-muted text-ink-muted'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          </aside>
        </div>
      )}
    </>
  );
}
