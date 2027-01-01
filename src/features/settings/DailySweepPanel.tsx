import { ChevronRight, Loader2, ScanLine } from 'lucide-react';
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
 * 「立即扫描」+ 上次扫描时间；上次摘要（Item 114：默认折叠为一行摘要，点开看
 * 逐条 notice + 被跳过的对象计数）。开关只管启动自动扫描，关掉后手动按钮仍可用
 * （用户显式请求的执行不属于「自动推进」，不需要被开关拦住）。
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
      className="rounded-lg border border-line bg-surface sg-settings-card"
    >
      <div className="sg-settings-row">
        <h3 className="min-w-0 shrink-0 truncate text-title font-semibold text-ink">每日结算</h3>
        {/* Item 162（§28.3 · 修 R31 P0-3）：开关 label 只包「状态字 + 开关」（宽度自适应、不撑满行），
            读序「每日结算 … 已开启 [开关]」；标题不再被挤成竖排，开关不再溢出卡片。 */}
        <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-meta font-normal text-ink-muted">
          <span data-daily-sweep-state>{enabled ? '已开启' : '已关闭'}</span>
          <input
            type="checkbox"
            data-daily-sweep-toggle
            checked={enabled}
            onChange={(e) => void onToggleEnabled(e.target.checked)}
            className="h-4 w-4 accent-[var(--sg-accent,theme(colors.blue.600))]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          data-daily-sweep-run
          onClick={onRunNow}
          disabled={busy}
          aria-busy={busy}
          className="sg-settings-btn inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface text-label font-medium text-ink transition-colors hover:bg-surface-muted disabled:opacity-50"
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
        <details
          data-daily-sweep-details
          className="group rounded-md border border-line bg-surface-muted/60 sg-settings-field"
        >
          <summary
            className="flex cursor-pointer list-none items-center gap-1.5 marker:content-none"
            title={summary.text}
          >
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-open:rotate-90"
              aria-hidden="true"
            />
            <span data-daily-sweep-summary className="min-w-0 flex-1 truncate text-label font-medium text-ink">
              {summary.text}
            </span>
            {summary.notices.length > 0 && (
              <span className="shrink-0 text-meta text-ink-muted tabular-nums">
                {summary.notices.length} 条提示
              </span>
            )}
          </summary>
          <div className="mt-2 space-y-1.5" role="status" aria-live="polite" aria-atomic="true">
            {summary.notices.length > 0 ? (
              <ul className="space-y-1">
                {summary.notices.map((notice, index) => (
                  <li key={`${index}-${notice}`} className="text-meta text-ink-secondary">
                    · {notice}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-meta text-ink-muted">
              本次自动推进 {summary.patchCount} 个对象
              {summary.longOverdueBills > 0
                ? ` · 其中 ${summary.longOverdueBills} 个账单长期逾期待确认`
                : ''}
              {skippedCount > 0 ? ` · 跳过 ${skippedCount} 个（当天已改过或字段被人工锁定）` : ''}
            </p>
          </div>
        </details>
      ) : null}
    </section>
  );
}
