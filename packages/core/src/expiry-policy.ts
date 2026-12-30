/**
 * 过期信息收敛内核（R13 / 需求 1，设计见 docs/design/expired-info-policy.md）。
 *
 * 纯函数：无 DOM / 无仓储 / 无 `Date.now()` 默认值；对象按 object_id 排序处理；
 * 同输入同输出。机制**不硬编码对象类型阈值**：一切规则读 `config.rules`。
 *
 * 核心不变量：
 * - 沉默一定收敛：进入 pending_confirmation 的对象在 confirm_timeout_days 后必走 fallback_action；
 * - `bill` 永不自动 `paid`（forbid_writes 保护）；
 * - 无截止日期 ≠ 过期；循环对象默认只提示不动整条；
 * - human_lock / 本轮人工改动 / 已删除对象一律跳过。
 */
import { SPEC_URNS, type ShiguangObject } from './types';
import { hasRecurrenceRule } from './recurrence';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type ExpiryAction =
  | 'notify'
  | 'ask'
  | 'archive'
  | 'close'
  | 'downgrade'
  | 'defer';

export type ExpiryAnchor =
  | 'due_at'
  | 'event_end'
  | 'due_date_end'
  | 'reminder_at'
  | 'created_at'
  | 'occurrence_end';

export type ExpiryEscalation =
  | 'priority_high'
  | 'bill_long_overdue'
  | 'awaiting_approval_stale'
  | 'deferred_too_many';

export interface ExpiredRule {
  id: string;
  spec_urn: string;
  when_status?: string[];
  anchor: ExpiryAnchor;
  skip_recurring?: boolean;
  lead_window_hours?: number;
  grace_hours?: number;
  trigger_after_hours: number;
  action: ExpiryAction;
  confirm_timeout_days?: number;
  fallback_action?: Exclude<ExpiryAction, 'ask' | 'notify'>;
  fallback_params?: { close_status?: string; defer_days?: number };
  defer_days?: number;
  max_defers?: number;
  params?: {
    close_status?: string;
    downgrade_steps?: number;
    keep_fields?: string[];
  };
  escalate_if?: ExpiryEscalation[];
  ask_copy?: string;
  note_copy?: string;
  forbid_writes?: string[];
}

export interface ExpiryPolicyConfig {
  version: 1;
  enabled: boolean;
  mode: 'auto' | 'ask' | 'off';
  tz_offset_minutes: number | null;
  max_auto_actions_per_run: number;
  global_ask_cap_per_day: number;
  silence_window_hours: number;
  rules: ExpiredRule[];
}

export interface ExpiryPendingRecord {
  rule_id: string;
  asked_at: string;
  occurrence_key?: string;
  defer_count: number;
}

export interface ExpiryPolicyState {
  pending: Record<string, ExpiryPendingRecord>;
  /**
   * 每对象累计顺延次数（`defer` 动作 / `fallback_action='defer'` 超时后累加）。
   * 超出 `rule.max_defers` 时顺延收敛为归档；可选字段，缺省视为空。
   */
  deferCounts?: Record<string, { rule_id: string; count: number }>;
}

export interface ExpiryOp {
  path: string;
  value: unknown;
}

export interface ExpiryPatch {
  object_id: string;
  spec_urn: string;
  rule_id: string;
  reason: string;
  ops: ExpiryOp[];
  clear_pending: boolean;
}

export interface ExpiryAsk {
  object_id: string;
  spec_urn: string;
  rule_id: string;
  title: string;
  copy: string;
  asked_at: string;
  confirm_timeout_days: number;
  fallback_action?: Exclude<ExpiryAction, 'ask' | 'notify'>;
  escalated: boolean;
  escalate_reasons: ExpiryEscalation[];
  defer_count: number;
}

export interface ExpiryNotice {
  object_id: string;
  spec_urn: string;
  rule_id: string;
  text: string;
}

export interface ExpiryEvaluation {
  patches: ExpiryPatch[];
  asks: ExpiryAsk[];
  notices: ExpiryNotice[];
  skipped: string[];
  state: ExpiryPolicyState;
}

