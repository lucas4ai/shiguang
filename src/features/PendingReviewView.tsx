/**
 * 待确认队列（R13 / 需求 1）：统一收件箱。
 *
 * 过期对象在「问一次」之后进入这里——支持单条采纳 / 驳回 / 顺延 / 按默认处理，
 * 以及「全部按建议处理」批量收敛；沉默超时会由过期策略自动按默认动作收敛
 * （不依赖用户答复），并在下方「最近自动处理」里可撤销（30 天台账）。
 */
import { AlertTriangle, Archive, CalendarClock, Check, CheckCheck, Inbox, RefreshCw, RotateCcw } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import type { ExpiryUndoEntry, PendingDecision, PendingReviewEntry } from '../utils/expiryPolicy';
import { getObjectTitle, getSpecLabel } from '../utils/format';

export interface PendingReviewViewProps {
  entries: PendingReviewEntry[];
  undoEntries: ExpiryUndoEntry[];
  busy: boolean;
  /** 自动收敛模式（ask = 问一次后沉默超时收敛；off = 只提示不写）。 */
  mode: 'ask' | 'auto' | 'off';
  onModeChange: (mode: 'ask' | 'auto' | 'off') => void;
  onDecide: (entry: PendingReviewEntry, decision: PendingDecision) => void;
  onApplyAllDefault: () => void;
  onUndoEntry: (entryId: string) => void;
  onScanNow: () => void;
  onOpenObject: (obj: ShiguangObject) => void;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function PendingReviewView({
  entries,
  undoEntries,
  busy,
  mode,
  onModeChange,
  onDecide,
  onApplyAllDefault,
  onUndoEntry,
  onScanNow,
  onOpenObject,
}: PendingReviewViewProps) {
  const escalatedCount = entries.filter((entry) => entry.escalated).length;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4" data-pending-review-view>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Inbox className="h-[18px] w-[18px] shrink-0 text-accent" aria-hidden="true" />
          <h2 className="text-display leading-[30px] font-semibold text-ink">待确认</h2>
          <span className="sg-meta sg-num" data-pending-count>
            {entries.length > 0 ? `${entries.length} 条等待确认` : '已清空'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-meta leading-4 text-ink-muted">
            <span className="hidden sm:inline">默认策略</span>
            <select
              aria-label="过期信息默认策略"
              value={mode}
              onChange={(e) => onModeChange(e.target.value as 'ask' | 'auto' | 'off')}
              className="rounded-md border border-line bg-surface px-2 py-1 text-meta leading-4 text-ink-secondary focus:border-accent focus:outline-none"
            >
              <option value="ask">问一次，沉默超时收敛</option>
              <option value="auto">不问直接收敛</option>
              <option value="off">只提示不自动处理</option>
            </select>
          </label>
          <button
            type="button"
            onClick={onScanNow}
            disabled={busy}
            title="立即运行一轮过期扫描（惰性计算 + 手动触发）"
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-meta leading-4 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface-muted hover:text-ink disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            立即扫描
          </button>
        </div>
      </header>

      <p className="sg-meta leading-5">
        过期对象会在这里问一次；超过时限仍未答复时，自动按默认动作收敛（归档 / 关闭 / 顺延），不会再无限堆积。
        所有自动动作可追溯、可撤销。
      </p>

      {entries.length === 0 ? (
        <div
          className="rounded-xl border border-line bg-surface px-4 py-10 text-center"
          data-pending-empty
        >
          <p className="text-title font-medium text-ink">没有待确认项</p>
          <p className="mt-1 sg-meta">逾期的待办 / 账单 / 长期未推进的对象会自动出现在这里。</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="sg-meta">
              {escalatedCount > 0 ? `${escalatedCount} 条需要优先看一下` : '全部待确认'}
            </span>
            <button
              type="button"
              onClick={onApplyAllDefault}
              disabled={busy}
              data-pending-apply-all
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-accent px-2.5 text-meta leading-4 font-medium text-white transition-colors hover:bg-accent-hover disabled:opacity-50 dark:text-slate-950"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              全部按默认处理
            </button>
          </div>
          <ul className="space-y-2" aria-label="待确认列表">
            {entries.map((entry) => {
              const title = getObjectTitle(entry.object);
              const rule = entry.rule;
              return (
                <li
                  key={entry.object.object_id}
                  data-pending-item={entry.object.object_id}
                  className={`rounded-xl border bg-surface px-3.5 py-3 shadow-[var(--sg-shadow-card)] ${
                    entry.escalated ? 'border-status-warning/50' : 'border-line'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {entry.escalated && (
                          <AlertTriangle
                            className="h-3.5 w-3.5 shrink-0 text-status-warning"
                            aria-label="需要优先处理"
                          />
                        )}
                        <span className="rounded-full border border-line bg-surface-muted px-1.5 py-px text-meta leading-4 text-ink-muted">
                          {getSpecLabel(entry.object.spec_urn)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenObject(entry.object)}
                          title={`打开「${title}」`}
                          className="min-w-0 truncate text-title leading-[22px] font-medium text-ink hover:text-accent hover:underline"
                        >
                          {title}
                        </button>
                      </div>
                      <p className="mt-1 text-body leading-5 text-ink-secondary">{entry.copy}</p>
                      <p className="mt-1 sg-subtle">
                        问询于 {formatTime(entry.record.asked_at)} · 超时后自动
                        {entry.fallback_action === 'defer'
                          ? '顺延'
                          : entry.fallback_action === 'close'
                            ? '关闭'
                            : entry.fallback_action === 'downgrade'
                              ? '降级'
                              : '归档'}
                        （{formatTime(entry.timeoutAt)}）
                        {entry.record.defer_count > 0 ? ` · 已顺延 ${entry.record.defer_count} 次` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-pending-accept
                      disabled={busy}
                      onClick={() => onDecide(entry, 'accept')}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-accent px-2.5 text-meta leading-4 font-medium text-white hover:bg-accent-hover disabled:opacity-50 dark:text-slate-950"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      已完成 / 已处理
                    </button>
                    {rule?.defer_days !== undefined && (
                      <button
                        type="button"
                        data-pending-defer
                        disabled={busy}
                        onClick={() => onDecide(entry, 'defer')}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-meta leading-4 font-medium text-ink-secondary hover:border-line-strong hover:bg-surface-muted disabled:opacity-50"
                      >
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        顺延 {rule.defer_days} 天
                      </button>
                    )}
                    <button
                      type="button"
                      data-pending-dismiss
                      disabled={busy}
                      onClick={() => onDecide(entry, 'dismiss')}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-line bg-surface px-2.5 text-meta leading-4 font-medium text-ink-secondary hover:border-line-strong hover:bg-surface-muted disabled:opacity-50"
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      不再需要（归档）
                    </button>
                    <button
                      type="button"
                      data-pending-default
                      disabled={busy}
                      onClick={() => onDecide(entry, 'apply_default')}
                      className="inline-flex h-7 items-center rounded-md px-2.5 text-meta leading-4 font-medium text-ink-muted transition-colors hover:text-accent disabled:opacity-50"
                    >
                      按默认处理
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {undoEntries.length > 0 && (
        <section className="space-y-2 border-t border-line pt-4" aria-label="最近自动处理">
          <h3 className="text-meta font-semibold uppercase tracking-wide text-ink-muted">
            最近自动处理（可撤销）
          </h3>
          <ul className="divide-y divide-line/70 rounded-xl border border-line bg-surface">
            {undoEntries
              .slice()
              .reverse()
              .slice(0, 8)
              .map((entry) => (
                <li
                  key={entry.id}
                  data-expiry-undo-item={entry.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body leading-5 text-ink-secondary">
                      {entry.rule_id} · {entry.reason}
                    </span>
                    <span className="block sg-subtle">
                      {formatTime(entry.at)} · {entry.spec_urn}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onUndoEntry(entry.id)}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-meta leading-4 text-ink-secondary hover:border-accent/60 hover:text-accent disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    撤销这条
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
