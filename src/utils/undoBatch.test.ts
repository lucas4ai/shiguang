import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  applySyncOp,
  buildSoftDeleteOp,
  tickHLC,
  type ProcessingRun,
  type RawEntry,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import { IndexedDBRepository } from '../adapters/indexeddb-repo';
import { installIndexedDBMock } from '../adapters/indexeddb-mock';
import {
  createUndoBatch,
  finalizeUndoBatch,
  isSameObjectState,
  recordUndoObjectBefore,
  recordUndoRelationSnapshot,
  rollbackUndoBatch,
} from './undoBatch';

function makeObj(overrides: Partial<ShiguangObject> = {}): ShiguangObject {
  return {
    object_id: 'obj_base',
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: ['原标签'],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '原始标题', content: '原始正文' },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRaw(rawId: string): RawEntry {
  return {
    raw_id: rawId,
    modality: 'text',
    content_text: '测试输入',
    blob_ids: [],
    source_device: 'dev_test',
    source_app: 'test',
    captured_at: '2026-01-02T00:00:00.000Z',
    hlc: '0000000002000-00000-devA',
  };
}

function makeRun(runId: string, rawId: string, objectId: string): ProcessingRun {
  return {
    run_id: runId,
    raw_id: rawId,
    idempotency_key: `${runId}-key`,
    provider: 'builtin',
    model_name: 'test',
    prompt_version: 'v1',
    status: 'succeeded',
    outputs: [{ object_id: objectId, spec_urn: SPEC_URNS.NOTE, action: 'created', summary: '新建' }],
    created_at: '2026-01-02T00:00:00.000Z',
  };
}

function rollbackOptions() {
  let cursor: string | null = '0000000005000-00000-devA';
  let seq = 0;
  return {
    deviceId: 'devA',
    nextHlc: () => {
      seq += 1;
      cursor = tickHLC(cursor, 'devA');
      return cursor;
    },
    now: () => `2026-01-02T00:00:0${seq}.000Z`,
  };
}

test('isSameObjectState compares version, payload, locks and tags', () => {
  const a = makeObj();
  const b = makeObj();
  assert.equal(isSameObjectState(a, b), true);
  assert.equal(isSameObjectState(a, makeObj({ version_hlc: '0000000002000-00000-devA' })), false);
  assert.equal(isSameObjectState(a, makeObj({ payload: { title: '改了', content: '原始正文' } })), false);
  assert.equal(isSameObjectState(a, null), false);
});

test('rollback deletes an object created by the rejected submission (ops/relations/raw/run)', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putRelation({ src_id: 'obj_keep', dst_id: 'raw_old', kind: 'derived_from', actor_kind: 'ai', created_at: '2026-01-01T00:00:00.000Z' });
  const batch = createUndoBatch({ id: 'undo_1', text: '新建笔记', blobs: [] });
  await recordUndoRelationSnapshot(repo, batch);

  const created = makeObj({
    object_id: 'obj_new',
    payload: { title: '新建的笔记', content: '正文内容' },
    version_hlc: '0000000003000-00000-devA',
  });
  await recordUndoObjectBefore(repo, batch, created.object_id);
  await repo.putObject(created);
  await repo.appendOp({
    op_id: 'op_create',
    object_id: created.object_id,
    spec_urn: created.spec_urn,
    hlc: created.version_hlc,
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload',
    merge_hint: 'lww',
    value_json: JSON.stringify(created.payload),
    created_at: created.created_at,
  });
  await repo.putRelation({
    src_id: created.object_id,
    dst_id: 'raw_1',
    kind: 'derived_from',
    actor_kind: 'ai',
    created_at: created.created_at,
  });
  const raw = makeRaw('raw_1');
  await repo.putRawEntry(raw);
  batch.rawIds.push(raw.raw_id);
  const run = makeRun('run_1', raw.raw_id, created.object_id);
  await repo.putProcessingRun(run);
  batch.runIds.push(run.run_id);

  // Sanity: object is indexed and listed before rollback.
  assert.deepEqual((await repo.query('新建')).map((r) => r.object_id), ['obj_new']);
  assert.equal((await repo.listOps('obj_new')).length, 1);

  await finalizeUndoBatch(repo, batch);
  const result = await rollbackUndoBatch(repo, batch, rollbackOptions());

  assert.deepEqual(result.deletedIds, ['obj_new']);
  assert.deepEqual(result.skippedIds, []);
  assert.deepEqual(result.removedRawIds, ['raw_1']);
  assert.deepEqual(result.removedRunIds, ['run_1']);
  assert.equal(await repo.getObject('obj_new'), null);
  assert.equal((await repo.listOps('obj_new')).length, 0);
  assert.deepEqual(await repo.query('新建'), []);
  assert.deepEqual(
    (await repo.listRelations()).map((r) => `${r.src_id}->${r.dst_id}`),
    ['obj_keep->raw_old']
  );
  assert.equal((await repo.listRawEntries()).length, 0);
  assert.equal((await repo.listProcessingRuns()).length, 0);
});

