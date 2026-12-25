/**
 * Task (任务) scope-command handlers for the bottom `ScopeComposer`.
 *
 * Registered keys (see `src/components/shared/scopeActions.ts`):
 * - `type:urn:shiguang:object:task:1` → 任务列表页：「新建任务 X」「<标题> 设为 running/完成/失败」「授权 <标题>」
 * - `object:urn:shiguang:object:task:1` → 任务详情页：「追加执行说明 X」「追加日志 X」「标记完成」…
 *
 * Every write uses the shared ScopeActionContext primitives (`patchObject` /
 * `createObject`) so App.tsx remains the single writer. Unmatched commands
 * return `{ handled: false }` and fall through to the generic local fallback
 * / AI triage path.
 */
import {
  SPEC_URNS,
  TASK_PERMISSION_LABELS,
  TASK_STATE_LABELS,
  appendTaskLog,
  buildTaskLogLine,
  normalizeTaskState,
  resolveTaskStateWord,
  taskLogsOf,
  taskPermissionScopeOf,
  type ShiguangObject,
  type TaskState,
} from '@shiguang/core';
import { getObjectTitle } from '../../utils/format';
import {
  registerScopeActionHandler,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';
import { buildTaskCreatePayload, fuzzyMatchTaskTitle } from './taskUtils';
import { buildTaskCancelUpdate } from '../../utils/taskRuntime';

const TASK_URN = SPEC_URNS.TASK;
const TAIL = String.raw`[。.!！？?]*`;

/** Appends a human action to the task's execution log timeline. */
function logPatch(ctx: ScopeActionContext, obj: ShiguangObject, message: string) {
  return ctx.patchObject(obj, 'payload.logs', appendTaskLog(taskLogsOf(obj), buildTaskLogLine(message)));
}

/** Applies a status transition with derived completion timestamp + activity log. */
async function applyTaskState(
  ctx: ScopeActionContext,
  obj: ShiguangObject,
  next: TaskState
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const current = normalizeTaskState(obj.payload.status);
  if (current === next) {
    return {
      handled: true,
      message: `「${title}」已经是「${TASK_STATE_LABELS[next]}」，无需修改。`,
      updatedIds: [],
    };
  }
  await ctx.patchObject(obj, 'payload.status', next);
  if (next === 'completed') {
    await ctx.patchObject(obj, 'payload.completed_at', new Date().toISOString());
  } else if (current === 'completed') {
    await ctx.patchObject(obj, 'payload.completed_at', null);
  }
  await logPatch(ctx, obj, `人工将任务状态设为「${TASK_STATE_LABELS[next]}」`);
  return {
    handled: true,
    message: `已将「${title}」设为「${TASK_STATE_LABELS[next]}」。`,
    updatedIds: [obj.object_id],
  };
}

/** Equivalent to the existing `handleApproveTask` in App.tsx. */
async function approveTask(
  ctx: ScopeActionContext,
  obj: ShiguangObject
): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const current = normalizeTaskState(obj.payload.status);
  if (current === 'running') {
    return {
      handled: true,
      message: `「${title}」已在执行中，无需重复授权。`,
      updatedIds: [],
    };
  }
  if (current === 'completed' || current === 'failed') {
    return {
      handled: true,
      message: `「${title}」已${TASK_STATE_LABELS[current]}，无法再授权执行。`,
      updatedIds: [],
    };
  }
  const scope = taskPermissionScopeOf(obj) ?? 'exec';
  await ctx.patchObject(obj, 'payload.status', 'running');
  await logPatch(
    ctx,
    obj,
    `人工已授权执行权限（${scope} · ${TASK_PERMISSION_LABELS[scope]}），任务进入运行队列`
  );
  return {
    handled: true,
    message: `已授权「${title}」执行（${TASK_PERMISSION_LABELS[scope]}），状态更新为执行中。`,
    updatedIds: [obj.object_id],
  };
}

/** Cancels a pending/running task: status=failed + error_message=用户取消 + output_corrections. */
async function cancelTask(ctx: ScopeActionContext, obj: ShiguangObject): Promise<ScopeActionResult> {
  const title = getObjectTitle(obj);
  const current = normalizeTaskState(obj.payload.status);
  if (current === 'completed') {
    return {
      handled: true,
      message: `「${title}」已完成，无法取消。`,
      updatedIds: [],
    };
  }
  const update = buildTaskCancelUpdate(obj.payload);
  await ctx.patchObject(obj, 'payload.status', update.status);
  await ctx.patchObject(obj, 'payload.error_message', update.error_message);
  await ctx.patchObject(obj, 'payload.output_corrections', update.output_corrections);
  await ctx.patchObject(obj, 'payload.logs', update.logs);
  return {
    handled: true,
    message: `已取消任务「${title}」（用户取消）。`,
    updatedIds: [obj.object_id],
  };
}

