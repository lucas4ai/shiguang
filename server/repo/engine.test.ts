import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SPEC_URNS,
  VersionConflictError,
  buildAttendeeRelation,
  compareHLC,
  type ExportBundle,
  type ProcessingOutputRef,
  type ProcessingRun,
  type RawEntry,
  type ShiguangObject,
  type SyncOp,
} from '../../packages/core/src/index';
import { ServerRepository } from './engine';
import { PersistentStore } from './store';

/**
 * Behavioural parity suite for `ServerRepository` (ADR-008): the same
 * scenarios asserted against `IndexedDBRepository` in
 * `src/adapters/indexeddb-repo.test.ts` must hold for the server engine.
 */

let counter = 0;

function makeObj(overrides: Partial<ShiguangObject> = {}): ShiguangObject {
  counter += 1;
  const stamp = `2026-01-01T00:00:${String(counter).padStart(2, '0')}.000Z`;
  return {
    object_id: `obj_${counter}`,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: `笔记 ${counter}`, content: `正文 ${counter}` },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: stamp,
    updated_at: stamp,
    ...overrides,
  };
}

function makeRaw(rawId: string, text: string, capturedAt = '2026-01-01T00:00:00.000Z'): RawEntry {
  return {
    raw_id: rawId,
    modality: 'text',
    content_text: text,
    blob_ids: [],
    source_device: 'dev_test',
    source_app: 'test',
    captured_at: capturedAt,
    hlc: '0000000001000-00000-devA',
  };
}

function makeRun(
  runId: string,
  rawId: string,
  outputs: ProcessingOutputRef[],
  created_at = '2026-01-01T00:00:00.000Z'
): ProcessingRun {
  return {
    run_id: runId,
    raw_id: rawId,
    idempotency_key: `${runId}-key`,
    provider: 'builtin',
    model_name: 'test',
    prompt_version: 'v1',
    status: 'succeeded',
    outputs,
    created_at,
  };
}

const dirs: string[] = [];
const repos: ServerRepository[] = [];
function makeDir(label: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `shiguang-engine-${label}-`));
  dirs.push(dir);
  return dir;
}
test.after(async () => {
  for (const repo of repos) {
    await repo.close().catch(() => undefined);
  }
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

function setup(label: string): { repo: ServerRepository; dir: string } {
  const dir = makeDir(label);
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 60_000 }));
  repos.push(repo);
  return { repo, dir };
}

