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
  SPEC_URNS,
  computeTodayTodoProgress,
  type ActivityLog,
  type DueReminder,
  type ShiguangObject,
} from '@shiguang/core';
import { repository } from '../../adapters/repository';
import { loadDueReminders } from '../../utils/dueReminders';
import { formatShortTime, getSpecLabel, getObjectTitle } from '../../utils/format';
import { todoGroupOf } from '../todo/todoUtils';
import { billStatusOf, formatBillDueMeta, formatMoney, billAmountOf, billCurrencyOf } from '../bill/billUtils';
import type { DailySweepSummary } from '../../utils/dailySweep';

export interface HomeDigestRow {
  /** 稳定 key（去重 / 测试锚点）。 */
  key: string;
  specLabel: string;
  /** 行主标题（对象标题）。 */
  title: string;
  /** 时间或相对状态（今天 18:00 / 已逾期 1 天 / 今天扣款）。 */
  timeText: string;
  objectId: string;
  specUrn: string;
  /** 主动作：完成（todo）/ 标记已付（bill）/ 查看（其余）。 */
  action: 'complete' | 'pay' | 'view';
  /** 逾期 / 到期事实行用警示色（不新增语义色）。 */
  urgent?: boolean;
}

export interface HomeDigestRecentLine {
  key: string;
  text: string;
  /** 可选跳转对象（最近一条系统日志关联的对象）。 */
  objectId?: string;
}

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

const MAX_TODAY_ROWS = 3;
const MAX_RECENT_LINES = 2;

/** 「今天要处理的」≤3 行：到点提醒优先，逾期/今日待办与 7 天内账单补足。 */
export function buildHomeDigestRows(
  reminders: readonly DueReminder[],
  objects: readonly ShiguangObject[],
  now: Date = new Date()
): HomeDigestRow[] {
  const rows: HomeDigestRow[] = [];
  const seenIds = new Set<string>();

  // ①a 到点提醒（reminder_at 24h 窗口内 + 账单今日 due_at），只读不 ack。
  for (const reminder of reminders) {
    if (rows.length >= MAX_TODAY_ROWS) break;
    if (!reminder.object_id || seenIds.has(reminder.object_id)) continue;
    seenIds.add(reminder.object_id);
    rows.push({
      key: `reminder:${reminder.object_id}:${reminder.reminder_at}`,
      specLabel: getSpecLabel(reminder.spec_urn),
      title: reminder.title,
      timeText:
        reminder.kind === 'due_at'
          ? '今天扣款'
          : formatShortTime(reminder.reminder_at),
      objectId: reminder.object_id,
      specUrn: reminder.spec_urn,
      action: rowActionForSpec(reminder.spec_urn),
      urgent: true,
    });
  }

  // ①b 逾期 / 今日待办补足（排除已出现在提醒里的对象）。
  for (const obj of objects) {
    if (rows.length >= MAX_TODAY_ROWS) break;
    if (obj.spec_urn !== SPEC_URNS.TODO || obj.deleted_at || obj.purged_at) continue;
    const group = todoGroupOf(obj, now);
    if (group !== 'overdue' && group !== 'today') continue;
    if (seenIds.has(obj.object_id)) continue;
    seenIds.add(obj.object_id);
    const dueRaw = typeof obj.payload.due_at === 'string' ? obj.payload.due_at : '';
    rows.push({
      key: `todo:${obj.object_id}`,
      specLabel: getSpecLabel(obj.spec_urn),
      title: getObjectTitle(obj),
      timeText: group === 'overdue' ? dueTimeText(dueRaw, '已逾期') : dueTimeText(dueRaw, '今天'),
      objectId: obj.object_id,
      specUrn: obj.spec_urn,
      action: 'complete',
      urgent: group === 'overdue',
    });
  }

  // ①c 7 天内到期的未付账单补足。
  for (const obj of objects) {
    if (rows.length >= MAX_TODAY_ROWS) break;
    if (obj.spec_urn !== SPEC_URNS.BILL || obj.deleted_at || obj.purged_at) continue;
    if (seenIds.has(obj.object_id)) continue;
    const status = billStatusOf(obj, now);
    if (status === 'paid' || status === 'cancelled') continue;
    const dueRaw = typeof obj.payload.due_at === 'string' ? obj.payload.due_at : '';
    const meta = dueRaw ? formatBillDueMeta(dueRaw, now) : null;
    if (!meta || meta.dayDiff > 7) continue;
    seenIds.add(obj.object_id);
    const amount = formatMoney(billAmountOf(obj), billCurrencyOf(obj));
    rows.push({
      key: `bill:${obj.object_id}`,
      specLabel: getSpecLabel(obj.spec_urn),
      title: `${getObjectTitle(obj)} · ${amount}`,
      timeText: meta.text,
      objectId: obj.object_id,
      specUrn: obj.spec_urn,
      action: 'pay',
      urgent: meta.overdue,
    });
  }
  return rows;
}

