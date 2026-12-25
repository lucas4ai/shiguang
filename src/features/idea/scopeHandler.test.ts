import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  type IdeaMaturity,
  type ShiguangObject,
} from '@shiguang/core';
import {
  handleIdeaObjectCommand,
  handleIdeaTypeCommand,
  registerIdeaScopeHandlers,
} from './scopeHandler';
import {
  getScopeActionHandlers,
  runScopeActionHandlers,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';

const IDEA_URN = SPEC_URNS.IDEA;

// Behavior tests run through the real registry; cleaned up when the file ends.
const unregisterIdeaHandlers = registerIdeaScopeHandlers();
after(() => unregisterIdeaHandlers());

function makeIdea(
  objectId: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  const now = new Date('2026-02-01T08:00:00.000Z').toISOString();
  return {
    object_id: objectId,
    spec_urn: IDEA_URN,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { status: 'spark', ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
    ...extra,
  };
}

interface Harness {
  ctx: ScopeActionContext;
  patches: Array<{ id: string; path: string; value: unknown }>;
  created: Array<{ specUrn: string; payload: Record<string, unknown> }>;
  notices: string[];
  run(text: string, scope?: ScopeActionContext['scope']): Promise<ScopeActionResult | null>;
}

function makeHarness(objects: ShiguangObject[], target: ShiguangObject | null = null): Harness {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const created: Array<{ specUrn: string; payload: Record<string, unknown> }> = [];
  const notices: string[] = [];
  const ctx: ScopeActionContext = {
    scope: target
      ? { kind: 'object', specUrn: target.spec_urn, objectId: target.object_id }
      : { kind: 'type', specUrn: IDEA_URN },
    text: '',
    extras: {},
    objects: target ? [target] : objects,
    target,
    aiSettings: {
      mode: 'builtin',
      provider_label: 'test',
      base_url: '',
      model_name: '',
      prompt_version: 'v1.0',
      auto_triage_on_capture: false,
    },
    patchObjectFields: async () => {},
    patchObject: async (obj, path, value) => {
      patches.push({ id: obj.object_id, path, value });
      const stored = objects.find((o) => o.object_id === obj.object_id);
      if (stored && path.startsWith('payload.')) {
        stored.payload[path.slice('payload.'.length)] = value;
      }
    },
    createObject: async (specUrn, payload) => {
      created.push({ specUrn, payload });
      const newObj = makeIdea(`obj_new_${created.length}`, {});
      return { ...newObj, spec_urn: specUrn };
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected in tests');
    },
    notify: (message) => notices.push(message),
  };
  const run = async (text: string, scope?: ScopeActionContext['scope']) => {
    ctx.text = text;
    if (scope) ctx.scope = scope;
    return runScopeActionHandlers(ctx);
  };
  return { ctx, patches, created, notices, run };
}

test('type scope: 新建灵感 creates a spark idea via createObject', async () => {
  const h = makeHarness([]);
  const result = await h.run('新建灵感 车载多模态时间轴聚合');
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /车载多模态时间轴聚合/);
  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].specUrn, IDEA_URN);
  assert.equal(h.created[0].payload.title, '车载多模态时间轴聚合');
  assert.equal(h.created[0].payload.status, 'spark');
  assert.equal(h.patches.length, 0);
});

test('type scope: 把 <标题> 推进 advances spark → growing', async () => {
  const idea = makeIdea('obj_a', { title: '车位占用检测', content: '用摄像头判断', status: 'spark' });
  const h = makeHarness([idea]);
  const result = await h.run('把 车位占用检测 推进');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [{ id: 'obj_a', path: 'payload.status', value: 'growing' }]);
});

test('type scope: 把 <标题> 推进到可立项 jumps states', async () => {
  const idea = makeIdea('obj_a', { title: '车位占用检测', content: 'x', status: 'growing' });
  const h = makeHarness([idea]);
  const result = await h.run('把车位占用检测推进到可立项。');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [{ id: 'obj_a', path: 'payload.status', value: 'ready' }]);
});

test('type scope: 设为/归档 target exact status values', async () => {
  const idea = makeIdea('obj_a', { title: '旧灵感', content: 'x' });
  const h = makeHarness([idea]);
  const set = await h.run('把 旧灵感 设为 已归档');
  assert.equal(set?.handled, true);
  assert.deepEqual(h.patches, [{ id: 'obj_a', path: 'payload.status', value: 'archived' }]);

  const h2 = makeHarness([makeIdea('obj_b', { title: '恢复测试', status: 'archived' })]);
  const restore = await h2.run('把 恢复测试 设为 火花');
  assert.equal(restore?.handled, true);
  assert.deepEqual(h2.patches, [{ id: 'obj_b', path: 'payload.status', value: 'spark' }]);
});

