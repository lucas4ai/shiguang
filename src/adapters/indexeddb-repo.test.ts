import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  VersionConflictError,
  buildAttendeeRelation,
  type AiDebugLog,
  type ExportBundle,
  type ProcessingOutputRef,
  type ProcessingRun,
  type RawEntry,
  type SearchDoc,
  type ShiguangObject,
  type SyncOp,
} from '@shiguang/core';
import { IndexedDBRepository } from './indexeddb-repo';
import { MOCK_DB_NAME, installIndexedDBMock } from './indexeddb-mock';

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

async function openRawDatabase(version: number, setup?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
  const req = indexedDB.open(MOCK_DB_NAME, version);
  return new Promise((resolve, reject) => {
    req.onupgradeneeded = () => setup?.(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('mock open failed'));
  });
}

function rawPut(db: IDBDatabase, storeName: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value as Record<string, unknown>);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('mock put failed'));
  });
}

function rawClear(db: IDBDatabase, storeName: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('mock clear failed'));
  });
}

test('query uses the bigram inverted index: CJK, latin, AND, empty term', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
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

  // CJK bigram recall without typing the full substring
  assert.deepEqual((await repo.query('同步')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('议笔')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('protocol')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('weekend')).map((r) => r.object_id), ['obj_plan']);

  // multi-word AND across latin + bigram tokens
  assert.deepEqual((await repo.query('protocol 同步')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual(await repo.query('protocol shopping'), []);

  // unknown token
  assert.deepEqual(await repo.query('zzqqx9'), []);

  // empty term: everything, newest first (b was written later)
  const all = await repo.query('');
  assert.deepEqual(all.map((r) => r.object_id), ['obj_plan', 'obj_sync']);
  assert.equal(all[0]!.score, 0);
  assert.deepEqual(all[0]!.matched_fields, []);

  // spec field recall via spec_urn tokens (equal score -> newest first)
  assert.deepEqual((await repo.query('note')).map((r) => r.object_id), ['obj_plan', 'obj_sync']);
});

test('query ranks by field weights, then updated_at', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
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
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putRawEntry(makeRaw('raw_replaced', '被改写的原始输入'));

  // run contributes raw_replaced to obj_hist, then the object drops the raw id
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

  // default search ignores history_text
  assert.deepEqual((await repo.query('被改写')).map((r) => r.object_id), []);
  const withHistory = await repo.query('被改写', { includeHistory: true });
  assert.deepEqual(withHistory.map((r) => r.object_id), ['obj_hist']);
  // two bigram tokens (被改, 改写) each hit history at weight 0.5 -> 1.0,
  // plus +3 exact CJK phrase bonus for the 3-char run 被改写
  assert.equal(withHistory[0]!.score, 4);
  assert.deepEqual(withHistory[0]!.matched_fields, ['history']);

  // raw still attached directly is NOT history
  const directHits = await repo.query('直接来源', { includeHistory: true });
  assert.equal(directHits.length, 1);
  assert.deepEqual(directHits[0]!.matched_fields, ['title']);
});

test('incremental index maintenance: update and soft-delete keep the index exact', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const obj = makeObj({ object_id: 'obj_u', payload: { title: '旧标题协议', content: 'body' } });
  await repo.putObject(obj);
  assert.deepEqual((await repo.query('旧标题')).map((r) => r.object_id), ['obj_u']);

  await repo.putObject({ ...obj, payload: { title: '新标题', content: 'body' } });
  assert.deepEqual(await repo.query('旧标题'), []);
  assert.deepEqual((await repo.query('新标题')).map((r) => r.object_id), ['obj_u']);

  // soft delete removes the doc AND its postings
  await repo.putObject({ ...obj, payload: { title: '新标题', content: 'body' }, deleted_at: '2026-01-04T00:00:00.000Z' });
  assert.deepEqual(await repo.query('新标题'), []);
  assert.deepEqual(await repo.query(''), []);
  assert.equal(await repo.getDoc('obj_u'), null);

  // restore re-indexes
  await repo.putObject({ ...obj, payload: { title: '新标题', content: 'body' }, deleted_at: null, restored_at: '2026-01-05T00:00:00.000Z' });
  assert.deepEqual((await repo.query('新标题')).map((r) => r.object_id), ['obj_u']);
});

