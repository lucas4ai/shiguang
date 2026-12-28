import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Moon, Pin, PinOff, Sun } from 'lucide-react';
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
  /** 当前主题：底部工具区「深浅色切换」按钮的图标态（对象 UI 反馈 R3）。 */
  theme?: 'light' | 'dark';
  /** 切换主题（与设置页「外观」开关同一路径）。 */
  onToggleTheme?: () => void;
}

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
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted/80">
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
                              className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums font-normal ${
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
                                className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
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

          {/* Bottom utility area: theme toggle（对象 UI 反馈 R3：从顶部条挪到侧栏底）。 */}
          <div
            data-sidebar-utility
            className="shrink-0 border-t border-line px-2 py-2"
          >
            {onToggleTheme ? (
              <button
                type="button"
                data-theme-toggle-sidebar
                aria-label={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
                aria-pressed={theme === 'dark'}
                title={theme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
                onClick={onToggleTheme}
                className={`flex w-full h-10 items-center rounded-lg text-[13.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  isVisuallyExpanded ? 'justify-start gap-3 pl-4 pr-3' : 'justify-center'
                } ${
                  theme === 'dark'
                    ? 'text-amber-400/90 hover:bg-surface-muted hover:text-amber-300'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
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

  );
}
