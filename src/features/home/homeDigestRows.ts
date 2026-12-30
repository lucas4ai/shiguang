/**
 * 首页三秒面板的纯数据层（`buildHomeDigestRows` / `buildHomeDigestRecentLines`）。
 *
 * 与 React / repository 完全解耦，便于单测直接验证「今天要处理的」与
 * 「刚刚替你处理好的」两块的判定逻辑（尤其是终态对象不再提示「完成」）。
 *
 * ① 今天要处理的 —— 到点提醒优先，逾期/今日待办与 7 天内到期账单补足：
 *    - 提醒列表可能是取消前的快照 → 对象已终态（完成 / 取消 / 归档）就不再提示；
 *    - 待办只有 `open` / `in_progress` 才算待完成；`cancelled` 是独立于 `done`
 *      的终态，绝不进「今天要处理的」，也不给「完成」按钮；
 *    - 账单 `paid` / `cancelled` 跳过（既有的 overdue 判定已排除）。
 * ② 刚刚替你处理好的 —— `dailySweepSummary` + 最近的系统 ActivityLog。
 */
import { SPEC_URNS, type ActivityLog, type DueReminder, type ShiguangObject } from '@shiguang/core';
import { getSpecLabel, getObjectTitle, formatShortTime } from '../../utils/format';
import { todoGroupOf, todoStatusOf } from '../todo/todoUtils';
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

const MAX_TODAY_ROWS = 3;
const MAX_RECENT_LINES = 2;

/** 终态状态：已完成 / 已取消 / 已归档（及任务、账单的终态）——不再提示任何动作。 */
const TERMINAL_DIGEST_STATUSES = new Set([
  'done',
  'completed',
  'cancelled',
  'failed',
  'paid',
  'archived',
]);

/** 「今天要处理的」≤3 行：到点提醒优先，逾期/今日待办与 7 天内账单补足。 */
export function buildHomeDigestRows(
  reminders: readonly DueReminder[],
  objects: readonly ShiguangObject[],
  now: Date = new Date()
): HomeDigestRow[] {
  const rows: HomeDigestRow[] = [];
  const seenIds = new Set<string>();

  // ①a 到点提醒（reminder_at 24h 窗口内 + 账单今日 due_at），只读不 ack。
  // 提醒列表可能是取消前的快照：对象已终态（完成 / 取消 / 归档）就不再提示。
  const byId = new Map(objects.map((obj) => [obj.object_id, obj]));
  const isTerminalReminderTarget = (objectId: string): boolean => {
    const target = byId.get(objectId);
    if (!target) return false;
    if (target.deleted_at || target.purged_at) return true;
    const status = typeof target.payload?.status === 'string' ? target.payload.status : '';
    return TERMINAL_DIGEST_STATUSES.has(status);
  };
  for (const reminder of reminders) {
    if (rows.length >= MAX_TODAY_ROWS) break;
    if (!reminder.object_id || seenIds.has(reminder.object_id)) continue;
    if (isTerminalReminderTarget(reminder.object_id)) continue;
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
  // 已完成 / 已取消是终态：不出现在「今天要处理的」，也不提供「完成」按钮。
  for (const obj of objects) {
    if (rows.length >= MAX_TODAY_ROWS) break;
    if (obj.spec_urn !== SPEC_URNS.TODO || obj.deleted_at || obj.purged_at) continue;
    const status = todoStatusOf(obj);
    if (status !== 'open' && status !== 'in_progress') continue;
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

/**
 * 「刚刚替你处理好的」1–2 行：结算摘要（并入提醒计数）+ 最近到点提醒明细（去重、按时间倒序）。
 *
 * Item 114（P0-5）：每日结算摘要只在这里出现一次（ResultDock 不再重复「今日推进」行）；
 * 到点提醒计数并入同一行，明细日志仍保留对象跳转。
 */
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

  const reminderCount = activityLogs.filter(
    (log) => log.kind === 'system' && log.scope === 'due_reminder'
  ).length;

  // ②a 每日结算：只有真正推进过状态（或产生了提醒类事实）才展示——
  // 「没有需要推进的时间状态」不是「替你处理好的」，不占位。
  const sweepHasFacts = Boolean(summary && (summary.patchCount > 0 || summary.notices.length > 0));
  if (sweepHasFacts && summary) {
    pushLine(
      `sweep:${summary.at}`,
      reminderCount > 0 ? `${summary.text} · ${reminderCount} 条提醒已响` : summary.text
    );
  } else if (reminderCount > 0) {
    pushLine(`reminders:${reminderCount}`, `${reminderCount} 条提醒已响`);
  }

  // ②b 最近的到点提醒日志（daily_sweep 日志与 ②a 同源，不重复渲染），按时间倒序补足剩余行。
  const systemLogs = activityLogs
    .filter((log) => log.kind === 'system' && log.scope === 'due_reminder')
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  for (const log of systemLogs) {
    if (lines.length >= MAX_RECENT_LINES) break;
    pushLine(`log:${log.log_id}`, log.text, log.object_ids?.[0]);
  }
  return lines;
}
