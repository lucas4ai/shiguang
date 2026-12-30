import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  type AgentStep,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import { AGENT_MAX_ROUNDS } from '@shiguang/core';
import {
  applyFetchedContentFallback,
  buildAgentSchemaDigest,
  decideAgentFetchPermission,
  detectAgentIntent,
  executeAgentLoop,
  executeAgentPlan,
  formatAgentOutcomeNotice,
  resolveAgentPermissionScopes,
  type AgentLoopRequestInput,
  type AgentPlanContext,
  type FetchedPageRecord,
} from './agentOrchestrator';
import { buildFetchPageRequestBody } from '@shiguang/core';

function makeObj(
  object_id: string,
  spec_urn: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id,
    spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devT',
    created_at: '2026-12-25T00:00:00.000Z',
    updated_at: '2026-12-25T00:00:00.000Z',
    ...extra,
  };
}

interface FakeEnv {
  objects: Map<string, ShiguangObject>;
  relations: ObjectRelation[];
  nextId: number;
  failPatchIds?: Set<string>;
}

function makeCtx(env: FakeEnv, overrides: Partial<AgentPlanContext> = {}): AgentPlanContext {
  const now = () => '2026-12-25T12:00:00.000Z';
  return {
    allowedIds: new Set(),
    allowedSpecUrns: [SPEC_URNS.EVENT, SPEC_URNS.NOTE, SPEC_URNS.CONTACT, SPEC_URNS.TASK, SPEC_URNS.TODO],
    listObjects: async () => Array.from(env.objects.values()),
    getObject: async (id) => env.objects.get(id) ?? null,
    createObject: async ({ specUrn, payload, tags }) => {
      const id = `obj_new_${env.nextId++}`;
      const created = makeObj(id, specUrn, { ...payload }, { tags });
      env.objects.set(id, created);
      return created;
    },
    patchObject: async ({ target, payload, tags }) => {
      if (env.failPatchIds?.has(target.object_id)) throw new Error('simulated write failure');
      const nextPayload = { ...target.payload };
      for (const [key, value] of Object.entries(payload)) {
        if (value === null) delete nextPayload[key];
        else nextPayload[key] = value;
      }
      const updated: ShiguangObject = {
        ...target,
        payload: nextPayload,
        tags: Array.from(new Set([...(target.tags ?? []), ...tags])),
        updated_at: now(),
      };
      env.objects.set(updated.object_id, updated);
      return { object: updated, changed: true };
    },
    createTask: async ({ content, title, tags, permissionScope }) => {
      const id = `obj_task_${env.nextId++}`;
      const created = makeObj(
        id,
        SPEC_URNS.TASK,
        {
          title: title ?? content.slice(0, 12),
          content,
          status: 'queued',
          permission_scope: permissionScope ?? 'local_read',
        },
        { tags }
      );
      env.objects.set(id, created);
      return created;
    },
    putRelation: async ({ srcId, dstId, kind }) => {
      env.relations.push({
        src_id: srcId,
        dst_id: dstId,
        kind,
        actor_kind: 'ai',
        created_at: now(),
      });
    },
    ...overrides,
  };
}

function eventPlan(): AgentStep[] {
  return [
    {
      tool: 'create_object',
      args: {
        spec_urn: SPEC_URNS.EVENT,
        tags: ['会议'],
        temp_id: 'ev1',
        payload: { title: '和张三开会', start_at: '2026-12-26T15:00:00+08:00', status: 'scheduled' },
      },
    },
    {
      tool: 'set_relation',
      args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_zhangsan' }, kind: 'attendee' },
    },
    {
      tool: 'set_relation',
      args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_minutes' }, kind: 'references' },
    },
  ];
}

test('executeAgentPlan: create_object temp_id + attendee + references in one plan', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set(
    'obj_zhangsan',
    makeObj('obj_zhangsan', SPEC_URNS.CONTACT, { title: '张三', status: 'active' })
  );
  env.objects.set(
    'obj_minutes',
    makeObj('obj_minutes', SPEC_URNS.NOTE, { title: '周会纪要', content: '上次周会纪要', status: 'draft' })
  );
  const ctx = makeCtx(env, { allowedIds: new Set(['obj_zhangsan', 'obj_minutes']) });
  const plan = await executeAgentPlan({ steps: eventPlan(), answer: '已安排', ctx });

  assert.equal(plan.corrections.length, 0);
  assert.equal(plan.outputs.length, 1);
  assert.equal(plan.outputs[0].action, 'created');
  assert.equal(plan.outputs[0].summary, '新建日程「和张三开会」');
  assert.equal(plan.createdIds.length, 1);
  assert.equal(plan.relationNotes.length, 2);
  assert.ok(plan.relationNotes.includes('关联参与人：张三'));
  assert.ok(plan.relationNotes.includes('关联引用「周会纪要」'));
  assert.deepEqual(
    env.relations.map((r) => `${r.kind}:${r.src_id}->${r.dst_id}`).sort(),
    [`attendee:obj_new_1->obj_zhangsan`, `references:obj_new_1->obj_minutes`].sort()
  );
  assert.match(formatAgentOutcomeNotice(plan), /新建 1 条（新建日程「和张三开会」）.*关联 2 条/);
});

