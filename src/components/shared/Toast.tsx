import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Eye, Info, MessageSquarePlus, X } from 'lucide-react';
import { DebugFeedbackPanel } from './DebugFeedbackPanel';
import {
  groupToastLines,
  isToastExpired,
  toastRemainingMs,
  type ToastLine,
} from './toastState';
import type { AiDebugLogFeedback, DebugLogVerdict } from '@shiguang/core';

export type ToastKind = 'info' | 'error';

export interface ToastItem {
  id: string;
  kind: ToastKind;
  text: string;
  /** Auto-dismiss after this many ms (30s for undoable AI results). */
  durationMs: number;
  /**
   * 绝对过期时间（epoch ms）—— 存在 toast 数据上，不随卡片卸载丢失；
   * 由 App 级定时器统一判定过期（`toastState.isToastExpired`）。
   */
  expiresAt?: number;
  /** 暂停（悬浮 / 聚焦 / 反馈面板打开）时冻结的剩余毫秒。 */
  pausedMs?: number;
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
  /** 悬浮 / 聚焦暂停倒计时（App 把截止时间折成剩余毫秒）。 */
  onPause?: (id: string) => void;
  /** 离开 / 失焦恢复倒计时。 */
  onResume?: (id: string) => void;
}

interface ToastCardProps {
  toast: ToastItem;
  /** 栈内最后一条：Esc 在焦点不在任何 toast 内时只关它。 */
  isLast?: boolean;
  onExpire: (id: string) => void;
  onDismiss: (id: string) => void;
  onViewObject: (toastId: string, objectId: string, lineIndex?: number) => void;
  onReject: (toastId: string) => void;
  onSaveFeedback?: ToastHostProps['onSaveFeedback'];
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
}

/**
 * 单条结果卡（P0-11 重建的可访问性形态）。P1-3 起同时也被内嵌结果条
 * `ResultDock` 复用（同一份状态、同一套撤销/查看/反馈回调），所以导出。
 */
