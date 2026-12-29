/**
 * 结果条（P1-3）：撤销窗口内的 AI 结果批次内嵌在首页内容区，不被新通知挤掉。
 *
 * - 数据源与 ToastHost 完全同一份 `toasts`（App 是单一持有者）：带
 *   `rejectable: true` 且撤销批次仍活着的条目在这里**内嵌**渲染，
 *   `MAX_VISIBLE_TOASTS` 只约束右下角浮层的非撤销类通知（toastState.
 *   `appendToastWithPin`）；一份结果两个呈现位，用 `dockToastIds` 隐藏
 *   浮层里的对应卡，避免双份。
 * - 「今日推进」安心条（P1-3 ③）：提醒/结算合并为一条只读事实行
 *   （`role="status"`，播报一次）；撤销入口仍归结果条本身。
 * - 30s 撤销 / 「查看」/ 反馈语义零变化：复用 ToastCard 的整批拒绝链
 *   （`onReject` / `onViewObject` / `onExpire` 与浮层共用）。
 *
 * 布局：结果条是首页输入列内的普通块（非 fixed、非 sticky、非 toast）；
 * 首页一屏不滚动，行数封顶（≤2 个批次 × 4 行 + 今日推进 1 行），超出部分
 * 由既有的「等 N 条」溢出标记表达。
 */
import { UNDO_WINDOW_MS } from '../../utils/undoBatch';
import { ToastCard, type ToastItem } from './Toast';
import type { DailySweepSummary } from '../../utils/dailySweep';
import type { ActivityLog } from '@shiguang/core';
import type { DebugLogVerdict } from '@shiguang/core';

export interface ResultDockProps {
  /** 与 ToastHost 同一份列表（App 单一持有者）。 */
  toasts: ToastItem[];
  /** 当前仍处在 30s 撤销窗口内的批次 id（撤销入口只给这些）。 */
  pinnedIds: ReadonlySet<string>;
  /** 每日结算摘要（ADR-012 meta）；无事实时不渲染今日推进行。 */
  dailySweepSummary: DailySweepSummary | null;
  activityLogs: ActivityLog[];
  onExpire: (id: string) => void;
  onDismiss: (id: string) => void;
  onViewObject: (toastId: string, objectId: string, lineIndex?: number) => void;
  onReject: (toastId: string) => void;
  onSaveFeedback?: (
    toastId: string,
    logId: string,
    patch: { verdict?: DebugLogVerdict; note?: string }
  ) => void | Promise<void>;
  /** 倒计时暂停 / 恢复（与 ToastHost 共用 App 的同一份截止时间状态）。 */
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
}

/** 「今日推进」一行的三条事实（提醒 / 结算合并，只读）。 */
export interface ResultDockAdvanceFacts {
  reminderCount: number;
  reminderText: string;
  sweepText: string;
}

/**
 * 提醒/结算合并事实（纯函数）：最近一次结算摘要 + 24h 窗口内的到点提醒
 * ActivityLog 计数。两个来源都没有事实 → null（空块不占位）。
 */
export function buildResultDockAdvanceFacts(
  summary: DailySweepSummary | null,
  activityLogs: readonly ActivityLog[]
): ResultDockAdvanceFacts | null {
  const reminderLogs = activityLogs.filter(
    (log) => log.kind === 'system' && log.scope === 'due_reminder'
  );
  const reminderCount = reminderLogs.length;
  const reminderText =
    reminderCount > 0
      ? `${reminderCount} 条提醒已响`
      : '';
  const sweepHasFacts = Boolean(summary && (summary.patchCount > 0 || summary.notices.length > 0));
  const sweepText = sweepHasFacts && summary ? summary.text : '';
  if (!reminderText && !sweepText) return null;
  return { reminderCount, reminderText, sweepText };
}

export function ResultDock({
  toasts,
  pinnedIds,
  dailySweepSummary,
  activityLogs,
  onExpire,
  onDismiss,
  onViewObject,
  onReject,
  onSaveFeedback,
  onPause,
  onResume,
}: ResultDockProps) {
  const docked = toasts.filter((toast) => pinnedIds.has(toast.id));
  const advanceFacts = buildResultDockAdvanceFacts(dailySweepSummary, activityLogs);
  if (docked.length === 0 && !advanceFacts) return null;
  const totalSeconds = Math.round(UNDO_WINDOW_MS / 1000);

  return (
    <div data-result-dock className="shrink-0 space-y-2">
      {/* P1-3 ③：今日推进安心条 —— 提醒/结算合并为一条只读事实（role=status，
          只播报一次）；撤销入口不在这里，归下方结果条批次行。 */}
      {advanceFacts && (
        <p
          role="status"
          data-result-dock-advance
          className="rounded-lg border border-line bg-surface px-3 py-1.5 text-body leading-5 text-ink-secondary"
        >
          <span className="font-medium text-ink">今日推进：</span>
          {advanceFacts.sweepText || `${advanceFacts.reminderText}。`}
          {advanceFacts.sweepText && advanceFacts.reminderText
            ? ` ${advanceFacts.reminderText}。`
            : ''}
        </p>
      )}
      {/* P1-3 ①：撤销窗口内的批次内嵌在内容区，新通知只挤右下角浮层，
          挤不掉这里（appendToastWithPin 保证 pinned 不被溢出丢弃）。 */}
      {docked.map((toast, index) => (
        <div key={toast.id} data-result-dock-batch={toast.id}>
          <ToastCard
            toast={toast}
            isLast={index === docked.length - 1}
            onExpire={onExpire}
            onDismiss={onDismiss}
            onViewObject={onViewObject}
            onReject={onReject}
            onSaveFeedback={onSaveFeedback}
            onPause={onPause}
            onResume={onResume}
          />
          <p className="mt-0.5 px-1 text-meta text-ink-muted">
            {`结果条内 ${totalSeconds}s 内可整批拒绝`}
          </p>
        </div>
      ))}
    </div>
  );
}
