import { useEffect, useRef } from 'react';
import { ArrowLeft, ChevronRight, Keyboard, Layers } from 'lucide-react';
import type { SidebarNavItem } from './ProgressiveSidebar';

export interface MobileMorePageProps<T extends string> {
  items: ReadonlyArray<SidebarNavItem<T>>;
  activeId: T;
  onSelect: (id: T) => void;
  onClose: () => void;
  onOpenShortcuts: () => void;
}

interface MoreRow<T extends string> {
  id: T;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
}

/**
 * 移动端原生「更多」页（< md 全屏 sheet，替代桌面侧栏抽屉）：
 * - 顶部返回/关闭条固定在安全区内，仅列表区域滚动；
 * - 分组列出：对象（全部对象 + 9 内置 + 自定义配方）、工具（检索 / 历史 / 回收站 / 设置）、帮助（快捷键）；
 * - 每行 ≥ 56px 高、单手可点；`data-mobile-more` 为验证锚点，绝不渲染桌面侧栏。
 */
export function MobileMorePage<T extends string>({
  items,
  activeId,
  onSelect,
  onClose,
  onOpenShortcuts,
}: MobileMorePageProps<T>) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const objectsItem = items.find((item) => item.id === 'objects');
  const objectRows: Array<MoreRow<T>> = [];
  if (objectsItem) {
    objectRows.push({
      id: objectsItem.id,
      label: '全部对象',
      icon: Layers,
      active: activeId === objectsItem.id,
    });
    for (const child of objectsItem.children ?? []) {
      objectRows.push({
        id: child.id,
        label: child.label,
        icon: child.icon,
        active: activeId === child.id,
      });
    }
  }

  const toolIds = ['pending', 'history', 'trash', 'settings'] as const;
  const toolRows: Array<MoreRow<T>> = items
    .filter((item) => (toolIds as readonly string[]).includes(item.id))
    .map((item) => ({
      id: item.id,
      label: item.label,
      icon: item.icon,
      active: activeId === item.id,
    }));

  const renderGroup = (title: string, rows: Array<MoreRow<T>>, testKey: string) => (
    <section aria-label={title} data-more-group={testKey}>
      <h3 className="px-1 pb-1.5 text-meta font-semibold text-ink-muted">
        {title}
      </h3>
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]">
        {rows.map((row) => {
          const Icon = row.icon;
          return (
            <button
              key={row.id}
              type="button"
              data-more-item={row.id}
              aria-current={row.active ? 'page' : undefined}
              onClick={() => {
                onClose();
                onSelect(row.id);
              }}
              className={`flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left text-title transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
                row.active
                  ? 'bg-accent-soft font-semibold text-accent'
                  : 'text-ink hover:bg-surface-muted active:bg-surface-muted'
              }`}
            >
              <Icon className={`h-[18px] w-[18px] shrink-0 ${row.active ? 'text-accent' : 'text-ink-muted'}`} aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{row.label}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/70" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div
      data-mobile-more
      role="dialog"
      aria-modal="true"
      aria-label="更多导航"
      className="fixed inset-0 z-[65] flex flex-col bg-canvas md:hidden"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-2">
        <button
          ref={closeRef}
          type="button"
          aria-label="返回"
          onClick={onClose}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <ArrowLeft className="h-5 w-5" aria-hidden="true" />
        </button>
        <h2 className="min-w-0 flex-1 text-display font-semibold leading-5 text-ink">更多</h2>
        <span className="w-11 shrink-0" aria-hidden="true" />
      </header>

      <div className="sg-overlay-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        {renderGroup('对象', objectRows, 'objects')}
        {renderGroup('工具', toolRows, 'tools')}

        <section aria-label="帮助" data-more-group="help">
          <h3 className="px-1 pb-1.5 text-meta font-semibold text-ink-muted">
            帮助
          </h3>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]">
            <button
              type="button"
              data-more-item="shortcuts"
              onClick={onOpenShortcuts}
              className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2.5 text-left text-title text-ink transition-colors hover:bg-surface-muted active:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
            >
              <Keyboard className="h-[18px] w-[18px] shrink-0 text-ink-muted" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">快捷键</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/70" aria-hidden="true" />
            </button>
          </div>
        </section>

        <p className="px-1 pb-2 text-center text-meta leading-4 text-ink-muted">
          拾光 · 本地优先的个人多模态中枢
        </p>
      </div>
    </div>
  );
}