test('rollback restores an updated object fields, tags, locks and relations', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const original = makeObj({ object_id: 'obj_edit' });
  await repo.putObject(original);
  await repo.putRelation({
    src_id: 'obj_edit',
    dst_id: 'obj_other',
    kind: 'references',
    actor_kind: 'human',
    created_at: '2026-01-01T00:00:00.000Z',
  });

  const batch = createUndoBatch({ id: 'undo_2', text: '把状态改成已付', blobs: [] });
  await recordUndoRelationSnapshot(repo, batch);
  await recordUndoObjectBefore(repo, batch, original.object_id);

  const op: SyncOp = {
    op_id: 'op_edit',
    object_id: 'obj_edit',
    spec_urn: SPEC_URNS.NOTE,
    hlc: '0000000003000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify('被改的标题'),
    created_at: '2026-01-02T00:00:00.000Z',
  };
  const edited = applySyncOp(
    {
      ...original,
      tags: ['原标签', '新标签'],
      raw_entry_ids: ['raw_new'],
    },
    op
  ).object;
  await repo.putObject(edited);
  await repo.appendOp(op);
  await repo.putRelation({
    src_id: 'obj_edit',
    dst_id: 'raw_new',
    kind: 'derived_from',
    actor_kind: 'ai',
    created_at: '2026-01-02T00:00:00.000Z',
  });

  await finalizeUndoBatch(repo, batch);
  const result = await rollbackUndoBatch(repo, batch, rollbackOptions());
  assert.deepEqual(result.restoredIds, ['obj_edit']);
  assert.deepEqual(result.skippedIds, []);

  const restored = await repo.getObject('obj_edit');
  assert.ok(restored);
  assert.deepEqual(restored.payload, original.payload);
  assert.deepEqual(restored.tags, original.tags);
  assert.deepEqual(restored.field_locks, original.field_locks);
  assert.deepEqual(restored.raw_entry_ids, original.raw_entry_ids);
  assert.equal(restored.deleted_at ?? null, null);

  // Rollback ops were appended (traceable) and the added relation removed.
  const ops = await repo.listOps('obj_edit');
  assert.ok(ops.some((o) => o.reason === 'undo:undo_2'));
  const relations = await repo.listRelations();
  assert.deepEqual(
    relations.map((r) => `${r.src_id}->${r.dst_id}:${r.kind}`),
    ['obj_edit->obj_other:references']
  );
});

