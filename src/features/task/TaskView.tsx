import { useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, LayoutGrid, Plus, Table2 } from 'lucide-react';
import {
  SPEC_URNS,
  TASK_STATES,
  type BlobRecord,
  type ShiguangObject,
  type TaskState,
} from '@shiguang/core';
import { TaskBoard } from '../../components/task/TaskBoard';
import { TaskDetailView } from '../../components/task/TaskDetailView';
import {
  CategoryChip,
  CountLine,
  EmptyState,
  ListTools,
  ObjectPageHeader,
  ObjectTable,
  SearchInput,
  SortSelect,
  StatusCell,
  ViewSwitcher,
  type ObjectTableColumn,
} from '../../components/shared';
import { filterByQuery } from '../../components/shared/SearchInput';
import { taskArtifactsOf, taskLogsOf, normalizeTaskState, taskPermissionScopeOf, TASK_PERMISSION_LABELS } from '@shiguang/core';
import { formatShortTime, getObjectTitle } from '../../utils/format';
import { UnderlineTabBar } from '../../components/UnderlineTabBar';
import { DENSITY, MOTION, useObjectView, type ObjectViewOption } from '../../design';
import { isPlainLetterKey, shouldBlockShortcut } from '../../utils/objectShortcuts';
// Importing the module registers the task scope handlers (module-load
// registration survives list-view unmount when ObjectWorkspace owns the detail).
import './scopeHandler';
import {
  TASK_PERMISSION_FILTERS,
  TASK_STATE_FILTERS,
  isTaskObject,
  matchesTaskPermissionFilter,
  matchesTaskStateFilter,
  sortTasks,
  taskPermissionCounts,
  taskStateCounts,
  type TaskPermissionFilter,
  type TaskSortKey,
  type TaskStateFilter,
} from './taskUtils';

type TaskViewId = 'list' | 'board';

const TASK_SORT_OPTIONS: ReadonlyArray<{ value: TaskSortKey; label: string }> = [
  { value: 'status', label: '状态优先' },
  { value: 'updated', label: '最近更新' },
  { value: 'created', label: '最近创建' },
];

