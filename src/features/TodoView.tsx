import { useEffect, useMemo, useRef, useState } from 'react';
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
import { SubtaskList, subtasksOfObject } from '../components/todo/SubtaskList';
import { TodoBoardCard } from '../components/todo/TodoBoardCard';
import {
  EmptyState,
  ListTools,
  Board,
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
  type BoardColumn,
  type ObjectTableColumn,
} from '../components/shared';
import { useObjectFilters } from '../components/shared/useObjectFilters';
import { filterByQuery } from '../components/shared/SearchInput';
import {
  DATA_BOARD,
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
  isTodoClosed,
  matchesTodoFilter,
  nextTodoStatusFromCheckbox,
  PRIORITY_LABELS_LOCAL,
  sortTodos,
  subtaskSummaryOf,
  todoPriorityOf,
  todoStatusOf,
  type TodoSortKey,
  type TodoStatusFilter,
} from './todo/todoUtils';
import { formatDueMeta, formatShortTime } from '../utils/format';
import { motionEffectsEnabled } from '../utils/completionFeedback';
import { useObjectFieldConfig } from '../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../utils/objectFilterFields';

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
        const closed = isTodoClosed(status);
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
              className={`relative min-w-0 truncate font-medium ${closed ? 'text-ink-muted' : 'text-ink'}`}
              title={title}
            >
              {title}
              <span
                aria-hidden="true"
                data-todo-strike
                className={`pointer-events-none absolute left-0 top-1/2 h-px w-full origin-left bg-ink-muted/80 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                  closed ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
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
        const closed = isTodoClosed(todoStatusOf(obj));
        const overdue = Boolean(meta?.overdue) && !closed;
        // 终态（完成 / 取消）不再显示「已逾期 N 天」这类催促，只留绝对时间。
        return (
          <span
            className={`whitespace-nowrap tabular-nums text-meta ${
              closed
                ? 'text-ink-muted/65'
                : overdue
                  ? 'font-medium text-status-danger'
                  : meta?.soon
                    ? 'font-medium text-accent'
                    : 'text-ink-muted'
            }`}
          >
            {closed ? formatShortTime(dueRaw) : meta?.text ?? dueRaw}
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
  /** 完成反馈：行收起淡出期间的对象（~210ms 后再提交状态，不排队堆叠、不闪表）。 */
  const [collapsing, setCollapsing] = useState<Set<string>>(() => new Set());
  const collapseTimers = useRef<Map<string, number>>(new Map());
  useEffect(
    () => () => {
      for (const timer of collapseTimers.current.values()) window.clearTimeout(timer);
      collapseTimers.current.clear();
    },
    []
  );
  /** 勾选完成：先在原地收起淡出（动效开启时），再落状态；其它状态变化直接走。 */
  const requestStatusChange = (obj: ShiguangObject, next: TodoStatus) => {
    const id = obj.object_id;
    const isCompleting = next === 'done' && todoStatusOf(obj) !== 'done';
    if (!isCompleting || !motionEffectsEnabled() || collapseTimers.current.has(id)) {
      void onSetTodoStatus(obj, next);
      return;
    }
    setCollapsing((prev) => {
      const set = new Set(prev);
      set.add(id);
      return set;
    });
    const timer = window.setTimeout(() => {
      collapseTimers.current.delete(id);
      // 状态落库 + 列表刷新完成后再撤掉收起态（避免行先展开再消失的闪烁）。
      void Promise.resolve(onSetTodoStatus(obj, 'done')).finally(() => {
        setCollapsing((prev) => {
          const set = new Set(prev);
          set.delete(id);
          return set;
        });
      });
    }, 190);
    collapseTimers.current.set(id, timer);
  };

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

  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.TODO);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.TODO, filterFieldConfig, todos),
    [filterFieldConfig, todos]
  );
  const filter = useObjectFilters(SPEC_URNS.TODO, filterFields);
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
            if (key === 'priority') return todoPriorityOf(o);
            return objectFilterValue(SPEC_URNS.TODO, o, key);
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

  /** 手机端紧凑行（<md，HIG inset grouped）：标题 + 截止/逾期 + 标签，最多 2 个标签；有子任务就地折叠。 */
  const renderMobileTodoRow = (obj: ShiguangObject) => {
    const status = todoStatusOf(obj);
    const title = String(obj.payload?.title ?? '未命名待办');
    const closed = isTodoClosed(status);
    const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
    const dueMeta = dueRaw ? formatDueMeta(dueRaw) : null;
    const overdue = Boolean(dueMeta?.overdue) && !closed;
    const nested = subtasksOfObject(obj);
    const isExpanded = expandedSubtasks.has(obj.object_id);
    const tags = (obj.tags ?? []).slice(0, 2);
    return (
      <div
        key={obj.object_id}
        data-object-row={obj.object_id}
        className={`bg-surface ${collapsing.has(obj.object_id) ? 'sg-row-collapse' : ''}`}
      >
        <div className="flex min-h-11 items-center gap-1.5 px-3 py-1">
          {nested.length > 0 ? (
            <button
              type="button"
              data-todo-subtask-toggle={obj.object_id}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? '折叠' : '展开'}子任务「${title}」`}
              onClick={() => toggleSubtaskExpand(obj)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <ChevronRight
                className={`h-4 w-4 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
                aria-hidden="true"
              />
            </button>
          ) : null}
          <ObjectCheckbox
            checked={status === 'done'}
            ariaLabel={closed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
            onChange={() => requestStatusChange(obj, nextTodoStatusFromCheckbox(status))}
            className={status === 'cancelled' ? 'opacity-60' : ''}
          />
          <button
            type="button"
            onClick={() => onSelect(obj)}
            className="min-w-0 flex-1 py-0.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 rounded-md"
          >
            <span
              className={`relative block truncate text-title font-medium ${
                closed ? 'text-ink-muted' : 'text-ink'
              }`}
            >
              {title}
              <span
                aria-hidden="true"
                data-todo-strike
                className={`pointer-events-none absolute left-0 top-1/2 h-px w-full origin-left bg-ink-muted/80 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
                  closed ? 'scale-x-100' : 'scale-x-0'
                }`}
              />
            </span>
            {tags.length > 0 && (
              <span className="mt-0.5 flex flex-wrap items-center gap-1">
                <TagChips tags={tags} max={2} />
              </span>
            )}
          </button>
          {dueMeta && (
            <span
              className={`shrink-0 text-meta leading-5 tabular-nums ${
                overdue ? 'font-medium text-status-danger' : 'text-ink-muted'
              }`}
            >
              {closed ? formatShortTime(dueRaw) : dueMeta.text}
            </span>
          )}
        </div>
        {nested.length > 0 && isExpanded && (
          <div className="border-t border-line/60 px-3 py-2">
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
  };

  /** 手机端分组卡片列表（<md）：逾期 / 今天 / 明天 / 未来 分组标题 + inset grouped 圆角卡片。 */
  const mobileTodoCards = grouped ? (
    <div className="space-y-1.5 md:hidden" data-todo-table-cards>
      {buildTodoGroups(searched, new Date()).map((group) => (
        <section key={group.key} aria-label={group.label} data-todo-mobile-group={group.key}>
          <h2 className="px-1 pb-0.5 text-meta leading-4 font-semibold text-ink-muted">
            {group.label}
            <span className="ml-1.5 font-normal tabular-nums">{group.items.length}</span>
          </h2>
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)]">
            {group.items.map((obj) => renderMobileTodoRow(obj))}
          </div>
        </section>
      ))}
    </div>
  ) : (
    <div
      className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] md:hidden"
      data-todo-table-cards
    >
      {searched.map((obj) => renderMobileTodoRow(obj))}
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
      (obj) => requestStatusChange(obj, nextTodoStatusFromCheckbox(todoStatusOf(obj))),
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
        specUrn={SPEC_URNS.TODO}
                  name={`todo-${group.key}`}
                  configStorageKey="shiguang_columns_todo"
                  configurable={group.key === firstGroupKey}
                  columns={todoColumns}
                  rows={group.items}
                  rowKey={(obj) => obj.object_id}
                  onRowOpen={onSelect}
                  {...expandedRowProps}
                  rowClassName={(obj) => (collapsing.has(obj.object_id) ? 'sg-row-fade' : undefined)}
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
        specUrn={SPEC_URNS.TODO}
          name="todo-filtered"
          configStorageKey="shiguang_columns_todo"
          columns={todoColumns}
          rows={searched}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
          {...expandedRowProps}
          rowClassName={(obj) => (collapsing.has(obj.object_id) ? 'sg-row-fade' : undefined)}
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
    const columns: BoardColumn<ShiguangObject>[] = boardColumns.map((col) => {
      const doneSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummaryOf(obj).done, 0);
      const totalSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummaryOf(obj).total, 0);
      return {
        id: col.status,
        label: <StatusCell specUrn={SPEC_URNS.TODO} status={col.status} />,
        ariaLabel: col.label,
        aside: (
          <span className={DATA_BOARD.columnCount}>
            {col.items.length}
            {totalSubtasks > 0 ? ` · 子任务 ${doneSubtasks}/${totalSubtasks}` : ''}
          </span>
        ),
        items: col.items,
        emptyText: '暂无',
      };
    });
    return (
      <div key={transitionKey} data-todo-board>
        <Board
          ariaLabel="按状态分列的待办看板"
          columns={columns}
          getId={(obj) => obj.object_id}
          getItemLabel={(obj) => String(obj.payload?.title ?? '未命名待办')}
          onOpen={onSelect}
          onMove={(obj, _from, to) => onSetTodoStatus(obj, to as TodoStatus)}
          renderCard={(obj) => (
            <TodoBoardCard
              obj={obj}
              onSetTodoStatus={onSetTodoStatus}
              onToggleSubtask={onToggleSubtask}
              onRenameSubtask={onRenameSubtask}
            />
          )}
        />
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
      activeFilters={filter.filterChips}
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
            onReset={filter.clearFilters}
          extra={filter.filterNodes}
        />
      }
      create={
        <button
          type="button"
          onClick={onCreate}
          aria-label="新建待办"
          title="新建待办（⌘/Ctrl+N）"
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
