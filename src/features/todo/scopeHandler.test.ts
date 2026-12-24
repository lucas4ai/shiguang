import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { runScopeActionHandlers, type ScopeActionContext } from '../../components/shared';
import './scopeHandler';

function makeTodo(id: string, payload: Record<string, unknown>): ShiguangObject {
  const now = '2026-12-24T00:00:00.000Z';
  return {
    object_id: id,
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { status: 'open', priority: 'normal', started_at: now, ...payload },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
  };
}

function makeHarness(todos: ShiguangObject[], target: ShiguangObject | null = null) {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const ctx: ScopeActionContext = {
    scope: target
      ? { kind: 'object', specUrn: SPEC_URNS.TODO, objectId: target.object_id }
      : { kind: 'type', specUrn: SPEC_URNS.TODO },
    text: '',
    extras: {},
    objects: target ? [target] : todos,
    target,
    aiSettings: {
      mode: 'builtin',
      provider_label: 'test',
      base_url: '',
      model_name: '',
      prompt_version: 'v1.0',
      auto_triage_on_capture: false,
    },
    patchObject: async (obj, path, value) => {
      patches.push({ id: obj.object_id, path, value });
    },
    patchObjectFields: async (obj, fields) => {
      for (const [k, v] of Object.entries(fields)) {
        patches.push({ id: obj.object_id, path: `payload.${k}`, value: v });
      }
    },
    createObject: async () => {
      throw new Error('not expected');
    },
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected');
    },
    notify: () => undefined,
  };
  const run = async (text: string) => {
    ctx.text = text;
    return runScopeActionHandlers(ctx);
  };
  return { ctx, patches, run };
}

test('object scope: 「设成进行中」sets status via deterministic handler (no AI)', async () => {
  const todo = makeTodo('obj_t1', { title: '提交周报' });
  const h = makeHarness([todo], todo);
  const result = await h.run('设成进行中');
  assert.equal(result?.handled, true);
  const statusPatch = h.patches.find((p) => p.path === 'payload.status');
  assert.equal(statusPatch?.value, 'in_progress');
});

test('object scope: 「取消这个待办」sets status=cancelled with cancelled_at', async () => {
  const todo = makeTodo('obj_t2', { title: '提交周报' });
  const h = makeHarness([todo], todo);
  const result = await h.run('取消这个待办');
  assert.equal(result?.handled, true);
  assert.equal(h.patches.find((p) => p.path === 'payload.status')?.value, 'cancelled');
  assert.ok(h.patches.some((p) => p.path === 'payload.cancelled_at'));
});

test('object scope: 「改到明天下午3点」patches due_at and keeps status', async () => {
  const todo = makeTodo('obj_t3', { title: '提交周报', due_at: '2026-12-25T18:00:00+08:00' });
  const h = makeHarness([todo], todo);
  const result = await h.run('改到明天下午3点');
  assert.equal(result?.handled, true);
  const due = h.patches.find((p) => p.path === 'payload.due_at')?.value;
  assert.equal(typeof due, 'string');
  const d = new Date(due as string);
  assert.equal(d.getHours(), 15);
  assert.equal(h.patches.some((p) => p.path === 'payload.status'), false);
});
