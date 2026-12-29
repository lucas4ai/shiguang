import { useState } from 'react';
import { Ban, Check, ChevronRight, Clock, Flag, Play, RotateCcw } from 'lucide-react';
import { normalizeTodoStatus, type ShiguangObject, type TodoStatus } from '@shiguang/core';
import { BoardCardMeta, BoardCardTitle } from '../shared/Board';
import { ObjectCheckbox } from '../shared/ObjectCheckbox';
import { Button } from '../ui/Button';
import { Progress } from '../ui/Progress';
import { SubtaskList } from './SubtaskList';
import {
  PRIORITY_LABELS_LOCAL,
  countNestedSubtasks,
  readNestedSubtasks,
} from '../../features/todo/todoUtils';
import { formatDueMeta, getObjectTitle } from '../../utils/format';

const PRIORITY_TEXT: Record<string, string> = {
  urgent: 'text-status-danger',
  high: 'text-status-warning',
  normal: 'text-ink-muted',
  low: 'text-ink-muted/70',
};

export interface TodoBoardCardProps {
  obj: ShiguangObject;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  onRenameSubtask?: (obj: ShiguangObject, subtaskId: string, text: string) => void | Promise<void>;
  /** 当前时间（测试可注入；默认 new Date()）。 */
  now?: Date;
}

interface QuickAction {
  label: string;
  next: TodoStatus;
  icon: React.ComponentType<{ className?: string }>;
}

/**
 * 待办看板卡片正文（外壳由共享 Board 统一渲染）。
 *
 * 信息收敛为「标题行 + 一行关键元信息 + 常显操作行」：
 * - 标题单行截断（title 给全文），右侧只留截止时间；
 * - 元信息行最多：优先级 / 子任务进度（x/y + 细进度条，默认折叠）/ 前 2 个标签；
 * - 操作行（开始 / 完成 / 重开 / 取消）**始终可见**，hover 只做背景强化，
 *   不再把关键流转藏进 hover（触屏与键盘同样可达）。
 */
