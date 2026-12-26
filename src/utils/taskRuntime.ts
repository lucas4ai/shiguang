/**
 * A2 任务对象化运行时（ADR-007 Phase B / D1–D5，纯函数内核）。
 *
 * 职责拆分：
 * - `src/utils/taskRuntime.ts`（本文件）：长任务意图判定、高影响门禁判定、
 *   `permission_scope ↔ 工具白名单`、task 生命周期更新 patch（logs / artifacts /
 *   completed_at / 取消语义）——全部为纯函数，便于单测；
 * - `src/App.tsx` / `src/features/task/scopeHandler.ts`：把 patch 写入 IndexedDB
 *   （系统 SyncOp + UndoBatch）并驱动 Plan→Act→Observe 循环。
 *
 * 枚举不改（TASK_STATES 仍为 queued / awaiting_approval / running / completed / failed）：
 * 取消授权写入 `status:'failed'` + `error_message:'用户取消'` + `output_corrections`。
 */
import {
  TASK_PERMISSION_LABELS,
  TASK_STATE_LABELS,
  TOOLS_BY_PERMISSION,
  appendTaskArtifact,
  appendTaskLog,
  buildTaskLogLine,
  isToolAllowedForPermission,
  normalizeTaskPermissionScope,
  normalizeTaskState,
  taskArtifactsOf,
  taskLogsOf,
  type AgentStep,
  type ProcessingOutputRef,
  type TaskArtifactItem,
  type TaskPermissionScope,
  type TaskState,
} from '@shiguang/core';

export { TOOLS_BY_PERMISSION, isToolAllowedForPermission };

export type { TaskPermissionScope } from '@shiguang/core';

export const TASK_RUNTIME_AGENT = 'agent';
export const TASK_CANCEL_ERROR_MESSAGE = '用户取消';
export const TASK_CANCEL_CORRECTION = 'user cancelled approval';
/** 批量更新影响对象数达到该阈值时，任务先落 awaiting_approval（高影响门禁）。 */
export const TASK_BATCH_APPROVAL_THRESHOLD = 5;

// ---------------------------------------------------------------------------
// Long-task intent + impact assessment
// ---------------------------------------------------------------------------

/**
 * 「帮我把…整理成…」/「整理…成报告/笔记/…」类长任务：需要检索 + 多步生成，
 * 走 task 对象化执行而不是一次性 agent plan。
 */
export function detectLongTaskIntent(text: string): boolean {
  const clean = (text ?? '').trim();
  if (!clean) return false;
  if (
    /(?:帮我|请帮我|帮忙)?\s*把?.{0,60}(?:整理|汇总|归总|总结|生成|撰写|起草|做成|写成|转成).{0,14}(?:成|为)?\s*(?:一[篇份个条])?\s*[^。！？\n]{0,12}?(?:笔记|报告|总结|文档|清单|方案|纪要)/u.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /(?:整理|汇总|总结|归总).{0,36}(?:成|为)\s*(?:一[篇份个条])?\s*(?:笔记|报告|总结|文档|清单|方案|纪要)/u.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /(?:整理|汇总|总结).{0,40}(?:账单|日程|记录|资料|数据).{0,20}(?:成|为)\s*(?:报告|笔记|总结)/u.test(
      clean
    )
  ) {
    return true;
  }
  return false;
}

/** Derives a concise task title from the user's raw long-task request. */
export function deriveTaskTitle(text: string): string {
  const clean = (text ?? '')
    .trim()
    .replace(/^(?:请帮我|帮我|请|麻烦)\s*/u, '')
    .replace(/[。.!！？\s]+$/u, '');
  if (!clean) return 'AI 任务';
  return clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
}

const BATCH_UPDATE_VERB_RE =
  /(?:改成|改为|更新为|更新成|设为|设置为|标记为|标为|调整成|调整到|统一改|批量改|改一下|更新一下)/u;
const BATCH_QUANTIFIER_RE = /(?:批量|全部|所有|整套|统一|一起|都|逐个|这\s*\d+\s*个|这[几些]个)/u;

