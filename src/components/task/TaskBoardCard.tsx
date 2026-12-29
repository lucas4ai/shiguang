import { Check, CirclePlay, FileBox, ScrollText, ShieldCheck, X } from 'lucide-react';
import {
  TASK_PERMISSION_LABELS,
  normalizeTaskState,
  taskArtifactsOf,
  taskLogsOf,
  taskPermissionScopeOf,
  type ShiguangObject,
  type TaskState,
} from '@shiguang/core';
import { BoardCardMeta, BoardCardTitle } from '../shared/Board';
import { Button } from '../ui/Button';
import { formatShortTime, getObjectTitle } from '../../utils/format';

export interface TaskBoardCardProps {
  obj: ShiguangObject;
  /** 快速流转（开始/完成/驳回/重开）；缺省时仅展示。 */
  onSetState?: (obj: ShiguangObject, next: TaskState) => void | Promise<void>;
}

/**
 * 任务看板卡片正文（外壳由共享 Board 统一渲染）。
 * 信息收敛：标题行（+更新时间）→ 一行内容摘要 → 一行产物/日志/权限元信息；
 * 状态概览由列头 StatusBadge 承担，卡片内不再重复。流转按钮常显（待授权时
 * 提供「授权 / 取消」，其余提供「开始 / 完成 / 重开」）。
 */
export function TaskBoardCard({ obj, onSetState }: TaskBoardCardProps) {
  const status = normalizeTaskState(obj.payload.status);
  const permission = taskPermissionScopeOf(obj);
  const artifacts = taskArtifactsOf(obj);
  const logs = taskLogsOf(obj);
  const title = getObjectTitle(obj);
  const content = typeof obj.payload.content === 'string' ? obj.payload.content.trim() : '';
  const awaiting = status === 'awaiting_approval';
  const closed = status === 'completed' || status === 'failed';

  const actions: Array<{ label: string; next: TaskState; icon: React.ComponentType<{ className?: string }> }> = [];
  if (status === 'queued') actions.push({ label: '开始', next: 'running', icon: CirclePlay });
  if (status === 'running' || status === 'awaiting_approval') {
    actions.push({ label: '完成', next: 'completed', icon: Check });
  }
  if (closed) actions.push({ label: '重开', next: 'queued', icon: CirclePlay });

  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <BoardCardTitle muted={status === 'completed'} title={title}>
          {title}
        </BoardCardTitle>
        <span className="shrink-0 whitespace-nowrap text-meta leading-5 tabular-nums text-ink-muted">
          {formatShortTime(obj.updated_at)}
        </span>
      </div>

      {content && (
        <p className="line-clamp-1 text-meta leading-4 text-ink-secondary" title={content}>
          {content}
        </p>
      )}

      <BoardCardMeta>
        {permission && (
          <span
            className={`inline-flex shrink-0 items-center gap-1 font-medium ${awaiting ? 'text-accent' : 'text-ink-muted'}`}
            title={`权限范围：${TASK_PERMISSION_LABELS[permission]}`}
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            {TASK_PERMISSION_LABELS[permission]}
          </span>
        )}
        <span className="inline-flex shrink-0 items-center gap-1" title={`${artifacts.length} 个产物`}>
          <FileBox className="h-3 w-3" aria-hidden="true" />
          {artifacts.length}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1" title={`${logs.length} 条日志`}>
          <ScrollText className="h-3 w-3" aria-hidden="true" />
          {logs.length}
        </span>
        {(obj.tags ?? []).slice(0, 2).map((tag) => (
          <span key={tag} className="min-w-0 truncate" title={`#${tag}`}>
            #{tag}
          </span>
        ))}
      </BoardCardMeta>

      {onSetState && actions.length > 0 && (
        <div data-board-no-drag className="-ml-1 flex items-center gap-0.5">
          {actions.map((action) => {
            const Icon = action.icon;
            return (
              <Button
                key={action.next}
                variant="ghost"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  void onSetState(obj, action.next);
                }}
                aria-label={`${action.label}任务「${title}」`}
                title={action.label}
              >
                <Icon className="h-3 w-3" aria-hidden="true" />
                {action.label}
              </Button>
            );
          })}
          {awaiting && (
            <Button
              variant="ghost"
              size="xs"
              icon
              onClick={(e) => {
                e.stopPropagation();
                void onSetState(obj, 'failed');
              }}
              aria-label={`驳回任务「${title}」`}
              title="驳回"
              className="ml-auto"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </>
  );
}
