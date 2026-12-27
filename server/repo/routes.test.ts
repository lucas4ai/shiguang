import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '../../packages/core/src/index';
import { createApp } from '../ai/app';
import { ServerRepository } from './engine';
import { PersistentStore } from './store';

/**
 * `/api/repo/*` HTTP contract tests (ADR-008): real Express app on an
 * ephemeral port, real JSON-file store in a temp data dir.
 */

const dirs: string[] = [];
const tempRepo = (label: string): { repo: ServerRepository; dir: string } => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `shiguang-routes-${label}-`));
  dirs.push(dir);
  return { repo: new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 })), dir };
};

interface TestServer {
  base: string;
  repo: ServerRepository;
  dir: string;
  close: () => Promise<void>;
}

async function start(label: string): Promise<TestServer> {
  const { repo, dir } = tempRepo(label);
  const server = http.createServer(createApp({ repository: repo }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    base: `http://127.0.0.1:${addr.port}`,
    repo,
    dir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
}

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

async function call(
  base: string,
  method: string,
  route: string,
  body?: unknown
): Promise<{ status: number; headers: Headers; data: any }> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(`${base}${route}`, init);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    data: text ? JSON.parse(text) : null,
  };
}

let stampCounter = 0;
function noteObject(id: string, title: string, content: string): ShiguangObject {
  stampCounter += 1;
  const stamp = `2026-01-01T00:00:${String(stampCounter).padStart(2, '0')}.000Z`;
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title, content },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: stamp,
    updated_at: stamp,
  };
}