/** Splits a task creation input into a concise title and a richer content (执行目标). */
function splitTaskTitleAndContent(content: string): { title: string; content: string } {
  const firstLine = content.split('\n')[0].trim();
  const colonMatch = /^([^：:]{1,60})[：:]\s*([\s\S]+)$/.exec(firstLine);
  if (colonMatch) {
    const title = colonMatch[1].trim();
    const contentBody = `${colonMatch[2].trim()}${content.slice(firstLine.length).trim() ? `\n${content.slice(firstLine.length).trim()}` : ''}`.trim();
    return { title: title || '未命名任务', content: contentBody || title };
  }
  const title = firstLine.slice(0, 60) || '未命名任务';
  return { title, content: content.trim() || title };
}

/**
 * 任务列表页（type scope）：
 * - 「新建任务 X」/「任务：X」→ 确定性新建（status=queued, permission_scope=local_read）
 * - 「把 <标题> 设为 running/完成/失败/待授权/排队中」→ 更新 status + 派生时间戳/日志
 * - 「授权 <标题>」/「授权执行 <标题>」→ 等价 handleApproveTask
 */
export async function handleTaskTypeCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'type' || ctx.scope.specUrn !== TASK_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 确定性新建。
  const createMatch =
    /^(?:新建|创建|添加|新增)\s*(?:一个|一条)?\s*(?:任务|task)\s*[：:，,、]?\s*([\s\S]+)$/i.exec(
      text
    ) ?? /^(?:任务|task)[：:]\s*([\s\S]+)$/i.exec(text);
  if (createMatch) {
    const content = createMatch[1].trim();
    if (!content) return { handled: false };
    const { title, content: taskContent } = splitTaskTitleAndContent(content);
    const created = await ctx.createObject(TASK_URN, buildTaskCreatePayload(title, taskContent));
    return {
      handled: true,
      message: `已新建任务「${title}」，状态：排队中。`,
      createdIds: [created.object_id],
    };
  }

  const tasks = ctx.objects.filter((o) => o.spec_urn === TASK_URN && !o.deleted_at);

  // 2. 授权 <标题> [执行] / 批准 <标题>。
  const approveMatch = new RegExp(
    `^(?:授权(?:执行)?|批准(?:执行)?|允许执行)\\s*[「『]?(.+?)[」』]?\\s*(?:执行|运行)?\\s*${TAIL}$`,
    'u'
  ).exec(text);
  if (approveMatch) {
    const obj = fuzzyMatchTaskTitle(tasks, approveMatch[1]);
    if (!obj) return { handled: false };
    return approveTask(ctx, obj);
  }

  // 2.5 取消 / 拒绝 <标题> [任务] → failed(用户取消) + output_corrections。
  const cancelMatch = new RegExp(
    `^(?:取消|拒绝|放弃)(?:执行|任务)?\\s*[「『]?(.+?)[」』]?\\s*(?:任务|执行)?\\s*${TAIL}$`,
    'u'
  ).exec(text);
  if (cancelMatch) {
    const obj = fuzzyMatchTaskTitle(tasks, cancelMatch[1]);
    if (!obj) return { handled: false };
    return cancelTask(ctx, obj);
  }

  // 3. 把 <标题> 设为 / 标记为 <状态>。
  const setStateMatch =
    /^(?:把|将)?\s*[「『]?(.+?)[」』]?\s*(?:的)?(?:任务)?(?:状态)?(?:设为|设置为|标记为|标为|改成|改为|变成|置为)\s*(.+?)\s*[。.!！？?]*$/u.exec(
      text
    );
  if (setStateMatch) {
    const next = resolveTaskStateWord(setStateMatch[2]);
    if (!next) return { handled: false };
    const obj = fuzzyMatchTaskTitle(tasks, setStateMatch[1]);
    if (!obj) return { handled: false };
    return applyTaskState(ctx, obj, next);
  }

  return { handled: false };
}