test('getDoc returns the stored doc; removeDoc cleans doc + postings', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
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

test('putObject history maintenance stays O(1): no full-table getAll as K grows', async () => {
  const getAllCounts: Record<string, number> = {};
  installIndexedDBMock({
    onOperation: (op, storeName) => {
      if (op === 'getAll') getAllCounts[storeName] = (getAllCounts[storeName] ?? 0) + 1;
    },
  });
  const repo = new IndexedDBRepository();

  const writeObject = async (i: number) => {
    await repo.putRawEntry(makeRaw(`raw_${i}`, `原始输入 ${i}`));
    await repo.putProcessingRun(
      makeRun(`run_${i}`, `raw_${i}`, [
        { object_id: `obj_${i}`, spec_urn: SPEC_URNS.NOTE, action: 'created' },
      ])
    );
    await repo.putObject(
      makeObj({ object_id: `obj_${i}`, payload: { title: `待办条目 ${i}`, content: `内容 ${i}` } })
    );
  };

  const K = 20;
  for (let i = 0; i < K; i += 1) await writeObject(i);
  // self-heal may getAll once on first open (flag build); snapshot and write more
  const runsBefore = getAllCounts['processing_runs'] ?? 0;
  const rawsBefore = getAllCounts['raw_entries'] ?? 0;
  const searchDocsBefore = getAllCounts['search_docs'] ?? 0;

  const extra = 30;
  for (let i = K; i < K + extra; i += 1) await writeObject(i);

  assert.equal((getAllCounts['processing_runs'] ?? 0) - runsBefore, 0, 'putProcessingRun must not scan runs');
  assert.equal((getAllCounts['raw_entries'] ?? 0) - rawsBefore, 0, 'collectHistoryEntries must point-fetch raws');
  assert.equal((getAllCounts['search_docs'] ?? 0) - searchDocsBefore, 0, 'query must not getAll search_docs');

  // every object is retrievable through the index
  const results = await repo.query('待办');
  assert.equal(results.length, K + extra);
  const tokens = results.map((r) => r.score);
  assert.ok(tokens.every((score) => score >= 3));
});

test('v1 database self-heals: inverted index rebuilt once from search_docs', async () => {
  installIndexedDBMock();
  // Simulate an upgraded v1 database that only has search_docs (+ meta).
  await openRawDatabase(1, (db) => {
    db.createObjectStore('search_docs', { keyPath: 'object_id' });
    db.createObjectStore('meta', { keyPath: 'key' });
  });
  const db1 = await openRawDatabase(1);
  const legacyDoc: SearchDoc = {
    object_id: 'obj_legacy',
    spec_urn: SPEC_URNS.NOTE,
    title: '遗留笔记 legacy doc',
    body: '老库升级后的内容',
    facets: {},
    media_refs: [],
    tags: [],
    updated_at: '2025-12-01T00:00:00.000Z',
  };
  await rawPut(db1, 'search_docs', legacyDoc);

  const repo = new IndexedDBRepository();
  assert.deepEqual((await repo.query('legacy')).map((r) => r.object_id), ['obj_legacy']);
  assert.deepEqual((await repo.query('遗留')).map((r) => r.object_id), ['obj_legacy']);
  assert.deepEqual((await repo.query('升级后')).map((r) => r.object_id), ['obj_legacy']);

  // incremental writes keep working after self-heal
  await repo.putObject(makeObj({ object_id: 'obj_new', payload: { title: '新写入对象', content: '' } }));
  assert.deepEqual((await repo.query('新写入')).map((r) => r.object_id), ['obj_new']);
  assert.deepEqual((await repo.query('legacy')).map((r) => r.object_id), ['obj_legacy']);
});

test('rebuildAll repairs a corrupted inverted index and re-derives history', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putRawEntry(makeRaw('raw_hist', '重建后仍可见的历史'));
  await repo.putProcessingRun(
    makeRun('run_hist', 'raw_hist', [
      { object_id: 'obj_r', spec_urn: SPEC_URNS.NOTE, action: 'updated' },
    ])
  );
  const obj = makeObj({ object_id: 'obj_r', payload: { title: '重建标题', content: '正文内容' } });
  await repo.putObject(obj);
  assert.deepEqual((await repo.query('重建')).length, 1);

  // corrupt the index behind the repository's back
  const db = await openRawDatabase(4);
  await rawClear(db, 'inverted_index');
  assert.deepEqual(await repo.query('重建'), []);

  const count = await repo.rebuildAll([obj]);
  assert.equal(count, 1);
  const hits = await repo.query('重建');
  assert.deepEqual(hits.map((r) => r.object_id), ['obj_r']);
  const historyHits = await repo.query('重建后', { includeHistory: true });
  assert.deepEqual(historyHits.map((r) => r.object_id), ['obj_r']);

  // deleted objects are excluded from the rebuild
  const deleted = makeObj({ object_id: 'obj_deleted', deleted_at: '2026-01-06T00:00:00.000Z' });
  const count2 = await repo.rebuildAll([obj, deleted]);
  assert.equal(count2, 1);
  assert.equal((await repo.query('重建')).length, 1);
  assert.deepEqual(await repo.query('obj_deleted'), []);
});

