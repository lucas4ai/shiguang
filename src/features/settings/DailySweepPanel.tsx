import { Loader2, ScanLine } from 'lucide-react';
import { formatFullTime } from '../../utils/format';
import type { DailySweepSummary } from '../../utils/dailySweep';

export interface DailySweepPanelProps {
  /** 开关（meta `daily_sweep_enabled`，默认开）。 */
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void | Promise<void>;
  /** 上次扫描摘要（meta `daily_sweep_last_summary`），从未跑过为 null。 */
  summary: DailySweepSummary | null;
  /** 扫描进行中（按钮禁用 + 旋转态）。 */
  busy: boolean;
  /** 「立即扫描」→ `handleRunDailySweep('manual')`。 */
  onRunNow: () => void;
}

/**
 * 设置页「每日结算」面板（ADR-012）。
 *
 * 三块：开关 + 说明（保守推进的边界、可 30s 撤销、一天最多一次）；
 * 「立即扫描」+ 上次扫描时间；上次摘要（一行汇总 + 逐条 notice + 被跳过的
 * 对象计数）。开关只管启动自动扫描，关掉后手动按钮仍可用（用户显式请求
 * 的执行不属于「自动推进」，不需要被开关拦住）。
 */
export function DailySweepPanel({
  enabled,
  onToggleEnabled,
  summary,
  busy,
  onRunNow,
}: DailySweepPanelProps) {
  const skippedCount = summary?.skipped.length ?? 0;

  return (
    <section
      data-daily-sweep-panel
      className="rounded-lg border border-line bg-surface p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-strong font-semibold text-ink">每日结算</h3>
          <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
            每天最多跑一次，只做<strong className="font-medium text-ink-secondary">保守的时间状态推进</strong>：日程结束后自动归档、逾期待办提示、
            生日/纪念日提醒按今天重算、剪藏久拖未读提示。
            <strong className="font-medium text-ink-secondary">账单永远不会被自动标记已付</strong>
            （付没付只有你知道），只在你逾期未付时提醒；逾期待办默认也只提示、不会自己「完成」。
          </p>
          <p className="text-meta text-ink-muted leading-relaxed max-w-2xl">
            所有写入都以「系统」身份记入活动日志，整批共用同一条 30 秒可撤销提示：
            点「拒绝」即可把这一批还原，不会被悄悄改掉。
          </p>
        </div>
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-meta font-medium text-ink">
          <input
            type="checkbox"
            data-daily-sweep-toggle
            checked={enabled}
            onChange={(e) => void onToggleEnabled(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent,theme(colors.blue.600))]"
          />
          {enabled ? '已开启' : '已关闭'}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          data-daily-sweep-run
          onClick={onRunNow}
          disabled={busy}
          aria-busy={busy}
          className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-meta font-medium text-ink hover:bg-surface-muted transition-colors disabled:opacity-50"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ScanLine className="w-3.5 h-3.5" />
          )}
          立即扫描
        </button>
        <p className="text-meta text-ink-muted tabular-nums">
          上次扫描：{summary ? formatFullTime(summary.at) : '尚未扫描'}
          {summary ? ` · ${summary.trigger === 'manual' ? '手动' : '启动自动'}` : ''}
        </p>
      </div>

      {summary ? (
        <div
          className="space-y-2 rounded-md border border-line bg-surface-muted/60 p-3"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <p className="text-meta font-medium text-ink" data-daily-sweep-summary>
            {summary.text}
          </p>
          {summary.notices.length > 0 ? (
            <ul className="space-y-1">
              {summary.notices.map((notice, index) => (
                <li key={`${index}-${notice}`} className="text-meta text-ink-secondary leading-relaxed">
                  · {notice}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-meta text-ink-muted leading-relaxed">
            本次自动推进 {summary.patchCount} 个对象
            {summary.longOverdueBills > 0
              ? ` · 其中 ${summary.longOverdueBills} 个账单长期逾期待确认`
              : ''}
            {skippedCount > 0 ? ` · 跳过 ${skippedCount} 个（当天已改过或字段被人工锁定）` : ''}
          </p>
        </div>
      ) : (
        <p className="text-meta text-ink-muted">还没有结算记录；下次启动应用或点「立即扫描」会跑一次。</p>
      )}
    </section>
  );
}
