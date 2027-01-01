/**
 * 记录页（`capture` / 首页）v3.0 重构 —— design.md §26.2（Item 142 · 修 R31 P0-4）。
 *
 * 4 块信息架构（按优先级）：
 *   1. 今日状态 `today`   —— 日期 + 完成/总数（tabular）+ 已结算/未结算徽标 + 待确认数；
 *   2. 待处理   `pending` —— 待确认队列前 2 + 逾期待办前 2（≤ 4 行；无内容整块隐藏）；
 *   3. AI 结果  `ai`      —— 最近一次 AI 整理 / 每日结算结果摘要（≤ 2 条；无内容整块隐藏）；
 *   4. 最近活动 `activity`—— 最近更新的对象（≤ 4 行；无内容整块隐藏）。
 *
 * 布局铁律（P0-4）：
 *   - 列宽 `max-w-2xl`（672）居中；内容区 `flex-1 min-h-0 overflow-y-auto` 是唯一滚动容器；
 *   - 有事实（`data-home-digest="facts"`）→ 内容区 `justify-start`，首块顶 = main padding-top（16）；
 *   - 空态（`data-home-digest="empty"`，0 对象）→ `grid place-items-center` 垂直居中；
 *   - composer（children）恒为列最后成员 `shrink-0`（`[data-home-composer]`），不 sticky、不补白，
 *     底边落在视口底 − padding；
 *   - 一屏不滚动：`main.scrollHeight === clientHeight`。
 *
 * 旧 `HomeDigestPanel` / `homeDigestRows` 已由 Item 164 删除（死文件清理）。
 */
import type { ReactNode } from 'react';
import { Circle, Inbox, Layers, Sparkles, BellRing } from 'lucide-react';
import type { ActivityLog, ShiguangObject } from '@shiguang/core';
import { getComposerSuggestions } from '../../utils/composerSuggestions';
import type { DailySweepSummary } from '../../utils/dailySweep';
import type { PendingReviewEntry } from '../../utils/expiryPolicy';
import type { IngestHistoryEntry } from '../ingest/ingestStore';
import { useHomeFacts, type HomeAiResultItem, type HomeActivityItem, type HomePendingItem } from './useHomeFacts';

export interface RecordPageProps {
  objects: readonly ShiguangObject[];
  activityLogs: readonly ActivityLog[];
  dailySweepSummary: DailySweepSummary | null;
  pendingReviews: readonly PendingReviewEntry[];
  ingestHistory: readonly IngestHistoryEntry[];
  reloadKey: number;
  onOpenObject: (objectId: string) => void;
  onNavigateView: (view: 'pending' | 'history' | 'objects') => void;
  /** composer 列（IngestStatusBar + 回答卡 + ResultDock + ScopeComposer），列最后成员。 */
  children: ReactNode;
}

const BLOCK_TITLE_CLASS = 'text-label font-semibold uppercase tracking-wide text-ink-muted';
const ROW_TITLE_CLASS = 'min-w-0 flex-1 truncate text-body font-medium text-ink';
const ROW_META_CLASS = 'shrink-0 text-meta tabular-nums';

function BlockHeader({
  title,
  count,
  actionLabel,
  onAction,
}: {
  title: string;
  count?: number;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div data-home-block-header className="flex h-7 items-center justify-between gap-2">
      <h2 className={BLOCK_TITLE_CLASS}>{title}</h2>
      <div className="flex items-center gap-2">
        {typeof count === 'number' && count > 0 && (
          <span className="text-label text-ink-muted tabular-nums">{count} 条</span>
        )}
        {onAction && actionLabel && (
          <button
            type="button"
            data-home-block-action
            onClick={onAction}
            className="rounded text-label font-medium text-ink-secondary transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            {actionLabel} →
          </button>
        )}
      </div>
    </div>
  );
}

