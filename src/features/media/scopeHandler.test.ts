import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEC_URNS, type ShiguangObject } from '@shiguang/core';
import { mediaScopeHandlers } from './scopeHandler';
import type { ScopeActionContext } from '../../components/shared';

function makeMedia(
  payload: Record<string, unknown>,
  extra: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: `obj_${Math.random().toString(36).slice(2, 8)}`,
    spec_urn: SPEC_URNS.MEDIA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload,
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    ...extra,
  };
}

function makeCtx(overrides: {
  text: string;
  objects?: ShiguangObject[];
  target?: ShiguangObject | null;
  patchObject?: ScopeActionContext['patchObject'];
  patchObjectFields?: ScopeActionContext['patchObjectFields'];
  createObject?: ScopeActionContext['createObject'];
}): ScopeActionContext {
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  const created: Array<Record<string, unknown>> = [];
  const ctx: ScopeActionContext = {
    scope: overrides.target
      ? { kind: 'object', specUrn: SPEC_URNS.MEDIA, objectId: overrides.target.object_id }
      : { kind: 'type', specUrn: SPEC_URNS.MEDIA },
    text: overrides.text,
    extras: {},
    objects: overrides.objects ?? [],
    target: overrides.target ?? null,
    aiSettings: {
      mode: 'builtin',
      provider_label: '',
      base_url: '',
      model_name: '',
      prompt_version: '',
      auto_triage_on_capture: false,
    },
    patchObjectFields:
      overrides.patchObjectFields ??
      (async () => {}),
    patchObject:
      overrides.patchObject ??
      (async (obj, path, value) => {
        patches.push({ id: obj.object_id, path, value });
      }),
    createObject:
      overrides.createObject ??
      (async (_spec, payload) => {
        created.push(payload);
        return makeMedia(payload, { object_id: `obj_new_${created.length}` });
      }),
    triage: async () => [],
    saveRaw: async () => {
      throw new Error('not expected in these tests');
    },
    notify: () => undefined,
  };
  return ctx;
}

test('type scope: 标记 <标题> 已回看 writes reviewed_at', async () => {
  const obj = makeMedia({ title: '周四架构评审白板', media_kind: 'whiteboard' });
  const ctx = makeCtx({ text: '标记 周四架构评审白板 已回看', objects: [obj] });
  const patches: Array<{ id: string; path: string; value: unknown }> = [];
  ctx.patchObject = async (o, path, value) => {
    patches.push({ id: o.object_id, path, value });
  };
  const result = await mediaScopeHandlers.handleMediaTypeScope(ctx);
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /已标记「周四架构评审白板」为已回看/);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].path, 'payload.reviewed_at');
  assert.equal(typeof patches[0].value, 'string');
});

test('type scope: fuzzy title still matches partial title', async () => {
  const obj = makeMedia({ title: '咖啡小票 #049', media_kind: 'receipt', reviewed_at: null });
  const ctx = makeCtx({ text: '标记咖啡小票 已回看', objects: [obj] });
  const result = await mediaScopeHandlers.handleMediaTypeScope(ctx);
  assert.equal(result?.handled, true);
  assert.deepEqual(result?.updatedIds, [obj.object_id]);
});

test('type scope: already-reviewed object returns gentle message without patch', async () => {
  const obj = makeMedia({
    title: '已看过的照片',
    media_kind: 'photo',
    reviewed_at: '2026-01-01T00:00:00.000Z',
  });
  const ctx = makeCtx({ text: '标记已看过的照片已回看', objects: [obj] });
  let patched = 0;
  ctx.patchObject = async () => {
    patched += 1;
  };
  const result = await mediaScopeHandlers.handleMediaTypeScope(ctx);
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /已经是已回看状态/);
  assert.equal(patched, 0);
});

test('type scope: 新建白板 X creates a media object with kind', async () => {
  const created: Array<Record<string, unknown>> = [];
  const ctx = makeCtx({ text: '新建白板 会议室拓扑图', objects: [] });
  ctx.createObject = async (_spec, payload) => {
    created.push(payload);
    return makeMedia(payload, { object_id: 'obj_new_1' });
  };
  const result = await mediaScopeHandlers.handleMediaTypeScope(ctx);
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /已新建白板「会议室拓扑图」/);
  assert.equal(created[0].media_kind, 'whiteboard');
  assert.equal(created[0].title, '会议室拓扑图');
  assert.deepEqual(created[0].media_refs, []);
});

test('type scope: 按 kind 筛选 returns a hint, not a write', async () => {
  let patched = 0;
  const ctx = makeCtx({ text: '按票据筛选', objects: [] });
  ctx.patchObject = async () => {
    patched += 1;
  };
  const result = await mediaScopeHandlers.handleMediaTypeScope(ctx);
  assert.equal(result?.handled, true);
  assert.match(result?.message ?? '', /选择「票据」/);
  assert.equal(patched, 0);
});

test('type scope: unmatched text falls through as not handled', async () => {
  const ctx = makeCtx({ text: '把车辆保养改到明天', objects: [] });
  const result = await mediaScopeHandlers.handleMediaTypeScope(ctx);
  assert.deepEqual(result, { handled: false });
});

test('object scope: 标记已回看 on the locked object', async () => {
  const target = makeMedia({ title: '咖啡小票 #049', media_kind: 'receipt' });
  const patches: Array<{ path: string; value: unknown }> = [];
  const ctx = makeCtx({ text: '标记已回看', target });
  ctx.patchObject = async (_o, path, value) => {
    patches.push({ path, value });
  };
  const result = await mediaScopeHandlers.handleMediaObjectScope(ctx);
  assert.equal(result?.handled, true);
  assert.equal(patches[0].path, 'payload.reviewed_at');
  assert.deepEqual(result?.updatedIds, [target.object_id]);
});

test('object scope: 类型改为票据 updates media_kind', async () => {
  const target = makeMedia({ title: '某张照片', media_kind: 'photo' });
  const patches: Array<{ path: string; value: unknown }> = [];
  const ctx = makeCtx({ text: '类型改为票据', target });
  ctx.patchObject = async (_o, path, value) => {
    patches.push({ path, value });
  };
  const result = await mediaScopeHandlers.handleMediaObjectScope(ctx);
  assert.equal(result?.handled, true);
  assert.deepEqual(patches, [{ path: 'payload.media_kind', value: 'receipt' }]);
});

test('object scope: 追加描述 X appends to caption with a blank line', async () => {
  const target = makeMedia({ title: '白板', media_kind: 'whiteboard', caption: '原始描述' });
  const patches: Array<{ path: string; value: unknown }> = [];
  const ctx = makeCtx({ text: '追加描述 新增了消息队列部分', target });
  ctx.patchObject = async (_o, path, value) => {
    patches.push({ path, value });
  };
  const result = await mediaScopeHandlers.handleMediaObjectScope(ctx);
  assert.equal(result?.handled, true);
  assert.equal(patches[0].path, 'payload.caption');
  assert.equal(patches[0].value, '原始描述\n\n新增了消息队列部分');
});

test('object scope: 追加备注 X is NOT handled here (falls to generic fallback)', async () => {
  const target = makeMedia({ title: '白板', media_kind: 'whiteboard' });
  const ctx = makeCtx({ text: '追加备注 这是一段备注', target });
  const result = await mediaScopeHandlers.handleMediaObjectScope(ctx);
  assert.deepEqual(result, { handled: false });
});
