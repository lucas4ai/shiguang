/**
 * 记录页数据层（design.md v3.0 §26.2 · Item 142）。
 *
 * `buildHomeFacts()` 是**纯函数**（无 React / 无 repository / 无 DOM），把对象、活动日志、
 * 每日结算摘要、待确认队列、整理历史整理成记录页 4 块信息架构所需的只读事实：
 *
 *  1. `today`    今日状态 —— 日期 + 今日完成/总数 + 结算状态（已结算/未结算）+ 待确认数；
 *  2. `pending`  待处理   —— 待确认队列前 2 + 逾期待办（按截止昇序）前 2，≤ 4 行；
 *  3. `aiResults` AI 结果  —— 最近一次 AI 整理 / 每日结算结果摘要，≤ 2 条（无则整块隐藏）；
 *  4. `activity` 最近活动 —— 未删除对象按 `updated_at` 降序，≤ 4 行。
 *
 * `useHomeFacts()` 只是把输入 memo 化的薄封装，供 `RecordPage` 直接消费。
 */
import { useMemo } from 'react';
import {
  computeTodayTodoProgress,
  type ActivityLog,
  type ShiguangObject,
} from '@shiguang/core';
import { getObjectTitle, getSpecLabel } from '../../utils/format';
import type { DailySweepSummary } from '../../utils/dailySweep';
import type { PendingReviewEntry } from '../../utils/expiryPolicy';
import type { IngestHistoryEntry } from '../ingest/ingestStore';
import { todoGroupOf, todoStatusOf } from '../todo/todoUtils';

export interface HomeTodayStatus {
  /** `12-31 周四` */
  dateLabel: string;
  doneToday: number;
  total: number;
  /** `dailySweepSummary` 存在即「已结算」。 */
  settled: boolean;
  pendingCount: number;
  /** 今日分母 / 待确认 / 结算均无 → 只显示日期 + 「今天还没有记录」。 */
  hasRecord: boolean;
}

export interface HomePendingItem {
  key: string;
  kind: 'review' | 'overdue';
  objectId: string;
  specLabel: string;
  title: string;
  /** 行右缘 meta（`待确认` / `逾期 N 天`）。 */
  meta: string;
  urgent: boolean;
}

export interface HomeAiResultItem {
  key: string;
  title: string;
  detail: string;
  timeText: string;
}

export interface HomeActivityItem {
  key: string;
  objectId: string;
  title: string;
  meta: string;
}

export interface HomeFacts {
  state: 'facts' | 'empty';
  today: HomeTodayStatus;
  pending: HomePendingItem[];
  aiResults: HomeAiResultItem[];
  activity: HomeActivityItem[];
  counts: {
    pending: number;
    ai: number;
    activity: number;
  };
}

export interface BuildHomeFactsInput {
  objects: readonly ShiguangObject[];
  activityLogs?: readonly ActivityLog[];
  dailySweepSummary?: DailySweepSummary | null;
  pendingReviews?: readonly PendingReviewEntry[];
  ingestHistory?: readonly IngestHistoryEntry[];
  now?: Date;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const MAX_PENDING_REVIEWS = 2;
const MAX_OVERDUE_TODOS = 2;
const MAX_AI_RESULTS = 2;
const MAX_ACTIVITY_ROWS = 4;
const DAY_MS = 86_400_000;

const pad2 = (n: number) => String(n).padStart(2, '0');

function formatDateLabel(now: Date): string {
  return `${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${WEEKDAYS[now.getDay()]}`;
}

/** 相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前 / MM-DD。 */
export function formatHomeRelativeTime(iso: string | number, now: Date): string {
  const ms = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diff = now.getTime() - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < DAY_MS) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * DAY_MS) return `${Math.floor(diff / DAY_MS)} 天前`;
  const d = new Date(ms);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function overdueDaysOf(dueRaw: string, now: Date): number {
  const due = new Date(dueRaw);
  if (Number.isNaN(due.getTime())) return 1;
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDue = new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime();
  return Math.max(1, Math.round((startToday - startDue) / DAY_MS));
}

function scopeLabelOf(scopeKind: string): string {
  switch (scopeKind) {
    case 'home':
      return '首页自动分流';
    case 'type':
      return '对象作用域';
    case 'object':
      return '对象补充';
    case 'search':
      return '检索作用域';
    default:
      return scopeKind || 'AI 整理';
  }
}

function formatDuration(durationMs: number | null): string {
  if (durationMs === null || !Number.isFinite(durationMs)) return '';
  const secs = durationMs / 1000;
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const m = Math.floor(secs / 60);
  const s = Math.round(secs % 60);
  return `${m}m ${pad2(s)}s`;
}

