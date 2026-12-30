/**
 * Todoist-style compact todo row: priority-tinted checkbox, animated
 * completion strike-through, quiet MetaChip metadata and hover quick actions.
 */
import React from 'react';
import { Ban, Bell, Check, ListTodo, MapPin, Play, Repeat, RotateCcw } from 'lucide-react';
import type { ShiguangObject, TodoStatus } from '@shiguang/core';
import { MetaChip, PriorityFlagBadge, TagRow } from '../shared';
import { formatDueMeta, formatShortTime, PRIORITY_LABELS } from '../../utils/format';
import { recurrenceDisplayInfo, recurrenceNextSentence } from '../../utils/recurrenceDisplay';
import { TYPE_SCALE } from '../../utils/typography';
import { isTodoClosed, nextTodoStatusFromCheckbox, subtaskSummaryOf, todoPriorityOf, todoStatusOf } from '../../features/todo/todoUtils';

export interface TodoRowProps {
  obj: ShiguangObject;
  onSelect: (obj: ShiguangObject) => void;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  /** Slightly tighter paddings for the calendar day panel. */
  compact?: boolean;
  /** Enables the stagger-in enter animation with the given delay slot. */
  staggerIndex?: number;
}

const PRIORITY_CHECK_BORDER: Record<string, string> = {
  high: 'border-status-danger',
  medium: 'border-status-warning',
};

