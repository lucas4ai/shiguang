/**
 * 待办对象视图 schema（architecture-v3 §3.3 · design.md §24 · Item 134 / Item 149 阶段 1B）。
 *
 * 纯数据描述 + 声明的展示 hook（`renderTitleLeading` / `renderFieldAffix`）：
 * 字段 / 选项中文标签与语义色 / 标题取值 / 行 id / 看板 & 时间线默认字段 /
 * 写入口（`writeField` → 既有 `onSetTodoStatus`）/ 旧键别名 / 搜索补充。
 *
 * 展示 hook 只产出纯展示标记（React.createElement，无 store 读写）：
 * - `renderTitleLeading`：行内完成勾选（`ObjectCheckbox`）+ 子任务展开按钮（需要页面注入
 *   `onToggleSubtasks` / `isSubtasksExpanded`；缺省只渲染只读勾选框）；
 * - `renderFieldAffix`：`title` 完成态删除线弱化（仅颜色/线，不改字号）、`due_at` 逾期 / 临近
 *   emphasis、`recurrence` 循环图标 + 下次时间；返回 null 时回退纯 `fieldDisplay` 输出。
 *
 * 字段完整性（design.md §24.5.1）：spec 全字段（含 started_at / completed_at / cancelled_at /
 * reminder_at / recurrence_rule / location）均进 schema.fields；`overdue` 恢复三态派生筛选项。
 */
import { createElement, type ReactNode } from 'react';
import { ChevronRight, Repeat } from 'lucide-react';
import { SPEC_URNS, type ShiguangObject, type TodoStatus } from '@shiguang/core';
import type { ObjectViewSchema, ViewFieldDef } from '../../components/dataview/types';
import type { FieldDisplayContext } from '../../utils/fieldDisplay';
import { formatDueMeta } from '../../utils/format';
import { recurrenceDisplayInfo } from '../../utils/recurrenceDisplay';
import { ObjectCheckbox } from '../../components/shared/ObjectCheckbox';
import {
  isTodoClosed,
  nextTodoStatusFromCheckbox,
  subtaskSummaryOf,
  todoPriorityOf,
  todoStatusOf,
} from './todoUtils';

/** 派生逾期三态（design.md §24.5.1：恢复旧 `overdue=overdue|upcoming|none` 口径）。 */
export type TodoOverdueState = 'overdue' | 'upcoming' | 'none';

export const TODO_OVERDUE_OPTIONS: Array<{ value: TodoOverdueState; label: string; tone: 'danger' | 'success' | 'neutral' }> = [
  { value: 'overdue', label: '已逾期', tone: 'danger' },
  { value: 'upcoming', label: '未逾期', tone: 'success' },
  { value: 'none', label: '无截止', tone: 'neutral' },
];

/** 逾期三态（终态待办不算逾期；无截止 → none）。 */
export function todoOverdueStateOf(obj: ShiguangObject, now: Date = new Date()): TodoOverdueState {
  const raw = obj.payload?.due_at;
  if (typeof raw !== 'string' || !raw.trim()) return 'none';
  const due = new Date(raw);
  if (Number.isNaN(due.getTime())) return 'none';
  if (isTodoClosed(todoStatusOf(obj))) return 'upcoming';
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return due.getTime() < today.getTime() ? 'overdue' : 'upcoming';
}

/** 截止时间语义色档（⚠ 阶段 2 注入：字段单元格 tone 用；未终态才提示）。 */
export type TodoDueTone = 'overdue' | 'soon' | 'normal';

export function todoDueToneOf(obj: ShiguangObject, now: Date = new Date()): TodoDueTone {
  if (isTodoClosed(todoStatusOf(obj))) return 'normal';
  const raw = obj.payload?.due_at;
  if (typeof raw !== 'string' || !raw.trim()) return 'normal';
  const meta = formatDueMeta(raw, now);
  if (!meta) return 'normal';
  if (meta.overdue) return 'overdue';
  if (meta.soon) return 'soon';
  return 'normal';
}