function RowShell({
  objectId,
  title,
  meta,
  urgent,
  icon,
  onOpen,
}: {
  objectId: string;
  title: string;
  meta: string;
  urgent?: boolean;
  icon: ReactNode;
  onOpen: (objectId: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        data-home-row={objectId}
        onClick={() => onOpen(objectId)}
        className="flex h-10 w-full items-center gap-2 rounded px-1 text-left transition-colors hover:bg-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <span
          className={`inline-flex shrink-0 items-center ${urgent ? 'text-status-danger' : 'text-ink-muted'}`}
          aria-hidden="true"
        >
          {icon}
        </span>
        <span className={ROW_TITLE_CLASS} title={title}>
          {title}
        </span>
        <span className={`${ROW_META_CLASS} ${urgent ? 'text-status-danger' : 'text-ink-muted'}`}>
          {meta}
        </span>
      </button>
    </li>
  );
}

function PendingBlock({
  items,
  count,
  onOpen,
  onViewAll,
}: {
  items: HomePendingItem[];
  count: number;
  onOpen: (objectId: string) => void;
  onViewAll: () => void;
}) {
  return (
    <section data-home-block="pending" aria-label="待处理" className="shrink-0">
      <BlockHeader title="待处理" count={count} actionLabel="查看全部" onAction={onViewAll} />
      <ul className="mt-1">
        {items.map((item) => (
          <RowShell
            key={item.key}
            objectId={item.objectId}
            title={item.title}
            meta={item.meta}
            urgent={item.urgent}
            icon={
              item.kind === 'review' ? (
                <Inbox className="h-3.5 w-3.5" />
              ) : (
                <Circle className="h-3.5 w-3.5" />
              )
            }
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}

function AiBlock({
  items,
  count,
  onViewAll,
}: {
  items: HomeAiResultItem[];
  count: number;
  onViewAll: () => void;
}) {
  return (
    <section data-home-block="ai" aria-label="AI 结果" className="shrink-0">
      <BlockHeader title="AI 结果" count={count} actionLabel="查看全部" onAction={onViewAll} />
      <ul className="mt-1">
        {items.map((item) => (
          <li
            key={item.key}
            data-home-ai-row
            className="flex min-h-11 items-center gap-2 rounded px-1 py-1"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-medium text-ink" title={item.title}>
                {item.title}
              </span>
              <span className="block truncate text-label text-ink-muted" title={item.detail}>
                {item.detail}
              </span>
            </span>
            <span className="shrink-0 text-meta text-ink-muted tabular-nums">
              {item.timeText}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ActivityBlock({
  items,
  count,
  onOpen,
  onViewAll,
}: {
  items: HomeActivityItem[];
  count: number;
  onOpen: (objectId: string) => void;
  onViewAll: () => void;
}) {
  return (
    <section data-home-block="activity" aria-label="最近活动" className="shrink-0">
      <BlockHeader title="最近活动" count={count} actionLabel="查看全部" onAction={onViewAll} />
      <ul className="mt-1">
        {items.map((item) => (
          <RowShell
            key={item.key}
            objectId={item.objectId}
            title={item.title}
            meta={item.meta}
            icon={<Layers className="h-3.5 w-3.5" />}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </section>
  );
}

function EmptyHomeBlock() {
  const suggestions = getComposerSuggestions({ kind: 'home' }).slice(0, 3);
  return (
    <div data-home-empty className="flex flex-col items-center gap-3 px-4 text-center">
      <h2 className="text-section font-semibold text-ink">今天想记点什么？</h2>
      <p className="text-body text-ink-muted">一句话、一张图、一段语音都可以——AI 会帮你整理</p>
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {suggestions.map((item) => (
            <span
              key={item.sentence}
              data-home-empty-chip
              className="inline-flex h-6 max-w-full items-center rounded-full border border-line bg-surface px-2.5 text-label font-medium text-ink-secondary"
            >
              <span className="truncate">{item.sentence}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Divider() {
  return <div data-home-block-divider className="my-2 h-px shrink-0 bg-line" aria-hidden="true" />;
}

export function RecordPage({
  objects,
  activityLogs,
  dailySweepSummary,
  pendingReviews,
  ingestHistory,
  reloadKey,
  onOpenObject,
  onNavigateView,
  children,
}: RecordPageProps) {
  const facts = useHomeFacts({
    objects,
    activityLogs,
    dailySweepSummary,
    pendingReviews,
    ingestHistory,
    reloadKey,
  });

  const hasOtherBlocks =
    facts.pending.length > 0 || facts.aiResults.length > 0 || facts.activity.length > 0;

  return (
    <div
      data-home-digest={facts.state}
      className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col"
    >
      {/* R14 移动端 iOS Large Title（桌面无页面标题，保持 R3「双对象名消除」）。 */}
      <h1 data-mobile-page-title className="sg-large-title shrink-0 pb-1.5 md:hidden">
        记录
      </h1>

      <div
        data-home-digest-facts
        className={`sg-overlay-scroll min-h-0 flex-1 overflow-y-auto ${
          facts.state === 'facts' ? 'flex flex-col justify-start' : 'grid place-items-center'
        }`}
      >
        {facts.state === 'empty' ? (
          <EmptyHomeBlock />
        ) : (
          <>
            <section data-home-block="today" aria-label="今日状态" className="shrink-0">
              <div className="flex h-10 items-center gap-3">
                <h2
                  data-home-today-date
                  className="whitespace-nowrap text-body font-medium text-ink tabular-nums"
                >
                  {facts.today.dateLabel}
                </h2>
                {facts.today.hasRecord ? (
                  <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                    {facts.today.total > 0 && (
                      <span
                        data-home-today-progress
                        className="whitespace-nowrap text-label text-ink-secondary tabular-nums"
                      >
                        完成{' '}
                        <span className="font-medium text-ink">{facts.today.doneToday}</span>/
                        {facts.today.total}
                      </span>
                    )}
                    <span
                      data-home-sweep-badge
                      data-settled={facts.today.settled ? 'true' : 'false'}
                      className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 sg-text-2xs font-medium tabular-nums ${
                        facts.today.settled
                          ? 'bg-surface-muted text-ink-secondary'
                          : 'bg-status-warning/10 text-status-warning'
                      }`}
                    >
                      {facts.today.settled ? '已结算' : '未结算'}
                    </span>
                    {facts.today.pendingCount > 0 && (
                      <span
                        data-home-pending-badge
                        className="inline-flex h-5 shrink-0 items-center rounded-full bg-surface-muted px-2 sg-text-2xs font-medium text-ink-secondary tabular-nums"
                      >
                        待确认 {facts.today.pendingCount}
                      </span>
                    )}
                  </div>
                ) : (
                  <span data-home-today-empty className="text-label text-ink-muted">
                    今天还没有记录
                  </span>
                )}
              </div>
            </section>

            {facts.pending.length > 0 && (
              <>
                <Divider />
                <PendingBlock
                  items={facts.pending}
                  count={facts.counts.pending}
                  onOpen={onOpenObject}
                  onViewAll={() => onNavigateView('pending')}
                />
              </>
            )}

            {facts.aiResults.length > 0 && (
              <>
                <Divider />
                <AiBlock
                  items={facts.aiResults}
                  count={facts.counts.ai}
                  onViewAll={() => onNavigateView('history')}
                />
              </>
            )}

            {facts.activity.length > 0 && (
              <>
                <Divider />
                <ActivityBlock
                  items={facts.activity}
                  count={facts.counts.activity}
                  onOpen={onOpenObject}
                  onViewAll={() => onNavigateView('objects')}
                />
              </>
            )}

            {!hasOtherBlocks && (
              <div data-home-block-empty className="flex items-center gap-2 px-1 pt-3 text-label text-ink-muted">
                <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                暂无待处理与最近活动
              </div>
            )}
          </>
        )}
      </div>

      {/* 输入列（Ingest 指示 + 回答卡 + ResultDock + ScopeComposer）：列的最后成员，几何契约零变化。 */}
      <div data-home-composer className="shrink-0">
        {children}
      </div>
    </div>
  );
}