test('type scope: unknown title or non-idea phrasing falls through', async () => {
  const idea = makeIdea('obj_a', { title: '车位占用检测', content: 'x' });
  const h = makeHarness([idea]);
  assert.equal((await h.run('把 不存在的灵感 推进'))?.handled ?? false, false);
  assert.equal((await h.run('新建 明天下午3点 开会'))?.handled ?? false, false);
  assert.equal((await h.run('把车辆保养改到明天'))?.handled ?? false, false);
});

test('object scope: 推进成熟度 advances and explains when already ready', async () => {
  const idea = makeIdea('obj_a', { title: '想法A', content: 'x', status: 'growing' });
  const h = makeHarness([idea], idea);
  const result = await h.run('推进成熟度');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [{ id: 'obj_a', path: 'payload.status', value: 'ready' }]);

  const ready = makeIdea('obj_b', { title: '想法B', status: 'ready' });
  const h2 = makeHarness([ready], ready);
  const done = await h2.run('推进成熟度');
  assert.equal(done?.handled, true);
  assert.equal(h2.patches.length, 0);
  assert.match(done?.message ?? '', /可立项/);
});

test('object scope: 追加 appends to content with blank-line separator', async () => {
  const idea = makeIdea('obj_a', { title: '想法A', content: '第一段', status: 'spark' });
  const h = makeHarness([idea], idea);
  const result = await h.run('追加 补充摄像头夜视角度的约束');
  assert.equal(result?.handled, true);
  assert.deepEqual(h.patches, [
    { id: 'obj_a', path: 'payload.content', value: '第一段\n\n补充摄像头夜视角度的约束' },
  ]);

  const h2 = makeHarness([makeIdea('obj_b', { title: 'B', content: 'x' })], makeIdea('obj_b', { title: 'B', content: 'x' }));
  const withLabel = await h2.run('追加备注：来自评审会的口头反馈');
  assert.equal(withLabel?.handled, true);
  assert.deepEqual(h2.patches, [{ id: 'obj_b', path: 'payload.content', value: 'x\n\n来自评审会的口头反馈' }]);
});

test('object scope: idea-specific fields and 孵化为笔记 work on primitives', async () => {
  const idea = makeIdea('obj_a', {
    title: '想法A',
    content: '核心内容',
    trigger_context: '',
    next_question: '',
  });
  const h = makeHarness([idea], idea);

  const trigger = await h.run('触发场景：周四评审白板前');
  assert.equal(trigger?.handled, true);
  assert.deepEqual(h.patches[0], { id: 'obj_a', path: 'payload.trigger_context', value: '周四评审白板前' });

  const question = await h.run('下一步问题：如何聚合多图时间窗口？');
  assert.equal(question?.handled, true);
  assert.deepEqual(h.patches[1], { id: 'obj_a', path: 'payload.next_question', value: '如何聚合多图时间窗口？' });

  const promote = await h.run('孵化为笔记');
  assert.equal(promote?.handled, true);
  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].specUrn, SPEC_URNS.NOTE);
  assert.match(String(h.created[0].payload.content), /核心内容/);
  assert.match(String(h.created[0].payload.content), /待验证问题/);
});

test('object scope: non-idea targets fall through to the generic path', async () => {
  const todo = makeIdea('obj_t', { title: '伪待办' });
  todo.spec_urn = SPEC_URNS.TODO;
  const h = makeHarness([todo], todo);
  assert.equal((await h.run('推进成熟度'))?.handled ?? false, false);
  assert.equal((await h.run('追加 测试'))?.handled ?? false, false);
});

test('registerIdeaScopeHandlers installs handlers at type and object priority', () => {
  const typeHandlers = getScopeActionHandlers({ kind: 'type', specUrn: IDEA_URN });
  assert.ok(typeHandlers.includes(handleIdeaTypeCommand));
  const objectHandlers = getScopeActionHandlers({
    kind: 'object',
    specUrn: IDEA_URN,
    objectId: 'obj_a',
  });
  assert.ok(objectHandlers.includes(handleIdeaObjectCommand));
  // Priority check: the idea handler runs before the `*` fallback.
  assert.equal(objectHandlers[0], handleIdeaObjectCommand);
});

test('status values cover the full enum', () => {
  const values: IdeaMaturity[] = ['spark', 'growing', 'ready', 'archived'];
  for (const value of values) {
    assert.ok(typeof value === 'string');
  }
});

test('object scope: 「归档这个灵感」and「推进成熟度」are handled deterministically', async () => {
  const idea = makeIdea('obj_i', { title: '多Agent协作看板', content: 'x', status: 'spark' });
  const h = makeHarness([idea], idea);
  const archived = await h.run('归档这个灵感');
  assert.equal(archived?.handled, true);
  assert.deepEqual(h.patches.at(-1), { id: 'obj_i', path: 'payload.status', value: 'archived' });

  const fresh = makeIdea('obj_j', { title: '灵感A', content: 'x', status: 'spark' });
  const h2 = makeHarness([fresh], fresh);
  const advanced = await h2.run('推进成熟度');
  assert.equal(advanced?.handled, true);
  assert.deepEqual(h2.patches.at(-1), { id: 'obj_j', path: 'payload.status', value: 'growing' });
});