test('/api/repo/health reports data dir, backend and collection counts', async () => {
  const srv = await start('health');
  try {
    const health = await call(srv.base, 'GET', '/api/repo/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.backend, 'json');
    assert.equal(health.data.data_dir, srv.dir);
    assert.equal(health.data.collections.objects, 0);
    assert.match(health.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
  } finally {
    await srv.close();
  }
});

test('objects CRUD over HTTP: put, list (filters), get, hard delete, unified 404', async () => {
  const srv = await start('objects');
  try {
    const put = await call(srv.base, 'POST', '/api/repo/objects', noteObject('obj_a', '同步协议笔记', 'protocol'));
    assert.equal(put.status, 200);
    assert.deepEqual(put.data, { ok: true });

    const second = await call(
      srv.base,
      'POST',
      '/api/repo/objects',
      noteObject('obj_b', 'weekend plan', 'shopping list')
    );
    assert.equal(second.status, 200);

    const list = await call(srv.base, 'GET', '/api/repo/objects');
    assert.equal(list.status, 200);
    assert.deepEqual(list.data.map((o: ShiguangObject) => o.object_id), ['obj_b', 'obj_a']);

    const bySpec = await call(srv.base, 'GET', `/api/repo/objects?spec_urn=${encodeURIComponent(SPEC_URNS.TODO)}`);
    assert.deepEqual(bySpec.data, []);

    const deleted = await call(srv.base, 'POST', '/api/repo/objects', {
      ...noteObject('obj_del', '已删除', ''),
      deleted_at: '2026-01-02T00:00:00.000Z',
    });
    assert.equal(deleted.status, 200);
    const visible = await call(srv.base, 'GET', '/api/repo/objects');
    assert.deepEqual(visible.data.map((o: ShiguangObject) => o.object_id), ['obj_b', 'obj_a']);
    const withDeleted = await call(srv.base, 'GET', '/api/repo/objects?include_deleted=1');
    assert.equal(withDeleted.data.length, 3);

    const one = await call(srv.base, 'GET', '/api/repo/objects/obj_a');
    assert.equal(one.status, 200);
    assert.equal(one.data.payload.title, '同步协议笔记');

    const missing = await call(srv.base, 'GET', '/api/repo/objects/obj_nope');
    assert.equal(missing.status, 404);
    assert.equal(missing.data.code, 'not_found');
    assert.equal(typeof missing.data.error, 'string');

    const hardDelete = await call(srv.base, 'DELETE', '/api/repo/objects/obj_a');
    assert.equal(hardDelete.status, 200);
    assert.equal((await call(srv.base, 'GET', '/api/repo/objects/obj_a')).status, 404);
  } finally {
    await srv.close();
  }
});

test('write endpoints validate bodies with invalid_request', async () => {
  const srv = await start('validation');
  try {
    const badObject = await call(srv.base, 'POST', '/api/repo/objects', { spec_urn: SPEC_URNS.NOTE });
    assert.equal(badObject.status, 400);
    assert.equal(badObject.data.code, 'invalid_request');

    const notObject = await call(srv.base, 'POST', '/api/repo/objects', [1, 2]);
    assert.equal(notObject.status, 400);

    const badMeta = await call(srv.base, 'PUT', '/api/repo/meta/foo', { nope: 1 });
    assert.equal(badMeta.status, 400);

    const badRelation = await call(srv.base, 'POST', '/api/repo/relations', { src_id: 'a' });
    assert.equal(badRelation.status, 400);

    const badDeleteRelation = await call(srv.base, 'DELETE', '/api/repo/relations?src_id=a');
    assert.equal(badDeleteRelation.status, 400);

    const badRebuild = await call(srv.base, 'POST', '/api/repo/search-docs/rebuild', { objects: 'nope' });
    assert.equal(badRebuild.status, 400);

    const badEmbedding = await call(srv.base, 'POST', '/api/repo/embeddings', { object_id: 'obj_e' });
    assert.equal(badEmbedding.status, 400);

    const badImport = await call(srv.base, 'POST', '/api/repo/import', { bundle: { format: 'nope' } });
    assert.equal(badImport.status, 400);
    assert.equal(badImport.data.code, 'invalid_request');

    const noBundle = await call(srv.base, 'POST', '/api/repo/import', {});
    assert.equal(noBundle.status, 400);
  } finally {
    await srv.close();
  }
});

test('query endpoint serves lexical search with CJK, spec filter and history flag', async () => {
  const srv = await start('query');
  try {
    await call(srv.base, 'POST', '/api/repo/objects', noteObject('obj_q', '同步协议笔记', 'protocol design'));
    await call(srv.base, 'POST', '/api/repo/objects', noteObject('obj_other', 'weekend plan', 'shopping'));

    const cjk = await call(srv.base, 'GET', `/api/repo/query?term=${encodeURIComponent('同步')}`);
    assert.equal(cjk.status, 200);
    assert.deepEqual(cjk.data.map((r: { object_id: string }) => r.object_id), ['obj_q']);
    assert.ok(cjk.data[0].score > 0);

    const latin = await call(srv.base, 'GET', '/api/repo/query?term=protocol');
    assert.deepEqual(latin.data.map((r: { object_id: string }) => r.object_id), ['obj_q']);

    const all = await call(srv.base, 'GET', '/api/repo/query?term=');
    assert.deepEqual(all.data.map((r: { object_id: string }) => r.object_id), ['obj_other', 'obj_q']);

    const filtered = await call(
      srv.base,
      'GET',
      `/api/repo/query?term=&spec_urn=${encodeURIComponent(SPEC_URNS.TODO)}`
    );
    assert.deepEqual(filtered.data, []);

    // history: raw contributes via a processing run, object no longer references it
    await call(srv.base, 'POST', '/api/repo/raw-entries', {
      raw_id: 'raw_h',
      modality: 'text',
      content_text: '被改写的原始输入',
      blob_ids: [],
      source_device: 'dev_test',
      source_app: 'test',
      captured_at: '2026-01-01T00:00:00.000Z',
      hlc: '0000000001000-00000-devA',
    });
    await call(srv.base, 'POST', '/api/repo/processing-runs', {
      run_id: 'run_h',
      raw_id: 'raw_h',
      idempotency_key: 'k',
      provider: 'builtin',
      model_name: 'test',
      prompt_version: 'v1',
      status: 'succeeded',
      outputs: [{ object_id: 'obj_hist', spec_urn: SPEC_URNS.NOTE, action: 'updated' }],
      created_at: '2026-01-01T00:00:00.000Z',
    });
    await call(srv.base, 'POST', '/api/repo/objects', noteObject('obj_hist', '历史对象', '正文'));

    const withoutHistory = await call(srv.base, 'GET', `/api/repo/query?term=${encodeURIComponent('被改写')}`);
    assert.deepEqual(withoutHistory.data, []);
    const withHistory = await call(
      srv.base,
      'GET',
      `/api/repo/query?term=${encodeURIComponent('被改写')}&include_history=1`
    );
    assert.deepEqual(withHistory.data.map((r: { object_id: string }) => r.object_id), ['obj_hist']);

    // rollback channel: deleting the run drops its contribution for future writes
    const deleteRun = await call(srv.base, 'DELETE', '/api/repo/processing-runs/run_h');
    assert.equal(deleteRun.status, 200);
    assert.deepEqual((await call(srv.base, 'GET', '/api/repo/processing-runs')).data, []);
  } finally {
    await srv.close();
  }
});

test('meta, relations, blobs, ops, snapshots, activity logs, custom specs, embeddings endpoints', async () => {
  const srv = await start('misc');
  try {
    // meta
    const metaPut = await call(srv.base, 'PUT', '/api/repo/meta/ai_settings', { value: { provider: 'x' } });
    assert.equal(metaPut.status, 200);
    const metaGet = await call(srv.base, 'GET', '/api/repo/meta/ai_settings');
    assert.deepEqual(metaGet.data, { value: { provider: 'x' } });
    const metaMissing = await call(srv.base, 'GET', '/api/repo/meta/nope');
    assert.deepEqual(metaMissing.data, { value: null });

    // relations
    const rel = {
      src_id: 'obj_event',
      dst_id: 'obj_contact',
      kind: 'attendee',
      actor_kind: 'human',
      created_at: '2026-01-01T00:00:00.000Z',
    };
    assert.equal((await call(srv.base, 'POST', '/api/repo/relations', rel)).status, 200);
    const rels = await call(srv.base, 'GET', '/api/repo/relations?object_id=obj_event');
    assert.equal(rels.data.length, 1);
    const del = await call(
      srv.base,
      'DELETE',
      `/api/repo/relations?src_id=obj_event&dst_id=obj_contact&kind=attendee`
    );
    assert.equal(del.status, 200);
    assert.deepEqual((await call(srv.base, 'GET', '/api/repo/relations')).data, []);

    // blobs
    await call(srv.base, 'POST', '/api/repo/blobs', {
      blob_id: 'blob:1',
      mime_type: 'image/png',
      size_bytes: 10,
      data_url: 'data:image/png;base64,AAAA',
      local_state: 'present',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    const blob = await call(srv.base, 'GET', '/api/repo/blobs/blob%3A1');
    assert.equal(blob.data.size_bytes, 10);
    const purge = await call(srv.base, 'POST', '/api/repo/blobs/blob%3A1/purge');
    assert.equal(purge.status, 200);
    const purged = await call(srv.base, 'GET', '/api/repo/blobs/blob%3A1');
    assert.equal(purged.data.local_state, 'purged');
    assert.equal((await call(srv.base, 'GET', '/api/repo/blobs/missing')).status, 404);

    // ops
    await call(srv.base, 'POST', '/api/repo/ops', {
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
    assert.equal((await call(srv.base, 'GET', '/api/repo/ops?object_id=obj_x')).data.length, 1);

    // snapshots
    await call(srv.base, 'POST', '/api/repo/snapshots', {
      snapshot_id: 'snap_1',
      object_id: 'obj_x',
      through_hlc: '0000000001000-00000-devA',
      payload_json: '{}',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    assert.equal((await call(srv.base, 'GET', '/api/repo/snapshots?object_id=obj_x')).data.length, 1);

    // activity logs
    await call(srv.base, 'POST', '/api/repo/activity-logs', {
      log_id: 'log_1',
      kind: 'search',
      created_at: '2026-01-01T00:00:00.000Z',
      actor_kind: 'human',
      text: 'FTS5',
      scope: 'search',
      hit_count: 2,
    });
    assert.equal((await call(srv.base, 'GET', '/api/repo/activity-logs')).data.length, 1);

    // custom specs (URN contains ':' → URL-encoded delete)
    const spec = {
      spec_urn: 'urn:shiguang:object:custom:books:1',
      title: '藏书',
      schema_version: '1.0.0',
      payload_schema: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
      search_index: { title_field: 'title', body_fields: [], facet_fields: [], sort_default: 'updated_at_desc' },
      merge_rules: [],
    };
    await call(srv.base, 'POST', '/api/repo/custom-specs', spec);
    assert.equal((await call(srv.base, 'GET', '/api/repo/custom-specs')).data.length, 1);
    const delSpec = await call(
      srv.base,
      'DELETE',
      `/api/repo/custom-specs/${encodeURIComponent(spec.spec_urn)}`
    );
    assert.equal(delSpec.status, 200);
    assert.deepEqual((await call(srv.base, 'GET', '/api/repo/custom-specs')).data, []);

    // embeddings
    assert.equal((await call(srv.base, 'GET', '/api/repo/embeddings/obj_e')).status, 404);
    await call(srv.base, 'POST', '/api/repo/embeddings', {
      object_id: 'obj_e',
      vector: [0.1, 0.2],
      model: 'test',
      dimension: 2,
      updated_at: '2026-01-01T00:00:00.000Z',
    });
    assert.deepEqual((await call(srv.base, 'GET', '/api/repo/embeddings/obj_e')).data.vector, [0.1, 0.2]);
    assert.equal((await call(srv.base, 'GET', '/api/repo/embeddings')).data.length, 1);
  } finally {
    await srv.close();
  }
});

test('search-docs endpoints: getDoc 404 when absent, upsert, rebuild, remove', async () => {
  const srv = await start('searchdocs');
  try {
    const miss = await call(srv.base, 'GET', '/api/repo/search-docs/obj_s');
    assert.equal(miss.status, 404);

    const obj = noteObject('obj_s', '索引文档', 'body');
    await call(srv.base, 'POST', '/api/repo/objects', obj);
    const doc = await call(srv.base, 'GET', '/api/repo/search-docs/obj_s');
    assert.equal(doc.status, 200);
    assert.equal(doc.data.object_id, 'obj_s');

    // rebuild from the authoritative objects list
    const rebuild = await call(srv.base, 'POST', '/api/repo/search-docs/rebuild', { objects: [obj] });
    assert.equal(rebuild.status, 200);
    assert.equal(rebuild.data.count, 1);
    assert.equal((await call(srv.base, 'GET', '/api/repo/search-docs/obj_s')).status, 200);

    const remove = await call(srv.base, 'DELETE', '/api/repo/search-docs/obj_s');
    assert.equal(remove.status, 200);
    assert.equal((await call(srv.base, 'GET', '/api/repo/search-docs/obj_s')).status, 404);

    // manual upsert of a hand-built doc (fields drive the token map)
    const upsert = await call(srv.base, 'POST', '/api/repo/search-docs', {
      ...doc.data,
      title: '手工索引标题',
      fields: { ...(doc.data.fields ?? {}), title: '手工索引标题' },
    });
    assert.equal(upsert.status, 200);
    const hits = await call(srv.base, 'GET', `/api/repo/query?term=${encodeURIComponent('手工索引')}`);
    assert.deepEqual(hits.data.map((r: { object_id: string }) => r.object_id), ['obj_s']);
  } finally {
    await srv.close();
  }
});

test('export / import round-trip across two servers; reset wipes the dataset', async () => {
  const source = await start('export');
  const target = await start('import');
  try {
    await call(source.base, 'POST', '/api/repo/objects', noteObject('obj_exp', '导出对象', '正文'));
    await call(source.base, 'PUT', '/api/repo/meta/seeded_v1', { value: true });
    const exported = await call(source.base, 'GET', '/api/repo/export?device_id=dev_http');
    assert.equal(exported.status, 200);
    assert.equal(exported.data.format, 'shiguang-export-v1');
    assert.equal(exported.data.device_id, 'dev_http');
    assert.equal(exported.data.objects.length, 1);

    const imported = await call(target.base, 'POST', '/api/repo/import', { bundle: exported.data });
    assert.equal(imported.status, 200);
    assert.equal(imported.data.objects, 1);
    const targetObj = await call(target.base, 'GET', '/api/repo/objects/obj_exp');
    assert.equal(targetObj.data.payload.title, '导出对象');
    const hits = await call(target.base, 'GET', `/api/repo/query?term=${encodeURIComponent('导出对象')}`);
    assert.deepEqual(hits.data.map((r: { object_id: string }) => r.object_id), ['obj_exp']);

    const resetMissing = await call(source.base, 'POST', '/api/repo/reset');
    assert.equal(resetMissing.status, 400);
    assert.equal(resetMissing.data.code, 'invalid_request');
    const resetWrong = await call(source.base, 'POST', '/api/repo/reset', { confirm: 'yes' });
    assert.equal(resetWrong.status, 400);
    // 未确认时数据必须原样保留
    assert.equal((await call(source.base, 'GET', '/api/repo/objects/obj_exp')).status, 200);

    const reset = await call(source.base, 'POST', '/api/repo/reset', { confirm: 'RESET' });
    assert.equal(reset.status, 200);
    assert.deepEqual((await call(source.base, 'GET', '/api/repo/objects?include_deleted=1')).data, []);
    assert.deepEqual((await call(source.base, 'GET', '/api/repo/meta/seeded_v1')).data, { value: null });
    const health = await call(source.base, 'GET', '/api/repo/health');
    assert.equal(health.data.collections.objects, 0);
    assert.equal(health.data.collections.search_docs, 0);
  } finally {
    await source.close();
    await target.close();
  }
});

test('origin allowlist and unknown-route contract still apply to /api/repo', async () => {
  const srv = await start('security');
  try {
    const evil = await fetch(`${srv.base}/api/repo/objects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' },
      body: JSON.stringify(noteObject('obj_evil', 'x', 'y')),
    });
    assert.equal(evil.status, 403);
    const evilBody = (await evil.json()) as { code: string };
    assert.equal(evilBody.code, 'forbidden');
    assert.deepEqual((await call(srv.base, 'GET', '/api/repo/objects')).data, []);

    const localOrigin = await fetch(`${srv.base}/api/repo/health`, {
      headers: { Origin: `http://127.0.0.1:${new URL(srv.base).port}` },
    });
    assert.equal(localOrigin.status, 200);

    const unknown = await call(srv.base, 'GET', '/api/repo/does-not-exist');
    assert.equal(unknown.status, 404);
    assert.equal(unknown.data.code, 'not_found');
  } finally {
    await srv.close();
  }
});

test('F-03 raw blob upload: sha256 id, raw readback, 25MB cap, inline data_url 512KB cap', async () => {
  const srv = await start('raw-blob');
  try {
    const payload = crypto.randomBytes(5 * 1024 * 1024);
    const hash = crypto.createHash('sha256').update(payload).digest('hex');
    const upload = await fetch(`${srv.base}/api/repo/blobs/raw?filename=big.bin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload,
    });
    assert.equal(upload.status, 200);
    const bodyText = await upload.text();
    assert.ok(bodyText.length < 1024, `raw upload JSON response should stay tiny, got ${bodyText.length}`);
    const body = JSON.parse(bodyText) as { blob_id: string; size_bytes: number; filename?: string };
    assert.equal(body.blob_id, `blob:sha256:${hash}`);
    assert.equal(body.size_bytes, payload.byteLength);
    assert.equal(body.filename, 'big.bin');

    const raw = await fetch(`${srv.base}/api/repo/blobs/${encodeURIComponent(body.blob_id)}/raw`);
    assert.equal(raw.status, 200);
    assert.match(raw.headers.get('content-type') ?? '', /application\/octet-stream/);
    assert.equal(Buffer.from(await raw.arrayBuffer()).equals(payload), true);

    const meta = await call(srv.base, 'GET', `/api/repo/blobs/${encodeURIComponent(body.blob_id)}`);
    assert.equal(meta.status, 200);
    assert.equal(meta.data.filename, 'big.bin');
    assert.equal(meta.data.size_bytes, payload.byteLength);

    const tooBig = Buffer.alloc(25 * 1024 * 1024 + 1024);
    const rejected = await fetch(`${srv.base}/api/repo/blobs/raw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: tooBig,
    });
    assert.equal(rejected.status, 413);
    const rejectedBody = (await rejected.json()) as { code: string; details?: { limit_bytes?: number } };
    assert.equal(rejectedBody.code, 'payload_too_large');
    assert.equal(rejectedBody.details?.limit_bytes, 25 * 1024 * 1024);

    const before = (await call(srv.base, 'GET', '/api/repo/blobs')).data.length;
    const inline = await call(srv.base, 'POST', '/api/repo/blobs', {
      blob_id: 'blob:inline-too-big',
      mime_type: 'application/octet-stream',
      size_bytes: 600 * 1024,
      data_url: `data:application/octet-stream;base64,${Buffer.alloc(600 * 1024).toString('base64')}`,
      local_state: 'present',
      created_at: new Date().toISOString(),
    });
    assert.equal(inline.status, 413);
    assert.equal(inline.data.code, 'payload_too_large');
    assert.equal((await call(srv.base, 'GET', '/api/repo/blobs')).data.length, before);
  } finally {
    await srv.close();
  }
});

test('F-04 /api/repo/batch: ordered execution, derived index parity and partial-success results', async () => {
  const srv = await start('batch');
  try {
    const valid = noteObject('obj_b1', '批量写入笔记', '批量正文');
    const ops = [
      { op: 'putObject', args: valid },
      { op: 'putObject', args: noteObject('obj_b2', '第二篇', '正文二') },
      {
        op: 'appendOp',
        args: {
          op_id: 'op_batch_1',
          object_id: 'obj_b1',
          spec_urn: SPEC_URNS.NOTE,
          hlc: '0000000001000-00000-devA',
          device_id: 'devA',
          app_id: 'shiguang-web',
          actor_kind: 'human',
          op_type: 'add',
          path: 'payload.title',
          merge_hint: 'lww',
          value_json: '"批量写入笔记"',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      },
      {
        op: 'putRelation',
        args: {
          src_id: 'obj_b1',
          dst_id: 'obj_b2',
          kind: 'references',
          actor_kind: 'human',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      },
      {
        op: 'putBlob',
        args: {
          blob_id: 'blob:batch-meta',
          mime_type: 'text/plain',
          size_bytes: 4,
          filename: 'b.txt',
          local_state: 'present',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      },
      { op: 'setMeta', args: { key: 'batch_meta', value: { ok: 1 } } },
      {
        op: 'putActivityLog',
        args: {
          log_id: 'log_batch',
          kind: 'search',
          created_at: '2026-01-01T00:00:00.000Z',
          actor_kind: 'human',
          text: 'batch',
          scope: 'search',
          hit_count: 1,
        },
      },
    ];
    const batch = await call(srv.base, 'POST', '/api/repo/batch', { ops });
    assert.equal(batch.status, 200);
    assert.equal(batch.data.ok, true);
    assert.equal(batch.data.applied, ops.length);
    assert.deepEqual(
      batch.data.results.map((r: { ok: boolean; op_index: number }) => [r.ok, r.op_index]),
      ops.map((_, index) => [true, index])
    );

    const hits = await call(srv.base, 'GET', `/api/repo/query?term=${encodeURIComponent('批量写入')}`);
    assert.deepEqual(hits.data.map((r: { object_id: string }) => r.object_id), ['obj_b1']);
    assert.deepEqual((await call(srv.base, 'GET', '/api/repo/meta/batch_meta')).data, { value: { ok: 1 } });
    assert.equal((await call(srv.base, 'GET', '/api/repo/blobs')).data.length, 1);
    assert.equal((await call(srv.base, 'GET', '/api/repo/relations?object_id=obj_b1')).data.length, 1);
    assert.equal((await call(srv.base, 'GET', '/api/repo/ops?object_id=obj_b1')).data.length, 1);
    assert.equal((await call(srv.base, 'GET', '/api/repo/activity-logs')).data.length, 1);

    // partial success: one invalid op -> HTTP 200, per-op failure with op_index + reason
    const partial = await call(srv.base, 'POST', '/api/repo/batch', {
      ops: [
        { op: 'putObject', args: noteObject('obj_b3', '成功后项', 'x') },
        { op: 'putObject', args: { spec_urn: SPEC_URNS.NOTE } },
        { op: 'putObject', args: noteObject('obj_b4', '失败后项', 'y') },
      ],
    });
    assert.equal(partial.status, 200);
    assert.equal(partial.data.ok, false);
    assert.equal(partial.data.applied, 2);
    assert.equal(partial.data.results[0].ok, true);
    assert.equal(partial.data.results[1].ok, false);
    assert.equal(partial.data.results[1].op_index, 1);
    assert.match(partial.data.results[1].error, /object_id/);
    assert.equal(partial.data.results[2].ok, true);
    assert.equal((await call(srv.base, 'GET', '/api/repo/objects/obj_b3')).status, 200);
    assert.equal((await call(srv.base, 'GET', '/api/repo/objects/obj_b4')).status, 200);

    const badShape = await call(srv.base, 'POST', '/api/repo/batch', { ops: 'nope' });
    assert.equal(badShape.status, 400);
    assert.equal(badShape.data.code, 'invalid_request');
    const tooMany = await call(srv.base, 'POST', '/api/repo/batch', {
      ops: Array.from({ length: 501 }, () => ({
        op: 'putObject',
        args: noteObject('obj_nope', 'x', 'y'),
      })),
    });
    assert.equal(tooMany.status, 400);
    assert.equal(tooMany.data.code, 'invalid_request');
  } finally {
    await srv.close();
  }
});

test('F-05 HTTP optimistic concurrency: If-Match 409 carries current version_hlc; merge_ops unions fields; batch reports per-op conflict', async () => {
  const srv = await start('f05-http');
  try {
    const base = noteObject('obj_f05', '并发笔记', '初始正文');
    base.version_hlc = '0000000001000-00000-devA';
    base.payload = { title: '并发笔记', content: '初始正文', summary: '旧摘要' };
    assert.equal((await call(srv.base, 'POST', '/api/repo/objects', base)).status, 200);

    const writeA = {
      ...base,
      payload: { ...base.payload, content: '标签页A写入' },
      version_hlc: '0000000002000-00000-devA',
      updated_at: '2026-01-02T00:00:00.000Z',
    };
    const putA = await fetch(`${srv.base}/api/repo/objects/obj_f05`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': base.version_hlc },
      body: JSON.stringify(writeA),
    });
    assert.equal(putA.status, 200);

    const writeB = {
      ...base,
      payload: { ...base.payload, summary: '标签页B摘要' },
      version_hlc: '0000000003000-00000-devB',
      updated_at: '2026-01-03T00:00:00.000Z',
    };
    const putB = await fetch(`${srv.base}/api/repo/objects/obj_f05`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': base.version_hlc },
      body: JSON.stringify(writeB),
    });
    assert.equal(putB.status, 409);
    const putBBody = (await putB.json()) as any;
    assert.equal(putBBody.code, 'version_conflict');
    assert.equal(putBBody.details.current_version_hlc, writeA.version_hlc);
    assert.equal(putBBody.details.current.version_hlc, writeA.version_hlc);
    assert.equal(putBBody.details.current.payload.content, '标签页A写入');
    const afterConflict = await call(srv.base, 'GET', '/api/repo/objects/obj_f05');
    assert.equal(afterConflict.data.payload.content, '标签页A写入');

    // merge_ops merges a new field onto the current object, version monotonic, op_id idempotent.
    const opSummary = {
      op_id: 'op_f05_summary',
      object_id: 'obj_f05',
      spec_urn: SPEC_URNS.NOTE,
      hlc: '0000000003000-00000-devB',
      device_id: 'devB',
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'set',
      path: 'payload.summary',
      merge_hint: 'lww',
      value_json: JSON.stringify('标签页B摘要'),
      created_at: '2026-01-03T00:00:00.000Z',
    };
    const merged = await call(srv.base, 'POST', '/api/repo/objects', {
      object_id: 'obj_f05',
      mode: 'merge_ops',
      expected_version_hlc: writeA.version_hlc,
      ops: [opSummary],
    });
    assert.equal(merged.status, 200);
    assert.equal(merged.data.ok, true);
    assert.equal(merged.data.object.payload.content, '标签页A写入');
    assert.equal(merged.data.object.payload.summary, '标签页B摘要');
    const mergedVersion = merged.data.object.version_hlc;
    assert.notEqual(mergedVersion, writeA.version_hlc);

    const replay = await call(srv.base, 'POST', '/api/repo/objects', {
      object_id: 'obj_f05',
      mode: 'merge_ops',
      ops: [opSummary],
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.data.object.version_hlc, mergedVersion);
    assert.equal(replay.data.object.payload.summary, '标签页B摘要');
    assert.equal((await call(srv.base, 'GET', '/api/repo/ops?object_id=obj_f05')).data.length, 1);

    // Legacy no-If-Match POST still overwrites (old clients remain compatible).
    const legacy = await call(srv.base, 'POST', '/api/repo/objects', {
      ...base,
      object_id: 'obj_legacy',
      payload: { title: '旧客户端', content: '第一版' },
    });
    assert.equal(legacy.status, 200);
    const legacyOverwrite = await call(srv.base, 'POST', '/api/repo/objects', {
      ...base,
      object_id: 'obj_legacy',
      payload: { title: '旧客户端', content: '第二版' },
    });
    assert.equal(legacyOverwrite.status, 200);
    assert.equal(
      (await call(srv.base, 'GET', '/api/repo/objects/obj_legacy')).data.payload.content,
      '第二版'
    );

    // Batch: stale putObject returns per-op version_conflict, other ops still apply.
    const staleBatchWrite = {
      ...merged.data.object,
      expected_version_hlc: writeA.version_hlc,
      payload: { ...merged.data.object.payload, category: 'stale-batch' },
      version_hlc: '0000000005000-00000-devC',
    };
    const batch = await call(srv.base, 'POST', '/api/repo/batch', {
      ops: [
        { op: 'putObject', args: staleBatchWrite },
        { op: 'putObject', args: noteObject('obj_batch_ok', '批量正常项', 'x') },
      ],
    });
    assert.equal(batch.status, 200);
    assert.equal(batch.data.ok, false);
    assert.equal(batch.data.results[0].ok, false);
    assert.equal(batch.data.results[0].code, 'version_conflict');
    assert.equal(batch.data.results[0].details.current.version_hlc, mergedVersion);
    assert.equal(batch.data.results[1].ok, true);
    const afterBatch = await call(srv.base, 'GET', '/api/repo/objects/obj_f05');
    assert.equal(afterBatch.data.payload.category, undefined);
    assert.equal(afterBatch.data.payload.summary, '标签页B摘要');

    // DELETE with stale If-Match also conflicts.
    const staleDelete = await fetch(`${srv.base}/api/repo/objects/obj_f05`, {
      method: 'DELETE',
      headers: { 'If-Match': writeA.version_hlc },
    });
    assert.equal(staleDelete.status, 409);
    assert.equal(((await staleDelete.json()) as any).code, 'version_conflict');
    assert.equal((await call(srv.base, 'GET', '/api/repo/objects/obj_f05')).status, 200);
  } finally {
    await srv.close();
  }
});

test('F-06 health exposes derived state fields and manual rebuild can run from stored objects', async () => {
  const srv = await start('f06-routes');
  try {
    const health = await call(srv.base, 'GET', '/api/repo/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.derived_consistent, true);
    assert.equal(health.data.last_drift_repair_at, null);
    assert.equal(health.data.drift_repaired_count, 0);
    assert.equal(health.data.rebuilding, false);

    await call(srv.base, 'POST', '/api/repo/objects', noteObject('obj_rb', '手动重建标题', '手动重建正文'));
    await call(srv.base, 'DELETE', '/api/repo/search-docs/obj_rb');
    assert.deepEqual(
      (await call(srv.base, 'GET', `/api/repo/query?term=${encodeURIComponent('手动重建')}`)).data,
      []
    );
    const rebuild = await call(srv.base, 'POST', '/api/repo/search-docs/rebuild', {});
    assert.equal(rebuild.status, 200);
    assert.equal(rebuild.data.count, 1);
    const hits = await call(srv.base, 'GET', `/api/repo/query?term=${encodeURIComponent('手动重建')}`);
    assert.deepEqual(hits.data.map((r: { object_id: string }) => r.object_id), ['obj_rb']);
  } finally {
    await srv.close();
  }
});

test('lazy default repository: createApp() without options opens SHIGUANG_DATA_DIR on first /api/repo hit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-lazy-'));
  dirs.push(dir);
  const previous = process.env.SHIGUANG_DATA_DIR;
  process.env.SHIGUANG_DATA_DIR = dir;
  const server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    // AI-only routes never touch the data dir
    const health = await call(base, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(fs.readdirSync(dir), []);

    const repoHealth = await call(base, 'GET', '/api/repo/health');
    assert.equal(repoHealth.status, 200);
    assert.equal(repoHealth.data.data_dir, dir);
    const put = await call(base, 'POST', '/api/repo/objects', noteObject('obj_lazy', '懒加载', ''));
    assert.equal(put.status, 200);
    // debounce (default 80ms) lands the file on disk
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(fs.existsSync(path.join(dir, 'objects.json')));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (previous === undefined) delete process.env.SHIGUANG_DATA_DIR;
    else process.env.SHIGUANG_DATA_DIR = previous;
  }
});

test('POST /api/repo/raw-entries without captured_at still lists 200 (P0-8)', async () => {
  const srv = await start('raw-robust');
  try {
    // 契约只校验主键形状：缺 captured_at 的写请求必须被接受，
    // 之后的 GET 列表不得整表 502（QA 观察的原故障）。
    const missing = await call(srv.base, 'POST', '/api/repo/raw-entries', {
      raw_id: 'raw_no_time',
      modality: 'text',
      content_text: '缺 captured_at 的原始输入',
      blob_ids: [],
      source_device: 'dev_test',
      source_app: 'test',
      hlc: '0000000001000-00000-devA',
    });
    assert.equal(missing.status, 200);
    assert.deepEqual(missing.data, { ok: true });

    const listed = await call(srv.base, 'GET', '/api/repo/raw-entries');
    assert.equal(listed.status, 200);
    assert.equal(listed.data.length, 1);
    assert.equal(listed.data[0].raw_id, 'raw_no_time');
    assert.match(String(listed.data[0].captured_at), /^\d{4}-\d{2}-\d{2}T/);
  } finally {
    await srv.close();
  }
});