/** 标题态（完成 / 取消 = closed → 删除线 + 弱化，只改颜色/线不改字号）。 */
export function todoTitleToneOf(obj: ShiguangObject): 'closed' | 'open' {
  return isTodoClosed(todoStatusOf(obj)) ? 'closed' : 'open';
}

function recurrenceTextOf(obj: ShiguangObject, now?: Date): string | null {
  const info = recurrenceDisplayInfo((obj.payload ?? {}) as Record<string, unknown>, now ?? new Date());
  if (!info) return null;
  if (!info.nextShort) return info.text;
  const head = info.text.split(' ')[0] ?? info.text;
  return `${head} · 下次 ${info.nextShort}`;
}

const textOf = (obj: ShiguangObject, key: string): string | null => {
  const raw = obj.payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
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
    display: (obj) => recurrenceTextOf(obj as ShiguangObject),
  },
  { key: 'tags', label: '标签', kind: 'tags', width: 150 },
  { key: 'location', label: '地点', kind: 'text', maxChars: 16, width: 120, display: (obj) => textOf(obj as ShiguangObject, 'location') ?? undefined },
  { key: 'notes', label: '备注', kind: 'longtext', maxChars: 60, defaultHidden: true, width: 200 },
  { key: 'reminder_at', label: '提醒时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'started_at', label: '开始时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'completed_at', label: '完成时间', kind: 'datetime', defaultHidden: true, width: 132 },
  { key: 'cancelled_at', label: '取消时间', kind: 'datetime', defaultHidden: true, width: 132 },
  {
    key: 'recurrence_rule',
    label: '循环规则',
    kind: 'text',
    maxChars: 28,
    defaultHidden: true,
    width: 160,
    display: (obj) => recurrenceTextOf(obj as ShiguangObject),
  },
  { key: 'updated_at', label: '更新时间', kind: 'datetime', defaultHidden: true, width: 140 },
];

export interface TodoSchemaDeps {
  /** 看板跨列拖拽 / 行内勾选写回状态（既有 App 注入的 onSetTodoStatus）。 */
  onSetTodoStatus?: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  /** 子任务展开态查询（阶段 2 对象页注入）；未提供时行内不渲染展开按钮。 */
  isSubtasksExpanded?: (obj: ShiguangObject) => boolean;
  /** 子任务展开 / 折叠回调（阶段 2 对象页注入）。 */
  onToggleSubtasks?: (obj: ShiguangObject) => void;
}

