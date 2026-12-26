import { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import {
  DEBUG_VERDICT_CHOICES,
  describeFeedbackBadge,
} from '../../utils/aiDebugLog';
import type { AiDebugLogFeedback, DebugLogVerdict } from '@shiguang/core';

export interface DebugFeedbackPanelProps {
  /** Verdict/note already stored on the log (inline panel shows当前值). */
  feedback?: AiDebugLogFeedback;
  /** Called on save; empty verdict + empty note clears the feedback block. */
  onSave: (patch: { verdict?: DebugLogVerdict; note?: string }) => void | Promise<void>;
  onCancel: () => void;
  /** Shown above the controls (e.g. the AI answer being rated). */
  summary?: string;
  compact?: boolean;
}

/**
 * 三态 + 说明文本的反馈小面板（ADR-008 §5）：toast 上的「反馈」按钮和
 * 设置页详情共用这一个组件，保证两处行为完全一致。保存时机是「编辑即存」：
 * 点三态按钮立即保存，说明文本在失焦/保存按钮时保存。
 */
export function DebugFeedbackPanel({
  feedback,
  onSave,
  onCancel,
  summary,
  compact = false,
}: DebugFeedbackPanelProps) {
  const [verdict, setVerdict] = useState<DebugLogVerdict | undefined>(feedback?.verdict);
  const [note, setNote] = useState<string>(feedback?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  /** 保存失败必须可见（P0-11）：红字 + 不更新「已保存」。 */
  const [saveError, setSaveError] = useState<string | null>(null);

  // 面板切换到另一条日志时重置本地草稿。
  useEffect(() => {
    setVerdict(feedback?.verdict);
    setNote(feedback?.note ?? '');
    setSavedAt(null);
    setSaveError(null);
  }, [feedback?.verdict, feedback?.note]);

  const persist = async (patch: { verdict?: DebugLogVerdict; note?: string }) => {
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(patch);
      setSavedAt(Date.now());
    } catch (err) {
      // 不更新 savedAt：界面上不能出现「已保存」而实际失败的假象。
      setSaveError(err instanceof Error ? err.message : '反馈保存失败，请重试。');
    } finally {
      setSaving(false);
    }
  };

  const pickVerdict = (next: DebugLogVerdict) => {
    const value = verdict === next ? undefined : next;
    setVerdict(value);
    void persist({ verdict: value, note });
  };

  const badge = describeFeedbackBadge(feedback);

  return (
    <div
      data-debug-feedback-panel
      className={`space-y-2 rounded-lg border border-line bg-surface-muted/60 p-2.5 ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      {summary && (
        <p className="line-clamp-2 text-[11px] leading-relaxed text-ink-muted">{summary}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {DEBUG_VERDICT_CHOICES.map((choice) => {
          const active = verdict === choice.verdict;
          return (
            <button
              key={choice.verdict}
              type="button"
              data-debug-verdict={choice.verdict}
              aria-pressed={active}
              onClick={() => pickVerdict(choice.verdict)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? 'border-accent bg-accent text-white dark:text-slate-950'
                  : 'border-line-strong bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <span aria-hidden="true">{choice.emoji}</span>
              {choice.label}
            </button>
          );
        })}
        {badge && (
          <span className="ml-auto text-[10px] text-ink-muted" data-debug-feedback-badge>
            {badge.text}
          </span>
        )}
      </div>
      <textarea
        data-debug-feedback-note
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="我发现的问题…（例如：应该关联到另一篇笔记）"
        rows={compact ? 2 : 3}
        className="w-full resize-y rounded-md border border-line bg-surface px-2 py-1.5 text-[11px] leading-relaxed text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
      />
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-debug-feedback-save
          disabled={saving}
          onClick={() => void persist({ verdict, note })}
          className="inline-flex items-center gap-1 rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-white dark:text-slate-950 hover:bg-accent-hover transition-colors disabled:opacity-60"
        >
          <Check className="w-3 h-3" aria-hidden="true" />
          保存反馈
        </button>
        <button
          type="button"
          data-debug-feedback-cancel
          onClick={onCancel}
          className="inline-flex items-center gap-1 rounded-md border border-line-strong px-2.5 py-1 text-[11px] text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors"
        >
          <X className="w-3 h-3" aria-hidden="true" />
          收起
        </button>
        {savedAt !== null && !saving && !saveError && (
          <span
            className="text-[10px] text-ink-muted"
            data-debug-feedback-saved
            role="status"
            aria-live="polite"
          >
            已保存
          </span>
        )}
        {saveError && (
          <span
            className="text-[10px] text-red-600 dark:text-red-400"
            data-debug-feedback-error
            role="alert"
          >
            保存失败：{saveError}
          </span>
        )}
      </div>
    </div>
  );
}