export const DEFAULT_EXPIRY_RULES: ExpiredRule[] = [
  {
    id: 'todo_overdue_ask',
    spec_urn: SPEC_URNS.TODO,
    when_status: ['open', 'in_progress'],
    anchor: 'due_at',
    skip_recurring: true,
    grace_hours: 24,
    trigger_after_hours: 72,
    action: 'ask',
    confirm_timeout_days: 7,
    fallback_action: 'archive',
    escalate_if: ['priority_high', 'deferred_too_many'],
    ask_copy: '待办「{title}」已逾期 {days} 天，做完了吗？',
  },
  {
    id: 'task_stale_close',
    spec_urn: SPEC_URNS.TASK,
    when_status: ['queued', 'running'],
    anchor: 'created_at',
    trigger_after_hours: 336,
    action: 'close',
    params: { close_status: 'failed' },
    note_copy: '任务「{title}」长期无进展，已关闭',
  },
  {
    id: 'task_awaiting_approval_expire',
    spec_urn: SPEC_URNS.TASK,
    when_status: ['awaiting_approval'],
    anchor: 'created_at',
    trigger_after_hours: 168,
    action: 'ask',
    confirm_timeout_days: 7,
    fallback_action: 'close',
    fallback_params: { close_status: 'cancelled' },
    escalate_if: ['awaiting_approval_stale'],
    ask_copy: '任务「{title}」等待授权已超过 7 天，还执行吗？',
  },
  {
    id: 'event_ended_done',
    spec_urn: SPEC_URNS.EVENT,
    when_status: ['scheduled'],
    anchor: 'event_end',
    skip_recurring: true,
    grace_hours: 6,
    trigger_after_hours: 6,
    action: 'close',
    params: { close_status: 'done' },
    note_copy: '日程已结束，自动归档',
  },
  {
    id: 'bill_overdue_ask',
    spec_urn: SPEC_URNS.BILL,
    when_status: ['unpaid'],
    anchor: 'due_date_end',
    lead_window_hours: 72,
    trigger_after_hours: 720,
    action: 'ask',
    confirm_timeout_days: 14,
    fallback_action: 'archive',
    params: { keep_fields: ['due_at', 'amount'] },
    forbid_writes: ['payload.status:paid', 'payload.amount:0'],
    escalate_if: ['bill_long_overdue'],
    ask_copy: '账单「{title}」已逾期 {days} 天，是否已付？',
  },
  {
    id: 'note_stale_archive',
    spec_urn: SPEC_URNS.NOTE,
    when_status: ['draft', 'writing'],
    anchor: 'created_at',
    trigger_after_hours: 2160,
    action: 'archive',
    note_copy: '笔记「{title}」长期未更新，已归档',
  },
  {
    id: 'idea_stale_archive',
    spec_urn: SPEC_URNS.IDEA,
    when_status: ['spark', 'growing'],
    anchor: 'created_at',
    trigger_after_hours: 2160,
    action: 'archive',
    note_copy: '灵感「{title}」长期未推进，已归档',
  },
  {
    id: 'clip_unread_notify',
    spec_urn: SPEC_URNS.CLIP,
    anchor: 'created_at',
    trigger_after_hours: 168,
    action: 'notify',
    note_copy: '剪藏「{title}」保存超过 7 天仍待读',
  },
];

export const DEFAULT_EXPIRY_POLICY_CONFIG: ExpiryPolicyConfig = {
  version: 1,
  enabled: true,
  mode: 'ask',
  tz_offset_minutes: null,
  max_auto_actions_per_run: 50,
  global_ask_cap_per_day: 1,
  silence_window_hours: 24,
  rules: DEFAULT_EXPIRY_RULES,
};

