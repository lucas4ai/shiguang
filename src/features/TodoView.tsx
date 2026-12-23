import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  LayoutGrid,
  List as ListIcon,
  ListTodo,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react';
import {
  SPEC_URNS,
  normalizeTodoStatus,
  type BlobRecord,
  type ShiguangObject,
  type SubtaskItem,
  type TodoStatus,
} from '@shiguang/core';
import { ObjectCard } from '../components/ObjectCard';
import { UnderlineTabBar } from '../components/UnderlineTabBar';
import { formatDueMeta, formatShortTime, getObjectTitle } from '../utils/format';
import { TYPE_SCALE } from '../utils/typography';

type StatusFilter = 'all' | 'active' | 'in_progress' | 'done' | 'cancelled';
type SortKey = 'priority' | 'due' | 'updated';
type ViewMode = 'list' | 'board';
type TransitionMode = 'filter' | 'mode' | 'sort';
type GroupKey = 'overdue' | 'today' | 'tomorrow' | 'future' | 'none' | 'done';

interface TodoViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  onCreate: () => void;
  onCreateQuickTodo: (title: string) => void | Promise<void>;
  onGoCapture: () => void;
}

interface TodoBoardColumn {
  status: TodoStatus;
  label: string;
  items: ShiguangObject[];
}

interface TodoGroup {
  key: GroupKey;
  label: string;
  items: ShiguangObject[];
}

interface TodoSnapshot {
  viewMode: ViewMode;
  grouped: boolean;
  filtered: ShiguangObject[];
  boardColumns: TodoBoardColumn[];
  emptyCopy: { title: string; hint: string };
}

const PRIORITY_WEIGHT: Record<string, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

const BOARD_COLUMNS: Array<{ status: TodoStatus; label: string }> = [
  { status: 'open', label: '未开始' },
  { status: 'in_progress', label: '进行中' },
  { status: 'done', label: '已完成' },
  { status: 'cancelled', label: '已取消' },
];

const GROUP_ORDER: Array<{ key: GroupKey; label: string }> = [
  { key: 'overdue', label: '已逾期' },
  { key: 'today', label: '今天' },
  { key: 'tomorrow', label: '明天' },
  { key: 'future', label: '未来' },
  { key: 'none', label: '无日期' },
  { key: 'done', label: '已完成' },
];

const DAY_MS = 24 * 3600 * 1000;

function statusOf(obj: ShiguangObject): TodoStatus {
  return normalizeTodoStatus(obj.payload.status);
}

function matchesFilter(status: TodoStatus, filter: StatusFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'active') return status === 'open' || status === 'in_progress';
  return status === filter;
}

function priorityOf(obj: ShiguangObject): string {
  const raw = obj.payload.priority;
  return typeof raw === 'string' && raw ? raw : 'normal';
}

