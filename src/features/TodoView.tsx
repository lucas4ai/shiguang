import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronRight,
  LayoutGrid,
  ListTodo,
  Plus,
  Repeat,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import { SubtaskList, subtasksOfObject } from '../components/todo/SubtaskList';
import { TodoBoardCard } from '../components/todo/TodoBoardCard';
import { TodoBoardConfigControl } from '../components/todo/TodoBoardConfigControl';
import { TodoQuickAdd } from '../components/todo/TodoQuickAdd';
import {
  EmptyState,
  FilterSelect,
  ListTools,
  Board,
  ObjectCheckbox,
  ObjectPageShell,
  objectCountText,
  ObjectTable,
  PriorityCell,
  PriorityFlagBadge,
  SearchInput,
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
  type ObjectViewOption,
} from '../design';
// Side-effect import: registers the todo scope handlers at module load so
// they also cover todo detail pages (where the list view is not mounted).
import './todo/scopeHandler';
import {
  BOARD_COLUMNS,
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
import { recurrenceDisplayInfo, recurrenceNextSentence } from '../utils/recurrenceDisplay';
import { motionEffectsEnabled } from '../utils/completionFeedback';
import { useObjectFieldConfig } from '../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from './views';
import {
  groupTodoBoardItems,
  loadTodoBoardPrefs,
  normalizeTodoBoardPrefs,
  saveTodoBoardPrefs,
  setBoardColumnWidth,
  toggleBoardStatusCollapsed,
  visibleBoardStatuses,
  type TodoBoardPrefs,
} from './todo/todoBoardPrefs';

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
      sortValue: (obj) => todoStatusOf(obj),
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
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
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
      sortValue: (obj) => (typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : ''),
      render: (obj) => {
        const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
        if (!dueRaw) return <span className="text-ink-muted/50">—</span>;
        const meta = formatDueMeta(dueRaw, now);
        const closed = isTodoClosed(todoStatusOf(obj));
        const overdue = Boolean(meta?.overdue) && !closed;
        // 终态（完成 / 取消）不再显示「已逾期 N 天」这类催促，只留绝对时间。
        return (
          <span
            className={`whitespace-nowrap tabular-nums text-label ${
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
      sortValue: (obj) => subtaskSummaryOf(obj).total,
      render: (obj) => {
        const subtasks = subtaskSummaryOf(obj);
        return subtasks.total > 0 ? (
          <span className="whitespace-nowrap tabular-nums text-label text-ink-secondary">
            {subtasks.done}/{subtasks.total}
          </span>
        ) : (
          <span className="text-ink-muted/50">—</span>
        );
      },
    },
    {
      key: 'recurrence',
      label: '循环',
      width: '22%',
      sortValue: (obj) => recurrenceDisplayInfo(obj.payload as Record<string, unknown>, now)?.text ?? '',
      cellTitle: (obj) => {
        const info = recurrenceDisplayInfo(obj.payload as Record<string, unknown>, now);
        if (!info) return '';
        return `${recurrenceNextSentence(info)}｜${info.text}`;
      },
      render: (obj) => {
        const info = recurrenceDisplayInfo(obj.payload as Record<string, unknown>, now);
        if (!info) return <span className="text-ink-muted/50">—</span>;
        return (
          <span
            data-recurrence-cell
            className="inline-flex min-w-0 max-w-[260px] items-center gap-1 text-label text-ink-secondary"
          >
            <Repeat className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 truncate">{info.nextShort ? info.text.split(' ')[0] : info.text}</span>
            {info.nextShort && (
              <span className="shrink-0 tabular-nums text-ink-muted">· 下次 {info.nextShort}</span>
            )}
          </span>
        );
      },
    },
    {
      key: 'tags',
      label: '标签',
      secondary: true,
      sortValue: (obj) => (obj.tags ?? []).join(' '),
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
  /** Item 105：一行式快速新建（表格底部复合输入框，不跳转弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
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

const PRIORITY_QUICK_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'all', label: '全部优先级' },
  { value: 'high', label: '高优先级' },
  { value: 'medium', label: '中优先级' },
  { value: 'low', label: '低优先级' },
];

const STATUS_QUICK_OPTIONS: ReadonlyArray<{ value: TodoStatusFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '未完成' },
  { value: 'in_progress', label: '进行中' },
  { value: 'done', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

const EMPTY_COPY: Record<TodoStatusFilter, { title: string; hint: string }> = {
  all: { title: '还没有待办', hint: '点「新建待办」或直接说一句话。' },
  active: { title: '没有未完成的待办', hint: '所有待办都已完成。' },
  in_progress: { title: '没有进行中的待办', hint: '从「未完成」里挑一条开始。' },
  done: { title: '还没有已完成的待办', hint: '完成后会出现在这里。' },
  cancelled: { title: '没有已取消的待办', hint: '取消后会保留在这里。' },
};

/** Item 115（P1-1）：看板空列占位文案（按状态明确语义）。 */
const BOARD_EMPTY_COPY: Record<TodoStatus, string> = {
  open: '暂无未开始的待办',
  in_progress: '暂无进行中的待办',
  done: '暂无已完成的待办',
  cancelled: '暂无已取消的待办',
};

export function TodoView({
  objects,
  onSelect,
  onSetTodoStatus,
  onToggleSubtask,
  onRenameSubtask,
  onCreate,
  onQuickCreate,
  onGoCapture,
}: TodoViewProps) {
  const [sortBy, setSortBy] = useState<TodoSortKey>(() => {
    if (typeof window === 'undefined') return 'priority';
    const saved = window.localStorage.getItem('shiguang_todo_sort');
    return saved === 'priority' || saved === 'due' || saved === 'updated' ? saved : 'priority';
  });
  const todos = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at),
    [objects]
  );
  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.TODO);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.TODO, filterFieldConfig, todos),
    [filterFieldConfig, todos]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.TODO, VIEWS, filterFields);
  const { viewId: viewMode, setViewId: setViewMode, animationKey } = af;
  const [searchQuery, setSearchQuery] = useState('');
  // Item 105：看板偏好独立持久化（shiguang_board_todo），与表格列配置（shiguang_columns_todo）互不影响。
  const [boardPrefs, setBoardPrefs] = useState<TodoBoardPrefs>(() => loadTodoBoardPrefs());
  const updateBoardPrefs = (next: TodoBoardPrefs) => {
    const normalized = normalizeTodoBoardPrefs(next);
    setBoardPrefs(normalized);
    saveTodoBoardPrefs(normalized);
  };
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  // 切换表格 / 看板时把数据区滚回顶部（避免看板继承列表滚动偏移而裁掉列头）。
  useEffect(() => {
    const scroller = rootRef.current?.closest('[data-object-content]');
    if (scroller instanceof HTMLElement) scroller.scrollTop = 0;
  }, [viewMode]);
  const [expandedSubtasks, setExpandedSubtasks] = useState<Set<string>>(() => new Set());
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

  const statusCounts = useMemo(() => {
    const out: Record<TodoStatus, number> = { open: 0, in_progress: 0, done: 0, cancelled: 0 };
    for (const obj of todos) out[todoStatusOf(obj)] += 1;
    return out;
  }, [todos]);

  /** 看板列（Item 105）：列顺序 / 显隐来自独立看板偏好，同一状态内保持排序后的稳定顺序。 */
  const boardColumns = useMemo(() => {
    const normalized = normalizeTodoBoardPrefs(boardPrefs);
    const visible = visibleBoardStatuses(normalized).filter((status) =>
      matchesTodoFilter(status, statusFilter)
    );
    return groupTodoBoardItems(searched, todoStatusOf, visible).map((group) => ({
      status: group.status,
      label: BOARD_COLUMNS.find((col) => col.status === group.status)?.label ?? group.status,
      items: group.items,
    }));
  }, [searched, statusFilter, boardPrefs]);

  const normalizedBoardPrefs = useMemo(
    () => normalizeTodoBoardPrefs(boardPrefs),
    [boardPrefs]
  );

  const emptyCopy = EMPTY_COPY[statusFilter];
  const activeQuickStatus = statusFilter;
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
      className="text-label text-ink-muted hover:text-ink hover:underline"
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
    const recurrenceInfo = recurrenceDisplayInfo(obj.payload as Record<string, unknown>);
    return (
      <div
        key={obj.object_id}
        data-object-row={obj.object_id}
        className={`bg-surface ${collapsing.has(obj.object_id) ? 'sg-row-collapse' : ''}`}
      >
        <div className="flex min-h-11 items-center gap-1 px-2 py-1">
          <ObjectCheckbox
            checked={status === 'done'}
            ariaLabel={closed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
            onChange={() => requestStatusChange(obj, nextTodoStatusFromCheckbox(status))}
            className={status === 'cancelled' ? 'opacity-60' : ''}
          />
          <button
            type="button"
            onClick={() => onSelect(obj)}
            className="min-w-0 flex-1 py-0.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 rounded-md"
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
            {(tags.length > 0 || recurrenceInfo) && (
              <span className="mt-0.5 flex flex-wrap items-center gap-1">
                {recurrenceInfo && (
                  // ADR-023：移动端也看得到循环规则 + 下次触发（完整文案 / 未来 3 次在详情）
                  <span
                    data-recurrence-chip
                    title={`${recurrenceNextSentence(recurrenceInfo)}｜${recurrenceInfo.text}`}
                    className="inline-flex items-center gap-1 rounded-full border border-line/70 px-1.5 py-0.5 text-meta text-ink-muted tabular-nums"
                  >
                    <Repeat className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {recurrenceInfo.nextShort ? `下次 ${recurrenceInfo.nextShort}` : recurrenceInfo.text}
                  </span>
                )}
                <TagChips tags={tags} max={2} />
              </span>
            )}
          </button>
          <PriorityFlagBadge priority={todoPriorityOf(obj)} />
          {dueMeta && (
            <span
              className={`shrink-0 text-meta tabular-nums ${
                overdue ? 'font-medium text-status-danger' : 'text-ink-muted'
              }`}
            >
              {closed ? formatShortTime(dueRaw) : dueMeta.text}
            </span>
          )}
          {/* Item 81：折叠/展开箭头移到行右端（Apple 提醒事项式右端展开入口），左侧不放 chevron。 */}
          {nested.length > 0 ? (
            <button
              type="button"
              data-todo-subtask-toggle={obj.object_id}
              aria-expanded={isExpanded}
              aria-label={`${isExpanded ? '折叠' : '展开'}子任务「${title}」`}
              onClick={() => toggleSubtaskExpand(obj)}
              className="-mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <ChevronRight
                className={`h-4 w-4 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
                aria-hidden="true"
              />
            </button>
          ) : null}
        </div>
        {nested.length > 0 && isExpanded && (
          <div className="border-t border-line/60 px-2 py-2">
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

  /** 手机端卡片列表（<md，inset grouped）：只呈现字段数据，不再叠加「已逾期 / 已完成」分组标题。 */
  const mobileTodoCards = (
    <div
      className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--sg-shadow-card)] md:hidden"
      data-todo-table-cards
    >
      {searched.map((obj) => renderMobileTodoRow(obj))}
    </div>
  );
  const quickAdd = onQuickCreate ? (
    <TodoQuickAdd
      onCreate={onQuickCreate}
      onOpenAdvanced={onCreate}
      focusSignal={quickAddSignal}
    />
  ) : null;

  const renderList = () => {
    if (searched.length === 0) {
      return (
        <div key={transitionKey} className="space-y-2">
          <EmptyState
            icon={ListTodo}
            title={emptyCopy.title}
            description={emptyCopy.hint}
            action={emptyActions}
          />
          {quickAdd}
        </div>
      );
    }

    // 对象 UI 反馈 R4 / Item 79：列表一律纯数据表格化（状态/优先级/标题/截止/子任务/标签多列），
    // 表内不插入分组标题等非字段文字；状态只由「执行状态」字段列呈现。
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

    return (
      <div key={transitionKey} className="space-y-2">
        {mobileTodoCards}
        <ObjectTable
          specUrn={SPEC_URNS.TODO}
          name="todo"
          configStorageKey="shiguang_columns_todo"
          columns={todoColumns}
          rows={searched}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
          {...expandedRowProps}
          rowClassName={(obj) => (collapsing.has(obj.object_id) ? 'sg-row-fade' : undefined)}
        />
        {quickAdd}
      </div>
    );
  };

  const renderBoard = () => {
    if (searched.length === 0) {
      return (
        <div className="space-y-2">
          <EmptyState
            icon={LayoutGrid}
            title={emptyCopy.title}
            description={emptyCopy.hint}
            action={emptyActions}
          />
          {quickAdd}
        </div>
      );
    }
    const columns: BoardColumn<ShiguangObject>[] = boardColumns.map((col) => {
      const wip = normalizedBoardPrefs.wipLimit[col.status];
      const exceeded = typeof wip === 'number' && col.items.length > wip;
      const collapsed = normalizedBoardPrefs.collapsedColumns.includes(col.status);
      return {
        id: col.status,
        label: <StatusCell specUrn={SPEC_URNS.TODO} status={col.status} />,
        ariaLabel: col.label,
        aside: (
          <span
            data-board-wip={typeof wip === 'number' ? `${wip}` : undefined}
            data-board-wip-exceeded={exceeded ? 'true' : undefined}
            className={`${DATA_BOARD.columnCount}${exceeded ? ' font-medium text-status-danger' : ''}`}
            title={
              typeof wip === 'number'
                ? `WIP 上限 ${wip}${exceeded ? '（已超出）' : ''}`
                : undefined
            }
          >
            {col.items.length}
            {typeof wip === 'number' ? `/${wip}` : ''}
          </span>
        ),
        collapsed,
        onToggleCollapse: () =>
          updateBoardPrefs(toggleBoardStatusCollapsed(normalizedBoardPrefs, col.status)),
        items: col.items,
        emptyText: BOARD_EMPTY_COPY[col.status],
      };
    });
    return (
      <div key={transitionKey} data-todo-board className="space-y-2">
        <Board
          ariaLabel="按状态分列的待办看板"
          columns={columns}
          getId={(obj) => obj.object_id}
          getItemLabel={(obj) => String(obj.payload?.title ?? '未命名待办')}
          onOpen={onSelect}
          onMove={(obj, _from, to) => onSetTodoStatus(obj, to as TodoStatus)}
          columnWidthClass="min-w-[272px] max-w-[420px] flex-1"
          columnWidths={normalizedBoardPrefs.columnWidths}
          onColumnWidthChange={(status, px) =>
            updateBoardPrefs(setBoardColumnWidth(normalizedBoardPrefs, status as TodoStatus, px))
          }
          onColumnWidthReset={(status) =>
            updateBoardPrefs(setBoardColumnWidth(normalizedBoardPrefs, status as TodoStatus, null))
          }
          cardDensity={normalizedBoardPrefs.density}
          renderCard={(obj) => (
            <TodoBoardCard
              obj={obj}
              onSetTodoStatus={onSetTodoStatus}
              onToggleSubtask={onToggleSubtask}
              onRenameSubtask={onRenameSubtask}
              cardFields={normalizedBoardPrefs.cardFields}
              density={normalizedBoardPrefs.density}
            />
          )}
        />
        {quickAdd}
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

  /** Item 105：一行可见的快捷筛选条（状态 chips + 优先级下拉 + 生效条件 chips + 快速清空）。 */
  const quickFilterBar = (
    <div
      data-todo-quick-filters
      className="flex flex-wrap items-center gap-1 sm:gap-1.5"
    >
      <div
        role="group"
        aria-label="按状态快速筛选"
        className="flex shrink-0 items-center gap-1 sm:gap-1.5"
      >
        {STATUS_QUICK_OPTIONS.map((option) => {
          const active = activeQuickStatus === option.value;
          const count =
            option.value === 'all'
              ? counts.all
              : option.value === 'active'
                ? counts.active
                : option.value === 'in_progress'
                  ? counts.in_progress
                  : option.value === 'done'
                    ? counts.done
                    : counts.cancelled;
          return (
            <button
              key={option.value}
              type="button"
              data-todo-quick-status={option.value}
              aria-pressed={active}
              onClick={() => filter.setFilter('status', option.value)}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-md border px-2 text-label font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-7 ${
                active
                  ? 'border-accent/60 bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:bg-surface-muted hover:text-ink'
              }`}
            >
              {option.label}
              <span className="tabular-nums text-ink-muted">{count}</span>
            </button>
          );
        })}
      </div>
      <div className="w-28 shrink-0">
        <FilterSelect
          name="todo-priority-quick"
          value={filter.values.priority ?? 'all'}
          options={PRIORITY_QUICK_OPTIONS}
          onChange={(value) => filter.setFilter('priority', value)}
          ariaLabel="按优先级快速筛选"
        />
      </div>
      {filter.filterChips}
    </div>
  );

  const handleCreateClick = () => {
    // Item 115（P1-1/P1-3）：表格与看板视图都聚焦底部一行式复合输入（不弹完整新建弹窗）。
    if (onQuickCreate) {
      setQuickAddSignal((value) => value + 1);
      return;
    }
    onCreate();
  };

  return (
    <ObjectPageShell
      activeFilters={quickFilterBar}
      icon={CheckSquare}
      label="待办"
      count={objectCountText(searched.length, counts.all)}
      views={
        <ViewSwitcher
          views={af.allViews}
          activeId={viewMode}
          onChange={setViewMode}
          ariaLabel="待办视图切换"
          inline

          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.TODO}
              fields={filterFields}
              activeViewId={viewMode}
              label="待办"
              onSwitchView={setViewMode}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.TODO}
            view={af.customView}
            fields={filterFields}
            label="待办"
          />
        ) : (
        <>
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
          {viewMode === 'board' && (
            <TodoBoardConfigControl
              prefs={normalizedBoardPrefs}
              onChange={updateBoardPrefs}
              counts={statusCounts}
            />
          )}
        </>
        )
      }
      create={
        <button
          type="button"
          onClick={handleCreateClick}
          data-todo-create
          aria-label="新建待办"
          title="新建待办（⌘/Ctrl+N）"
          className={DENSITY.button.primary}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="sg-page-cta-label">新建待办</span>
        </button>
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.TODO}
          label="待办"
          view={af.customView}
          objects={todos}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>
      <div ref={rootRef} key={animationKey} className={`min-w-0 ${MOTION.viewEnterClass}`}>
        {viewMode === 'list' && renderList()}
        {viewMode === 'board' && renderBoard()}
      </div>
        </>
      )}
    </ObjectPageShell>
  );
}