function rowActionForSpec(specUrn: string): HomeDigestRow['action'] {
  if (specUrn === SPEC_URNS.TODO) return 'complete';
  if (specUrn === SPEC_URNS.BILL) return 'pay';
  return 'view';
}

/** Date-only `YYYY-MM-DD`（todo due_at）→ 相对文案；解析失败回退原值截断。 */
function dueTimeText(dueRaw: string, prefix: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dueRaw.trim());
  if (!m) return dueRaw ? `${prefix}` : prefix;
  return `${prefix}（${m[2]}-${m[3]}）`;
}

/** 「刚刚替你处理好的」1–2 行：结算摘要 + 最近的系统日志（去重、按时间倒序）。 */
export function buildHomeDigestRecentLines(
  summary: DailySweepSummary | null,
  activityLogs: readonly ActivityLog[]
): HomeDigestRecentLine[] {
  const lines: HomeDigestRecentLine[] = [];
  const seenTexts = new Set<string>();
  const pushLine = (key: string, text: string, objectId?: string) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean || seenTexts.has(clean) || lines.length >= MAX_RECENT_LINES) return;
    seenTexts.add(clean);
    lines.push({ key, text: clean, ...(objectId ? { objectId } : {}) });
  };

  // ②a 每日结算：只有真正推进过状态（或产生了提醒类事实）才展示——
  // 「没有需要推进的时间状态」不是「替你处理好的」，不占位。
  const sweepHasFacts = Boolean(summary && (summary.patchCount > 0 || summary.notices.length > 0));
  if (sweepHasFacts && summary) {
    pushLine(`sweep:${summary.at}`, summary.text);
  }

  // ②b 最近的系统 ActivityLog（结算 / 到点提醒），按时间倒序补足剩余行。
  const systemLogs = activityLogs
    .filter((log) => log.kind === 'system' && (log.scope === 'daily_sweep' || log.scope === 'due_reminder'))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  for (const log of systemLogs) {
    if (lines.length >= MAX_RECENT_LINES) break;
    pushLine(`log:${log.log_id}`, log.text, log.object_ids?.[0]);
  }
  return lines;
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
        <div role="status" data-home-digest-facts className="min-h-0 overflow-y-auto sg-overlay-scroll space-y-2 pb-2">
          {todayProgress.total > 0 && (
            <section aria-label="今日完成进度" data-today-progress className="flex items-center gap-2.5">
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
                  className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out motion-reduce:transition-none"
                  style={{ width: `${Math.round(todayProgress.ratio * 100)}%` }}
                />
              </div>
            </section>
          )}
          {todayRows.length > 0 && (
            <section aria-labelledby="home-digest-today-title" data-home-digest-today>
              <h2
                id="home-digest-today-title"
                className="text-title font-medium text-ink-secondary"
              >
                今天要处理的
                <span className="ml-1.5 text-ink-muted tabular-nums">{todayRows.length}</span>
              </h2>
              {/* 对象 UI 反馈 R1：一行两条（桌面双列网格，手机单列）。 */}
              <ul className="mt-1.5 grid grid-cols-1 gap-1 md:grid-cols-2">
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
                            ? 'bg-status-warning/10 text-status-warning'
                            : 'bg-surface-muted text-ink-secondary'
                        }`}
                      >
                        {row.specLabel}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-body text-ink">
                        {row.title}
                      </span>
                      <span
                        className={`shrink-0 text-meta leading-4 tabular-nums ${
                          row.urgent ? 'text-status-warning' : 'text-ink-muted'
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
            </section>
          )}
          {recentLines.length > 0 && (
            <section aria-labelledby="home-digest-recent-title" data-home-digest-recent>
              <h2
                id="home-digest-recent-title"
                className="flex items-center gap-1.5 text-title font-medium text-ink-secondary"
              >
                <BellRing className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                刚刚替你处理好的
              </h2>
              <ul className="mt-1.5 space-y-1">
                {recentLines.map((line) => (
                  <li key={line.key} data-home-digest-recent-line={line.key} className="min-w-0">
                    {line.objectId && objects.some((o) => o.object_id === line.objectId) ? (
                      <button
                        type="button"
                        onClick={() => onOpenObject(line.objectId!)}
                        className="inline-flex min-h-6 w-full items-center truncate rounded-md px-1 py-0.5 text-left text-body leading-5 text-ink-secondary hover:bg-surface-muted hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        aria-label={`查看「${line.text}」关联对象`}
                      >
                        · {line.text}
                      </button>
                    ) : (
                      <p className="truncate px-1 py-0.5 text-body leading-5 text-ink-secondary">
                        · {line.text}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <h2 className="text-title font-medium text-ink-secondary" data-home-digest-ask>
            你随时能问
          </h2>
        </div>
      )}
      {/* 输入列（回答卡 + composer + 自带 chips）：列的最后成员，几何契约零变化。 */}
      <div className="shrink-0">{children}</div>
    </div>
  );
}