test('query uses the bigram inverted index: CJK, latin, AND, empty term', async () => {
  const { repo } = setup('query');
  const a = makeObj({
    object_id: 'obj_sync',
    payload: { title: '同步协议笔记', content: 'protocol design details' },
  });
  const b = makeObj({
    object_id: 'obj_plan',
    payload: { title: 'weekend plan', content: 'shopping list' },
  });
  await repo.putObject(a);
  await repo.putObject(b);

  assert.deepEqual((await repo.query('同步')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('议笔')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('protocol')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('weekend')).map((r) => r.object_id), ['obj_plan']);

  assert.deepEqual((await repo.query('protocol 同步')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual(await repo.query('protocol shopping'), []);
  assert.deepEqual(await repo.query('zzqqx9'), []);

  const all = await repo.query('');
  assert.deepEqual(all.map((r) => r.object_id), ['obj_plan', 'obj_sync']);
  assert.equal(all[0]!.score, 0);
  assert.deepEqual(all[0]!.matched_fields, []);

  // spec_urn filter
  assert.deepEqual(
    (await repo.query('', { specUrn: SPEC_URNS.TODO })).map((r) => r.object_id),
    []
  );
  assert.deepEqual((await repo.query('note')).map((r) => r.object_id), ['obj_plan', 'obj_sync']);
});

test('query ranks by field weights, then updated_at', async () => {
  const { repo } = setup('rank');
  await repo.putObject(
    makeObj({
      object_id: 'body_hit',
      updated_at: '2026-01-03T00:00:00.000Z',
      payload: { title: '无关标题', content: 'quantum 内容' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'title_hit_old',
      updated_at: '2026-01-01T00:00:00.000Z',
      payload: { title: 'quantum 速记', content: '其他' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'title_hit_new',
      updated_at: '2026-01-02T00:00:00.000Z',
      payload: { title: 'quantum 笔记', content: '其他' },
    })
  );

  const results = await repo.query('quantum');
  assert.deepEqual(results.map((r) => r.object_id), ['title_hit_new', 'title_hit_old', 'body_hit']);
  assert.equal(results[0]!.score, 3);
  assert.deepEqual(results[0]!.matched_fields, ['title']);
  assert.equal(results[2]!.score, 1);
  assert.deepEqual(results[2]!.matched_fields, ['content']);
});

test('history participates only with includeHistory, via run_contributions', async () => {
  const { repo } = setup('history');
  await repo.putRawEntry(makeRaw('raw_replaced', '被改写的原始输入'));
  await repo.putProcessingRun(
    makeRun('run_1', 'raw_replaced', [
      { object_id: 'obj_hist', spec_urn: SPEC_URNS.NOTE, action: 'updated' },
    ])
  );
  const withDirect = makeObj({
    object_id: 'obj_direct',
    raw_entry_ids: ['raw_replaced'],
    payload: { title: '直接来源', content: '正文' },
  });
  await repo.putObject(withDirect);
  const detached = {
    ...withDirect,
    object_id: 'obj_hist',
    raw_entry_ids: [],
    payload: { title: '历史对象', content: '正文' },
  };
  await repo.putObject(detached);

  assert.deepEqual((await repo.query('被改写')).map((r) => r.object_id), []);
  const withHistory = await repo.query('被改写', { includeHistory: true });
  assert.deepEqual(withHistory.map((r) => r.object_id), ['obj_hist']);
  assert.equal(withHistory[0]!.score, 4);
  assert.deepEqual(withHistory[0]!.matched_fields, ['history']);

  const directHits = await repo.query('直接来源', { includeHistory: true });
  assert.equal(directHits.length, 1);
  assert.deepEqual(directHits[0]!.matched_fields, ['title']);
});

test('incremental index maintenance: update and soft-delete keep the index exact', async () => {
  const { repo } = setup('incremental');
  const obj = makeObj({ object_id: 'obj_u', payload: { title: '旧标题协议', content: 'body' } });
  await repo.putObject(obj);
  assert.deepEqual((await repo.query('旧标题')).map((r) => r.object_id), ['obj_u']);

  await repo.putObject({ ...obj, payload: { title: '新标题', content: 'body' } });
  assert.deepEqual(await repo.query('旧标题'), []);
  assert.deepEqual((await repo.query('新标题')).map((r) => r.object_id), ['obj_u']);

  await repo.putObject({
    ...obj,
    payload: { title: '新标题', content: 'body' },
    deleted_at: '2026-01-04T00:00:00.000Z',
  });
  assert.deepEqual(await repo.query('新标题'), []);
  assert.deepEqual(await repo.query(''), []);
  assert.equal(await repo.getDoc('obj_u'), null);

  await repo.putObject({
    ...obj,
    payload: { title: '新标题', content: 'body' },
    deleted_at: null,
    restored_at: '2026-01-05T00:00:00.000Z',
  });
  assert.deepEqual((await repo.query('新标题')).map((r) => r.object_id), ['obj_u']);
});

test('getDoc returns the stored doc; removeDoc cleans doc + postings', async () => {
  const { repo } = setup('doc');
  const obj = makeObj({ object_id: 'obj_g', payload: { title: 'getDoc 检索', content: '' } });
  await repo.putObject(obj);
  const doc = await repo.getDoc('obj_g');
  assert.ok(doc);
  assert.equal(doc!.object_id, 'obj_g');
  await repo.removeDoc('obj_g');
  assert.equal(await repo.getDoc('obj_g'), null);
  assert.deepEqual(await repo.query('getdoc'), []);
  assert.deepEqual(await repo.query('检索'), []);
});

test('exact CJK phrase bonus resolves bigram false positives', async () => {
  const { repo } = setup('phrase');
  await repo.putObject(
    makeObj({ object_id: 'false_positive', payload: { title: '时间管理方案 理法', content: '' } })
  );
  await repo.putObject(
    makeObj({ object_id: 'exact', payload: { title: '时间管理法笔记', content: '' } })
  );
  const hits = await repo.query('时间管理法');
  assert.deepEqual(hits.map((h) => h.object_id), ['exact', 'false_positive']);
  assert.ok(hits[0]!.score - hits[1]!.score === 3);
});

test('putProcessingRun is idempotent and diffs outputs incrementally', async () => {
  const { repo } = setup('runs');
  await repo.putRawEntry(makeRaw('raw_a', '第一次解析的原始输入'));
  const outputs = [{ object_id: 'obj_p', spec_urn: SPEC_URNS.NOTE, action: 'created' as const }];
  const run = makeRun('run_p', 'raw_a', outputs, '2026-01-01T00:00:00.000Z');

  await repo.putProcessingRun({ ...run, status: 'running', outputs: [] });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', content: '' } }));
  assert.deepEqual(await repo.query('第一次解析'), []);

  await repo.putProcessingRun({ ...run, status: 'succeeded', outputs });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', content: '' } }));
  const hits = await repo.query('第一次解析', { includeHistory: true });
  assert.deepEqual(hits.map((r) => r.object_id), ['obj_p']);

  await repo.putProcessingRun({ ...run, status: 'succeeded', outputs });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', content: '' } }));
  const hits2 = await repo.query('第一次解析', { includeHistory: true });
  assert.deepEqual(hits2.map((r) => r.object_id), ['obj_p']);
  assert.equal(hits2[0]!.history_text?.length, 1);
});

test('rollback channels: deleteProcessingRun / deleteRawEntry roll back contributions', async () => {
  const { repo } = setup('rollback');
  await repo.putRawEntry(makeRaw('raw_r', '被撤销的原始输入'));
  await repo.putProcessingRun(
    makeRun('run_r', 'raw_r', [
      { object_id: 'obj_before', spec_urn: SPEC_URNS.NOTE, action: 'created' },
    ])
  );
  await repo.putObject(makeObj({ object_id: 'obj_before', raw_entry_ids: [] }));
  assert.deepEqual(
    (await repo.query('被撤销', { includeHistory: true })).map((r) => r.object_id),
    ['obj_before']
  );

  // A second run contributes the same raw to another object; rolling it back
  // must drop that contribution.
  await repo.putProcessingRun(
    makeRun('run_r2', 'raw_r', [
      { object_id: 'obj_later', spec_urn: SPEC_URNS.NOTE, action: 'created' },
    ])
  );
  await repo.deleteProcessingRun('run_r2');
  await repo.putObject(makeObj({ object_id: 'obj_later', raw_entry_ids: [] }));
  assert.deepEqual(
    (await repo.query('被撤销', { includeHistory: true })).map((r) => r.object_id),
    ['obj_before']
  );
  assert.equal((await repo.listProcessingRuns('raw_r')).length, 1);

  // deleteRawEntry removes the raw row and its contribution: a new object
  // derived from the removed raw no longer gains history text.
  await repo.deleteRawEntry('raw_r');
  assert.deepEqual(await repo.listRawEntries(), []);
  await repo.putObject(makeObj({ object_id: 'obj_after_delete', raw_entry_ids: [] }));
  assert.deepEqual(
    (await repo.query('被撤销', { includeHistory: true })).map((r) => r.object_id),
    ['obj_before']
  );
});

test('deleteProcessingRun keeps contributions still produced by another run of the same raw', async () => {
  const { repo } = setup('rollback-shared');
  await repo.putRawEntry(makeRaw('raw_shared', '共享原始输入'));
  const outputs = [{ object_id: 'obj_s', spec_urn: SPEC_URNS.NOTE, action: 'created' as const }];
  await repo.putProcessingRun(makeRun('run_a', 'raw_shared', outputs));
  await repo.putProcessingRun(makeRun('run_b', 'raw_shared', outputs));
  await repo.deleteProcessingRun('run_a');
  await repo.putObject(makeObj({ object_id: 'obj_s2', raw_entry_ids: [] }));
  // run_b still contributes raw_shared to obj_s (not to obj_s2), so obj_s2 has no history
  assert.deepEqual(
    (await repo.query('共享原始输入', { includeHistory: true })).map((r) => r.object_id),
    []
  );
  await repo.putObject(makeObj({ object_id: 'obj_s', raw_entry_ids: [] }));
  assert.deepEqual(
    (await repo.query('共享原始输入', { includeHistory: true })).map((r) => r.object_id),
    ['obj_s']
  );
});

test('rebuildAll repairs search docs and re-derives history; skips deleted', async () => {
  const { repo } = setup('rebuild');
  await repo.putRawEntry(makeRaw('raw_hist', '重建后仍可见的历史'));
  await repo.putProcessingRun(
    makeRun('run_hist', 'raw_hist', [
      { object_id: 'obj_r', spec_urn: SPEC_URNS.NOTE, action: 'updated' },
    ])
  );
  const obj = makeObj({ object_id: 'obj_r', payload: { title: '重建标题', content: '正文内容' } });
  await repo.putObject(obj);
  assert.deepEqual((await repo.query('重建')).length, 1);

  // Simulate index drift: drop the doc/index rows via public API, then rebuild.
  await repo.removeDoc('obj_r');
  assert.deepEqual(await repo.query('重建'), []);

  const count = await repo.rebuildAll([obj]);
  assert.equal(count, 1);
  assert.deepEqual((await repo.query('重建')).map((r) => r.object_id), ['obj_r']);
  const historyHits = await repo.query('重建后仍可见', { includeHistory: true });
  assert.deepEqual(historyHits.map((r) => r.object_id), ['obj_r']);

  const deleted = makeObj({ object_id: 'obj_deleted', deleted_at: '2026-01-06T00:00:00.000Z' });
  const count2 = await repo.rebuildAll([obj, deleted]);
  assert.equal(count2, 1);
  assert.equal((await repo.query('重建')).length, 1);
  assert.deepEqual(await repo.query('obj_deleted'), []);
});

test('hardDeleteObject removes object, ops, relations, contributions, embeddings and index rows', async () => {
  const { repo } = setup('hard-delete');
  await repo.putRawEntry(makeRaw('raw_h', '硬删除的原始输入'));
  await repo.putProcessingRun(
    makeRun('run_h', 'raw_h', [{ object_id: 'obj_h', spec_urn: SPEC_URNS.NOTE, action: 'created' }])
  );
  const obj = makeObj({ object_id: 'obj_h', payload: { title: '硬删除对象', content: '' } });
  await repo.putObject(obj);
  await repo.appendOp({
    op_id: 'op_h',
    object_id: 'obj_h',
    spec_urn: SPEC_URNS.NOTE,
    hlc: '0000000001001-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'add',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: '"硬删除对象"',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.putSnapshot({
    snapshot_id: 'snap_h',
    object_id: 'obj_h',
    through_hlc: obj.version_hlc,
    payload_json: JSON.stringify(obj.payload),
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.putRelation({
    src_id: 'obj_h',
    dst_id: 'obj_other',
    kind: 'references',
    actor_kind: 'human',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.putRelation({
    src_id: 'obj_other',
    dst_id: 'obj_h',
    kind: 'references',
    actor_kind: 'human',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.putEmbedding({
    object_id: 'obj_h',
    vector: [0.25, 0.5],
    model: 'test',
    dimension: 2,
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  assert.equal((await repo.query('硬删除')).length, 1);

  await repo.hardDeleteObject('obj_h');

  assert.equal(await repo.getObject('obj_h'), null);
  assert.deepEqual(await repo.listOps('obj_h'), []);
  assert.deepEqual(await repo.listRelations(), []);
  assert.equal(await repo.getEmbedding('obj_h'), null);
  assert.equal(await repo.getDoc('obj_h'), null);
  assert.deepEqual(await repo.query('硬删除'), []);
  // snapshots are audit history keyed by snapshot_id and stay untouched
  assert.equal((await repo.listSnapshots('obj_h')).length, 1);
});

test('relations dedupe by natural key and deleteRelation removes only the targeted pair', async () => {
  const { repo } = setup('relations');
  const first = buildAttendeeRelation('obj_event_1', 'obj_contact_a', 'human', '2026-12-25T01:00:00.000Z');
  const second = buildAttendeeRelation('obj_event_1', 'obj_contact_b', 'human', '2026-12-25T02:00:00.000Z');
  const otherKind = {
    src_id: 'obj_event_1',
    dst_id: 'obj_contact_a',
    kind: 'references' as const,
    actor_kind: 'human' as const,
    created_at: '2026-12-25T03:00:00.000Z',
  };
  await repo.putRelation(first);
  await repo.putRelation({ ...first, created_at: '2026-12-25T04:00:00.000Z' });
  await repo.putRelation(second);
  await repo.putRelation(otherKind);

  const before = await repo.listRelations('obj_event_1');
  const attendees = before.filter((r) => r.kind === 'attendee');
  assert.equal(attendees.length, 2);
  assert.equal(
    attendees.find((r) => r.dst_id === 'obj_contact_a')?.created_at,
    '2026-12-25T04:00:00.000Z'
  );

  await repo.deleteRelation({ src_id: 'obj_event_1', dst_id: 'obj_contact_a', kind: 'attendee' });
  const after = await repo.listRelations('obj_event_1');
  assert.deepEqual(
    after.filter((r) => r.kind === 'attendee').map((r) => r.dst_id),
    ['obj_contact_b']
  );
  assert.ok(after.some((r) => r.dst_id === 'obj_contact_a' && r.kind === 'references'));
  await repo.deleteRelation({ src_id: 'obj_event_1', dst_id: 'obj_missing', kind: 'attendee' });
  assert.equal((await repo.listRelations('obj_event_1')).length, 2);
});

test('listObjects filters deleted / spec and sorts by updated_at desc', async () => {
  const { repo } = setup('lists');
  await repo.putObject(
    makeObj({ object_id: 'obj_old', updated_at: '2026-01-01T00:00:00.000Z', payload: { title: '旧', content: '' } })
  );
  await repo.putObject(
    makeObj({
      object_id: 'obj_new',
      updated_at: '2026-01-03T00:00:00.000Z',
      spec_urn: SPEC_URNS.TODO,
      payload: { title: '新待办', status: 'open' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'obj_deleted',
      updated_at: '2026-01-02T00:00:00.000Z',
      deleted_at: '2026-01-04T00:00:00.000Z',
      payload: { title: '已删', content: '' },
    })
  );
  assert.deepEqual((await repo.listObjects()).map((o) => o.object_id), ['obj_new', 'obj_old']);
  assert.deepEqual(
    (await repo.listObjects({ includeDeleted: true })).map((o) => o.object_id),
    ['obj_new', 'obj_deleted', 'obj_old']
  );
  assert.deepEqual(
    (await repo.listObjects({ specUrn: SPEC_URNS.TODO })).map((o) => o.object_id),
    ['obj_new']
  );
});

test('blobs: put, get, list, purge clears data_url and marks purged', async () => {
  const { repo } = setup('blobs');
  await repo.putBlob({
    blob_id: 'blob:1',
    mime_type: 'image/png',
    size_bytes: 1234,
    data_url: 'data:image/png;base64,AAAA',
    local_state: 'present',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  assert.equal((await repo.getBlob('blob:1'))?.size_bytes, 1234);
  await repo.purgeBlob('blob:1');
  const purged = await repo.getBlob('blob:1');
  assert.equal(purged?.local_state, 'purged');
  assert.equal(purged?.size_bytes, 0);
  assert.equal(purged?.data_url, undefined);
  await repo.purgeBlob('blob:missing'); // no-op
  assert.equal((await repo.listBlobs()).length, 1);
});

test('ops, snapshots, activity logs, embeddings and custom specs round-trip with sorting', async () => {
  const { repo } = setup('stores');
  await repo.appendOp({
    op_id: 'op_1',
    object_id: 'obj_x',
    spec_urn: SPEC_URNS.NOTE,
    hlc: '0000000001000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'add',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: '"a"',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.appendOp({
    op_id: 'op_2',
    object_id: 'obj_x',
    spec_urn: SPEC_URNS.NOTE,
    hlc: '0000000002000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'add',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: '"b"',
    created_at: '2026-01-02T00:00:00.000Z',
  });
  await repo.appendOp({
    op_id: 'op_3',
    object_id: 'obj_y',
    spec_urn: SPEC_URNS.NOTE,
    hlc: '0000000001500-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'add',
    path: 'payload.title',
    merge_hint: 'lww',
    value_json: '"c"',
    created_at: '2026-01-01T12:00:00.000Z',
  });
  assert.deepEqual((await repo.listOps()).map((o) => o.op_id), ['op_2', 'op_3', 'op_1']);
  assert.deepEqual((await repo.listOps('obj_y')).map((o) => o.op_id), ['op_3']);

  await repo.putSnapshot({
    snapshot_id: 'snap_old',
    object_id: 'obj_x',
    through_hlc: '0000000001000-00000-devA',
    payload_json: '{}',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.putSnapshot({
    snapshot_id: 'snap_new',
    object_id: 'obj_x',
    through_hlc: '0000000002000-00000-devA',
    payload_json: '{}',
    created_at: '2026-01-02T00:00:00.000Z',
  });
  assert.deepEqual((await repo.listSnapshots('obj_x')).map((s) => s.snapshot_id), [
    'snap_new',
    'snap_old',
  ]);

  await repo.putActivityLog({
    log_id: 'log_1',
    kind: 'search',
    created_at: '2026-12-24T10:00:00.000Z',
    actor_kind: 'human',
    text: 'FTS5',
    scope: 'search',
    hit_count: 4,
    triggered_ai: false,
  });
  const logs = await repo.listActivityLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0]!.hit_count, 4);

  assert.equal(await repo.getEmbedding('obj_e'), null);
  await repo.putEmbedding({
    object_id: 'obj_e',
    vector: [0.1, 0.2],
    model: 'test',
    dimension: 2,
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  assert.deepEqual((await repo.getEmbedding('obj_e'))?.vector, [0.1, 0.2]);
  assert.equal((await repo.listEmbeddings()).length, 1);

  await repo.putCustomSpec({
    spec_urn: 'urn:shiguang:object:custom:books:1',
    title: '藏书',
    schema_version: '1.0.0',
    payload_schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
    search_index: { title_field: 'title', body_fields: [], facet_fields: [], sort_default: 'updated_at_desc' },
    merge_rules: [],
  } as never);
  await repo.putCustomSpec({
    spec_urn: 'urn:shiguang:object:custom:albums:1',
    title: '相册',
    schema_version: '1.0.0',
    payload_schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
    search_index: { title_field: 'title', body_fields: [], facet_fields: [], sort_default: 'updated_at_desc' },
    merge_rules: [],
  } as never);
  assert.deepEqual((await repo.listCustomSpecs()).map((s) => s.spec_urn), [
    'urn:shiguang:object:custom:albums:1',
    'urn:shiguang:object:custom:books:1',
  ]);
  await repo.removeCustomSpec('urn:shiguang:object:custom:books:1');
  assert.deepEqual((await repo.listCustomSpecs()).map((s) => s.spec_urn), [
    'urn:shiguang:object:custom:albums:1',
  ]);
});

test('exportBundle / importBundle round-trip; malformed bundle rejected before any write', async () => {
  const { repo } = setup('bundle');
  await repo.putObject(
    makeObj({ object_id: 'obj_exp', payload: { title: '导出对象', content: '正文' } })
  );
  const bundle = await repo.exportBundle('dev_export');
  assert.equal(bundle.format, 'shiguang-export-v1');
  assert.equal(bundle.device_id, 'dev_export');
  assert.equal(bundle.objects.length, 1);

  const { repo: target } = setup('bundle-target');
  const result = await target.importBundle(bundle);
  assert.equal(result.objects, 1);
  assert.equal((await target.getObject('obj_exp'))?.payload.title, '导出对象');
  assert.deepEqual((await target.query('导出对象')).map((r) => r.object_id), ['obj_exp']);

  // Rejected bundle must not write anything (the old code wiped the index).
  const emptyBundle: ExportBundle = {
    ...bundle,
    objects: [],
  };
  await assert.rejects(() => target.importBundle(emptyBundle), /导入包校验失败/);
  assert.equal((await target.getObject('obj_exp'))?.payload.title, '导出对象');
  assert.deepEqual((await target.query('导出对象')).map((r) => r.object_id), ['obj_exp']);
});

test('importBundle normalizes legacy payload fields (parity with IndexedDB path)', async () => {
  const { repo } = setup('legacy');
  const legacyBundle = {
    format: 'shiguang-export-v1' as const,
    exported_at: '2026-01-01T00:00:00.000Z',
    device_id: 'dev_legacy',
    raw_entries: [],
    blobs: [],
    processing_runs: [],
    objects: [
      {
        object_id: 'obj_import_note',
        spec_urn: SPEC_URNS.NOTE,
        schema_version: '1.3.0',
        raw_entry_ids: [],
        tags: [],
        privacy: { local_only: false, allow_vector: true },
        payload: { title: '导入笔记', body_md: '旧字段正文', note_status: 'writing', pinned: true },
        field_locks: {},
        version_hlc: '0000000001000-00000-devA',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    ],
    relations: [],
    sync_ops: [],
    snapshots: [],
  };
  const result = await repo.importBundle(legacyBundle as never);
  assert.equal(result.objects, 1);
  const note = await repo.getObject('obj_import_note');
  assert.equal(note?.payload.content, '旧字段正文');
  assert.equal(note?.payload.status, 'writing');
  assert.deepEqual((await repo.query('旧字段正文')).map((r) => r.object_id), ['obj_import_note']);
});

test('resetAll wipes every collection', async () => {
  const { repo } = setup('reset');
  await repo.putObject(makeObj({ object_id: 'obj_r1', payload: { title: '将被清空', content: '' } }));
  await repo.setMeta('seeded_v1', true);
  await repo.resetAll();
  assert.deepEqual(await repo.listObjects({ includeDeleted: true }), []);
  assert.deepEqual(await repo.query(''), []);
  assert.equal(await repo.getMeta('seeded_v1'), null);
  assert.deepEqual(await repo.listOps(), []);
});

test('persistence: flushed data survives a repository restart, index included', async () => {
  const dir = makeDir('restart');
  const first = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 60_000 }));
  await first.putObject(
    makeObj({ object_id: 'obj_persist', payload: { title: '重启后仍在', content: 'durable' } })
  );
  await first.setMeta('seeded_v1', true);
  await first.close();

  // Second boot: brand new store + repository pointed at the same directory.
  const second = new ServerRepository(new PersistentStore({ dataDir: dir }));
  repos.push(second);
  const object = await second.getObject('obj_persist');
  assert.equal(object?.payload.title, '重启后仍在');
  assert.equal(await second.getMeta('seeded_v1'), true);
  assert.deepEqual((await second.query('durable')).map((r) => r.object_id), ['obj_persist']);
  assert.deepEqual((await second.query('重启后')).map((r) => r.object_id), ['obj_persist']);
  assert.equal(second.stats().collections.search_docs, 1);
  await second.close();
});

test('incremental index stays equivalent to rebuildAll across 200 writes', async () => {
  const { repo } = setup('equivalence');
  const objects = new Map<string, ShiguangObject>();
  let seed = 0x2f6e2b1;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const words = ['工作', '周会', '项目', '笔记', '索引', '同步', '协议', 'alpha', 'beta'];
  const pick = (): string => words[Math.floor(rnd() * words.length)]!;
  for (let i = 0; i < 30; i += 1) {
    const obj = makeObj({
      object_id: `obj_eq_${i}`,
      payload: { title: `${pick()} ${pick()}`, content: `${pick()} seed ${i}` },
    });
    objects.set(obj.object_id, obj);
    await repo.putObject(obj);
  }
  for (let step = 0; step < 170; step += 1) {
    const id = `obj_eq_${Math.floor(rnd() * 30)}`;
    const current = objects.get(id)!;
    const roll = rnd();
    if (roll < 0.6) {
      const next: ShiguangObject = {
        ...current,
        payload: { title: `${pick()} ${pick()}`, content: `${pick()} step ${step}` },
        updated_at: new Date(Date.UTC(2026, 1, 1, 0, 0, step)).toISOString(),
      };
      objects.set(id, next);
      await repo.putObject(next);
    } else if (roll < 0.8) {
      const deleted: ShiguangObject = {
        ...current,
        deleted_at: '2026-02-02T00:00:00.000Z',
      };
      objects.set(id, deleted);
      await repo.putObject(deleted);
    } else {
      const restored: ShiguangObject = { ...current };
      delete (restored as unknown as Record<string, unknown>).deleted_at;
      delete (restored as unknown as Record<string, unknown>).restored_at;
      objects.set(id, restored);
      await repo.putObject(restored);
    }
  }
  const { repo: rebuilt } = setup('equivalence-rebuild');
  await rebuilt.rebuildAll(Array.from(objects.values()));
  for (const term of ['工作', '周会', '协议', 'alpha', '工作 周会', '索引 项目', 'zzz']) {
    const a = await repo.query(term);
    const b = await rebuilt.query(term);
    assert.deepEqual(
      b.map((r) => [r.object_id, r.score, r.matched_fields]),
      a.map((r) => [r.object_id, r.score, r.matched_fields]),
      `query mismatch for ${term}`
    );
  }
});

test('meta get/set round-trips arbitrary JSON (including null values)', async () => {
  const { repo } = setup('meta');
  assert.equal(await repo.getMeta('missing'), null);
  await repo.setMeta('ai_settings', { provider: 'gemini', model: 'x' });
  assert.deepEqual(await repo.getMeta('ai_settings'), { provider: 'gemini', model: 'x' });
  await repo.setMeta('empty', null);
  assert.equal(await repo.getMeta('empty'), null);
});

test('F-05 optimistic concurrency: stale expected version conflicts; merge_ops merges fields monotonically and idempotently', async () => {
  const { repo } = setup('f05');
  const base = makeObj({
    object_id: 'obj_f05',
    version_hlc: '0000000001000-00000-devA',
    payload: { title: '并发标题', content: '初始正文', summary: '旧摘要' },
  });
  await repo.putObject(base);
  const first = {
    ...base,
    payload: { title: '并发标题', content: 'A 写入正文', summary: '旧摘要' },
    version_hlc: '0000000002000-00000-devA',
  };
  await repo.putObject(first, { expectedVersionHlc: base.version_hlc });
  await assert.rejects(
    () =>
      repo.putObject(
        {
          ...base,
          payload: { title: '并发标题', content: 'B 过期写入', summary: '旧摘要' },
          version_hlc: '0000000002001-00000-devB',
        },
        { expectedVersionHlc: base.version_hlc }
      ),
    (err: unknown) => {
      assert.ok(err instanceof VersionConflictError);
      assert.equal(err.current?.version_hlc, first.version_hlc);
      return true;
    }
  );
  assert.equal((await repo.getObject('obj_f05'))?.payload.content, 'A 写入正文');

  const opContent: SyncOp = {
    op_id: 'op_f05_content',
    object_id: 'obj_f05',
    spec_urn: base.spec_urn,
    hlc: '0000000003000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.content',
    merge_hint: 'lww',
    value_json: JSON.stringify('合并后的正文'),
    created_at: '2026-01-01T00:00:03.000Z',
  };
  await repo.putObject(first, { mode: 'merge_ops', ops: [opContent] });
  const afterFirst = await repo.getObject('obj_f05');
  assert.equal(afterFirst?.payload.content, '合并后的正文');
  assert.equal(afterFirst?.payload.summary, '旧摘要');
  assert.ok(compareHLC(afterFirst!.version_hlc, first.version_hlc) > 0);

  const opSummary: SyncOp = {
    op_id: 'op_f05_summary',
    object_id: 'obj_f05',
    spec_urn: base.spec_urn,
    hlc: '0000000004000-00000-devB',
    device_id: 'devB',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.summary',
    merge_hint: 'lww',
    value_json: JSON.stringify('B 的摘要'),
    created_at: '2026-01-01T00:00:04.000Z',
  };
  await repo.putObject(first, { mode: 'merge_ops', ops: [opSummary] });
  const afterSecond = await repo.getObject('obj_f05');
  assert.equal(afterSecond?.payload.content, '合并后的正文');
  assert.equal(afterSecond?.payload.summary, 'B 的摘要');
  assert.ok(compareHLC(afterSecond!.version_hlc, afterFirst!.version_hlc) > 0);

  // Replaying the same op_id is idempotent (no version bump, ops not duplicated).
  await repo.putObject(first, { mode: 'merge_ops', ops: [opSummary] });
  const afterReplay = await repo.getObject('obj_f05');
  assert.equal(afterReplay?.version_hlc, afterSecond?.version_hlc);
  assert.equal((await repo.listOps('obj_f05')).length, 2);
  await assert.rejects(
    () =>
      repo.putObject(first, {
        mode: 'merge_ops',
        ops: [opSummary],
        expectedVersionHlc: first.version_hlc,
      }),
    VersionConflictError
  );
});

test('F-06 startup self-check repairs deleted inverted_index.json + doc_tokens.json and recovers 100% recall', async () => {
  const dir = makeDir('f06-heal');
  const first = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 60_000 }));
  await first.putObject(
    makeObj({
      object_id: 'obj_f06_a',
      payload: { title: '检索恢复标题', content: '索引漂移恢复正文' },
    })
  );
  await first.putObject(
    makeObj({ object_id: 'obj_f06_b', payload: { title: '第二条笔记', content: '另一条正文内容' } })
  );
  const baselineAll = (await first.query('')).map((r) => r.object_id);
  const baselineHits = (await first.query('索引漂移')).map((r) => r.object_id);
  await first.close();

  assert.equal(fs.existsSync(path.join(dir, 'inverted_index.json')), true);
  assert.equal(fs.existsSync(path.join(dir, 'doc_tokens.json')), true);
  fs.rmSync(path.join(dir, 'inverted_index.json'));
  fs.rmSync(path.join(dir, 'doc_tokens.json'));

  const second = new ServerRepository(new PersistentStore({ dataDir: dir }));
  repos.push(second);
  const stats = second.stats();
  assert.equal(stats.derived_consistent, true);
  assert.ok(stats.drift_repaired_count > 0);
  assert.equal(typeof stats.last_drift_repair_at, 'string');
  assert.equal(stats.collections.doc_tokens, 2);
  assert.deepEqual((await second.query('索引漂移')).map((r) => r.object_id), baselineHits);
  assert.deepEqual((await second.query('')).map((r) => r.object_id), baselineAll);
  await second.close();

  // Third boot with a healthy index reports no drift and no writes.
  const third = new ServerRepository(new PersistentStore({ dataDir: dir }));
  repos.push(third);
  const check = third.verifyDerivedState();
  assert.equal(check.driftDetected, false);
  assert.equal(third.stats().drift_repaired_count, 0);
  await third.close();
});

test('F-06 steady-state self-check samples 50 objects well under 50ms with no drift', async () => {
  const { repo } = setup('f06-steady');
  for (let i = 0; i < 80; i += 1) {
    await repo.putObject(
      makeObj({
        object_id: `obj_f06_${i}`,
        payload: { title: `稳态对象 ${i}`, content: `正文内容 ${i}` },
        updated_at: `2026-01-01T00:${String(i).padStart(2, '0')}:00.000Z`,
      })
    );
  }
  const check = repo.verifyDerivedState();
  assert.equal(check.driftDetected, false);
  assert.equal(check.sampleSize, 50);
  assert.ok(check.durationMs < 50, `self-check took ${check.durationMs}ms`);
});

test('raw entries list tolerates rows missing captured_at and fills it on write (P0-8)', async () => {
  const { repo } = setup('raw-robust');
  await repo.putRawEntry(makeRaw('raw_ok', '正常原始输入', '2026-01-02T00:00:00.000Z'));
  // 契约只做主键形状校验：历史数据可能没有 captured_at，列表不得整表 502。
  await repo.putRawEntry({
    raw_id: 'raw_legacy',
    modality: 'text',
    content_text: '历史脏数据',
    blob_ids: [],
    source_device: 'dev_test',
    source_app: 'test',
    hlc: '0000000001000-00000-devA',
  } as unknown as RawEntry);
  const list = await repo.listRawEntries();
  assert.deepEqual(list.map((r) => r.raw_id).sort(), ['raw_legacy', 'raw_ok']);
  // 缺失的 captured_at 在写入口补成 ISO 时间，排序与历史时间轴始终可比。
  const legacy = list.find((r) => r.raw_id === 'raw_legacy');
  assert.match(String(legacy?.captured_at), /^\d{4}-\d{2}-\d{2}T/);
});
