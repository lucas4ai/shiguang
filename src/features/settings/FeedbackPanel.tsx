import type { CompletionFeedbackPrefs } from '../../utils/completionFeedback';

export interface FeedbackPanelProps {
  prefs: CompletionFeedbackPrefs;
  onToggleMotion: (next: boolean) => void;
  onToggleSound: (next: boolean) => void;
}

/**
 * 设置页「动效与庆祝」面板（收尾实现 A / §8）：
 * 所有完成反馈动效开关集中在这一项里——
 * - 动效与庆祝（默认开）：待办勾选扩散 / 划线淡出 / 行收起 / 状态描边脉冲 / 里程碑轻量庆祝；
 * - 完成提示音（默认关）：纯本地短音，无外部资源。
 * 关闭动效后文字反馈与「撤销」短条仍然保留（不打断可撤销路径）。
 */
export function FeedbackPanel({ prefs, onToggleMotion, onToggleSound }: FeedbackPanelProps) {
  return (
    <section
      data-feedback-panel
      className="rounded-lg border border-line bg-surface sg-card-pad space-y-3"
    >
      <div className="space-y-0.5">
        <h3 className="text-title font-semibold text-ink">动效与庆祝</h3>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <label
          data-feedback-motion-toggle
          className="inline-flex cursor-pointer items-center gap-2 text-meta font-medium text-ink"
        >
          <input
            type="checkbox"
            checked={prefs.motion}
            onChange={(e) => onToggleMotion(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent)]"
          />
          动效与庆祝
          <span className="font-normal text-ink-muted">{prefs.motion ? '已开启' : '已关闭'}</span>
        </label>
        <label
          data-feedback-sound-toggle
          className="inline-flex cursor-pointer items-center gap-2 text-meta font-medium text-ink"
        >
          <input
            type="checkbox"
            checked={prefs.sound}
            onChange={(e) => onToggleSound(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent)]"
          />
          完成提示音
          <span className="font-normal text-ink-muted">{prefs.sound ? '已开启' : '默认关闭'}</span>
        </label>
      </div>
    </section>
  );
}
