/**
 * 待确认队列（R13 / 需求 1）：统一收件箱。
 *
 * 过期对象在「问一次」之后进入这里——支持单条采纳 / 驳回 / 顺延 / 按默认处理，
 * 以及「全部按默认处理」批量收敛；沉默超时会由过期策略自动按默认动作收敛
 * （不依赖用户答复），并在下方「最近自动处理」里可撤销（30 天台账）。
 *
 * Item 107：对齐全站字阶与详情面板控件语言（`.sg-detail-btn` / 分组标题 /
 * 统一卡片圆角与间距），删除冗余说明文字，移动端操作热区 ≥40px。
 */
import { AlertTriangle, Archive, CalendarClock, Check, CheckCheck, Inbox, RefreshCw, RotateCcw } from 'lucide-react';
import type { ShiguangObject } from '@shiguang/core';
import {
  expiryActionLabel,
  expiryRuleLabel,
  type ExpiryUndoEntry,
  type PendingDecision,
  type PendingReviewEntry,
} from '../utils/expiryPolicy';
import { getObjectTitle, getSpecLabel } from '../utils/format';

export interface PendingReviewViewProps {
  entries: PendingReviewEntry[];
  undoEntries: ExpiryUndoEntry[];
  /** 实时对象（撤销台账只显示对象标题 + 类型，不暂露 urn）。 */
  objects?: ShiguangObject[];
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
  objects = [],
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
  const objectsById = new Map(objects.map((obj) => [obj.object_id, obj]));

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4" data-pending-review-view>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Inbox className="h-[18px] w-[18px] shrink-0 text-accent" aria-hidden="true" />
          <h2 className="sg-large-title text-display font-semibold tracking-tight text-ink">
            待确认
          </h2>
          <span className="sg-meta sg-num" data-pending-count>
            {entries.length > 0 ? `${entries.length} 条` : '已清空'}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <label className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-meta leading-4 text-ink-muted">
            <span className="hidden shrink-0 sm:inline">默认策略</span>
            <select
              aria-label="过期信息默认策略"
              value={mode}
              onChange={(e) => onModeChange(e.target.value as 'ask' | 'auto' | 'off')}
              className="sg-detail-field-box max-w-full text-meta leading-4"
            >
              <option value="ask">问一次，超时自动处理</option>
              <option value="auto">不问直接处理</option>
              <option value="off">只提示不自动处理</option>
            </select>
          </label>
          <button
            type="button"
            onClick={onScanNow}
            disabled={busy}
            title="立即运行一轮过期扫描"
            className="sg-detail-btn shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            立即扫描
          </button>
        </div>
      </header>

      {entries.length === 0 ? (
        <div
          className="flex flex-col items-center rounded-xl border border-line bg-surface px-4 py-10 text-center"
          data-pending-empty
        >
          <Inbox className="h-5 w-5 text-ink-muted" aria-hidden="true" />
          <p className="mt-2 text-title font-medium text-ink">没有待确认项</p>
          <p className="mt-1 sg-meta">逾期的待办 / 账单 / 长期未推进的对象会自动出现在这里。</p>
        </div>
      ) : (
        <section className="sg-detail-section" aria-label="待确认列表">
          <div className="sg-detail-section__head">
            <h3 className="sg-detail-section__title">
              等待确认
              <span className="sg-detail-section__count">{entries.length}</span>
            </h3>
            <div className="flex items-center gap-2">
              {escalatedCount > 0 && (
                <span className="inline-flex items-center gap-1 text-meta leading-4 text-status-warning">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {escalatedCount} 条优先
                </span>
              )}
              <button
                type="button"
                onClick={onApplyAllDefault}
                disabled={busy}
                data-pending-apply-all
                className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                全部按默认处理
              </button>
            </div>
          </div>
          <ul className="space-y-2">
            {entries.map((entry) => {
              const title = getObjectTitle(entry.object);
              const rule = entry.rule;
              return (
                <li
                  key={entry.object.object_id}
                  data-pending-item={entry.object.object_id}
                  className={`rounded-xl border bg-surface px-3 py-2.5 shadow-[var(--sg-shadow-card)] ${
                    entry.escalated ? 'border-status-warning/50' : 'border-line'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    {entry.escalated && (
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-warning"
                        aria-label="需要优先处理"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="shrink-0 rounded-md border border-line bg-surface-muted px-1.5 py-px text-meta leading-4 text-ink-muted">
                          {getSpecLabel(entry.object.spec_urn)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenObject(entry.object)}
                          title={`打开「${title}」`}
                          className="min-w-0 truncate text-title font-medium text-ink hover:text-accent hover:underline focus-visible:outline-none focus-visible:underline"
                        >
                          {title}
                        </button>
                      </div>
                      <p className="mt-1 text-body leading-5 text-ink-secondary">{entry.copy}</p>
                      <p className="mt-0.5 sg-subtle">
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
                  <div
                    className="mt-2 flex flex-wrap items-center gap-1.5"
                    data-pending-actions
                  >
                    <button
                      type="button"
                      data-pending-accept
                      disabled={busy}
                      onClick={() => onDecide(entry, 'accept')}
                      className="sg-detail-btn sg-detail-btn--primary disabled:opacity-50"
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
                        className="sg-detail-btn disabled:opacity-50"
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
                      className="sg-detail-btn disabled:opacity-50"
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      不再需要（归档）
                    </button>
                    <button
                      type="button"
                      data-pending-default
                      disabled={busy}
                      onClick={() => onDecide(entry, 'apply_default')}
                      className="sg-detail-btn sg-detail-btn--ghost disabled:opacity-50"
                    >
                      按默认处理
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {undoEntries.length > 0 && (
        <section className="sg-detail-section sg-detail-section--divided" aria-label="最近自动处理">
          <div className="sg-detail-section__head">
            <h3 className="sg-detail-section__title">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              最近自动处理
              <span className="sg-detail-section__count">{undoEntries.length}</span>
            </h3>
          </div>
          <ul className="divide-y divide-line/70 rounded-xl border border-line bg-surface">
            {undoEntries
              .slice()
              .reverse()
              .slice(0, 8)
              .map((entry) => {
                const target = objectsById.get(entry.object_id);
                const title = target ? getObjectTitle(target) : getSpecLabel(entry.spec_urn);
                return (
                <li
                  key={entry.id}
                  data-expiry-undo-item={entry.id}
                  className="flex items-center justify-between gap-2 px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body leading-5 text-ink-secondary">
                      {expiryRuleLabel(entry.rule_id)} · {title}
                    </span>
                    <span className="block sg-subtle">
                      {formatTime(entry.at)} · {getSpecLabel(entry.spec_urn)} ·{' '}
                      {expiryActionLabel(entry.reason)}
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onUndoEntry(entry.id)}
                    className="sg-detail-btn shrink-0 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    撤销
                  </button>
                </li>
                );
              })}
          </ul>
        </section>
      )}
    </div>
  );
}
