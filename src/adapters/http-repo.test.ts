import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS, compareHLC, type ShiguangObject } from '@shiguang/core';
import { createApp } from '../../server/ai/app';
import { ServerRepository } from '../../server/repo/engine';
import { PersistentStore } from '../../server/repo/store';
import { HttpRepository } from './http-repo';
import { IndexedDBRepository } from './indexeddb-repo';
import { installIndexedDBMock } from './indexeddb-mock';

/**
 * `HttpRepository` contract tests: a real Express `/api/repo/*` server on an
 * ephemeral port backed by a temp JSON-file store, exercised through the same
 * `ShiguangRepository` surface the browser app uses (ADR-008).
 */

const dirs: string[] = [];
let repoCounter = 0;

function makeObject(overrides: Partial<ShiguangObject> = {}): ShiguangObject {
  repoCounter += 1;
  const stamp = `2026-01-01T00:00:${String(repoCounter).padStart(2, '0')}.000Z`;
  return {
    object_id: `obj_${repoCounter}`,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: `笔记 ${repoCounter}`, content: `正文 ${repoCounter}` },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: stamp,
    updated_at: stamp,
    ...overrides,
  };
}

interface Harness {
  base: string;
  repo: ServerRepository;
  http: HttpRepository;
  dir: string;
  fetchLog: string[];
  close: () => Promise<void>;
}

const harnesses: Harness[] = [];

