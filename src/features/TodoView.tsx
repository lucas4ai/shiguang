import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarDays,
  Check,
  CheckSquare,
  Flag,
  LayoutGrid,
  List as ListIcon,
  ListTodo,
  Plus,
  X,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import { ObjectCard } from '../components/ObjectCard';
import {
  CountLine,
  EmptyState,
  HeaderStrip,
  ObjectPageHeader,
  SearchInput,
  SectionGroup,
  SortSelect,
  StatusBadge,
  ViewSwitcher,
} from '../components/shared';
import { filterByQuery } from '../components/shared/SearchInput';
import { UnderlineTabBar } from '../components/UnderlineTabBar';
import {
  MOTION,
  getObjectViewStorageKey,
  useObjectView,
  type ObjectViewOption,
} from '../design';
import { TodoRow } from '../components/todo/TodoRow';
import { TodoCalendar } from '../components/todo/TodoCalendar';
// Side-effect import: registers the todo scope handlers at module load so
// they also cover todo detail pages (where the list view is not mounted).
import './todo/scopeHandler';
import {
  BOARD_COLUMNS,
  buildTodoGroups,
  matchesTodoFilter,
  sortTodos,
  subtaskSummaryOf,
  todoStatusOf,
  type TodoSortKey,
  type TodoStatusFilter,
} from './todo/todoUtils';
import { TYPE_SCALE } from '../utils/typography';
import { formatLocalIsoString } from '../utils/format';
import {
  PRIORITY_OPTIONS,
  buildDuePresetISO,
  buildNextMondayISO,
  formatQuickDueLabel,
  type TodoPriority,
} from '../utils/todoViewHelpers';

type TodoViewMode = 'list' | 'board' | 'calendar';
type OpenPopover = 'priority' | 'due' | null;

const PRIORITY_FLAG_CLASS: Record<TodoPriority, string> = {
  urgent: 'text-rose-600 dark:text-rose-400',
  high: 'text-amber-600 dark:text-amber-400',
  normal: 'text-ink-muted',
  low: 'text-sky-600 dark:text-sky-400',
};

function toDateInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface TodoViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  onDeleteTodo?: (obj: ShiguangObject) => void | Promise<void>;
  onCreate: () => void;
  onCreateQuickTodo: (title: string, priority?: string, dueAt?: string | null) => void | Promise<void>;
  onGoCapture: () => void;
}

const VIEWS: readonly ObjectViewOption<TodoViewMode>[] = [
  { id: 'list', label: '列表', icon: ListIcon },
  { id: 'board', label: '看板', icon: LayoutGrid },
  { id: 'calendar', label: '日历', icon: CalendarDays },
];

const TODO_SORT_OPTIONS: ReadonlyArray<{ value: TodoSortKey; label: string }> = [
  { value: 'priority', label: '按优先级' },
  { value: 'due', label: '按截止时间' },
  { value: 'updated', label: '按最近更新' },
];

const EMPTY_COPY: Record<TodoStatusFilter, { title: string; hint: string }> = {
  all: { title: '还没有待办', hint: '在上方输入框快速添加，或去「记录」捕捉一件事，让 AI 帮你拆解。' },
  active: { title: '没有未完成的待办', hint: '所有待办都已处理完毕，享受片刻清闲。' },
  in_progress: { title: '没有进行中的待办', hint: '从「未完成」里挑一条开始做吧。' },
  done: { title: '还没有已完成的待办', hint: '完成一条待办后，它会带着完成时间出现在这里。' },
  cancelled: { title: '没有已取消的待办', hint: '取消的待办会保留记录，方便之后重新打开。' },
};

/** One-time migration: old `shiguang_todo_view_mode` → `shiguang_view_<urn>`. */
let todoViewModeMigrated = false;
function migrateLegacyTodoViewMode(): void {
  if (todoViewModeMigrated || typeof window === 'undefined') return;
  todoViewModeMigrated = true;
  const legacy = window.localStorage.getItem('shiguang_todo_view_mode');
  if (legacy !== 'list' && legacy !== 'board' && legacy !== 'calendar') return;
  const key = getObjectViewStorageKey(SPEC_URNS.TODO);
  if (window.localStorage.getItem(key) === null) {
    window.localStorage.setItem(key, legacy);
  }
}
migrateLegacyTodoViewMode();

