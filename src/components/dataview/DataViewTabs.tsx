/**
 * DataView 视图标签条（design.md §24.6 · Item 134）。
 *
 * 顶行高 36（热区 40）：标签（icon 14 + 名称 14/500，最大宽 160 截断 + title）、
 * 「+ 新增视图」（名称 + 6 类型选择，不可用类型置灰 + 原因：board 无分组字段 / timeline·feed 无日期字段）、
 * 「更多」溢出菜单；双击重命名、右键/菜单：重命名 / 复制 / 删除（Item 154：所有视图含默认均可删，
 * 仅剩 1 个时 `viewDeleteGuard` 禁用删除项并显示可见文案「至少保留 1 个视图」）；
 * roving tabindex：←/→ 移动焦点，Enter/Space 选中；切换写 `shiguang_view_<urn>`（父级负责）。
 */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  CalendarRange,
  Copy,
  Kanban,
  LayoutGrid,
  List,
  MoreVertical,
  Network,
  Pencil,
  Plus,
  Rss,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { DataViewType, ViewConfig } from '../../utils/viewConfig';
import { V3_VIEW } from '../../design/v3Tokens';
import { clampPopoverLeft } from '../shared/popoverPosition';
import {
  BUILTIN_VIEW_TYPES,
  VIEW_TYPE_DESCRIPTIONS,
  VIEW_TYPE_LABELS,
  VIEW_DELETE_GUARD_MESSAGE,
  viewDeleteGuard,
  viewTypeAvailability,
} from './dataViewModel';
import type { ExtraDataView, ObjectViewSchema } from './types';

export interface DataViewTabsProps<T extends ShiguangObject> {
  schema: ObjectViewSchema<T>;
  views: ViewConfig[];
  /** 对象专属视图例外（如灵感图谱 `graph`）：只读标签，不可重命名 / 复制 / 删除。 */
  extraViews?: ReadonlyArray<Pick<ExtraDataView<T>, 'id' | 'label' | 'icon'>>;
  activeViewId: string;
  onSelect: (id: string) => void;
  onCreate: (input: { name: string; type: DataViewType }) => ViewConfig;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => ViewConfig | null;
  onDelete: (id: string) => void;
}

export const VIEW_TYPE_ICONS: Record<DataViewType, typeof Table2> = {
  table: Table2,
  board: Kanban,
  gallery: LayoutGrid,
  list: List,
  feed: Rss,
  timeline: CalendarRange,
};

interface TabMenuState {
  viewId: string;
  x: number;
  y: number;
}