async function startHarness(
  options: { seedOnEmpty?: boolean; migrateFromIndexedDb?: boolean } = {}
): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-http-repo-'));
  dirs.push(dir);
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
  const server = http.createServer(createApp({ repository: repo }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;
  const fetchLog: string[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    fetchLog.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return globalThis.fetch(input, init);
  };
  const harness: Harness = {
    base,
    repo,
    http: new HttpRepository({ baseUrl: base, fetchImpl, ...options }),
    dir,
    fetchLog,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
  harnesses.push(harness);
  return harness;
}

test.after(async () => {
  for (const h of harnesses) await h.close().catch(() => undefined);
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

test('objects / search / meta round-trip through HTTP', async () => {
  const { http: repo } = await startHarness();
  const a = makeObject({
    object_id: 'obj_sync',
    payload: { title: '同步协议笔记', content: 'protocol design details' },
  });
  const b = makeObject({
    object_id: 'obj_plan',
    payload: { title: 'weekend plan', content: 'shopping list' },
  });
  await repo.putObject(a);
  await repo.putObject(b);

  assert.equal((await repo.getObject('obj_sync'))?.payload.title, '同步协议笔记');
  assert.equal(await repo.getObject('obj_missing'), null);
  assert.deepEqual((await repo.listObjects()).map((o) => o.object_id), ['obj_plan', 'obj_sync']);
  assert.deepEqual(
    (await repo.listObjects({ specUrn: SPEC_URNS.NOTE })).map((o) => o.object_id),
    ['obj_plan', 'obj_sync']
  );

  // lexical query parity: CJK bigram, latin, AND, empty term, spec filter
  assert.deepEqual((await repo.query('同步')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('protocol')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual((await repo.query('protocol 同步')).map((r) => r.object_id), ['obj_sync']);
  assert.deepEqual(await repo.query('protocol shopping'), []);
  assert.deepEqual((await repo.query('')).map((r) => r.object_id), ['obj_plan', 'obj_sync']);
  assert.deepEqual((await repo.query('同步', { specUrn: SPEC_URNS.TODO })).map((r) => r.object_id), []);

  // getDoc / removeDoc / rebuildAll
  const doc = await repo.getDoc('obj_sync');
  assert.equal(doc?.object_id, 'obj_sync');
  assert.equal(await repo.getDoc('obj_missing'), null);
  await repo.removeDoc('obj_sync');
  assert.deepEqual(await repo.query('同步'), []);
  const count = await repo.rebuildAll([a, b]);
  assert.equal(count, 2);
  assert.deepEqual((await repo.query('同步')).map((r) => r.object_id), ['obj_sync']);

  // soft delete removes from the index, restore re-indexes
  await repo.putObject({ ...a, deleted_at: '2026-01-04T00:00:00.000Z' });
  assert.deepEqual(await repo.query('同步'), []);
  await repo.putObject(a);
  assert.deepEqual((await repo.query('同步')).map((r) => r.object_id), ['obj_sync']);

  // meta
  assert.equal(await repo.getMeta('ai_settings'), null);
  await repo.setMeta('ai_settings', { provider: 'gemini' });
  assert.deepEqual(await repo.getMeta('ai_settings'), { provider: 'gemini' });

  // hard delete
  await repo.hardDeleteObject?.('obj_sync');
  assert.equal(await repo.getObject('obj_sync'), null);
  assert.deepEqual((await repo.listObjects()).map((o) => o.object_id), ['obj_plan']);
});

test('history recall works through HTTP via run_contributions', async () => {
  const { http: repo } = await startHarness();
  await repo.putRawEntry({
    raw_id: 'raw_replaced',
    modality: 'text',
    content_text: '被改写的原始输入',
    blob_ids: [],
    source_device: 'dev_test',
    source_app: 'test',
    captured_at: '2026-01-01T00:00:00.000Z',
    hlc: '0000000001000-00000-devA',
  });
  await repo.putProcessingRun({
    run_id: 'run_1',
    raw_id: 'raw_replaced',
    idempotency_key: 'k',
    provider: 'builtin',
    model_name: 'test',
    prompt_version: 'v1',
    status: 'succeeded',
    outputs: [{ object_id: 'obj_hist', spec_urn: SPEC_URNS.NOTE, action: 'updated' }],
    created_at: '2026-01-01T00:00:00.000Z',
  });
  await repo.putObject(
    makeObject({ object_id: 'obj_hist', raw_entry_ids: [], payload: { title: '历史对象', content: '正文' } })
  );

  assert.deepEqual(await repo.query('被改写'), []);
  const hits = await repo.query('被改写', { includeHistory: true });
  assert.deepEqual(hits.map((r) => r.object_id), ['obj_hist']);
  assert.deepEqual(hits[0]!.matched_fields, ['history']);

  // rollback channels
  assert.equal((await repo.listRawEntries()).length, 1);
  assert.equal((await repo.listProcessingRuns('raw_replaced')).length, 1);
  await repo.deleteProcessingRun?.('run_1');
  assert.deepEqual(await repo.listProcessingRuns(), []);
  await repo.deleteRawEntry?.('raw_replaced');
  assert.deepEqual(await repo.listRawEntries(), []);
});

test('relations, blobs, ops, snapshots, logs, specs, embeddings over HTTP', async () => {
  const { http: repo } = await startHarness();
  const relation = {
    src_id: 'obj_event',
    dst_id: 'obj_contact',
    kind: 'attendee' as const,
    actor_kind: 'human' as const,
    created_at: '2026-01-01T00:00:00.000Z',
  };
  await repo.putRelation(relation);
  await repo.putRelation({ ...relation, created_at: '2026-01-02T00:00:00.000Z' });
  assert.equal((await repo.listRelations('obj_event')).length, 1);
  assert.equal((await repo.listRelations('obj_event'))[0]!.created_at, '2026-01-02T00:00:00.000Z');
  await repo.deleteRelation({ src_id: 'obj_event', dst_id: 'obj_contact', kind: 'attendee' });
  assert.deepEqual(await repo.listRelations(), []);

  await repo.putBlob({
    blob_id: 'blob:1',
    mime_type: 'image/png',
    size_bytes: 42,
    data_url: 'data:image/png;base64,AAAA',
    local_state: 'present',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  assert.equal((await repo.getBlob('blob:1'))?.size_bytes, 42);
  assert.equal(await repo.getBlob('blob:missing'), null);
  assert.equal((await repo.listBlobs()).length, 1);
  await repo.purgeBlob('blob:1');
  assert.equal((await repo.getBlob('blob:1'))?.local_state, 'purged');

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
    value_json: '"x"',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  assert.equal((await repo.listOps('obj_x')).length, 1);

  await repo.putSnapshot({
    snapshot_id: 'snap_1',
    object_id: 'obj_x',
    through_hlc: '0000000001000-00000-devA',
    payload_json: '{}',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  assert.equal((await repo.listSnapshots('obj_x')).length, 1);

  await repo.putActivityLog({
    log_id: 'log_1',
    kind: 'search',
    created_at: '2026-01-01T00:00:00.000Z',
    actor_kind: 'human',
    text: 'FTS5',
    scope: 'search',
    hit_count: 3,
  });
  assert.equal((await repo.listActivityLogs())[0]!.hit_count, 3);

  const spec = {
    spec_urn: 'urn:shiguang:object:custom:books:1',
    title: '藏书',
    schema_version: '1.0.0',
    payload_schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
    search_index: { title_field: 'title', body_fields: [], facet_fields: [], sort_default: 'updated_at_desc' },
    merge_rules: [],
  };
  await repo.putCustomSpec(spec as never);
  assert.equal((await repo.listCustomSpecs()).length, 1);
  await repo.removeCustomSpec(spec.spec_urn);
  assert.deepEqual(await repo.listCustomSpecs(), []);

  assert.equal(await repo.getEmbedding('obj_e'), null);
  await repo.putEmbedding({
    object_id: 'obj_e',
    vector: [0.5, 0.25],
    model: 'test',
    dimension: 2,
    updated_at: '2026-01-01T00:00:00.000Z',
  });
  assert.deepEqual((await repo.getEmbedding('obj_e'))?.vector, [0.5, 0.25]);
  assert.equal((await repo.listEmbeddings()).length, 1);
  await repo.deleteEmbedding('obj_e');
  assert.equal(await repo.getEmbedding('obj_e'), null);
  assert.deepEqual(await repo.listEmbeddings(), []);
});

test('exportBundle / importBundle over HTTP; rejected bundle leaves the dataset untouched', async () => {
  const source = await startHarness();
  const target = await startHarness();
  await source.http.putObject(
    makeObject({ object_id: 'obj_exp', payload: { title: '导出对象', content: '正文' } })
  );
  const bundle = await source.http.exportBundle('dev_http');
  assert.equal(bundle.format, 'shiguang-export-v1');
  assert.equal(bundle.objects.length, 1);

  const result = await target.http.importBundle(bundle);
  assert.equal(result.objects, 1);
  assert.equal((await target.http.getObject('obj_exp'))?.payload.title, '导出对象');
  assert.deepEqual((await target.http.query('导出对象')).map((r) => r.object_id), ['obj_exp']);

  await assert.rejects(
    () => target.http.importBundle({ ...bundle, objects: [] }),
    /导入包校验失败/
  );
  assert.equal((await target.http.getObject('obj_exp'))?.payload.title, '导出对象');
});

test('ensureSeeded seeds the demo dataset on an empty server (and is idempotent)', async () => {
  installIndexedDBMock(); // empty local IndexedDB → nothing to migrate
  const harness = await startHarness();
  const repo = harness.http;
  await repo.ensureSeeded();

  const objects = await repo.listObjects();
  assert.ok(objects.length > 0, 'demo dataset seeded');
  assert.ok(objects.some((o) => o.object_id === 'obj_note_01'));
  assert.equal(await repo.getMeta('seeded_v1'), true);
  assert.equal(await repo.getMeta('seeded_notes_v2'), true);
  assert.equal(await repo.getMeta('self_contact_v1'), true);
  // 自我联系人（「我」）随种子一并创建，全局唯一且 id 稳定。
  const selfContacts = objects.filter(
    (o) => o.spec_urn === SPEC_URNS.CONTACT && o.payload.is_self === true
  );
  assert.equal(selfContacts.length, 1);
  assert.equal(selfContacts[0]!.object_id, 'obj_self_contact');
  assert.equal(selfContacts[0]!.payload.title, '我');
  assert.equal((await repo.query('')).length, objects.length);

  const countAfterFirstBoot = objects.length;
  await repo.ensureSeeded();
  assert.equal((await repo.listObjects()).length, countAfterFirstBoot);
});

test('ensureSeeded backfills 「我」 into an existing dataset without a self contact', async () => {
  installIndexedDBMock();
  const harness = await startHarness();
  const repo = harness.http;
  // 模拟升级前的老数据集：已 seeded、无 is_self 联系人、无 self_contact_v1 meta。
  await repo.putObject(makeObject({ object_id: 'obj_legacy_contact', spec_urn: SPEC_URNS.CONTACT, payload: { title: '张三' } }));
  await repo.setMeta('seeded_v1', true);
  await repo.setMeta('seeded_notes_v2', true);

  await repo.ensureSeeded();
  const objects = await repo.listObjects();
  const selfContacts = objects.filter(
    (o) => o.spec_urn === SPEC_URNS.CONTACT && o.payload.is_self === true
  );
  assert.equal(selfContacts.length, 1);
  assert.equal(selfContacts[0]!.payload.title, '我');
  assert.equal(await repo.getMeta('self_contact_v1'), true);

  // 再跑一次不重复创建。
  await repo.ensureSeeded();
  assert.equal(
    (await repo.listObjects()).filter((o) => o.payload.is_self === true).length,
    1
  );
});

test('putObject keeps a single self contact (a second is_self claim is demoted)', async () => {
  installIndexedDBMock();
  const repo = (await startHarness()).http;
  await repo.ensureSeeded();
  const self = (await repo.getObject('obj_self_contact'))!;
  assert.equal(self.payload.is_self, true);

  await repo.putObject(
    makeObject({
      object_id: 'obj_impostor',
      spec_urn: SPEC_URNS.CONTACT,
      payload: { title: '冒名者', is_self: true },
    })
  );
  const impostor = await repo.getObject('obj_impostor');
  assert.equal(impostor?.payload.is_self, false);
});

test('ensureSeeded uploads an existing IndexedDB dataset once and keeps the local copy', async () => {
  installIndexedDBMock();
  const local = new IndexedDBRepository();
  await local.putObject(
    makeObject({
      object_id: 'obj_local_only',
      payload: { title: '本地 IndexedDB 笔记', content: 'migrated content' },
    })
  );
  const localCountBefore = (await local.listObjects()).length;
  assert.equal(localCountBefore, 1);

  const repo = (await startHarness()).http;
  await repo.ensureSeeded();

  const serverObjects = await repo.listObjects();
  // 迁移后额外补一条「我」（自我联系人），用户数据本身原样保留。
  assert.equal(serverObjects.some((o) => o.object_id === 'obj_self_contact'), true);
  const migratedOnes = serverObjects.filter((o) => o.object_id !== 'obj_self_contact');
  assert.deepEqual(migratedOnes.map((o) => o.object_id), ['obj_local_only']);
  assert.equal(migratedOnes[0]!.payload.title, '本地 IndexedDB 笔记');
  assert.deepEqual(
    (await repo.query('migrated content')).map((r) => r.object_id),
    ['obj_local_only']
  );
  assert.equal(await repo.getMeta('seeded_v1'), true);
  assert.equal(await repo.getMeta('seeded_notes_v2'), true);
  assert.equal(await repo.getMeta('migrated_from_indexeddb_objects'), 1);
  assert.equal(typeof (await repo.getMeta('migrated_from_indexeddb_at')), 'string');

  // demo seed was skipped (the migrated dataset is the user's real data)
  assert.equal(serverObjects.some((o) => o.object_id === 'obj_note_01'), false);

  // local IndexedDB is left untouched (acts as the backup / escape hatch)
  assert.equal((await local.listObjects()).length, 1);
  assert.equal((await new IndexedDBRepository().listObjects()).length, 1);

  // second boot is idempotent: no duplicate import, no demo seed, no second 「我」
  await repo.ensureSeeded();
  assert.deepEqual(
    (await repo.listObjects()).map((o) => o.object_id).sort(),
    ['obj_local_only', 'obj_self_contact']
  );
});

test('resetAll wipes the server dataset and re-seeds the demo dataset', async () => {
  installIndexedDBMock(); // no local data → reset re-seeds demo data
  const repo = (await startHarness()).http;
  await repo.ensureSeeded();
  const seededCount = (await repo.listObjects()).length;
  assert.ok(seededCount > 0);

  await repo.resetAll();
  const objects = await repo.listObjects();
  assert.equal(objects.length, seededCount);
  assert.ok(objects.some((o) => o.object_id === 'obj_note_01'));
  assert.equal(await repo.getMeta('seeded_v1'), true);
  assert.equal((await repo.query('')).length, seededCount);
});

test('F-04 HttpRepository aggregates same-tick writes into one /batch request', async () => {
  const harness = await startHarness();
  const { http: repo } = harness;
  harness.fetchLog.length = 0;
  const a = makeObject({ object_id: 'obj_tick_a' });
  const b = makeObject({ object_id: 'obj_tick_b' });
  await Promise.all([
    repo.putObject(a),
    repo.putObject(b),
    repo.appendOp({
      op_id: 'op_tick_1',
      object_id: 'obj_tick_a',
      spec_urn: SPEC_URNS.NOTE,
      hlc: '0000000001000-00000-devA',
      device_id: 'devA',
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'add',
      path: 'payload.title',
      merge_hint: 'lww',
      value_json: '"x"',
      created_at: '2026-01-01T00:00:00.000Z',
    }),
    repo.putRelation({
      src_id: 'obj_tick_a',
      dst_id: 'obj_tick_b',
      kind: 'references',
      actor_kind: 'human',
      created_at: '2026-01-01T00:00:00.000Z',
    }),
  ]);
  const batchCalls = harness.fetchLog.filter((line) => line.endsWith('/api/repo/batch'));
  assert.equal(batchCalls.length, 1);
  assert.equal(harness.fetchLog.some((line) => /\/api\/repo\/(objects|ops|relations)$/.test(line)), false);
  assert.equal((await repo.getObject('obj_tick_a'))?.object_id, 'obj_tick_a');
  assert.equal((await repo.listOps('obj_tick_a')).length, 1);
  assert.equal((await repo.listRelations('obj_tick_a')).length, 1);

  // explicit batch() chunks >500 ops and reports per-op results
  harness.fetchLog.length = 0;
  const results = await repo.batch(
    Array.from({ length: 600 }, (_, i) => ({
      op: 'putObject' as const,
      args: makeObject({ object_id: `obj_bulk_${i}` }),
    }))
  );
  assert.equal(results.length, 600);
  assert.equal(results.every((r) => r.ok), true);
  assert.equal(results[599]!.op_index, 599);
  const chunkCalls = harness.fetchLog.filter((line) => line.endsWith('/api/repo/batch'));
  assert.equal(chunkCalls.length, 2);
  assert.equal((await repo.listObjects()).filter((o) => o.object_id.startsWith('obj_bulk_')).length, 600);
});

test('F-03 HttpRepository.putBlob uses raw endpoint above the inline cap and preserves bytes', async () => {
  const harness = await startHarness();
  const { http: repo } = harness;
  const payload = crypto.randomBytes(600 * 1024);
  const digest = crypto.createHash('sha256').update(payload).digest('hex');
  const blobId = `blob:sha256:${digest}`;
  harness.fetchLog.length = 0;
  await repo.putBlob({
    blob_id: blobId,
    mime_type: 'application/octet-stream',
    size_bytes: payload.byteLength,
    filename: 'raw-test.bin',
    data_url: `data:application/octet-stream;base64,${payload.toString('base64')}`,
    local_state: 'present',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(
    harness.fetchLog.some((line) => line === `POST ${harness.base}/api/repo/blobs/raw?filename=raw-test.bin&created_at=2026-01-01T00%3A00%3A00.000Z`),
    true
  );
  const raw = await fetch(`${harness.base}/api/repo/blobs/${encodeURIComponent(blobId)}/raw`);
  assert.equal(raw.status, 200);
  assert.equal(Buffer.from(await raw.arrayBuffer()).equals(payload), true);
  const meta = await repo.getBlob(blobId);
  assert.equal(meta?.filename, 'raw-test.bin');
  assert.equal(meta?.size_bytes, payload.byteLength);
});

test('P0-3 uploadBlobWithProgress streams raw bytes with progress and reports 100%', async () => {
  const harness = await startHarness();
  const { http: repo } = harness;
  const payload = crypto.randomBytes(2.5 * 1024 * 1024);
  const digest = crypto.createHash('sha256').update(payload).digest('hex');
  const blobId = `blob:sha256:${digest}`;
  const progress: Array<{ written: number; total: number; percent?: number }> = [];
  const outcome = await repo.uploadBlobWithProgress(
    {
      blob_id: blobId,
      mime_type: 'application/pdf',
      size_bytes: payload.byteLength,
      filename: 'report.pdf',
      data_url: `data:application/pdf;base64,${payload.toString('base64')}`,
      local_state: 'present',
      created_at: '2026-01-01T00:00:00.000Z',
    },
    (written, total, percent) => progress.push({ written, total, percent })
  );
  assert.equal(outcome, 'uploaded');
  assert.equal(progress.length > 1, true);
  assert.deepEqual(progress[0], { written: 0, total: payload.byteLength, percent: 0 });
  assert.deepEqual(progress[progress.length - 1], {
    written: payload.byteLength,
    total: payload.byteLength,
    percent: 100,
  });
  // Progress is monotonic — the state machine renders it directly.
  for (let i = 1; i < progress.length; i += 1) {
    assert.equal(progress[i]!.written >= progress[i - 1]!.written, true);
  }
  const stored = await repo.getBlob(blobId);
  assert.equal(stored?.filename, 'report.pdf');
  const raw = await fetch(`${harness.base}/api/repo/blobs/${encodeURIComponent(blobId)}/raw`);
  assert.equal(raw.status, 200);
  assert.equal(Buffer.from(await raw.arrayBuffer()).equals(payload), true);
});

test('F-05 two stale clients + one fresh client: 409 auto-merge preserves field union without loss', async () => {
  const harness = await startHarness();
  const base = makeObject({
    object_id: 'obj_conflict',
    version_hlc: '0000000001000-00000-devA',
    payload: { title: '冲突对象', content: '原始正文', summary: '旧摘要', category: '旧分类' },
  });
  await harness.http.putObject(base);

  const clientA = new HttpRepository({ baseUrl: harness.base });
  const clientB = new HttpRepository({ baseUrl: harness.base });
  const clientC = new HttpRepository({ baseUrl: harness.base });
  const readA = await clientA.getObject('obj_conflict');
  const readB = await clientB.getObject('obj_conflict');
  assert.equal(readA?.version_hlc, base.version_hlc);
  assert.equal(readB?.version_hlc, base.version_hlc);

  // Both tabs edit from the same stale snapshot; A wins first.
  const writeA: ShiguangObject = {
    ...readA!,
    payload: { ...readA!.payload, content: 'A 的正文' },
    version_hlc: '0000000002000-00000-devA',
    updated_at: '2026-01-02T00:00:00.000Z',
  };
  const writeB: ShiguangObject = {
    ...readB!,
    payload: { ...readB!.payload, category: 'B 分类' },
    version_hlc: '0000000003000-00000-devB',
    updated_at: '2026-01-03T00:00:00.000Z',
  };
  await clientA.putObject(writeA);
  // B's expected version is stale -> server 409 -> mergeObjectScopedPayload field union -> single retry.
  await clientB.putObject(writeB);

  const merged = await clientC.getObject('obj_conflict');
  assert.equal(merged?.payload.content, 'A 的正文');
  assert.equal(merged?.payload.category, 'B 分类');
  assert.equal(merged?.payload.summary, '旧摘要');
  assert.equal(merged?.payload.title, '冲突对象');
  assert.ok(compareHLC(merged!.version_hlc, writeA.version_hlc) > 0);
  assert.ok(compareHLC(merged!.version_hlc, writeB.version_hlc) >= 0);

  // Fresh client reads the merged version and appends another field; all three survive.
  const readC = await clientC.getObject('obj_conflict');
  const writeC: ShiguangObject = {
    ...readC!,
    payload: { ...readC!.payload, status: 'writing' },
    version_hlc: '0000000004000-00000-devC',
    updated_at: '2026-01-04T00:00:00.000Z',
  };
  await clientC.putObject(writeC);
  const final = await clientA.getObject('obj_conflict');
  assert.equal(final?.payload.content, 'A 的正文');
  assert.equal(final?.payload.category, 'B 分类');
  assert.equal(final?.payload.status, 'writing');
  assert.equal(final?.version_hlc, writeC.version_hlc);
});

test('HTTP failures surface as rejected promises with status + server message', async () => {
  const harness = await startHarness();
  await assert.rejects(
    () => harness.http.putObject({ spec_urn: SPEC_URNS.NOTE } as never),
    /HTTP 仓储请求失败：POST \/objects → 400/
  );
  const unreachable = new HttpRepository({ baseUrl: 'http://127.0.0.1:1' });
  await assert.rejects(() => unreachable.listObjects());
});

/* ------------------------------------------------------------------ *
 * P0-9 本地存储与健康：health() 契约、X-Repo-Rebuilding → banner 订阅、
 * 空体权威重建（不走客户端 objects 快照）。
 * ------------------------------------------------------------------ */

test('health() returns the server-authoritative fields including blob_store', async () => {
  const { http: repo, repo: server } = await startHarness();
  const health = await repo.health();
  assert.equal(health.ok, true);
  // 类型缺 blob_store 是 R4 的根因：这里钉死它必须在契约里。
  assert.equal(typeof health.blob_store, 'string');
  assert.equal(health.blob_store, 'local');
  assert.equal(health.derived_consistent, true);
  assert.equal(health.rebuilding, false);
  assert.equal(health.drift_repaired_count, 0);
  assert.equal(typeof health.data_dir, 'string');
  assert.equal(health.collections?.objects, server.stats().collections.objects);
});

test('query() honours X-Repo-Rebuilding: 1 and clears on the next successful query', async () => {
  const { http: repo, repo: server } = await startHarness();
  const states: boolean[] = [];
  const unsubscribe = repo.subscribeRebuilding((value) => states.push(value));
  // 注册时立即回放当前值（App 的 banner 不必轮询）。
  assert.deepEqual(states, [false]);

  assert.equal(repo.isRebuilding(), false);
  // 模拟启动自愈后台重建：services 在 rebuilding 期间 query() 返回 []。
  (server as unknown as { rebuilding: boolean }).rebuilding = true;
  assert.deepEqual(await repo.query('笔记'), []);
  assert.equal(repo.isRebuilding(), true);
  assert.deepEqual(states, [false, true]);

  (server as unknown as { rebuilding: boolean }).rebuilding = false;
  await repo.putObject(makeObject({ object_id: 'obj_rebuilt' }));
  // 成功查询 => 响应头消失 => banner 自动熄灭。
  await repo.query('笔记');
  assert.equal(repo.isRebuilding(), false);
  assert.deepEqual(states, [false, true, false]);

  unsubscribe();
  (server as unknown as { rebuilding: boolean }).rebuilding = true;
  await repo.query('笔记');
  // 取消订阅后不再回调（但仍记录自身状态）。
  assert.deepEqual(states, [false, true, false]);
  assert.equal(repo.isRebuilding(), true);
});

test('rebuildDerivedState() posts an empty body and rebuilds from server objects', async () => {
  const harness = await startHarness();
  const repo = harness.http;
  const rebuildBodies: string[] = [];
  // 记下实际发出的重建请求体：必须为空对象（服务端权威），不能带 objects 快照。
  const originalFetch = globalThis.fetch;
  const spyFetch: typeof fetch = (input, init) => {
    if (String(input).endsWith('/search-docs/rebuild')) rebuildBodies.push(String(init?.body ?? ''));
    return originalFetch(input, init);
  };
  const spied = new HttpRepository({ baseUrl: harness.base, fetchImpl: spyFetch });
  await spied.putObject(makeObject({ object_id: 'obj_a', payload: { title: '甲', content: '正文甲' } }));
  await spied.putObject(makeObject({ object_id: 'obj_b', payload: { title: '乙', content: '正文乙' } }));
  await spied.listObjects(); // 读路径先 flush 掉排队的 batch 写入

  const count = await spied.rebuildDerivedState();
  assert.equal(count, 2);
  assert.deepEqual(rebuildBodies, ['{}']);
  // 服务端权威：数据仍在（没有因为空体清空索引）。
  assert.deepEqual((await repo.query('正文')).map((r) => r.object_id).sort(), ['obj_a', 'obj_b']);

  // health 反映重建后的一致性（且 blob_store 依旧可读）。
  const health = await repo.health();
  assert.equal(health.derived_consistent, true);
  assert.equal(health.blob_store, 'local');
});
