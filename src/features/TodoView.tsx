import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flag,
  LayoutGrid,
  List as ListIcon,
  ListTodo,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import { ObjectCard } from '../components/ObjectCard';
import { UnderlineTabBar } from '../components/UnderlineTabBar';
import { formatDueMeta, formatLocalIsoString, formatShortTime, getObjectTitle } from '../utils/format';
import {
  PRIORITY_OPTIONS,
  buildDuePresetISO,
  buildNextMondayISO,
  buildTodoGroups,
  computeTodoCounts,
  formatQuickDueLabel,
  getSubtaskSummary,
  getTodoPriority,
  getTodoStatus,
  matchesTodoFilter,
  sortTodos,
  type TodoGroupKey,
  type TodoPriority,
  type TodoSortKey,
  type TodoStatusFilter,
} from '../utils/todoViewHelpers';

type ViewMode = 'list' | 'board';
type TransitionMode = 'filter' | 'mode' | 'sort';
type OpenPopover = 'priority' | 'due' | null;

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

interface TodoBoardColumn {
  status: TodoStatus;
  label: string;
  dotClass: string;
  items: ShiguangObject[];
}

interface TodoSnapshot {
  viewMode: ViewMode;
  grouped: boolean;
  filtered: ShiguangObject[];
  boardColumns: TodoBoardColumn[];
  emptyCopy: { title: string; hint: string };
}

const BOARD_COLUMNS: Array<{ status: TodoStatus; label: string; dotClass: string }> = [
  { status: 'open', label: '未开始', dotClass: 'bg-ink-muted/60' },
  { status: 'in_progress', label: '进行中', dotClass: 'bg-accent' },
  { status: 'done', label: '已完成', dotClass: 'bg-emerald-500' },
  { status: 'cancelled', label: '已取消', dotClass: 'bg-line-strong' },
];

const PRIORITY_FLAG_CLASS: Record<TodoPriority, string> = {
  urgent: 'text-rose-600 dark:text-rose-400',
  high: 'text-amber-600 dark:text-amber-400',
  normal: 'text-ink-muted',
  low: 'text-sky-600 dark:text-sky-400',
};

const EMPTY_COPY: Record<TodoStatusFilter, { title: string; hint: string }> = {
  all: { title: '还没有待办', hint: '在上方输入框快速记下一件事，或去「记录」让 AI 自动拆解。' },
  active: { title: '所有待办都已完成', hint: '今天清空了待办列表，好好休息一下吧。' },
  in_progress: { title: '没有进行中的待办', hint: '悬停任一待办并点击开始，即可聚焦推进。' },
  done: { title: '暂无已完成的待办', hint: '勾选待办前的复选框，已完成的记录会归档到这里。' },
  cancelled: { title: '没有已取消的待办', hint: '取消的待办仍会保留记录，随时可以重新打开。' },
};

function getTodayHeading(): { dateText: string; weekdayText: string } {
  const now = new Date();
  const weekDays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  return {
    dateText: `${now.getMonth() + 1}月${now.getDate()}日`,
    weekdayText: weekDays[now.getDay()],
  };
}

function toDateInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function TodoView({
  objects,
  blobsById,
  onSelect,
  onSetTodoStatus,
  onToggleSubtask,
  onDeleteTodo,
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
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (typeof window === 'undefined') return 'list';
    const saved = window.localStorage.getItem('shiguang_todo_view_mode');
    return saved === 'list' || saved === 'board' ? saved : 'list';
  });

  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TodoPriority>('normal');
  const [quickDueDate, setQuickDueDate] = useState<string | null>(null);
  const [quickSaving, setQuickSaving] = useState(false);
  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLFormElement>(null);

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

  const counts = useMemo(() => computeTodoCounts(todos), [todos]);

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
    () => sortTodos(todos.filter((obj) => matchesTodoFilter(getTodoStatus(obj), statusFilter)), sortBy),
    [todos, statusFilter, sortBy]
  );

  const boardColumns = useMemo<TodoBoardColumn[]>(() => {
    const allowed = new Set<TodoStatus>(
      BOARD_COLUMNS.map((col) => col.status).filter((status) => matchesTodoFilter(status, statusFilter))
    );
    return BOARD_COLUMNS.filter((col) => allowed.has(col.status)).map((col) => ({
      ...col,
      items: filtered.filter((obj) => getTodoStatus(obj) === col.status),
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

  useEffect(() => {
    if (!confirmDeleteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfirmDeleteId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [confirmDeleteId]);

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
    }, 180);
  };

  const handleStatusChange = (id: string) => {
    const next = id as TodoStatusFilter;
    if (next === statusFilter) return;
    beginTransition('filter');
    setStatusFilter(next);
  };

  const handleViewModeChange = (next: ViewMode) => {
    if (next === viewMode) return;
    setOpenPopover(null);
    beginTransition('mode');
    setViewMode(next);
  };

  const handleSortChange = (next: TodoSortKey) => {
    if (next === sortBy) return;
    beginTransition('sort');
    setSortBy(next);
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
      setQuickPriority('normal');
      setQuickDueDate(null);
      if (!matchesTodoFilter('open', statusFilter)) handleStatusChange('all');
    } finally {
      setQuickSaving(false);
    }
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

  const renderCard = (obj: ShiguangObject) => (
    <ObjectCard
      key={obj.object_id}
      obj={obj}
      blobsById={blobsById}
      onSelect={onSelect}
      onSetTodoStatus={onSetTodoStatus}
      onToggleSubtask={onToggleSubtask}
      onDelete={onDeleteTodo}
      compactBoard
    />
  );

  const renderTodoRow = (obj: ShiguangObject, stagger: boolean, index: number) => {
    const p = obj.payload;
    const status = getTodoStatus(obj);
    const isDone = status === 'done';
    const isCancelled = status === 'cancelled';
    const isClosed = isDone || isCancelled;
    const isInProgress = status === 'in_progress';
    const title = getObjectTitle(obj);
    const notes = typeof p.notes === 'string' ? p.notes.trim() : '';
    const subtasks = getSubtaskSummary(obj);
    const dueRaw = typeof p.due_at === 'string' && p.due_at ? p.due_at : null;
    const dueMeta = dueRaw ? formatDueMeta(dueRaw) : null;
    const dueText = dueMeta?.text ?? (dueRaw ? formatShortTime(dueRaw) : null);
    const dueOverdue = Boolean(dueMeta?.overdue && !isClosed);
    const dueIsToday = Boolean(dueMeta && !isClosed && !dueMeta.overdue && dueMeta.text.startsWith('今天'));
    const reminderRaw = typeof p.reminder_at === 'string' && p.reminder_at ? p.reminder_at : null;
    const priority = getTodoPriority(obj);
    const visibleTags = obj.tags.slice(0, 2);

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

    const checkboxTone = isDone
      ? 'border-accent bg-accent text-white dark:text-slate-950'
      : isCancelled
        ? 'border-line-strong bg-surface-muted text-ink-muted hover:border-accent/60'
        : isInProgress
          ? 'border-accent bg-accent-soft/80 hover:bg-accent-soft'
          : priority === 'urgent'
            ? 'border-rose-400/90 dark:border-rose-500/80 bg-surface hover:bg-rose-50 dark:hover:bg-rose-950/30'
            : priority === 'high'
              ? 'border-amber-400/90 dark:border-amber-500/80 bg-surface hover:bg-amber-50 dark:hover:bg-amber-950/30'
              : 'border-line-strong bg-surface hover:border-accent hover:bg-accent-soft/40';

    const metaSegments: React.ReactNode[] = [];
    if (priority === 'urgent' || priority === 'high') {
      metaSegments.push(
        <span
          key="priority"
          title={priority === 'urgent' ? '紧急优先级' : '高优先级'}
          className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${
            isClosed
              ? 'text-ink-muted/60'
              : priority === 'urgent'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          <Flag className="w-3 h-3 shrink-0 fill-current" aria-hidden="true" />
          {priority === 'urgent' ? '紧急' : '高'}
        </span>
      );
    }
    if (subtasks.total > 0) {
      metaSegments.push(
        <span
          key="subtasks"
          className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap"
          title={`子任务 ${subtasks.done}/${subtasks.total}`}
        >
          <ListTodo className="w-3 h-3 opacity-75 shrink-0" aria-hidden="true" />
          {subtasks.done}/{subtasks.total}
        </span>
      );
    }
    if (visibleTags.length > 0) {
      metaSegments.push(
        <span
          key="tags"
          className="hidden md:inline-flex items-center gap-1.5 text-ink-muted/85 whitespace-nowrap"
        >
          {visibleTags.map((tag, tagIdx) => (
            <React.Fragment key={tag}>
              {tagIdx > 0 && <span className="text-ink-muted/40" aria-hidden="true">·</span>}
              <span>{tag}</span>
            </React.Fragment>
          ))}
        </span>
      );
    }
    if (reminderRaw) {
      metaSegments.push(
        <span
          key="reminder"
          className="inline-flex items-center text-ink-muted"
          title={`提醒 ${formatShortTime(reminderRaw)}`}
          aria-label={`提醒 ${formatShortTime(reminderRaw)}`}
        >
          <Bell className="w-3 h-3 shrink-0" aria-hidden="true" />
        </span>
      );
    }
    if (dueText) {
      metaSegments.push(
        <span
          key="due"
          className={`inline-flex items-center gap-1 whitespace-nowrap tabular-nums ${
            isClosed
              ? 'text-ink-muted/60'
              : dueOverdue
                ? 'text-rose-600 dark:text-rose-400 font-medium'
                : dueIsToday
                  ? 'text-accent font-medium'
                  : 'text-ink-muted'
          }`}
          title={dueOverdue ? `已逾期（截止 ${formatShortTime(dueRaw!)}）` : `截止 ${formatShortTime(dueRaw!)}`}
        >
          {dueOverdue ? (
            <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
          ) : (
            <Calendar className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
          )}
          {dueText}
        </span>
      );
    }

    const isConfirmingDelete = confirmDeleteId === obj.object_id;

    return (
      <div
        key={obj.object_id}
        onClick={() => onSelect(obj)}
        onMouseLeave={() => {
          if (isConfirmingDelete) setConfirmDeleteId(null);
        }}
        className={`group relative flex items-start gap-3.5 px-4 py-3 first:rounded-t-xl last:rounded-b-xl cursor-pointer transition-colors hover:bg-surface-muted/55 ${
          stagger ? 'sg-todo-stagger' : ''
        }`}
        style={stagger ? { animationDelay: `${index * 28}ms` } : undefined}
      >
        {/* Tactile Priority-Tinted Checkbox */}
        <button
          type="button"
          aria-label={isClosed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
          onClick={(e) => {
            e.stopPropagation();
            onSetTodoStatus(obj, isClosed ? 'open' : 'done');
          }}
          className={`sg-todo-check mt-[2px] flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[6px] border ${checkboxTone}`}
        >
          {isDone && <Check className="w-3 h-3 stroke-[3]" aria-hidden="true" />}
          {isCancelled && <Ban className="w-2.5 h-2.5" aria-hidden="true" />}
          {isInProgress && <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />}
        </button>

        {/* Body: stacks metadata under title on mobile, flush-right on desktop */}
        <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-start gap-1.5 sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(obj);
                }}
                className={`min-w-0 truncate text-left text-[14.5px] leading-[22px] tracking-normal transition-colors focus-visible:outline-none focus-visible:underline ${
                  isClosed
                    ? 'line-through text-ink-muted/75'
                    : 'text-ink font-medium hover:text-accent'
                }`}
                title={title}
              >
                {title}
              </button>
              {isInProgress && (
                <span className="shrink-0 text-[11.5px] font-medium text-accent whitespace-nowrap">
                  进行中
                </span>
              )}
            </div>
            {notes && (
              <p
                className={`mt-0.5 text-[12.5px] leading-[18px] line-clamp-1 ${
                  isClosed ? 'text-ink-muted/55' : 'text-ink-muted'
                }`}
              >
                {notes}
              </p>
            )}
          </div>

          {/* Unboxed Metadata: stacked below on mobile, flush-right on desktop */}
          {metaSegments.length > 0 && (
            <div
              className={`flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 gap-y-1 sm:mt-[2px] shrink-0 text-[12px] leading-[18px] text-ink-muted transition-opacity duration-150 ${
                isConfirmingDelete ? 'sm:opacity-0' : 'sm:group-hover:opacity-0 sm:group-focus-within:opacity-0'
              }`}
            >
              {metaSegments.map((seg, i) => (
                <React.Fragment key={i}>
                  {i > 0 && (
                    <span className="hidden sm:inline text-ink-muted/30" aria-hidden="true">
                      ·
                    </span>
                  )}
                  {seg}
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        {/* Hover Quick-Action Tray (floats over the right edge without reserving dead space) */}
        <div
          className={`hidden sm:flex items-center gap-0.5 absolute right-3 top-1/2 -translate-y-1/2 rounded-lg border border-line bg-surface px-1 py-0.5 shadow-sm transition-all duration-150 ${
            isConfirmingDelete
              ? 'opacity-100 pointer-events-auto translate-x-0'
              : 'opacity-0 pointer-events-none translate-x-1 group-hover:opacity-100 group-hover:pointer-events-auto group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-x-0'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {isConfirmingDelete ? (
            <>
              <button
                type="button"
                aria-label={`确认删除「${title}」`}
                onClick={() => {
                  setConfirmDeleteId(null);
                  void onDeleteTodo?.(obj);
                }}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                确认删除
              </button>
              <button
                type="button"
                title="取消"
                aria-label="取消删除"
                onClick={() => setConfirmDeleteId(null)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface-muted hover:text-ink transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              {quickActions.map((action) => {
                const ActionIcon = action.icon;
                return (
                  <button
                    key={action.key}
                    type="button"
                    title={action.label}
                    aria-label={`${action.label}「${title}」`}
                    onClick={() => onSetTodoStatus(obj, action.next)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-muted hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
                  >
                    <ActionIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                );
              })}
              {onDeleteTodo && (
                <>
                  <span className="mx-0.5 h-3.5 w-px bg-line/80" aria-hidden="true" />
                  <button
                    type="button"
                    title="删除"
                    aria-label={`删除「${title}」`}
                    onClick={() => setConfirmDeleteId(obj.object_id)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rose-400/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderGroupHeader = (key: TodoGroupKey, label: string, count: number, collapsed: boolean) => {
    const isOverdue = key === 'overdue';
    const isToday = key === 'today';
    return (
      <button
        type="button"
        onClick={() => setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))}
        aria-expanded={!collapsed}
        className="group/hdr flex items-center gap-1.5 px-1 pb-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 rounded-md"
      >
        {collapsed ? (
          <ChevronRight
            className="w-3.5 h-3.5 text-ink-muted/70 group-hover/hdr:text-ink transition-colors"
            aria-hidden="true"
          />
        ) : (
          <ChevronDown
            className="w-3.5 h-3.5 text-ink-muted/70 group-hover/hdr:text-ink transition-colors"
            aria-hidden="true"
          />
        )}
        {isOverdue && (
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500" aria-hidden="true" />
        )}
        <span
          className={`text-[13px] leading-5 font-semibold tracking-normal ${
            isOverdue
              ? 'text-rose-600 dark:text-rose-400'
              : isToday
                ? 'text-accent'
                : key === 'done' || key === 'cancelled'
                  ? 'text-ink-muted'
                  : 'text-ink'
          }`}
        >
          {label}
        </span>
        <span className="ml-0.5 text-[12px] font-normal tabular-nums text-ink-muted/75">
          {count}
        </span>
      </button>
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
          <div className="rounded-xl border border-line bg-surface py-16 px-6 text-center space-y-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-[14.5px] font-semibold text-ink">{data.emptyCopy.title}</p>
              <p className="text-[13px] text-ink-muted max-w-sm mx-auto leading-5">
                {data.emptyCopy.hint}
              </p>
            </div>
            <div className="flex items-center justify-center gap-4 pt-2">
              <button
                type="button"
                onClick={() => quickInputRef.current?.focus()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                添加待办
              </button>
              <button
                type="button"
                onClick={onGoCapture}
                className="text-xs text-ink-secondary hover:text-ink underline-offset-4 hover:underline"
              >
                去记录
              </button>
            </div>
          </div>
        );
      }

      const staggerFor = (index: number) => !isExiting && mode === 'filter' && index < 12;

      if (data.grouped) {
        const groups = buildTodoGroups(data.filtered, new Date());
        let flatIndex = 0;
        return (
          <div className="space-y-6">
            {groups.map((group) => {
              const collapsed = Boolean(collapsedGroups[group.key]);
              const startIndex = flatIndex;
              flatIndex += group.items.length;
              return (
                <section key={group.key} aria-label={`${group.label}分组`}>
                  {renderGroupHeader(group.key, group.label, group.items.length, collapsed)}
                  {!collapsed && (
                    <div className="rounded-xl border border-line bg-surface divide-y divide-line/60 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
                      {group.items.map((obj, idx) =>
                        renderTodoRow(obj, staggerFor(startIndex + idx), startIndex + idx)
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        );
      }

      return (
        <div className="rounded-xl border border-line bg-surface divide-y divide-line/60 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
          {data.filtered.map((obj, index) => renderTodoRow(obj, staggerFor(index), index))}
        </div>
      );
    }

    // Board / Kanban view
    return (
      <div className="overflow-x-auto pb-4">
        <div
          className="grid gap-4 items-start"
          style={{
            gridTemplateColumns: `repeat(${Math.max(1, data.boardColumns.length)}, minmax(272px, 1fr))`,
          }}
        >
          {data.boardColumns.map((col, colIndex) => {
            const doneSubtasks = col.items.reduce((sum, obj) => sum + getSubtaskSummary(obj).done, 0);
            const totalSubtasks = col.items.reduce((sum, obj) => sum + getSubtaskSummary(obj).total, 0);
            const stagger = !isExiting && (mode === 'filter' || mode === 'mode');
            return (
              <section
                key={col.status}
                aria-label={`${col.label}列`}
                className={`rounded-xl bg-surface-muted/55 p-3 space-y-3 min-w-0 border border-line/60 ${
                  stagger ? 'sg-todo-stagger' : ''
                }`}
                style={stagger ? { animationDelay: `${colIndex * 35}ms` } : undefined}
              >
                <header className="flex items-center justify-between gap-2 px-1 pt-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`h-2 w-2 rounded-full shrink-0 ${col.dotClass}`} aria-hidden="true" />
                    <h3 className="text-[13px] font-semibold text-ink truncate">{col.label}</h3>
                    <span className="text-[12px] tabular-nums text-ink-muted/80">
                      {col.items.length}
                    </span>
                  </div>
                  {totalSubtasks > 0 && (
                    <span className="text-[11.5px] text-ink-muted tabular-nums shrink-0">
                      {doneSubtasks}/{totalSubtasks} 子任务
                    </span>
                  )}
                </header>
                {col.items.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line/90 px-3 py-10 text-center text-xs text-ink-muted">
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
    <label className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-ink transition-colors cursor-pointer">
      <span>排序</span>
      <select
        aria-label="待办排序方式"
        value={sortBy}
        onChange={(e) => handleSortChange(e.target.value as TodoSortKey)}
        className="appearance-none bg-transparent pr-1 py-1 text-xs font-medium text-ink-secondary hover:text-ink focus:outline-none focus-visible:underline cursor-pointer"
      >
        <option value="priority">按优先级</option>
        <option value="due">按截止时间</option>
        <option value="updated">按最近更新</option>
      </select>
      <ChevronDown className="w-3.5 h-3.5 -ml-1 opacity-60 pointer-events-none" aria-hidden="true" />
    </label>
  );

  const { dateText, weekdayText } = getTodayHeading();
  const activePriorityOption = PRIORITY_OPTIONS.find((opt) => opt.value === quickPriority);
  const quickDueLabel = formatQuickDueLabel(quickDueDate);
  const activeTotal = counts.all - counts.cancelled;
  const hasDraftTitle = quickTitle.trim().length > 0;

  return (
    <div
      className={`space-y-6 mx-auto transition-[max-width] duration-200 ease-out ${
        viewMode === 'board' ? 'max-w-7xl' : 'max-w-4xl'
      }`}
    >
      {/* Poised Date & Progress Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-[22px] leading-7 font-semibold tracking-normal text-ink">
              {dateText}
            </h2>
            <span className="text-[13.5px] text-ink-muted font-normal">{weekdayText}</span>
          </div>

          {activeTotal > 0 ? (
            <div className="flex items-center gap-3">
              <div
                className="h-1 w-28 rounded-full bg-line overflow-hidden"
                role="progressbar"
                aria-valuenow={counts.completionRate}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="待办完成进度"
              >
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
                  style={{ width: `${counts.completionRate}%` }}
                />
              </div>
              <span className="text-[12px] text-ink-muted tabular-nums">
                已完成 {counts.done}/{activeTotal} · {counts.completionRate}%
              </span>
            </div>
          ) : (
            <p className="text-[12.5px] text-ink-muted">把脑海里的事记下来，一件件清空。</p>
          )}
        </div>

        {/* Quiet Segmented View Switcher + Single Dominant Primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          <div
            className="inline-flex items-center rounded-lg border border-line/80 bg-surface-muted/75 p-0.5"
            role="group"
            aria-label="待办视图模式"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => handleViewModeChange('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[6px] transition-all ${
                viewMode === 'list'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <ListIcon className="w-3.5 h-3.5" aria-hidden="true" />
              列表
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'board'}
              onClick={() => handleViewModeChange('board')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-[6px] transition-all ${
                viewMode === 'board'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
              看板
            </button>
          </div>

          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-[13px] font-medium text-white dark:text-slate-950 hover:bg-accent-hover shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            新建待办
          </button>
        </div>
      </div>

      {/* Filter Underline Tabs + Quiet Inline Sort */}
      <UnderlineTabBar
        items={tabs}
        activeId={statusFilter}
        onChange={handleStatusChange}
        ariaLabel="按待办状态筛选"
        rightSlot={sortControl}
      />

      {/* Sleek Quick-Add Composer with Real Priority & Due-Date Popovers */}
      {viewMode === 'list' && (
        <form
          ref={composerRef}
          onSubmit={handleQuickSubmit}
          className="relative flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-line bg-surface px-4 py-2.5 transition-all focus-within:border-accent/60 focus-within:shadow-[0_6px_20px_-12px_rgba(29,78,79,0.22)] dark:focus-within:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.65)]"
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
                  className="sg-dropdown-enter absolute right-0 top-full z-30 mt-2 w-36 rounded-xl border border-line bg-surface p-1 shadow-lg"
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
                  className="sg-dropdown-enter absolute right-0 top-full z-30 mt-2 w-48 rounded-xl border border-line bg-surface p-1.5 shadow-lg space-y-1"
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

      {/* Main List / Board View with Transitions */}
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
