import { GitMerge, Plus, X, Check } from 'lucide-react';
import type { CaptureRoute } from '@shiguang/core';
import { getSpecLabel, formatShortTime, TODO_STATUS_LABELS } from '../utils/format';

export interface CaptureRoutePromptProps {
  route: CaptureRoute;
  text: string;
  busy: boolean;
  plannedPayload?: Record<string, unknown>;
  onMerge: (objectId: string) => void;
  onCreate: () => void;
  onDismiss: () => void;
}

/**
 * 低置信度合并改判行（P1-11 ① / D3：高置信度自动、低置信度才问）。
 *
 * 原「全屏合并确认模态」降为**结果条就地改判行**：普通卡片浮层
 * （`fixed bottom-6` 之上、不遮背景、不抢焦点、`role="status"` 只播报一次），
 * 保留两段式语义 —— 用户明确选「合并到 X」或「仍要新建」才会写入 ——
 * 但不再阻塞当前视图。忽略（×）= 关闭改判行，什么都不写（原件已保存，
 * 可在「历史」里重新解析）。
 *
 * 候选 ≤3（capture-router MAX_CANDIDATES）：每个候选一个「合并到 X」按钮，
 * 选中态高亮；底部两个终局动作「合并到所选对象」/「仍要新建」。
 */
export function CaptureRoutePrompt({
  route,
  text,
  busy,
  plannedPayload,
  onMerge,
  onCreate,
  onDismiss,
}: CaptureRoutePromptProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-route-prompt-row
      aria-label="这条输入要合并到已有对象吗"
      className="pointer-events-auto w-full rounded-xl border border-accent/40 bg-surface px-3.5 py-3"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-ink">
            这条输入要合并到已有对象吗？
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
            {text ? `输入：${text}` : '（无纯文本输入）'}
            {' —— '}
            看起来和相关对象有关，但不够确定。
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="忽略，稍后在历史中处理"
          data-route-prompt-dismiss
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink sm:min-h-0 sm:min-w-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {plannedPayload && typeof plannedPayload.title === 'string' && plannedPayload.title && (
        <div className="mt-2 space-y-1 rounded-md border border-line bg-canvas px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span className="font-medium text-ink-secondary">AI 规划结果</span>
            <span>
              状态：{TODO_STATUS_LABELS[String(plannedPayload.status ?? 'open')] ?? '未开始'}
              {' · '}优先级：{String(plannedPayload.priority ?? 'normal')}
            </span>
          </div>
          <p className="text-[13px] font-medium text-ink">{plannedPayload.title}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-muted tabular-nums">
            {typeof plannedPayload.started_at === 'string' && plannedPayload.started_at && (
              <span>开始 {formatShortTime(plannedPayload.started_at)}</span>
            )}
            {typeof plannedPayload.due_at === 'string' && plannedPayload.due_at && (
              <span>截止 {formatShortTime(plannedPayload.due_at)}</span>
            )}
            {typeof plannedPayload.reminder_at === 'string' && plannedPayload.reminder_at && (
              <span>提醒 {formatShortTime(plannedPayload.reminder_at)}</span>
            )}
          </div>
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {route.candidates.map((candidate, index) => (
          <button
            key={candidate.object_id}
            type="button"
            disabled={busy}
            onClick={() => onMerge(candidate.object_id)}
            data-route-prompt-merge={candidate.object_id}
            title={`${getSpecLabel(candidate.spec_urn)} · ${candidate.object_id}`}
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-accent/40 bg-accent-soft px-3 py-1 text-[12px] font-medium text-accent hover:bg-accent/15 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50 transition-colors sm:min-h-0 sm:px-2.5"
          >
            {index === 0 && <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />}
            {index === 0 && <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />}
            {`合并到「${candidate.title || candidate.object_id}」`}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={onCreate}
          data-route-prompt-create
          className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line-strong px-3 py-1 text-[12px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:opacity-50 transition-colors sm:min-h-0 sm:px-2.5"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {busy ? '处理中…' : '仍要新建'}
        </button>
      </div>
    </div>
  );
}
