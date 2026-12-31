import { useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, LayoutGrid, Plus, Table2 } from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type TaskState,
} from '@shiguang/core';
import { TaskBoard } from '../../components/task/TaskBoard';
import { TaskDetailView } from '../../components/task/TaskDetailView';
import {
  CategoryChip,
  EmptyState,
  ListTools,
  ObjectPageShell,
  objectCountText,
  ObjectTable,
  SearchInput,
  SortSelect,
  StatusCell,
  ViewSwitcher,
  type ObjectTableColumn,
  ObjectQuickAdd,
} from '../../components/shared';
import { useObjectFilters } from '../../components/shared/useObjectFilters';
import { filterByQuery } from '../../components/shared/SearchInput';
import { taskArtifactsOf, taskLogsOf, normalizeTaskState, taskPermissionScopeOf, TASK_PERMISSION_LABELS } from '@shiguang/core';
import { formatShortTime, getObjectTitle } from '../../utils/format';
import { DENSITY, MOTION, type ObjectViewOption } from '../../design';
import { isPlainLetterKey, shouldBlockShortcut } from '../../utils/objectShortcuts';
// Importing the module registers the task scope handlers (module-load
// registration survives list-view unmount when ObjectWorkspace owns the detail).
import './scopeHandler';
import {
  isTaskObject,
  sortTasks,
  type TaskPermissionFilter,
  type TaskSortKey,
  type TaskStateFilter,
} from './taskUtils';
import { useObjectFieldConfig } from '../../design/fieldConfig';
import { buildObjectFilterFields, objectFilterValue } from '../../utils/objectFilterFields';
import {
  AppFlowyViewActions,
  AppFlowyViewContent,
  AppFlowyViewToolbar,
  useAppFlowyViewIntegration,
} from '../views';

type TaskViewId = 'list' | 'board';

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
  /** Item 115（P1-3）：一行式复合新建（与表格/看板一致；不跳弹窗）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  /** 去记录页（空状态引导）。 */
  onGoCapture?: () => void;
  /** 打开 App 层元数据档案抽屉（可选）。 */
  onOpenMetadata?: () => void;
  /** 元数据面板是否已打开（三图标组的 aria-pressed / 文案）。 */
  metaPanelOpen?: boolean;
  /** 删除任务（侧边栏三图标组的删除，二次确认后回调 App）。 */
  onDelete?: (obj: ShiguangObject) => void | Promise<void>;
  /** 用 AI 重新整理任务（无 raw_entry_ids 时禁用置灰）。 */
  onReparseObject?: (obj: ShiguangObject) => void | Promise<void>;
  reparseBusy?: boolean;
}

const VIEWS: readonly ObjectViewOption<TaskViewId>[] = [
  { id: 'list', label: '列表', icon: Table2 },
  { id: 'board', label: '看板', icon: LayoutGrid },
];

const TASK_SORT_OPTIONS: ReadonlyArray<{ value: TaskSortKey; label: string }> = [
  { value: 'status', label: '按状态' },
  { value: 'updated', label: '按最近更新' },
  { value: 'created', label: '按创建时间' },
];