test('executeAgentPlan: hallucinated object_id is dropped with correction and safe steps continue', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set(
    'obj_zhangsan',
    makeObj('obj_zhangsan', SPEC_URNS.CONTACT, { title: '张三', status: 'active' })
  );
  const ctx = makeCtx(env, { allowedIds: new Set(['obj_zhangsan']) });
  const steps: AgentStep[] = [
    {
      tool: 'create_object',
      args: { spec_urn: SPEC_URNS.EVENT, temp_id: 'ev1', payload: { title: '和神秘人开会', start_at: '2026-12-26T15:00:00+08:00' } },
    },
    // 编造的 object_id：不在候选/本轮检索里
    { tool: 'set_relation', args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_fake_999' }, kind: 'related_to' } },
    // 合法步骤仍应执行
    { tool: 'set_relation', args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_zhangsan' }, kind: 'attendee' } },
  ];
  const plan = await executeAgentPlan({ steps, ctx });
  assert.equal(plan.outputs.length, 1);
  assert.equal(plan.relationNotes.length, 1);
  assert.equal(env.relations.length, 1);
  assert.equal(env.relations[0].dst_id, 'obj_zhangsan');
  assert.ok(plan.corrections.some((line) => line.includes('obj_fake_999') && line.includes('编造')));
  assert.equal(plan.skippedSteps, 1);
});

test('executeAgentPlan: attendee is only allowed event -> contact', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '纪要', content: 'x' }));
  env.objects.set('obj_contact', makeObj('obj_contact', SPEC_URNS.CONTACT, { title: '张三' }));
  const ctx = makeCtx(env, { allowedIds: new Set(['obj_note', 'obj_contact']) });
  const steps: AgentStep[] = [
    // note -> contact 的 attendee 越界
    { tool: 'set_relation', args: { src: { object_id: 'obj_note' }, dst: { object_id: 'obj_contact' }, kind: 'attendee' } },
    // 合法的 references 仍执行
    { tool: 'set_relation', args: { src: { object_id: 'obj_note' }, dst: { object_id: 'obj_contact' }, kind: 'references' } },
  ];
  const plan = await executeAgentPlan({ steps, ctx });
  assert.equal(env.relations.length, 1);
  assert.equal(env.relations[0].kind, 'references');
  assert.ok(plan.corrections.some((line) => line.includes('attendee') && line.includes('event')));
});

test('executeAgentPlan: tool whitelist rejects destructive tools and caps at 5 steps', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_a', makeObj('obj_a', SPEC_URNS.NOTE, { title: 'A', content: 'a' }));
  const ctx = makeCtx(env, { allowedIds: new Set(['obj_a']) });
  const steps = [
    { tool: 'merge_objects', args: { source_ids: ['obj_a'], target_id: 'obj_a' } },
    { tool: 'delete_object', args: { object_id: 'obj_a' } },
    ...Array.from({ length: 6 }, () => ({ tool: 'patch_object', args: { object_id: 'obj_a', payload: { status: 'done' } } })),
  ] as unknown as AgentStep[];
  const plan = await executeAgentPlan({ steps, ctx });
  assert.equal(plan.outputs.length, 5);
  assert.equal(plan.outputs.every((o) => o.action === 'updated'), true);
  assert.ok(plan.corrections.some((line) => line.includes('merge_objects')));
  assert.ok(plan.corrections.some((line) => line.includes('delete_object')));
  assert.ok(plan.corrections.some((line) => line.includes('超出步数上限') || line.includes('超过上限')));
});

test('executeAgentPlan: temp_id must resolve before use, and failed write does not abort later steps', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1, failPatchIds: new Set(['obj_todo']) };
  env.objects.set('obj_todo', makeObj('obj_todo', SPEC_URNS.TODO, { title: '写周报', status: 'open' }));
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '周报模板', content: 'x' }));
  const ctx = makeCtx(env, { allowedIds: new Set(['obj_todo', 'obj_note']), allowedSpecUrns: [SPEC_URNS.TODO, SPEC_URNS.NOTE, SPEC_URNS.TASK] });
  const steps: AgentStep[] = [
    // temp_id 尚未创建：丢弃
    { tool: 'set_relation', args: { src: { temp_id: 'ghost' }, dst: { object_id: 'obj_note' }, kind: 'references' } },
    // 写入抛错：记 correction 并继续
    { tool: 'patch_object', args: { object_id: 'obj_todo', payload: { status: 'done' } } },
    // 后续安全步骤
    { tool: 'set_reminder', args: { object_id: 'obj_note', reminder_at: '2026-12-26T09:00:00+08:00' } },
    { tool: 'create_task', args: { content: '整理本周周报', tags: ['周报'] } },
  ];
  const plan = await executeAgentPlan({ steps, ctx });
  assert.ok(plan.corrections.some((line) => line.includes('temp_id=ghost')));
  assert.ok(plan.corrections.some((line) => line.includes('执行失败') && line.includes('simulated write failure')));
  assert.equal(plan.outputs.length, 2);
  assert.equal(plan.outputs[0].action, 'updated');
  assert.equal(plan.outputs[0].summary, '设置笔记「周报模板」提醒');
  assert.equal(env.objects.get('obj_note')?.payload.reminder_at, '2026-12-26T09:00:00+08:00');
  assert.equal(plan.outputs[1].summary, '新建任务「整理本周周报」');
  assert.equal(env.objects.get(plan.createdIds[0])?.payload.status, 'queued');
});