export function TodoBoardCard({
  obj,
  onSetTodoStatus,
  onToggleSubtask,
  onRenameSubtask,
  now,
}: TodoBoardCardProps) {
  const [subtasksOpen, setSubtasksOpen] = useState(false);
  const status = normalizeTodoStatus(obj.payload?.status);
  const isDone = status === 'done';
  const isCancelled = status === 'cancelled';
  const isClosed = isDone || isCancelled;
  const title = getObjectTitle(obj);
  const priorityKey = typeof obj.payload?.priority === 'string' && obj.payload.priority ? obj.payload.priority : 'normal';
  const priorityLabel = PRIORITY_LABELS_LOCAL[priorityKey] ?? priorityKey;
  const dueRaw = typeof obj.payload?.due_at === 'string' && obj.payload.due_at ? obj.payload.due_at : null;
  const dueMeta = dueRaw ? formatDueMeta(dueRaw, now) : null;
  const dueOverdue = Boolean(dueMeta?.overdue && !isClosed);
  const dueSoon = Boolean(dueMeta?.soon && !isClosed && !dueMeta.overdue);
  const nested = readNestedSubtasks(obj.payload?.subtasks);
  const { done: doneCount, total: subtaskTotal } = countNestedSubtasks(nested);
  const progress = subtaskTotal ? Math.round((doneCount / subtaskTotal) * 100) : 0;
  const tags = (obj.tags ?? []).slice(0, 2);
  const extraTags = Math.max((obj.tags ?? []).length - tags.length, 0);

  const quickActions: QuickAction[] = [];
  if (status === 'open') quickActions.push({ label: '开始', next: 'in_progress', icon: Play });
  if (status === 'in_progress') quickActions.push({ label: '完成', next: 'done', icon: Check });
  if (isClosed) quickActions.push({ label: '重开', next: 'open', icon: RotateCcw });
  const canCancel = status !== 'cancelled';

  // 人工锁定计数不进看板卡片（信息收敛：卡片只留优先级 / 子任务 / 标签三类核心元信息，
  // 锁定详情仍在表格列与详情页展示）。
  const hasMeta = priorityKey !== 'normal' || subtaskTotal > 0 || tags.length > 0;

  return (
    <>
      <div className="flex items-start gap-2">
        <span data-board-no-drag className="shrink-0 pt-0.5">
          <ObjectCheckbox
            checked={isDone}
            ariaLabel={isClosed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
            onChange={() => void onSetTodoStatus(obj, isClosed ? 'open' : 'done')}
            className={isCancelled ? 'opacity-60' : ''}
          />
        </span>
        <BoardCardTitle muted={isClosed} title={title}>
          {title}
        </BoardCardTitle>
        {dueRaw && (
          <span
            className={`shrink-0 whitespace-nowrap text-meta leading-5 tabular-nums ${
              isClosed
                ? 'text-ink-muted/70'
                : dueOverdue
                  ? 'font-medium text-status-danger'
                  : dueSoon
                    ? 'font-medium text-accent'
                    : 'text-ink-muted'
            }`}
            title={dueOverdue && dueMeta ? `逾期：${dueMeta.text}` : `截止：${dueMeta?.text ?? dueRaw}`}
          >
            {dueMeta?.text ?? dueRaw.slice(5, 10)}
          </span>
        )}
      </div>

      {hasMeta && (
        <BoardCardMeta>
          {priorityKey !== 'normal' && (
            <span
              className={`inline-flex shrink-0 items-center gap-1 font-medium ${PRIORITY_TEXT[priorityKey] ?? 'text-ink-muted'}`}
              title={`优先级：${priorityLabel}`}
            >
              <Flag
                className={`h-3 w-3 ${priorityKey === 'urgent' || priorityKey === 'high' ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
              {priorityLabel}
            </span>
          )}
          {subtaskTotal > 0 && (
            <button
              type="button"
              data-board-no-drag
              data-card-subtask-toggle={obj.object_id}
              aria-expanded={subtasksOpen}
              aria-label={`${subtasksOpen ? '折叠' : '展开'}子任务「${title}」`}
              onClick={(e) => {
                e.stopPropagation();
                setSubtasksOpen((open) => !open);
              }}
              className="inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-0.5 tabular-nums transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
            >
              <ChevronRight
                className={`h-3 w-3 shrink-0 transition-transform duration-150 ${subtasksOpen ? 'rotate-90' : ''}`}
                aria-hidden="true"
              />
              <span>
                {doneCount}/{subtaskTotal}
              </span>
              <Progress value={progress} label="子任务完成进度" sizeClass="h-1 w-8" />
            </button>
          )}
          {tags.map((tag) => (
            <span key={tag} className="min-w-0 truncate text-ink-muted" title={`#${tag}`}>
              #{tag}
            </span>
          ))}
          {extraTags > 0 && (
            <span className="shrink-0 tabular-nums" title={(obj.tags ?? []).slice(2).join('、')}>
              +{extraTags}
            </span>
          )}
        </BoardCardMeta>
      )}

      <div data-board-no-drag className="-ml-1 flex items-center gap-0.5">
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Button
              key={action.next}
              variant="ghost"
              size="xs"
              onClick={(e) => {
                e.stopPropagation();
                void onSetTodoStatus(obj, action.next);
              }}
              aria-label={`${action.label}待办「${title}」`}
              title={action.label}
            >
              <Icon className="h-3 w-3" aria-hidden="true" />
              {action.label}
            </Button>
          );
        })}
        {canCancel && (
          <Button
            variant="ghost"
            size="xs"
            icon
            onClick={(e) => {
              e.stopPropagation();
              void onSetTodoStatus(obj, 'cancelled');
            }}
            aria-label={`取消待办「${title}」`}
            title="取消"
            className="ml-auto"
          >
            <Ban className="h-3 w-3" aria-hidden="true" />
          </Button>
        )}
        {dueRaw && !hasMeta && (
          <span className="ml-auto inline-flex items-center gap-1 text-meta leading-4 text-ink-muted tabular-nums">
            <Clock className="h-3 w-3" aria-hidden="true" />
          </span>
        )}
      </div>

      {subtasksOpen && subtaskTotal > 0 && (
        <div
          data-board-no-drag
          data-card-subtasks={obj.object_id}
          onClick={(e) => e.stopPropagation()}
          className="rounded-md border border-line/70 bg-canvas/60 px-1.5 py-1"
        >
          <SubtaskList
            subtasks={nested}
            onToggle={(id) => void onToggleSubtask(obj, id)}
            onRename={onRenameSubtask ? (id, text) => void onRenameSubtask(obj, id, text) : undefined}
            size="compact"
          />
        </div>
      )}
    </>
  );
}
