/**
 * 待办对象视图 schema（architecture-v3 §3.3 · design.md §24 · Item 134）。
 *
 * 纯数据描述：字段 / 选项中文标签与语义色 / 标题取值 / 行 id / 看板 & 时间线默认字段 /
 * 写入口（`writeField` → 既有 `onSetTodoStatus`）。无 JSX、无副作用，可被单测与页面复用。
 */
import { SPEC_URNS, type ShiguangObject, type TodoStatus } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import { recurrenceDisplayInfo } from '../../utils/recurrenceDisplay';
import { isTodoClosed, subtaskSummaryOf, todoPriorityOf, todoStatusOf } from './todoUtils';

const todoOverdue = (obj: ShiguangObject): boolean => {
  if (isTodoClosed(todoStatusOf(obj))) return false;
  const raw = obj.payload?.due_at;
  if (typeof raw !== 'string' || !raw.trim()) return false;
  const due = new Date(raw);
  if (Number.isNaN(due.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime();
};

export const TODO_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    writable: true,
    options: [
      { value: 'open', label: '未开始', tone: 'neutral' },
      { value: 'in_progress', label: '进行中', tone: 'info' },
      { value: 'done', label: '已完成', tone: 'success' },
      { value: 'cancelled', label: '已取消', tone: 'neutral' },
    ],
    display: (obj) => todoStatusOf(obj as ShiguangObject),
  },
  {
    key: 'priority',
    label: '优先级',
    kind: 'priority',
    writable: true,
    options: [
      { value: 'high', label: '高', tone: 'danger' },
      { value: 'medium', label: '中', tone: 'warning' },
      { value: 'low', label: '低', tone: 'neutral' },
    ],
    display: (obj) => todoPriorityOf(obj as ShiguangObject),
  },
  { key: 'due_at', label: '截止时间', kind: 'datetime', width: 150 },
  {
    key: 'subtasks',
    label: '子任务',
    kind: 'subtasks',
    width: 92,
    display: (obj) => {
      const summary = subtaskSummaryOf(obj as ShiguangObject);
      return summary.total > 0 ? `${summary.done}/${summary.total}` : null;
    },
  },
  {
    key: 'recurrence',
    label: '循环',
    kind: 'text',
    width: 160,
    maxChars: 24,
    display: (obj) => {
      const info = recurrenceDisplayInfo(
        ((obj as ShiguangObject).payload ?? {}) as Record<string, unknown>
      );
      return info ? info.text : null;
    },
  },
  { key: 'tags', label: '标签', kind: 'tags', defaultHidden: true, width: 150 },
  { key: 'notes', label: '备注', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 140 },
];

export interface TodoSchemaDeps {
  /** 看板跨列拖拽写回状态（既有 App 注入的 onSetTodoStatus）。 */
  onSetTodoStatus?: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
}

export function createTodoSchema(deps: TodoSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const base: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.TODO,
    label: '待办',
    getId: (obj) => obj.object_id,
    getTitle: (obj) => String(obj.payload?.title ?? '未命名待办'),
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'status',
    timelineField: 'due_at',
    feedField: 'updated_at',
    fields: TODO_FIELDS,
    filterOnlyFields: [
      {
        key: 'overdue',
        label: '已逾期',
        kind: 'derived',
        display: (obj) => todoOverdue(obj as ShiguangObject),
      },
    ],
  };
  if (!deps.onSetTodoStatus) return base;
  const write = deps.onSetTodoStatus;
  return {
    ...base,
    writeField: (obj, fieldKey, value) => {
      if (fieldKey === 'status') {
        return write(obj as ShiguangObject, value as TodoStatus);
      }
      return undefined;
    },
  };
}

/** 默认（只读）待办 schema：供测试 / 快照复用；页面使用 `createTodoSchema({ onSetTodoStatus })`。 */
export const todoSchema: ObjectViewSchema<ShiguangObject> = createTodoSchema();