test('executeAgentPlan: scope-locked allowedSpecUrns blocks out-of-scope creates, search adds found ids', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note_hit', makeObj('obj_note_hit', SPEC_URNS.NOTE, { title: '会议纪要', content: '上次会议纪要' }));
  env.objects.set('obj_note2', makeObj('obj_note2', SPEC_URNS.NOTE, { title: '另一条笔记', content: 'y' }));
  const ctx = makeCtx(env, { allowedIds: new Set(), allowedSpecUrns: [SPEC_URNS.NOTE] });
  const steps: AgentStep[] = [
    { tool: 'search_objects', args: { query: '会议纪要', spec_urn: SPEC_URNS.NOTE } },
    // 检索命中后允许引用
    { tool: 'set_relation', args: { src: { object_id: 'obj_note_hit' }, dst: { object_id: 'obj_note2' }, kind: 'related_to' } },
    // 作用域外的新建被拒
    { tool: 'create_object', args: { spec_urn: SPEC_URNS.EVENT, payload: { title: '开会', start_at: '2026-12-26T15:00:00+08:00' } } },
    // 未检索命中的候选外 id 仍被拒
    { tool: 'set_relation', args: { src: { object_id: 'obj_note_hit' }, dst: { object_id: 'obj_note2' }, kind: 'related_to' } },
  ];
  // 注：obj_note2 不在 allowedIds 且检索未命中（title/content 不含「会议纪要」）→ 被拒
  const plan = await executeAgentPlan({ steps, ctx });
  assert.equal(env.relations.length, 0);
  assert.ok(plan.corrections.some((line) => line.includes('超出当前作用域')));
  assert.ok(plan.corrections.some((line) => line.includes('obj_note2')));
  // 检索命中本身记 affected
  assert.ok(plan.affectedIds.includes('obj_note_hit'));
  assert.ok(!plan.affectedIds.includes('obj_note2'));
});

test('detectAgentIntent: compound multi-object inputs route to the agent, simple ones stay on triage', () => {
  const candidates = [
    { object_id: 'obj_zhangsan', title: '张三', spec_urn: SPEC_URNS.CONTACT },
    { object_id: 'obj_minutes', title: '周会纪要 12/19', spec_urn: SPEC_URNS.NOTE },
  ];
  assert.equal(
    detectAgentIntent('明天下午3点和张三开会，顺便把上次的会议纪要关联上', candidates),
    true
  );
  assert.equal(detectAgentIntent('把上次的会议纪要关联到明天的日程上', candidates), true);
  assert.equal(detectAgentIntent('帮我整理本月账单成报告', []), true);

  assert.equal(detectAgentIntent('明天下午3点和张三开会', candidates), false);
  assert.equal(detectAgentIntent('把这个账单金额改成 168', candidates), false);
  assert.equal(detectAgentIntent('晚上我要跟郭飞聚餐，请提醒我', candidates), false);
  assert.equal(detectAgentIntent('提醒我明天上午十点写周报', candidates), false);
  assert.equal(detectAgentIntent('   ', candidates), false);
});

test('detectAgentIntent: note/media clue words cover 草稿 / 清单 / 图片 / 语音 / 附件', () => {
  // note + event：纪要类草稿与日程混说 → 多对象 agent 路径。
  assert.equal(detectAgentIntent('把明天的日程顺便写进会议纪要草稿', []), true);
  // note + todo：清单 + 提醒 → 多对象。
  assert.equal(detectAgentIntent('帮我整理采购清单同时提醒我下单', []), true);
  // media + note：截图 + 笔记 → 多对象。
  assert.equal(detectAgentIntent('把这张截图的文字整理成笔记', []), true);
  // 只有 media 单一类型线索（语音 / 附件）仍留在 triage。
  assert.equal(detectAgentIntent('帮我整理这份语音附件', []), false);
});

test('buildAgentSchemaDigest marks required fields and formatAgentOutcomeNotice handles answers', async () => {
  const digest = buildAgentSchemaDigest([SPEC_URNS.EVENT, SPEC_URNS.NOTE]);
  assert.match(digest, /urn:shiguang:object:event:1（日程；\* 为必填）: title\*, content, status, priority, start_at\*/);
  assert.match(digest, /urn:shiguang:object:note:1/);

  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const ctx = makeCtx(env);
  const plan = await executeAgentPlan({ steps: [{ tool: 'answer', args: { text: '你好' } }], answer: '好的', ctx });
  assert.equal(plan.answer?.text, '好的\n你好');
  assert.equal(formatAgentOutcomeNotice(plan), '好的\n你好');
});

// ---------------------------------------------------------------------------
// A2 observation loop
// ---------------------------------------------------------------------------

function makeLoopCtx(env: FakeEnv, overrides: Partial<AgentPlanContext> = {}): AgentPlanContext {
  return makeCtx(env, overrides);
}

