/**
 * 待办页（Item 134 · 阶段 2 DataView 试点）。
 *
 * 瘦身为：数据加载 + 回调装配 + `todoSchema` + `<ObjectPage/>`：
 * - 六视图（表格/看板/画廊/列表/动态/时间线）由 `DataView` 提供，默认内置 + 可新增/重命名/复制/删除；
 * - 内联「添加待办」输入（TodoQuickAdd / QuickAddShell）不再渲染——创建统一走底部 AI composer；
 * - 顶栏「新建待办」打开既有 ObjectFormModal（`onCreate`，§26.1）；
 * - 旧 AppFlowy 六视图入口与 TableConfig / BoardConfig 旧控件不再引用（旧文件保留可回退）；
 * - 快捷筛选条 / 状态计数 / 排序入口在 DataView 统一工具栏内保留。
 */
import { useMemo } from 'react';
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

export function TodoView({ objects, onSelect, onSetTodoStatus, onCreate, onGoCapture }: TodoViewProps) {
  const todos = useMemo(
    () => objects.filter((obj) => obj.spec_urn === SPEC_URNS.TODO && !obj.deleted_at),
    [objects]
  );
  const schema = useMemo(() => createTodoSchema({ onSetTodoStatus }), [onSetTodoStatus]);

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
    />
  );
}