export interface TaskImpactAssessment {
  requiresApproval: boolean;
  reasons: string[];
  /** Estimated number of distinct existing objects touched. */
  affectedCount: number;
}

/**
 * 高影响但非 C5 禁止的操作（例如批量更新 ≥5 个对象）需要先落
 * `awaiting_approval`，用户批准后才执行。C5 的 merge/delete/convert/purge
 * 不在这里处理（永远两段式，不注册为工具）。
 */
export function assessTaskImpact(
  text: string,
  candidateCount = 0,
  plannedSteps?: readonly AgentStep[]
): TaskImpactAssessment {
  const reasons: string[] = [];
  let affectedCount = 0;

  const explicitNumbers = Array.from((text ?? '').matchAll(/(\d+)\s*个/gu))
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value) && value > 0);
  const textAffected = Math.max(candidateCount, ...explicitNumbers, 0);
  if (
    BATCH_UPDATE_VERB_RE.test(text ?? '') &&
    BATCH_QUANTIFIER_RE.test(text ?? '') &&
    textAffected >= TASK_BATCH_APPROVAL_THRESHOLD
  ) {
    reasons.push(`批量更新 ${textAffected} 个对象（≥${TASK_BATCH_APPROVAL_THRESHOLD}）`);
    affectedCount = Math.max(affectedCount, textAffected);
  }

  if (plannedSteps && plannedSteps.length > 0) {
    const ids = new Set<string>();
    for (const step of plannedSteps) {
      if (step.tool === 'patch_object' || step.tool === 'set_reminder') {
        const id = typeof step.args.object_id === 'string' ? step.args.object_id.trim() : '';
        if (id && !id.startsWith('tmp_')) ids.add(id);
      } else if (step.tool === 'set_relation') {
        for (const key of ['src', 'dst'] as const) {
          const ref = step.args[key];
          if (ref && typeof ref === 'object' && !Array.isArray(ref)) {
            const id = (ref as Record<string, unknown>).object_id;
            if (typeof id === 'string' && id.trim()) ids.add(id.trim());
          }
        }
      }
    }
    if (ids.size >= TASK_BATCH_APPROVAL_THRESHOLD) {
      reasons.push(`计划将更新 ${ids.size} 个已有对象（≥${TASK_BATCH_APPROVAL_THRESHOLD}）`);
      affectedCount = Math.max(affectedCount, ids.size);
    }
  }

  return { requiresApproval: reasons.length > 0, reasons, affectedCount };
}

export interface TaskIntentPlan {
  isLongTask: boolean;
  title: string;
  content: string;
  permissionScope: TaskPermissionScope;
  requiresApproval: boolean;
  status: 'queued' | 'awaiting_approval';
  approvalReasons: string[];
}

/** Pure planner: long-task text + candidate count → task creation intent. */
export function planTaskIntent(input: {
  text: string;
  candidateCount?: number;
  plannedSteps?: readonly AgentStep[];
  permissionScope?: TaskPermissionScope;
}): TaskIntentPlan {
  const content = (input.text ?? '').trim();
  const isLongTask = detectLongTaskIntent(content);
  const requestedScope = input.permissionScope ?? 'local_write';
  // Agent v1 only opens local_read / local_write; network/exec stay gated.
  const permissionScope: TaskPermissionScope =
    requestedScope === 'local_read' ? 'local_read' : 'local_write';
  const impact = assessTaskImpact(content, input.candidateCount ?? 0, input.plannedSteps);
  const approvalReasons = [...impact.reasons];
  if (requestedScope === 'network' || requestedScope === 'exec') {
    approvalReasons.push(`请求权限 ${requestedScope}（Agent v1 不开放）`);
  }
  const requiresApproval = approvalReasons.length > 0;
  return {
    isLongTask,
    title: deriveTaskTitle(content),
    content,
    permissionScope,
    requiresApproval,
    status: requiresApproval ? 'awaiting_approval' : 'queued',
    approvalReasons,
  };
}

// ---------------------------------------------------------------------------
// Pending plan（awaiting_approval 可续跑）
// ---------------------------------------------------------------------------

