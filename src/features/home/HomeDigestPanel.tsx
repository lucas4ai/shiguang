/**
 * 首页三秒面板（P1-1 / experience-architecture §1「首页三秒法则」）：
 *
 * 三秒内回答三件事，且都不要求用户先输入：
 * ① 今天要处理的 —— 来自确定性时间数据，≤3 行，每行「类型 + 时间 + 对象 +
 *    一个主动作」（完成 / 标记已付 / 查看）。数据源：
 *    - `loadDueReminders`（只读、**不 ack**——首页不得吞掉到点提醒，ADR-015 §4）；
 *    - 逾期 / 今日待办（`todoGroupOf`）与 7 天内到期账单（`formatBillDueMeta`）补足剩余行。
 * ② 刚刚替你处理好的 —— `dailySweepSummary`（ADR-012）+ 最近的系统 ActivityLog，
 *    1–2 行只读事实；没有结果时不画空槽，整块隐去。
 * ③ 你随时能问 —— 由 App 以 children 传入的输入列（ScopeComposer 自带
 *    composerSuggestions chips，本组件只提供分组标题，不重复造 chips）。
 *
 * 布局契约（object-ui-contract §4.4 / D1）：本组件是首页输入列的最后包装层，
 * 空态时整列在视口内垂直居中（`justify-center`），三秒面板有事实时列从顶部
 * 排布（`justify-start`）；children（composer）始终是列的最后成员 `shrink-0`，
 * 一屏不滚动、不 sticky、不被裁。
 *
 * 可达性：每行左侧是可聚焦按钮（整行点击跳对象），右侧主动作是独立按钮
 * （不嵌套）；事实区 `role="status"` 播报一次。首屏不等待：提醒在后台加载，
 * 无骨架屏（数据未到时对应块直接不渲染）。
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { BellRing, Check, Eye, Wallet } from 'lucide-react';
import {
  computeTodayTodoProgress,
  type ActivityLog,
  type DueReminder,
  type ShiguangObject,
} from '@shiguang/core';
import { repository } from '../../adapters/repository';
import { loadDueReminders } from '../../utils/dueReminders';
import type { DailySweepSummary } from '../../utils/dailySweep';
import {
  buildHomeDigestRecentLines,
  buildHomeDigestRows,
  type HomeDigestRow,
} from './homeDigestRows';

export {
  buildHomeDigestRecentLines,
  buildHomeDigestRows,
  type HomeDigestRecentLine,
  type HomeDigestRow,
} from './homeDigestRows';

export interface HomeDigestPanelProps {
  objects: ShiguangObject[];
  activityLogs: ActivityLog[];
  dailySweepSummary: DailySweepSummary | null;
  /** App 每次 `refreshState` 后 +1：驱动「到点提醒」从服务端重读（只读）。 */
  reloadKey: number;
  onOpenObject: (objectId: string) => void;
  onCompleteTodo: (obj: ShiguangObject) => void | Promise<void>;
  onPayBill: (obj: ShiguangObject) => void | Promise<void>;
  /** 首页输入列（回答卡 + ScopeComposer），渲染为列的最后成员。 */
  children: ReactNode;
}

