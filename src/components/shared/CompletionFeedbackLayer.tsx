/**
 * 完成反馈层（收尾实现 A）：
 * - 底部居中短条「已完成 · 撤销」/「已收好 · 撤销」：4s 自动消失，鼠标悬浮 / 聚焦暂停计时，
 *   Esc 关闭；几何上避开底部 composer（读取可见 composer 顶部作为偏移），不遮关键内容；
 * - 里程碑庆祝：极轻量光晕 + 纸屑（0.8–1s），每天最多一次（节流在 completionFeedback.ts）；
 * - 偶发文案与里程碑文案都是**纯文本**（无音效；声音由设置里的提示音开关单独控制）。
 *
 * 动效全部走 CSS 类，`html.sg-motion-off`（设置里关闭「动效与庆祝」）与
 * `prefers-reduced-motion: reduce` 会自动停用（见 index.css）。文案与撤销不受影响。
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { MILESTONE_COPY, type MilestoneKind } from '@shiguang/core';

export const COMPLETION_BAR_DURATION_MS = 4000;

export interface CompletionFeedbackIntent {
  id: string;
  /** `completion` = 已完成；`stowed` = 已收好（归档 / 剪藏）。 */
  kind: 'completion' | 'stowed';
  /** 主文案：「已完成」/「已收好」。 */
  text: string;
  /** 偶发短文案（每 5–8 次完成随机一句，同一会话不重复）。 */
  encouragement?: string | null;
  /** 里程碑（当日清空 / 连续多日）。 */
  milestone?: MilestoneKind | null;
  /** 可撤销批次 id（null = 不显示撤销）。 */
  undoId?: string | null;
}

export interface CompletionFeedbackLayerProps {
  feedback: CompletionFeedbackIntent | null;
  onUndo: (undoId: string) => void;
  onDismiss: (id: string) => void;
}

/**
 * 读取当前可见的底部固定件（composer / 首页结果条 / 移动端底部 Tab 栏）顶部，
 * 算出短条应停的高度（无底部固定件时贴底 16px）——避开输入框与固定工具条。
 */
const BOTTOM_CHROME_SELECTOR = '[data-scope-kind], [data-result-dock], [data-mobile-tabbar]';

function measureBottomOffset(): number {
  if (typeof window === 'undefined') return 16;
  let bottom = 16;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(BOTTOM_CHROME_SELECTOR));
  for (const node of nodes) {
    if (node.closest('[hidden]')) continue;
    const rect = node.getBoundingClientRect();
    if (rect.height <= 0) continue;
    if (rect.bottom < window.innerHeight * 0.4) continue;
    bottom = Math.max(bottom, window.innerHeight - rect.top + 12);
  }
  return Math.min(bottom, Math.round(window.innerHeight * 0.6));
}

const CONFETTI_DOTS = [
  { left: '18%', delay: '0ms', color: 'var(--sg-status-success)' },
  { left: '31%', delay: '60ms', color: 'var(--sg-accent)' },
  { left: '44%', delay: '20ms', color: 'var(--sg-status-info)' },
  { left: '56%', delay: '80ms', color: 'var(--sg-status-success)' },
  { left: '68%', delay: '40ms', color: 'var(--sg-accent)' },
  { left: '81%', delay: '100ms', color: 'var(--sg-status-info)' },
];

export function CompletionFeedbackLayer({
  feedback,
  onUndo,
  onDismiss,
}: CompletionFeedbackLayerProps) {
  const [remaining, setRemaining] = useState(COMPLETION_BAR_DURATION_MS);
  const [paused, setPaused] = useState(false);
  const [bottomOffset, setBottomOffset] = useState(16);
  const remainingRef = useRef(COMPLETION_BAR_DURATION_MS);

  // 新一轮反馈：重置倒计时。
  useEffect(() => {
    remainingRef.current = COMPLETION_BAR_DURATION_MS;
    setRemaining(COMPLETION_BAR_DURATION_MS);
    setPaused(false);
  }, [feedback?.id]);

  // 4s 倒计时，悬浮 / 聚焦暂停。
  useEffect(() => {
    if (!feedback || paused) return;
    const startRemaining = remainingRef.current;
    if (startRemaining <= 0) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const next = Math.max(0, startRemaining - (Date.now() - started));
      remainingRef.current = next;
      setRemaining(next);
      if (next <= 0) {
        window.clearInterval(timer);
        onDismiss(feedback.id);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [feedback, paused, onDismiss]);

  // 避开底部 composer。
  useLayoutEffect(() => {
    if (!feedback) return;
    const measure = () => setBottomOffset(measureBottomOffset());
    measure();
    window.addEventListener('resize', measure);
    const settle = window.setTimeout(measure, 60);
    return () => {
      window.removeEventListener('resize', measure);
      window.clearTimeout(settle);
    };
  }, [feedback?.id, feedback]);

  // Esc 关闭。
  useEffect(() => {
    if (!feedback) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      onDismiss(feedback.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [feedback, onDismiss]);

  if (!feedback) return null;
  const milestoneCopy = feedback.milestone ? MILESTONE_COPY[feedback.milestone] : null;
  const canUndo = Boolean(feedback.undoId);

  return (
    <>
      {feedback.milestone && (
        <div
          aria-hidden="true"
          data-celebration={feedback.milestone}
          key={`celebration-${feedback.id}`}
          className="sg-celebration-layer pointer-events-none fixed inset-0 z-[64] overflow-hidden"
        >
          <span className="sg-celebration-glow" />
          {CONFETTI_DOTS.map((dot, index) => (
            <span
              key={index}
              className="sg-confetti"
              style={{
                left: dot.left,
                animationDelay: dot.delay,
                backgroundColor: dot.color,
              }}
            />
          ))}
        </div>
      )}
      <div
        data-completion-bar
        data-completion-kind={feedback.kind}
        data-completion-remaining={Math.ceil(remaining / 1000)}
        className="sg-completion-bar fixed left-1/2 z-[65] -translate-x-1/2"
        style={{ bottom: bottomOffset }}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (!next || !e.currentTarget.contains(next)) setPaused(false);
        }}
      >
        <div className="flex items-center gap-2 rounded-full border border-line bg-surface/95 px-3 py-1.5 shadow-[var(--sg-shadow-popover)]">
          <span
            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-status-success/15 text-status-success"
            aria-hidden="true"
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
          <span
            role="status"
            aria-live="polite"
            aria-atomic="true"
            data-completion-text
            className="flex items-center gap-1.5 whitespace-nowrap text-meta leading-4 text-ink"
          >
            <span>{feedback.text}</span>
            {milestoneCopy && (
              <span data-celebration-copy className="text-accent">
                {milestoneCopy}
              </span>
            )}
            {feedback.encouragement && (
              <span data-encouragement-copy className="text-ink-muted">
                {milestoneCopy ? `· ${feedback.encouragement}` : feedback.encouragement}
              </span>
            )}
          </span>
          {canUndo && (
            <button
              type="button"
              data-completion-undo
              onClick={() => {
                if (feedback.undoId) onUndo(feedback.undoId);
                onDismiss(feedback.id);
              }}
              className="inline-flex min-h-6 shrink-0 items-center gap-1 rounded-full border border-line-strong px-2 py-0.5 text-meta leading-4 font-medium text-ink-secondary transition-colors hover:border-accent/60 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              撤销
            </button>
          )}
          <button
            type="button"
            aria-label="关闭完成提示"
            data-completion-dismiss
            onClick={() => onDismiss(feedback.id)}
            className="shrink-0 rounded-full px-1 text-meta leading-4 text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            ×
          </button>
        </div>
      </div>
    </>
  );
}