function dueTimestamp(obj: ShiguangObject): number {
  const raw = obj.payload.due_at;
  if (typeof raw !== 'string' || !raw) return Number.POSITIVE_INFINITY;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

function sortTodos(list: ShiguangObject[], sortBy: SortKey): ShiguangObject[] {
  const next = [...list];
  next.sort((a, b) => {
    if (sortBy === 'priority') {
      const pa = PRIORITY_WEIGHT[priorityOf(a)] ?? 9;
      const pb = PRIORITY_WEIGHT[priorityOf(b)] ?? 9;
      if (pa !== pb) return pa - pb;
      return dueTimestamp(a) - dueTimestamp(b) || b.updated_at.localeCompare(a.updated_at);
    }
    if (sortBy === 'due') {
      const da = dueTimestamp(a);
      const db = dueTimestamp(b);
      if (da !== db) return da - db;
      const pa = PRIORITY_WEIGHT[priorityOf(a)] ?? 9;
      const pb = PRIORITY_WEIGHT[priorityOf(b)] ?? 9;
      return pa - pb || b.updated_at.localeCompare(a.updated_at);
    }
    return b.updated_at.localeCompare(a.updated_at);
  });
  return next;
}

function subtaskSummary(obj: ShiguangObject): { done: number; total: number } {
  const subtasks = Array.isArray(obj.payload.subtasks)
    ? (obj.payload.subtasks as SubtaskItem[])
    : [];
  return {
    done: subtasks.filter((st) => st?.done).length,
    total: subtasks.length,
  };
}

/** Things 3 style time buckets, evaluated against the due timestamp. */
function groupOf(obj: ShiguangObject, now: Date): GroupKey {
  const status = statusOf(obj);
  if (status === 'done') return 'done';
  const dueRaw = obj.payload.due_at;
  if (typeof dueRaw !== 'string' || !dueRaw) return 'none';
  const due = new Date(dueRaw).getTime();
  if (Number.isNaN(due)) return 'none';
  if (due < now.getTime()) return 'overdue';
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dueDate = new Date(due);
  const startDue = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
  const dayDiff = Math.round((startDue - startToday) / DAY_MS);
  if (dayDiff <= 0) return 'today';
  if (dayDiff === 1) return 'tomorrow';
  return 'future';
}

function buildGroups(list: ShiguangObject[], now: Date): TodoGroup[] {
  const buckets = new Map<GroupKey, ShiguangObject[]>();
  for (const obj of list) {
    const key = groupOf(obj, now);
    const bucket = buckets.get(key) ?? [];
    bucket.push(obj);
    buckets.set(key, bucket);
  }
  return GROUP_ORDER.filter((g) => (buckets.get(g.key)?.length ?? 0) > 0).map((g) => ({
    key: g.key,
    label: g.label,
    items: buckets.get(g.key)!,
  }));
}

const EMPTY_COPY: Record<StatusFilter, { title: string; hint: string }> = {
  all: { title: '还没有待办', hint: '在上方输入框快速添加，或去「记录」捕捉一件事，让 AI 帮你拆解。' },
  active: { title: '没有未完成的待办', hint: '所有待办都已处理完毕，享受片刻清闲。' },
  in_progress: { title: '没有进行中的待办', hint: '从「未完成」里挑一条开始做吧。' },
  done: { title: '还没有已完成的待办', hint: '完成一条待办后，它会带着完成时间出现在这里。' },
  cancelled: { title: '没有已取消的待办', hint: '取消的待办会保留记录，方便之后重新打开。' },
};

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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() => {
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
  const [sortBy, setSortBy] = useState<SortKey>(() => {
    if (typeof window === 'undefined') return 'priority';
    const saved = window.localStorage.getItem('shiguang_todo_sort');
    return saved === 'priority' || saved === 'due' || saved === 'updated' ? saved : 'priority';
  });
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'list';
    const saved = window.localStorage.getItem('shiguang_todo_view_mode');
    return saved === 'list' || saved === 'board' ? saved : 'list';
  });
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [quickTitle, setQuickTitle] = useState('');
  const [quickSaving, setQuickSaving] = useState(false);
  const [exiting, setExiting] = useState<{
    snapshot: TodoSnapshot;
    mode: TransitionMode;
    id: number;
  } | null>(null);
  const [enterMode, setEnterMode] = useState<TransitionMode | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const transitionIdRef = useRef(0);

  const todos = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at),
    [objects]
  );

  const counts = useMemo(() => {
    const base = { all: todos.length, active: 0, in_progress: 0, done: 0, cancelled: 0 };
    for (const obj of todos) {
      const status = statusOf(obj);
      if (status === 'open' || status === 'in_progress') base.active += 1;
      if (status === 'in_progress') base.in_progress += 1;
      if (status === 'done') base.done += 1;
      if (status === 'cancelled') base.cancelled += 1;
    }
    return base;
  }, [todos]);

  const tabs = useMemo(
    () => [
      { id: 'all', label: '全部', count: counts.all },
      { id: 'active', label: '未完成', count: counts.active },
      { id: 'in_progress', label: '进行中', count: counts.in_progress },
      { id: 'done', label: '已完成', count: counts.done },
      { id: 'cancelled', label: '已取消', count: counts.cancelled },
    ],
    [counts]
  );

  const filtered = useMemo(
    () => sortTodos(todos.filter((obj) => matchesFilter(statusOf(obj), statusFilter)), sortBy),
    [todos, statusFilter, sortBy]
  );

  const boardColumns = useMemo<TodoBoardColumn[]>(() => {
    const allowed = new Set<TodoStatus>(
      BOARD_COLUMNS.map((col) => col.status).filter((status) => matchesFilter(status, statusFilter))
    );
    return BOARD_COLUMNS.filter((col) => allowed.has(col.status)).map((col) => ({
      ...col,
      items: filtered.filter((obj) => statusOf(obj) === col.status),
    }));
  }, [filtered, statusFilter]);

  const emptyCopy = EMPTY_COPY[statusFilter];
  const grouped = statusFilter === 'all' || statusFilter === 'active';

  const snapshot: TodoSnapshot = useMemo(
    () => ({ viewMode, grouped, filtered, boardColumns, emptyCopy }),
    [viewMode, grouped, filtered, boardColumns, emptyCopy]
  );
  const snapshotRef = useRef<TodoSnapshot>(snapshot);
  snapshotRef.current = snapshot;

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem('shiguang_todo_filter', statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    window.localStorage.setItem('shiguang_todo_view_mode', viewMode);
  }, [viewMode]);

  useEffect(() => {
    window.localStorage.setItem('shiguang_todo_sort', sortBy);
  }, [sortBy]);

  // Keep the outgoing content mounted briefly so it can fade out while the
  // next snapshot fades/staggers in on top of the same grid cell.
  const beginTransition = (mode: TransitionMode) => {
    if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    transitionIdRef.current += 1;
    setExiting({
      snapshot: snapshotRef.current,
      mode,
      id: transitionIdRef.current,
    });
    setEnterMode(mode);
    exitTimerRef.current = window.setTimeout(() => {
      setExiting(null);
      exitTimerRef.current = null;
    }, 200);
  };

  const handleStatusChange = (id: string) => {
    const next = id as StatusFilter;
    if (next === statusFilter) return;
    beginTransition('filter');
    setStatusFilter(next);
  };

  const handleViewModeChange = (next: ViewMode) => {
    if (next === viewMode) return;
    beginTransition('mode');
    setViewMode(next);
  };

  const handleSortChange = (next: SortKey) => {
    if (next === sortBy) return;
    beginTransition('sort');
    setSortBy(next);
  };

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickSaving) return;
    setQuickSaving(true);
    try {
      await onCreateQuickTodo(title);
      setQuickTitle('');
      if (!matchesFilter('open', statusFilter)) handleStatusChange('all');
    } finally {
      setQuickSaving(false);
    }
  };

  const renderCard = (obj: ShiguangObject) => (
    <ObjectCard
      key={obj.object_id}
      obj={obj}
      blobsById={blobsById}
      onSelect={onSelect}
      onSetTodoStatus={onSetTodoStatus}
      onToggleSubtask={onToggleSubtask}
    />
  );

  const renderTodoRow = (obj: ShiguangObject, stagger: boolean, index: number) => {
    const p = obj.payload;
    const status = statusOf(obj);
    const isDone = status === 'done';
    const isCancelled = status === 'cancelled';
    const isClosed = isDone || isCancelled;
    const title = getObjectTitle(obj);
    const subtasks = subtaskSummary(obj);
    const dueRaw = typeof p.due_at === 'string' && p.due_at ? p.due_at : null;
    const dueMeta = dueRaw ? formatDueMeta(dueRaw) : null;
    const dueText = dueMeta?.text ?? (dueRaw ? formatShortTime(dueRaw) : null);
    const dueOverdue = Boolean(dueMeta?.overdue && !isClosed);
    const reminderRaw = typeof p.reminder_at === 'string' && p.reminder_at ? p.reminder_at : null;
    const priority = priorityOf(obj);
    const priorityDot =
      priority === 'urgent' ? 'bg-[#DC4C3E]' : priority === 'high' ? 'bg-[#E8912D]' : null;

    const quickActions: Array<{
      key: string;
      label: string;
      next: TodoStatus;
      icon: React.ComponentType<{ className?: string }>;
    }> = [];
    if (status === 'open') quickActions.push({ key: 'start', label: '开始', next: 'in_progress', icon: Play });
    if (status !== 'done') quickActions.push({ key: 'done', label: '完成', next: 'done', icon: Check });
    if (status === 'done' || status === 'cancelled') {
      quickActions.push({ key: 'reopen', label: '重新打开', next: 'open', icon: RotateCcw });
    }
    if (status !== 'cancelled') quickActions.push({ key: 'cancel', label: '取消', next: 'cancelled', icon: Ban });

    return (
      <div
        key={obj.object_id}
        onClick={() => onSelect(obj)}
        className={`group flex items-center gap-2.5 rounded-md px-2.5 py-2 cursor-pointer transition-colors hover:bg-surface-muted/70 ${
          stagger ? 'sg-todo-stagger' : ''
        }`}
        style={stagger ? { animationDelay: `${index * 40}ms` } : undefined}
      >
        <button
          type="button"
          aria-label={isClosed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
          onClick={(e) => {
            e.stopPropagation();
            onSetTodoStatus(obj, isClosed ? 'open' : 'done');
          }}
          className={`sg-todo-check flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
            isDone
              ? 'border-accent bg-accent text-white dark:text-slate-950'
              : isCancelled
                ? 'border-line-strong bg-surface-muted text-ink-muted hover:border-accent'
                : status === 'in_progress'
                  ? 'border-accent ring-2 ring-accent/15 bg-surface hover:bg-accent-soft'
                  : 'border-line-strong bg-surface hover:border-accent'
          }`}
        >
          {isDone && <Check className="w-3 h-3 stroke-[3]" />}
          {isCancelled && <Ban className="w-2.5 h-2.5" />}
        </button>

        <button
          type="button"
          className={`min-w-0 flex-1 text-left ${TYPE_SCALE.cardTitle} truncate transition-colors ${
            isClosed ? 'line-through text-ink-muted' : 'text-ink'
          }`}
          title={title}
        >
          {title}
        </button>

        <div className={`flex items-center gap-2 shrink-0 ${TYPE_SCALE.rowMeta} text-ink-muted`}>
          {priorityDot && (
            <span
              className={`h-2 w-2 rounded-full ${priorityDot}`}
              title={priority === 'urgent' ? '紧急' : '高优先级'}
              aria-label={priority === 'urgent' ? '紧急' : '高优先级'}
            />
          )}
          {subtasks.total > 0 && (
            <span
              className="inline-flex items-center gap-1 tabular-nums"
              title={`子任务 ${subtasks.done}/${subtasks.total}`}
            >
              <ListTodo className="w-3 h-3" aria-hidden="true" />
              {subtasks.done}/{subtasks.total}
            </span>
          )}
          {obj.tags.length > 0 && (
            <span className="hidden sm:inline max-w-[110px] truncate text-ink-muted/90">
              {obj.tags.slice(0, 2).join(' · ')}
            </span>
          )}
          {reminderRaw && (
            <span
              className="inline-flex items-center text-ink-muted"
              title={`提醒 ${formatShortTime(reminderRaw)}`}
              aria-label={`提醒 ${formatShortTime(reminderRaw)}`}
            >
              <Bell className="w-3 h-3" aria-hidden="true" />
            </span>
          )}
          {dueText && (
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums min-w-[72px] justify-end ${
                dueOverdue ? 'text-red-600 dark:text-red-400 font-medium' : 'text-ink-muted'
              }`}
              title={dueOverdue ? `已逾期（截止 ${formatShortTime(dueRaw!)}）` : `截止 ${formatShortTime(dueRaw!)}`}
            >
              {dueOverdue && <span aria-hidden="true">·</span>}
              {dueText}
            </span>
          )}
          <div
            className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity"
            onClick={(e) => e.stopPropagation()}
          >
            {quickActions.map((action) => {
              const ActionIcon = action.icon;
              return (
                <button
                  key={action.key}
                  type="button"
                  title={action.label}
                  aria-label={`${action.label}「${title}」`}
                  onClick={() => onSetTodoStatus(obj, action.next)}
                  className="rounded p-1 text-ink-muted transition-colors hover:bg-surface hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
                >
                  <ActionIcon className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  const renderContent = (
    data: TodoSnapshot,
    mode: TransitionMode | null,
    isExiting: boolean
  ) => {
    if (data.viewMode === 'list') {
      if (data.filtered.length === 0) {
        return (
          <div className="rounded-lg border border-line bg-surface py-16 px-6 text-center space-y-2">
            <p className="text-sm font-medium text-ink">{data.emptyCopy.title}</p>
            <p className="text-xs text-ink-muted">{data.emptyCopy.hint}</p>
            <div className="flex items-center justify-center gap-3 pt-1">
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
            </div>
          </div>
        );
      }

      const staggerFor = (index: number) =>
        !isExiting && mode === 'filter' && index < 9;

      if (data.grouped) {
        const groups = buildGroups(data.filtered, new Date());
        let flatIndex = 0;
        return (
          <div className="rounded-lg border border-line bg-surface overflow-hidden">
            {groups.map((group) => {
              const collapsed = Boolean(collapsedGroups[group.key]);
              const startIndex = flatIndex;
              flatIndex += group.items.length;
              return (
                <section
                  key={group.key}
                  aria-label={`${group.label}分组`}
                  className="border-b border-line/70 last:border-b-0"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                    }
                    aria-expanded={!collapsed}
                    className={`flex w-full items-center gap-1.5 px-3 pt-2.5 pb-1 text-left ${TYPE_SCALE.groupHeader} hover:text-ink transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40`}
                  >
                    {collapsed ? (
                      <ChevronRight className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    )}
                    <span>{group.label}</span>
                    <span className="text-[10px] font-normal tabular-nums text-ink-muted/70">
                      {group.items.length}
                    </span>
                  </button>
                  {!collapsed && (
                    <div className="pb-1.5">
                      {group.items.map((obj, idx) => {
                        const globalIndex = startIndex + idx;
                        return renderTodoRow(obj, staggerFor(globalIndex), globalIndex);
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        );
      }

      return (
        <div className="rounded-lg border border-line bg-surface py-1.5 overflow-hidden">
          {data.filtered.map((obj, index) => renderTodoRow(obj, staggerFor(index), index))}
        </div>
      );
    }

    return (
      <div className="overflow-x-auto pb-2">
        <div
          className="grid gap-3 items-start"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, data.boardColumns.length)}, minmax(240px, 1fr))` }}
        >
          {data.boardColumns.map((col, colIndex) => {
            const doneSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummary(obj).done, 0);
            const totalSubtasks = col.items.reduce((sum, obj) => sum + subtaskSummary(obj).total, 0);
            const stagger = !isExiting && (mode === 'filter' || mode === 'mode');
            return (
              <section
                key={col.status}
                aria-label={`${col.label}列`}
                className={`rounded-lg border border-line bg-canvas/60 p-2.5 space-y-2.5 min-w-0 ${
                  stagger ? 'sg-todo-stagger' : ''
                }`}
                style={stagger ? { animationDelay: `${colIndex * 45}ms` } : undefined}
              >
                <header className="flex items-center justify-between gap-2 px-1 pt-0.5">
                  <h3 className={`${TYPE_SCALE.groupHeader} min-w-0 truncate`}>{col.label}</h3>
                  <span className={`${TYPE_SCALE.rowMeta} text-ink-muted tabular-nums`}>
                    {col.items.length}
                    {totalSubtasks > 0 ? ` · 子任务 ${doneSubtasks}/${totalSubtasks}` : ''}
                  </span>
                </header>
                {col.items.length === 0 ? (
                  <div className="rounded-md border border-dashed border-line px-3 py-8 text-center text-xs text-ink-muted">
                    暂无待办
                  </div>
                ) : (
                  <div className="space-y-2.5">{col.items.map(renderCard)}</div>
                )}
              </section>
            );
          })}
        </div>
      </div>
    );
  };

  const enteringClass =
    enterMode === 'filter'
      ? 'sg-todo-enter'
      : enterMode === 'mode'
        ? 'sg-todo-enter--scale'
        : enterMode === 'sort'
          ? 'sg-todo-enter--sort'
          : '';
  const exitingClass =
    exiting?.mode === 'mode'
      ? 'sg-todo-exit--scale'
      : exiting?.mode === 'sort'
        ? 'sg-todo-exit--sort'
        : '';

  const sortControl = (
    <label className="flex items-center gap-1.5 text-xs text-ink-muted">
      排序
      <select
        aria-label="待办排序方式"
        value={sortBy}
        onChange={(e) => handleSortChange(e.target.value as SortKey)}
        className="rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
      >
        <option value="priority">按优先级</option>
        <option value="due">按截止时间</option>
        <option value="updated">按最近更新</option>
      </select>
    </label>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className={`flex items-center gap-2 ${TYPE_SCALE.pageTitle} text-ink`}>
            <CheckSquare className={TYPE_SCALE.pageIcon} aria-hidden="true" />
            待办
          </h2>
          <p className={TYPE_SCALE.pageDesc}>
            按执行状态查看待办，快捷开始、完成、取消或重新打开，状态变更会自动维护时间戳。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex overflow-hidden rounded-md border border-line"
            role="group"
            aria-label="待办视图模式"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => handleViewModeChange('list')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'list'
                  ? 'bg-accent text-white dark:text-slate-950'
                  : 'bg-surface text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              <ListIcon className="w-3.5 h-3.5" aria-hidden="true" />
              列表
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'board'}
              onClick={() => handleViewModeChange('board')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium transition-colors ${
                viewMode === 'board'
                  ? 'bg-accent text-white dark:text-slate-950'
                  : 'bg-surface text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              看板
            </button>
          </div>
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
          >
            <Plus className="w-4 h-4" />
            新建待办
          </button>
        </div>
      </div>

      <UnderlineTabBar
        items={tabs}
        activeId={statusFilter}
        onChange={handleStatusChange}
        ariaLabel="按待办状态筛选"
        rightSlot={sortControl}
      />

      {viewMode === 'list' && (
        <form
          onSubmit={handleQuickSubmit}
          className="flex h-9 items-center gap-2.5 rounded-lg border border-line bg-surface px-3 transition-colors focus-within:border-accent"
        >
          <Plus className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            disabled={quickSaving}
            placeholder="添加待办，回车创建"
            aria-label="快速添加待办"
            className={`min-w-0 flex-1 bg-transparent ${TYPE_SCALE.quickAddInput} text-ink placeholder:text-ink-muted focus:outline-none disabled:opacity-60`}
          />
          <span className={`hidden sm:inline ${TYPE_SCALE.quickAddButton} text-ink-muted shrink-0`}>
            {quickSaving ? '创建中…' : 'Enter'}
          </span>
        </form>
      )}

      <div className="grid">
        {exiting && (
          <div
            key={`exit-${exiting.id}`}
            aria-hidden="true"
            inert
            className={`col-start-1 row-start-1 z-[2] min-w-0 bg-canvas pointer-events-none sg-todo-exit ${exitingClass}`}
          >
            {renderContent(exiting.snapshot, exiting.mode, true)}
          </div>
        )}
        <div
          key={`enter-${statusFilter}-${viewMode}-${sortBy}`}
          className={`col-start-1 row-start-1 min-w-0 ${enteringClass}`}
        >
          {renderContent(snapshot, enterMode, false)}
        </div>
      </div>
    </div>
  );
}
