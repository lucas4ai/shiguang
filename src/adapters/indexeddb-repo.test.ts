import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPEC_URNS,
  type ProcessingOutputRef,
  type ProcessingRun,
  type RawEntry,
  type SearchDoc,
  type ShiguangObject,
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
    payload: { title: `笔记 ${counter}`, body_md: `正文 ${counter}` },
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
    payload: { title: '同步协议笔记', body_md: 'protocol design details' },
  });
  const b = makeObj({
    object_id: 'obj_plan',
    payload: { title: 'weekend plan', body_md: 'shopping list' },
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
      payload: { title: '无关标题', body_md: 'quantum 内容' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'title_hit_old',
      updated_at: '2026-01-01T00:00:00.000Z',
      payload: { title: 'quantum 速记', body_md: '其他' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'title_hit_new',
      updated_at: '2026-01-02T00:00:00.000Z',
      payload: { title: 'quantum 笔记', body_md: '其他' },
    })
  );

  const results = await repo.query('quantum');
  assert.deepEqual(results.map((r) => r.object_id), ['title_hit_new', 'title_hit_old', 'body_hit']);
  assert.equal(results[0]!.score, 3);
  assert.deepEqual(results[0]!.matched_fields, ['title']);
  assert.equal(results[2]!.score, 1);
  assert.deepEqual(results[2]!.matched_fields, ['body_md']);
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
    payload: { title: '直接来源', body_md: '正文' },
  });
  await repo.putObject(withDirect);
  const detached = {
    ...withDirect,
    object_id: 'obj_hist',
    raw_entry_ids: [],
    payload: { title: '历史对象', body_md: '正文' },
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
  const obj = makeObj({ object_id: 'obj_u', payload: { title: '旧标题协议', body_md: 'body' } });
  await repo.putObject(obj);
  assert.deepEqual((await repo.query('旧标题')).map((r) => r.object_id), ['obj_u']);

  await repo.putObject({ ...obj, payload: { title: '新标题', body_md: 'body' } });
  assert.deepEqual(await repo.query('旧标题'), []);
  assert.deepEqual((await repo.query('新标题')).map((r) => r.object_id), ['obj_u']);

  // soft delete removes the doc AND its postings
  await repo.putObject({ ...obj, payload: { title: '新标题', body_md: 'body' }, deleted_at: '2026-01-04T00:00:00.000Z' });
  assert.deepEqual(await repo.query('新标题'), []);
  assert.deepEqual(await repo.query(''), []);
  assert.equal(await repo.getDoc('obj_u'), null);

  // restore re-indexes
  await repo.putObject({ ...obj, payload: { title: '新标题', body_md: 'body' }, deleted_at: null, restored_at: '2026-01-05T00:00:00.000Z' });
  assert.deepEqual((await repo.query('新标题')).map((r) => r.object_id), ['obj_u']);
});

test('getDoc returns the stored doc; removeDoc cleans doc + postings', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const obj = makeObj({ object_id: 'obj_g', payload: { title: 'getDoc 检索', body_md: '' } });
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
      makeObj({ object_id: `obj_${i}`, payload: { title: `待办条目 ${i}`, body_md: `内容 ${i}` } })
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
  await repo.putObject(makeObj({ object_id: 'obj_new', payload: { title: '新写入对象', body_md: '' } }));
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
  const obj = makeObj({ object_id: 'obj_r', payload: { title: '重建标题', body_md: '正文内容' } });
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
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', body_md: '' } }));
  assert.deepEqual(await repo.query('第一次解析'), []);

  // finish the run: outputs appear -> contribution recorded -> history visible
  await repo.putProcessingRun({ ...run, status: 'succeeded', outputs });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', body_md: '' } }));
  const hits = await repo.query('第一次解析', { includeHistory: true });
  assert.deepEqual(hits.map((r) => r.object_id), ['obj_p']);

  // re-put with identical outputs must not duplicate anything
  await repo.putProcessingRun({ ...run, status: 'succeeded', outputs });
  await repo.putObject(makeObj({ object_id: 'obj_p', payload: { title: 'pending', body_md: '' } }));
  const hits2 = await repo.query('第一次解析', { includeHistory: true });
  assert.deepEqual(hits2.map((r) => r.object_id), ['obj_p']);
  assert.equal(hits2[0]!.history_text?.length, 1);
});

test('per-object field weights: note aliases (2.5) outrank body_md (1), media metadata searchable', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  await repo.putObject(
    makeObj({
      object_id: 'obj_alias',
      spec_urn: SPEC_URNS.NOTE,
      payload: { title: '普通标题', aliases: ['白板架构'], body_md: '无关正文' },
    })
  );
  await repo.putObject(
    makeObj({
      object_id: 'obj_body',
      spec_urn: SPEC_URNS.NOTE,
      payload: { title: '普通标题', body_md: '白板架构的正文', aliases: [] },
    })
  );
  const hits = await repo.query('白板架构'); // 4-char CJK phrase -> exact phrase bonus applies to both
  assert.deepEqual(hits.map((h) => h.object_id), ['obj_alias', 'obj_body']);
  assert.equal(hits[0]!.score, 3 + 2.5 * 3); // 白板,板架,架构 in aliases + phrase bonus
  assert.ok(hits[0]!.matched_fields.includes('aliases'));
  assert.ok(hits[1]!.matched_fields.includes('body_md'));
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
      payload: { title: '执行任务', goal: '完成迁移', state: 'running', logs: ['扫码授权完成'] },
    })
  );
  assert.deepEqual((await repo.query('扫码授权')).map((h) => h.object_id), ['obj_task']);
});

test('exact CJK phrase bonus resolves bigram false positives', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  // false_positive carries all 4 bigrams (时间/间管/管理/理法) but not the phrase
  await repo.putObject(
    makeObj({ object_id: 'false_positive', payload: { title: '时间管理方案 理法', body_md: '' } })
  );
  await repo.putObject(
    makeObj({ object_id: 'exact', payload: { title: '时间管理法笔记', body_md: '' } })
  );
  // both share bigrams 时间/间管/管理, but only 'exact' contains the whole phrase
  const hits = await repo.query('时间管理法');
  assert.deepEqual(hits.map((h) => h.object_id), ['exact', 'false_positive']);
  assert.ok(hits[0]!.score - hits[1]!.score === 3);
});

test('privacy purge removes object from the search index and its postings', async () => {
  installIndexedDBMock();
  const repo = new IndexedDBRepository();
  const obj = makeObj({ object_id: 'obj_purge', payload: { title: '需要抹除的敏感内容', body_md: '' } });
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
});
