/**
 * 待办页（Item 134 · 阶段 2 DataView 试点）。
 *
 * 瘦身为：数据加载 + 回调装配 + `todoSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，默认内置 + 可新增/重命名/复制/删除；
 * - 内联「添加待办」输入（旧内联快捷输入）不再渲染——创建统一走底部 AI composer；
 * - 顶栏「新建待办」打开既有 ObjectFormModal（`onCreate`，§26.1）；
 * - 旧 AppFlowy 六视图入口与 TableConfig / BoardConfig 旧控件不再引用（旧文件保留可回退）；
 * - 快捷筛选条 / 状态计数 / 排序入口在 DataView 统一工具栏内保留；
 * - Item 155（阶段 2G hook 注入）：`createTodoSchema({ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded })`
 *   → 标题列行内完成勾选（写状态）+ 子任务展开按钮；展开后的子任务列表（`SubtaskList`，含重命名）
 *   由本视图经 `headerStrip` 渲染（DataView 尚无行内展开槽位，见 ui-item155-acceptance.md）。
 */
import { useCallback, useMemo, useState } from 'react';
import { CheckSquare } from 'lucide-react';
import {
  SPEC_URNS,
  type BlobRecord,
  type ShiguangObject,
  type TodoStatus,
} from '@shiguang/core';
import { ObjectPage } from '../ObjectPage';
import { buildFilterFields } from '../../components/dataview/dataViewModel';
import type { DataViewFilterApi } from '../../components/dataview/DataView';
import { objectCountText } from '../../components/shared/ObjectPageShell';
import { SubtaskList, subtasksOfObject } from '../../components/todo/SubtaskList';
// Side-effect import: registers the todo scope handlers at module load so
// they also cover todo detail pages (where the list view is not mounted).
import './scopeHandler';
import { todoStatusOf } from './todoUtils';
import { createTodoSchema } from './todoSchema';
import { TodoQuickFilters, type TodoQuickCounts } from './TodoQuickFilters';

export interface TodoViewProps {
  objects: ShiguangObject[];
  blobsById?: Record<string, BlobRecord>;
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask?: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  onRenameSubtask?: (obj: ShiguangObject, subtaskId: string, text: string) => void | Promise<void>;
  onDeleteTodo?: (obj: ShiguangObject) => void | Promise<void>;
  /** 顶栏「新建待办」→ 打开 ObjectFormModal。 */
  onCreate: () => void;
  /** 旧一行式快速新建回调（阶段 2 起不再渲染内联输入；保留以兼容 App 既有 props）。 */
  onQuickCreate?: (payload: Record<string, unknown>, tags: string[]) => void | Promise<void>;
  onGoCapture: () => void;
}

/** 聚焦底部 AI composer（§26.1 空态「跳到输入框」）；找不到时退回 onGoCapture。 */
function focusBottomComposer(fallback: () => void): void {
  if (typeof document !== 'undefined') {
    const candidates = [...document.querySelectorAll<HTMLTextAreaElement>('[data-scope-kind] textarea')];
    const visible = candidates.find((el) => el.offsetParent !== null);
    if (visible) {
      visible.focus();
      return;
    }
  }
  fallback();
}

export function TodoView({
  objects,
  onSelect,
  onSetTodoStatus,
  onToggleSubtask,
  onRenameSubtask,
  onCreate,
  onGoCapture,
}: TodoViewProps) {
  const todos = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at),
    [objects]
  );
  // 子任务展开态（Item 155）：行内展开按钮（schema.renderTitleLeading）与本视图展开区共享同一状态。
  const [expandedSubtasks, setExpandedSubtasks] = useState<Set<string>>(() => new Set());
  const isSubtasksExpanded = useCallback(
    (obj: ShiguangObject) => expandedSubtasks.has(obj.object_id),
    [expandedSubtasks]
  );
  const onToggleSubtasks = useCallback((obj: ShiguangObject) => {
    setExpandedSubtasks((prev) => {
      const next = new Set(prev);
      if (next.has(obj.object_id)) next.delete(obj.object_id);
      else next.add(obj.object_id);
      return next;
    });
  }, []);
  const schema = useMemo(
    () => createTodoSchema({ onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded }),
    [onSetTodoStatus, onToggleSubtasks, isSubtasksExpanded]
  );

  const counts = useMemo<TodoQuickCounts>(() => {
    const base: TodoQuickCounts = { all: todos.length, active: 0, in_progress: 0, done: 0, cancelled: 0 };
    for (const obj of todos) {
      const status = todoStatusOf(obj);
      if (status === 'open' || status === 'in_progress') base.active += 1;
      if (status === 'in_progress') base.in_progress += 1;
      if (status === 'done') base.done += 1;
      if (status === 'cancelled') base.cancelled += 1;
    }
    return base;
  }, [todos]);

  const filterFields = useMemo(() => buildFilterFields(schema, todos), [schema, todos]);

  const toolbarExtras = (api: DataViewFilterApi) => (
    <TodoQuickFilters api={api} counts={counts} fields={filterFields} />
  );

  // 展开后的子任务列表（保留既有勾选 / 就地重命名能力；由 app 注入的 onToggleSubtask / onRenameSubtask 承担）。
  const expandedRows = useMemo(
    () => todos.filter((obj) => expandedSubtasks.has(obj.object_id) && subtasksOfObject(obj).length > 0),
    [todos, expandedSubtasks]
  );
  const subtaskPanel =
    expandedRows.length > 0 && onToggleSubtask ? (
      <div
        data-todo-subtask-panel
        className="mb-2 max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-line bg-surface px-2 py-1.5"
      >
        {expandedRows.map((obj) => {
          const title = String(obj.payload?.title ?? '未命名待办');
          return (
            <div key={obj.object_id} data-todo-subtask-panel-row={obj.object_id} className="space-y-0.5">
              <p className="truncate text-label font-medium text-ink-muted">{title}</p>
              <SubtaskList
                subtasks={subtasksOfObject(obj)}
                onToggle={(id) => void onToggleSubtask(obj, id)}
                onRename={
                  onRenameSubtask ? (id, text) => void onRenameSubtask(obj, id, text) : undefined
                }
                size="compact"
              />
            </div>
          );
        })}
      </div>
    ) : null;

  return (
    <ObjectPage
      schema={schema}
      rows={todos}
      icon={CheckSquare}
      countText={objectCountText(todos.length, todos.length)}
      onOpen={onSelect}
      onMutate={(obj, fieldKey, value) => {
        if (fieldKey === 'status') return onSetTodoStatus(obj, value as TodoStatus);
        return undefined;
      }}
      onCreate={onCreate}
      createLabel="新建待办"
      onGoCapture={() => focusBottomComposer(onGoCapture)}
      toolbarExtras={toolbarExtras}
      headerStrip={subtaskPanel ?? undefined}
    />
  );
}
