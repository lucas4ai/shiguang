import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  taskLogsOf,
  type ShiguangObject,
} from '@shiguang/core';
import {
  taskScopeHandlers,
} from './scopeHandler';
import {
  getScopeActionHandlers,
  runScopeActionHandlers,
  type ScopeActionContext,
  type ScopeActionResult,
} from '../../components/shared';

const TASK_URN = SPEC_URNS.TASK;

// `./scopeHandler` registers both handlers at module load (see its docstring).
assert.equal(typeof taskScopeHandlers.handleTaskTypeCommand, 'function');

function makeTask(
  objectId: string,
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  const now = '2026-02-01T08:00:00.000Z';
  return {
    object_id: objectId,
    spec_urn: TASK_URN,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: `任务 ${objectId}`,
      content: '执行目标',
      status: 'queued',
      permission_scope: 'local_read',
      summary: '',
      artifacts: [],
      logs: [],
      ...payload,
    },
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
  run(text: string, scope?: ScopeActionContext['scope']): Promise<ScopeActionResult | null>;
}

function makeHarness(objects: ShiguangObject[], target: ShiguangObject | null = null): Harness {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const created: Array<{ specUrn: string; payload: Record<string, unknown> }> = [];
  const ctx: ScopeActionContext = {
    scope: target
      ? { kind: 'object', specUrn: TASK_URN, objectId: target.object_id }
      : { kind: 'type', specUrn: TASK_URN },
    text: '',
    extras: {},
    objects: target ? [target] : objects,
    target,
    aiSettings: {
      mode: 'builtin',
      provider_label: '',
      base_url: '',
      model_name: '',
      prompt_version: '',
      auto_triage_on_capture: false,
    },
    patchObjectFields: async () => {},
    patchObject: async (obj, path, value) => {
      patches.push({ id: obj.object_id, path, value });
    },
    createObject: async (specUrn, payload) => {
      created.push({ specUrn, payload });
      return makeTask(`created_${created.length}`, payload);
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected');
    },
    notify: () => undefined,
  };
  return {
    ctx,
    patches,
    created,
    run: async (text, scope) =>
      runScopeActionHandlers({ ...ctx, text, scope: scope ?? ctx.scope }),
  };
}

test('handlers are registered for type and object task scopes', () => {
  assert.equal(getScopeActionHandlers({ kind: 'type', specUrn: TASK_URN }).length >= 1, true);
  assert.equal(getScopeActionHandlers({ kind: 'object', specUrn: TASK_URN }).length >= 1, true);
});

test('type scope: 新建任务 X creates a queued task with title and content', async () => {
  const h = makeHarness([]);
  const res = await h.run('新建任务 调研 FTS5：对比三种中文分词器');
  assert.equal(res?.handled, true);
  assert.equal(h.created.length, 1);
  assert.equal(h.created[0].specUrn, TASK_URN);
  assert.equal(h.created[0].payload.title, '调研 FTS5');
  assert.equal(h.created[0].payload.content, '对比三种中文分词器');
  assert.equal(h.created[0].payload.status, 'queued');
  assert.ok(res?.createdIds?.length);
});

test('type scope: 「<标题> 设为 running/完成/失败」 patches status + completed_at + log', async () => {
  const obj = makeTask('t1', { title: '调研 FTS5' });
  const h = makeHarness([obj]);
  const running = await h.run('把调研 FTS5 设为 running');
  assert.equal(running?.handled, true);
  assert.equal(h.patches[0].path, 'payload.status');
  assert.equal(h.patches[0].value, 'running');
  assert.ok(h.patches.some((p) => p.path === 'payload.logs'));

  const completed = await h.run('把调研 FTS5 标记为完成');
  assert.equal(completed?.handled, true);
  assert.equal(h.patches.some((p) => p.path === 'payload.completed_at' && typeof p.value === 'string'), true);
  obj.payload.status = 'completed';

  const failed = await h.run('把调研 FTS5 设为失败');
  assert.equal(failed?.handled, true);
  assert.equal(h.patches.some((p) => p.path === 'payload.completed_at' && p.value === null), true);
});

test('type scope: 授权 <标题> moves awaiting_approval to running and logs the permission', async () => {
  const obj = makeTask('t2', { title: '联网抓取资料', status: 'awaiting_approval', permission_scope: 'network' });
  const h = makeHarness([obj]);
  const res = await h.run('授权 联网抓取资料');
  assert.equal(res?.handled, true);
  assert.equal(h.patches.some((p) => p.path === 'payload.status' && p.value === 'running'), true);
  const logPatch = h.patches.find((p) => p.path === 'payload.logs');
  assert.ok(logPatch && Array.isArray(logPatch.value));
  assert.match((logPatch.value as string[]).at(-1) ?? '', /人工已授权执行权限（network/);
});