function todoSearchText(obj: ShiguangObject): string {
  const p = (obj.payload ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  const subtasks = Array.isArray(p.subtasks) ? p.subtasks : [];
  for (const item of subtasks) {
    if (item && typeof item === 'object') {
      const text = (item as Record<string, unknown>).text;
      if (typeof text === 'string' && text.trim()) parts.push(text.trim());
    }
  }
  for (const key of ['notes', 'location'] as const) {
    const v = p[key];
    if (typeof v === 'string' && v.trim()) parts.push(v.trim());
  }
  const rec = recurrenceTextOf(obj);
  if (rec) parts.push(rec);
  return parts.join(' ');
}

export function createTodoSchema(deps: TodoSchemaDeps = {}): ObjectViewSchema<ShiguangObject> {
  const write = deps.onSetTodoStatus;
  const toggleSubtasks = deps.onToggleSubtasks;
  const isExpanded = deps.isSubtasksExpanded ?? (() => false);

  const renderTitleLeading = (obj: ShiguangObject, _ctx: FieldDisplayContext): ReactNode => {
    const raw = obj as ShiguangObject;
    const status = todoStatusOf(raw);
    const closed = isTodoClosed(status);
    const title = String(raw.payload?.title ?? '未命名待办');
    const children: ReactNode[] = [];
    const summary = subtaskSummaryOf(raw);
    if (toggleSubtasks && summary.total > 0) {
      const expanded = isExpanded(raw);
      children.push(
        createElement(
          'button',
          {
            key: 'subtasks-toggle',
            type: 'button',
            'data-todo-subtask-toggle': raw.object_id,
            'aria-expanded': expanded,
            'aria-label': `${expanded ? '折叠' : '展开'}子任务「${title}」`,
            title: `${expanded ? '折叠' : '展开'} ${summary.total} 个子任务`,
            onClick: (event: { stopPropagation?: () => void }) => {
              event?.stopPropagation?.();
              toggleSubtasks(raw);
            },
            className:
              'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50',
          },
          createElement(ChevronRight, {
            className: `h-3.5 w-3.5 transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`,
            'aria-hidden': 'true',
          })
        )
      );
    }
    children.push(
      createElement(
        'span',
        {
          key: 'todo-check',
          'data-title-check': 'true',
          className: 'inline-flex shrink-0 items-center',
        },
        createElement(ObjectCheckbox, {
          checked: status === 'done',
          ariaLabel: closed ? `重新打开待办「${title}」` : `完成待办「${title}」`,
          disabled: !write,
          className: status === 'cancelled' ? 'opacity-60' : '',
          onChange: () => {
            if (!write) return;
            void write(raw, nextTodoStatusFromCheckbox(status));
          },
        })
      )
    );
    return createElement(
      'span',
      { className: 'flex min-w-0 items-center gap-1.5', 'data-title-leading': 'todo' },
      ...children
    );
  };

  const renderFieldAffix = (
    fieldKey: string,
    obj: ShiguangObject,
    ctx: FieldDisplayContext
  ): ReactNode | null => {
    const raw = obj as ShiguangObject;
    const now = new Date(ctx?.now ?? Date.now());
    if (fieldKey === 'title') {
      if (todoTitleToneOf(raw) !== 'closed') return null;
      const title = String(raw.payload?.title ?? '未命名待办');
      return createElement(
        'span',
        {
          'data-title-closed': 'true',
          // Item 159：完成态只改颜色/线（弱化），字重仍为表格主列 14/500（§21.3.1）。
          'data-field-affix': 'title-closed',
          className: 'relative inline-block min-w-0 max-w-full truncate font-medium text-ink-muted line-through',
          title,
        },
        title
      );
    }
    if (fieldKey === 'due_at') {
      const due = textOf(raw, 'due_at');
      if (!due || isTodoClosed(todoStatusOf(raw))) return null;
      const tone = todoDueToneOf(raw, now);
      if (tone === 'normal') return null;
      const meta = formatDueMeta(due, now);
      if (!meta) return null;
      return createElement(
        'span',
        {
          'data-due-tone': tone,
          'data-field-affix': 'due-tone',
          className: `whitespace-nowrap tabular-nums ${
            tone === 'overdue' ? 'font-medium text-status-danger' : 'font-medium text-accent'
          }`,
          title: meta.text,
        },
        meta.text
      );
    }
    if (fieldKey === 'recurrence') {
      const info = recurrenceDisplayInfo((raw.payload ?? {}) as Record<string, unknown>, now);
      if (!info) return null;
      const head = info.nextShort ? (info.text.split(' ')[0] ?? info.text) : info.text;
      return createElement(
        'span',
        {
          'data-recurrence-cell': 'true',
          'data-field-affix': 'recurrence',
          className: 'inline-flex min-w-0 max-w-[260px] items-center gap-1 text-body text-ink-secondary',
        },
        createElement(Repeat, { className: 'h-3.5 w-3.5 shrink-0 text-accent', 'aria-hidden': 'true' }),
        createElement('span', { className: 'min-w-0 truncate' }, head),
        info.nextShort
          ? createElement('span', { className: 'shrink-0 tabular-nums text-ink-muted' }, `· 下次 ${info.nextShort}`)
          : null
      );
    }
    return null;
  };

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
        label: '逾期状态',
        kind: 'derived',
        writable: false,
        options: TODO_OVERDUE_OPTIONS,
        display: (obj) => todoOverdueStateOf(obj as ShiguangObject),
      },
    ],
    defaultViews: ['table'],
    legacyKeyAliases: { due: 'due_at', updated: 'updated_at' },
    groupableFields: ['status', 'priority'],
    writableFields: write ? ['status'] : [],
    searchText: todoSearchText,
    renderTitleLeading,
    renderFieldAffix,
  };
  if (!write) return base;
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
