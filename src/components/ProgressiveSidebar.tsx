import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Pin, PinOff, X } from 'lucide-react';
import { ShiguangLogo } from './logo/ShiguangLogo';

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
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const hoverEnterTimerRef = useRef<number | null>(null);
  const hoverLeaveTimerRef = useRef<number | null>(null);

  // Collapsible sub-menus (keyed by item id, e.g. 'objects')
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

  // 移动端抽屉：Esc 关闭（与弹层一致），打开期间锁背景滚动链。
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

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
  const isVisuallyExpanded = !effectiveCollapsed || isHovered;

  const handleMouseEnter = useCallback(() => {
    if (!effectiveCollapsed) return;
    if (hoverLeaveTimerRef.current) {
      window.clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
    if (isHovered) return;
    hoverEnterTimerRef.current = window.setTimeout(() => {
      setIsHovered(true);
      hoverEnterTimerRef.current = null;
    }, 120);
  }, [effectiveCollapsed, isHovered]);

  const handleMouseLeave = useCallback(() => {
    if (hoverEnterTimerRef.current) {
      window.clearTimeout(hoverEnterTimerRef.current);
      hoverEnterTimerRef.current = null;
    }
    if (!effectiveCollapsed || !isHovered) return;
    hoverLeaveTimerRef.current = window.setTimeout(() => {
      setIsHovered(false);
      hoverLeaveTimerRef.current = null;
    }, 160);
  }, [effectiveCollapsed, isHovered]);

  const goHome = useCallback(() => {
    setIsHovered(false);
    onSelect(items[0]?.id ?? activeId);
  }, [activeId, items, onSelect]);

  // Flattened item list to track active indicator offset
  const flattenedRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const navContainerRef = useRef<HTMLElement>(null);
  const [indicator, setIndicator] = useState<{ y: number; height: number; ready: boolean }>({
    y: 0,
    height: 0,
    ready: false,
  });

  const syncIndicator = useCallback(() => {
    const nav = navContainerRef.current;
    if (!nav) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    let targetEl = flattenedRefs.current[activeId];
    if (!targetEl) {
      for (const item of items) {
        if (item.children?.some((child) => child.id === activeId)) {
          targetEl = flattenedRefs.current[item.id] ?? null;
          break;
        }
      }
    }
    if (!targetEl) {
      setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const elRect = targetEl.getBoundingClientRect();
    const itemHeight = Math.round(elRect.height);
    const indicatorHeight = 22;
    const topOffset = elRect.top - navRect.top + nav.scrollTop + (itemHeight - indicatorHeight) / 2;
    setIndicator({ y: Math.round(topOffset), height: indicatorHeight, ready: true });
  }, [activeId, items]);

  useLayoutEffect(() => {
    syncIndicator();
    const rafId = window.requestAnimationFrame(syncIndicator);
    const list = navContainerRef.current;
    if (!list || typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId);
    }
    const ro = new ResizeObserver(syncIndicator);
    ro.observe(list);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [syncIndicator, isVisuallyExpanded, expandedGroups]);

  // Check if active item is inside a collapsed group; if so, auto-expand it
  useEffect(() => {
    for (const item of items) {
      if (item.children?.some((child) => child.id === activeId)) {
        expandGroup(item.id);
        break;
      }
    }
  }, [activeId, expandGroup, items]);

  return (
    <>
      {/* Desktop & Tablet Sidebar */}
      <aside
        style={{ width: effectiveCollapsed ? 64 : sidebarWidth }}
        className={`hidden md:block relative shrink-0 sticky top-0 h-full select-none z-30 ${
          resizingSidebar ? '' : 'transition-[width] duration-200 ease-out'
        }`}
      >
        {/*
          The inner aside smoothly widens to the right from the fixed 64px base rail on hover.
          Because it expands directly from the existing rail in place:
          - Icons remain fixed in their horizontal positions.
          - It NEVER flies in from -100% off-screen or creates an obstructing overlay.
        */}
        <div
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          style={{
            width: isVisuallyExpanded ? sidebarWidth : 64,
          }}
          className={`absolute left-0 top-0 bottom-0 flex flex-col bg-surface border-r border-line z-30 transition-[width] duration-200 ease-out overflow-x-hidden`}
        >
          {/* Header with Logo and Pin button.
              Fixed left geometry: pl-3 (12) + pl-[9px] => logo left edge at x=21 in both
              collapsed and expanded states, so the logo never shifts on hover expand. */}
          <div className="h-14 flex items-center border-b border-line shrink-0 justify-between pl-3 pr-2">
            <button
              type="button"
              onClick={goHome}
              aria-label="回到记录页"
              title="拾光 · 回到记录页"
              className="flex items-center gap-2.5 h-10 pl-[9px] pr-2 rounded-lg text-accent hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <ShiguangLogo size={22} className="shrink-0" />
              {isVisuallyExpanded && (
                <span className="font-display text-base font-bold tracking-tight text-ink whitespace-nowrap">
                  拾光
                </span>
              )}
            </button>

            {isDesktop && isVisuallyExpanded && (
              <button
                type="button"
                onClick={() => {
                  setSidebarCollapsed((v) => !v);
                  setIsHovered(false);
                }}
                aria-label={sidebarCollapsed ? '固定侧边栏' : '取消固定侧边栏'}
                title={sidebarCollapsed ? '固定侧边栏（展开并保留宽度）' : '取消固定（折叠+悬浮伸缩）'}
                className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors shrink-0"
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
            role="tablist"
            aria-orientation="vertical"
            aria-label="主导航"
            className="relative flex-1 py-3 px-2 space-y-1 overflow-y-auto no-scrollbar overflow-x-hidden"
          >
            {/* Sliding vertical active bar matched flush to the active item height */}
            <span
              aria-hidden="true"
              className="sg-sidebar-indicator"
              style={{
                height: indicator.height,
                opacity: indicator.ready ? 1 : 0,
                transform: `translate3d(0, ${indicator.y}px, 0)`,
              }}
            />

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
                    <div className="h-7 flex items-center px-2.5">
                      {isVisuallyExpanded ? (
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted/80">
                          {item.section}
                        </div>
                      ) : (
                        <div className="w-full h-px bg-line/80" />
                      )}
                    </div>
                  )}

                  {/* Parent Item */}
                  <div className="relative flex items-center group">
                    <button
                      ref={(el) => {
                        flattenedRefs.current[item.id] = el;
                      }}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={item.label}
                      onClick={() => {
                        onSelect(item.id);
                        if (hasChildren && !isGroupExpanded) {
                          expandGroup(item.id);
                        }
                      }}
                      className={`w-full h-10 flex items-center justify-between pl-4 pr-3 rounded-lg text-[13.5px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        active
                          ? 'bg-accent-soft text-accent font-semibold'
                          : isChildActive && (!isGroupExpanded || !isVisuallyExpanded)
                            ? 'bg-surface-muted/80 text-accent'
                            : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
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
                              className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums font-normal ${
                                active
                                  ? 'bg-accent/15 text-accent'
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
                              aria-expanded={isGroupExpanded}
                              onClick={(e) => toggleGroup(item.id, e)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  toggleGroup(item.id);
                                }
                              }}
                              className="p-1 rounded hover:bg-surface hover:text-ink text-ink-muted transition-colors cursor-pointer"
                            >
                              {isGroupExpanded ? (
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

                  {/* Sub-menu (Children) */}
                  {hasChildren && isGroupExpanded && isVisuallyExpanded && (
                    <div className="ml-4 pl-2 space-y-0.5 border-l border-line/70 my-1">
                      {item.children!.map((child) => {
                        const ChildIcon = child.icon;
                        const childActive = activeId === child.id;
                        return (
                          <button
                            key={child.id}
                            ref={(el) => {
                              flattenedRefs.current[child.id] = el;
                            }}
                            type="button"
                            role="tab"
                            aria-selected={childActive}
                            aria-label={child.label}
                            onClick={() => onSelect(child.id)}
                            className={`w-full h-8 flex items-center justify-between rounded-md px-2.5 text-[12.5px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40 ${
                              childActive
                                ? 'bg-accent-soft text-accent font-medium'
                                : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ChildIcon className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                              <span className="truncate text-left">{child.label}</span>
                            </div>
                            {typeof child.count === 'number' && child.count > 0 && (
                              <span
                                className={`rounded-full px-1.5 py-0.2 text-[9.5px] tabular-nums ${
                                  childActive
                                    ? 'bg-accent/15 text-accent'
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
        </div>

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
                  ? 'bg-accent'
                  : 'bg-transparent group-hover:bg-accent/55 group-focus-visible:bg-accent'
              }`}
            />
          </div>
        )}
      </aside>

      {/* Mobile Drawer (< md) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex"
          data-mobile-drawer
          role="dialog"
          aria-modal="true"
          aria-label="全部导航菜单"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-surface border-r border-line flex flex-col h-full pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]">
            <div className="flex items-center justify-between px-4 py-3 border-b border-line">
              <button
                type="button"
                onClick={() => {
                  onSelect(items[0]?.id ?? activeId);
                  onCloseMobile();
                }}
                aria-label="回到记录页"
                title="回到记录页"
                className="flex items-center gap-2 text-left font-display text-base font-bold tracking-tight text-ink"
              >
                <ShiguangLogo size={22} className="text-accent shrink-0" />
                <span>拾光</span>
              </button>
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={onCloseMobile}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-ink-muted hover:text-ink hover:bg-surface-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav role="tablist" aria-orientation="vertical" aria-label="移动端导航" className="p-3 space-y-1 overflow-y-auto no-scrollbar">
              {items.map((item, index) => {
                const Icon = item.icon;
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const isGroupExpanded = Boolean(expandedGroups[item.id]);
                const active = activeId === item.id;
                const isChildActive = Boolean(item.children?.some((child) => child.id === activeId));
                const showSection = Boolean(item.section) && item.section !== items[index - 1]?.section;

                return (
                  <React.Fragment key={item.id}>
                    {showSection && (
                      <div className="px-3 pt-3 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted/80">
                        {item.section}
                      </div>
                    )}
                    <div className="flex items-center justify-between rounded-lg">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          onSelect(item.id);
                          onCloseMobile();
                        }}
                        className={`flex-1 min-h-11 flex items-center justify-between gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                          active || (isChildActive && !isGroupExpanded)
                            ? 'bg-accent-soft text-accent'
                            : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </div>
                        {typeof item.count === 'number' && item.count > 0 && (
                          <span
                            className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                              active ? 'bg-accent/15 text-accent' : 'bg-surface-muted text-ink-muted'
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>

                      {hasChildren && (
                        <button
                          type="button"
                          aria-label={isGroupExpanded ? `折叠${item.label}` : `展开${item.label}`}
                          onClick={(e) => toggleGroup(item.id, e)}
                          className="inline-flex min-h-11 min-w-11 items-center justify-center p-2 text-ink-muted hover:text-ink"
                        >
                          {isGroupExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>

                    {hasChildren && isGroupExpanded && (
                      <div className="ml-5 pl-2 space-y-1 border-l border-line/70 my-1">
                        {item.children!.map((child) => {
                          const ChildIcon = child.icon;
                          const childActive = activeId === child.id;
                          return (
                            <button
                              key={child.id}
                              type="button"
                              role="tab"
                              aria-selected={childActive}
                              onClick={() => {
                                onSelect(child.id);
                                onCloseMobile();
                              }}
                              className={`w-full min-h-11 flex items-center justify-between rounded-md px-3 py-2 text-xs transition-colors ${
                                childActive
                                  ? 'bg-accent-soft text-accent font-medium'
                                  : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ChildIcon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                <span className="truncate">{child.label}</span>
                              </div>
                              {typeof child.count === 'number' && child.count > 0 && (
                                <span
                                  className={`rounded-full px-1.5 py-0.2 text-[9px] tabular-nums ${
                                    childActive ? 'bg-accent/15 text-accent' : 'bg-surface-muted text-ink-muted'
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
          </aside>
        </div>
      )}
    </>
  );
}
