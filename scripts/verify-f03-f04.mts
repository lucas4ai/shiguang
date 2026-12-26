/**
 * F-03 / F-04 verification script (zero dependencies).
 *
 * Run: npx tsx scripts/verify-f03-f04.mts
 *
 * Measures:
 * 1. raw blob uploads (5MB / 24MB) + 25.5MB 413, memory before/after, JSON 413;
 * 2. 1000-object import request count + elapsed (old per-request vs batch);
 * 3. one capture-like write sequence request count (old serial vs new batched).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '../packages/core/src/index';
import { createApp } from '../server/ai/app';
import { ServerRepository } from '../server/repo/engine';
import { PersistentStore } from '../server/repo/store';
import { HttpRepository, type RepoBatchOp } from '../src/adapters/http-repo';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-verify-f03-f04-'));
const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
const server = http.createServer(createApp({ repository: repo }));
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address();
if (!addr || typeof addr !== 'object') throw new Error('no address');
const base = `http://127.0.0.1:${addr.port}`;

function makeObject(i: number): ShiguangObject {
  const stamp = `2026-01-01T00:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`;
  return {
    object_id: `obj_seed_${i}`,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: `种子笔记 ${i}`, content: `正文内容 ${i} seed-searchable` },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: stamp,
    updated_at: stamp,
  };
}

const runGc = (): void => {
  (globalThis as { gc?: () => void }).gc?.();
};

async function uploadRaw(payload: Buffer, filename: string) {
  runGc();
  const before = process.memoryUsage();
  let peakRss = before.rss;
  let peakHeap = before.heapUsed;
  const timer = setInterval(() => {
    const cur = process.memoryUsage();
    if (cur.rss > peakRss) peakRss = cur.rss;
    if (cur.heapUsed > peakHeap) peakHeap = cur.heapUsed;
  }, 2);
  const started = Date.now();
  let status = 0;
  let body: Record<string, unknown> = {};
  let responseBytes = 0;
  try {
    const bodyBytes = new Uint8Array(payload);
    const response = await fetch(`${base}/api/repo/blobs/raw?filename=${encodeURIComponent(filename)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bodyBytes as unknown as BodyInit,
    });
    status = response.status;
    const text = await response.text();
    responseBytes = text.length;
    body = JSON.parse(text) as Record<string, unknown>;
  } finally {
    clearInterval(timer);
  }
  await repo.flush();
  runGc();
  const after = process.memoryUsage();
  return {
    status,
    durationMs: Date.now() - started,
    responseBytes,
    beforeRss: before.rss,
    afterRss: after.rss,
    peakRss,
    beforeHeap: before.heapUsed,
    afterHeap: after.heapUsed,
    peakHeap,
    body,
  };
}

console.log('=== F-03 raw blob upload / memory ===');
for (const [label, size] of [
  ['5MB', 5 * 1024 * 1024],
  ['24MB', 24 * 1024 * 1024],
] as const) {
  const payload = crypto.randomBytes(size);
  const result = await uploadRaw(payload, `${label}.bin`);
  const rawGet = await fetch(`${base}/api/repo/blobs/${encodeURIComponent(String(result.body.blob_id))}/raw`);
  const got = Buffer.from(await rawGet.arrayBuffer());
  console.log(
    JSON.stringify({
      file: label,
      raw_status: result.status,
      raw_readback_status: rawGet.status,
      raw_readback_equal: got.equals(payload),
      response_json_bytes: result.responseBytes,
      old_json_base64_bytes: Math.ceil(size / 3) * 4,
      elapsed_ms: result.durationMs,
      rss_before_mb: +(result.beforeRss / 1048576).toFixed(1),
      rss_peak_mb: +(result.peakRss / 1048576).toFixed(1),
      rss_after_mb: +(result.afterRss / 1048576).toFixed(1),
      heap_before_mb: +(result.beforeHeap / 1048576).toFixed(1),
      heap_peak_mb: +(result.peakHeap / 1048576).toFixed(1),
    })
  );
}

const tooBig = await uploadRaw(Buffer.alloc(25.5 * 1024 * 1024), 'too-big.bin');
console.log(
  JSON.stringify({
    file: '25.5MB',
    status: tooBig.status,
    code: tooBig.body.code,
    limit_bytes: (tooBig.body.details as { limit_bytes?: number } | undefined)?.limit_bytes,
    elapsed_ms: tooBig.durationMs,
    response_json_bytes: tooBig.responseBytes,
  })
);

const bigJson = await fetch(`${base}/api/repo/objects`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ blob: 'x'.repeat(3 * 1024 * 1024) }),
});
console.log(
  JSON.stringify({
    json_metadata_3mb: {
      status: bigJson.status,
      body: await bigJson.json(),
    },
  })
);

const bigTriage = await fetch(`${base}/api/ai/triage`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ text: 'x'.repeat(10.5 * 1024 * 1024) }),
});
console.log(
  JSON.stringify({
    triage_json_10_5mb: {
      status: bigTriage.status,
      body: await bigTriage.json(),
    },
  })
);

const inlineBig = await fetch(`${base}/api/repo/blobs`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    blob_id: 'blob:inline-big',
    mime_type: 'application/octet-stream',
    size_bytes: 600 * 1024,
    data_url: `data:application/octet-stream;base64,${Buffer.alloc(600 * 1024).toString('base64')}`,
    local_state: 'present',
    created_at: new Date().toISOString(),
  }),
});
console.log(
  JSON.stringify({
    inline_data_url_600kb: {
      status: inlineBig.status,
      body: await inlineBig.json(),
    },
  })
);

console.log('\n=== F-04 batch import / request counts ===');

/** Old path: one POST /api/repo/objects per object. */
{
  const started = Date.now();
  let requests = 0;
  for (let i = 0; i < 1000; i += 1) {
    requests += 1;
    const res = await fetch(`${base}/api/repo/objects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(makeObject(5000 + i)),
    });
    if (!res.ok) throw new Error(`old path failed ${res.status}`);
    await res.arrayBuffer();
  }
  await repo.flush();
  console.log(
    JSON.stringify({
      path: 'old_per_request',
      objects: 1000,
      http_requests: requests,
      elapsed_ms: Date.now() - started,
    })
  );
}

/** New path: HttpRepository.batch chunks 1000 objects into ≤500-op requests. */
{
  const fetchLog: string[] = [];
  const countingFetch: typeof fetch = (input, init) => {
    fetchLog.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return globalThis.fetch(input, init);
  };
  const httpRepo = new HttpRepository({ baseUrl: base, fetchImpl: countingFetch });
  const ops: RepoBatchOp[] = Array.from({ length: 1000 }, (_, i) => ({
    op: 'putObject' as const,
    args: makeObject(i),
  }));
  const started = Date.now();
  const results = await httpRepo.batch(ops);
  const elapsed = Date.now() - started;
  console.log(
    JSON.stringify({
      path: 'new_batch',
      objects: results.length,
      all_ok: results.every((r) => r.ok),
      http_requests: fetchLog.length,
      request_count_attr: httpRepo.requestCount,
      elapsed_ms: elapsed,
    })
  );
  // Verify derived index parity after batch import.
  const hits = await httpRepo.query('seed-searchable');
  console.log(JSON.stringify({ batch_query_hits: hits.length }));
}

/** Same-tick write aggregation check. */
{
  const fetchLog: string[] = [];
  const httpRepo = new HttpRepository({
    baseUrl: base,
    fetchImpl: (input, init) => {
      fetchLog.push(`${init?.method ?? 'GET'} ${String(input)}`);
      return globalThis.fetch(input, init);
    },
  });
  await Promise.all([
    httpRepo.putObject(makeObject(9001)),
    httpRepo.putRelation({
      src_id: 'obj_seed_9001',
      dst_id: 'obj_seed_0',
      kind: 'references',
      actor_kind: 'human',
      created_at: '2026-01-01T00:00:00.000Z',
    }),
    httpRepo.appendOp({
      op_id: 'op_tick_9001',
      object_id: 'obj_seed_9001',
      spec_urn: SPEC_URNS.NOTE,
      hlc: '0000000001000-00000-devA',
      device_id: 'devA',
      app_id: 'shiguang-web',
      actor_kind: 'human',
      op_type: 'add',
      path: 'payload',
      merge_hint: 'lww',
      value_json: '{}',
      created_at: '2026-01-01T00:00:00.000Z',
    }),
  ]);
  console.log(
    JSON.stringify({
      same_tick_writes: 3,
      http_requests: fetchLog.length,
      requests: fetchLog,
    })
  );
}

/** Single capture-like submission flow: old serial vs new Promise.all grouping. */
{
  const rawEntry = (id: string) => ({
    raw_id: id,
    modality: 'text' as const,
    content_text: '真实提交流程样本',
    blob_ids: [],
    source_device: 'dev_test',
    source_app: 'test',
    captured_at: '2026-01-01T00:00:00.000Z',
    hlc: '0000000001000-00000-devA',
  });
  const run = (id: string) => ({
    run_id: id,
    raw_id: `raw_${id}`,
    idempotency_key: id,
    provider: 'builtin',
    model_name: 'test',
    prompt_version: 'v1',
    status: 'succeeded' as const,
    outputs: [],
    created_at: '2026-01-01T00:00:00.000Z',
  });
  const op = (id: string, objectId: string) => ({
    op_id: id,
    object_id: objectId,
    spec_urn: SPEC_URNS.NOTE,
    hlc: '0000000001000-00000-devA',
    device_id: 'devA',
    app_id: 'shiguang-web',
    actor_kind: 'human' as const,
    op_type: 'set' as const,
    path: 'payload',
    merge_hint: 'lww' as const,
    value_json: '{}',
    created_at: '2026-01-01T00:00:00.000Z',
  });
  const relation = (objectId: string, rawId: string) => ({
    src_id: objectId,
    dst_id: rawId,
    kind: 'derived_from' as const,
    actor_kind: 'ai' as const,
    created_at: '2026-01-01T00:00:00.000Z',
  });
  const activity = (id: string) => ({
    log_id: id,
    kind: 'search' as const,
    created_at: '2026-01-01T00:00:00.000Z',
    actor_kind: 'human' as const,
    text: 'submit',
    scope: 'search',
    hit_count: 1,
  });

  // old: 2 objects created sequentially, each 3 serial writes + raw/run/run/activity = 10 requests
  {
    const fetchLog: string[] = [];
    const httpRepo = new HttpRepository({
      baseUrl: base,
      fetchImpl: (input, init) => {
        fetchLog.push(`${init?.method ?? 'GET'} ${String(input)}`);
        return globalThis.fetch(input, init);
      },
    });
    await httpRepo.putRawEntry(rawEntry('raw_submit_old'));
    await httpRepo.putProcessingRun(run('run_submit_old_1'));
    for (let i = 0; i < 2; i += 1) {
      await httpRepo.putObject(makeObject(9100 + i));
      await httpRepo.putRelation(relation(`obj_seed_${9100 + i}`, 'raw_submit_old'));
      await httpRepo.appendOp(op(`op_submit_old_${i}`, `obj_seed_${9100 + i}`));
    }
    await httpRepo.putProcessingRun(run('run_submit_old_2'));
    await httpRepo.putActivityLog(activity('log_submit_old'));
    console.log(
      JSON.stringify({
        path: 'submit_old_serial',
        writes: 10,
        http_requests: fetchLog.length,
      })
    );
  }

  // new: Promise.all clusters (App.tsx capture write path) aggregate into batches
  {
    const fetchLog: string[] = [];
    const httpRepo = new HttpRepository({
      baseUrl: base,
      fetchImpl: (input, init) => {
        fetchLog.push(`${init?.method ?? 'GET'} ${String(input)}`);
        return globalThis.fetch(input, init);
      },
    });
    await httpRepo.putRawEntry(rawEntry('raw_submit_new'));
    await httpRepo.putProcessingRun(run('run_submit_new_1'));
    for (let i = 0; i < 2; i += 1) {
      await Promise.all([
        httpRepo.putObject(makeObject(9200 + i)),
        httpRepo.putRelation(relation(`obj_seed_${9200 + i}`, 'raw_submit_new')),
        httpRepo.appendOp(op(`op_submit_new_${i}`, `obj_seed_${9200 + i}`)),
      ]);
    }
    await httpRepo.putProcessingRun(run('run_submit_new_2'));
    await httpRepo.putActivityLog(activity('log_submit_new'));
    console.log(
      JSON.stringify({
        path: 'submit_new_batched',
        writes: 10,
        http_requests: fetchLog.length,
        requests: fetchLog,
      })
    );
  }
}

await new Promise<void>((resolve) => server.close(() => resolve()));
await repo.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log('\ndone');