export interface TaskViewProps {
  objects: ShiguangObject[];
  blobsById: Record<string, BlobRecord>;
  /** 打开一条任务（行 / 卡片点击）。 */
  onSelect: (obj: ShiguangObject) => void;
  /**
   * 当前详情对象 id（可选）。传入时任务详情页内嵌在本视图中渲染；
   * 缺省（undefined）时仅渲染列表，onSelect 冒泡给宿主（如 ObjectWorkspace）。
   */
  selectedObjectId?: string | null;
  /** 详情页返回列表。 */
  onBack?: () => void;
  /** 授权并继续执行（等价现有 handleApproveTask）。 */
  onApproveTask?: (obj: ShiguangObject) => void | Promise<void>;
  /** 取消待授权任务（写 status:'failed' + error_message:'用户取消'）。 */
  onCancelTask?: (obj: ShiguangObject) => void | Promise<void>;
  /** 显式设置任务状态（含 completed_at 派生；建议接 applyHumanFieldPatch）。 */
  onSetState?: (obj: ShiguangObject, next: TaskState) => void | Promise<void>;
  /** 详情字段保存（同 ObjectWorkspace 的 onSaveField）。缺省时详情只读。 */
  onSaveField?: (obj: ShiguangObject, path: string, value: unknown) => Promise<void>;
  /** 详情标签保存。 */
  onSaveTags?: (obj: ShiguangObject, tags: string[]) => Promise<void>;
  /** 新建任务（页头按钮 / 空状态 / 看板列头「+」按列状态预填 status）。 */
  onCreate?: (preset?: { status?: TaskState }) => void;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
  /** 打开 App 层元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
}

const VIEWS: readonly ObjectViewOption<TaskViewId>[] = [
  { id: 'list', label: '列表', icon: Table2 },
  { id: 'board', label: '看板', icon: LayoutGrid },
];

const STATE_FILTER_KEY = 'shiguang_task_state_filter';
const PERMISSION_FILTER_KEY = 'shiguang_task_permission_filter';
const SORT_KEY = 'shiguang_task_sort';

function readStateFilter(): TaskStateFilter {
  if (typeof window === 'undefined') return 'all';
  const saved = window.localStorage.getItem(STATE_FILTER_KEY);
  return saved === 'all' || TASK_STATES.includes(saved as TaskState)
    ? (saved as TaskStateFilter)
    : 'all';
}

function readPermissionFilter(): TaskPermissionFilter {
  if (typeof window === 'undefined') return 'all';
  const saved = window.localStorage.getItem(PERMISSION_FILTER_KEY);
  return TASK_PERMISSION_FILTERS.some((f) => f.id === saved)
    ? (saved as TaskPermissionFilter)
    : 'all';
}

function readSort(): TaskSortKey {
  if (typeof window === 'undefined') return 'status';
  const saved = window.localStorage.getItem(SORT_KEY);
  return saved === 'created' || saved === 'updated' ? saved : 'status';
}

/**
 * 任务对象视图（对标 Linear 状态流转 + GitHub Issues 状态筛选 / 可追溯产物）:
 * - 列表（默认）：紧凑行（StatusBadge + 标题 + permission_scope / 产物数 / 日志数 / 时间），
 *   `awaiting_approval` 行以 warning 左边框与「待授权」提示突出。
 * - 看板：按 5 态分列（可横向滚动），列头计数，卡片显示 content 摘要 / 产物数。
 * - 筛选：status 快速筛选（全部 + 5 态，带计数）+ permission_scope 下拉 / 行内 MetaChip 点击。
 * - 详情内嵌：content 突出呈现、产物列表、执行日志时间线、授权执行与标记完成/失败。
 * - 模块加载时注册任务专属 ScopeActionHandler（见 `./scopeHandler`）。
 */
export default function TaskView({
  objects,
  blobsById,
  onSelect,
  selectedObjectId,
  onBack,
  onApproveTask,
  onCancelTask,
  onSetState,
  onSaveField,
  onSaveTags,
  onCreate,
  onGoCapture,
  onOpenMetadata,
}: TaskViewProps) {
  const { viewId, setViewId, animationKey } = useObjectView<TaskViewId>(SPEC_URNS.TASK, VIEWS);
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<TaskStateFilter>(readStateFilter);
  const [permissionFilter, setPermissionFilter] =
    useState<TaskPermissionFilter>(readPermissionFilter);
  const [sort, setSort] = useState<TaskSortKey>(readSort);
  const rootRef = useRef<HTMLDivElement>(null);

  // P1-10（grill-log #2）：视图切换键统一为 `V`（globalShortcuts 循环点视图条）；
  // ⌘/Ctrl+B 双绑已删，只归 ProgressiveSidebar 的侧栏折叠。
  // 详情页隐藏了视图条 → 全局循环找不到 tab：这里补一个本视图的直接循环，
  // 让 `V` 在列表 ⇄ 看板之间仍然可用（守卫同 objectShortcuts：输入框 / 合成期屏蔽）。
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPlainLetterKey(e, 'v')) return;
      const target = e.target as HTMLElement | null;
      if (shouldBlockShortcut(e, target)) return;
      // 视图条可见时让 globalShortcuts 的循环负责（避免一次按键切两档）。
      const switcher = rootRef.current?.querySelector('[aria-label="任务视图切换"]');
      if (switcher && switcher.getClientRects().length > 0) return;
      // 详情页：视图条被隐藏，只有本视图还挂在 DOM 里才接管。
      const root = rootRef.current;
      if (!root || root.getClientRects().length === 0) return;
      e.preventDefault();
      setViewId(viewId === 'board' ? 'list' : 'board');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setViewId, viewId]);

  useEffect(() => {
    window.localStorage.setItem(STATE_FILTER_KEY, stateFilter);
  }, [stateFilter]);

  useEffect(() => {
    window.localStorage.setItem(PERMISSION_FILTER_KEY, permissionFilter);
  }, [permissionFilter]);

  useEffect(() => {
    window.localStorage.setItem(SORT_KEY, sort);
  }, [sort]);

  const tasks = useMemo(() => objects.filter(isTaskObject), [objects]);
  const stateCounts = useMemo(() => taskStateCounts(tasks), [tasks]);
  const permissionCounts = useMemo(() => taskPermissionCounts(tasks), [tasks]);

  const filtered = useMemo(() => {
    const list = tasks.filter(
      (obj) =>
        matchesTaskStateFilter(obj, stateFilter) &&
        matchesTaskPermissionFilter(obj, permissionFilter)
    );
    // 页内搜索（P2-3）：标题 / 权限 / 产物名 / 日志行。
    const base = list.filter((obj) =>
      filterByQuery([obj], searchQuery, (item) =>
        [
          String(item.payload?.title ?? ''),
          String(item.payload?.permission_scope ?? ''),
          ...taskArtifactsOf(item).map((a) => a.name),
          ...(taskLogsOf(item).slice(-20) as string[]),
        ].join(' ')
      ).length > 0
    );
    const sorted = sortTasks(base, sort);
    // In the board view, status columns own the order; keep each column by updated time.
    return viewId === 'board' ? sortTasks(list, 'updated') : sorted;
  }, [tasks, stateFilter, permissionFilter, sort, viewId, searchQuery]);

  const selected =
    selectedObjectId != null
      ? (tasks.find((obj) => obj.object_id === selectedObjectId) ?? null)
      : null;
  const showDetail = selectedObjectId != null && selected;

  const filterTabs = TASK_STATE_FILTERS.map((f) => ({
    id: f.id,
    label: f.label,
    count: stateCounts[f.id],
  }));

  const filterControls = (
    <div className="flex flex-col gap-2">
      <label className="flex w-full items-center justify-between gap-2 text-xs text-ink-muted">
        权限
        <select
          aria-label="按权限范围筛选任务"
          value={permissionFilter}
          onChange={(e) => setPermissionFilter(e.target.value as TaskPermissionFilter)}
          className="h-11 sm:h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-xs text-ink focus:border-accent focus:outline-none"
        >
          {TASK_PERMISSION_FILTERS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label} ({permissionCounts[f.id]})
            </option>
          ))}
        </select>
      </label>
      {viewId === 'list' && (
        <SortSelect
          options={TASK_SORT_OPTIONS}
          value={sort}
          onChange={setSort}
          ariaLabel="任务排序方式"
          specUrn={SPEC_URNS.TASK}
        />
      )}
    </div>
  );

  const isFiltered = stateFilter !== 'all' || permissionFilter !== 'all';

  const renderContent = () => {
    if (filtered.length === 0) {
      return tasks.length === 0 ? (
        <EmptyState
          icon={Cpu}
          title="还没有任务"
          description="把要 AI 执行的活派成任务。"
          action={
            <>
              {onGoCapture && (
                <button
                  type="button"
                  onClick={onGoCapture}
                  className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  去记录
                </button>
              )}
            </>
          }
        />
      ) : (
        <EmptyState
          icon={Cpu}
          title="没有符合当前筛选的任务"
          description="换个状态或权限筛选看看。"
          action={
            <button
              type="button"
              onClick={() => {
                setStateFilter('all');
                setPermissionFilter('all');
              }}
              className="text-xs font-medium text-accent hover:underline"
            >
              查看全部任务
            </button>
          }
        />
      );
    }

    if (viewId === 'board') {
      return (
        <TaskBoard
          objects={filtered}
          onSelect={onSelect}
          onCreateInStatus={onCreate ? (status) => onCreate({ status }) : undefined}
        />
      );
    }

    /** 任务多列表格列（对象 UI 反馈 R6）：状态 / 标题 / 权限 / 产物 / 日志 / 更新时间。 */
    const taskColumns: ReadonlyArray<ObjectTableColumn> = [
      {
        label: '状态',
        render: (obj) => <StatusCell specUrn={obj.spec_urn} status={normalizeTaskState(obj.payload.status)} />,
      },
      {
        label: '标题',
        render: (obj) => (
          <span
            className={`min-w-0 truncate font-medium ${
              normalizeTaskState(obj.payload.status) === 'completed' ? 'text-ink-muted' : 'text-ink'
            }`}
            title={getObjectTitle(obj)}
          >
            {getObjectTitle(obj)}
          </span>
        ),
      },
      {
        label: '权限',
        render: (obj) => {
          const permission = taskPermissionScopeOf(obj);
          return permission ? (
            <CategoryChip title={`权限范围：${TASK_PERMISSION_LABELS[permission]}`}>
              {TASK_PERMISSION_LABELS[permission]}
            </CategoryChip>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        label: '产物',
        render: (obj) => {
          const artifacts = taskArtifactsOf(obj);
          return artifacts.length > 0 ? (
            <span className="whitespace-nowrap tabular-nums text-[12px] text-ink-secondary">
              {artifacts.length}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        label: '日志',
        render: (obj) => {
          const logs = taskLogsOf(obj);
          return logs.length > 0 ? (
            <span className="whitespace-nowrap tabular-nums text-[12px] text-ink-secondary">
              {logs.length}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        label: '更新时间',
        render: (obj) => (
          <span className="whitespace-nowrap text-[12px] tabular-nums text-ink-muted">
            {formatShortTime(obj.updated_at)}
          </span>
        ),
      },
    ];

    return (
      <>
        {/* 手机端紧凑卡片降级（<md）。 */}
        <div className="space-y-1.5 md:hidden" data-task-table-cards>
          {filtered.map((obj) => {
            const status = normalizeTaskState(obj.payload.status);
            return (
              <button
                key={obj.object_id}
                type="button"
                data-object-row={obj.object_id}
                onClick={() => onSelect(obj)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
              >
                <span className="flex items-center gap-2">
                  <StatusCell specUrn={obj.spec_urn} status={status} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
                    {getObjectTitle(obj)}
                  </span>
                  <span className="shrink-0 text-[12px] tabular-nums text-ink-muted">
                    {formatShortTime(obj.updated_at)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <ObjectTable
          name="task"
          columns={taskColumns}
          rows={filtered}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
        />
      </>
    );
  };

  return (
    <div ref={rootRef} className={DENSITY.sectionGap}>
      <ObjectPageHeader
        icon={Cpu}
        title="任务"
        descriptionTitle="异步受控执行：状态列流转、权限边界清晰，执行产物与日志全程可追溯。"
        views={
          !showDetail ? (
            <ViewSwitcher
              views={VIEWS}
              activeId={viewId}
              onChange={setViewId}
              ariaLabel="任务视图切换"
              inline
            />
          ) : undefined
        }
        actions={
          onCreate ? (
            <button
              type="button"
              onClick={() => onCreate()}
              aria-label="新建任务"
              title="新建任务"
              className={DENSITY.button.primary}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="sg-page-cta-label">新建任务</span>
            </button>
          ) : undefined
        }
      />

      {showDetail && selected ? (
        <TaskDetailView
          key={selected.object_id}
          obj={selected}
          blobsById={blobsById}
          onBack={onBack ?? (() => onSelect(selected))}
          onApproveTask={onApproveTask}
          onCancelTask={onCancelTask}
          onSetState={onSetState}
          onSaveField={onSaveField}
          onSaveTags={onSaveTags}
          onOpenMetadata={onOpenMetadata}
        />
      ) : (
        <>
          <UnderlineTabBar
            items={filterTabs}
            activeId={stateFilter}
            onChange={(id) => setStateFilter(id as TaskStateFilter)}
            ariaLabel="按任务状态筛选"
            rightSlot={
              <ListTools
                name="task"
                search={
                  <SearchInput
                    value={searchQuery}
                    onChange={setSearchQuery}
                    ariaLabel="在任务中搜索"
                    name="task"
                    resultAnnouncement={`任务：${filtered.length} 条`}
                    onClear={() => setSearchQuery('')}
                  />
                }
                extra={filterControls}
              />
            }
          />
          <CountLine
            total={tasks.length}
            shown={filtered.length}
            unit="条任务"
            extra={
              isFiltered ? (
                <span>
                  {TASK_STATE_FILTERS.find((f) => f.id === stateFilter)?.label} ·{' '}
                  {TASK_PERMISSION_FILTERS.find((f) => f.id === permissionFilter)?.label}
                </span>
              ) : undefined
            }
            onClearFilter={
              isFiltered
                ? () => {
                    setStateFilter('all');
                    setPermissionFilter('all');
                  }
                : undefined
            }
            name="task"
          />
          <div key={`${animationKey}::${stateFilter}::${permissionFilter}::${sort}`} className={MOTION.viewEnterClass}>
            {renderContent()}
          </div>
        </>
      )}
    </div>
  );
}