export function DataViewTabs<T extends ShiguangObject>({
  schema,
  views,
  extraViews,
  activeViewId,
  onSelect,
  onCreate,
  onRename,
  onDuplicate,
  onDelete,
}: DataViewTabsProps<T>) {
  const extraList = extraViews ?? [];
  const navEntries = [
    ...views.map((view) => ({ id: view.id })),
    ...extraList.map((extra) => ({ id: extra.id })),
  ];
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 0 : window.innerWidth
  );
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const [createOpen, setCreateOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [menu, setMenu] = useState<TabMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<DataViewType>('table');

  /** 标签条渐隐指示（P2-4）：横向可滚时左右缘显示渐隐，不做隐形裁切。 */
  const updateScrollEdges = () => {
    const el = scrollRef.current;
    if (!el) {
      setScrollEdges((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const left = el.scrollLeft > 2;
    const right = el.scrollWidth - el.clientWidth - el.scrollLeft > 2;
    setScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  };

  useEffect(() => {
    const onResize = () => {
      setViewportWidth(window.innerWidth);
      updateScrollEdges();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 视图数量变化 / 当前视图切换：重算渐隐，并把激活标签滚入可视区（键盘/更多菜单切换也可见）。
  useEffect(() => {
    const el = scrollRef.current;
    const active = tabRefs.current.get(activeViewId);
    if (el && active) {
      const er = active.getBoundingClientRect();
      const sr = el.getBoundingClientRect();
      if (er.left < sr.left) el.scrollLeft -= sr.left - er.left + 8;
      else if (er.right > sr.right) el.scrollLeft += er.right - sr.right + 8;
    }
    updateScrollEdges();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeViewId, views.length, extraList.length]);

  useEffect(() => {
    updateScrollEdges();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewportWidth]);

  /**
   * 绝对定位弹层左边界 clamp 到内容区（Item 143 · R31 P2-4）：
   * 优先贴内容区右缘（tabs-wrap 右缘），宽度不足时回退到内容区左缘，绝不压到左侧导航轨。
   */
  const panelStyle = (panelWidth: number): CSSProperties => {
    const rect = rootRef.current?.getBoundingClientRect();
    const vw = viewportWidth || (typeof window === 'undefined' ? 0 : window.innerWidth);
    if (!rect || vw <= 0) return { right: 0 };
    const minLeft = rect.left;
    const width = Math.min(panelWidth, Math.max(160, vw - minLeft - 8));
    const left = clampPopoverLeft({
      left: rect.right - width,
      panelWidth: width,
      viewportWidth: vw,
      viewportPadding: 8,
      minLeft,
    });
    return { left: Math.max(0, Math.round(left - rect.left)), right: 'auto', width };
  };

  useEffect(() => {
    if (!createOpen && !moreOpen && !menu) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(event.target as Node)) {
        setCreateOpen(false);
        setMoreOpen(false);
        setMenu(null);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCreateOpen(false);
        setMoreOpen(false);
        setMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [createOpen, moreOpen, menu]);

  const openMenuAt = (viewId: string, x: number, y: number) => {
    const rect = rootRef.current?.getBoundingClientRect();
    const contentLeft = rect ? rect.left : 8;
    const clampedX =
      typeof window !== 'undefined'
        ? clampPopoverLeft({
            left: x,
            panelWidth: 160,
            viewportWidth: window.innerWidth,
            viewportPadding: 8,
            minLeft: contentLeft,
          })
        : x;
    setMoreOpen(false);
    setCreateOpen(false);
    setMenu({ viewId, x: clampedX, y });
  };

  const startRename = (view: ViewConfig) => {
    setMenu(null);
    setRenamingId(view.id);
    setRenameDraft(view.name);
  };

  const commitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed) onRename(id, trimmed);
    setRenamingId(null);
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const key = event.key;
    if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End') {
      event.preventDefault();
      let nextIndex = index;
      if (key === 'ArrowLeft') nextIndex = Math.max(0, index - 1);
      if (key === 'ArrowRight') nextIndex = Math.min(navEntries.length - 1, index + 1);
      if (key === 'Home') nextIndex = 0;
      if (key === 'End') nextIndex = navEntries.length - 1;
      const next = navEntries[nextIndex];
      if (next) {
        tabRefs.current.get(next.id)?.focus();
        onSelect(next.id);
      }
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      const entry = navEntries[index];
      if (entry) onSelect(entry.id);
    }
  };

  const submitCreate = () => {
    const availability = viewTypeAvailability(schema, newType);
    if (!availability.available) return;
    const name = (newName.trim() || VIEW_TYPE_LABELS[newType]).slice(0, 16);
    const created = onCreate({ name, type: newType });
    onSelect(created.id);
    setNewName('');
    setNewType('table');
    setCreateOpen(false);
  };

  const menuView = menu ? views.find((v) => v.id === menu.viewId) ?? null : null;
  // Item 154（dataViewModel §24.3.1 / §24.4）：所有视图（含默认）可删除，仅看数量；
  // 仅剩 1 个时禁用删除项并显示可见文案（不再按 id 前缀「内置视图不可删除」）。
  const deleteGuard = menuView
    ? viewDeleteGuard(views, menuView.id)
    : { allowed: false, message: VIEW_DELETE_GUARD_MESSAGE };

  return (
    <div ref={rootRef} data-dataview-tabs-wrap className="relative shrink-0">
      <div
        data-dataview-tabs
        role="tablist"
        aria-label={`${schema.label}视图`}
        style={{ minHeight: V3_VIEW.tabHeight }}
        className="flex items-end gap-1 border-b border-line"
      >
        <div className="relative flex min-w-0 flex-1 items-end">
        <div
          ref={scrollRef}
          data-dataview-tabs-scroll
          onScroll={updateScrollEdges}
          className="no-scrollbar flex min-w-0 flex-1 items-end gap-1 overflow-x-auto"
        >
          {views.map((view, index) => {
            const Icon = VIEW_TYPE_ICONS[view.type] ?? Table2;
            const active = view.id === activeViewId;
            if (renamingId === view.id) {
              return (
                <input
                  key={view.id}
                  data-dataview-tab-rename
                  autoFocus
                  value={renameDraft}
                  maxLength={16}
                  aria-label="重命名视图"
                  onChange={(event) => setRenameDraft(event.target.value)}
                  onBlur={() => commitRename(view.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      commitRename(view.id);
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      setRenamingId(null);
                    }
                  }}
                  className="h-8 w-32 shrink-0 rounded-md border border-line bg-surface px-2 text-body text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
                />
              );
            }
            return (
              <div key={view.id} className="group relative flex shrink-0 items-center">
                <button
                  type="button"
                  role="tab"
                  ref={(el) => {
                    if (el) tabRefs.current.set(view.id, el);
                    else tabRefs.current.delete(view.id);
                  }}
                  data-dataview-tab={view.id}
                  data-view-type={view.type}
                  data-active={active ? 'true' : undefined}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  title={view.name}
                  onClick={() => onSelect(view.id)}
                  onDoubleClick={() => startRename(view)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    openMenuAt(view.id, event.clientX, event.clientY);
                  }}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  style={{ minHeight: 32, minWidth: 64, maxWidth: V3_VIEW.tabMaxWidth }}
                  className={`inline-flex min-w-0 items-center gap-1.5 rounded-t-md border-b-2 px-2 pb-1.5 pt-1.5 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    active
                      ? 'border-accent-solid bg-surface-2 text-ink'
                      : 'border-transparent text-ink-muted hover:bg-surface-3 hover:text-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{view.name}</span>
                </button>
                <button
                  type="button"
                  data-dataview-tab-more={view.id}
                  aria-label={`「${view.name}」视图操作`}
                  onClick={(event) => {
                    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                    openMenuAt(view.id, rect.left, rect.bottom + 4);
                  }}
                  className={`ml-0.5 inline-flex h-6 w-5 shrink-0 items-center justify-center rounded text-ink-muted transition-opacity hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                  }`}
                >
                  <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })}
          {extraList.map((extra, extraIndex) => {
            const Icon = extra.icon ?? Network;
            const active = extra.id === activeViewId;
            return (
              <div key={extra.id} className="relative flex shrink-0 items-center">
                <button
                  type="button"
                  role="tab"
                  ref={(el) => {
                    if (el) tabRefs.current.set(extra.id, el);
                    else tabRefs.current.delete(extra.id);
                  }}
                  data-dataview-tab={extra.id}
                  data-view-type={extra.id}
                  data-extra-view="true"
                  data-active={active ? 'true' : undefined}
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  title={extra.label}
                  onClick={() => onSelect(extra.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, views.length + extraIndex)}
                  style={{ minHeight: 32, minWidth: 64, maxWidth: V3_VIEW.tabMaxWidth }}
                  className={`inline-flex min-w-0 items-center gap-1.5 rounded-t-md border-b-2 px-2 pb-1.5 pt-1.5 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    active
                      ? 'border-accent-solid bg-surface-2 text-ink'
                      : 'border-transparent text-ink-muted hover:bg-surface-3 hover:text-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{extra.label}</span>
                </button>
              </div>
            );
          })}
        </div>
          {scrollEdges.left ? (
            <div
              data-dataview-tabs-fade="left"
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[var(--sg-canvas)] to-transparent"
            />
          ) : null}
          {scrollEdges.right ? (
            <div
              data-dataview-tabs-fade="right"
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[var(--sg-canvas)] to-transparent"
            />
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1 pb-1">
          <button
            type="button"
            data-dataview-tab-add
            aria-expanded={createOpen}
            onClick={() => {
              setMoreOpen(false);
              setMenu(null);
              setCreateOpen((open) => !open);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-label font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            新增视图
          </button>
          <button
            type="button"
            data-dataview-tabs-more
            aria-label="全部视图"
            aria-expanded={moreOpen}
            onClick={() => {
              setCreateOpen(false);
              setMenu(null);
              setMoreOpen((open) => !open);
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 全部视图（溢出菜单，修 P2-4） */}
      {moreOpen ? (
        <div
          data-dataview-views-menu
          style={panelStyle(192)}
          className="absolute top-full z-40 mt-1 w-48 max-h-[80vh] overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-[var(--sg-shadow-popover)]"
        >
          {views.map((view) => {
            const Icon = VIEW_TYPE_ICONS[view.type] ?? Table2;
            const active = view.id === activeViewId;
            return (
              <button
                key={view.id}
                type="button"
                data-views-menu-item={view.id}
                onClick={() => {
                  onSelect(view.id);
                  setMoreOpen(false);
                }}
                className={`flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  active ? 'bg-surface-2 text-ink' : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{view.name}</span>
                {active ? <span className="text-tag text-ink-muted">当前</span> : null}
              </button>
            );
          })}
          {extraList.map((extra) => {
            const Icon = extra.icon ?? Network;
            const active = extra.id === activeViewId;
            return (
              <button
                key={extra.id}
                type="button"
                data-views-menu-item={extra.id}
                onClick={() => {
                  onSelect(extra.id);
                  setMoreOpen(false);
                }}
                className={`flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-left text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  active ? 'bg-surface-2 text-ink' : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{extra.label}</span>
                {active ? <span className="text-tag text-ink-muted">当前</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* 标签右键 / 更多菜单 */}
      {menu && menuView ? (
        <div
          data-dataview-tab-menu
          role="menu"
          style={{ left: menu.x, top: menu.y }}
          className="fixed z-50 w-40 rounded-lg border border-line bg-surface p-1 shadow-[var(--sg-shadow-popover)]"
        >
          <button
            type="button"
            role="menuitem"
            data-tab-action="rename"
            onClick={() => startRename(menuView)}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-body text-ink-secondary hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            重命名
          </button>
          <button
            type="button"
            role="menuitem"
            data-tab-action="duplicate"
            onClick={() => {
              const copy = onDuplicate(menuView.id);
              setMenu(null);
              if (copy) onSelect(copy.id);
            }}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-body text-ink-secondary hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            复制
          </button>
          <button
            type="button"
            role="menuitem"
            data-tab-action="delete"
            disabled={!deleteGuard.allowed}
            title={
              deleteGuard.allowed
                ? `删除「${menuView.name}」`
                : deleteGuard.message ?? VIEW_DELETE_GUARD_MESSAGE
            }
            onClick={() => {
              if (!deleteGuard.allowed) return;
              onDelete(menuView.id);
              setMenu(null);
            }}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-body text-status-danger hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            删除
          </button>
          {!deleteGuard.allowed && deleteGuard.message ? (
            <p
              data-tab-delete-hint
              className="px-2 pb-1 pt-0.5 text-meta text-ink-muted"
            >
              {deleteGuard.message}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* 新增视图面板 */}
      {createOpen ? (
        <div
          data-dataview-create-panel
          style={panelStyle(300)}
          className="absolute top-full z-40 mt-1 max-h-[80vh] max-w-[calc(100vw-16px)] overflow-y-auto rounded-lg border border-line bg-surface p-3 shadow-[var(--sg-shadow-popover)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-body font-medium text-ink">新增视图</span>
            <button
              type="button"
              aria-label="关闭新增视图"
              onClick={() => setCreateOpen(false)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <input
            data-create-view-name
            value={newName}
            maxLength={16}
            onChange={(event) => setNewName(event.target.value)}
            placeholder={`视图名称（默认「${VIEW_TYPE_LABELS[newType]}」）`}
            aria-label="视图名称"
            className="mb-2 h-[34px] w-full rounded-md border border-line bg-surface px-2 text-body text-ink placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          />
          <div className="flex flex-col gap-0.5" role="radiogroup" aria-label="视图类型">
            {BUILTIN_VIEW_TYPES.map((type) => {
              const Icon = VIEW_TYPE_ICONS[type] ?? Table2;
              const availability = viewTypeAvailability(schema, type);
              const selected = newType === type;
              return (
                <button
                  key={type}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-disabled={!availability.available || undefined}
                  data-create-view-type={type}
                  disabled={!availability.available}
                  title={availability.available ? VIEW_TYPE_DESCRIPTIONS[type] : availability.reason}
                  onClick={() => setNewType(type)}
                  className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                    selected ? 'bg-surface-2' : 'hover:bg-surface-muted'
                  } ${availability.available ? '' : 'cursor-not-allowed opacity-40'}`}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-secondary" aria-hidden="true" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-body font-medium text-ink">
                      {VIEW_TYPE_LABELS[type]}
                      {!availability.available && availability.reason ? (
                        <span className="ml-1 text-meta font-normal text-ink-muted">（{availability.reason}）</span>
                      ) : null}
                    </span>
                    <span className="text-meta text-ink-muted">{VIEW_TYPE_DESCRIPTIONS[type]}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            data-create-view-submit
            onClick={submitCreate}
            disabled={!viewTypeAvailability(schema, newType).available}
            className="mt-2 inline-flex h-[34px] w-full items-center justify-center rounded-md bg-accent-solid text-body font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            创建视图
          </button>
        </div>
      ) : null}
    </div>
  );
}