export function TodoView({
  objects,
  blobsById,
  onSelect,
  onSetTodoStatus,
  onToggleSubtask,
  onCreate,
  onCreateQuickTodo,
  onGoCapture,
}: TodoViewProps) {
  const [statusFilter, setStatusFilter] = useState<TodoStatusFilter>(() => {
    if (typeof window === 'undefined') return 'all';
    const saved = window.localStorage.getItem('shiguang_todo_filter');
    return saved === 'all' ||
      saved === 'active' ||
      saved === 'in_progress' ||
      saved === 'done' ||
      saved === 'cancelled'
      ? saved
      : 'all';
  });
  const [sortBy, setSortBy] = useState<TodoSortKey>(() => {
    if (typeof window === 'undefined') return 'priority';
    const saved = window.localStorage.getItem('shiguang_todo_sort');
    return saved === 'priority' || saved === 'due' || saved === 'updated' ? saved : 'priority';
  });
  const { viewId: viewMode, setViewId: setViewMode, animationKey } = useObjectView(
    SPEC_URNS.TODO,
    VIEWS
  );
  // Calendar month cursor lives here so it survives view switches (the shared
  // animationKey remounts the calendar on every switch for the enter animation).
  const [calendarCursor, setCalendarCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TodoPriority>('normal');
  const [quickDueDate, setQuickDueDate] = useState<string | null>(null);
  const [quickSaving, setQuickSaving] = useState(false);
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLFormElement>(null);

  const todos = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at),
    [objects]
  );

  const counts = useMemo(() => {
    const base = { all: todos.length, active: 0, in_progress: 0, done: 0, cancelled: 0 };
    for (const obj of todos) {
      const status = todoStatusOf(obj);
      if (status === 'open' || status === 'in_progress') base.active += 1;
      if (status === 'in_progress') base.in_progress += 1;
      if (status === 'done') base.done += 1;
      if (status === 'cancelled') base.cancelled += 1;
    }
    return base;
  }, [todos]);

  const statusTabs = useMemo(
    () => [
      { id: 'all' as const, label: '全部', count: counts.all },
      { id: 'active' as const, label: '未完成', count: counts.active },
      { id: 'in_progress' as const, label: '进行中', count: counts.in_progress },
      { id: 'done' as const, label: '已完成', count: counts.done },
      { id: 'cancelled' as const, label: '已取消', count: counts.cancelled },
    ],
    [counts]
  );

  const filtered = useMemo(
    () =>
      sortTodos(
        todos.filter((obj) => matchesTodoFilter(todoStatusOf(obj), statusFilter)),
        sortBy
      ),
    [todos, statusFilter, sortBy]
  );

  /** 页内搜索（P2-3）：只过滤本页列表，与全局检索无关。 */
  const searched = useMemo<ShiguangObject[]>(
    () =>
      [...filterByQuery(filtered, searchQuery, (obj) =>
        [
          String(obj.payload?.title ?? ''),
          ...(Array.isArray(obj.tags) ? obj.tags : []),
        ].join(' ')
      )],
    [filtered, searchQuery]
  );

  /** S1.5 摘要槽事实：今天到期（本地日期，含已逾期当天之后的判断留白）。 */
  const dueTodayCount = useMemo(() => {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const endOfDay = startOfDay + 24 * 3600 * 1000;
    return todos.filter((obj) => {
      const status = todoStatusOf(obj);
      if (status === 'done' || status === 'cancelled') return false;
      const due = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
      if (!due) return false;
      const at = new Date(due).getTime();
      return Number.isFinite(at) && at >= startOfDay && at < endOfDay;
    }).length;
  }, [todos]);

  /** S1.5 摘要槽事实：未完成且已过截止时间（只有非零才渲染）。 */
  const overdueCount = useMemo(() => {
    const now = Date.now();
    return todos.filter((obj) => {
      const status = todoStatusOf(obj);
      if (status === 'done' || status === 'cancelled') return false;
      const due = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
      if (!due) return false;
      const at = new Date(due).getTime();
      return Number.isFinite(at) && at < now;
    }).length;
  }, [todos]);

  const boardColumns = useMemo(() => {
    const allowed = new Set<TodoStatus>(
      BOARD_COLUMNS.map((col) => col.status).filter((status) =>
        matchesTodoFilter(status, statusFilter)
      )
    );
    return BOARD_COLUMNS.filter((col) => allowed.has(col.status)).map((col) => ({
      ...col,
      items: searched.filter((obj) => todoStatusOf(obj) === col.status),
    }));
  }, [searched, statusFilter]);

  const emptyCopy = EMPTY_COPY[statusFilter];
  const grouped = statusFilter === 'all' || statusFilter === 'active';
  // Remount key so filter / sort changes replay the row stagger animation
  // (view switches are handled by the shared animationKey enter animation).
  const transitionKey = `${statusFilter}-${sortBy}`;

  useEffect(() => {
    window.localStorage.setItem('shiguang_todo_filter', statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    window.localStorage.setItem('shiguang_todo_sort', sortBy);
  }, [sortBy]);

  // Close quick-add popovers on outside click or Escape
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (composerRef.current && !composerRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openPopover]);

  const handleStatusChange = (id: TodoStatusFilter) => {
    if (id === statusFilter) return;
    setStatusFilter(id);
  };

  const handleSortChange = (next: TodoSortKey) => {
    if (next === sortBy) return;
    setSortBy(next);
  };

  const handleCustomDateChange = (value: string) => {
    if (!value) {
      setQuickDueDate(null);
      setOpenPopover(null);
      return;
    }
    const [y, m, d] = value.split('-').map(Number);
    if (!y || !m || !d) return;
    const target = new Date(y, m - 1, d, 18, 0, 0, 0);
    setQuickDueDate(formatLocalIsoString(target));
    setOpenPopover(null);
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickSaving) return;
    setQuickSaving(true);
    setOpenPopover(null);
    try {
      await onCreateQuickTodo(title, quickPriority, quickDueDate);
      setQuickTitle('');
      if (!matchesTodoFilter('open', statusFilter)) handleStatusChange('all');
    } finally {
      setQuickSaving(false);
    }
  };

  const emptyActions = (
    <>
      <button
        type="button"
        onClick={onCreate}
        className="text-xs font-medium text-accent hover:underline"
      >
        新建待办
      </button>
      <button
        type="button"
        onClick={onGoCapture}
        className="text-xs text-ink-muted hover:text-ink hover:underline"
      >
        去记录
      </button>
    </>
  );

  const renderList = () => {
    if (searched.length === 0) {
      return (
        <EmptyState
          icon={ListTodo}
          title={emptyCopy.title}
          description={emptyCopy.hint}
          action={emptyActions}
        />
      );
    }

    const staggerFor = (index: number) => (index < 9 ? index : undefined);

    if (grouped) {
      const groups = buildTodoGroups(searched, new Date());
      let flatIndex = 0;
      return (
        <div
          key={transitionKey}
          className="rounded-lg border border-line bg-surface px-3 py-2 space-y-1 overflow-hidden"
        >
          {groups.map((group) => {
            const startIndex = flatIndex;
            flatIndex += group.items.length;
            return (
              <SectionGroup
                key={group.key}
                title={group.label}
                count={group.items.length}
                open={!collapsedGroups[group.key]}
                onOpenChange={(open) =>
                  setCollapsedGroups((prev) => ({ ...prev, [group.key]: !open }))
                }
                bodyClassName="pb-1.5"
              >
                <div className="space-y-0.5">
                  {group.items.map((obj, idx) => (
                    <TodoRow
                      key={obj.object_id}
                      obj={obj}
                      onSelect={onSelect}
                      onSetTodoStatus={onSetTodoStatus}
                      staggerIndex={staggerFor(startIndex + idx)}
                    />
                  ))}
                </div>
              </SectionGroup>
            );
          })}
        </div>
      );
    }

    // Board / Kanban view
    return (
      <div
        key={transitionKey}
        className="rounded-lg border border-line bg-surface px-1.5 py-1.5 overflow-hidden"
      >
        {searched.map((obj, index) => (
          <TodoRow
            key={obj.object_id}
            obj={obj}
            onSelect={onSelect}
            onSetTodoStatus={onSetTodoStatus}
            staggerIndex={staggerFor(index)}
          />
        ))}
      </div>
    );
  };

  const renderBoard = () => {
    if (searched.length === 0) {
      return (
        <EmptyState
          icon={LayoutGrid}
          title={emptyCopy.title}
          description={emptyCopy.hint}
          action={emptyActions}
        />
      );
    }
    return (
      <div key={transitionKey} className="overflow-x-auto pb-2">
        <div
          className="grid gap-3 items-start"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, boardColumns.length)}, minmax(240px, 1fr))`,
          }}
        >
          {boardColumns.map((col, colIndex) => {
            const doneSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummaryOf(obj).done, 0);
            const totalSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummaryOf(obj).total, 0);
            return (
              <section
                key={col.status}
                aria-label={`${col.label}列`}
                className="rounded-lg border border-line bg-canvas/60 p-2.5 space-y-2.5 min-w-0 sg-todo-stagger"
                style={{ animationDelay: `${colIndex * 45}ms` }}
              >
                <header className="flex items-center justify-between gap-2 px-1 pt-0.5">
                  <StatusBadge specUrn={SPEC_URNS.TODO} status={col.status} />
                  <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums`}>
                    {col.items.length}
                    {totalSubtasks > 0 ? ` · 子任务 ${doneSubtasks}/${totalSubtasks}` : ''}
                  </span>
                </header>
                {col.items.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line/90 px-3 py-10 text-center text-xs text-ink-muted">
                    暂无待办
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {col.items.map((obj) => (
                      <ObjectCard
                        key={obj.object_id}
                        obj={obj}
                        blobsById={blobsById}
                        onSelect={onSelect}
                        onSetTodoStatus={onSetTodoStatus}
                        onToggleSubtask={onToggleSubtask}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    );
  };

  const renderCalendar = () => {
    if (searched.length === 0) {
      return (
        <EmptyState
          icon={CalendarDays}
          title={emptyCopy.title}
          description={emptyCopy.hint}
          action={emptyActions}
        />
      );
    }
    return (
      <div className="rounded-lg border border-line bg-surface p-3 sm:p-4">
        <TodoCalendar
          todos={searched}
          onSelect={onSelect}
          onSetTodoStatus={onSetTodoStatus}
          cursor={calendarCursor}
          onCursorChange={setCalendarCursor}
        />
      </div>
    );
  };

  const sortControl = viewMode !== 'calendar' && (
    <SortSelect
      options={TODO_SORT_OPTIONS}
      value={sortBy}
      onChange={handleSortChange}
      ariaLabel="待办排序方式"
      specUrn={SPEC_URNS.TODO}
    />
  );

  const activePriorityOption = PRIORITY_OPTIONS.find((opt) => opt.value === quickPriority);
  const quickDueLabel = formatQuickDueLabel(quickDueDate);
  const hasDraftTitle = quickTitle.trim().length > 0;

  return (
    <div className="space-y-4">
      <ObjectPageHeader
        icon={CheckSquare}
        title="待办"
        description="列表 / 看板 / 日历三视图查看待办：时间分组、优先级标记、状态快捷流转，也可在下方输入框用自然语言改期与新建。"
        actions={
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-[13px] font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            新建待办
          </button>
        }
      />

      <HeaderStrip
        name="todo"
        stats={[
          {
            label: '未完成',
            value: counts.active,
            hint: `共 ${counts.all} 条待办`,
            tone: counts.active > 0 ? 'accent' : 'default',
          },
          { label: '今天到期', value: dueTodayCount, hint: '按本地日期统计' },
          {
            label: '已逾期',
            value: overdueCount,
            hint: overdueCount > 0 ? '建议先处理' : '没有逾期',
            tone: overdueCount > 0 ? 'danger' : 'default',
          },
        ]}
      />

      <ViewSwitcher
        views={VIEWS}
        activeId={viewMode}
        onChange={setViewMode}
        ariaLabel="待办视图切换"
      />

      <UnderlineTabBar
        items={statusTabs}
        activeId={statusFilter}
        onChange={(id) => handleStatusChange(id as TodoStatusFilter)}
        ariaLabel="按状态筛选待办"
        rightSlot={
          <div className="flex items-center gap-2">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              ariaLabel="在待办中搜索"
              name="todo"
              resultAnnouncement={`待办：${searched.length} 条`}
              onClear={() => setSearchQuery('')}
            />
            {sortControl}
          </div>
        }
      />

      <CountLine
        total={counts.all}
        shown={searched.length}
        unit="条待办"
        extra={overdueCount > 0 ? <span>{overdueCount} 条已逾期</span> : undefined}
        onClearFilter={statusFilter !== 'all' ? () => handleStatusChange('all') : undefined}
        name="todo"
      />

      {viewMode === 'list' && (
        <form
          ref={composerRef}
          onSubmit={handleQuickSubmit}
          className="relative flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-line bg-surface px-4 py-2.5 transition-colors focus-within:border-accent/60"
        >
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <Plus
              className={`w-4 h-4 shrink-0 transition-colors ${
                hasDraftTitle ? 'text-accent' : 'text-ink-muted/70'
              }`}
              aria-hidden="true"
            />
            <input
              ref={quickInputRef}
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              disabled={quickSaving}
              placeholder="添加新待办，按 Enter 立即创建…"
              aria-label="快速添加待办"
              className="min-w-0 flex-1 bg-transparent text-[14.5px] leading-6 text-ink placeholder:text-ink-muted/75 focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-1.5 pt-2 sm:pt-0 border-t sm:border-t-0 border-line/60 shrink-0">
            {/* Priority Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openPopover === 'priority'}
                aria-haspopup="menu"
                aria-label={`设置优先级（当前：${activePriorityOption?.label ?? '常规'}）`}
                onClick={() => setOpenPopover((prev) => (prev === 'priority' ? null : 'priority'))}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-surface-muted ${
                  quickPriority === 'normal'
                    ? 'text-ink-muted hover:text-ink'
                    : `${PRIORITY_FLAG_CLASS[quickPriority]} font-medium`
                }`}
              >
                <Flag
                  className={`w-3.5 h-3.5 ${
                    quickPriority === 'urgent' || quickPriority === 'high' ? 'fill-current' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>
                  {quickPriority === 'normal' ? '优先级' : activePriorityOption?.shortLabel}
                </span>
              </button>

              {openPopover === 'priority' && (
                <div
                  role="menu"
                  aria-label="选择待办优先级"
                  className="sg-dropdown-enter absolute right-0 top-full z-30 mt-2 w-36 rounded-lg border border-line bg-surface p-1"
                >
                  {PRIORITY_OPTIONS.map((opt) => {
                    const selected = quickPriority === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => {
                          setQuickPriority(opt.value);
                          setOpenPopover(null);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                          selected
                            ? 'bg-accent-soft text-accent font-medium'
                            : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Flag
                            className={`w-3.5 h-3.5 ${PRIORITY_FLAG_CLASS[opt.value]} ${
                              opt.value === 'urgent' || opt.value === 'high' ? 'fill-current' : ''
                            }`}
                            aria-hidden="true"
                          />
                          {opt.label}
                        </span>
                        {selected && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Due Date Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={openPopover === 'due'}
                aria-haspopup="menu"
                aria-label={quickDueLabel ? `修改截止日期（当前：${quickDueLabel}）` : '设置截止日期'}
                onClick={() => setOpenPopover((prev) => (prev === 'due' ? null : 'due'))}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-surface-muted ${
                  quickDueLabel ? 'text-accent font-medium' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{quickDueLabel ?? '日期'}</span>
              </button>

              {openPopover === 'due' && (
                <div
                  role="menu"
                  aria-label="选择截止日期"
                  className="sg-dropdown-enter absolute right-0 top-full z-30 mt-2 w-48 rounded-lg border border-line bg-surface p-1.5 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQuickDueDate(buildDuePresetISO(0));
                      setOpenPopover(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                  >
                    <span>今天</span>
                    <span className="text-[11px] text-ink-muted">18:00</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQuickDueDate(buildDuePresetISO(1));
                      setOpenPopover(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                  >
                    <span>明天</span>
                    <span className="text-[11px] text-ink-muted">18:00</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQuickDueDate(buildNextMondayISO());
                      setOpenPopover(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                  >
                    <span>下周一</span>
                    <span className="text-[11px] text-ink-muted">
                      {formatQuickDueLabel(buildNextMondayISO())}
                    </span>
                  </button>
                  <div className="border-t border-line/70 pt-1.5 px-1.5 pb-1">
                    <label className="block text-[11px] text-ink-muted mb-1">自定义日期</label>
                    <input
                      type="date"
                      value={toDateInputValue(quickDueDate)}
                      onChange={(e) => handleCustomDateChange(e.target.value)}
                      className="w-full rounded-md border border-line bg-canvas px-2 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                    />
                  </div>
                  {quickDueDate && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setQuickDueDate(null);
                        setOpenPopover(null);
                      }}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      清除日期
                    </button>
                  )}
                </div>
              )}
            </div>

            <span className="h-4 w-px bg-line/80 mx-0.5 hidden sm:inline-block" aria-hidden="true" />

            {/* Subtle Key Hint when Empty -> Crisp Submit Button when Typing */}
            {hasDraftTitle || quickSaving ? (
              <button
                type="submit"
                disabled={quickSaving}
                className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors disabled:opacity-60"
              >
                {quickSaving ? '保存中…' : '添加'}
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center rounded border border-line/80 bg-surface-muted/60 px-1.5 py-0.5 text-[11px] font-mono text-ink-muted/75">
                Enter
              </kbd>
            )}
          </div>
        </form>
      )}

      <div key={animationKey} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewMode === 'list' && renderList()}
        {viewMode === 'board' && renderBoard()}
        {viewMode === 'calendar' && renderCalendar()}
      </div>
    </div>
  );
}