/** 合并用户偏好覆盖层（缺省用内置默认；rules 提供时按 id 覆盖默认规则，未列出的默认规则保留）。 */
export function mergeExpiryPolicyConfig(override?: Partial<ExpiryPolicyConfig> | null): ExpiryPolicyConfig {
  const base = DEFAULT_EXPIRY_POLICY_CONFIG;
  if (!override || typeof override !== 'object') return { ...base, rules: [...DEFAULT_EXPIRY_RULES] };
  const mergedRules: ExpiredRule[] = (() => {
    const overrideRules = override.rules as unknown;
    if (!overrideRules || typeof overrideRules !== 'object') {
      return base.rules.map((rule) => ({ ...rule }));
    }
    // 对象形态（按 id 覆盖）或数组形态（按 id 合并默认规则，未知 id 且字段完整则追加）。
    const patches = new Map<string, Partial<ExpiredRule>>();
    const extra: ExpiredRule[] = [];
    if (Array.isArray(overrideRules)) {
      for (const entry of overrideRules as Array<Partial<ExpiredRule>>) {
        if (!entry || typeof entry.id !== 'string') continue;
        const isFullRule =
          typeof entry.spec_urn === 'string' && typeof entry.anchor === 'string';
        if (isFullRule && !base.rules.some((rule) => rule.id === entry.id)) {
          extra.push({ ...(entry as ExpiredRule) });
        } else {
          patches.set(entry.id, entry);
        }
      }
    } else {
      for (const [id, patch] of Object.entries(
        overrideRules as Record<string, Partial<ExpiredRule>>
      )) {
        if (patch && typeof patch === 'object') patches.set(id, patch);
      }
    }
    const merged = base.rules.map((rule) => {
      const patch = patches.get(rule.id);
      return patch ? { ...rule, ...patch } : { ...rule };
    });
    return [...merged, ...extra];
  })();
  return {
    version: 1,
    enabled: override.enabled !== false,
    mode: override.mode === 'auto' || override.mode === 'off' ? override.mode : 'ask',
    tz_offset_minutes:
      typeof override.tz_offset_minutes === 'number' ? override.tz_offset_minutes : null,
    max_auto_actions_per_run:
      typeof override.max_auto_actions_per_run === 'number' && override.max_auto_actions_per_run >= 0
        ? Math.floor(override.max_auto_actions_per_run)
        : base.max_auto_actions_per_run,
    global_ask_cap_per_day:
      typeof override.global_ask_cap_per_day === 'number' && override.global_ask_cap_per_day >= 0
        ? Math.floor(override.global_ask_cap_per_day)
        : base.global_ask_cap_per_day,
    silence_window_hours:
      typeof override.silence_window_hours === 'number' && override.silence_window_hours >= 0
        ? override.silence_window_hours
        : base.silence_window_hours,
    rules: mergedRules,
  };
}

const TERMINAL_BY_SPEC: Record<string, ReadonlySet<string>> = {
  [SPEC_URNS.TODO]: new Set(['done', 'cancelled', 'archived']),
  [SPEC_URNS.NOTE]: new Set(['archived']),
  [SPEC_URNS.IDEA]: new Set(['archived']),
  [SPEC_URNS.TASK]: new Set(['completed', 'failed', 'cancelled']),
  [SPEC_URNS.CLIP]: new Set(['archived']),
  [SPEC_URNS.BILL]: new Set(['paid', 'cancelled', 'archived']),
  [SPEC_URNS.EVENT]: new Set(['done', 'cancelled']),
  [SPEC_URNS.CONTACT]: new Set(['archived']),
  [SPEC_URNS.MEDIA]: new Set(['archived']),
};

function statusOf(obj: ShiguangObject): string {
  const value = obj.payload?.status;
  return typeof value === 'string' ? value : '';
}

function titleOf(obj: ShiguangObject): string {
  const value = obj.payload?.title;
  return typeof value === 'string' && value.trim() ? value.trim() : obj.object_id;
}

function isRecurring(obj: ShiguangObject): boolean {
  // ADR-023：结构化循环规则（recurrence_rule）与旧的自然语言 recurrence 都算循环对象。
  if (hasRecurrenceRule(obj.payload)) return true;
  const value = obj.payload?.recurrence;
  return typeof value === 'string' && value.trim().length > 0;
}

function isDeleted(obj: ShiguangObject): boolean {
  return Boolean(obj.deleted_at || obj.purged_at || obj.payload?.merged_into);
}

function parseInstant(raw: unknown): number | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const text = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const [y, m, d] = text.split('-').map(Number);
    const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
    return Number.isNaN(date.getTime()) ? null : date.getTime();
  }
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : ms;
}

