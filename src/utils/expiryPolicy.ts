/**
 * 过期信息收敛执行器（R13 / 需求 1）：
 * 读配置 → 调纯函数内核 `evaluateExpiryPolicy` → 落地 system 写入（整批一个 UndoBatch）
 * → 写 ActivityLog + 长期撤销台账 → 持久化待确认状态 / 上次运行时间。
 *
 * 触发方式：**客户端惰性计算 + 手动入口**（沿用 ADR-012：无后台常驻定时器；
 * 启动时若距上次 ≥ 20h 跑一轮，待确认页/设置页可手动「立即扫描」）。
 */
import {
  applySyncOp,
  buildExpiryAcceptOps,
  buildExpiryDeferOps,
  buildExpiryDismissOps,
  evaluateExpiryPolicy,
  mergeExpiryPolicyConfig,
  resolveExpiryAnchorMs,
  type ActivityLog,
  type ExpiredRule,
  type ExpiryAsk,
  type ExpiryNotice,
  type ExpiryPatch,
  type ExpiryPolicyConfig,
  type ExpiryPolicyState,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import type { AppRepository } from '../adapters/repository';
import { randomId } from './crypto';
import {
  createUndoBatch,
  finalizeUndoBatch,
  recordUndoObjectBefore,
  type UndoBatch,
} from './undoBatch';

export const EXPIRY_CONFIG_KEY = 'expiry_policy_config_v1';
export const EXPIRY_STATE_KEY = 'expiry_policy_state_v1';
export const EXPIRY_UNDO_KEY = 'expiry_policy_undo_v1';
export const EXPIRY_LAST_RUN_KEY = 'expiry_policy_last_run_v1';
/** 自动运行间隔（同 daily sweep 20h 容差）。 */
export const EXPIRY_RUN_INTERVAL_MS = 20 * 3_600_000;
/** 长期撤销台账上限 / TTL（30 天）。 */
export const EXPIRY_UNDO_MAX_ENTRIES = 200;
export const EXPIRY_UNDO_TTL_MS = 30 * 86_400_000;

/**
 * 过期规则中文名（Item 114 P1-5）：待确认视图与撤销台账只用中文规则名，
 * 不暂露内部 rule_id（如 `event_ended_done`）。未识别规则回退为通用文案。
 */
export const EXPIRY_RULE_LABELS: Record<string, string> = {
  todo_overdue_ask: '待办逾期待确认',
  task_stale_close: '任务长期无进展',
  task_awaiting_approval_expire: '任务等待授权超时',
  event_ended_done: '日程结束归档',
  bill_overdue_ask: '账单逾期待确认',
  note_stale_archive: '笔记长期未更新',
  idea_stale_archive: '灵感长期未推进',
  clip_unread_notify: '剪藏长期待读',
};

export function expiryRuleLabel(ruleId: string): string {
  return EXPIRY_RULE_LABELS[ruleId] ?? '过期规则';
}

/**
 * 自动动作 reason（`expiry:<rule_id>:auto|timeout` 等）→ 中文动作说明（不暴露内部协议串）。
 */
export function expiryActionLabel(reason: string): string {
  if (!reason) return '自动处理';
  if (reason.endsWith(':timeout')) return '超时自动处理';
  if (reason.endsWith(':auto')) return '自动处理';
  if (reason.includes(':user_')) return '人工处理';
  if (reason === 'expiry:undo') return '撤销回滚';
  return '自动处理';
}

export interface ExpiryUndoEntry {
  id: string;
  object_id: string;
  spec_urn: string;
  rule_id: string;
  reason: string;
  at: string;
  /** 写入前各字段值（撤销时写回）。 */
  before: Record<string, unknown>;
  ops: Array<{ path: string; value: unknown }>;
}

export interface ExpiryUndoLedger {
  entries: ExpiryUndoEntry[];
}

export interface ExpiryRunOutcome {
  asks: ExpiryAsk[];
  notices: ExpiryNotice[];
  skipped: string[];
  landed: number;
  undoBatch: UndoBatch | null;
  state: ExpiryPolicyState;
  dryRun: boolean;
}

export interface RunExpiryPolicyOptions {
  repository: AppRepository;
  deviceId: string;
  nextHlc: () => string;
  now?: Date;
  trigger?: 'scheduled' | 'manual';
  /** 只求值不写（首次启用预览 / dry-run）。 */
  dryRun?: boolean;
}

function titleOf(obj: ShiguangObject): string {
  const title = obj.payload?.title;
  return typeof title === 'string' && title.trim() ? title.trim() : obj.object_id;
}

export function shouldRunExpiryPolicy(
  lastRunAt: string | null | undefined,
  now: Date = new Date(),
  intervalMs: number = EXPIRY_RUN_INTERVAL_MS
): boolean {
  if (!lastRunAt) return true;
  const last = Date.parse(lastRunAt);
  if (!Number.isFinite(last)) return true;
  return now.getTime() - last >= intervalMs || now.getTime() - last < 0;
}

export async function loadExpiryConfig(repository: AppRepository): Promise<ExpiryPolicyConfig> {
  const raw = await repository.getMeta<Partial<ExpiryPolicyConfig>>(EXPIRY_CONFIG_KEY).catch(() => null);
  return mergeExpiryPolicyConfig(raw);
}

export async function saveExpiryConfig(
  repository: AppRepository,
  next: Partial<ExpiryPolicyConfig>
): Promise<ExpiryPolicyConfig> {
  const merged = mergeExpiryPolicyConfig(next);
  await repository.setMeta(EXPIRY_CONFIG_KEY, next).catch(() => undefined);
  return merged;
}

export async function loadExpiryState(repository: AppRepository): Promise<ExpiryPolicyState> {
  const raw = await repository.getMeta<ExpiryPolicyState>(EXPIRY_STATE_KEY).catch(() => null);
  if (raw && typeof raw === 'object' && raw.pending && typeof raw.pending === 'object') {
    const deferCounts =
      raw.deferCounts && typeof raw.deferCounts === 'object' ? { ...raw.deferCounts } : {};
    return { pending: { ...raw.pending }, deferCounts };
  }
  return { pending: {}, deferCounts: {} };
}

export async function saveExpiryState(
  repository: AppRepository,
  state: ExpiryPolicyState
): Promise<void> {
  await repository.setMeta(EXPIRY_STATE_KEY, state).catch(() => undefined);
}

export async function loadExpiryUndoLedger(repository: AppRepository): Promise<ExpiryUndoLedger> {
  const raw = await repository.getMeta<ExpiryUndoLedger>(EXPIRY_UNDO_KEY).catch(() => null);
  const entries = Array.isArray(raw?.entries) ? raw!.entries : [];
  return { entries };
}

async function saveExpiryUndoLedger(
  repository: AppRepository,
  ledger: ExpiryUndoLedger,
  now: Date
): Promise<void> {
  const alive = ledger.entries
    .filter((entry) => now.getTime() - Date.parse(entry.at) <= EXPIRY_UNDO_TTL_MS)
    .slice(-EXPIRY_UNDO_MAX_ENTRIES);
  await repository.setMeta(EXPIRY_UNDO_KEY, { entries: alive }).catch(() => undefined);
}

function readPathValue(obj: ShiguangObject, path: string): unknown {
  if (path.startsWith('payload.')) return obj.payload?.[path.slice('payload.'.length)];
  return (obj as unknown as Record<string, unknown>)[path];
}

function buildSystemOp(
  object: ShiguangObject,
  op: { path: string; value: unknown },
  hlc: string,
  deviceId: string,
  createdAt: string,
  reason: string
): SyncOp {
  return {
    op_id: randomId('op'),
    object_id: object.object_id,
    spec_urn: object.spec_urn,
    hlc,
    device_id: deviceId,
    app_id: 'shiguang-web',
    actor_kind: 'system',
    op_type: 'set',
    path: op.path,
    merge_hint: 'lww',
    value_json: JSON.stringify(op.value),
    created_at: createdAt,
    reason,
  };
}

async function applyOpsToObject(
  repository: AppRepository,
  options: { deviceId: string; nextHlc: () => string; createdAt: string; reason: string },
  objectId: string,
  ops: readonly { path: string; value: unknown }[],
  undo: UndoBatch | null,
  beforeSnapshot?: Record<string, unknown>
): Promise<{ object: ShiguangObject; undoBefore: Record<string, unknown> } | null> {
  const live = await repository.getObject(objectId);
  if (!live || live.deleted_at || live.purged_at) return null;
  if (undo) await recordUndoObjectBefore(repository, undo, live.object_id);
  let updated = live;
  const syncOps: SyncOp[] = [];
  const before: Record<string, unknown> = beforeSnapshot ? { ...beforeSnapshot } : {};
  for (const op of ops) {
    if (!(op.path in before)) before[op.path] = readPathValue(updated, op.path) ?? null;
    const syncOp = buildSystemOp(live, op, options.nextHlc(), options.deviceId, options.createdAt, options.reason);
    const applied = applySyncOp(updated, syncOp);
    if (!applied.applied) continue;
    updated = applied.object;
    syncOps.push(syncOp);
  }
  if (syncOps.length === 0) return null;
  await repository.putObject(updated);
  for (const syncOp of syncOps) await repository.appendOp(syncOp);
  return { object: updated, undoBefore: before };
}

async function logActivity(
  repository: AppRepository,
  entry: { text: string; specUrn?: string; objectIds: string[]; createdAt: string; hitCount?: number }
): Promise<void> {
  const log: ActivityLog = {
    log_id: randomId('log'),
    kind: 'system',
    created_at: entry.createdAt,
    actor_kind: 'system',
    text: entry.text,
    scope: 'expiry_policy',
    ...(entry.specUrn ? { spec_urn: entry.specUrn } : {}),
    hit_count: entry.hitCount ?? entry.objectIds.length,
    object_ids: entry.objectIds,
  };
  await repository.putActivityLog(log).catch(() => undefined);
}

/** 运行一轮过期策略（幂等：由 lastRunAt + 内核 pending 状态共同保障）。 */
export async function runExpiryPolicy(options: RunExpiryPolicyOptions): Promise<ExpiryRunOutcome> {
  const { repository, deviceId, nextHlc } = options;
  const now = options.now ?? new Date();
  const createdAt = now.toISOString();
  const dryRun = options.dryRun === true;

  const [objects, config, state, lastRunAt] = await Promise.all([
    repository.listObjects(),
    loadExpiryConfig(repository),
    loadExpiryState(repository),
    repository.getMeta<string>(EXPIRY_LAST_RUN_KEY).catch(() => null),
  ]);

  const evaluation = evaluateExpiryPolicy({
    now,
    objects,
    config,
    state,
    lastRunAt: options.trigger === 'manual' ? null : lastRunAt,
    tzOffsetMinutes: -now.getTimezoneOffset(),
  });

  let landed = 0;
  let batch: UndoBatch | null = null;
  const ledger = await loadExpiryUndoLedger(repository);

  if (!dryRun && evaluation.patches.length > 0) {
    batch = createUndoBatch({ id: randomId('undo'), text: '', blobs: [], nowMs: now.getTime() });
    for (const patch of evaluation.patches as ExpiryPatch[]) {
      const live = await repository.getObject(patch.object_id);
      if (!live || live.deleted_at || live.purged_at) continue;
      if (live.spec_urn !== patch.spec_urn) continue;
      const applied = await applyOpsToObject(
        repository,
        { deviceId, nextHlc, createdAt, reason: patch.reason },
        patch.object_id,
        patch.ops,
        batch
      );
      if (!applied) continue;
      landed += 1;
      ledger.entries.push({
        id: randomId('expu'),
        object_id: patch.object_id,
        spec_urn: patch.spec_urn,
        rule_id: patch.rule_id,
        reason: patch.reason,
        at: createdAt,
        before: applied.undoBefore,
        ops: patch.ops,
      });
      await logActivity(repository, {
        text: `过期收敛：${titleOf(applied.object)}（${patch.reason}）`,
        specUrn: patch.spec_urn,
        objectIds: [patch.object_id],
        createdAt,
        hitCount: patch.ops.length,
      });
    }
    if (batch.objects.size === 0) batch = null;
    else await finalizeUndoBatch(repository, batch);
    await saveExpiryUndoLedger(repository, ledger, now);
  }

  if (!dryRun) {
    await saveExpiryState(repository, evaluation.state);
    await repository.setMeta(EXPIRY_LAST_RUN_KEY, createdAt).catch(() => undefined);
    if (evaluation.asks.length > 0) {
      await logActivity(repository, {
        text: `过期收敛：${evaluation.asks.length} 条待确认`,
        objectIds: evaluation.asks.map((ask) => ask.object_id),
        createdAt,
      });
    }
  }

  return {
    asks: evaluation.asks,
    notices: evaluation.notices,
    skipped: evaluation.skipped,
    landed,
    undoBatch: batch,
    state: evaluation.state,
    dryRun,
  };
}

/** 待确认队列项（视图渲染用）：pending 记录 × 实时对象 × 规则。 */
export interface PendingReviewEntry {
  object: ShiguangObject;
  record: { rule_id: string; asked_at: string; defer_count: number };
  rule: ExpiredRule | null;
  copy: string;
  escalated: boolean;
  timeoutAt: string;
  fallback_action?: string;
}

export async function listPendingReviews(
  repository: AppRepository,
  now: Date = new Date()
): Promise<PendingReviewEntry[]> {
  const [objects, config, state] = await Promise.all([
    repository.listObjects(),
    loadExpiryConfig(repository),
    loadExpiryState(repository),
  ]);
  const entries: PendingReviewEntry[] = [];
  for (const [objectId, record] of Object.entries(state.pending)) {
    const obj = objects.find((item) => item.object_id === objectId);
    if (!obj || obj.deleted_at || obj.purged_at) continue;
    const rule = config.rules.find((entry) => entry.id === record.rule_id) ?? null;
    const askedMs = Date.parse(record.asked_at);
    const timeoutDays = rule?.confirm_timeout_days ?? 7;
    // {days} 是「已逾期天数」（相对锚点，不是问询时长）——与内核 copy 同源。
    const anchorMs = rule
      ? resolveExpiryAnchorMs(obj, rule, config.tz_offset_minutes ?? -now.getTimezoneOffset())
      : null;
    const overdueDays =
      anchorMs !== null ? Math.max(0, Math.floor((now.getTime() - anchorMs) / 86_400_000)) : 0;
    const copy = (rule?.ask_copy ?? '「{title}」已过期，需要处理吗？')
      .replace(/\{title\}/g, titleOf(obj))
      .replace(/\{days\}/g, String(overdueDays));
    const escalated =
      (rule?.escalate_if ?? []).some((flag) => {
        if (flag === 'priority_high') {
          const p = obj.payload?.priority;
          return p === 'high' || p === 'urgent';
        }
        if (flag === 'bill_long_overdue') {
          return obj.spec_urn === 'urn:shiguang:object:bill:1' && overdueDays > 30;
        }
        if (flag === 'deferred_too_many') return record.defer_count >= 2;
        if (flag === 'awaiting_approval_stale') {
          return (
            obj.payload?.status === 'awaiting_approval' &&
            (anchorMs !== null ? overdueDays >= 7 : true)
          );
        }
        return false;
      });
    entries.push({
      object: obj,
      record,
      rule,
      copy,
      escalated,
      timeoutAt: Number.isFinite(askedMs)
        ? new Date(askedMs + timeoutDays * 86_400_000).toISOString()
        : now.toISOString(),
      fallback_action: rule?.fallback_action ?? 'archive',
    });
  }
  // Item 114（P1-5）：升级项置顶，其余按 asked_at 升序（先问先处理）。
  return entries.sort((a, b) => {
    if (a.escalated !== b.escalated) return a.escalated ? -1 : 1;
    return a.record.asked_at.localeCompare(b.record.asked_at);
  });
}

export type PendingDecision = 'accept' | 'dismiss' | 'defer' | 'apply_default';

/** 用户对待确认项的决定（写人工 op，清 pending 记录，留 ActivityLog）。 */
export async function decidePendingReview(
  options: {
    repository: AppRepository;
    deviceId: string;
    nextHlc: () => string;
    object: ShiguangObject;
    rule: ExpiredRule | null;
    decision: PendingDecision;
    now?: Date;
  }
): Promise<void> {
  const { repository, deviceId, nextHlc, object, rule, decision } = options;
  const now = options.now ?? new Date();
  const createdAt = now.toISOString();
  let ops: Array<{ path: string; value: unknown }>;
  let reason: string;
  if (decision === 'accept') {
    ops = buildExpiryAcceptOps(object, now);
    reason = 'expiry:user_accept';
  } else if (decision === 'dismiss') {
    ops = buildExpiryDismissOps(object);
    reason = 'expiry:user_dismiss';
  } else if (decision === 'defer' && rule) {
    ops = buildExpiryDeferOps(object, rule, now);
    reason = `expiry:${rule.id}:user_defer`;
  } else if (rule) {
    // apply_default：立即按规则默认动作（fallback_action）执行。
    const fallback = rule.fallback_action ?? 'archive';
    if (fallback === 'archive') ops = buildExpiryDismissOps(object);
    else if (fallback === 'defer') ops = buildExpiryDeferOps(object, rule, now);
    else if (fallback === 'close') {
      const status = rule.fallback_params?.close_status ?? rule.params?.close_status ?? 'done';
      ops = [{ path: 'payload.status', value: status }];
    } else ops = buildExpiryDismissOps(object);
    reason = `expiry:${rule.id}:user_apply_default`;
  } else {
    ops = buildExpiryDismissOps(object);
    reason = 'expiry:user_dismiss';
  }

  await applyOpsToObject(
    repository,
    { deviceId, nextHlc, createdAt, reason },
    object.object_id,
    ops,
    null
  );
  const state = await loadExpiryState(repository);
  delete state.pending[object.object_id];
  await saveExpiryState(repository, state);
  await logActivity(repository, {
    text: `人工处理过期项：${titleOf(object)}（${decision}）`,
    specUrn: object.spec_urn,
    objectIds: [object.object_id],
    createdAt,
  });
}

/** 长期撤销台账（30 天内可撤销自动动作；对象被人工改过则跳过）。 */
export async function undoExpiryEntry(
  repository: AppRepository,
  options: { deviceId: string; nextHlc: () => string; entryId: string; now?: Date }
): Promise<boolean> {
  const now = options.now ?? new Date();
  const ledger = await loadExpiryUndoLedger(repository);
  const entry = ledger.entries.find((item) => item.id === options.entryId);
  if (!entry) return false;
  const live = await repository.getObject(entry.object_id);
  if (!live || live.deleted_at || live.purged_at) return false;
  const ops = Object.entries(entry.before).map(([path, value]) => ({ path, value }));
  const applied = await applyOpsToObject(
    repository,
    {
      deviceId: options.deviceId,
      nextHlc: options.nextHlc,
      createdAt: now.toISOString(),
      reason: 'expiry:undo',
    },
    entry.object_id,
    ops,
    null
  );
  if (!applied) return false;
  ledger.entries = ledger.entries.filter((item) => item.id !== entry.id);
  await saveExpiryUndoLedger(repository, ledger, now);
  await logActivity(repository, {
    text: `撤销过期自动动作：${titleOf(applied.object)}（${entry.reason}）`,
    specUrn: entry.spec_urn,
    objectIds: [entry.object_id],
    createdAt: now.toISOString(),
  });
  return true;
}