/**
 * 任务详情页（object scope）：
 * - 「追加执行说明 X」/「追加说明 X」→ 追加到 payload.summary（共享 append 字段）
 * - 「追加日志 X」/「记录日志 X」→ 追加带时间戳的一行到 payload.logs
 * - 「标记完成」/「标记失败」/「设为 running」→ 更新 status + 派生时间戳/日志
 * - 「授权」/「授权执行」→ 等价 handleApproveTask
 */
export async function handleTaskObjectCommand(
  ctx: ScopeActionContext
): Promise<ScopeActionResult | void> {
  if (ctx.scope.kind !== 'object') return { handled: false };
  const target = ctx.target;
  if (!target || target.spec_urn !== TASK_URN) return { handled: false };
  if (ctx.scope.specUrn && ctx.scope.specUrn !== TASK_URN) return { handled: false };
  const text = ctx.text.trim();
  if (!text) return { handled: false };

  // 1. 追加执行说明 / 追加日志。
  const appendLogMatch =
    /^(?:追加日志|记录日志|补一条日志|加日志|日志)[：:，,、\s]+([\s\S]+)$/u.exec(text);
  if (appendLogMatch) {
    const addition = appendLogMatch[1].trim();
    if (!addition) return { handled: false };
    await logPatch(ctx, target, addition);
    return {
      handled: true,
      message: '已追加到执行日志时间线。',
      updatedIds: [target.object_id],
    };
  }
  const appendSummaryMatch =
    /^(?:追加执行说明|追加说明|补充执行说明|补充说明|执行说明|追加备注|补充备注)[：:，,、\s]+([\s\S]+)$/u.exec(
      text
    );
  if (appendSummaryMatch) {
    const addition = appendSummaryMatch[1].trim();
    if (!addition) return { handled: false };
    const base = typeof target.payload.summary === 'string' ? target.payload.summary.trimEnd() : '';
    await ctx.patchObject(target, 'payload.summary', base ? `${base}\n\n${addition}` : addition);
    return {
      handled: true,
      message: `已追加执行说明到「${getObjectTitle(target)}」。`,
      updatedIds: [target.object_id],
    };
  }

  // 2. 授权执行。
  if (new RegExp(`^(?:把它|将它)?\\s*(?:授权(?:执行)?|批准(?:执行)?|允许执行)\\s*${TAIL}$`, 'u').test(text)) {
    return approveTask(ctx, target);
  }

  // 2.5 取消 / 拒绝授权 → failed(用户取消) + output_corrections。
  if (new RegExp(`^(?:取消(?:任务|执行)?|拒绝(?:授权)?|放弃执行)\\s*${TAIL}$`, 'u').test(text)) {
    return cancelTask(ctx, target);
  }

  // 3. 标记完成 / 标记失败 / 直接设状态。
  const bareMarkMatch = /^(?:标记(?:为|成)?|设为|置为)\s*(已完成|完成|做完|成功|失败|出错|执行中|运行中|排队中|待授权)\s*[。.!！？?]*$/u.exec(
    text
  );
  const bareSetMatch = /^(?:把它|将它)?\s*(?:的)?(?:状态)?(?:设为|设置为|标记为|标为|改成|改为|变成|置为)\s*(.+?)\s*[。.!！？?]*$/u.exec(
    text
  );
  const rawState = bareMarkMatch?.[1] ?? bareSetMatch?.[1];
  if (rawState) {
    const next = resolveTaskStateWord(rawState);
    if (next) return applyTaskState(ctx, target, next);
  }

  return { handled: false };
}

/** Registers both task handlers and returns a combined unregister function. */
export function registerTaskScopeHandlers(): () => void {
  const unregisterType = registerScopeActionHandler(`type:${TASK_URN}`, handleTaskTypeCommand);
  const unregisterObject = registerScopeActionHandler(
    `object:${TASK_URN}`,
    handleTaskObjectCommand
  );
  return () => {
    unregisterType();
    unregisterObject();
  };
}

/**
 * Module-load registration (same lifecycle as the todo handler).
 *
 * A task detail page may be rendered by `ObjectWorkspace` instead of
 * `TaskView`, so an object-scope handler registered at view mount would be
 * unregistered exactly when it is needed. The registry stores one handler per
 * key, so re-imports / HMR replace the entry instead of leaking duplicates.
 */
registerScopeActionHandler(`type:${TASK_URN}`, handleTaskTypeCommand);
registerScopeActionHandler(`object:${TASK_URN}`, handleTaskObjectCommand);

/** Named export for the handler functions (used by unit tests). */
export const taskScopeHandlers = {
  handleTaskTypeCommand,
  handleTaskObjectCommand,
  registerTaskScopeHandlers,
};
