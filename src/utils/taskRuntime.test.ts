import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  TOOLS_BY_PERMISSION,
  TASK_STATES,
  taskArtifactsOf,
  taskLogsOf,
  type ProcessingOutputRef,
} from '@shiguang/core';
import {
  TASK_BATCH_APPROVAL_THRESHOLD,
  TASK_CANCEL_CORRECTION,
  TASK_CANCEL_ERROR_MESSAGE,
  TASK_PENDING_PLAN_MAX_BYTES,
  TASK_STATE_TRANSITIONS,
  buildTaskAwaitingApprovalUpdate,
  buildTaskPendingPlan,
  readTaskPendingPlan,
  assessTaskImpact,
  buildTaskArtifacts,
  buildTaskCancelUpdate,
  buildTaskCompletionUpdate,
  buildTaskRoundUpdate,
  buildTaskRuntimeCreatePayload,
  buildTaskStartUpdate,
  buildTaskStateTransitionUpdate,
  canTransitionTaskState,
  deriveTaskTitle,
  detectLongTaskIntent,
  isToolAllowedForPermission,
  planTaskIntent,
} from './taskRuntime';
import { sanitizeAgentSteps } from '@shiguang/core';

const NOW = new Date('2026-12-25T11:20:00+08:00');
/** 日志行首的本地 HH:mm 戳（随运行机器时区，墙钟取自 NOW 本地时间）。 */
const NOW_STAMP = NOW.toTimeString().slice(0, 5);

function payload(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: '本月账单报告',
    content: '汇总本月账单生成报告',
    status: 'queued',
    permission_scope: 'local_write',
    summary: '',
    artifacts: [],
    logs: [],
    ...extra,
  };
}

test('detectLongTaskIntent: 「帮我把…整理成…」routes to the task runtime, plain requests do not', () => {
  assert.equal(detectLongTaskIntent('帮我把我和郭飞相关的日程整理成一篇笔记'), true);
  assert.equal(detectLongTaskIntent('把本月账单整理成报告'), true);
  assert.equal(detectLongTaskIntent('整理一下这周的会议纪要成笔记'), true);
  assert.equal(detectLongTaskIntent('汇总所有未付账单生成一份清单'), true);

  assert.equal(detectLongTaskIntent('明天下午3点和张三开会'), false);
  assert.equal(detectLongTaskIntent('把这个账单金额改成 168'), false);
  assert.equal(detectLongTaskIntent('帮我把这篇笔记整理一下'), false);
  assert.equal(detectLongTaskIntent('   '), false);
});

test('deriveTaskTitle trims politeness and caps the title length', () => {
  assert.equal(deriveTaskTitle('请帮我把本月账单整理成报告。'), '把本月账单整理成报告');
  assert.equal(deriveTaskTitle(''), 'AI 任务');
  const long = deriveTaskTitle('帮我把'.padEnd(10, '很') + '长的任务目标'.repeat(10));
  assert.ok(long.length <= 25, `标题应被截断，实际 ${long.length}`);
  assert.ok(long.endsWith('…'));
});

test('buildTaskRuntimeCreatePayload: queued task with content/logs and local_write scope', () => {
  const plan = planTaskIntent({ text: '帮我把郭飞相关日程整理成笔记' });
  assert.equal(plan.isLongTask, true);
  assert.equal(plan.requiresApproval, false);
  assert.equal(plan.status, 'queued');
  assert.equal(plan.permissionScope, 'local_write');
  const built = buildTaskRuntimeCreatePayload(plan, NOW);
  assert.equal(built.status, 'queued');
  assert.equal(built.permission_scope, 'local_write');
  assert.equal(built.content, '帮我把郭飞相关日程整理成笔记');
  assert.equal(built.requested_by, 'human');
  assert.equal(built.runtime, 'agent');
  const logs = taskLogsOf({ payload: built });
  assert.equal(logs.length, 1);
  assert.ok(logs[0]!.startsWith(`${NOW_STAMP} [系统] 任务已创建`), `实际: ${logs[0]}`);
  assert.equal('approval_reasons' in built, false);
});