test('executeAgentLoop: round 1 executes, round 2 replans with observations and stops on done', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_zhangsan', makeObj('obj_zhangsan', SPEC_URNS.CONTACT, { title: '张三' }));
  const requests: AgentLoopRequestInput[] = [];
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_zhangsan']) }),
    requestPlan: async (req) => {
      requests.push({ ...req, observations: req.observations.map((o) => ({ ...o })) });
      if (req.round === 1) {
        return {
          steps: [
            {
              tool: 'create_object',
              args: {
                spec_urn: SPEC_URNS.EVENT,
                temp_id: 'ev1',
                payload: { title: '和张三开会', start_at: '2026-12-26T15:00:00+08:00' },
              },
            },
          ],
          answer: '先建日程',
        };
      }
      return {
        steps: [
          { tool: 'set_relation', args: { src: { temp_id: 'ev1' }, dst: { object_id: 'obj_zhangsan' }, kind: 'attendee' } },
        ],
        answer: '已关联参与人',
        done: true,
      };
    },
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[0]!.round, 1);
  assert.equal(requests[0]!.observations.length, 0);
  assert.equal(requests[0]!.remainingSteps, 5);
  // 第 2 轮带上第 1 轮 observation，且预算已扣减
  assert.equal(requests[1]!.round, 2);
  assert.equal(requests[1]!.observations.length, 1);
  assert.deepEqual(
    {
      step_index: requests[1]!.observations[0]!.step_index,
      tool: requests[1]!.observations[0]!.tool,
      ok: requests[1]!.observations[0]!.ok,
    },
    { step_index: 1, tool: 'create_object', ok: true }
  );
  assert.match(requests[1]!.observations[0]!.result_summary, /新建日程「和张三开会」/);
  assert.equal(requests[1]!.remainingSteps, 4);

  assert.equal(outcome.stopReason, 'done');
  assert.equal(outcome.roundsRequested, 2);
  assert.equal(outcome.outputs.length, 1);
  assert.equal(outcome.relationNotes.length, 1);
  assert.equal(env.relations.length, 1);
  // 第 2 轮的 temp_id 引用仍解析到第 1 轮创建的日程
  assert.equal(env.relations[0]!.src_id, outcome.createdIds[0]);
  assert.match(outcome.answer?.text ?? '', /先建日程/);
  assert.match(outcome.answer?.text ?? '', /已关联参与人/);
  assert.equal(outcome.roundRecords.length, 2);
  assert.deepEqual(
    outcome.observations.map((o) => o.step_index),
    [1, 2]
  );
});

test('executeAgentLoop: empty steps end the loop without a second request', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  let calls = 0;
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env),
    requestPlan: async () => {
      calls += 1;
      return { steps: [], answer: '没有相关日程', done: false };
    },
  });
  assert.equal(calls, 1);
  assert.equal(outcome.stopReason, 'empty');
  assert.equal(outcome.outputs.length, 0);
  assert.equal(outcome.answer?.text, '没有相关日程');
  assert.equal(outcome.unavailable, false);
});

test('executeAgentLoop: total step budget is 5 across rounds (D5)', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '笔记', content: 'x' }));
  let calls = 0;
  const seenBudgets: number[] = [];
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_note']) }),
    requestPlan: async (req) => {
      calls += 1;
      seenBudgets.push(req.remainingSteps);
      const steps = Array.from({ length: req.remainingSteps }, (_, i) => ({
        tool: 'patch_object',
        args: { object_id: 'obj_note', payload: { content: `r${req.round}-${i}` } },
      }));
      return { steps, answer: '', done: false };
    },
  });
  assert.equal(calls, 1, '首轮耗尽 5 步预算后不再请求下一轮');
  assert.deepEqual(seenBudgets, [5]);
  assert.equal(outcome.outputs.length, 5);
  assert.equal(outcome.stopReason, 'step_limit');
});

test('executeAgentLoop: round cap is 3 rounds even when steps remain', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '笔记', content: 'x' }));
  let calls = 0;
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_note']) }),
    requestPlan: async (req) => {
      calls += 1;
      return {
        steps: [{ tool: 'patch_object', args: { object_id: 'obj_note', payload: { content: `round-${req.round}` } } }],
        answer: '',
        done: false,
      };
    },
  });
  assert.equal(calls, AGENT_MAX_ROUNDS);
  assert.equal(outcome.stopReason, 'round_limit');
  assert.equal(outcome.roundsRequested, AGENT_MAX_ROUNDS);
  assert.equal(outcome.outputs.length, AGENT_MAX_ROUNDS);
});

test('executeAgentLoop: duplicate calls from earlier rounds are skipped with a correction', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '笔记', content: 'x' }));
  let calls = 0;
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_note']) }),
    requestPlan: async () => {
      calls += 1;
      return {
        steps: [{ tool: 'set_relation', args: { src: { object_id: 'obj_note' }, dst: { object_id: 'obj_note2' }, kind: 'related_to' } }],
        answer: '',
        done: false,
      };
    },
  });
  assert.equal(calls, 1);
  assert.equal(outcome.stopReason, 'failed');
  assert.ok(outcome.corrections.some((line) => line.includes('obj_note2')));
  assert.equal(env.relations.length, 0);
});

test('executeAgentLoop: no usable plan marks the loop unavailable (triage fallback)', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env),
    requestPlan: async () => null,
  });
  assert.equal(outcome.unavailable, true);
  assert.equal(outcome.stopReason, 'empty');
  // 一次请求尝试被记录，但没有可用计划 → 调用方回退 /api/ai/triage
  assert.equal(outcome.roundsRequested, 1);
  assert.equal(outcome.roundRecords.length, 0);
});

test('executeAgentLoop: title-only steps are dropped by the sanitizer and reported as failed', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env),
    requestPlan: async () => ({
      steps: [{ tool: 'merge_objects', args: { source_ids: ['a'], target_id: 'b' } }],
      answer: '',
    }),
  });
  assert.equal(outcome.stopReason, 'failed');
  assert.ok(outcome.corrections.some((line) => line.includes('merge_objects')));
  assert.equal(outcome.outputs.length, 0);
});