export function ToastCard({
  toast,
  isLast = false,
  onExpire,
  onDismiss,
  onViewObject,
  onReject,
  onSaveFeedback,
  onPause,
  onResume,
}: ToastCardProps) {
  const [paused, setPaused] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // 反馈面板打开时不倒计时（用户正在写问题说明，不能被自动关闭吃掉）。
  useEffect(() => {
    if (feedbackOpen) setPaused(true);
  }, [feedbackOpen]);

  // 暂停 / 恢复写回 toast 数据（绝对截止时间 ⇄ 冻结剩余毫秒），切页后仍连续。
  useEffect(() => {
    if (paused) onPause?.(toast.id);
    else onResume?.(toast.id);
    // 只在暂停态变化 / 换卡时触发；回调来自 App（稳定 useCallback）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, toast.id]);

  // 秒级刷新剩余时间（P0-11：150ms 会让整卡每秒重渲染 6~7 次）。
  // 过期判定：App 级定时器负责卸载期间；卡片挂载时这里也能立即过期。
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    setNowMs(started);
    if (isToastExpired(toast, started)) {
      onExpire(toast.id);
      return;
    }
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (isToastExpired(toast, now)) {
        window.clearInterval(timer);
        onExpire(toast.id);
      }
    }, 500);
    return () => window.clearInterval(timer);
    // expiresAt / pausedMs 变化时重建定时器（暂停恢复后截止时间不同）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, toast.id, toast.expiresAt, toast.pausedMs, onExpire]);

  const remaining = toastRemainingMs(toast, nowMs);

  const isError = toast.kind === 'error';
  const hasLines = Boolean(toast.lines && toast.lines.length > 0);
  const lineGroups = hasLines ? groupToastLines(toast.lines!) : [];
  const cardRef = useRef<HTMLDivElement>(null);
  const secondsLeft = Math.ceil(remaining / 1000);

  // P0-11：倒计时离开 live region 后，剩余 5s 由独立 live region 只播报一次。
  const showDeadlineWarning = toast.rejectable && !paused && remaining > 0 && remaining <= 5000;

  // P0-11：Esc 关闭（键盘用户不必再 Tab 到关闭按钮）。
  // 焦点在卡片内 → 关这一条；焦点不在任何 toast 内 → 只关栈里最后一条（确定性、不误伤撤销窗口）。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const card = cardRef.current;
      if (!card) return;
      const active = document.activeElement;
      const inside = Boolean(active && card.contains(active));
      if (!inside && !card.hasAttribute('data-toast-last')) return;
      event.preventDefault();
      onDismiss(toast.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onDismiss, toast.id]);

  return (
    <div
      ref={cardRef}
      // P0-11：整卡不再自己当 live region（外层 host 已是 aria-live=polite）。
      // 错误用 role=alert 只播报一次；正文单独放在下面的 status 区，避免双层 live 双重播报。
      role={isError ? 'alert' : undefined}
      data-toast={toast.id}
      {...(isLast ? { 'data-toast-last': '' } : {})}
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
      className={`sg-toast-enter pointer-events-auto w-full rounded-lg border px-3.5 py-3 ${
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
          <div
            data-toast-status-region
            // 只让「结论」这一块进 live region：按钮/倒计时不进，SR 就不会逐秒复读。
            role="status"
            aria-live={isError ? 'off' : 'polite'}
            aria-atomic="true"
          >
          {hasLines ? (
            <div className="space-y-1.5" data-toast-lines>
              {/* P1-11 ②：一条分组结果条 —— 顶层结论行（含「原件已保存」）
                  与分组行同卡呈现，不再另有第二条通知。 */}
              {toast.text && (
                <p
                  data-toast-headline
                  className="text-body leading-relaxed text-ink-secondary break-words"
                >
                  {toast.text.length > 120 ? `${toast.text.slice(0, 119)}…` : toast.text}
                </p>
              )}
              {lineGroups.map((group) => (
                <div key={group.action} data-toast-line-group={group.action} className="space-y-1">
                  <p data-toast-line-group-label className="text-body font-semibold text-ink">
                    {group.label}：
                  </p>
                  {group.lines.map((line) => (
                    <div
                      key={`${line.objectId ?? line.specLabel}-${line.text.slice(0, 8)}`}
                      data-toast-line
                      data-toast-line-action={line.action}
                      className="flex items-start gap-2 text-body leading-relaxed"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-meta text-ink-secondary">
                          {line.specLabel}
                        </code>{' '}
                        <span className="text-ink">{line.text}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {line.objectId && (
                          <button
                            type="button"
                            data-toast-view
                            data-toast-view-line={line.objectId}
                            onClick={() => onViewObject(toast.id, line.objectId!)}
                            className="inline-flex items-center gap-1 rounded-md bg-accent px-2 py-0.5 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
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
                            className="inline-flex items-center rounded-md border border-line-strong px-2 py-0.5 text-meta font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                          >
                            拒绝
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {group.hiddenCount > 0 && (
                    <p data-toast-lines-overflow className="text-meta text-ink-muted">
                      等 {group.hiddenCount} 条
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-meta leading-relaxed whitespace-pre-wrap break-words">{toast.text}</p>
          )}
          </div>
          {/* P0-11：剩 5s 由独立 live region 只播报一次（倒计时本身 aria-live=off）。 */}
          <span
            data-toast-deadline
            role="status"
            aria-live="assertive"
            aria-atomic="true"
            className={showDeadlineWarning ? 'text-meta font-medium text-ink-secondary' : 'sr-only'}
          >
            {showDeadlineWarning ? '5 秒后将自动接受，按 Esc 或「拒绝」可撤销' : ''}
          </span>
          {(hasLines
            ? toast.rejectable || toast.debugLogId
            : toast.objectId || toast.rejectable || toast.debugLogId) && (
            <div className="flex flex-wrap items-center gap-2">
              {!hasLines && toast.objectId && (
                <button
                  type="button"
                  data-toast-view
                  onClick={() => onViewObject(toast.id, toast.objectId!)}
                  className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-meta font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors"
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
                  className="inline-flex items-center rounded-md border border-line-strong px-2.5 py-1 text-meta font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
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
                  className="inline-flex items-center gap-1 rounded-md border border-line-strong px-2.5 py-1 text-meta font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
                >
                  <MessageSquarePlus className="w-3 h-3" aria-hidden="true" />
                  反馈
                </button>
              )}
              {toast.rejectable && (
                <span
                  data-toast-countdown
                  // P0-11：倒计时不在 live region 里（整卡是 role=status），否则 SR 每秒重复播报。
                  role="timer"
                  aria-live="off"
                  aria-atomic="true"
                  className="ml-auto text-meta text-ink-muted tabular-nums select-none"
                >
                  {`剩余 ${secondsLeft}s 可拒绝`}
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
  onPause,
  onResume,
}: ToastHostProps) {
  if (toasts.length === 0) return null;
  return (
    <div
      data-toast-host
      aria-live="polite"
      className="sg-toast-host pointer-events-none fixed inset-x-3 bottom-3 z-[70] flex flex-col items-stretch gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:w-[360px]"
    >
      {toasts.map((toast, index) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          isLast={index === toasts.length - 1}
          onExpire={onExpire}
          onDismiss={onDismiss}
          onViewObject={onViewObject}
          onReject={onReject}
          onSaveFeedback={onSaveFeedback}
          onPause={onPause}
          onResume={onResume}
        />
      ))}
    </div>
  );
}