test('planTaskIntent: network/exec requests are gated into awaiting_approval (D4 keeps them closed)', () => {
  const plan = planTaskIntent({ text: '整理本月账单成报告', permissionScope: 'network' });
  assert.equal(plan.requiresApproval, true);
  assert.equal(plan.status, 'awaiting_approval');
  // 请求的 network 权限不会被授予，任务仍落在 local_write 白名单内
  assert.equal(plan.permissionScope, 'local_write');
  assert.ok(plan.approvalReasons.some((line) => line.includes('network')));
  const built = buildTaskRuntimeCreatePayload(plan, NOW);
  assert.equal(built.status, 'awaiting_approval');
  assert.deepEqual(built.approval_reasons, plan.approvalReasons);
  assert.ok(
    taskLogsOf({ payload: built }).some((line) => line.includes('等待用户授权')),
    'awaiting_approval 应写一条等待授权日志'
  );
});

test('assessTaskImpact: batch update of ≥5 objects requires approval, <5 does not', () => {
  const below = assessTaskImpact(`帮我批量把这 4 个账单金额改成 0`, 4);
  assert.equal(below.requiresApproval, false);

  const atThreshold = assessTaskImpact(
    `帮我批量把这 ${TASK_BATCH_APPROVAL_THRESHOLD} 个账单金额改成 0`,
    TASK_BATCH_APPROVAL_THRESHOLD
  );
  assert.equal(atThreshold.requiresApproval, true);
  assert.equal(atThreshold.affectedCount, TASK_BATCH_APPROVAL_THRESHOLD);
  assert.match(atThreshold.reasons[0]!, /批量更新 5 个对象/);

  // 只有「批量/全部 + 更新动词」组合才算高影响
  assert.equal(assessTaskImpact('这 6 个账单分别是多少钱', 6).requiresApproval, false);
  // 计划里出现 ≥5 个不同目标对象同样要高影响门禁
  const steps = Array.from({ length: 5 }, (_, i) => ({
    tool: 'patch_object',
    args: { object_id: `obj_${i}`, payload: { status: 'paid' } },
  }));
  const fromSteps = assessTaskImpact('更新一下账单状态', 0, steps);
  assert.equal(fromSteps.requiresApproval, true);
  assert.match(fromSteps.reasons.join('；'), /计划将更新 5 个已有对象/);
  assert.equal(
    assessTaskImpact('更新一下账单状态', 0, steps.slice(0, 2)).requiresApproval,
    false
  );
});

test('task state machine: legal transitions only, terminal states are final (enum unchanged)', () => {
  assert.deepEqual([...TASK_STATES], ['queued', 'awaiting_approval', 'running', 'completed', 'failed']);
  assert.deepEqual([...TASK_STATE_TRANSITIONS.completed], []);
  assert.deepEqual([...TASK_STATE_TRANSITIONS.failed], []);
  assert.equal(canTransitionTaskState('queued', 'awaiting_approval'), true);
  assert.equal(canTransitionTaskState('awaiting_approval', 'running'), true);
  assert.equal(canTransitionTaskState('running', 'completed'), true);
  assert.equal(canTransitionTaskState('completed', 'failed'), false);
  assert.equal(canTransitionTaskState('running', 'running'), false);

  const queued = payload();
  assert.equal(
    buildTaskStateTransitionUpdate({ currentPayload: queued, next: 'completed', now: NOW }),
    null,
    'queued → completed 非法'
  );
  const running = payload({ status: 'running' });
  const completed = buildTaskStateTransitionUpdate({
    currentPayload: running,
    next: 'completed',
    now: NOW,
  });
  assert.equal(completed?.status, 'completed');
  assert.equal(completed?.completed_at, NOW.toISOString());
  assert.match((completed?.logs as string[]).at(-1) ?? '', /状态变更：执行中 → 已完成/);

  const failed = buildTaskStateTransitionUpdate({
    currentPayload: running,
    next: 'failed',
    errorMessage: '上游超时',
    now: NOW,
  });
  assert.equal(failed?.status, 'failed');
  assert.equal(failed?.error_message, '上游超时');
  assert.equal(failed?.completed_at, null);
});