const SORT_KEY = 'shiguang_task_sort';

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
  onQuickCreate,
  onGoCapture,
  onOpenMetadata,
  metaPanelOpen,
  onDelete,
  onReparseObject,
  reparseBusy,
}: TaskViewProps) {
  const [quickAddSignal, setQuickAddSignal] = useState(0);
  const quickAdd = onQuickCreate ? (
    <ObjectQuickAdd
      specUrn={SPEC_URNS.TASK}
      onCreate={onQuickCreate}
      onOpenAdvanced={onCreate ? () => onCreate() : undefined}
      focusSignal={quickAddSignal}
    />
  ) : null;
  const handleCreateClick = () => {
    if (onQuickCreate) {
      setQuickAddSignal((value) => value + 1);
      return;
    }
    onCreate?.();
  };
  const tasks = useMemo(() => objects.filter(isTaskObject), [objects]);
  const { config: filterFieldConfig } = useObjectFieldConfig(SPEC_URNS.TASK);
  const filterFields = useMemo(
    () => buildObjectFilterFields(SPEC_URNS.TASK, filterFieldConfig, tasks),
    [filterFieldConfig, tasks]
  );
  const af = useAppFlowyViewIntegration(SPEC_URNS.TASK, VIEWS, filterFields);
  const { viewId, setViewId, animationKey } = af;
  const [searchQuery, setSearchQuery] = useState('');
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
    window.localStorage.setItem(SORT_KEY, sort);
  }, [sort]);


  const filter = useObjectFilters(SPEC_URNS.TASK, filterFields);
  const stateFilter = (filter.values.state ?? 'all') as TaskStateFilter;
  const permissionFilter = (filter.values.permission ?? 'all') as TaskPermissionFilter;
  const setStateFilter = (v: string) => filter.setFilter('state', v);
  const setPermissionFilter = (v: string) => filter.setFilter('permission', v);

  const filtered = useMemo(() => {
    const list = tasks.filter((obj) =>
      filter.matches(obj, (o, key) => objectFilterValue(SPEC_URNS.TASK, o, key))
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
    // In the board view, status columns own the order; keep each column by updated time.
    return sortTasks(base, viewId === 'board' ? 'updated' : sort);
  }, [tasks, sort, viewId, searchQuery, filter.matches]);

  const selected =
    selectedObjectId != null
      ? (tasks.find((obj) => obj.object_id === selectedObjectId) ?? null)
      : null;
  const showDetail = selectedObjectId != null && selected;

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
                  className="text-label text-ink-muted underline-offset-2 hover:text-ink hover:underline"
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
              className="text-label font-medium text-accent hover:underline"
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
          onSetState={onSetState}
        />
      );
    }

    /** 任务多列表格列（对象 UI 反馈 R6）：状态 / 标题 / 权限 / 产物 / 日志 / 更新时间。 */
    const taskColumns: ReadonlyArray<ObjectTableColumn> = [
      {
        key: 'status',
        label: '状态',
        sortValue: (obj) => normalizeTaskState(obj.payload.status),
        render: (obj) => <StatusCell specUrn={obj.spec_urn} status={normalizeTaskState(obj.payload.status)} />,
      },
      {
        key: 'title',
        label: '标题',
        cellTitle: (obj) => getObjectTitle(obj),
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
        key: 'permission',
        label: '权限',
        sortValue: (obj) => taskPermissionScopeOf(obj),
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
        key: 'artifacts',
        label: '产物',
        sortValue: (obj) => taskArtifactsOf(obj).length,
        render: (obj) => {
          const artifacts = taskArtifactsOf(obj);
          return artifacts.length > 0 ? (
            <span className="whitespace-nowrap tabular-nums text-label text-ink-secondary">
              {artifacts.length}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        key: 'logs',
        label: '日志',
        secondary: true,
        render: (obj) => {
          const logs = taskLogsOf(obj);
          return logs.length > 0 ? (
            <span className="whitespace-nowrap tabular-nums text-label text-ink-secondary">
              {logs.length}
            </span>
          ) : (
            <span className="text-ink-muted/50">—</span>
          );
        },
      },
      {
        key: 'updated',
        label: '更新时间',
        sortValue: (obj) => obj.updated_at,
        render: (obj) => (
          <span className="whitespace-nowrap text-label tabular-nums text-ink-muted">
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
                className="w-full rounded-lg border border-line bg-surface px-2 py-2 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:bg-surface-muted/60"
              >
                <span className="flex items-center gap-1.5">
                  <StatusCell specUrn={obj.spec_urn} status={status} />
                  <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                    {getObjectTitle(obj)}
                  </span>
                  <span className="shrink-0 text-meta tabular-nums text-ink-muted">
                    {formatShortTime(obj.updated_at)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <ObjectTable
        specUrn={SPEC_URNS.TASK}
          name="task"
          columns={taskColumns}
          rows={filtered}
          rowKey={(obj) => obj.object_id}
          onRowOpen={onSelect}
        />
      </>
    );
  };

  if (showDetail && selected) {
    return (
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
        metaPanelOpen={metaPanelOpen}
        onDelete={onDelete}
        onReparseObject={onReparseObject}
        reparseBusy={reparseBusy}
      />
    );
  }

  return (
    <ObjectPageShell
      activeFilters={filter.filterChips}
      icon={Cpu}
      label="任务"
      count={objectCountText(filtered.length, tasks.length)}
      views={
        <ViewSwitcher views={af.allViews} activeId={viewId} onChange={setViewId} ariaLabel="任务视图切换" inline 
          rightSlot={
            <AppFlowyViewActions
              specUrn={SPEC_URNS.TASK}
              fields={filterFields}
              activeViewId={viewId}
              label="任务"
              onSwitchView={setViewId}
            />
          }
        />
      }
      tools={
        af.customView ? (
          <AppFlowyViewToolbar
            specUrn={SPEC_URNS.TASK}
            view={af.customView}
            fields={filterFields}
            label="任务"
          />
        ) : (
        <>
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
          sort={
            <SortSelect
              options={TASK_SORT_OPTIONS}
              value={sort}
              onChange={setSort}
              ariaLabel="任务排序方式"
              specUrn={SPEC_URNS.TASK}
            />
          }
          activeCount={filter.activeCount}
            onReset={filter.clearFilters}
          extra={filter.filterNodes}
        />
        </>
        )
      }
      create={
        onCreate ? (
          <button
            type="button"
            onClick={handleCreateClick}
            aria-label="新建任务"
            title="新建任务（⌘/Ctrl+N）"
            className={DENSITY.button.primary}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="sg-page-cta-label">新建任务</span>
          </button>
        ) : undefined
      }
    >
      {af.customView ? (
        <AppFlowyViewContent
          specUrn={SPEC_URNS.TASK}
          label="任务"
          view={af.customView}
          objects={tasks}
          fields={filterFields}
          onSelect={onSelect}
          animationKey={af.animationKey}
        />
      ) : (
        <>

      <div
        key={`${animationKey}::${stateFilter}::${permissionFilter}::${sort}`}
        className={MOTION.viewEnterClass}
      >
        {renderContent()}
      </div>
        </>
      )}
      {quickAdd}
    </ObjectPageShell>
  );
}
