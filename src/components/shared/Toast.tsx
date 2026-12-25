import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Eye, Info, MessageSquarePlus, X } from 'lucide-react';
import { DebugFeedbackPanel } from './DebugFeedbackPanel';
import { groupToastLines, type ToastLine } from './toastState';
import type { AiDebugLogFeedback, DebugLogVerdict } from '@shiguang/core';

export type ToastKind = 'info' | 'error';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  text: string;
  /** Auto-dismiss after this many ms (30s for undoable AI results). */
  durationMs: number;
  /** When set, shows a「查看对象」action (user-initiated navigation only). */
  objectId?: string;
  /**
   * 多对象结果按对象分行（每行一个对象 + 各自「查看」）。存在时替代 `text` 渲染；
   * 最多显示 4 行，其余显示「等 N 条」。
   */
  lines?: ToastLine[];
  /** When true, shows「拒绝」+ countdown; expiry / close means accept. */
  rejectable?: boolean;
  /**
   * AI debug log id for this submission (ADR-008 §5). When set, the card
   * shows a「反馈」button that opens the inline three-state + note panel.
   * Absent when debug logging is switched off — no dangling button.
   */
  debugLogId?: string;
  /** Feedback already saved for that log (panel re-opens with current values). */
  debugFeedback?: AiDebugLogFeedback;
}

export interface ToastHostProps {
  toasts: ToastItem[];
  onExpire: (id: string) => void;
  onDismiss: (id: string) => void;
  onViewObject: (toastId: string, objectId: string, lineIndex?: number) => void;
  onReject: (toastId: string) => void;
  /** Saves feedback for the toast's debug log (ADR-008 §5). */
  onSaveFeedback?: (
    toastId: string,
    logId: string,
    patch: { verdict?: DebugLogVerdict; note?: string }
  ) => void | Promise<void>;
}

interface ToastCardProps {
  toast: ToastItem;
  onExpire: (id: string) => void;
  onDismiss: (id: string) => void;
  onViewObject: (toastId: string, objectId: string, lineIndex?: number) => void;
  onReject: (toastId: string) => void;
  onSaveFeedback?: ToastHostProps['onSaveFeedback'];
}

