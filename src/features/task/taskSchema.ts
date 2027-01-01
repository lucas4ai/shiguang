/**
 * 任务对象视图 schema（architecture-v3 §3.2 · design.md §24 · Item 135 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook：
 * - 字段：标题 / 状态 / 权限 / 产物（计数）/ 日志（计数）/ 执行目标 / 更新时间 / 标签（默认可见）
 *   + 创建时间 / 摘要 / 完成时间 / 提醒时间 / 请求方 / 预估耗时 / 运行耗时 / 授权原因 / 错误信息；
 * - 搜索补充 `searchText`：产物名 + 日志（近 20 条）+ 权限（原文与中文标签）+ 摘要 / 错误信息（修复
 *   「产物名 / 日志 / 权限原值」实测 0 命中）；
 * - 展示 hook：完成态标题弱化（`renderFieldAffix('title')` 返回弱化文本，仅颜色/线不改字号）；
 * - 旧键别名：`permission → permission_scope`、`state → status`、`updated → updated_at`。
 *
 * 字段 key 与 task.v1 payload 同名（`permission_scope` / `content` / `artifacts` / `logs`）。
 */
import { createElement, type ReactNode } from 'react';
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
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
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

function textOf(obj: ShiguangObject, key: string): string | null {
  const raw = obj.payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

/** 标题态：completed → 弱化 + 删除线（只改颜色/线，不改字号）。 */
export function taskTitleToneOf(obj: ShiguangObject): 'closed' | 'open' {
  return taskStateOfObject(obj) === 'completed' ? 'closed' : 'open';
}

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
  { key: 'tags', label: '标签', kind: 'tags', width: 150 },
  { key: 'created_at', label: '创建时间', kind: 'datetime', defaultHidden: true, width: 140 },
  { key: 'summary', label: '摘要', kind: 'longtext', maxChars: 80, defaultHidden: true, width: 200 },
  { key: 'completed_at', label: '完成时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'requested_by', label: '请求方', kind: 'text', maxChars: 16, defaultHidden: true, width: 110, display: (obj) => textOf(obj as ShiguangObject, 'requested_by') ?? undefined },
  {
    key: 'estimate_minutes',
    label: '预估耗时（分）',
    kind: 'number',
    defaultHidden: true,
    width: 110,
  },
  { key: 'runtime', label: '运行耗时', kind: 'text', maxChars: 16, defaultHidden: true, width: 100, display: (obj) => textOf(obj as ShiguangObject, 'runtime') ?? undefined },
  { key: 'approval_reasons', label: '授权原因', kind: 'tags', defaultHidden: true, width: 150 },
  { key: 'error_message', label: '错误信息', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200, display: (obj) => textOf(obj as ShiguangObject, 'error_message') ?? undefined },
];

export interface TaskSchemaDeps {
  /** 看板跨列拖拽写回状态（既有 App 注入的 onSetState / applyHumanFieldPatch）。 */
  onSetState?: (obj: ShiguangObject, next: TaskState) => void | Promise<void>;
}

/** 搜索补充：产物名 + 日志（近 20 条）+ 权限（原值 + 中文标签）+ 摘要 / 错误信息 / 授权原因。 */
export function taskSearchTextOf(obj: ShiguangObject): string {
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  for (const artifact of taskArtifactsOf(obj)) {
    if (artifact.name) parts.push(artifact.name);
    if (artifact.kind) parts.push(artifact.kind);
  }
  for (const line of taskLogsOf(obj).slice(-20)) {
    if (typeof line === 'string' && line.trim()) parts.push(line.trim());
  }
  const scope = taskPermissionOfObject(obj);
  if (scope) {
    const label = TASK_PERMISSION_LABELS[scope as TaskPermissionScope];
    if (label) parts.push(label);
  }
  for (const key of ['permission_scope', 'summary', 'error_message', 'requested_by', 'runtime'] as const) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) parts.push(v.trim());
  }
  if (Array.isArray(p.approval_reasons)) {
    for (const reason of p.approval_reasons) {
      if (typeof reason === 'string' && reason.trim()) parts.push(reason.trim());
    }
  }
  return parts.join(' ');
}

export function createTaskSchema(deps: TaskSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const write = deps.onSetState;
  const renderFieldAffix = (
    fieldKey: string,
    obj: ShiguangObject,
    _ctx: FieldDisplayContext
  ): ReactNode | null => {
    if (fieldKey !== 'title') return null;
    if (taskTitleToneOf(obj) !== 'closed') return null;
    const title =
      typeof obj.payload?.title === 'string' && obj.payload.title.trim()
        ? obj.payload.title.trim()
        : '未命名任务';
    return createElement(
      'span',
      {
        'data-title-closed': 'true',
        // Item 159：完成态只改颜色/线（弱化），字重仍为表格主列 14/500（§21.3.1）。
        'data-field-affix': 'title-closed',
        className: 'inline-block min-w-0 max-w-full truncate font-medium text-ink-muted line-through',
        title,
      },
      title
    );
  };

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
    defaultViews: ['table'],
    legacyKeyAliases: { permission: 'permission_scope', state: 'status', updated: 'updated_at' },
    groupableFields: ['status', 'permission_scope'],
    writableFields: write ? ['status'] : [],
    searchText: taskSearchTextOf,
    renderFieldAffix,
  };
  if (!write) return base;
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
