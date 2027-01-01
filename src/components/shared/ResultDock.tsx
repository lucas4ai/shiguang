/**
 * 结果条（P1-3）：撤销窗口内的 AI 结果批次内嵌在首页内容区，不被新通知挤掉。
 *
 * - 数据源与 ToastHost 完全同一份 `toasts`（App 是单一持有者）：带
 *   `rejectable: true` 且撤销批次仍活着的条目在这里**内嵌**渲染，
 *   `MAX_VISIBLE_TOASTS` 只约束右下角浮层的非撤销类通知（toastState.
 *   `appendToastWithPin`）；一份结果两个呈现位，用 `dockToastIds` 隐藏
 *   浮层里的对应卡，避免双份。
 * - Item 114（P0-5）：每日结算 / 到点提醒的只读事实行已迁到记录页（原 `HomeDigestPanel`，
 *   Item 164 后由 `RecordPage` / `useHomeFacts` 承担，单一来源），本组件只负责撤销窗口内的批次，
 *   不再重复「今日推进」行 —— 记录页「今日结算」只出现一次。
 * - 30s 撤销 / 「查看」/ 反馈语义零变化：复用 ToastCard 的整批拒绝链
 *   （`onReject` / `onViewObject` / `onExpire` 与浮层共用）。
 *
 * 布局：结果条是首页输入列内的普通块（非 fixed、非 sticky、非 toast）；
 * 首页一屏不滚动，行数封顶（≤2 个批次 × 4 行），超出部分由既有的「等 N 条」
 * 溢出标记表达。无批次时不渲染（App 侧也不留空槽）。
 */
import { ToastCard, type ToastItem } from './Toast';
import type { DebugLogVerdict } from '@shiguang/core';

export interface ResultDockProps {
  /** 与 ToastHost 同一份列表（App 单一持有者）。 */
  toasts: ToastItem[];
  /** 当前仍处在 30s 撤销窗口内的批次 id（撤销入口只给这些）。 */
  pinnedIds: ReadonlySet<string>;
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

export function ResultDock({
  toasts,
  pinnedIds,
  onExpire,
  onDismiss,
  onViewObject,
  onReject,
  onSaveFeedback,
  onPause,
  onResume,
}: ResultDockProps) {
  const docked = toasts.filter((toast) => pinnedIds.has(toast.id));
  if (docked.length === 0) return null;

  return (
    <div data-result-dock className="shrink-0 space-y-1.5">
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
        </div>
      ))}
    </div>
  );
}