test('rollback reverses a merge tombstone and restores merged fields', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const source = makeObj({
    object_id: 'obj_source',
    payload: { title: '源对象', content: '源正文' },
  });
  const target = makeObj({
    object_id: 'obj_target',
    payload: { title: '目标对象', content: '' },
  });
  await repo.putObject(source);
  await repo.putObject(target);

  const batch = createUndoBatch({ id: 'undo_merge', text: '把源合并到目标', blobs: [] });
  await recordUndoRelationSnapshot(repo, batch);
  await recordUndoObjectBefore(repo, batch, target.object_id);
  await recordUndoObjectBefore(repo, batch, source.object_id);

  // Simulate merge: fill target content + tombstone source with merged_into.
  const targetOp: SyncOp = {
    op_id: 'op_merge_target',
    object_id: target.object_id,
    spec_urn: target.spec_urn,
    hlc: '0000000003000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'system',
    op_type: 'set',
    path: 'payload.content',
    merge_hint: 'lww',
    value_json: JSON.stringify('源正文'),
    created_at: '2026-01-02T00:00:00.000Z',
  };
  const targetAfter = applySyncOp(target, targetOp).object;
  await repo.putObject(targetAfter);
  await repo.appendOp(targetOp);

  const deleteOp = buildSoftDeleteOp(source, {
    opId: 'op_merge_source',
    hlc: '0000000003000-00001-devA',
    deviceId: 'devA',
    createdAt: '2026-01-02T00:00:01.000Z',
    actorKind: 'system',
    reason: 'merged_into:obj_target',
  });
  const sourceAfter = applySyncOp(source, deleteOp).object;
  await repo.putObject(sourceAfter);
  await repo.appendOp(deleteOp);
  await repo.putRelation({
    src_id: source.object_id,
    dst_id: target.object_id,
    kind: 'merged_into',
    actor_kind: 'system',
    created_at: '2026-01-02T00:00:01.000Z',
  });

  await finalizeUndoBatch(repo, batch);
  const result = await rollbackUndoBatch(repo, batch, rollbackOptions());
  assert.deepEqual(result.restoredIds.sort(), ['obj_source', 'obj_target']);
  assert.deepEqual(result.skippedIds, []);

  const restoredSource = await repo.getObject('obj_source');
  const restoredTarget = await repo.getObject('obj_target');
  assert.ok(restoredSource && restoredTarget);
  assert.equal(restoredSource.deleted_at, null);
  assert.equal(restoredSource.delete_reason, null);
  assert.deepEqual(restoredSource.payload, source.payload);
  assert.deepEqual(restoredTarget.payload, target.payload);
  assert.deepEqual(await repo.listRelations(), []);
});

test('rollback skips objects modified after the submission (concurrency guard)', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const original = makeObj({ object_id: 'obj_race', payload: { title: '原标题', content: '正文' } });
  await repo.putObject(original);

  const batch = createUndoBatch({ id: 'undo_race', text: '改标题', blobs: [] });
  await recordUndoRelationSnapshot(repo, batch);
  await recordUndoObjectBefore(repo, batch, original.object_id);
  const firstOp: SyncOp = {
    op_id: 'op_first',
    object_id: original.object_id,
    spec_urn: original.spec_urn,
    hlc: '0000000003000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: JSON.stringify('第一次改'),
    created_at: '2026-01-02T00:00:00.000Z',
  };
  const firstAfter = applySyncOp(original, firstOp).object;
  await repo.putObject(firstAfter);
  await repo.appendOp(firstOp);
  await finalizeUndoBatch(repo, batch);

  // A later user edit lands before the user clicks「拒绝」.
  const secondOp: SyncOp = {
    ...firstOp,
    op_id: 'op_second',
    hlc: '0000000004000-00000-devA',
    value_json: JSON.stringify('第二次改'),
    created_at: '2026-01-03T00:00:00.000Z',
  };
  const secondAfter = applySyncOp(firstAfter, secondOp).object;
  await repo.putObject(secondAfter);
  await repo.appendOp(secondOp);

  const result = await rollbackUndoBatch(repo, batch, rollbackOptions());
  assert.deepEqual(result.skippedIds, ['obj_race']);
  assert.deepEqual(result.restoredIds, []);
  const current = await repo.getObject('obj_race');
  assert.equal(current?.payload.title, '第二次改');
});