test('object scope: 追加执行说明 X appends to summary', async () => {
  const target = makeTask('t3', { summary: '已有摘要' });
  const h = makeHarness([], target);
  const res = await h.run('追加执行说明：已确认 trigram 支持中文子串');
  assert.equal(res?.handled, true);
  assert.deepEqual(h.patches, [
    { id: 't3', path: 'payload.summary', value: '已有摘要\n\n已确认 trigram 支持中文子串' },
  ]);
});

test('object scope: 追加日志 X appends a timestamped line to logs', async () => {
  const target = makeTask('t4', { logs: ['01:12 解析任务目标'] });
  const h = makeHarness([], target);
  const res = await h.run('追加日志 请求权限：network');
  assert.equal(res?.handled, true);
  assert.equal(h.patches.length, 1);
  assert.equal(h.patches[0].path, 'payload.logs');
  const lines = taskLogsOf({ payload: { logs: h.patches[0].value } });
  assert.equal(lines.length, 2);
  assert.match(lines[1], /^\d{2}:\d{2} 请求权限：network$/);
});

test('object scope: 标记完成 / 标记失败 / 授权执行 work on the locked target', async () => {
  const target = makeTask('t5', { status: 'awaiting_approval' });
  const h1 = makeHarness([], target);
  const approve = await h1.run('授权执行');
  assert.equal(approve?.handled, true);
  assert.equal(h1.patches.some((p) => p.path === 'payload.status' && p.value === 'running'), true);

  const h2 = makeHarness([], target);
  const done = await h2.run('标记完成');
  assert.equal(done?.handled, true);
  assert.equal(h2.patches.some((p) => p.path === 'payload.status' && p.value === 'completed'), true);
  assert.equal(h2.patches.some((p) => p.path === 'payload.completed_at'), true);

  const h3 = makeHarness([], target);
  const failed = await h3.run('标记失败');
  assert.equal(failed?.handled, true);
  assert.equal(h3.patches.some((p) => p.path === 'payload.status' && p.value === 'failed'), true);
});

test('type scope: 取消 <标题> writes failed + 用户取消 + output_corrections', async () => {
  const obj = makeTask('t7', { title: '整理本月账单', status: 'awaiting_approval', permission_scope: 'local_write' });
  const h = makeHarness([obj]);
  const res = await h.run('取消 整理本月账单');
  assert.equal(res?.handled, true);
  assert.equal(h.patches.some((p) => p.path === 'payload.status' && p.value === 'failed'), true);
  assert.equal(
    h.patches.some((p) => p.path === 'payload.error_message' && p.value === '用户取消'),
    true
  );
  const corrections = h.patches.find((p) => p.path === 'payload.output_corrections');
  assert.deepEqual(corrections?.value, ['user cancelled approval']);
  // 枚举不变：取消只写 failed，不新增状态
  assert.equal(h.patches.some((p) => p.path === 'payload.status' && p.value === 'cancelled'), false);
  assert.ok(res?.updatedIds?.includes('t7'));
});

test('object scope: 取消 task writes the same cancel semantics', async () => {
  const target = makeTask('t8', { status: 'awaiting_approval' });
  const h = makeHarness([], target);
  const res = await h.run('取消任务');
  assert.equal(res?.handled, true);
  assert.equal(h.patches.some((p) => p.path === 'payload.status' && p.value === 'failed'), true);
  assert.equal(h.patches.some((p) => p.path === 'payload.error_message' && p.value === '用户取消'), true);
  const logPatch = h.patches.find((p) => p.path === 'payload.logs');
  assert.match((logPatch?.value as string[]).at(-1) ?? '', /用户取消授权，任务终止/);
});

test('type scope: 取消 on an unknown title falls through instead of guessing', async () => {
  const obj = makeTask('t9', { title: '整理本月账单', status: 'awaiting_approval' });
  const h = makeHarness([obj]);
  const res = await h.run('取消 完全无关的标题');
  assert.equal(res, null);
  assert.equal(h.patches.length, 0);
});

test('unmatched commands fall through to the generic path', async () => {
  const target = makeTask('t6', { status: 'queued' });
  const h = makeHarness([], target);
  const res = await h.run('把车辆保养改到明天');
  assert.equal(res, null);
  assert.equal(h.patches.length, 0);
});
