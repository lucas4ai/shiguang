import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronRight,
  LayoutGrid,
  ListTodo,
  Plus,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import { ObjectCard } from '../components/ObjectCard';
import { SubtaskList, subtasksOfObject } from '../components/todo/SubtaskList';
import {
  CountLine,
  EmptyState,
  ListTools,
  ObjectPageHeader,
  ObjectTable,
  PriorityCell,
  SearchInput,
  SectionGroup,
  SortSelect,
  StatusCell,
  TagChips,
  ViewSwitcher,
  type ObjectTableColumn,
} from '../components/shared';
import { filterByQuery } from '../components/shared/SearchInput';
import { UnderlineTabBar } from '../components/UnderlineTabBar';
import {
  DENSITY,
  MOTION,
  getObjectViewStorageKey,
  useObjectView,
  useMobileViewport,
  type ObjectViewOption,
} from '../design';
// Side-effect import: registers the todo scope handlers at module load so
// they also cover todo detail pages (where the list view is not mounted).
import './todo/scopeHandler';
import {
  BOARD_COLUMNS,
  buildTodoGroups,
  matchesTodoFilter,
  PRIORITY_LABELS_LOCAL,
  sortTodos,
  subtaskSummaryOf,
  todoPriorityOf,
  todoStatusOf,
  type TodoSortKey,
  type TodoStatusFilter,
} from './todo/todoUtils';
import { TYPE_SCALE } from '../utils/typography';
import { formatDueMeta } from '../utils/format';

const TODO_TABLE_DONE = '✓';

type TodoViewMode = 'list' | 'board';

/**
 * 待办多列表格列（对象 UI 反馈 R4）：状态 / 优先级 / 标题 / 截止 / 提醒 / 子任务 /
 * 标签，字段横向展开。列语义与 TodoRow 元数据一致（同一份数据两种密度）。
 */