test('putProcessingRun is idempotent and diffs outputs incrementally', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putRawEntry(makeRaw('raw_a', '第一次解析的原始输入'));
  const outputs = [{ object_id: 'obj_p', spec_urn: SPEC_URNS.NOTE, action: 'created' as const }];
  const run = makeRun('run_p', 'raw_a', outputs, '2026-01-01T00:00:00.000Z');

  await repo.putProcessingRun({ ...run, status: 'running', outputs: [] });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', content: '' } }));
  assert.deepEqual(await repo.query('第一次解析'), []);

  // finish the run: outputs appear -> contribution recorded -> history visible
  await repo.putProcessingRun({ ...run, status: 'succeeded', outputs });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', content: '' } }));
  const hits = await repo.query('第一次解析', { includeHistory: true });
  assert.deepEqual(hits.map((r) => r.object_id), ['obj_p']);

  // re-put with identical outputs must not duplicate anything
  await repo.putProcessingRun({ ...run, status: 'succeeded', outputs });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', content: '' } }));
  const hits2 = await repo.query('第一次解析', { includeHistory: true });
  assert.deepEqual(hits2.map((r) => r.object_id), ['obj_p']);
  assert.equal(hits2[0]!.history_text?.length, 1);
});

test('per-object field weights: note aliases (2.5) outrank content (1), media metadata searchable', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj({
      object_id: 'obj_alias',
      spec_urn: SPEC_URNS.NOTE,
      payload: { title: '普通标题', aliases: ['白板架构'], content: '无关正文' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'obj_body',
      spec_urn: SPEC_URNS.NOTE,
      payload: { title: '普通标题', content: '白板架构的正文', aliases: [] },
    })
  );
  const hits = await repo.query('白板架构'); // 4-char CJK phrase -> exact phrase bonus applies to both
  assert.deepEqual(hits.map((h) => h.object_id), ['obj_alias', 'obj_body']);
  assert.equal(hits[0]!.score, 3 + 2.5 * 3); // 白板,板架,架构 in aliases + phrase bonus
  assert.ok(hits[0]!.matched_fields.includes('aliases'));
  assert.ok(hits[1]!.matched_fields.includes('content'));
  assert.ok(hits[0]!.score > hits[1]!.score);

  // media extracted_meta flattened + location are indexed
  await repo.putObject(
    makeObj({
      object_id: 'obj_media',
      spec_urn: SPEC_URNS.MEDIA,
      payload: {
        title: '白板照片',
        media_kind: 'photo',
        location: '杭州西湖',
        extracted_meta: { camera: 'Leica', tags: ['quantum'] },
      },
    })
  );
  assert.deepEqual((await repo.query('西湖')).map((h) => h.object_id), ['obj_media']);
  assert.deepEqual((await repo.query('Leica')).map((h) => h.object_id), ['obj_media']);
  assert.deepEqual((await repo.query('quantum')).map((h) => h.object_id), ['obj_media']);

  // task logs are indexed
  await repo.putObject(
    makeObj({
      object_id: 'obj_task',
      spec_urn: SPEC_URNS.TASK,
      payload: { title: '执行任务', content: '完成迁移', status: 'running', logs: ['扫码授权完成'] },
    })
  );
  assert.deepEqual((await repo.query('扫码授权')).map((h) => h.object_id), ['obj_task']);
});