/** 本地日界：date-only 字符串按该时区当天 23:59:59.999 计。 */
function parseDateOnlyEnd(raw: unknown, tzOffsetMinutes: number): number | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return null;
  const [y, m, d] = raw.trim().split('-').map(Number);
  const utcEnd = Date.UTC(y!, (m ?? 1) - 1, d ?? 1, 23, 59, 59, 999);
  // 本地时间 = UTC + offsetMinutes → 本地 23:59:59 的 UTC 毫秒 = utcEnd - offset
  const ms = utcEnd - tzOffsetMinutes * 60_000;
  return Number.isNaN(ms) ? null : ms;
}

/** 解析规则锚点（毫秒）；无法解析返回 null（不猜）。 */
export function resolveExpiryAnchorMs(
  obj: ShiguangObject,
  rule: ExpiredRule,
  tzOffsetMinutes: number
): number | null {
  const payload = obj.payload ?? {};
  switch (rule.anchor) {
    case 'due_at':
      return parseInstant(payload.due_at);
    case 'due_date_end':
      return parseDateOnlyEnd(payload.due_at, tzOffsetMinutes);
    case 'event_end': {
      const end = parseInstant(payload.end_at);
      if (end !== null) return end;
      const start = parseInstant(payload.start_at);
      if (start === null) return null;
      return start + (payload.all_day === true ? 24 * HOUR_MS : 2 * HOUR_MS);
    }
    case 'occurrence_end':
      return resolveExpiryAnchorMs(obj, { ...rule, anchor: 'event_end' }, tzOffsetMinutes);
    case 'reminder_at':
      return parseInstant(payload.reminder_at);
    case 'created_at':
      return parseInstant(obj.created_at);
    default:
      return null;
  }
}

function escapeTemplate(text: string): string {
  return text;
}

function renderCopy(template: string, obj: ShiguangObject, days: number): string {
  return escapeTemplate(template)
    .replace(/\{title\}/g, titleOf(obj))
    .replace(/\{days\}/g, String(Math.max(0, days)));
}

function downgradePriority(current: unknown, steps: number): string | null {
  // Item 88：三档旗标识（high → medium → low）；旧值 urgent/normal 先归一。
  const normalized =
    current === 'high' || current === 'urgent'
      ? 'high'
      : current === 'low'
        ? 'low'
        : 'medium';
  const order = ['high', 'medium', 'low'];
  const from = order.indexOf(normalized);
  const next = order[Math.min(order.length - 1, from + Math.max(1, steps))];
  return next && next !== order[from] ? next : next ?? null;
}

function forbidBlocksWrite(rule: ExpiredRule, ops: ExpiryOp[]): boolean {
  if (!rule.forbid_writes || rule.forbid_writes.length === 0) return false;
  for (const entry of rule.forbid_writes) {
    const [path, value] = entry.split(':');
    if (!path) continue;
    for (const op of ops) {
      if (op.path === path && String(op.value) === value) return true;
    }
  }
  return false;
}

function lockedByHuman(obj: ShiguangObject, path: string): boolean {
  return obj.field_locks?.[path]?.locked_by === 'human';
}

function hasEscalation(
  rule: ExpiredRule,
  obj: ShiguangObject,
  overdueDays: number,
  deferCount: number
): ExpiryEscalation[] {
  const out: ExpiryEscalation[] = [];
  for (const flag of rule.escalate_if ?? []) {
    if (flag === 'priority_high') {
      const priority = obj.payload?.priority;
      if (priority === 'high' || priority === 'urgent') out.push(flag);
    } else if (flag === 'bill_long_overdue') {
      if (obj.spec_urn === SPEC_URNS.BILL && overdueDays > 30) out.push(flag);
    } else if (flag === 'awaiting_approval_stale') {
      if (obj.spec_urn === SPEC_URNS.TASK && statusOf(obj) === 'awaiting_approval' && overdueDays >= 7) {
        out.push(flag);
      }
    } else if (flag === 'deferred_too_many') {
      if (deferCount >= 2) out.push(flag);
    }
  }
  return out;
}