export function buildHomeFacts(input: BuildHomeFactsInput): HomeFacts {
  const now = input.now ?? new Date();
  const objects = input.objects;
  const liveObjects = objects.filter((obj) => !obj.deleted_at && !obj.purged_at);
  const dailySweepSummary = input.dailySweepSummary ?? null;
  const pendingReviews = input.pendingReviews ?? [];
  const ingestHistory = input.ingestHistory ?? [];

  // ── 1. 今日状态 ────────────────────────────────────────────────────────────
  const progress = computeTodayTodoProgress(objects, now, -now.getTimezoneOffset());
  const settled = Boolean(dailySweepSummary);
  const pendingCount = pendingReviews.length;
  const hasRecord = progress.total > 0 || pendingCount > 0 || settled;
  const today: HomeTodayStatus = {
    dateLabel: formatDateLabel(now),
    doneToday: progress.doneToday,
    total: progress.total,
    settled,
    pendingCount,
    hasRecord,
  };

  // ── 2. 待处理（待确认前 2 + 逾期待办前 2） ─────────────────────────────────
  const pending: HomePendingItem[] = [];
  for (const entry of pendingReviews.slice(0, MAX_PENDING_REVIEWS)) {
    pending.push({
      key: `review:${entry.object.object_id}:${entry.record.asked_at}`,
      kind: 'review',
      objectId: entry.object.object_id,
      specLabel: getSpecLabel(entry.object.spec_urn),
      title: entry.copy,
      meta: '待确认',
      urgent: entry.escalated,
    });
  }
  const overdueTodos = liveObjects
    .filter((obj) => {
      if (obj.spec_urn !== 'urn:shiguang:object:todo:1') return false;
      const status = todoStatusOf(obj);
      if (status !== 'open' && status !== 'in_progress') return false;
      return todoGroupOf(obj, now) === 'overdue';
    })
    .sort((a, b) => String(a.payload?.due_at ?? '').localeCompare(String(b.payload?.due_at ?? '')))
    .slice(0, MAX_OVERDUE_TODOS);
  for (const obj of overdueTodos) {
    const dueRaw = typeof obj.payload?.due_at === 'string' ? obj.payload.due_at : '';
    pending.push({
      key: `overdue:${obj.object_id}`,
      kind: 'overdue',
      objectId: obj.object_id,
      specLabel: getSpecLabel(obj.spec_urn),
      title: getObjectTitle(obj),
      meta: `逾期 ${overdueDaysOf(dueRaw, now)} 天`,
      urgent: true,
    });
  }

  // ── 3. AI 结果（最近整理 + 每日结算，按时间倒序 ≤ 2） ──────────────────────
  const aiCandidates: Array<HomeAiResultItem & { ts: number }> = [];
  const latestDoneIngest = [...ingestHistory]
    .filter((entry) => entry.status === 'done')
    .sort((a, b) => b.finishedAt - a.finishedAt)[0];
  if (latestDoneIngest) {
    const duration = formatDuration(latestDoneIngest.durationMs);
    aiCandidates.push({
      key: `ingest:${latestDoneIngest.id}`,
      title: `已整理「${latestDoneIngest.preview || '未命名输入'}」`,
      detail: [scopeLabelOf(latestDoneIngest.scopeKind), duration ? `耗时 ${duration}` : '']
        .filter(Boolean)
        .join(' · '),
      timeText: formatHomeRelativeTime(latestDoneIngest.finishedAt, now),
      ts: latestDoneIngest.finishedAt,
    });
  }
  const sweepHasFacts = Boolean(
    dailySweepSummary && (dailySweepSummary.patchCount > 0 || dailySweepSummary.notices.length > 0)
  );
  if (sweepHasFacts && dailySweepSummary) {
    const sweepMs = Date.parse(dailySweepSummary.at);
    aiCandidates.push({
      key: `sweep:${dailySweepSummary.at}`,
      title: '今日结算',
      detail: dailySweepSummary.text,
      timeText: formatHomeRelativeTime(dailySweepSummary.at, now),
      ts: Number.isFinite(sweepMs) ? sweepMs : 0,
    });
  }
  const aiResults = aiCandidates
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_AI_RESULTS)
    .map(({ ts: _ts, ...rest }) => rest);

  // ── 4. 最近活动（updated_at 降序 ≤ 4） ────────────────────────────────────
  const activity: HomeActivityItem[] = [...liveObjects]
    .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')))
    .slice(0, MAX_ACTIVITY_ROWS)
    .map((obj) => ({
      key: `activity:${obj.object_id}`,
      objectId: obj.object_id,
      title: getObjectTitle(obj),
      meta: formatHomeRelativeTime(obj.updated_at, now),
    }));

  // 空态 = 0 对象且无任何事实块（每日结算摘要本身不把 0 对象页面变成「有事实」）。
  const hasFacts =
    liveObjects.length > 0 ||
    today.total > 0 ||
    pending.length > 0 ||
    aiResults.length > 0 ||
    activity.length > 0;

  return {
    state: hasFacts ? 'facts' : 'empty',
    today,
    pending,
    aiResults,
    activity,
    counts: {
      pending: pendingCount + overdueTodos.length,
      ai: aiResults.length,
      activity: activity.length,
    },
  };
}

export interface UseHomeFactsInput extends BuildHomeFactsInput {
  /** 稳定依赖：对象/摘要/队列等变化时重算（内部 useMemo）。 */
  reloadKey?: number;
}

/** React 薄封装：输入不变不重算（纯函数仍可直接单测）。 */
export function useHomeFacts(input: UseHomeFactsInput): HomeFacts {
  const {
    objects,
    activityLogs,
    dailySweepSummary,
    pendingReviews,
    ingestHistory,
    now,
    reloadKey,
  } = input;
  return useMemo(
    () =>
      buildHomeFacts({
        objects,
        activityLogs,
        dailySweepSummary,
        pendingReviews,
        ingestHistory,
        now,
      }),
    // reloadKey 仅作为显式重算信号（parent 每次 refreshState 后 +1）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [objects, activityLogs, dailySweepSummary, pendingReviews, ingestHistory, now, reloadKey]
  );
}