function ToastCard({
  toast,
  onExpire,
  onDismiss,
  onViewObject,
  onReject,
  onSaveFeedback,
}: ToastCardProps) {
  const duration = Math.max(0, toast.durationMs);
  const [remaining, setRemaining] = useState(duration);
  const [paused, setPaused] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const remainingRef = useRef(duration);

  // 反馈面板打开时不倒计时（用户正在写问题说明，不能被自动关闭吃掉）。
  useEffect(() => {
    if (feedbackOpen) setPaused(true);
  }, [feedbackOpen]);

  // Reset countdown when this card is reused for a different toast payload.
  useEffect(() => {
    remainingRef.current = duration;
    setRemaining(duration);
  }, [toast.id, duration]);

  // Countdown + auto-dismiss. Pauses while hovered/focused so an undo action
  // is never lost to a hover near the 30s deadline.
  useEffect(() => {
    if (paused) return;
    const startRemaining = remainingRef.current;
    if (startRemaining <= 0) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const next = Math.max(0, startRemaining - (Date.now() - started));
      remainingRef.current = next;
      setRemaining(next);
      if (next <= 0) {
        window.clearInterval(timer);
        onExpire(toast.id);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [paused, toast.id, duration, onExpire]);

  const isError = toast.kind === 'error';
  const hasLines = Boolean(toast.lines && toast.lines.length > 0);
  const lineGroups = hasLines ? groupToastLines(toast.lines!) : [];
  return (
    <div
      role={isError ? 'alert' : 'status'}
      data-toast={toast.id}
      data-toast-kind={toast.kind}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        // Blur fires when a child button is pressed too; only resume when
        // focus really left this toast.
        const next = e.relatedTarget as Node | null;
        if (!next || !e.currentTarget.contains(next)) setPaused(false);
      }}
      className={`sg-toast-enter pointer-events-auto w-full rounded-xl border px-3.5 py-3 shadow-lg backdrop-blur-sm ${
        isError
          ? 'border-red-200 bg-red-50/95 text-red-700 dark:border-red-900/60 dark:bg-red-950/90 dark:text-red-300'
          : 'border-line bg-surface/95 text-ink'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 shrink-0 ${isError ? 'text-red-500 dark:text-red-400' : 'text-accent'}`}
          aria-hidden="true"
        >
          {isError ? <AlertTriangle className="w-4 h-4" /> : <Info className="w-4 h-4" />}
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          {hasLines ? (
            <div className="space-y-1.5" data-toast-lines>
              {lineGroups.map((group) => (
                <div key={group.action} data-toast-line-group={group.action} className="space-y-1">
                  <p data-toast-line-group-label className="text-[11px] font-semibold text-ink">
                    {group.label}：
                  </p>
                  {group.lines.map((line) => (
                    <div
                      key={`${line.objectId ?? line.specLabel}-${line.text.slice(0, 8)}`}
                      data-toast-line
                      data-toast-line-action={line.action}
                      className="flex items-start gap-2 text-xs leading-relaxed"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                          {line.specLabel}
                        </code>{' '}
                        <span className="text-ink">{line.text}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {line.objectId && (
                          <button
                            type="button"
                            data-toast-view
                            data-toast-view-line={line.objectId}
                            onClick={() => onViewObject(toast.id, line.objectId!)}
                            className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
                          >
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            查看
                          </button>
                        )}
                        {toast.rejectable && (
                          <button
                            type="button"
                            data-toast-reject
                            data-toast-reject-line={line.objectId}
                            onClick={() => onReject(toast.id)}
                            className="inline-flex items-center rounded-md border border-line-strong px-2 py-0.5 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                          >
                            拒绝
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {group.hiddenCount > 0 && (
                    <p data-toast-lines-overflow className="text-[11px] text-ink-muted">
                      等 {group.hiddenCount} 条
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">{toast.text}</p>
          )}
          {(hasLines
            ? toast.rejectable || toast.debugLogId
            : toast.objectId || toast.rejectable || toast.debugLogId) && (
            <div className="flex flex-wrap items-center gap-2">
              {!hasLines && toast.objectId && (
                <button
                  type="button"
                  data-toast-view
                  onClick={() => onViewObject(toast.id, toast.objectId!)}
                  className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  查看对象
                </button>
              )}
              {toast.rejectable && (
                <button
                  type="button"
                  data-toast-reject
                  onClick={() => onReject(toast.id)}
                  className="inline-flex items-center rounded-md border border-line-strong px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                >
                  拒绝
                </button>
              )}
              {toast.debugLogId && onSaveFeedback && (
                <button
                  type="button"
                  data-toast-feedback
                  aria-expanded={feedbackOpen}
                  onClick={() => setFeedbackOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-line-strong px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                >
                  <MessageSquarePlus className="w-3 h-3" aria-hidden="true" />
                  反馈
                </button>
              )}
              {toast.rejectable && (
                <span
                  data-toast-countdown
                  className="ml-auto text-[10px] text-ink-muted tabular-nums select-none"
                >
                  {Math.ceil(remaining / 1000)}s 后接受
                </span>
              )}
            </div>
          )}
          {feedbackOpen && toast.debugLogId && onSaveFeedback && (
            <DebugFeedbackPanel
              compact
              summary={toast.text}
              feedback={toast.debugFeedback}
              onSave={(patch) => onSaveFeedback(toast.id, toast.debugLogId!, patch)}
              onCancel={() => {
                setFeedbackOpen(false);
                setPaused(false);
              }}
            />
          )}
        </div>
        <button
          type="button"
          aria-label="关闭提示"
          data-toast-dismiss
          onClick={() => onDismiss(toast.id)}
          className="shrink-0 rounded p-0.5 text-current opacity-60 hover:opacity-100 transition-opacity"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function ToastHost({
  toasts,
  onExpire,
  onDismiss,
  onViewObject,
  onReject,
  onSaveFeedback,
}: ToastHostProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      data-toast-host
      aria-live="polite"
      className="pointer-events-none fixed right-6 bottom-6 z-[70] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col items-stretch gap-2"
    >
      {toasts.map((toast) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          onExpire={onExpire}
          onDismiss={onDismiss}
          onViewObject={onViewObject}
          onReject={onReject}
          onSaveFeedback={onSaveFeedback}
        />
      ))}
    </div>
  );
}