function buildActionPatch(
  obj: ShiguangObject,
  rule: ExpiredRule,
  action: Exclude<ExpiryAction, 'ask' | 'notify'>,
  params: { close_status?: string; defer_days?: number },
  now: Date,
  deferCount: number
): ExpiryPatch | null {
  const ops: ExpiryOp[] = [];
  switch (action) {
    case 'archive': {
      if (TERMINAL_BY_SPEC[obj.spec_urn]?.has('archived') === false) return null;
      const keep = new Set(rule.params?.keep_fields ?? []);
      void keep; // archive 只改 status，其余字段（due_at / amount）原样保留
      ops.push({ path: 'payload.status', value: 'archived' });
      break;
    }
    case 'close': {
      const closeStatus = params.close_status ?? rule.params?.close_status ?? 'done';
      ops.push({ path: 'payload.status', value: closeStatus });
      if (obj.spec_urn === SPEC_URNS.TODO) {
        if (closeStatus === 'done') ops.push({ path: 'payload.completed_at', value: now.toISOString() });
        if (closeStatus === 'cancelled') ops.push({ path: 'payload.cancelled_at', value: now.toISOString() });
      }
      if (obj.spec_urn === SPEC_URNS.EVENT && closeStatus === 'done') {
        ops.push({ path: 'payload.reviewed_at', value: now.toISOString() });
      }
      if (obj.spec_urn === SPEC_URNS.NOTE && closeStatus === 'done') {
        ops.push({ path: 'payload.status', value: 'reviewed' });
      }
      break;
    }
    case 'downgrade': {
      const nextPriority = downgradePriority(obj.payload?.priority, rule.params?.downgrade_steps ?? 1);
      if (!nextPriority) return null;
      ops.push({ path: 'payload.priority', value: nextPriority });
      break;
    }
    case 'defer': {
      const days = params.defer_days ?? rule.defer_days ?? 1;
      const maxDefers = rule.max_defers ?? 3;
      if (deferCount >= maxDefers) {
        // 顺延次数用尽 → 改用归档收敛（不再无限拖延）。
        return buildActionPatch(obj, rule, 'archive', {}, now, deferCount);
      }
      const anchorField = rule.anchor === 'event_end' || rule.anchor === 'occurrence_end' ? 'start_at' : rule.anchor === 'due_date_end' ? 'due_at' : 'due_at';
      const current = resolveExpiryAnchorMs(obj, rule, 0);
      if (current === null) return null;
      const next = current + days * DAY_MS;
      if (obj.spec_urn === SPEC_URNS.BILL && (anchorField === 'due_at' && /^\d{4}-\d{2}-\d{2}$/.test(String(obj.payload?.due_at ?? '')))) {
        const date = new Date(next);
        const pad = (n: number) => String(n).padStart(2, '0');
        ops.push({ path: 'payload.due_at', value: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` });
      } else {
        ops.push({ path: `payload.${anchorField}`, value: new Date(next).toISOString() });
      }
      break;
    }
    default:
      return null;
  }
  // 人工锁定字段与 forbid_writes 保护：命中即拒绝本次动作。
  if (ops.some((op) => lockedByHuman(obj, op.path))) return null;
  if (forbidBlocksWrite(rule, ops)) return null;
  const suffix = action === 'downgrade' ? '' : '';
  return {
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    rule_id: rule.id,
    reason: `expiry:${rule.id}${suffix}`,
    ops,
    clear_pending: true,
  };
}

function ruleMatchesObject(rule: ExpiredRule, obj: ShiguangObject): boolean {
  if (rule.spec_urn !== '*' && rule.spec_urn !== obj.spec_urn) return false;
  const status = statusOf(obj);
  if (TERMINAL_BY_SPEC[obj.spec_urn]?.has(status)) return false;
  if (rule.when_status && rule.when_status.length > 0 && !rule.when_status.includes(status)) {
    return false;
  }
  return true;
}

/**
 * 单轮过期策略求值：
 * - `state` 为持久化的待确认记录（`expiry_policy_state_v1`），返回新的 state；
 * - 沉默超时 → 自动执行 fallback_action（可追溯 rule_id / reason）；
 * - `mode='off'` 或 `!enabled` → 只提示不写字段（退化为现状）。
 */
export function evaluateExpiryPolicy(input: {
  now: Date;
  objects: readonly ShiguangObject[];
  config: ExpiryPolicyConfig;
  state: ExpiryPolicyState;
  lastRunAt?: string | null;
  tzOffsetMinutes?: number;
}): ExpiryEvaluation {
  const { now, objects, config } = input;
  const nowMs = now.getTime();
  const tz =
    config.tz_offset_minutes !== null && config.tz_offset_minutes !== undefined
      ? config.tz_offset_minutes
      : input.tzOffsetMinutes ?? -now.getTimezoneOffset();
  const pendingIn = input.state?.pending ?? {};
  const pendingOut: Record<string, ExpiryPendingRecord> = { ...pendingIn };
  const deferCountsIn = input.state?.deferCounts ?? {};
  const deferCountsOut: Record<string, { rule_id: string; count: number }> = { ...deferCountsIn };
  const patches: ExpiryPatch[] = [];
  const asks: ExpiryAsk[] = [];
  const notices: ExpiryNotice[] = [];
  const skipped: string[] = [];
  const autoDisabled = !config.enabled || config.mode === 'off';
  const lastRunMs = input.lastRunAt ? parseInstant(input.lastRunAt) : null;

  const sortedObjects = [...objects].sort((a, b) => a.object_id.localeCompare(b.object_id));
  let autoCount = 0;
  const deferCountFor = (objectId: string, ruleId: string): number => {
    const entry = deferCountsOut[objectId];
    return entry && entry.rule_id === ruleId ? entry.count : 0;
  };
  const bumpDeferCount = (objectId: string, ruleId: string, current: number): number => {
    const next = current + 1;
    deferCountsOut[objectId] = { rule_id: ruleId, count: next };
    return next;
  };
  const clearDeferCount = (objectId: string): void => {
    delete deferCountsOut[objectId];
  };

  for (const obj of sortedObjects) {
    if (isDeleted(obj)) continue;
    // 本轮已被用户改过的对象跳过（幂等 / 尊重人工编辑）。
    if (lastRunMs !== null) {
      const updated = parseInstant(obj.updated_at);
      if (updated !== null && updated >= lastRunMs) {
        skipped.push(`${obj.object_id}:touched`);
        continue;
      }
    }
    const pending = pendingIn[obj.object_id];

    // 1) 已有待确认：未超时跳过；超时执行 fallback（沉默必收敛）。
    if (pending) {
      const rule = config.rules.find((entry) => entry.id === pending.rule_id);
      if (!rule) {
        delete pendingOut[obj.object_id];
        skipped.push(`${obj.object_id}:rule_missing`);
        continue;
      }
      const timeoutDays = rule.confirm_timeout_days ?? 7;
      const askedMs = parseInstant(pending.asked_at) ?? nowMs;
      if (nowMs < askedMs + timeoutDays * DAY_MS) {
        skipped.push(`${obj.object_id}:pending_confirmation`);
        continue;
      }
      if (ruleMatchesObject(rule, obj)) {
        const fallback = rule.fallback_action ?? 'archive';
        if (autoDisabled) {
          skipped.push(`${obj.object_id}:auto_disabled`);
          continue;
        }
        if (autoCount >= config.max_auto_actions_per_run) {
          skipped.push(`${obj.object_id}:max_auto_actions`);
          continue;
        }
        const priorDefers = Math.max(
          pending.defer_count,
          deferCountFor(obj.object_id, rule.id)
        );
        const patch = buildActionPatch(
          obj,
          rule,
          fallback,
          { ...(rule.fallback_params ?? {}), ...(rule.fallback_params?.defer_days !== undefined ? { defer_days: rule.fallback_params.defer_days } : {}) },
          now,
          priorDefers
        );
        if (patch) {
          patches.push({
            ...patch,
            reason: `expiry:${rule.id}:timeout`,
          });
          autoCount += 1;
          // 顺延才累计次数；次数用尽后 buildActionPatch 已自动改用归档。
          if (fallback === 'defer') {
            if (patch.ops.some((op) => op.path !== 'payload.status')) {
              bumpDeferCount(obj.object_id, rule.id, priorDefers);
            } else {
              clearDeferCount(obj.object_id);
            }
          } else {
            clearDeferCount(obj.object_id);
          }
        } else {
          skipped.push(`${obj.object_id}:protection`);
        }
      }
      delete pendingOut[obj.object_id];
      continue;
    }

    // 2) 无待确认：匹配规则 → 触发阈值求动作。
    const matchingRules = config.rules.filter((rule) => ruleMatchesObject(rule, obj));
    let handled = false;
    for (const rule of matchingRules) {
      if (handled) break;
      const anchor = resolveExpiryAnchorMs(obj, rule, tz);
      if (anchor === null) continue;
      const triggerMs = anchor + rule.trigger_after_hours * HOUR_MS;
      if (nowMs < triggerMs) continue;

      // 循环对象（owner 决策 5）：本轮只 notify 提醒，绝不动整条记录（不归档 / 不关闭 / 不询问）。
      const recurringNotifyOnly = isRecurring(obj);
      const action: ExpiryAction =
        recurringNotifyOnly && rule.action !== 'notify' ? 'notify' : rule.action;
      const overdueDays = Math.floor((nowMs - anchor) / DAY_MS);
      const escalateReasons = hasEscalation(rule, obj, overdueDays, 0);
      const escalated = escalateReasons.length > 0;

      if (action === 'notify') {
        notices.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          rule_id: rule.id,
          text: renderCopy(rule.note_copy ?? rule.ask_copy ?? `「{title}」已过期`, obj, overdueDays),
        });
        handled = true;
        break;
      }

      if (action === 'ask') {
        if (autoDisabled) {
          notices.push({
            object_id: obj.object_id,
            spec_urn: obj.spec_urn,
            rule_id: rule.id,
            text: renderCopy(rule.ask_copy ?? '「{title}」已过期，请确认', obj, overdueDays),
          });
          handled = true;
          break;
        }
        // 每日汇总卡上限：所有 ask 聚合为一张卡（不逐条弹），0 = 不提问只提示。
        if (config.global_ask_cap_per_day <= 0) {
          notices.push({
            object_id: obj.object_id,
            spec_urn: obj.spec_urn,
            rule_id: rule.id,
            text: renderCopy(rule.ask_copy ?? '「{title}」已过期，请确认', obj, overdueDays),
          });
          handled = true;
          break;
        }
        const deferCount = deferCountFor(obj.object_id, rule.id);
        // mode='auto'：不问直接按默认动作收敛（owner 决策 4 的显式覆盖项）。
        if (config.mode === 'auto') {
          if (autoCount >= config.max_auto_actions_per_run) {
            skipped.push(`${obj.object_id}:max_auto_actions`);
            handled = true;
            break;
          }
          const fallback = rule.fallback_action ?? 'archive';
          const patch = buildActionPatch(
            obj,
            rule,
            fallback,
            { ...(rule.fallback_params ?? {}) },
            now,
            deferCount
          );
          if (!patch) {
            skipped.push(`${obj.object_id}:protection`);
            handled = true;
            break;
          }
          patches.push({ ...patch, reason: `expiry:${rule.id}:auto` });
          autoCount += 1;
          if (fallback === 'defer') {
            if (patch.ops.some((op) => op.path !== 'payload.status')) {
              bumpDeferCount(obj.object_id, rule.id, deferCount);
            } else {
              clearDeferCount(obj.object_id);
            }
          } else {
            clearDeferCount(obj.object_id);
          }
          if (rule.note_copy ?? rule.ask_copy) {
            notices.push({
              object_id: obj.object_id,
              spec_urn: obj.spec_urn,
              rule_id: rule.id,
              text: renderCopy(rule.note_copy ?? rule.ask_copy ?? '', obj, overdueDays),
            });
          }
          handled = true;
          break;
        }
        const askedAt = now.toISOString();
        asks.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          rule_id: rule.id,
          title: titleOf(obj),
          copy: renderCopy(rule.ask_copy ?? '「{title}」已过期，需要处理吗？', obj, overdueDays),
          asked_at: askedAt,
          confirm_timeout_days: rule.confirm_timeout_days ?? 7,
          fallback_action: rule.fallback_action ?? 'archive',
          escalated,
          escalate_reasons: escalateReasons,
          defer_count: deferCount,
        });
        pendingOut[obj.object_id] = {
          rule_id: rule.id,
          asked_at: askedAt,
          defer_count: deferCount,
        };
        handled = true;
        break;
      }

      // 直接动作（archive / close / downgrade / defer）
      if (autoDisabled) {
        notices.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          rule_id: rule.id,
          text: renderCopy(rule.note_copy ?? `「{title}」已过期`, obj, overdueDays),
        });
        handled = true;
        break;
      }
      if (autoCount >= config.max_auto_actions_per_run) {
        skipped.push(`${obj.object_id}:max_auto_actions`);
        handled = true;
        break;
      }
      const deferCount = deferCountFor(obj.object_id, rule.id);
      const patch = buildActionPatch(obj, rule, action, {}, now, deferCount);
      if (!patch) {
        skipped.push(`${obj.object_id}:protection`);
        handled = true;
        break;
      }
      patches.push(patch);
      autoCount += 1;
      if (action === 'defer') {
        if (patch.ops.some((op) => op.path !== 'payload.status')) {
          bumpDeferCount(obj.object_id, rule.id, deferCount);
        } else {
          clearDeferCount(obj.object_id);
        }
      } else {
        clearDeferCount(obj.object_id);
      }
      if (rule.note_copy) {
        notices.push({
          object_id: obj.object_id,
          spec_urn: obj.spec_urn,
          rule_id: rule.id,
          text: renderCopy(rule.note_copy, obj, overdueDays),
        });
      }
      handled = true;
      break;
    }
    if (!handled) {
      // 没有任何规则命中（如无截止日期）→ 不算过期。
    }
  }

  return {
    patches,
    asks,
    notices,
    skipped,
    state: { pending: pendingOut, deferCounts: deferCountsOut },
  };
}

/** 用户采纳待确认：做完了（done/paid）——生成写入 ops（不伪造账单已付由调用方按对象语义选择状态）。 */
export function buildExpiryAcceptOps(obj: ShiguangObject, now: Date = new Date()): ExpiryOp[] {
  const status = statusOf(obj);
  void status;
  switch (obj.spec_urn) {
    case SPEC_URNS.TODO:
      return [
        { path: 'payload.status', value: 'done' },
        { path: 'payload.completed_at', value: now.toISOString() },
      ];
    case SPEC_URNS.BILL:
      return [{ path: 'payload.status', value: 'paid' }];
    case SPEC_URNS.TASK:
      return [{ path: 'payload.status', value: 'completed' }];
    case SPEC_URNS.EVENT:
      return [
        { path: 'payload.status', value: 'done' },
        { path: 'payload.reviewed_at', value: now.toISOString() },
      ];
    default:
      return [{ path: 'payload.status', value: 'archived' }];
  }
}

/** 用户驳回 / 不再需要：归档（不伪造完成）。 */
export function buildExpiryDismissOps(obj: ShiguangObject): ExpiryOp[] {
  if (obj.spec_urn === SPEC_URNS.TASK) return [{ path: 'payload.status', value: 'cancelled' }];
  return [{ path: 'payload.status', value: 'archived' }];
}

/** 用户顺延（按规则 defer 天数重算锚点）。 */
export function buildExpiryDeferOps(
  obj: ShiguangObject,
  rule: ExpiredRule,
  now: Date = new Date()
): ExpiryOp[] {
  const days = rule.defer_days ?? 1;
  const anchorMs = resolveExpiryAnchorMs(obj, rule, 0);
  const baseMs = anchorMs ?? now.getTime();
  const next = baseMs + days * DAY_MS;
  if (obj.spec_urn === SPEC_URNS.BILL && rule.anchor === 'due_date_end') {
    const date = new Date(next);
    const pad = (n: number) => String(n).padStart(2, '0');
    return [{ path: 'payload.due_at', value: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` }];
  }
  const field = rule.anchor === 'event_end' || rule.anchor === 'occurrence_end' ? 'start_at' : 'due_at';
  return [{ path: `payload.${field}`, value: new Date(next).toISOString() }];
}
