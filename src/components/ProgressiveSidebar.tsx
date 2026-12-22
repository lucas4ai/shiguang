import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { getNextTabIndex } from '../utils/progressiveNav';

export interface SidebarNavItem<T extends string = string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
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
      return window.localStorage.getItem('shiguang_sidebar_collapsed') === '1';
    }
    return false;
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
        className={`hidden md:flex relative shrink-0 flex-col border-r border-line bg-surface sticky top-0 h-screen ${
          resizingSidebar ? '' : 'transition-[width] duration-200 ease-out'
        }`}
      >
        <div
          className={`h-14 flex items-center border-b border-line ${
            effectiveCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!effectiveCollapsed && (
            <button
              type="button"
              onClick={() => onSelect(items[0]?.id ?? activeId)}
              className="text-left font-display text-base font-bold tracking-tight text-ink whitespace-nowrap truncate hover:text-accent transition-colors"
            >
              拾光
            </button>
          )}
          {isDesktop ? (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              aria-label={sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'}
              title={sidebarCollapsed ? '展开侧边栏' : '折叠侧边栏'}
              className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelect(items[0]?.id ?? activeId)}
              aria-label="拾光"
              title="拾光"
              className="font-display text-sm font-bold text-ink whitespace-nowrap"
            >
              拾
            </button>
          )}
        </div>

        <nav
          ref={navListRef}
          role="tablist"
          aria-orientation="vertical"
          aria-label="主导航"
          className={`relative flex-1 py-4 space-y-1 ${effectiveCollapsed ? 'px-2' : 'px-3'}`}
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
            return (
              <button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={item.label}
                tabIndex={active ? 0 : -1}
                title={effectiveCollapsed ? item.label : undefined}
                onClick={() => onSelect(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={`w-full flex items-center rounded-lg text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  effectiveCollapsed ? 'justify-center px-0 py-2.5' : 'gap-3 px-3.5 py-2.5'
                } ${
                  active
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {!effectiveCollapsed && <span className="truncate">{item.label}</span>}
              </button>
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
              <span className="font-display text-base font-bold text-ink">拾光</span>
              <button
                type="button"
                aria-label="关闭导航菜单"
                onClick={onCloseMobile}
                className="p-1.5 text-ink-muted hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav role="tablist" aria-orientation="vertical" aria-label="移动端导航" className="p-3 space-y-1">
              {items.map((item) => {
                const Icon = item.icon;
                const active = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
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
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}
    </>
  );
}
