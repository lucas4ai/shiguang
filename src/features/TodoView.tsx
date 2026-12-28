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
  EmptyState,
  ListTools,
  ObjectCheckbox,
  ObjectPageShell,
  objectCountText,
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
import { useObjectFilters } from '../components/shared/useObjectFilters';
import { filterByQuery } from '../components/shared/SearchInput';
import {
  DENSITY,
  MOTION,
  useObjectView,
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
      key: 'status',
      label: '状态',
      render: (obj) => <StatusCell specUrn={SPEC_URNS.TODO} status={todoStatusOf(obj)} />,
    },
    {
      key: 'priority',
      label: '优先级',
      render: (obj) => <PriorityCell priority={todoPriorityOf(obj)} labels={PRIORITY_LABELS_LOCAL} />,
    },
    {
      key: 'title',
      label: '标题',
      cellTitle: (obj) => String(obj.payload?.title ?? '未命名待办'),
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
            <ObjectCheckbox
              checked={status === 'done'}
              ariaLabel={closed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
              onChange={() => onToggle(obj)}
              className={status === 'cancelled' ? 'opacity-60' : ''}
            />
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
      key: 'due',
      label: '截止',
      render: (obj) => {
        const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
        if (!dueRaw) return <span className="text-ink-muted/50">—</span>;
        const meta = formatDueMeta(dueRaw, now);
        const overdue = Boolean(meta?.overdue) && !['done', 'cancelled'].includes(todoStatusOf(obj));
        return (
          <span
            className={`whitespace-nowrap tabular-nums text-meta ${
              overdue ? 'font-medium text-status-danger' : meta?.soon ? 'font-medium text-accent' : 'text-ink-muted'
            }`}
          >
            {meta?.text ?? dueRaw}
          </span>
        );
      },
    },
    {
      key: 'subtasks',
      label: '子任务',
      render: (obj) => {
        const subtasks = subtaskSummaryOf(obj);
        return subtasks.total > 0 ? (
          <span className="whitespace-nowrap tabular-nums text-meta text-ink-secondary">
            {subtasks.done}/{subtasks.total}
          </span>
        ) : (
          <span className="text-ink-muted/50">—</span>
        );
      },
    },
    {
      key: 'tags',
      label: '标签',
      secondary: true,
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
  { id: 'list', label: '表格', icon: ListTodo },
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

  const filter = useObjectFilters(SPEC_URNS.TODO, [
    { key: 'status', label: '状态', options: [
      { value: 'active', label: '未完成' },
      { value: 'in_progress', label: '进行中' },
      { value: 'done', label: '已完成' },
      { value: 'cancelled', label: '已取消' },
    ] },
    { key: 'priority', label: '优先级', options: [
      { value: 'urgent', label: '紧急' },
      { value: 'high', label: '高' },
      { value: 'normal', label: '常规' },
      { value: 'low', label: '低' },
    ] },
    { key: 'tags', label: '标签', options: Array.from(new Set(todos.flatMap((o) => o.tags ?? []))).map((v) => ({ value: v, label: v })) },
  ]);
  const statusFilter = (filter.values.status ?? 'all') as TodoStatusFilter;

  const filtered = useMemo(
    () =>
      sortTodos(
        todos.filter((obj) =>
          filter.matches(obj, (o, key) => {
            if (key === 'status') {
              const status = todoStatusOf(o);
              if (statusFilter === 'active') {
                return status === 'open' || status === 'in_progress' ? 'active' : status;
              }
              return status;
            }
            return key === 'priority' ? todoPriorityOf(o) : (o.tags ?? []).join(',');
          })
        ),
        sortBy
      ),
    [todos, statusFilter, sortBy, filter.matches]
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

  const boardColumns = useMemo(() => {
    const allowed = new Set(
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
    window.localStorage.setItem('shiguang_todo_sort', sortBy);
  }, [sortBy]);

  const handleSortChange = (next: TodoSortKey) => {
    if (next === sortBy) return;
    setSortBy(next);
  };

  const emptyActions = onGoCapture ? (
    <button
      type="button"
      onClick={onGoCapture}
      className="text-meta text-ink-muted hover:text-ink hover:underline"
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
            className="rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]"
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
              <ObjectCheckbox
                checked={status === 'done'}
                ariaLabel={closed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
                onChange={() => void onSetTodoStatus(obj, status === 'done' ? 'open' : 'done')}
                className={status === 'cancelled' ? 'opacity-60' : ''}
              />
              <button
                type="button"
                onClick={() => onSelect(obj)}
                className={`min-w-0 flex-1 truncate text-left text-body leading-5 font-medium ${closed ? 'text-ink-muted line-through' : 'text-ink'}`}
              >
                {title}
              </button>
              {dueMeta && (
                <span
                  className={`shrink-0 text-meta leading-4 tabular-nums ${overdue ? 'font-medium text-status-danger' : 'text-ink-muted'}`}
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
      const firstGroupKey = groups.find((g) => g.items.length > 0)?.key;
      return (
        <div key={transitionKey} className="space-y-2">
          {mobileTodoCards}
          <div className="hidden md:block space-y-2">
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
                  configStorageKey="shiguang_columns_todo"
                  configurable={group.key === firstGroupKey}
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
        </div>
      );
    }

    return (
      <div key={transitionKey} className="space-y-2">
        {mobileTodoCards}
        <ObjectTable
          name="todo-filtered"
          configStorageKey="shiguang_columns_todo"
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
                  <div className="rounded-md border border-dashed border-line/80 px-2 py-5 text-center text-meta text-ink-muted">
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

  return (
    <ObjectPageShell
      icon={CheckSquare}
      label="待办"
      count={objectCountText(searched.length, counts.all)}
      views={
        <ViewSwitcher
          views={VIEWS}
          activeId={viewMode}
          onChange={setViewMode}
          ariaLabel="待办视图切换"
          inline
        />
      }
      tools={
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
          sort={sortControl}
          activeCount={filter.activeCount}
          extra={filter.filterNodes}
        />
      }
      create={
        <button
          type="button"
          onClick={onCreate}
          aria-label="新建待办"
          title="新建待办"
          className={DENSITY.button.primary}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="sg-page-cta-label">新建待办</span>
        </button>
      }
    >
      <div key={animationKey} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewMode === 'list' && renderList()}
        {viewMode === 'board' && renderBoard()}
      </div>
    </ObjectPageShell>
  );
}
