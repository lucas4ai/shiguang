/**
 * 任务页（Item 135 · v3.0 阶段 3A 对象接入）。
 *
 * 瘦身为：数据过滤 + 回调装配 + `createTaskSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，默认内置 + 可新增/重命名/复制/删除；
 * - 内联新建输入（ObjectQuickAdd / QuickAddShell）不再渲染——创建统一走底部 AI composer；
 * - 顶栏「新建任务」打开既有 ObjectFormModal（`onCreate`，§26.1）；
 * - 旧 AppFlowy 六视图入口与 TableConfig / BoardConfig 旧控件不再引用（旧文件保留可回退）；
 * - 快捷状态 chips + 权限下拉（既有能力）经 `toolbarExtras` 注入统一工具栏；
 * - 详情（selectedObjectId）仍走既有 `TaskDetailView`（授权/取消/状态/产物/日志等能力不丢）。
 */
import { useMemo } from 'react';
import { Cpu } from 'lucide-react';
import {
  normalizeTaskState,
  type BlobRecord,
  type ShiguangObject,
  type TaskState,
} from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import { buildFilterFields } from '../../components/dataview/dataViewModel';
import type { DataViewFilterApi } from '../../components/dataview/DataView';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { TaskDetailView } from '../../components/task/TaskDetailView';
// Importing the module registers the task scope handlers (module-load
// registration survives list-view unmount when ObjectWorkspace owns the detail).
import './scopeHandler';
import { createTaskSchema } from './taskSchema';
import { TaskQuickFilters, type TaskQuickCounts } from './TaskQuickFilters';
import { isTaskObject, taskStateCounts } from './taskUtils';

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
  /** 新建任务（页头按钮打开对象表单弹窗）。 */
  onCreate?: (preset?: { status?: TaskState }) => void;
  /** 旧一行式快速新建回调（阶段 3A 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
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

/** 聚焦底部 AI composer（§26.1 空态「跳到输入框」）；找不到时退回 onGoCapture。 */
function focusBottomComposer(fallback?: () => void): void {
  if (typeof document !== 'undefined') {
    const candidates = [...document.querySelectorAll<HTMLTextAreaElement>('[data-scope-kind] textarea')];
    const visible = candidates.find((el) => el.offsetParent !== null);
    if (visible) {
      visible.focus();
      return;
    }
  }
  fallback?.();
}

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
  metaPanelOpen,
  onDelete,
  onReparseObject,
  reparseBusy,
}: TaskViewProps) {
  const tasks = useMemo(() => objects.filter(isTaskObject), [objects]);
  const schema = useMemo(() => createTaskSchema({ onSetState }), [onSetState]);

  const counts = useMemo<TaskQuickCounts>(() => taskStateCounts(tasks), [tasks]);
  const filterFields = useMemo(() => buildFilterFields(schema, tasks), [schema, tasks]);
  const toolbarExtras = (api: DataViewFilterApi) => (
    <TaskQuickFilters api={api} counts={counts} fields={filterFields} />
  );

  const selected =
    selectedObjectId != null
      ? (tasks.find((obj) => obj.object_id === selectedObjectId) ?? null)
      : null;

  if (selectedObjectId != null && selected) {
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
    <ObjectPage
      schema={schema}
      rows={tasks}
      icon={Cpu}
      countText={objectCountText(tasks.length, tasks.length)}
      onOpen={onSelect}
      onMutate={(obj, fieldKey, value) => {
        if (fieldKey === 'status' && onSetState) {
          return onSetState(obj, normalizeTaskState(value));
        }
        return undefined;
      }}
      onCreate={onCreate ? () => onCreate() : undefined}
      createLabel="新建任务"
      onGoCapture={() => focusBottomComposer(onGoCapture)}
      toolbarExtras={toolbarExtras}
    />
  );
}
