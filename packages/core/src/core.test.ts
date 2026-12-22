import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  applySyncOp,
  buildIdempotencyKey,
  buildSearchDoc,
  compareHLC,
  receiveHLC,
  tickHLC,
  validateObjectPayload,
  type ShiguangObject,
  type SyncOp,
} from './index';

function makeTodo(): ShiguangObject {
  return {
    object_id: 'obj_t1',
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: ['raw_1'],
    tags: ['工作'],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: '初始待办',
      status: 'open',
      subtasks: [{ id: 's1', text: '第一步', done: false }],
      future_unknown_field: 'preserve_me',
    },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

test('HLC tick and receive advance causally and sort lexicographically', () => {
  const t1 = tickHLC(null, 'devA', 1000);
  const t2 = tickHLC(t1, 'devA', 900); // Clock skew backwards
  assert.ok(compareHLC(t2, t1) > 0);
  const t3 = receiveHLC(t1, '0000000005000-00002-devB', 'devA', 2000);
  assert.ok(compareHLC(t3, '0000000005000-00002-devB') > 0);
});

test('Human field lock blocks AI overwrites while preserving unknown fields', () => {
  const base = makeTodo();
  const humanOp: SyncOp = {
    op_id: 'op1',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000002000-00000-devA',
    device_id: 'devA',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify('人工精修标题'),
    created_at: '2026-01-01T00:01:00.000Z',
  };

  const afterHuman = applySyncOp(base, humanOp);
  assert.equal(afterHuman.applied, true);
  assert.equal(afterHuman.object.payload.title, '人工精修标题');
  assert.equal(afterHuman.object.field_locks['payload.title']?.locked_by, 'human');
  assert.equal(afterHuman.object.payload.future_unknown_field, 'preserve_me');

  const aiOp: SyncOp = {
    op_id: 'op2',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000009000-00000-ai',
    device_id: 'ai',
    app_id: 'triage',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify('AI 试图覆盖'),
    created_at: '2026-01-01T00:02:00.000Z',
  };

  const afterAI = applySyncOp(afterHuman.object, aiOp);
  assert.equal(afterAI.applied, false);
  assert.equal(afterAI.reason, 'blocked_by_human_lock');
  assert.equal(afterAI.object.payload.title, '人工精修标题');
  assert.equal(afterAI.object.payload.future_unknown_field, 'preserve_me');
});

test('Append merge deduplicates tags and preserves existing items', () => {
  const base = makeTodo();
  const tagOp: SyncOp = {
    op_id: 'op_tag',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000003000-00000-devB',
    device_id: 'devB',
    app_id: 'miniapp',
    actor_kind: 'human',
    op_type: 'add',
    path: 'tags',
    merge_hint: 'append',
    value_json: JSON.stringify(['工作', '同步']),
    created_at: '2026-01-01T00:03:00.000Z',
  };
  const res = applySyncOp(base, tagOp);
  assert.deepEqual(res.object.tags, ['工作', '同步']);
});

test('Soft delete writes tombstone and purge prevents resurrection', () => {
  const base = makeTodo();
  const purgeOp: SyncOp = {
    op_id: 'op_purge',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000004000-00000-devA',
    device_id: 'devA',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'purge',
    path: '*',
    created_at: '2026-01-01T00:04:00.000Z',
  };
  const purged = applySyncOp(base, purgeOp);
  assert.ok(purged.object.purged_at);

  const resurrectOp: SyncOp = {
    op_id: 'op_res',
    object_id: base.object_id,
    spec_urn: base.spec_urn,
    hlc: '0000000009999-00000-devB',
    device_id: 'devB',
    app_id: 'web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.title',
    value_json: JSON.stringify('不应复活'),
    created_at: '2026-01-01T00:05:00.000Z',
  };
  const after = applySyncOp(purged.object, resurrectOp);
  assert.equal(after.applied, false);
  assert.equal(after.reason, 'already_purged');
});

test('Spec validation accepts unknown future specs and builds unified SearchDoc projections', () => {
  const unknownCheck = validateObjectPayload('urn:community:object:recipe:9', { name: '抹茶拿铁' });
  assert.equal(unknownCheck.valid, true);
  assert.equal(unknownCheck.unknownSpec, true);

  const doc = buildSearchDoc(makeTodo());
  assert.equal(doc.title, '初始待办');
  assert.ok(doc.body.includes('第一步'));
  assert.equal(doc.facets.status, 'open');

  assert.equal(
    buildIdempotencyKey('raw_1', 'v1.0', SPEC_URNS.TODO, 'gemini-helium'),
    'raw_1::v1.0::urn:shiguang:object:todo:1::gemini-helium'
  );
});