/** `pending_plan` 体积上限（R-2）：超出则不持久化，批准时降级为「确认执行」重跑。 */
export const TASK_PENDING_PLAN_MAX_BYTES = 64 * 1024;

/** awaiting_approval 时保存的计划：批准后直接重放，**不重新问模型**。 */
export interface TaskPendingPlan {
  steps: AgentStep[];
  /** 原始输入（重放时只用于日志 / 提示，不再拼进模型请求）。 */
  text: string;
  kind: typeof TASK_RUNTIME_AGENT;
  createdAt: string;
}

function isAgentStepLike(value: unknown): value is AgentStep {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.tool === 'string' && Boolean(record.tool.trim());
}

/**
 * 把本轮计划序列化成 `payload.pending_plan`：
 * - 只保留形状合法的 steps（tool 非空）；空计划返回 null；
 * - 序列化后超过 {@link TASK_PENDING_PLAN_MAX_BYTES} 返回 null（不持久化，文案降级）。
 */
export function buildTaskPendingPlan(
  steps: readonly unknown[],
  text: string,
  now: Date = new Date()
): TaskPendingPlan | null {
  const cleanSteps = steps.filter(isAgentStepLike).map((step) => ({
    tool: step.tool.trim(),
    args:
      step.args && typeof step.args === 'object' && !Array.isArray(step.args)
        ? (step.args as Record<string, unknown>)
        : {},
  })) as AgentStep[];
  if (cleanSteps.length === 0) return null;
  const plan: TaskPendingPlan = {
    steps: cleanSteps,
    text: (text ?? '').trim(),
    kind: TASK_RUNTIME_AGENT,
    createdAt: now.toISOString(),
  };
  const size = JSON.stringify(plan).length;
  return size > TASK_PENDING_PLAN_MAX_BYTES ? null : plan;
}

/** 读取 `payload.pending_plan`；缺失 / 形状非法 / 空计划一律返回 null（文案降级）。 */
export function readTaskPendingPlan(
  currentPayload: Record<string, unknown>
): TaskPendingPlan | null {
  const raw = currentPayload.pending_plan;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.steps)) return null;
  const steps = record.steps.filter(isAgentStepLike) as AgentStep[];
  if (steps.length === 0) return null;
  return {
    steps,
    text: typeof record.text === 'string' ? record.text : '',
    kind: TASK_RUNTIME_AGENT,
    createdAt:
      typeof record.createdAt === 'string' && record.createdAt.trim()
        ? record.createdAt
        : new Date(0).toISOString(),
  };
}

/**
 * 落 `awaiting_approval` 的 patch（门禁真实阻断 / 事后复核撤销共用）：
 * 写 status + approval_reasons + 一条系统日志，可选附带 `pending_plan`。
 */
export function buildTaskAwaitingApprovalUpdate(
  currentPayload: Record<string, unknown>,
  input: {
    reasons: readonly string[];
    pendingPlan?: TaskPendingPlan | null;
    log?: string;
    now?: Date;
  }
): Record<string, unknown> {
  const now = input.now ?? new Date();
  const reasons = input.reasons.map((line) => line.trim()).filter(Boolean);
  const scope =
    normalizeTaskPermissionScope(currentPayload.permission_scope) ?? 'local_read';
  const log =
    input.log ??
    `[系统] 等待用户授权（${scope} · ${TASK_PERMISSION_LABELS[scope]}）：${reasons.join('；')}`;
  return {
    status: 'awaiting_approval',
    completed_at: null,
    ...(reasons.length > 0 ? { approval_reasons: reasons } : {}),
    ...(input.pendingPlan ? { pending_plan: input.pendingPlan } : {}),
    logs: appendTaskLog(currentPayload.logs, buildTaskLogLine(log, now)),
  };
}

