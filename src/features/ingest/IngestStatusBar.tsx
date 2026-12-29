/**
 * 「正在整理 N 条… / N 条未完成整理」常驻指示条（R18 紧凑版）。
 *
 * - 折叠态：单行（图标 + 摘要 + 展开小图标），约 36px 高；
 * - 展开态：每项一行紧凑列表（摘要 · 状态 · 耗时 + 行内小图标重试/忽略），
 *   错误原因弱化为次要小字（默认单行截断，长错误可点「详情」展开）；
 *   「最近整理」记录（成功 / 失败耗时）持久化展示，便于排查调优；
 * - 展开列表限高内部滚动（max-h: min(34dvh, 300px)），不与首页事实区滚动互相遮挡；
 * - 数据源是模块级 `ingestStore`（跨页面存活），按钮视觉 28 + 透明热区 40。
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, RotateCw, X } from 'lucide-react';
import {
  INGEST_STAGE_LABELS,
  describeIngestHistoryTiming,
  describeIngestSummary,
  describeIngestTaskTiming,
  isActiveIngestStage,
  type IngestHistoryEntry,
  type IngestTask,
} from './ingestStore';

export interface IngestStatusBarProps {
  tasks: readonly IngestTask[];
  /** 最近整理耗时记录（含失败，持久化最近 N 条；缺省不展示历史区）。 */
  history?: readonly IngestHistoryEntry[];
  onRetry: (taskId: string) => void;
  onDismiss: (taskId: string) => void;
}

export function IngestStatusBar({
  tasks,
  history = [],
  onRetry,
  onDismiss,
}: IngestStatusBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [expandedErrors, setExpandedErrors] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());

  const ordered = useMemo(
    () => [...tasks].sort((a, b) => b.createdAt - a.createdAt),
    [tasks]
  );
  const recentHistory = useMemo(
    () => [...history].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, 12),
    [history]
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
      className="mb-1.5 shrink-0 rounded-lg border border-line bg-surface px-2 py-1"
    >
      <div className="flex min-w-0 items-center gap-1.5">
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
          className="min-w-0 flex-1 truncate text-meta leading-5 text-ink-secondary"
        >
          {summary.text}
        </p>
        <button
          type="button"
          data-ingest-toggle
          aria-expanded={expanded}
          aria-label={expanded ? '收起整理明细' : '展开整理明细'}
          title={expanded ? '收起' : '明细'}
          onClick={() => setExpanded((prev) => !prev)}
          className="sg-ingest-btn inline-flex shrink-0 items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expanded && (
        <div
          data-ingest-panel
          className="sg-overlay-scroll mt-1 max-h-[min(34dvh,300px)] space-y-1 overflow-y-auto border-t border-line pt-1"
        >
          <ul data-ingest-list className="space-y-0.5">
            {ordered.map((task) => {
              const isActive = isActiveIngestStage(task.stage);
              const errorExpanded = Boolean(expandedErrors[task.id]);
              const timing = describeIngestTaskTiming(task, now);
              return (
                <li
                  key={task.id}
                  data-ingest-task={task.id}
                  data-ingest-task-stage={task.stage}
                  className="rounded-md px-1 py-1"
                >
                  <div className="flex min-h-7 min-w-0 items-center gap-1.5">
                    <span
                      data-ingest-preview
                      className="min-w-0 flex-1 truncate text-meta leading-5 text-ink"
                      title={task.preview}
                    >
                      {task.preview}
                    </span>
                    <span
                      data-ingest-stage
                      className={`shrink-0 text-meta leading-4 ${
                        isActive ? 'text-accent' : 'text-status-warning'
                      }`}
                    >
                      {INGEST_STAGE_LABELS[task.stage]}
                    </span>
                    <span
                      data-ingest-timing
                      className="shrink-0 text-meta leading-4 tabular-nums text-ink-muted"
                    >
                      {timing}
                    </span>
                    {!isActive && (
                      <span className="flex shrink-0 items-center gap-0.5">
                        {task.retryable && (
                          <button
                            type="button"
                            data-ingest-retry
                            aria-label={`重试整理「${task.preview}」`}
                            title="重试"
                            onClick={() => onRetry(task.id)}
                            className="sg-ingest-btn inline-flex items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-muted hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          >
                            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          data-ingest-dismiss
                          aria-label={`忽略「${task.preview}」`}
                          title="忽略"
                          onClick={() => onDismiss(task.id)}
                          className="sg-ingest-btn inline-flex items-center justify-center rounded-md text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </span>
                    )}
                  </div>
                  {task.error && (
                    <div className="mt-0.5 flex min-w-0 items-start gap-1.5 pl-0.5">
                      <p
                        data-ingest-task-error
                        title={task.error}
                        className={`min-w-0 flex-1 text-meta leading-4 text-ink-muted ${
                          errorExpanded ? 'break-words whitespace-pre-wrap' : 'truncate'
                        }`}
                      >
                        {task.error}
                      </p>
                      {task.error.length > 24 && (
                        <button
                          type="button"
                          data-ingest-error-toggle
                          aria-expanded={errorExpanded}
                          onClick={() =>
                            setExpandedErrors((prev) => ({
                              ...prev,
                              [task.id]: !prev[task.id],
                            }))
                          }
                          className="shrink-0 rounded px-1 text-meta leading-4 font-medium text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          {errorExpanded ? '收起' : '详情'}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {recentHistory.length > 0 && (
            <div data-ingest-history className="border-t border-line/70 pt-1">
              <p className="px-1 pb-0.5 text-meta leading-4 font-semibold text-ink-muted">
                最近整理
                <span className="ml-1 font-normal tabular-nums">{recentHistory.length}</span>
              </p>
              <ul className="space-y-0.5">
                {recentHistory.map((entry) => (
                  <li
                    key={entry.id}
                    data-ingest-history-row={entry.status}
                    className="flex min-w-0 items-center gap-1.5 px-1 text-meta leading-4"
                  >
                    <span className="min-w-0 flex-1 truncate text-ink-secondary" title={entry.preview}>
                      {entry.preview}
                    </span>
                    <span
                      className={`shrink-0 ${
                        entry.status === 'error' ? 'text-status-warning' : 'text-ink-muted'
                      }`}
                    >
                      {entry.status === 'error' ? '失败' : '完成'}
                    </span>
                    <span
                      data-ingest-history-timing
                      className="shrink-0 tabular-nums text-ink-muted"
                    >
                      {describeIngestHistoryTiming(entry)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
