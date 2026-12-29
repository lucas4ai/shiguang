/**
 * 「正在整理 N 条…」常驻指示条（首页输入区上方）。
 *
 * - 数据源是模块级 `ingestStore`（跨页面存活），组件卸载 / 切页再回来状态仍在；
 * - 折叠态只占一行紧凑条（沿用结果条「今日推进」那行的描边与字号 token）；
 * - 展开态逐条列出：输入摘要 + 阶段（保存原件 / AI 整理中）+ 已耗时；
 * - 失败 / 刷新中断的条目带「重试」（有原件时重解析同一 raw）与「忽略」；
 * - 移动端与桌面端同一套紧凑尺寸，不新增 token / 不改页面骨架。
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, RotateCw, X } from 'lucide-react';
import {
  INGEST_STAGE_LABELS,
  describeIngestSummary,
  isActiveIngestStage,
  type IngestTask,
} from './ingestStore';

export interface IngestStatusBarProps {
  tasks: readonly IngestTask[];
  onRetry: (taskId: string) => void;
  onDismiss: (taskId: string) => void;
}

function elapsedSeconds(task: IngestTask, now: number): number {
  return Math.max(0, Math.floor((now - task.createdAt) / 1000));
}

export function IngestStatusBar({ tasks, onRetry, onDismiss }: IngestStatusBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const ordered = useMemo(
    () => [...tasks].sort((a, b) => a.createdAt - b.createdAt),
    [tasks]
  );
  const active = ordered.filter((task) => isActiveIngestStage(task.stage));
  const problems = ordered.filter((task) => !isActiveIngestStage(task.stage));
  const summary = describeIngestSummary(active.length, problems.length);

  useEffect(() => {
    if (active.length === 0) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active.length]);

  if (!summary) return null;

  return (
    <div
      data-ingest-indicator
      data-ingest-active-count={active.length}
      data-ingest-problem-count={problems.length}
      className="mb-2 shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5"
    >
      <div className="flex items-center gap-2">
        <span
          className={`shrink-0 ${
            summary.tone === 'active' ? 'text-accent' : 'text-status-warning'
          }`}
          aria-hidden="true"
        >
          {summary.tone === 'active' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RotateCw className="h-3.5 w-3.5" />
          )}
        </span>
        <p
          role="status"
          aria-live="polite"
          data-ingest-summary
          className="min-w-0 flex-1 truncate text-body leading-5 text-ink-secondary"
        >
          {summary.text}
        </p>
        <button
          type="button"
          data-ingest-toggle
          aria-expanded={expanded}
          aria-label={expanded ? '收起整理明细' : '展开整理明细'}
          onClick={() => setExpanded((prev) => !prev)}
          className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md border border-line-strong px-2 py-0.5 text-meta font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          {expanded ? (
            <ChevronUp className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{expanded ? '收起' : '明细'}</span>
        </button>
      </div>

      {expanded && (
        <ul data-ingest-list className="mt-1.5 space-y-1 border-t border-line pt-1.5">
          {ordered.map((task) => {
            const isActive = isActiveIngestStage(task.stage);
            return (
              <li
                key={task.id}
                data-ingest-task={task.id}
                data-ingest-task-stage={task.stage}
                className="flex items-start gap-2 text-meta leading-4"
              >
                <span className="min-w-0 flex-1 break-words">
                  <span className="text-ink">{task.preview}</span>
                  <span className="ml-1.5 whitespace-nowrap text-ink-muted">
                    · {INGEST_STAGE_LABELS[task.stage]}
                    {isActive ? ` · ${elapsedSeconds(task, now)}s` : ''}
                  </span>
                  {task.error && (
                    <span
                      data-ingest-task-error
                      className="mt-0.5 block break-words text-ink-muted"
                    >
                      {task.error}
                    </span>
                  )}
                </span>
                {!isActive && (
                  <span className="flex shrink-0 items-center gap-1">
                    {task.retryable && (
                      <button
                        type="button"
                        data-ingest-retry
                        onClick={() => onRetry(task.id)}
                        className="inline-flex min-h-7 items-center gap-1 rounded-md border border-line-strong px-2 py-0.5 text-meta font-medium text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                      >
                        <RotateCw className="h-3 w-3" aria-hidden="true" />
                        重试
                      </button>
                    )}
                    <button
                      type="button"
                      data-ingest-dismiss
                      aria-label={`忽略「${task.preview}」`}
                      onClick={() => onDismiss(task.id)}
                      className="inline-flex min-h-7 items-center rounded-md px-1.5 py-0.5 text-meta text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                      忽略
                    </button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
