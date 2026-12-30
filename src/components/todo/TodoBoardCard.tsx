import { useRef, useState } from 'react';
import { Ban, Check, ChevronRight, MoreHorizontal, Play, RotateCcw } from 'lucide-react';
import { normalizeTodoPriority, normalizeTodoStatus, type ShiguangObject, type TodoStatus } from '@shiguang/core';
import { BoardCardMeta, BoardCardTitle } from '../shared/Board';
import { Popover } from '../shared/Popover';
import { TagList } from '../shared/Tag';
import { PriorityFlagBadge } from '../shared/PriorityFlag';
import { ObjectCheckbox } from '../shared/ObjectCheckbox';
import { Progress } from '../ui/Progress';
import { SubtaskList } from './SubtaskList';
import {
  DEFAULT_TODO_BOARD_CARD_FIELDS,
  type TodoBoardCardFields,
  type TodoBoardDensity,
} from '../../features/todo/todoBoardPrefs';
import {
  PRIORITY_LABELS_LOCAL,
  countNestedSubtasks,
  isTodoClosed,
  nextTodoStatusFromCheckbox,
  readNestedSubtasks,
} from '../../features/todo/todoUtils';
import { formatDueMeta, formatShortTime, getObjectTitle } from '../../utils/format';

export interface TodoBoardCardProps {
  obj: ShiguangObject;
  onSetTodoStatus: (obj: ShiguangObject, next: TodoStatus) => void | Promise<void>;
  onToggleSubtask: (obj: ShiguangObject, subtaskId: string) => void | Promise<void>;
  onRenameSubtask?: (obj: ShiguangObject, subtaskId: string, text: string) => void | Promise<void>;
  /** Item 105：卡片显示字段（来自独立看板配置 `shiguang_board_todo`）。 */
  cardFields?: TodoBoardCardFields;
  /** Item 105：卡片密度（紧凑时收紧内部间距）。 */
  density?: TodoBoardDensity;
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
 * Item 105 信息层级（参照 Obsidian Kanban，统一且不挤压）：
 * 1. 勾选框 + 标题（单行截断，title 给全文）；
 * 2. 元信息一行（优先级 / 截止时间 / 子任务进度 x/y + 细进度条）；
 * 3. 标签单独一行（最多 2 个 + 折叠计数）；
 * 4. 描述摘要（payload.notes）有则 1 行截断。
 *
 * Item 115（P1-1）：卡面默认 ≤ 4 行（标题 / 元信息 / 标签 / 描述），默认高度 ≤ 120px；
 * 快捷操作（开始 / 完成 / 重开 / 取消）从常驻按钮行收进标题行右侧的 `⋯` 菜单：
 * 桌面悬停显现（键盘 focus 亦可），手机常显；菜单弹层走共享 Popover（portal，不被列裁剪）。
 * 勾选框沿用共享 `ObjectCheckbox`（视觉 16px）与 Item 89 v4 间距不变量：
 * 视觉方框 → 标题视觉间距 6px（桌面 gap-1.5 / 手机 gap-1 + 20px 占位的 2px 内缩）。
 */
export function TodoBoardCard({
  obj,
  onSetTodoStatus,
  onToggleSubtask,
  onRenameSubtask,
  cardFields = DEFAULT_TODO_BOARD_CARD_FIELDS,
  density = 'comfortable',
  now,
}: TodoBoardCardProps) {
  const [subtasksOpen, setSubtasksOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const status = normalizeTodoStatus(obj.payload?.status);
  const isDone = status === 'done';
  const isCancelled = status === 'cancelled';
  const isClosed = isTodoClosed(status);
  const title = getObjectTitle(obj);
  const priorityKey = normalizeTodoPriority(obj.payload?.priority);
  const dueRaw = typeof obj.payload?.due_at === 'string' && obj.payload.due_at ? obj.payload.due_at : null;
  const dueMeta = dueRaw ? formatDueMeta(dueRaw, now) : null;
  const dueOverdue = Boolean(dueMeta?.overdue && !isClosed);
  const dueSoon = Boolean(dueMeta?.soon && !isClosed && !dueMeta.overdue);
  const nested = readNestedSubtasks(obj.payload?.subtasks);
  const { done: doneCount, total: subtaskTotal } = countNestedSubtasks(nested);
  const progress = subtaskTotal ? Math.round((doneCount / subtaskTotal) * 100) : 0;
  const tags = obj.tags ?? [];
  const description =
    typeof obj.payload?.notes === 'string' ? obj.payload.notes.trim() : '';

  const quickActions: QuickAction[] = [];
  if (status === 'open') quickActions.push({ label: '开始', next: 'in_progress', icon: Play });
  if (status === 'in_progress') quickActions.push({ label: '完成', next: 'done', icon: Check });
  if (isClosed) quickActions.push({ label: '重开', next: 'open', icon: RotateCcw });
  const canCancel = status !== 'cancelled';

  const showDue = cardFields.due && Boolean(dueRaw);
  const showSubtasks = cardFields.subtasks && subtaskTotal > 0;
  const hasMeta = cardFields.priority || showDue || showSubtasks;
  const showTags = cardFields.tags && tags.length > 0;
  const showDescription = cardFields.description && description.length > 0;
  const hasMenuActions = quickActions.length > 0 || canCancel;

  const runAction = (next: TodoStatus) => {
    setMenuOpen(false);
    void onSetTodoStatus(obj, next);
  };

  return (
    <>
      <div
        className="flex items-start gap-1 sm:gap-1.5"
        data-object-frame={obj.object_id}
        data-card-density={density}
      >
        <span data-board-no-drag className="shrink-0 pt-0.5">
          <ObjectCheckbox
            checked={isDone}
            ariaLabel={isClosed ? `重新打开待办「${title}」` : `完成待办「${title}」`}
            onChange={() => void onSetTodoStatus(obj, nextTodoStatusFromCheckbox(status))}
            className={isCancelled ? 'opacity-60' : ''}
          />
        </span>
        <BoardCardTitle muted={isClosed} title={title}>
          {title}
        </BoardCardTitle>
        {hasMenuActions && (
          <button
            ref={menuTriggerRef}
            type="button"
            data-board-no-drag
            data-card-menu-trigger={obj.object_id}
            aria-label={`更多操作「${title}」`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={(event) => {
              event.stopPropagation();
              setMenuOpen((open) => !open);
            }}
            className={`relative -mr-1 -mt-0.5 ml-auto inline-flex h-6 w-6 min-h-0 min-w-0 shrink-0 items-center justify-center rounded-md text-ink-muted transition-opacity after:absolute after:left-1/2 after:top-1/2 after:h-10 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 ${
              menuOpen ? 'sm:opacity-100' : ''
            }`}
          >
            <MoreHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {hasMeta && (
        <BoardCardMeta className="flex-nowrap">
          {cardFields.priority && (
            <PriorityFlagBadge priority={priorityKey} labels={PRIORITY_LABELS_LOCAL} />
          )}
          {showDue && dueRaw && (
            <span
              className={`shrink-0 whitespace-nowrap text-meta leading-4 tabular-nums ${
                isClosed
                  ? 'text-ink-muted/70'
                  : dueOverdue
                    ? 'font-medium text-status-danger'
                    : dueSoon
                      ? 'font-medium text-accent'
                      : 'text-ink-muted'
              }`}
              title={
                isClosed
                  ? `截止：${formatShortTime(dueRaw)}`
                  : dueOverdue && dueMeta
                    ? `逾期：${dueMeta.text}`
                    : `截止：${dueMeta?.text ?? dueRaw}`
              }
            >
              {isClosed ? formatShortTime(dueRaw) : dueMeta?.text ?? dueRaw.slice(5, 10)}
            </span>
          )}
          {showSubtasks && (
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
              className="relative inline-flex h-5 min-h-0 min-w-0 shrink-0 items-center gap-1 rounded-md px-0.5 tabular-nums transition-colors after:absolute after:left-1/2 after:top-1/2 after:h-10 after:w-10 after:-translate-x-1/2 after:-translate-y-1/2 after:content-[''] hover:text-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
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
        </BoardCardMeta>
      )}

      {showTags && (
        <div className="flex min-w-0 items-center overflow-hidden" data-board-card-tags>
          <TagList tags={tags} max={2} />
        </div>
      )}

      {showDescription && (
        <p
          data-board-card-desc
          className="truncate text-meta leading-4 text-ink-muted"
          title={description}
        >
          {description}
        </p>
      )}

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

      {hasMenuActions && (
        <Popover
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchorRef={menuTriggerRef}
          side="bottom"
          align="end"
          minWidth={148}
          role="menu"
          ariaLabel={`待办「${title}」快捷操作`}
          autoFocus="first"
          className="sg-popover flex flex-col p-1"
          dataAttributes={{ 'data-card-menu': obj.object_id }}
        >
          <div data-board-no-drag onClick={(e) => e.stopPropagation()}>
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.next}
                  type="button"
                  role="menuitem"
                  data-card-action={action.next}
                  aria-label={`${action.label}待办「${title}」`}
                  onClick={() => runAction(action.next)}
                  className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-meta leading-4 font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {action.label}
                </button>
              );
            })}
            {canCancel && (
              <button
                type="button"
                role="menuitem"
                data-card-action="cancelled"
                aria-label={`取消待办「${title}」`}
                onClick={() => runAction('cancelled')}
                className="flex h-8 w-full items-center gap-1.5 rounded-md px-2 text-meta leading-4 font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
              >
                <Ban className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                取消
              </button>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