export function TodoRow({ obj, onSelect, onSetTodoStatus, compact = false, staggerIndex }: TodoRowProps) {
  const p = obj.payload;
  const status = todoStatusOf(obj);
  const isDone = status === 'done';
  const isCancelled = status === 'cancelled';
  const isClosed = isTodoClosed(status);
  const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : String(p.name ?? '未命名待办');
  const priority = todoPriorityOf(obj);
  const priorityLabel = PRIORITY_LABELS[priority] ?? priority;
  const subtasks = subtaskSummaryOf(obj);

  const dueRaw = typeof p.due_at === 'string' && p.due_at ? p.due_at : null;
  const dueMeta = dueRaw ? formatDueMeta(dueRaw) : null;
  const dueOverdue = Boolean(dueMeta?.overdue && !isClosed);
  const reminderRaw = typeof p.reminder_at === 'string' && p.reminder_at ? p.reminder_at : null;
  const recurrenceInfo = recurrenceDisplayInfo(p as Record<string, unknown>);
  const recurrenceRaw = recurrenceInfo ? recurrenceInfo.text : null;
  const locationRaw = typeof p.location === 'string' && p.location ? p.location : null;

  const quickActions: Array<{
    key: string;
    label: string;
    next: TodoStatus;
    icon: React.ComponentType<{ className?: string }>;
  }> = [];
  if (status === 'open') quickActions.push({ key: 'start', label: '开始', next: 'in_progress', icon: Play });
  // 完成只对活跃待办提供；已取消 / 已完成是终态，只给「重新打开」。
  if (!isClosed) quickActions.push({ key: 'done', label: '完成', next: 'done', icon: Check });
  if (isClosed) {
    quickActions.push({ key: 'reopen', label: '重新打开', next: 'open', icon: RotateCcw });
  }
  if (status !== 'cancelled') quickActions.push({ key: 'cancel', label: '取消', next: 'cancelled', icon: Ban });

  return (
    <div
      data-object-row={obj.object_id}
      onClick={() => onSelect(obj)}
      className={`group flex items-center gap-2.5 rounded-md cursor-pointer transition-colors hover:bg-surface-muted/70 ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-2'
      } ${typeof staggerIndex === 'number' ? 'sg-todo-stagger' : ''}`}
      style={typeof staggerIndex === 'number' ? { animationDelay: `${staggerIndex * 40}ms` } : undefined}
    >
      <button
        type="button"
        aria-label={isClosed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
        title={isClosed ? '重新打开' : `完成（优先级：${priorityLabel}）`}
        onClick={(e) => {
          e.stopPropagation();
          onSetTodoStatus(obj, nextTodoStatusFromCheckbox(status));
        }}
        className={`sg-todo-check flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
          isDone
            ? 'border-accent bg-accent-solid text-white dark:text-slate-950'
            : isCancelled
              ? 'border-line-strong bg-surface-muted text-ink-muted hover:border-accent'
              : status === 'in_progress'
                ? `${PRIORITY_CHECK_BORDER[priority] ?? 'border-line-strong'} ring-1 ring-accent/15 bg-surface hover:bg-accent-soft`
                : `${PRIORITY_CHECK_BORDER[priority] ?? 'border-line-strong'} bg-surface hover:bg-accent-soft`
        }`}
      >
        {isDone && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        {isCancelled && <Ban className="w-2.5 h-2.5" />}
      </button>

      {/* Title with the 340ms strike-through draw animation on completion. */}
      <span
        className={`relative min-w-0 flex-1 truncate text-left ${TYPE_SCALE.cardTitle} ${
          isClosed ? 'text-ink-muted' : 'text-ink'
        }`}
        title={title}
      >
        {title}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 top-1/2 h-px w-full origin-left bg-ink-muted/80 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${
            isDone ? 'scale-x-100' : 'scale-x-0'
          }`}
        />
      </span>

      <div className={`flex items-center gap-1.5 shrink-0 ${TYPE_SCALE.rowMeta} text-ink-muted`}>
        <PriorityFlagBadge priority={priority} />
        {subtasks.total > 0 && (
          <MetaChip
            icon={ListTodo}
            label={`子任务 ${subtasks.done}/${subtasks.total}`}
            title={`子任务 ${subtasks.done}/${subtasks.total}`}
            tone={subtasks.done === subtasks.total ? 'accent' : 'default'}
          >
            {subtasks.done}/{subtasks.total}
          </MetaChip>
        )}
        {recurrenceRaw && (
          // ADR-023：循环规则 + 下次触发在两端都可见（移动端显示紧凑「下次 MM-DD」，
          // 桌面端显示规则文案；完整文案与未来 3 次在详情页 RecurrenceSummary）。
          <MetaChip
            icon={Repeat}
            label={recurrenceNextSentence(recurrenceInfo)}
            title={`${recurrenceNextSentence(recurrenceInfo)}｜${recurrenceRaw}`}
            tone="muted"
            className="inline-flex"
          >
            <span className="md:hidden tabular-nums">
              {recurrenceInfo?.nextShort ? `下次 ${recurrenceInfo.nextShort}` : recurrenceRaw.slice(0, 4)}
            </span>
            <span className="hidden md:inline max-w-[96px] truncate">
              {recurrenceInfo?.nextShort ? `${recurrenceRaw} · 下次 ${recurrenceInfo.nextShort}` : recurrenceRaw}
            </span>
          </MetaChip>
        )}
        {locationRaw && (
          <MetaChip icon={MapPin} label={`地点：${locationRaw}`} title={`地点：${locationRaw}`} tone="muted" className="hidden lg:inline-flex">
            <span className="max-w-[88px] truncate">{locationRaw}</span>
          </MetaChip>
        )}
        {obj.tags.length > 0 && (
          <TagRow tags={obj.tags} max={2} ariaLabel="待办标签" className="hidden md:inline-flex" />
        )}
        {reminderRaw && (
          <MetaChip
            icon={Bell}
            label={`提醒 ${formatShortTime(reminderRaw)}`}
            title={`提醒 ${formatShortTime(reminderRaw)}`}
            tone="default"
          >
            {''}
          </MetaChip>
        )}
        {dueRaw && dueMeta && (
          <MetaChip
            label={dueOverdue ? `已逾期（截止 ${formatShortTime(dueRaw)}）` : `截止 ${formatShortTime(dueRaw)}`}
            title={dueOverdue ? `已逾期（截止 ${formatShortTime(dueRaw)}）` : `截止 ${formatShortTime(dueRaw)}`}
            tone={dueOverdue ? 'default' : 'muted'}
            className={
              dueOverdue
                ? 'border-status-danger/50 text-status-danger font-medium'
                : undefined
            }
          >
            {isClosed && dueRaw ? formatShortTime(dueRaw) : dueMeta.text}
          </MetaChip>
        )}

        <div
          className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          {quickActions.map((action) => {
            const ActionIcon = action.icon;
            return (
              <button
                key={action.key}
                type="button"
                title={action.label}
                aria-label={`${action.label}「${title}」`}
                onClick={() => onSetTodoStatus(obj, action.next)}
                className="inline-flex min-h-6 items-center rounded p-1 text-ink-muted transition-colors hover:bg-surface hover:text-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
              >
                <ActionIcon className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