test('executeAgentLoop: permissionScope blocks write tools for local_read tasks (awaiting_approval guard)', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '笔记', content: 'x' }));
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_note']), permissionScope: 'local_read' }),
    requestPlan: async () => ({
      steps: [
        { tool: 'search_objects', args: { query: '笔记' } },
        { tool: 'patch_object', args: { object_id: 'obj_note', payload: { content: 'y' } } },
      ],
      answer: '',
      done: true,
    }),
  });
  assert.equal(outcome.outputs.length, 0);
  assert.ok(outcome.corrections.some((line) => line.includes('超出任务权限范围 local_read')));
  assert.deepEqual(
    outcome.observations.map((o) => ({ tool: o.tool, ok: o.ok })),
    [
      { tool: 'search_objects', ok: true },
      { tool: 'patch_object', ok: false },
    ]
  );
  // network/exec 完全不开放：任何工具都被拒
  const closed = await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_note']), permissionScope: 'exec' }),
    requestPlan: async () => ({ steps: [{ tool: 'search_objects', args: { query: '笔记' } }], answer: '' }),
  });
  assert.equal(closed.outputs.length, 0);
  assert.ok(closed.corrections.some((line) => line.includes('超出任务权限范围 exec')));
});

test('executeAgentLoop: per-round timeout and request failure stop the loop without throwing', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const timedOut = await executeAgentLoop({
    ctx: makeLoopCtx(env),
    planTimeoutMs: 5,
    requestPlan: () => new Promise(() => undefined),
  });
  assert.equal(timedOut.stopReason, 'timeout');
  assert.ok(timedOut.corrections.some((line) => line.includes('超时')));

  const fails = await executeAgentLoop({
    ctx: makeLoopCtx(env),
    requestPlan: async () => {
      throw new Error('boom');
    },
  });
  assert.equal(fails.stopReason, 'request_failed');
  assert.ok(fails.corrections.some((line) => line.includes('boom')));
});

test('executeAgentLoop: onPlanExecuted receives every round (task logs hook)', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set('obj_note', makeObj('obj_note', SPEC_URNS.NOTE, { title: '笔记', content: 'x' }));
  const rounds: number[] = [];
  await executeAgentLoop({
    ctx: makeLoopCtx(env, { allowedIds: new Set(['obj_note']) }),
    requestPlan: async (req) =>
      req.round === 1
        ? { steps: [{ tool: 'patch_object', args: { object_id: 'obj_note', payload: { content: 'a' } } }], answer: '' }
        : { steps: [], answer: '完成', done: true },
    onPlanExecuted: (record) => {
      rounds.push(record.round);
    },
  });
  assert.deepEqual(rounds, [1]);
});

test('executeAgentLoop: a slow planning round is allowed past 20s but bounded by the 90s budget', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  let clock = 0;
  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env),
    // 真实端点一轮规划可达 70s+：不应被 20s 的「每步」上限砍掉
    stepTimeoutMs: 20,
    totalTimeoutMs: 90_000,
    now: () => clock,
    requestPlan: async () => {
      clock += 70_000;
      return { steps: [], answer: '信息不足', done: true };
    },
  });
  assert.equal(outcome.roundsRequested, 1);
  assert.equal(outcome.stopReason, 'done');
  assert.equal(outcome.answer?.text, '信息不足');
});

test('executeAgentPlan: a hung write primitive times out into a correction instead of stalling', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const ctx = makeCtx(env, {
    createObject: () => new Promise<ShiguangObject>(() => undefined),
  });
  const plan = await executeAgentPlan({
    steps: [
      { tool: 'create_object', args: { spec_urn: SPEC_URNS.NOTE, payload: { title: '卡住' } } },
      { tool: 'answer', args: { text: '仍继续' } },
    ],
    ctx,
    stepTimeoutMs: 10,
  });
  assert.ok(plan.corrections.some((line) => line.includes('执行超时')));
  assert.equal(plan.stepResults[0]!.ok, false);
  assert.equal(plan.stepResults[1]!.ok, true);
  assert.equal(plan.answer?.text, '仍继续');
});

// ---------------------------------------------------------------------------
// ADR-013：受控联网抓取（fetch_page）在 Orchestrator 里的执行与门禁
// ---------------------------------------------------------------------------

const FETCH_SOURCE = '帮我把这篇 https://example.com/blog/agent-loop 抓下来整理成笔记';

function fetchedOk(url: string) {
  return {
    ok: true as const,
    url,
    final_url: url,
    title: 'Agent Loop',
    site_name: 'example.com',
    content_markdown: '# Agent Loop\n\n' + '正文'.repeat(400),
    content_chars: 800,
    fetched_at: '2026-01-01T00:00:00.000Z',
  };
}

test('executeAgentPlan: fetch_page 结果摘要 ≤600 字并写进 stepResults（下一轮规划可见）', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const seenUrls: string[] = [];
  const outcome = await executeAgentPlan({
    steps: [{ tool: 'fetch_page', args: { url: 'https://example.com/blog/agent-loop', purpose: '写笔记' } }],
    ctx: makeCtx(env, {
      permissionScopes: ['local_write', 'network_read'],
      networkSourceText: FETCH_SOURCE,
      fetchPage: async (url) => {
        seenUrls.push(url);
        return fetchedOk(url);
      },
    }),
  });
  assert.deepEqual(seenUrls, ['https://example.com/blog/agent-loop']);
  assert.equal(outcome.executedSteps, 1);
  const summary = outcome.stepResults[0]!.result_summary;
  assert.equal(outcome.stepResults[0]!.ok, true);
  assert.ok(summary.length <= 600, `摘要应 ≤600 字，实际 ${summary.length}`);
  // 来源 URL 在前（模型必须能在一轮之后标注来源）
  assert.ok(summary.startsWith('来源：https://example.com/blog/agent-loop'));
  assert.ok(summary.includes('Agent Loop'));
  assert.ok(summary.includes('正文：'));
});