test('buildTaskStartUpdate: queued/awaiting_approval → running with permission log; illegal start throws', () => {
  const started = buildTaskStartUpdate(payload({ status: 'awaiting_approval' }), NOW);
  assert.equal(started.status, 'running');
  const logs = started.logs as string[];
  assert.match(logs.at(-1) ?? '', /任务开始执行（权限 local_write · 本地写入）/);

  // 重复开始：只追加日志，不改状态
  const runningPayload = payload({ status: 'running' });
  const again = buildTaskStartUpdate(runningPayload, NOW);
  assert.equal('status' in again, false);
  assert.match((again.logs as string[]).at(-1) ?? '', /任务已在执行中/);

  assert.throws(() => buildTaskStartUpdate(payload({ status: 'completed' }), NOW), /非法任务状态迁移/);
});

test('buildTaskRoundUpdate: per-step logs + completed objects as artifacts', () => {
  const outputs: ProcessingOutputRef[] = [
    { object_id: 'obj_note_1', spec_urn: SPEC_URNS.NOTE, action: 'created', summary: '新建笔记「郭飞相关日程」' },
    { object_id: 'obj_todo_1', spec_urn: SPEC_URNS.TODO, action: 'created' },
    { object_id: 'obj_ev_1', spec_urn: SPEC_URNS.EVENT, action: 'updated', summary: '更新日程「聚餐」' },
  ];
  const update = buildTaskRoundUpdate(
    payload(),
    {
      round: 1,
      stepResults: [
        { step_index: 1, tool: 'search_objects', ok: true, result_summary: '检索「郭飞」命中 2 条' },
        { step_index: 2, tool: 'patch_object', ok: false, result_summary: '人工锁拦截' },
      ],
      outputs,
    },
    NOW
  );
  assert.equal(update.logs.length, 3);
  assert.ok(
    update.logs[0]!.startsWith(`${NOW_STAMP} [系统] 第1轮 step#1 search_objects 成功：检索「郭飞」命中 2 条`),
    `实际: ${update.logs[0]}`
  );
  assert.match(update.logs[1]!, /第1轮 step#2 patch_object 失败：人工锁拦截/);
  assert.match(update.logs[2]!, /第1轮执行完成：成功 1 \/ 失败 1/);
  // 只有 created 产物进 artifacts，object_id 一起记录
  assert.equal(update.artifacts.length, 2);
  assert.deepEqual(update.artifacts[0], {
    name: '新建笔记「郭飞相关日程」',
    kind: SPEC_URNS.NOTE,
    object_id: 'obj_note_1',
  });
  assert.equal(update.artifacts[1]!.object_id, 'obj_todo_1');
  // 幂等：重复 append 同一产物不会重复
  const twice = buildTaskArtifacts(update.artifacts, outputs);
  assert.equal(twice.length, 2);
  assert.equal(taskArtifactsOf({ payload: { artifacts: twice } }).length, 2);
});

test('buildTaskRoundUpdate: long step summaries are clipped in logs', () => {
  const update = buildTaskRoundUpdate(payload(), {
    round: 2,
    stepResults: [{ step_index: 3, tool: 'get_object', ok: true, result_summary: 'x'.repeat(400) }],
    outputs: [],
  });
  assert.ok(update.logs[0]!.length < 220, `日志行应被裁剪，实际 ${update.logs[0]!.length}`);
  assert.ok(update.logs[0]!.includes('…'));
});

test('buildTaskCompletionUpdate: completed writes completed_at, failed writes error_message', () => {
  const done = buildTaskCompletionUpdate(
    payload({ status: 'running' }),
    { ok: true, summary: '已整理 2 条日程到笔记', now: NOW }
  );
  assert.equal(done.status, 'completed');
  assert.equal(done.completed_at, NOW.toISOString());
  assert.equal(done.summary, '已整理 2 条日程到笔记');
  assert.match((done.logs as string[]).at(-1) ?? '', /任务完成：已整理 2 条日程到笔记/);

  const failed = buildTaskCompletionUpdate(
    payload({ status: 'running' }),
    { ok: false, errorMessage: '上游超时', now: NOW }
  );
  assert.equal(failed.status, 'failed');
  assert.equal(failed.completed_at, null);
  assert.equal(failed.error_message, '上游超时');
  assert.match((failed.logs as string[]).at(-1) ?? '', /任务失败：上游超时/);
});

test('buildTaskCancelUpdate: cancel writes failed + 用户取消 + output_corrections (no enum change)', () => {
  const update = buildTaskCancelUpdate(payload({ status: 'awaiting_approval' }), NOW);
  assert.equal(update.status, 'failed');
  assert.equal(update.error_message, TASK_CANCEL_ERROR_MESSAGE);
  assert.equal(update.error_message, '用户取消');
  assert.deepEqual(update.output_corrections, [TASK_CANCEL_CORRECTION]);
  assert.equal(update.completed_at, null);
  assert.match((update.logs as string[]).at(-1) ?? '', /用户取消授权，任务终止/);

  // 已有 corrections 时追加而不是覆盖；重复取消幂等
  const second = buildTaskCancelUpdate(
    payload({ status: 'awaiting_approval', output_corrections: ['先前的纠正'] }),
    NOW
  );
  assert.deepEqual(second.output_corrections, ['先前的纠正', TASK_CANCEL_CORRECTION]);
  const again = buildTaskCancelUpdate(payload({ output_corrections: second.output_corrections }), NOW);
  assert.deepEqual(again.output_corrections, ['先前的纠正', TASK_CANCEL_CORRECTION]);
});

test('permission_scope ↔ tool whitelist: local_read read-only, local_write read+write, network/exec closed', () => {
  // 只读档位：既有只读工具 + 4 个只读日历工具（ADR-023 / item 100）
  assert.deepEqual(
    [...TOOLS_BY_PERMISSION.local_read].sort(),
    ['answer', 'get_object', 'holiday_calendar', 'lunar_convert', 'lunar_info', 'recurrence_next', 'search_objects']
  );
  assert.equal(isToolAllowedForPermission('create_object', 'local_read'), false);
  assert.equal(isToolAllowedForPermission('create_object', 'local_write'), true);
  assert.equal(isToolAllowedForPermission('search_objects', 'local_write'), true);
  for (const scope of ['network', 'exec'] as const) {
    assert.equal(isToolAllowedForPermission('search_objects', scope), false);
    assert.equal(isToolAllowedForPermission('create_object', scope), false);
    assert.deepEqual([...TOOLS_BY_PERMISSION[scope]], []);
  }
});

test('buildTaskPendingPlan / readTaskPendingPlan round-trip with real steps', () => {
  const steps = [
    { tool: 'patch_object', args: { object_id: 'obj_1', payload: { status: 'done' } } },
    { tool: 'search_objects', args: { query: '账单' } },
  ];
  const plan = buildTaskPendingPlan(steps, '  把这 6 个对象都标记完成  ', NOW);
  assert.ok(plan);
  assert.equal(plan!.kind, 'agent');
  assert.equal(plan!.text, '把这 6 个对象都标记完成');
  assert.equal(plan!.createdAt, NOW.toISOString());
  assert.equal(plan!.steps.length, 2);

  const read = readTaskPendingPlan({ pending_plan: plan });
  assert.deepEqual(read, plan);

  // 缺失 / 形状非法 / 空计划 一律降级为 null（文案降级为「确认执行」）
  assert.equal(readTaskPendingPlan({}), null);
  assert.equal(readTaskPendingPlan({ pending_plan: null }), null);
  assert.equal(readTaskPendingPlan({ pending_plan: 'oops' }), null);
  assert.equal(readTaskPendingPlan({ pending_plan: { steps: [] } }), null);
  assert.equal(readTaskPendingPlan({ pending_plan: { steps: [{ args: {} }] } }), null);
});

test('buildTaskPendingPlan: 空计划 / 超过 64KB 时返回 null（不持久化）', () => {
  assert.equal(buildTaskPendingPlan([], '整理成报告'), null);
  assert.equal(buildTaskPendingPlan([{ tool: '   ' }], '整理成报告'), null);

  const huge = Array.from({ length: 900 }, (_, i) => ({
    tool: 'patch_object',
    args: { object_id: `obj_${i}`, payload: { notes: 'x'.repeat(100) } },
  }));
  assert.ok(JSON.stringify(huge).length > TASK_PENDING_PLAN_MAX_BYTES);
  assert.equal(buildTaskPendingPlan(huge, '整理成报告'), null);

  // 边界内（小计划）仍正常返回
  const small = [{ tool: 'patch_object', args: { object_id: 'obj_1' } }];
  assert.ok(buildTaskPendingPlan(small, '整理成报告'));
});

test('buildTaskAwaitingApprovalUpdate: status + approval_reasons + pending_plan + 等待授权日志', () => {
  const pending = buildTaskPendingPlan(
    [{ tool: 'patch_object', args: { object_id: 'obj_1' } }],
    '把这 6 个对象都标记完成',
    NOW
  );
  const update = buildTaskAwaitingApprovalUpdate(
    payload({ status: 'running' }),
    { reasons: ['批量更新 6 个对象（≥5）'], pendingPlan: pending, now: NOW }
  );
  assert.equal(update.status, 'awaiting_approval');
  assert.equal(update.completed_at, null);
  assert.deepEqual(update.approval_reasons, ['批量更新 6 个对象（≥5）']);
  assert.deepEqual(update.pending_plan, pending);
  assert.match((update.logs as string[]).at(-1) ?? '', /等待用户授权/);
});

test('buildTaskAwaitingApprovalUpdate: 无 pending_plan 时不写该字段（文案降级）', () => {
  const update = buildTaskAwaitingApprovalUpdate(
    payload({ status: 'running' }),
    { reasons: ['请求权限 exec（Agent v1 不开放）'], pendingPlan: null, now: NOW }
  );
  assert.equal(update.status, 'awaiting_approval');
  assert.equal('pending_plan' in update, false);
  assert.deepEqual(update.approval_reasons, ['请求权限 exec（Agent v1 不开放）']);
});


test('P0-1 验收：6 个对象批量标记完成 → requiresApproval 且计划可持久化可重放', () => {
  const text = '把这 6 个对象都标记完成';
  const steps = Array.from({ length: 6 }, (_, i) => ({
    tool: 'patch_object',
    args: { object_id: `obj_${i + 1}`, payload: { status: 'done' } },
  }));
  const sanitized = sanitizeAgentSteps(steps).steps;
  const plan = planTaskIntent({ text, candidateCount: 6, plannedSteps: sanitized });
  assert.equal(plan.requiresApproval, true);
  assert.equal(plan.status, 'awaiting_approval');
  assert.ok(plan.approvalReasons.length > 0);

  // pending_plan 持久化 + 读取 round-trip
  const pending = buildTaskPendingPlan(steps, text);
  assert.ok(pending);
  assert.equal(pending!.steps.length, 6);
  const created = buildTaskRuntimeCreatePayload(plan);
  const patch = buildTaskAwaitingApprovalUpdate(created, { reasons: plan.approvalReasons, pendingPlan: pending });
  assert.equal(patch.status, 'awaiting_approval');
  assert.equal(readTaskPendingPlan({ ...created, ...patch })?.steps.length, 6);

  // 批准：buildTaskStartUpdate 从 awaiting_approval → running（状态机合法）
  const started = buildTaskStartUpdate({ ...created, ...patch });
  assert.equal(started.status, 'running');
});

test('P0-1 验收：低于阈值的批量（3 个）不落 awaiting_approval', () => {
  const text = '把这 3 个对象都标记完成';
  const steps = Array.from({ length: 3 }, (_, i) => ({
    tool: 'patch_object',
    args: { object_id: `obj_${i + 1}`, payload: { status: 'done' } },
  }));
  const plan = planTaskIntent({
    text,
    candidateCount: 3,
    plannedSteps: sanitizeAgentSteps(steps).steps,
  });
  assert.equal(plan.requiresApproval, false);
  assert.equal(plan.status, 'queued');
});