test('exact CJK phrase bonus resolves bigram false positives', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  // false_positive carries all 4 bigrams (时间/间管/管理/理法) but not the phrase
  await repo.putObject(
    makeObj({ object_id: 'false_positive', payload: { title: '时间管理方案 理法', content: '' } })
  );
  await repo.putObject(
    makeObj({ object_id: 'exact', payload: { title: '时间管理法笔记', content: '' } })
  );
  // both share bigrams 时间/间管/管理, but only 'exact' contains the whole phrase
  const hits = await repo.query('时间管理法');
  assert.deepEqual(hits.map((h) => h.object_id), ['exact', 'false_positive']);
  assert.ok(hits[0]!.score - hits[1]!.score === 3);
});

test('privacy purge removes object from the search index and its postings', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const obj = makeObj({ object_id: 'obj_purge', payload: { title: '需要抹除的敏感内容', content: '' } });
  await repo.putObject(obj);
  assert.equal((await repo.query('敏感内容')).length, 1);

  // mirror buildPurgeOp: purged_at + deleted_at + payload cleared
  await repo.putObject({
    ...obj,
    purged_at: '2026-01-07T00:00:00.000Z',
    deleted_at: '2026-01-07T00:00:00.000Z',
    payload: {},
  });
  assert.deepEqual(await repo.query('敏感内容'), []);
  assert.deepEqual(await repo.query(''), []);
  assert.equal(await repo.getDoc('obj_purge'), null);
});