test('executeAgentPlan: fetch_page 被拒的三种情况（未授权 / URL 不在原文 / 抓取失败）', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };

  // 1) 没有注入 fetchPage（本地数据路径 / 长任务）→ 跳过且不联网
  const local = await executeAgentPlan({
    steps: [{ tool: 'fetch_page', args: { url: 'https://example.com/blog/agent-loop' } }],
    ctx: makeCtx(env, { permissionScopes: ['local_write', 'network_read'], networkSourceText: FETCH_SOURCE }),
  });
  assert.equal(local.executedSteps, 0);
  assert.ok(local.corrections.some((line) => line.includes('未授予受控联网权限')));
  assert.equal(local.stepResults[0]!.ok, false);

  // 2) 模型编造 URL（不在用户原文）→ 本地就拒绝，fetchPage 根本不被调用
  let calls = 0;
  const fabricated = await executeAgentPlan({
    steps: [{ tool: 'fetch_page', args: { url: 'https://evil.example.org/x' } }],
    ctx: makeCtx(env, {
      permissionScopes: ['local_write', 'network_read'],
      networkSourceText: FETCH_SOURCE,
      fetchPage: async (url) => {
        calls += 1;
        return fetchedOk(url);
      },
    }),
  });
  assert.equal(calls, 0);
  assert.equal(fabricated.executedSteps, 0);
  assert.ok(fabricated.corrections.some((line) => line.includes('不在用户原文里')));

  // 3) 抓取业务失败 → correction 里带 reason / message，不产生对象
  const failed = await executeAgentPlan({
    steps: [{ tool: 'fetch_page', args: { url: 'https://example.com/blog/agent-loop' } }],
    ctx: makeCtx(env, {
      permissionScopes: ['local_write', 'network_read'],
      networkSourceText: FETCH_SOURCE,
      fetchPage: async () => ({
        ok: false as const,
        url: 'https://example.com/blog/agent-loop',
        reason: 'timeout',
        message: '抓取超时（15 秒）。',
      }),
    }),
  });
  assert.equal(failed.executedSteps, 0);
  assert.ok(failed.corrections.some((line) => line.includes('timeout')));
  assert.equal(env.objects.size, 0);
});

test('executeAgentPlan: 权限档位边界——local_write / network / exec 都不放行 fetch_page', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const step = { tool: 'fetch_page', args: { url: 'https://example.com/blog/agent-loop' } };
  for (const scopes of [['local_write'], ['local_read'], ['network'], ['exec']] as const) {
    const outcome = await executeAgentPlan({
      steps: [step],
      ctx: makeCtx(env, {
        permissionScopes: [...scopes],
        networkSourceText: FETCH_SOURCE,
        fetchPage: async (url) => fetchedOk(url),
      }),
    });
    assert.equal(outcome.executedSteps, 0, `${scopes.join('+')} 不应执行 fetch_page`);
    assert.ok(
      outcome.corrections.some((line) => line.includes('超出任务权限范围')),
      `${scopes.join('+')} 应给出权限 correction`
    );
  }
  // network_read 单独也放行（只读 + fetch_page）
  const granted = await executeAgentPlan({
    steps: [step],
    ctx: makeCtx(env, {
      permissionScopes: ['network_read'],
      networkSourceText: FETCH_SOURCE,
      fetchPage: async (url) => fetchedOk(url),
    }),
  });
  assert.equal(granted.executedSteps, 1);
});

test('executeAgentLoop: 跨轮抓取结果可回填 create_object(note) 正文，且请求体不带本地对象内容', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const sourceText = FETCH_SOURCE;
  // 模拟 App 注入的 fetchPage：断言出站请求体只有 url + expected_text
  const outboundBodies: unknown[] = [];
  const fetchPage = async (url: string) => {
    const body = buildFetchPageRequestBody(url, sourceText);
    outboundBodies.push(body);
    return fetchedOk(url);
  };

  const outcome = await executeAgentLoop({
    ctx: makeLoopCtx(env, {
      permissionScopes: ['local_write', 'network_read'],
      networkSourceText: sourceText,
      fetchPage,
    }),
    requestPlan: async (req) => {
      if (req.round === 1) {
        return {
          steps: [{ tool: 'fetch_page', args: { url: 'https://example.com/blog/agent-loop' } }],
          done: false,
        };
      }
      // 第二轮：观测到摘要后写笔记（content 留空 → 由抓取原文回填）
      return {
        steps: [
          {
            tool: 'create_object',
            args: {
              spec_urn: SPEC_URNS.NOTE,
              payload: { title: 'Agent Loop 笔记', content: '' },
            },
          },
        ],
        done: true,
      };
    },
  });

  assert.equal(outcome.createdIds.length, 1);
  const note = env.objects.get(outcome.createdIds[0]!)!;
  const content = String(note.payload.content);
  assert.ok(content.includes('# Agent Loop'), `笔记正文应回填抓取原文，实际 ${content.slice(0, 80)}`);
  assert.ok(content.includes('来源：https://example.com/blog/agent-loop'));
  // 出站门禁：请求体只有 url + expected_text，绝不带本地对象字段
  assert.equal(outboundBodies.length, 1);
  assert.deepEqual(Object.keys(outboundBodies[0] as object).sort(), ['expected_text', 'url']);
  const serialized = JSON.stringify(outboundBodies[0]);
  assert.equal(serialized.includes('Agent Loop 笔记'), false);
  assert.equal(serialized.includes(note.object_id), false);
});

