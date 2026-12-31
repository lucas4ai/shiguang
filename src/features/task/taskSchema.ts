/**
 * 任务对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 135）。
 *
 * 纯数据描述：字段 / 中文选项与语义色 / 标题取值 / 行 id / 看板 & 时间线默认字段 /
 * 写入口（`writeField` → 既有 `onSetState`）。无 JSX、无副作用，可被单测与页面复用。
 *
 * 字段 key 与 task.v1 payload 同名（`permission_scope` / `content` / `artifacts` / `logs`），
 * 兼容旧 `shiguang_columns_<urn|task>` 列偏好迁移。
 */
import {
  SPEC_URNS,
  TASK_PERMISSION_LABELS,
  TASK_PERMISSION_SCOPES,
  TASK_STATES,
  TASK_STATE_LABELS,
  normalizeTaskState,
  taskArtifactsOf,
  taskLogsOf,
  type ShiguangObject,
  type TaskPermissionScope,
  type TaskState,
} from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import { taskPermissionOfObject, taskStateOfObject } from './taskUtils';

const TASK_STATE_TONES: Record<TaskState, 'neutral' | 'info' | 'success' | 'warning' | 'danger'> = {
  queued: 'neutral',
  awaiting_approval: 'warning',
  running: 'info',
  completed: 'success',
  failed: 'danger',
};

export const TASK_STATE_OPTIONS = TASK_STATES.map((state) => ({
  value: state,
  label: TASK_STATE_LABELS[state],
  tone: TASK_STATE_TONES[state],
}));

const TASK_PERMISSION_OPTIONS = TASK_PERMISSION_SCOPES.map((scope: TaskPermissionScope) => ({
  value: scope,
  label: TASK_PERMISSION_LABELS[scope],
}));

export const TASK_FIELDS: ViewFieldDef<ShiguangObject>[] = [
  { key: 'title', label: '标题', kind: 'text', width: 260 },
  {
    key: 'status',
    label: '状态',
    kind: 'status',
    writable: true,
    options: TASK_STATE_OPTIONS,
    display: (obj) => taskStateOfObject(obj as ShiguangObject),
  },
  {
    key: 'permission_scope',
    label: '权限',
    kind: 'enum',
    options: TASK_PERMISSION_OPTIONS,
    display: (obj) => taskPermissionOfObject(obj as ShiguangObject),
  },
  {
    key: 'artifacts',
    label: '产物',
    kind: 'number',
    width: 72,
    display: (obj) => {
      const count = taskArtifactsOf(obj as ShiguangObject).length;
      return count > 0 ? count : null;
    },
  },
  {
    key: 'logs',
    label: '日志',
    kind: 'number',
    width: 72,
    display: (obj) => {
      const count = taskLogsOf(obj as ShiguangObject).length;
      return count > 0 ? count : null;
    },
  },
  { key: 'content', label: '执行目标', kind: 'longtext', maxChars: 60, width: 220 },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', width: 150 },
  { key: 'created_at', label: '创建时间', kind: 'datetime', defaultHidden: true, width: 140 },
  { key: 'summary', label: '摘要', kind: 'longtext', maxChars: 80, defaultHidden: true, width: 200 },
  { key: 'tags', label: '标签', kind: 'tags', defaultHidden: true, width: 150 },
];

export interface TaskSchemaDeps {
  /** 看板跨列拖拽写回状态（既有 App 注入的 onSetState / applyHumanFieldPatch）。 */
  onSetState?: (obj: ShiguangObject, next: TaskState) => void | Promise<void>;
}

export function createTaskSchema(deps: TaskSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const base: ObjectViewSchema<ShiguangObject> = {
    specUrn: SPEC_URNS.TASK,
    label: '任务',
    getId: (obj) => obj.object_id,
    getTitle: (obj) =>
      typeof obj.payload?.title === 'string' && obj.payload.title.trim()
        ? obj.payload.title.trim()
        : '未命名任务',
    getUpdatedAt: (obj) => String(obj.updated_at ?? ''),
    boardField: 'status',
    // task.v1 无 due_at；时间线默认按更新时间排布（DataViewTimeline 支持任意 datetime 字段）。
    timelineField: 'updated_at',
    feedField: 'updated_at',
    fields: TASK_FIELDS,
  };
  if (!deps.onSetState) return base;
  const write = deps.onSetState;
  return {
    ...base,
    writeField: (obj, fieldKey, value) => {
      if (fieldKey === 'status') {
        return write(obj as ShiguangObject, normalizeTaskState(value));
      }
      return undefined;
    },
  };
}

/** 默认（只读）任务 schema：供测试 / 快照复用；页面使用 `createTaskSchema({ onSetState })`。 */
export const taskSchema: ObjectViewSchema<ShiguangObject> = createTaskSchema();
