import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Eye,
  Info,
  MessageSquarePlus,
  Undo2,
  X,
} from 'lucide-react';
import { DebugFeedbackPanel } from './DebugFeedbackPanel';
import { buildToastSummary, groupToastLines, isToastExpired, toastRemainingMs } from './toastState';
import type { ToastLine } from './toastState';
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
  /** When true, shows「撤销」+ countdown; expiry / close means accept. */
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
 * 单条结果卡（R17 精简版；桌面与手机共用）：
 * - 默认**一行摘要**：图标 + `已建待办：论文查重 · 截止 12-30 23:59` + 行内小图标操作（查看 / 撤销 / 反馈）+ 关闭；
 *   rejectable 时摘要下方仅一条 2px 倒计时进度条 + 小字秒数（轻量倒计时指示）；
 * - 点摘要行展开详情：完整 headline、分组对象行（仅「查看」，不再每行重复「拒绝」）、
 *   一行脚注（30s 整批撤销 / 原件已保存说明）、反馈面板；
 * - 去掉旧的整块多行排版与重复「拒绝」按钮 / 「结果条内 30s…」长提示；
 * - 可访问性：`data-toast-status-region` sr-only live region 播报摘要；剩 5s 独立 deadline 播报；
 *   Esc 关闭、悬浮/聚焦暂停倒计时、打开反馈面板暂停倒计时均保留。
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
  const duration = Math.max(0, toast.durationMs);
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cardRef = useRef<HTMLDivElement>(null);

  // 反馈面板打开时不倒计时（用户正在写问题说明，不能被自动关闭吃掉）。
  useEffect(() => {
    if (feedbackOpen) setPaused(true);
  }, [feedbackOpen]);

  // Reset expanded / feedback panel when this card is reused for a different toast
  // payload. 倒计时不在这里重置：截止时间在 toast 数据的 expiresAt 上，切页
  // （卡片卸载重建）仍按真实剩余时间继续。
  useEffect(() => {
    setExpanded(false);
    setFeedbackOpen(false);
  }, [toast.id, duration]);

  // 暂停 / 恢复写回 toast 数据（绝对截止时间 ⇄ 冻结剩余毫秒），切页后仍连续。
  useEffect(() => {
    if (paused) onPause?.(toast.id);
    else onResume?.(toast.id);
    // 只在暂停态变化 / 换卡时触发；回调来自 App（稳定 useCallback）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, toast.id]);

  // Countdown + auto-dismiss（秒级刷新；过期由 App 级定时器负责卸载期间，
  // 卡片挂载时这里也能立即过期）。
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
    }, 1000);
    return () => window.clearInterval(timer);
    // expiresAt / pausedMs 变化时重建定时器（暂停恢复后截止时间不同）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, toast.id, toast.expiresAt, toast.pausedMs, onExpire]);

  const remaining = toastRemainingMs(toast, nowMs);

  const isError = toast.kind === 'error';
  const hasLines = Boolean(toast.lines && toast.lines.length > 0);
  const lineGroups = hasLines ? groupToastLines(toast.lines!) : [];
  const secondsLeft = Math.ceil(remaining / 1000);
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (remaining / duration) * 100)) : 0;
  const summary = buildToastSummary(toast);
  const primaryLine = hasLines ? toast.lines![0] : undefined;
  const viewObjectId = primaryLine?.objectId ?? toast.objectId;
  const showActions = Boolean(
    viewObjectId || toast.rejectable || (toast.debugLogId && onSaveFeedback)
  );

  // P0-11：倒计时离开 live region 后，剩余 5s 由独立 live region 只播报一次。
  const showDeadlineWarning = toast.rejectable && !paused && remaining > 0 && remaining <= 5000;

  // P0-11：Esc 关闭（键盘用户不必再 Tab 到关闭按钮）。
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

  const iconBtn =
    'sg-toast-icon-btn inline-flex shrink-0 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

  return (
    <div
      ref={cardRef}
      role={isError ? 'alert' : undefined}
      data-toast={toast.id}
      {...(isLast ? { 'data-toast-last': '' } : {})}
      data-toast-kind={toast.kind}
      data-toast-expanded={expanded ? 'true' : 'false'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null;
        if (!next || !e.currentTarget.contains(next)) setPaused(false);
      }}
      className={`sg-toast-enter pointer-events-auto w-full rounded-[10px] border px-2 py-2 ${
        isError
          ? 'border-red-200 bg-red-50/95 text-red-700 dark:border-red-900/60 dark:bg-red-950/90 dark:text-red-300'
          : 'border-line bg-surface/95 text-ink'
      }`}
    >
      {/* 默认一行摘要（图标 + 摘要 + 行内小图标操作）。 */}
      <div className="flex min-w-0 items-center gap-1">
        <span
          className={`shrink-0 ${isError ? 'text-red-500 dark:text-red-400' : 'text-accent'}`}
          aria-hidden="true"
        >
          {isError ? <AlertTriangle className="sg-icon-sm" /> : <Info className="sg-icon-sm" />}
        </span>
        <button
          type="button"
          data-toast-expand
          aria-expanded={expanded}
          aria-label={expanded ? '收起结果详情' : '展开结果详情'}
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-1 rounded-md py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <span
            data-toast-summary
            className="sg-toast-summary min-w-0 flex-1 truncate text-body leading-5 font-medium text-ink"
          >
            {summary}
          </span>
          <ChevronDown
            className={`sg-icon-xs shrink-0 text-ink-muted transition-transform ${expanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
        {showActions && (
          <div className="flex shrink-0 items-center gap-1.5">
            {viewObjectId && (
              <button
                type="button"
                data-toast-view
                aria-label="查看对象"
                title="查看对象"
                onClick={() => onViewObject(toast.id, viewObjectId)}
                className={iconBtn}
              >
                <Eye className="sg-icon-xs" aria-hidden="true" />
              </button>
            )}
            {toast.rejectable && (
              <button
                type="button"
                data-toast-reject
                aria-label="撤销这次处理"
                title="撤销这次 AI 处理（30 秒内）"
                onClick={() => onReject(toast.id)}
                className={iconBtn}
              >
                <Undo2 className="sg-icon-xs" aria-hidden="true" />
              </button>
            )}
            {toast.debugLogId && onSaveFeedback && (
              <button
                type="button"
                data-toast-feedback
                aria-label="反馈"
                title="反馈"
                aria-expanded={feedbackOpen}
                onClick={() => {
                  setFeedbackOpen((prev) => !prev);
                  setExpanded(true);
                }}
                className={iconBtn}
              >
                <MessageSquarePlus className="sg-icon-xs" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        {(!toast.rejectable || expanded) && (
          <button
            type="button"
            aria-label="关闭提示"
            title="关闭（视为接受）"
            data-toast-dismiss
            onClick={() => onDismiss(toast.id)}
            className={`${iconBtn} text-ink-muted`}
          >
            <X className="sg-icon-xs" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 轻量倒计时指示：细进度条 + 小字秒数（不再有「剩余 Ns 可拒绝」长文案）。 */}
      {toast.rejectable && duration > 0 && (
        <div className="mt-1.5 flex items-center gap-2" data-toast-countdown-row>
          <span
            className="h-[2px] min-w-0 flex-1 overflow-hidden rounded-full bg-line"
            aria-hidden="true"
          >
            <span
              data-toast-progress
              className="block h-full rounded-full bg-accent-solid transition-[width] duration-1000 ease-linear"
              style={{ width: `${progressPct}%` }}
            />
          </span>
          <span
            data-toast-countdown
            role="timer"
            aria-live="off"
            aria-atomic="true"
            className="shrink-0 text-meta leading-4 text-ink-muted tabular-nums select-none"
          >
            {secondsLeft}s
          </span>
        </div>
      )}

      {/* SR 播报：只播摘要（倒计时不逐秒复读）。 */}
      <div
        data-toast-status-region
        role="status"
        aria-live={isError ? 'off' : 'polite'}
        aria-atomic="true"
        className="sr-only"
      >
        {summary}
      </div>
      <span
        data-toast-deadline
        role="status"
        aria-live="assertive"
        aria-atomic="true"
        className={showDeadlineWarning ? 'sr-only' : 'sr-only'}
      >
        {showDeadlineWarning ? '5 秒后将自动接受，按 Esc 或「撤销」可撤回' : ''}
      </span>

      {/* 展开态：完整结论 + 分组对象行（仅查看）+ 一行脚注 + 反馈面板。 */}
      {expanded && (
        <div
          data-toast-detail
          className="mt-2 space-y-1.5 border-t border-line/70 pt-2"
        >
          {toast.text && (
            <p
              data-toast-headline
              className="break-words text-meta leading-5 text-ink-secondary"
            >
              {toast.text}
            </p>
          )}
          {hasLines && (
            <div className="space-y-1.5" data-toast-lines>
              {lineGroups.map((group) => (
                <div key={group.action} data-toast-line-group={group.action} className="space-y-1">
                  <p data-toast-line-group-label className="text-meta leading-4 font-semibold text-ink">
                    {group.label}：
                  </p>
                  {group.lines.map((line) => (
                    <div
                      key={`${line.objectId ?? line.specLabel}-${line.text.slice(0, 8)}`}
                      data-toast-line
                      data-toast-line-action={line.action}
                      className="flex items-center gap-2 text-meta leading-5"
                    >
                      <div className="min-w-0 flex-1 break-words">
                        <code className="rounded bg-surface-muted px-1 py-px font-mono text-meta text-ink-secondary">
                          {line.specLabel}
                        </code>{' '}
                        <span className="text-ink">{line.text}</span>
                      </div>
                      {line.objectId && (
                        <button
                          type="button"
                          data-toast-view
                          data-toast-view-line={line.objectId}
                          aria-label={`查看 ${line.specLabel}：${line.text}`}
                          onClick={() => onViewObject(toast.id, line.objectId!)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-meta font-medium text-accent transition-colors hover:bg-accent-soft"
                        >
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          查看
                        </button>
                      )}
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
          )}
          {toast.rejectable && (
            <p data-toast-footnote className="text-meta leading-4 text-ink-muted">
              30s 内可整批撤销，过期自动接受；原件已保存，可回溯。
            </p>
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
      )}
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
      className="sg-toast-host pointer-events-none fixed inset-x-1 bottom-3 z-[70] flex flex-col items-stretch gap-1.5 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[380px]"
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