test('applyFetchedContentFallback only fills empty content and matches clip by source_url', () => {
  const pages = new Map<string, FetchedPageRecord>([
    [
      'https://example.com/blog/agent-loop',
      {
        url: 'https://example.com/blog/agent-loop',
        finalUrl: 'https://example.com/blog/agent-loop',
        title: 'Agent Loop',
        siteName: 'example.com',
        contentMarkdown: '真实正文',
        fetchedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  ]);
  // note：content 为空 → 回填 + 来源
  const note = applyFetchedContentFallback(SPEC_URNS.NOTE, { title: 't', content: '' }, pages);
  assert.match(String(note.content), /真实正文/);
  assert.match(String(note.content), /来源：https:\/\/example\.com\/blog\/agent-loop/);
  // note：模型自己写了正文 → 不覆盖
  const kept = applyFetchedContentFallback(SPEC_URNS.NOTE, { title: 't', content: '模型写的' }, pages);
  assert.equal(kept.content, '模型写的');
  // clip：按 source_url 命中才回填
  const clip = applyFetchedContentFallback(
    SPEC_URNS.CLIP,
    { title: 't', source_url: 'https://example.com/blog/agent-loop', content: null },
    pages
  );
  assert.match(String(clip.content), /真实正文/);
  const otherClip = applyFetchedContentFallback(
    SPEC_URNS.CLIP,
    { title: 't', source_url: 'https://other.example/x', content: '' },
    pages
  );
  assert.equal(otherClip.content, '');
  // 非 note / clip 类型不注入
  const todo = applyFetchedContentFallback(SPEC_URNS.TODO, { title: 't' }, pages);
  assert.equal('content' in todo, false);
});

test('decideAgentFetchPermission / resolveAgentPermissionScopes gate network_read to the URL conversation path', () => {
  const granted = decideAgentFetchPermission(FETCH_SOURCE);
  assert.equal(granted.allowed, true);
  assert.equal(granted.url, 'https://example.com/blog/agent-loop');
  // 本地处理：无 URL → 不授予
  assert.equal(decideAgentFetchPermission('帮我把这些本地笔记整理成报告').allowed, false);
  // 长任务运行时不授予
  assert.equal(decideAgentFetchPermission(FETCH_SOURCE, { longTask: true }).allowed, false);
  // ADR-016：本地文件 / 文档正文与 fetch_page 不可同时出现
  assert.equal(decideAgentFetchPermission(FETCH_SOURCE, { hasAttachments: true }).allowed, false);
  assert.equal(decideAgentFetchPermission(FETCH_SOURCE, { hasAttachments: true }).reason, 'has_attachments');
  // 权限档位并集
  assert.deepEqual(resolveAgentPermissionScopes({ text: FETCH_SOURCE }).sort(), [
    'local_write',
    'network_read',
  ]);
  assert.deepEqual(
    resolveAgentPermissionScopes({ text: FETCH_SOURCE, hasAttachments: true }),
    ['local_write']
  );
  assert.deepEqual(resolveAgentPermissionScopes({ text: '整理本地笔记' }), ['local_write']);
  assert.deepEqual(
    resolveAgentPermissionScopes({ text: FETCH_SOURCE, longTask: true }),
    ['local_write']
  );
});

test('answer contract (ADR-011): executeAgentPlan keeps { text, citations } and merges multi-round answers', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  env.objects.set(
    'obj_zhangsan',
    makeObj('obj_zhangsan', SPEC_URNS.CONTACT, { title: '张三', status: 'active' })
  );
  env.objects.set(
    'obj_note',
    makeObj('obj_note', SPEC_URNS.NOTE, { title: '周会纪要', content: '…', status: 'draft' })
  );
  const citation = {
    object_id: 'obj_zhangsan',
    spec_urn: SPEC_URNS.CONTACT,
    title: '张三',
    fields: ['title'],
  };
  const noteCitation = {
    object_id: 'obj_note',
    spec_urn: SPEC_URNS.NOTE,
    title: '周会纪要',
    fields: ['content'],
  };

  const plan = await executeAgentPlan({
    steps: [{ tool: 'answer', args: { text: '补充说明' } }],
    answer: { text: '张三的联系人信息。', citations: [citation] },
    ctx: makeCtx(env, { allowedIds: new Set(['obj_zhangsan', 'obj_note']) }),
  });
  assert.equal(plan.answer?.text, '张三的联系人信息。\n补充说明');
  assert.deepEqual(plan.answer?.citations, [citation]);

  const loop = await executeAgentLoop({
    requestPlan: async ({ round }) => {
      if (round === 1) {
        return {
          steps: [{ tool: 'get_object', args: { object_id: 'obj_zhangsan' } }],
          answer: { text: '第一轮回答', citations: [citation] },
          done: false,
        };
      }
      return {
        steps: [],
        answer: { text: '第二轮回答', citations: [citation, noteCitation] },
        done: true,
      };
    },
    ctx: makeCtx(env, { allowedIds: new Set(['obj_zhangsan', 'obj_note']) }),
  });
  assert.equal(loop.answer?.text, '第一轮回答\n第二轮回答');
  // 同一 object_id 只保留第一条引用（回答卡一行一个来源）
  assert.deepEqual(
    loop.answer?.citations?.map((item) => item.object_id),
    ['obj_zhangsan', 'obj_note']
  );
});

/* -------------------------------------------------------------------------- */
/* ADR-023 / item 100：日历工具（只读事实）与长期循环改判 event               */
/* -------------------------------------------------------------------------- */

test('executeAgentPlan: 日历工具（holiday_calendar / lunar_info / lunar_convert / recurrence_next）产出事实 observation', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const ctx = makeCtx(env, { allowedIds: new Set() });
  const plan = await executeAgentPlan({
    steps: [
      { tool: 'holiday_calendar', args: { date: '2026-02-17' } },
      { tool: 'lunar_info', args: { date: '2026-09-25' } },
      { tool: 'lunar_convert', args: { lunar_year: 2026, lunar_month: 8, lunar_day: 15 } },
      {
        tool: 'recurrence_next',
        args: {
          rule: {
            freq: 'holiday',
            holidayAnchor: 'before',
            offsetDays: 2,
            dayFilter: { skipWeekend: true, keepIfLegalHoliday: true },
            time: { hour: 14, minute: 30 },
          },
          count: 2,
          now: '2026-12-30T01:00:00Z',
        },
      },
      { tool: 'holiday_calendar', args: { date: '2028-01-01' } },
    ],
    ctx,
  });
  assert.equal(plan.stepResults.length, 5);
  assert.ok(plan.stepResults.every((r) => r.ok || r.tool === 'holiday_calendar'));
  assert.match(plan.stepResults[0]!.result_summary, /2026-02-17.*法定节假日.*春节/);
  assert.match(plan.stepResults[1]!.result_summary, /农历八月十五（中秋节）/);
  assert.match(plan.stepResults[2]!.result_summary, /农历八月十五.*2026-09-25/);
  assert.match(plan.stepResults[3]!.result_summary, /2026-12-30 14:30 元旦前2天.*2027-02-03 14:30 春节前2天/);
  // 未覆盖年份：ok=false + correction，摘要仍可读（不静默猜）
  assert.equal(plan.stepResults[4]!.ok, false);
  assert.match(plan.stepResults[4]!.result_summary, /未收录/);
  assert.ok(plan.corrections.some((line) => line.includes('2004–2027')));
  // 全部只读：不新建/不改任何对象
  assert.equal(plan.createdIds.length, 0);
  assert.equal(env.objects.size, 0);
});

