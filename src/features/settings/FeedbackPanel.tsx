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
      className="rounded-lg border border-line bg-surface sg-settings-card"
    >
      <h3 className="text-title font-semibold text-ink">动效与反馈</h3>
      {/* Item 162（design.md §28.3 · 修 R31 P0-3）：开关行 anatomy 固定
          文案 14/500 flex-1 min-w-0 → 状态 12/400 ink-muted shrink-0 → Switch 44×26 shrink-0，行高 44 gap 12；
          读序「动效 开 [开关]」「提示音 关 [开关]」（原 row-reverse 把状态字甩到最左、错序）。 */}
      <div className="sg-settings-row" data-feedback-motion-row>
        <label
          data-feedback-motion-toggle
          className="sg-settings-switch-row inline-flex w-full cursor-pointer items-center gap-3 text-ink"
        >
          <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">动效</span>
          <span className="shrink-0 text-meta font-normal text-ink-muted">
            {prefs.motion ? '开' : '关'}
          </span>
          <input
            type="checkbox"
            checked={prefs.motion}
            onChange={(e) => onToggleMotion(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent)]"
          />
        </label>
      </div>
      <div className="sg-settings-row" data-feedback-sound-row>
        <label
          data-feedback-sound-toggle
          className="sg-settings-switch-row inline-flex w-full cursor-pointer items-center gap-3 text-ink"
        >
          <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">提示音</span>
          <span className="shrink-0 text-meta font-normal text-ink-muted">
            {prefs.sound ? '开' : '关'}
          </span>
          <input
            type="checkbox"
            checked={prefs.sound}
            onChange={(e) => onToggleSound(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent)]"
          />
        </label>
      </div>
    </section>
  );
}
