/**
 * 长期周期性事项的归属裁决（Owner 2026-12-30 澄清，ADR-023 §1.6）：
 *
 * 「生日、定期提醒应该算日程（event），不能算待办（todo）；日程能支持长期循环，
 *  待办是短期任务或可能推迟到长期的事项。」
 *
 * 所以：
 * - **长期周期性**（生日/纪念日按农历或阳历逐年、节假日循环、长期定期循环且没有
 *   结束条件）→ 落 **event**（`start_at` 取下一次触发，由 `recurrence.ts` 纯函数算）；
 * - **短期 / 会推迟的一次性任务**、以及**带 `due_at` / `endsAt` 的短期循环**（如
 *   「接下来一周每天 20 点提醒我学习」）→ 仍然落 **todo**。
 *
 * 这是**确定性兜底**：模型在 prompt 里被要求直接分流到 event，但模型偶尔仍会
 * 输出 todo + 长期循环规则 —— 服务端 `sanitizeItems` 与客户端 agent 编排器都会用
 * 本模块把这种 todo 改写成 event（`create_object` 等同理），保证落库语义不漂移。
 *
 * 纯函数、零依赖：不读写任何外部状态。
 */
import {
  describeRecurrenceRule,
  nextOccurrence,
  normalizeRecurrenceRule,
  type RecurrenceRule,
} from './recurrence';
import { SPEC_URNS } from './types';

/** 天然「长期周期」的频率：节假日锚点 / 农历（生日·初一十五）/ 每年（阳历生日·纪念日）。 */
export const LONG_TERM_RECURRENCE_FREQS: readonly RecurrenceRule['freq'][] = [
  'holiday',
  'lunar',
  'yearly',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatOffsetSuffix(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

function localIsoNow(now: Date, tzOffsetMinutes: number): string {
  const shifted = new Date(now.getTime() + tzOffsetMinutes * 60_000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate()
  )}T${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}:${pad2(
    shifted.getUTCSeconds()
  )}${formatOffsetSuffix(tzOffsetMinutes)}`;
}

/**
 * 该规则是否属于「长期循环」：
 * - `holiday` / `lunar` / `yearly`：一律长期（节假日循环、农历生日、每年纪念日）；
 * - `daily` / `workday` / `weekly` / `monthly`：**无结束条件**（没有 `endsAt`，且待办
 *   没有 `due_at`）→ 长期定期循环；有结束条件 → 短期任务，留在 todo。
 */
export function isLongTermRecurringRule(
  rule: RecurrenceRule | null | undefined,
  payload?: Record<string, unknown> | null
): boolean {
  if (!rule) return false;
  if (LONG_TERM_RECURRENCE_FREQS.includes(rule.freq)) return true;
  if (rule.endsAt) return false;
  const dueAt = typeof payload?.due_at === 'string' ? payload.due_at.trim() : '';
  return dueAt.length === 0;
}

function normalizePriority(raw: unknown): string {
  if (raw === 'high' || raw === 'urgent') return 'high';
  if (raw === 'low') return 'low';
  return 'medium';
}

function mapStatus(raw: unknown): string {
  if (raw === 'done') return 'done';
  if (raw === 'cancelled') return 'cancelled';
  if (raw === 'in_progress') return 'in_progress';
  return 'scheduled';
}

/**
 * 把「带长期循环规则的 todo payload」改写成 event payload（全字段，ADR-004 §2.2）：
 * - `start_at` = 下一次触发时刻（纯函数算；拿不到就用 `reminder_at`，再不行用 now）；
 * - `content` ← todo 的 `notes`（event 没有 notes 字段）；
 * - 其余字段按 event schema 给全（可空给 null / 数组给 []）。
 */
export function todoToEventPayload(
  payload: Record<string, unknown>,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset()
): Record<string, unknown> {
  const rule = normalizeRecurrenceRule(payload?.recurrence_rule);
  const occurrence = rule ? nextOccurrence(rule, { now, tzOffsetMinutes }) : null;
  const reminderAt =
    occurrence?.at ??
    (typeof payload?.reminder_at === 'string' && payload.reminder_at.trim()
      ? payload.reminder_at.trim()
      : null);
  const startAt = reminderAt ?? localIsoNow(now, tzOffsetMinutes);
  const title =
    typeof payload?.title === 'string' && payload.title.trim() ? payload.title.trim() : '长期提醒';
  const notes = typeof payload?.notes === 'string' ? payload.notes : '';
  const location = typeof payload?.location === 'string' && payload.location.trim() ? payload.location.trim() : null;
  return {
    title,
    content: notes,
    status: mapStatus(payload?.status),
    priority: normalizePriority(payload?.priority),
    start_at: startAt,
    end_at: null,
    all_day: false,
    location,
    reminder_at: reminderAt,
    recurrence: rule
      ? describeRecurrenceRule(rule)
      : typeof payload?.recurrence === 'string'
        ? payload.recurrence
        : null,
    recurrence_rule: rule ?? payload?.recurrence_rule ?? null,
    captured_at: typeof payload?.captured_at === 'string' ? payload.captured_at : null,
    reviewed_at: null,
    key_points: [],
    media_refs: [],
  };
}

export interface ReclassifyResult {
  specUrn: string;
  payload: Record<string, unknown>;
  /** true = 由 todo 改判成了 event。 */
  converted: boolean;
  /** 改判原因（写进 corrections / 日志时用）。 */
  reason?: string;
}

/**
 * todo + 长期循环规则 → event 的确定性改判。
 *
 * `allowedSpecUrns`：当前作用域硬锁（如用户就在「待办」页提交）时，若里面没有
 * event 就不改判（尊重作用域），返回原样。
 */
export function reclassifyLongTermRecurringItem(
  specUrn: string,
  payload: Record<string, unknown>,
  now: Date = new Date(),
  tzOffsetMinutes: number = -now.getTimezoneOffset(),
  options: { allowedSpecUrns?: readonly string[] } = {}
): ReclassifyResult {
  const unchanged: ReclassifyResult = { specUrn, payload, converted: false };
  if (specUrn !== SPEC_URNS.TODO) return unchanged;
  const rule = normalizeRecurrenceRule(payload?.recurrence_rule);
  if (!rule || !isLongTermRecurringRule(rule, payload)) return unchanged;
  const allowed = options.allowedSpecUrns;
  if (allowed && allowed.length > 0 && !allowed.includes(SPEC_URNS.EVENT)) return unchanged;
  return {
    specUrn: SPEC_URNS.EVENT,
    payload: todoToEventPayload(payload, now, tzOffsetMinutes),
    converted: true,
    reason: `长期循环（${rule.freq}）应落日程 event（Owner 澄清：生日/节假日/定期提醒算日程）`,
  };
}