test('executeAgentPlan: todo + 长期循环规则 → 改判成日程 event（Owner 澄清）', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const ctx = makeCtx(env, { allowedIds: new Set() });
  const plan = await executeAgentPlan({
    steps: [
      {
        tool: 'create_object',
        args: {
          spec_urn: SPEC_URNS.TODO,
          temp_id: 'b1',
          payload: {
            title: '妈妈农历生日',
            status: 'open',
            due_at: null,
            reminder_at: null,
            recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15, time: { hour: 9, minute: 0 } },
            notes: '',
          },
        },
      },
    ],
    ctx,
  });
  assert.equal(plan.createdIds.length, 1);
  const created = env.objects.get(plan.createdIds[0]!)!;
  assert.equal(created.spec_urn, SPEC_URNS.EVENT, '长期循环 todo 应改判为 event');
  assert.equal(created.payload.status, 'scheduled');
  assert.equal(typeof created.payload.start_at, 'string');
  assert.ok(plan.corrections.some((line) => line.includes('长期循环（lunar）应落日程 event')));
});

test('executeAgentPlan: 作用域硬锁到 todo 时不做改判；短期循环（有 due_at）保持 todo', async () => {
  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const lockedCtx = makeCtx(env, { allowedIds: new Set(), allowedSpecUrns: [SPEC_URNS.TODO] });
  const locked = await executeAgentPlan({
    steps: [
      {
        tool: 'create_object',
        args: {
          spec_urn: SPEC_URNS.TODO,
          payload: {
            title: '妈妈农历生日',
            status: 'open',
            recurrence_rule: { freq: 'lunar', lunarMonth: 8, lunarDay: 15 },
          },
        },
      },
    ],
    ctx: lockedCtx,
  });
  assert.equal(env.objects.get(locked.createdIds[0]!)!.spec_urn, SPEC_URNS.TODO);

  const env2: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const shortTerm = await executeAgentPlan({
    steps: [
      {
        tool: 'create_object',
        args: {
          spec_urn: SPEC_URNS.TODO,
          payload: {
            title: '英语学习',
            status: 'open',
            due_at: '2027-01-06T23:59:00+08:00',
            recurrence_rule: { freq: 'daily', time: { hour: 20, minute: 0 } },
          },
        },
      },
    ],
    ctx: makeCtx(env2, { allowedIds: new Set() }),
  });
  const created = env2.objects.get(shortTerm.createdIds[0]!)!;
  assert.equal(created.spec_urn, SPEC_URNS.TODO, '带 due_at 的短期循环留在 todo');
  assert.equal(created.payload.due_at, '2027-01-06T23:59:00+08:00');
});