/** Builds the `createObject(SPEC_URNS.TASK, payload)` payload for a planned task. */
export function buildTaskRuntimeCreatePayload(
  plan: TaskIntentPlan,
  now: Date = new Date()
): Record<string, unknown> {
  const logs: string[] = [
    buildTaskLogLine(`[系统] 任务已创建：${plan.title}`, now),
  ];
  if (plan.requiresApproval) {
    logs.push(
      buildTaskLogLine(
        `[系统] 等待用户授权（${plan.permissionScope} · ${
          TASK_PERMISSION_LABELS[plan.permissionScope]
        }）：${plan.approvalReasons.join('；')}`,
        now
      )
    );
  }
  return {
    title: plan.title,
    content: plan.content,
    status: plan.status,
    permission_scope: plan.permissionScope,
    summary: '',
    artifacts: [],
    logs,
    completed_at: null,
    reminder_at: null,
    requested_by: 'human',
    estimate_minutes: null,
    runtime: TASK_RUNTIME_AGENT,
    ...(plan.requiresApproval ? { approval_reasons: plan.approvalReasons } : {}),
  };
}

// ---------------------------------------------------------------------------
// Task state machine (enum unchanged)
// ---------------------------------------------------------------------------

export const TASK_STATE_TRANSITIONS: Readonly<Record<TaskState, readonly TaskState[]>> = {
  queued: ['awaiting_approval', 'running', 'failed'],
  awaiting_approval: ['running', 'failed'],
  running: ['completed', 'failed'],
  completed: [],
  failed: [],
};