test('activity_log store: authoritative search-action trail CRUD', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  assert.deepEqual(await repo.listActivityLogs(), []);
  await repo.putActivityLog({
    log_id: 'log_search_1',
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
  assert.equal(logs[0]!.text, 'FTS5');
  assert.equal(logs[0]!.hit_count, 4);
});

test('embeddings store: lazy vector cache CRUD', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  assert.equal(await repo.getEmbedding('obj_e'), null);
  await repo.putEmbedding({
    object_id: 'obj_e',
    vector: [0.1, 0.2],
    model: 'wemm-embedding-omni-0.9b',
    dimension: 2,
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  assert.deepEqual((await repo.getEmbedding('obj_e'))?.vector, [0.1, 0.2]);
  assert.equal((await repo.listEmbeddings()).length, 1);
  await repo.deleteEmbedding('obj_e');
  assert.equal(await repo.getEmbedding('obj_e'), null);
  assert.equal((await repo.listEmbeddings()).length, 0);
});

test('local dev data migration: legacy payload fields are normalized and written back once', async () => {
  installIndexedDBMock();
  const stores: Array<[string, string]> = [
    ['blobs', 'blob_id'],
    ['raw_entries', 'raw_id'],
    ['processing_runs', 'run_id'],
    ['objects', 'object_id'],
    ['object_relations', 'id'],
    ['sync_ops', 'op_id'],
    ['object_snapshots', 'snapshot_id'],
    ['search_docs', 'object_id'],
    ['inverted_index', 'token'],
    ['doc_tokens', 'object_id'],
    ['run_contributions', 'object_id'],
    ['embeddings', 'object_id'],
    ['activity_log', 'log_id'],
    ['custom_specs', 'spec_urn'],
    ['meta', 'key'],
  ];
  await openRawDatabase(5, (db) => {
    for (const [name, keyPath] of stores) db.createObjectStore(name, { keyPath });
  });
  const raw = await openRawDatabase(5);
  await rawPut(raw, 'objects', {
    object_id: 'obj_legacy_note',
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.3.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '老库笔记', body_md: '可检索的旧正文', note_status: 'done', pinned: true },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  await rawPut(raw, 'objects', {
    object_id: 'obj_legacy_idea',
    spec_urn: SPEC_URNS.IDEA,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: {
      title: '老库灵感',
      body: '旧想法',
      maturity: 'ready',
      source_trigger: '评审会',
      linked_object_ids: ['obj_legacy_note'],
    },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  });

  const repo = new IndexedDBRepository();
  const note = await repo.getObject('obj_legacy_note');
  assert.equal(note?.schema_version, '1.4.0');
  assert.equal(note?.payload.content, '可检索的旧正文');
  assert.equal(note?.payload.status, 'done');
  assert.equal(typeof note?.payload.pinned_at, 'string');
  assert.equal('body_md' in (note?.payload ?? {}), false);
  assert.equal('pinned' in (note?.payload ?? {}), false);

  const idea = await repo.getObject('obj_legacy_idea');
  assert.equal(idea?.schema_version, '1.1.0');
  assert.equal(idea?.payload.content, '旧想法');
  assert.equal(idea?.payload.status, 'ready');
  assert.equal(idea?.payload.trigger_context, '评审会');
  assert.equal('linked_object_ids' in (idea?.payload ?? {}), false);
  const relations = await repo.listRelations('obj_legacy_idea');
  assert.ok(relations.some((r) => r.src_id === 'obj_legacy_idea' && r.dst_id === 'obj_legacy_note' && r.kind === 'related_to'));

  // search index rebuilt from migrated payloads
  assert.deepEqual((await repo.query('旧正文')).map((r) => r.object_id), ['obj_legacy_note']);
  assert.deepEqual((await repo.query('旧想法')).map((r) => r.object_id), ['obj_legacy_idea']);
  // marker set once (migration is one-shot)
  const db = await openRawDatabase(5);
  const metaRow = await new Promise<{ key: string; value: unknown } | undefined>((resolve, reject) => {
    const req = db.transaction('meta', 'readonly').objectStore('meta').get('payload_schema_v2_ready');
    req.onsuccess = () => resolve(req.result as { key: string; value: unknown } | undefined);
    req.onerror = () => reject(req.error);
  });
  assert.equal(metaRow?.value, true);
});

test('attendee relations persist, dedupe by key, and deleteRelation removes only the targeted pair', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const first = buildAttendeeRelation(
    'obj_event_1',
    'obj_contact_a',
    'human',
    '2026-12-25T01:00:00.000Z'
  );
  const second = buildAttendeeRelation(
    'obj_event_1',
    'obj_contact_b',
    'human',
    '2026-12-25T02:00:00.000Z'
  );
  const otherKind = {
    src_id: 'obj_event_1',
    dst_id: 'obj_contact_a',
    kind: 'references' as const,
    actor_kind: 'human' as const,
    created_at: '2026-12-25T03:00:00.000Z',
  };
  await repo.putRelation(first);
  // Same natural key (src_id::dst_id::kind) overwrites instead of duplicating.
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

  await repo.deleteRelation({
    src_id: 'obj_event_1',
    dst_id: 'obj_contact_a',
    kind: 'attendee',
  });
  const after = await repo.listRelations('obj_event_1');
  assert.deepEqual(
    after.filter((r) => r.kind === 'attendee').map((r) => r.dst_id),
    ['obj_contact_b']
  );
  // Deleting the attendee pair must not touch the same pair's other kind.
  assert.ok(
    after.some(
      (r) => r.dst_id === 'obj_contact_a' && r.kind === 'references'
    )
  );
  // Deleting a non-existent relation is a harmless no-op.
  await repo.deleteRelation({
    src_id: 'obj_event_1',
    dst_id: 'obj_missing',
    kind: 'attendee',
  });
  assert.equal((await repo.listRelations('obj_event_1')).length, 2);
});

test('importBundle accepts a legacy export bundle and normalizes old payload fields', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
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
      {
        object_id: 'obj_import_task',
        spec_urn: SPEC_URNS.TASK,
        schema_version: '1.1.0',
        raw_entry_ids: [],
        tags: [],
        privacy: { local_only: false, allow_vector: true },
        payload: { title: '导入任务', goal: '旧目标字段', state: 'queued' },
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
  const result = await repo.importBundle(legacyBundle);
  assert.equal(result.objects, 2);
  const note = await repo.getObject('obj_import_note');
  assert.equal(note?.payload.content, '旧字段正文');
  assert.equal(note?.payload.status, 'writing');
  assert.equal(typeof note?.payload.pinned_at, 'string');
  const task = await repo.getObject('obj_import_task');
  assert.equal(task?.payload.content, '旧目标字段');
  assert.equal(task?.payload.status, 'queued');
  assert.deepEqual((await repo.query('旧字段正文')).map((r) => r.object_id), ['obj_import_note']);
});

function makeDebugLog(overrides: Partial<AiDebugLog> = {}): AiDebugLog {
  return {
    log_id: 'log_dbg_1',
    created_at: '2026-01-01T10:00:00.000Z',
    mode: 'triage',
    scope_kind: 'home',
    input_text: '明天下午三点和张博士开会',
    ...overrides,
  };
}

test('ai_debug_logs store (DB v6): put / list newest-first / delete / clear', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  assert.deepEqual(await repo.listAiDebugLogs(), []);
  assert.equal(await repo.updateAiDebugLogFeedback('missing', { verdict: 'ok' }), null);

  await repo.putAiDebugLog(makeDebugLog({ log_id: 'log_old', created_at: '2026-01-01T00:00:00.000Z' }));
  await repo.putAiDebugLog(makeDebugLog({ log_id: 'log_new', created_at: '2026-01-03T00:00:00.000Z' }));
  await repo.putAiDebugLog(
    makeDebugLog({
      log_id: 'log_mid',
      created_at: '2026-01-02T00:00:00.000Z',
      response: { steps: ['create todo'], answer: '好的', latency_ms: 12 },
      result: { created_ids: ['obj_x'], summary: '新建 1 条' },
    })
  );

  // 列表时间倒序（设置页直接按这个顺序渲染）
  assert.deepEqual(
    (await repo.listAiDebugLogs()).map((log) => log.log_id),
    ['log_new', 'log_mid', 'log_old']
  );

  // 同 id 再 put = 覆盖（keyPath log_id 更新，不产生第二行）
  await repo.putAiDebugLog(
    makeDebugLog({ log_id: 'log_mid', created_at: '2026-01-02T00:00:00.000Z', input_text: '改写后的输入' })
  );
  assert.equal((await repo.listAiDebugLogs()).length, 3);
  assert.equal(
    (await repo.listAiDebugLogs()).find((log) => log.log_id === 'log_mid')?.input_text,
    '改写后的输入'
  );

  // 反馈编辑（三态 / 说明）：只合并本次给出的字段并刷新 updated_at
  const rated = await repo.updateAiDebugLogFeedback('log_mid', { verdict: 'wrong' });
  assert.equal(rated?.feedback?.verdict, 'wrong');
  assert.equal(typeof rated?.feedback?.updated_at, 'string');
  const noted = await repo.updateAiDebugLogFeedback('log_mid', { note: '应该关联到另一篇笔记' });
  assert.equal(noted?.feedback?.verdict, 'wrong');
  assert.equal(noted?.feedback?.note, '应该关联到另一篇笔记');

  // 删除单条
  await repo.deleteAiDebugLog('log_old');
  assert.deepEqual(
    (await repo.listAiDebugLogs()).map((log) => log.log_id),
    ['log_new', 'log_mid']
  );

  // 清空全部
  await repo.clearAiDebugLogs();
  assert.deepEqual(await repo.listAiDebugLogs(), []);
});

test('exportBundle carries ai_debug_logs; importBundle accepts bundles without it', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const obj = makeObj({ object_id: 'obj_export_note', payload: { title: '笔记', content: '正文' } });
  await repo.putObject(obj);
  await repo.putRawEntry(makeRaw('raw_export_1', '明天下午三点和张博士开会'));

  // 无日志时导出字段为空数组（形状稳定，消费方可直接 .length）
  const emptyExport = await repo.exportBundle('dev_test');
  assert.deepEqual(emptyExport.ai_debug_logs, []);

  await repo.putAiDebugLog(
    makeDebugLog({
      log_id: 'log_with_feedback',
      created_at: '2026-01-05T00:00:00.000Z',
      feedback: { verdict: 'wrong', note: '应该关联到另一篇笔记', updated_at: '2026-01-05T01:00:00.000Z' },
      response: { steps: ['create note'], corrections: ['item#1 object_id=obj_z not in candidates → created instead'] },
      result: { created_ids: ['obj_export_note'] },
    })
  );
  const bundled = await repo.exportBundle('dev_test');
  assert.equal(bundled.ai_debug_logs?.length, 1);
  assert.equal(bundled.ai_debug_logs?.[0].feedback?.verdict, 'wrong');
  assert.equal(bundled.ai_debug_logs?.[0].feedback?.note, '应该关联到另一篇笔记');
  // 导出包是 JSON 可序列化的（反馈随包走）
  const roundTrip = JSON.parse(JSON.stringify(bundled)) as ExportBundle;
  assert.equal(roundTrip.ai_debug_logs?.[0].log_id, 'log_with_feedback');

  // 旧包（没有 ai_debug_logs 字段）仍可导入，且不会清掉已有日志
  const legacyBundle: ExportBundle = {
    format: 'shiguang-export-v1',
    exported_at: '2026-01-01T00:00:00.000Z',
    device_id: 'dev_legacy',
    raw_entries: [],
    blobs: [],
    processing_runs: [],
    objects: [
      {
        object_id: 'obj_legacy_import',
        spec_urn: SPEC_URNS.NOTE,
        schema_version: '1.0.0',
        raw_entry_ids: [],
        tags: [],
        privacy: { local_only: false, allow_vector: true },
        payload: { title: '旧笔记', content: '正文' },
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
  delete (legacyBundle as { ai_debug_logs?: unknown }).ai_debug_logs;
  const result = await repo.importBundle(legacyBundle);
  assert.equal(result.objects, 1);
  assert.equal((await repo.listAiDebugLogs()).length, 1);

  // 带日志的包：日志随之回灌（同 id 覆盖）
  const withLogs: ExportBundle = {
    ...legacyBundle,
    ai_debug_logs: [
      makeDebugLog({
        log_id: 'log_from_bundle',
        created_at: '2026-02-01T00:00:00.000Z',
        feedback: { verdict: 'ok', note: '来自导出包' },
      }),
    ],
  };
  await repo.importBundle(withLogs);
  const afterImport = await repo.listAiDebugLogs();
  assert.equal(afterImport.length, 2);
  assert.equal(afterImport[0].log_id, 'log_from_bundle');
  assert.equal(afterImport[0].feedback?.verdict, 'ok');

  // 空 ai_debug_logs 数组合法
  const emptyLogs: ExportBundle = { ...legacyBundle, ai_debug_logs: [] };
  const emptyResult = await repo.importBundle(emptyLogs);
  assert.equal(emptyResult.objects, 1);
  // 结构非法（非数组）才拒绝导入
  await assert.rejects(
    () =>
      repo.importBundle({
        ...legacyBundle,
        ai_debug_logs: { not: 'an array' } as unknown as AiDebugLog[],
      }),
    /ai_debug_logs 必须是对象数组/
  );
});

test('F-05 IndexedDB putObject aligns expectedVersionHlc conflict and merge_ops semantics', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const base = makeObj({
    object_id: 'obj_idb_f05',
    version_hlc: '0000000001000-00000-devA',
    payload: { title: '本地并发', content: '初始', summary: '旧' },
  });
  await repo.putObject(base);
  const first = {
    ...base,
    payload: { ...base.payload, content: 'A 写入' },
    version_hlc: '0000000002000-00000-devA',
  };
  await repo.putObject(first, { expectedVersionHlc: base.version_hlc });
  await assert.rejects(
    () =>
      repo.putObject(
        {
          ...base,
          payload: { ...base.payload, content: 'B 过期' },
          version_hlc: '0000000002001-00000-devB',
        },
        { expectedVersionHlc: base.version_hlc }
      ),
    VersionConflictError
  );
  assert.equal((await repo.getObject('obj_idb_f05'))?.payload.content, 'A 写入');

  const op: SyncOp = {
    op_id: 'op_idb_f05',
    object_id: 'obj_idb_f05',
    spec_urn: base.spec_urn,
    hlc: '0000000003000-00000-devB',
    device_id: 'devB',
    app_id: 'shiguang-web',
    actor_kind: 'human',
    op_type: 'set',
    path: 'payload.summary',
    merge_hint: 'lww',
    value_json: JSON.stringify('B 摘要'),
    created_at: '2026-01-01T00:00:03.000Z',
  };
  await repo.putObject(first, { mode: 'merge_ops', ops: [op] });
  const merged = await repo.getObject('obj_idb_f05');
  assert.equal(merged?.payload.content, 'A 写入');
  assert.equal(merged?.payload.summary, 'B 摘要');
  await repo.putObject(first, { mode: 'merge_ops', ops: [op] });
  assert.equal((await repo.getObject('obj_idb_f05'))?.version_hlc, merged?.version_hlc);
  assert.equal((await repo.listOps('obj_idb_f05')).length, 1);
});

/* P0-9：IndexedDB 逃生阀的健康面降级 —— 只有 { ok: true }，重建用本地 objects。 */
test('health() degrades to { ok: true } and rebuildDerivedState uses local objects', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  assert.deepEqual(await repo.health(), { ok: true });

  const obj = makeObj({
    object_id: 'obj_escape',
    payload: { title: '逃生阀笔记', content: '正文内容' },
  });
  await repo.putObject(obj);
  const count = await repo.rebuildDerivedState();
  assert.ok(count >= 1);
  const hits = await repo.query('正文内容');
  assert.ok(hits.some((r) => r.object_id === 'obj_escape'));
});

/* 自我联系人（「我」）：种子幂等 + 全局唯一（IndexedDB 逃生阀同语义）。 */
test('ensureSeeded seeds one 「我」 contact and stays idempotent', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.ensureSeeded();

  const objects = await repo.listObjects({ specUrn: SPEC_URNS.CONTACT });
  const selfContacts = objects.filter((o) => o.payload.is_self === true);
  assert.equal(selfContacts.length, 1);
  assert.equal(selfContacts[0]!.object_id, 'obj_self_contact');
  assert.equal(selfContacts[0]!.payload.title, '我');
  assert.equal(await repo.getMeta('self_contact_v1'), true);

  const before = (await repo.listObjects()).length;
  await repo.ensureSeeded();
  assert.equal((await repo.listObjects()).length, before);

  // 第二个联系人自称 is_self 会被降级，不制造第二个「我」。
  await repo.putObject(
    makeObj({
      object_id: 'obj_second_self',
      spec_urn: SPEC_URNS.CONTACT,
      payload: { title: '另一个我', is_self: true },
    })
  );
  assert.equal((await repo.getObject('obj_second_self'))?.payload.is_self, false);
});