function buildTodoColumns(
  onToggle: (obj: ShiguangObject) => void,
  now: Date,
  opts: {
    expanded: Set<string>;
    onToggleExpand: (obj: ShiguangObject) => void;
    onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
    onRenameSubtask?: (obj: ShiguangObject, subtaskId: string, text: string) => void | Promise<void>;
  }
): ReadonlyArray<ObjectTableColumn> {
  return [
    {
      label: '状态',
      render: (obj) => <StatusCell specUrn={SPEC_URNS.TODO} status={todoStatusOf(obj)} />,
    },
    {
      label: '优先级',
      render: (obj) => <PriorityCell priority={todoPriorityOf(obj)} labels={PRIORITY_LABELS_LOCAL} />,
    },
    {
      label: '标题',
      render: (obj) => {
        const status = todoStatusOf(obj);
        const title = String(obj.payload?.title ?? '未命名待办');
        const closed = status === 'done' || status === 'cancelled';
        const nested = subtasksOfObject(obj);
        const hasSubtasks = nested.length > 0;
        const isExpanded = opts.expanded.has(obj.object_id);
        return (
          <span className="flex min-w-0 items-center gap-1.5">
            {hasSubtasks ? (
              <button
                type="button"
                data-todo-subtask-toggle={obj.object_id}
                aria-expanded={isExpanded}
                aria-label={`${isExpanded ? '折叠' : '展开'}子任务「${title}」`}
                title={`${isExpanded ? '折叠' : '展开'} ${nested.length} 个子任务`}
                onClick={(e) => {
                  e.stopPropagation();
                  opts.onToggleExpand(obj);
                }}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
                  aria-hidden="true"
                />
              </button>
            ) : (
              <span className="h-5 w-5 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              data-todo-table-check
              aria-label={closed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
              title={closed ? '重新打开' : '完成'}
              onClick={(e) => {
                e.stopPropagation();
                onToggle(obj);
              }}
              className={`sg-todo-check flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                status === 'done'
                  ? 'border-accent bg-accent text-white dark:text-slate-950'
                  : status === 'cancelled'
                    ? 'border-line-strong bg-surface-muted text-ink-muted'
                    : 'border-line-strong bg-surface hover:border-accent'
              }`}
            >
              {status === 'done' && (
                <span className="text-[12px] font-bold leading-none">{TODO_TABLE_DONE}</span>
              )}
            </button>
            <span
              className={`min-w-0 truncate font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
              title={title}
            >
              {title}
            </span>
          </span>
        );
      },
    },
    {
      label: '截止',
      render: (obj) => {
        const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
        if (!dueRaw) return <span className="text-ink-muted/50">—</span>;
        const meta = formatDueMeta(dueRaw, now);
        const overdue = Boolean(meta?.overdue) && !['done', 'cancelled'].includes(todoStatusOf(obj));
        return (
          <span
            className={`whitespace-nowrap tabular-nums text-[12px] ${
              overdue ? 'font-medium text-status-danger' : meta?.soon ? 'font-medium text-accent' : 'text-ink-muted'
            }`}
          >
            {meta?.text ?? dueRaw}
          </span>
        );
      },
    },
    {
      label: '子任务',
      render: (obj) => {
        const subtasks = subtaskSummaryOf(obj);
        return subtasks.total > 0 ? (
          <span className="whitespace-nowrap tabular-nums text-[12px] text-ink-secondary">
            {subtasks.done}/{subtasks.total}
          </span>
        ) : (
          <span className="text-ink-muted/50">—</span>
        );
      },
    },
    {
      label: '标签',
      render: (obj) => <TagChips tags={obj.tags ?? []} max={2} />,
    },
  ];
}

interface TodoViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  /** 子任务就地重命名（层级视图）；缺省时点击子任务文本仅切换完成态。 */
  onRenameSubtask?: (obj: ShiguangObject, subtaskId: string, text: string) => void | Promise<void>;
  onDeleteTodo?: (obj: ShiguangObject) => void | Promise<void>;
  onCreate: () => void;
  onGoCapture: () => void;
}

const VIEWS: readonly ObjectViewOption<TodoViewMode>[] = [
  { id: 'list', label: '列表', icon: ListTodo },
  { id: 'board', label: '看板', icon: LayoutGrid },
];

const TODO_SORT_OPTIONS: ReadonlyArray<{ value: TodoSortKey; label: string }> = [
  { value: 'priority', label: '按优先级' },
  { value: 'due', label: '按截止时间' },
  { value: 'updated', label: '按最近更新' },
];

const EMPTY_COPY: Record<TodoStatusFilter, { title: string; hint: string }> = {
  all: { title: '还没有待办', hint: '点「新建待办」或直接说一句话。' },
  active: { title: '没有未完成的待办', hint: '所有待办都已完成。' },
  in_progress: { title: '没有进行中的待办', hint: '从「未完成」里挑一条开始。' },
  done: { title: '还没有已完成的待办', hint: '完成后会出现在这里。' },
  cancelled: { title: '没有已取消的待办', hint: '取消后会保留在这里。' },
};

/**
 * 手机端状态过滤弹层面板：复用 ListTools 的 dialog，状态 tab 变成 44px 竖排
 * 按钮列（计数右对齐），选中态 accent。语义与 UnderlineTabBar 等价，只是布局
 * 从「独占一行」收敛进「筛选」弹层（顶栏 badge 已带唯一计数）。
 */
function MobileFilterPanel({
  statusTabs,
  activeId,
  onChange,
}: {
  statusTabs: ReadonlyArray<{ id: TodoStatusFilter; label: string; count: number }>;
  activeId: TodoStatusFilter;
  onChange: (id: TodoStatusFilter) => void;
}) {
  return (
    <div role="group" aria-label="按状态筛选待办" data-mobile-filter-panel className="flex flex-col">
      {statusTabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={active}
            disabled={tab.count === 0 && !active}
            onClick={() => onChange(tab.id)}
            className={`flex min-h-11 items-center justify-between gap-3 rounded-md px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40 ${
              active ? 'bg-accent-soft text-accent' : 'text-ink-secondary hover:bg-surface-muted hover:text-ink'
            }`}
          >
            <span>{tab.label}</span>
            <span className="tabular-nums text-[12px] opacity-80">{tab.count}</span>
          </button>
        );
      })}
    </div>
  );
}

/** One-time migration: old `shiguang_todo_view_mode` → `shiguang_view_<urn>`. */
let todoViewModeMigrated = false;
function migrateLegacyTodoViewMode(): void {
  if (todoViewModeMigrated || typeof window === 'undefined') return;
  todoViewModeMigrated = true;
  const legacyRaw = window.localStorage.getItem('shiguang_todo_view_mode');
  // 「日历」视图已抽掉（平台级日历是唯一日历入口）；旧值回退到列表。
  const legacy = legacyRaw === 'calendar' ? 'list' : legacyRaw;
  if (legacy !== 'list' && legacy !== 'board') return;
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
  onRenameSubtask,
  onCreate,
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
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedSubtasks, setExpandedSubtasks] = useState<Set<string>>(() => new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleSubtaskExpand = (obj: ShiguangObject) => {
    setExpandedSubtasks((prev) => {
      const next = new Set(prev);
      if (next.has(obj.object_id)) next.delete(obj.object_id);
      else next.add(obj.object_id);
      return next;
    });
  };
  // 手机端布局降级（双页头合并 / 过滤收敛进弹层 / CountLine 隐藏）。桌面全保留。
  const isMobile = useMobileViewport();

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

  const handleStatusChange = (id: TodoStatusFilter) => {
    if (id === statusFilter) return;
    setStatusFilter(id);
  };

  const handleSortChange = (next: TodoSortKey) => {
    if (next === sortBy) return;
    setSortBy(next);
  };

  const emptyActions = onGoCapture ? (
    <button
      type="button"
      onClick={onGoCapture}
      className="text-xs text-ink-muted hover:text-ink hover:underline"
    >
      去记录
    </button>
  ) : undefined;

  /** 手机端紧凑卡片降级（<md）：标题 + 截止 + 状态；有子任务时就地折叠展开。 */
  const mobileTodoCards = (
    <div className="space-y-1.5 md:hidden" data-todo-table-cards>
      {searched.map((obj) => {
        const status = todoStatusOf(obj);
        const title = String(obj.payload?.title ?? '未命名待办');
        const closed = status === 'done' || status === 'cancelled';
        const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
        const dueMeta = dueRaw ? formatDueMeta(dueRaw) : null;
        const overdue = Boolean(dueMeta?.overdue) && !closed;
        const nested = subtasksOfObject(obj);
        const isExpanded = expandedSubtasks.has(obj.object_id);
        return (
          <div
            key={obj.object_id}
            data-object-row={obj.object_id}
            className="rounded-lg border border-line bg-surface"
          >
            <div className="flex w-full items-center gap-1.5 px-2 py-2">
              {nested.length > 0 ? (
                <button
                  type="button"
                  data-todo-subtask-toggle={obj.object_id}
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? '折叠' : '展开'}子任务「${title}」`}
                  onClick={() => toggleSubtaskExpand(obj)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <ChevronRight
                    className={`h-3.5 w-3.5 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              ) : (
                <span className="h-6 w-6 shrink-0" aria-hidden="true" />
              )}
              <button
                type="button"
                aria-label={closed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
                onClick={(e) => {
                  e.stopPropagation();
                  void onSetTodoStatus(obj, closed ? 'open' : 'done');
                }}
                className={`sg-todo-check flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                  status === 'done'
                    ? 'border-accent bg-accent text-white dark:text-slate-950'
                    : status === 'cancelled'
                      ? 'border-line-strong bg-surface-muted text-ink-muted'
                      : 'border-line-strong bg-surface hover:border-accent'
                }`}
              >
                {status === 'done' && (
                  <span className="text-[12px] font-bold leading-none">{TODO_TABLE_DONE}</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onSelect(obj)}
                className={`min-w-0 flex-1 truncate text-left text-[13px] leading-5 font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
              >
                {title}
              </button>
              {dueMeta && (
                <span
                  className={`shrink-0 text-[12px] leading-4 tabular-nums ${overdue ? 'font-medium text-status-danger' : 'text-ink-muted'}`}
                >
                  {dueMeta.text}
                </span>
              )}
            </div>
            {nested.length > 0 && isExpanded && (
              <div className="border-t border-line/60 px-2 py-1.5">
                <SubtaskList
                  subtasks={nested}
                  onToggle={(id) => void onToggleSubtask(obj, id)}
                  onRename={
                    onRenameSubtask ? (id, text) => void onRenameSubtask(obj, id, text) : undefined
                  }
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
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

    // 对象 UI 反馈 R4：列表一律表格化（状态/优先级/标题/截止/子任务/标签多列），
    // 时间分组折叠为表格上方的安静分组条（可收起），不再用卡片行。
    const todoColumns = buildTodoColumns(
      (obj) => void onSetTodoStatus(obj, todoStatusOf(obj) === 'done' ? 'open' : 'done'),
      new Date(),
      {
        expanded: expandedSubtasks,
        onToggleExpand: toggleSubtaskExpand,
        onToggleSubtask,
        onRenameSubtask,
      }
    );
    const expandedRowProps = {
      isExpanded: (obj: ShiguangObject) => expandedSubtasks.has(obj.object_id),
      renderExpanded: (obj: ShiguangObject) => (
        <div className="pl-6">
          <SubtaskList
            subtasks={subtasksOfObject(obj)}
            onToggle={(id) => void onToggleSubtask(obj, id)}
            onRename={onRenameSubtask ? (id, text) => void onRenameSubtask(obj, id, text) : undefined}
          />
        </div>
      ),
    };

    if (grouped) {
      const groups = buildTodoGroups(searched, new Date());
      return (
        <div key={transitionKey} className="space-y-2">
          {mobileTodoCards}
          {groups.map((group) =>
            group.items.length === 0 ? null : (
              <SectionGroup
                key={group.key}
                title={group.label}
                count={group.items.length}
                open={!collapsedGroups[group.key]}
                onOpenChange={(open) =>
                  setCollapsedGroups((prev) => ({ ...prev, [group.key]: !open }))
                }
                bodyClassName="pb-1"
              >
                <ObjectTable
                  name={`todo-${group.key}`}
                  columns={todoColumns}
                  rows={group.items}
                  rowKey={(obj) => obj.object_id}
                  onRowOpen={onSelect}
                  {...expandedRowProps}
                />
              </SectionGroup>
            )
          )}
        </div>
      );
    }

    return (
      <div key={transitionKey} className="space-y-2">
        {mobileTodoCards}
        <ObjectTable
          name="todo-filtered"
          columns={todoColumns}
          rows={searched}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
          {...expandedRowProps}
        />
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
      <div key={transitionKey} data-board-scroll className="overflow-x-auto pb-2">
        <div
          className="grid gap-2.5 items-start"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, boardColumns.length)}, minmax(210px, 1fr))`,
          }}
        >
          {boardColumns.map((col, colIndex) => {
            const doneSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummaryOf(obj).done, 0);
            const totalSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummaryOf(obj).total, 0);
            return (
              <section
                key={col.status}
                aria-label={`${col.label}列`}
                className="rounded-lg border border-line bg-canvas/60 p-2 space-y-2 min-w-0 sg-todo-stagger"
                style={{ animationDelay: `${colIndex * 45}ms` }}
              >
                <header className="flex items-center justify-between gap-2 px-1 pt-0.5">
                  <StatusCell specUrn={SPEC_URNS.TODO} status={col.status} />
                  <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums`}>
                    {col.items.length}
                    {totalSubtasks > 0 ? ` · 子任务 ${doneSubtasks}/${totalSubtasks}` : ''}
                  </span>
                </header>
                {col.items.length === 0 ? (
                  <div className="rounded-md border border-dashed border-line/80 px-2 py-5 text-center text-[12px] text-ink-muted">
                    暂无
                  </div>
                ) : (
                  <div className="space-y-2">
                    {col.items.map((obj) => (
                      <ObjectCard
                        key={obj.object_id}
                        obj={obj}
                        blobsById={blobsById}
                        onSelect={onSelect}
                        onSetTodoStatus={onSetTodoStatus}
                        onToggleSubtask={onToggleSubtask}
                        onRenameSubtask={onRenameSubtask}
                        compactBoard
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

  const sortControl = (
    <SortSelect
      options={TODO_SORT_OPTIONS}
      value={sortBy}
      onChange={handleSortChange}
      ariaLabel="待办排序方式"
      specUrn={SPEC_URNS.TODO}
    />
  );

  /** 搜索/排序/状态过滤三件套：桌面在过滤行右端，手机全部收进页头「筛选」弹层。 */
  const renderListTools = (withFilterPanel: boolean, withSort = true) => (
    <ListTools
      name="todo"
      search={
        <SearchInput
          value={searchQuery}
          onChange={setSearchQuery}
          ariaLabel="在待办中搜索"
          name="todo"
          resultAnnouncement={`待办：${searched.length} 条`}
          onClear={() => setSearchQuery('')}
        />
      }
      sort={withSort ? sortControl || undefined : undefined}
      extra={withFilterPanel ? (
        <MobileFilterPanel
          statusTabs={statusTabs}
          activeId={statusFilter}
          onChange={handleStatusChange}
        />
      ) : undefined}
    />
  );

  return (
    <div className={DENSITY.sectionGap}>
      {/* 双页头合并：手机端页头降级为单工具条（视图切换 + 筛选 + 周/月 + 新建），
          「待办」大标题与计数只在 App 顶栏出现一次；桌面保持完整页头。 */}
      <ObjectPageHeader
        icon={CheckSquare}
        title="待办"
        descriptionTitle="列表 / 看板双视图查看待办：时间分组、优先级标记、状态快捷流转，也可在下方输入框用自然语言改期与新建。平台级日历在左侧「日历」入口统一查看。"
        mobileToolbar={isMobile}
        views={
          <ViewSwitcher
            views={VIEWS}
            activeId={viewMode}
            onChange={setViewMode}
            ariaLabel="待办视图切换"
            inline
          />
        }
        actions={
          <>
            {isMobile && renderListTools(true)}
            <button
              type="button"
              onClick={onCreate}
              aria-label="新建待办"
              title="新建待办"
              className={DENSITY.button.primary}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建待办</span>
            </button>
          </>
        }
      />

      {/* 状态过滤行：手机端不再独占一行（过滤收进上面的弹层，计数在顶栏 badge），
          桌面保持 tab 行 + 搜索/排序。 */}
      {!isMobile && (
        <UnderlineTabBar
          items={statusTabs}
          activeId={statusFilter}
          onChange={(id) => handleStatusChange(id as TodoStatusFilter)}
          ariaLabel="按状态筛选待办"
          data-role="filter"
          rightSlot={renderListTools(false)}
        />
      )}

      <CountLine
        total={counts.all}
        shown={searched.length}
        unit="条待办"
        extra={
          dueTodayCount > 0 || overdueCount > 0 ? (
            <span>
              {dueTodayCount > 0 ? `今天到期 ${dueTodayCount}` : ''}
              {dueTodayCount > 0 && overdueCount > 0 ? ' · ' : ''}
              {overdueCount > 0 ? `已逾期 ${overdueCount}` : ''}
            </span>
          ) : undefined
        }
        onClearFilter={statusFilter !== 'all' ? () => handleStatusChange('all') : undefined}
        name="todo"
        mobile={isMobile}
      />

      <div key={animationKey} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewMode === 'list' && renderList()}
        {viewMode === 'board' && renderBoard()}
      </div>
    </div>
  );
}