export function canTransitionTaskState(from: TaskState, to: TaskState): boolean {
  if (from === to) return false;
  return TASK_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Generic state transition patch builder (pure). Returns null for an illegal
 * transition (e.g. completed → running, completed → failed).
 */
export function buildTaskStateTransitionUpdate(input: {
  currentPayload: Record<string, unknown>;
  next: TaskState;
  now?: Date;
  log?: string;
  summary?: string;
  errorMessage?: string;
}): Record<string, unknown> | null {
  const current = normalizeTaskState(input.currentPayload.status);
  if (!canTransitionTaskState(current, input.next)) return null;
  const now = input.now ?? new Date();
  const fields: Record<string, unknown> = { status: input.next };
  const logLine =
    input.log ??
    `[系统] 状态变更：${TASK_STATE_LABELS[current]} → ${TASK_STATE_LABELS[input.next]}`;
  fields.logs = appendTaskLog(input.currentPayload.logs, buildTaskLogLine(logLine, now));
  if (input.next === 'completed') {
    fields.completed_at = now.toISOString();
  } else if (current === 'completed' || input.next === 'failed') {
    fields.completed_at = null;
  }
  if (typeof input.summary === 'string') fields.summary = input.summary;
  if (input.next === 'failed') {
    fields.error_message =
      input.errorMessage ??
      (typeof input.currentPayload.error_message === 'string'
        ? input.currentPayload.error_message
        : '任务执行失败');
  }
  return fields;
}

/** queued / awaiting_approval → running（附开始日志；非法迁移抛错）。 */
export function buildTaskStartUpdate(
  currentPayload: Record<string, unknown>,
  now: Date = new Date()
): Record<string, unknown> {
  const current = normalizeTaskState(currentPayload.status);
  if (current === 'running') {
    return {
      logs: appendTaskLog(
        currentPayload.logs,
        buildTaskLogLine('[系统] 任务已在执行中', now)
      ),
    };
  }
  const scope = normalizeTaskPermissionScope(currentPayload.permission_scope) ?? 'local_read';
  const update = buildTaskStateTransitionUpdate({
    currentPayload,
    next: 'running',
    now,
    log: `[系统] 任务开始执行（权限 ${scope} · ${TASK_PERMISSION_LABELS[scope]}）`,
  });
  if (!update) {
    throw new Error(`非法任务状态迁移：${current} → running`);
  }
  return update;
}

// ---------------------------------------------------------------------------
// Step logs + artifacts assembly
// ---------------------------------------------------------------------------

export interface TaskStepSummaryInput {
  step_index: number;
  tool: string;
  ok: boolean;
  result_summary: string;
}

export interface TaskRoundUpdateInput {
  round: number;
  stepResults: readonly TaskStepSummaryInput[];
  outputs: readonly ProcessingOutputRef[];
}

function clipText(text: string, max: number): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** Artifacts for objects produced by the runtime: object id is recorded on each item. */
export function buildTaskArtifacts(
  current: unknown,
  outputs: readonly ProcessingOutputRef[]
): TaskArtifactItem[] {
  let artifacts = taskArtifactsOf({ payload: { artifacts: current } });
  for (const output of outputs) {
    if (output.action !== 'created') continue;
    const name = (output.summary ?? '').trim() || output.object_id;
    artifacts = appendTaskArtifact(artifacts, {
      name,
      kind: output.spec_urn,
      object_id: output.object_id,
    });
  }
  return artifacts;
}

/**
 * Per-round task update: appends one system log line per step summary and
 * records created object ids into artifacts.
 */
export function buildTaskRoundUpdate(
  currentPayload: Record<string, unknown>,
  input: TaskRoundUpdateInput,
  now: Date = new Date()
): { logs: string[]; artifacts: TaskArtifactItem[] } {
  let logs = taskLogsOf({ payload: { logs: currentPayload.logs } });
  for (const result of input.stepResults) {
    const line = buildTaskLogLine(
      `[系统] 第${input.round}轮 step#${result.step_index} ${result.tool} ${
        result.ok ? '成功' : '失败'
      }：${clipText(result.result_summary, 160)}`,
      now
    );
    logs = appendTaskLog(logs, line);
  }
  if (input.stepResults.length > 0) {
    const okCount = input.stepResults.filter((item) => item.ok).length;
    logs = appendTaskLog(
      logs,
      buildTaskLogLine(
        `[系统] 第${input.round}轮执行完成：成功 ${okCount} / 失败 ${
          input.stepResults.length - okCount
        }`,
        now
      )
    );
  }
  const artifacts = buildTaskArtifacts(currentPayload.artifacts, input.outputs);
  return { logs, artifacts };
}

// ---------------------------------------------------------------------------
// Completion / failure / cancel patches
// ---------------------------------------------------------------------------

export function buildTaskCompletionUpdate(
  currentPayload: Record<string, unknown>,
  input: {
    ok: boolean;
    summary?: string;
    errorMessage?: string;
    now?: Date;
  }
): Record<string, unknown> {
  const now = input.now ?? new Date();
  const summary =
    typeof input.summary === 'string'
      ? input.summary
      : typeof currentPayload.summary === 'string'
        ? currentPayload.summary
        : '';
  const line = input.ok
    ? `[系统] 任务完成${summary.trim() ? `：${clipText(summary, 160)}` : ''}`
    : `[系统] 任务失败：${clipText(input.errorMessage ?? '任务执行失败', 160)}`;
  const logs = appendTaskLog(currentPayload.logs, buildTaskLogLine(line, now));
  if (input.ok) {
    return {
      status: 'completed',
      summary,
      completed_at: now.toISOString(),
      logs,
    };
  }
  return {
    status: 'failed',
    summary,
    completed_at: null,
    error_message: input.errorMessage ?? '任务执行失败',
    logs,
  };
}

/**
 * Cancel semantics for `awaiting_approval` (or pending task): write
 * `status:'failed'` + `error_message:'用户取消'` + `output_corrections`
 * (no new enum value, no business object writes).
 */
export function buildTaskCancelUpdate(
  currentPayload: Record<string, unknown>,
  now: Date = new Date()
): Record<string, unknown> {
  const existing = Array.isArray(currentPayload.output_corrections)
    ? (currentPayload.output_corrections as unknown[]).filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      )
    : [];
  const outputCorrections = existing.includes(TASK_CANCEL_CORRECTION)
    ? existing
    : [...existing, TASK_CANCEL_CORRECTION];
  const logs = appendTaskLog(
    currentPayload.logs,
    buildTaskLogLine('[系统] 用户取消授权，任务终止', now)
  );
  return {
    status: 'failed',
    error_message: TASK_CANCEL_ERROR_MESSAGE,
    output_corrections: outputCorrections,
    completed_at: null,
    logs,
  };
}
