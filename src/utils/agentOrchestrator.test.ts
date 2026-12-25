import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  type AgentStep,
  type ObjectRelation,
  type ShiguangObject,
} from '@shiguang/core';
import {
  buildAgentSchemaDigest,
  detectAgentIntent,
  executeAgentPlan,
  formatAgentOutcomeNotice,
  type AgentPlanContext,
} from './agentOrchestrator';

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

test('buildAgentSchemaDigest marks required fields and formatAgentOutcomeNotice handles answers', async () => {
  const digest = buildAgentSchemaDigest([SPEC_URNS.EVENT, SPEC_URNS.NOTE]);
  assert.match(digest, /urn:shiguang:object:event:1（日程；\* 为必填）: title\*, content, status, priority, start_at\*/);
  assert.match(digest, /urn:shiguang:object:note:1/);

  const env: FakeEnv = { objects: new Map(), relations: [], nextId: 1 };
  const ctx = makeCtx(env);
  const plan = await executeAgentPlan({ steps: [{ tool: 'answer', args: { text: '你好' } }], answer: '好的', ctx });
  assert.equal(plan.answer, '好的\n你好');
  assert.equal(formatAgentOutcomeNotice(plan), '好的\n你好');
});