export function HomeDigestPanel({
  objects,
  activityLogs,
  dailySweepSummary,
  reloadKey,
  onOpenObject,
  onCompleteTodo,
  onPayBill,
  children,
}: HomeDigestPanelProps) {
  const [reminders, setReminders] = useState<DueReminder[] | null>(null);

  // R-5：提醒读取在后台进行（首屏不等待、无骨架屏）。`loadDueReminders`
  // 是只读路径（不写 ack / seen），首页永远不会吞掉到点提醒。
  useEffect(() => {
    let active = true;
    loadDueReminders(repository, { now: new Date() })
      .then((result) => {
        if (active) setReminders(result.reminders);
      })
      .catch(() => {
        if (active) setReminders([]);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const todayRows = useMemo(
    () => (reminders === null ? [] : buildHomeDigestRows(reminders, objects, new Date())),
    [reminders, objects]
  );
  const recentLines = useMemo(
    () => buildHomeDigestRecentLines(dailySweepSummary, activityLogs),
    [dailySweepSummary, activityLogs]
  );
  // 今日完成进度：完成计数滚数 +1 / 进度条平滑推进（收尾实现 A）。
  const todayProgress = useMemo(
    () => computeTodayTodoProgress(objects, new Date(), -new Date().getTimezoneOffset()),
    [objects]
  );
  const hasFacts = todayRows.length > 0 || recentLines.length > 0 || todayProgress.total > 0;

  const runAction = (row: HomeDigestRow) => {
    const target = objects.find((o) => o.object_id === row.objectId);
    if (!target) return;
    if (row.action === 'complete') void onCompleteTodo(target);
    else if (row.action === 'pay') void onPayBill(target);
    else onOpenObject(row.objectId);
  };

  return (
    <div
      data-home-digest={hasFacts ? 'facts' : 'empty'}
      className={`flex min-h-0 w-full max-w-4xl flex-col mx-auto ${
        hasFacts ? 'justify-start' : 'justify-center'
      }`}
    >
      {/* R14 移动端 iOS Large Title（桌面无页面标题，保持 R3「双对象名消除」）。 */}
      <h1
        data-mobile-page-title
        className="sg-large-title shrink-0 pb-1.5 md:hidden"
      >
        记录
      </h1>
      {hasFacts && (
        <div role="status" data-home-digest-facts className="min-h-0 overflow-y-auto sg-overlay-scroll space-y-2.5 pb-2">
          {(todayProgress.total > 0 || todayRows.length > 0) && (
            <section aria-labelledby="home-digest-today-title" data-home-digest-today className="space-y-1.5">
              <div className="flex items-center justify-between gap-2.5">
                <h2
                  id="home-digest-today-title"
                  className="flex shrink-0 items-center gap-1.5 text-meta font-semibold text-ink-muted whitespace-nowrap"
                >
                  今天要处理的
                  <span className="font-normal tabular-nums">{todayRows.length}</span>
                </h2>
                {todayProgress.total > 0 && (
                  <div
                    aria-label="今日完成进度"
                    data-today-progress
                    className="flex min-w-0 flex-1 items-center gap-2.5 sm:max-w-72"
                  >
                    <span className="whitespace-nowrap text-meta text-ink-secondary tabular-nums">
                      今日已完成{' '}
                      <span
                        key={todayProgress.doneToday}
                        data-today-done-count
                        className="sg-count-bump inline-block font-semibold text-ink"
                      >
                        {todayProgress.doneToday}
                      </span>
                      /{todayProgress.total}
                    </span>
                    <div
                      className="h-1 flex-1 overflow-hidden rounded-full bg-surface-muted"
                      role="progressbar"
                      aria-label="今日待办完成进度"
                      aria-valuemin={0}
                      aria-valuemax={todayProgress.total}
                      aria-valuenow={todayProgress.doneToday}
                    >
                      <div
                        data-today-progress-fill
                        className="h-full rounded-full bg-accent-solid transition-[width] duration-300 ease-out motion-reduce:transition-none"
                        style={{ width: `${Math.round(todayProgress.ratio * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
              {todayRows.length > 0 && (
                <ul className="grid grid-cols-1 gap-1 md:grid-cols-2">
                {todayRows.map((row) => (
                  <li
                    key={row.key}
                    data-home-digest-row={row.objectId}
                    className="flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-surface px-2 py-0"
                  >
                    {/* R18：完成动作改为行首紧凑圆形勾选（22 视觉 + 透明热区 40），不再用大按钮吃标题空间；
                        账单「标记已付」/其余「查看」也收为行尾小图标按钮（28 视觉 + 热区 40）。 */}
                    {row.action === 'complete' && (
                      <button
                        type="button"
                        data-home-digest-action="complete"
                        aria-label={`完成待办「${row.title}」`}
                        title="完成"
                        onClick={() => runAction(row)}
                        className="sg-home-check inline-flex shrink-0 items-center justify-center rounded-full border border-line-strong text-ink-secondary transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        <Check className="h-3 w-3 stroke-[2.5]" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenObject(row.objectId)}
                      className="sg-home-row-open flex min-h-10 min-w-0 flex-1 items-center gap-1.5 rounded-md py-0 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                      aria-label={`打开${row.specLabel}「${row.title}」`}
                    >
                      <span
                        className={`shrink-0 rounded px-1 py-0.5 text-meta leading-4 font-medium ${
                          row.urgent
                            ? 'bg-status-danger/10 text-status-danger'
                            : 'bg-surface-muted text-ink-secondary'
                        }`}
                      >
                        {row.specLabel}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-title font-medium text-ink">
                        {row.title}
                      </span>
                      <span
                        className={`shrink-0 text-meta leading-4 tabular-nums ${
                          row.urgent ? 'text-status-danger' : 'text-ink-muted'
                        }`}
                      >
                        {row.timeText}
                      </span>
                    </button>
                    {row.action !== 'complete' && (
                      <button
                        type="button"
                        data-home-digest-action={row.action}
                        aria-label={
                          row.action === 'pay'
                            ? `标记已付「${row.title}」`
                            : `查看「${row.title}」`
                        }
                        title={row.action === 'pay' ? '标记已付' : '查看'}
                        onClick={() => runAction(row)}
                        className="sg-home-row-action inline-flex shrink-0 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        {row.action === 'pay' ? (
                          <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              )}
            </section>
          )}
          {recentLines.length > 0 && (
            <section aria-labelledby="home-digest-recent-title" data-home-digest-recent className="space-y-1.5">
              <h2
                id="home-digest-recent-title"
                className="flex items-center gap-1.5 text-meta font-semibold text-ink-muted"
              >
                <BellRing className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                刚刚替你处理好的
              </h2>
              <ul className="divide-y divide-line/60 rounded-lg border border-line bg-surface px-2.5 py-1">
                {recentLines.map((line) => (
                  <li key={line.key} data-home-digest-recent-line={line.key} className="min-w-0 py-1">
                    {line.objectId && objects.some((o) => o.object_id === line.objectId) ? (
                      <button
                        type="button"
                        onClick={() => onOpenObject(line.objectId!)}
                        title={line.text}
                        className="inline-flex min-h-6 w-full items-start gap-1.5 rounded-md px-1 py-0.5 text-left text-body leading-5 text-ink-secondary hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        aria-label={`查看「${line.text}」关联对象`}
                      >
                        <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
                        <span className="min-w-0 line-clamp-2">{line.text}</span>
                      </button>
                    ) : (
                      <p
                        title={line.text}
                        className="flex items-start gap-1.5 px-1 py-0.5 text-body leading-5 text-ink-secondary"
                      >
                        <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-line-strong" aria-hidden="true" />
                        <span className="min-w-0 line-clamp-2">{line.text}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <h2 className="text-meta font-semibold text-ink-muted" data-home-digest-ask>
            你随时能问
          </h2>
        </div>
      )}
      {/* 输入列（回答卡 + composer + 自带 chips）：列的最后成员，几何契约零变化。 */}
      <div className="shrink-0">{children}</div>
    </div>
  );
}
