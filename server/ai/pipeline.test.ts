import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  SPEC_URNS,
  applySyncOp,
  buildIdempotencyKey,
  buildSearchDoc,
  routeCapture,
  validateObjectPayload,
  type ShiguangObject,
  type SyncOp,
} from '../../packages/core/src/index';
import { filterTriageItemsByScope } from '../../src/components/shared/scopeActions';
import { createApp } from './app';

/**
 * Real-AI pipeline test (ADR-004 §4, de-mocked):
 * - only fixture INPUT data is used; AI responses are never fabricated;
 * - when the real `/api/ai/triage` upstream is unavailable, the test calls
 *   `t.skip` with the reason;
 * - failure-injection cases use local fault servers (5xx / hang) and pure
 *   core logic, never mocked AI response content.
 */

let server: http.Server;
let base: string;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  base = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const FIXTURE_RAW = {
  raw_id: 'raw_pipeline_fixture_1',
  modality: 'text' as const,
  content_text: '明天上午10点提醒我给车辆做保养，顺便记一下保养预算 300 元',
  blob_ids: [],
  source_device: 'dev_pipeline_test',
  source_app: 'shiguang-web',
  captured_at: '2026-12-24T08:00:00.000Z',
  hlc: '0000000001000-00000-devPipe',
};

interface TriageItem {
  spec_urn: string;
  tags?: string[];
  payload: Record<string, unknown>;
  confidence_note?: string;
}

interface TriageResponse {
  provider?: string;
  model_name?: string;
  items?: TriageItem[];
  error?: string;
  code?: string;
}

async function callRealTriage(): Promise<{ status: number; data: TriageResponse | null }> {
  const response = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw_id: FIXTURE_RAW.raw_id, text: FIXTURE_RAW.content_text, modality: 'text' }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = (await response.json().catch(() => null)) as TriageResponse | null;
  return { status: response.status, data };
}

test('real AI endpoint: RawEntry → triage → validate → routeCapture → applySyncOp → buildSearchDoc', async (t) => {
  let triage: { status: number; data: TriageResponse | null };
  try {
    triage = await callRealTriage();
  } catch (err) {
    t.skip(`真实 AI 端点不可达，跳过全链路测试：${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (triage.status !== 200 || !Array.isArray(triage.data?.items) || triage.data.items.length === 0) {
    t.skip(
      `真实 AI 端点不可用（HTTP ${triage.status}：${triage.data?.error ?? '无 items'}），跳过全链路测试，不伪造 AI 响应。`
    );
    return;
  }

  const items = triage.data!.items!;
  const valid = items.filter((item) => validateObjectPayload(item.spec_urn, item.payload ?? {}).valid);
  const scoped = filterTriageItemsByScope(valid, [
    SPEC_URNS.TODO, SPEC_URNS.NOTE, SPEC_URNS.MEDIA, SPEC_URNS.IDEA, SPEC_URNS.TASK, SPEC_URNS.CLIP,
  ]);
  assert.ok(scoped.length > 0, '真实 AI 输出应至少有一条符合 spec 契约与作用域的 item');

  const route = routeCapture({ text: FIXTURE_RAW.content_text, specUrns: [scoped[0]!.spec_urn] }, []);
  assert.ok(['new', 'append', 'confirm'].includes(route.decision));

  const hlc = buildIdempotencyKey(FIXTURE_RAW.raw_id, 'v1.0', scoped[0]!.spec_urn, triage.data!.provider ?? 'real');
  assert.match(hlc, /^raw_pipeline_fixture_1::v1\.0::/);

  const now = new Date().toISOString();
  const obj: ShiguangObject = {
    object_id: 'obj_pipeline_real',
    spec_urn: scoped[0]!.spec_urn,
    schema_version: '1.0.0',
    raw_entry_ids: [FIXTURE_RAW.raw_id],
    tags: scoped[0]!.tags ?? [],
    privacy: { local_only: false, allow_vector: true },
    payload: scoped[0]!.payload,
    field_locks: {},
    version_hlc: '0000000002000-00000-devPipe',
    created_at: now,
    updated_at: now,
  };
  const setOp: SyncOp = {
    op_id: 'op_pipeline_real',
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: obj.version_hlc,
    device_id: 'dev_pipeline_test',
    app_id: 'shiguang-web',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload',
    merge_hint: 'lww',
    value_json: JSON.stringify(scoped[0]!.payload),
    created_at: now,
  };
  const applied = applySyncOp(obj, setOp);
  assert.equal(applied.applied, true);
  assert.equal(applied.object.version_hlc, setOp.hlc);
  assert.deepEqual(applied.object.payload, scoped[0]!.payload);

  const humanOp: SyncOp = { ...setOp, op_id: 'op_pipeline_human', actor_kind: 'human', path: 'payload.title', value_json: JSON.stringify('人工确认标题') };
  const humanApplied = applySyncOp(applied.object, humanOp);
  assert.equal(humanApplied.applied, true);
  assert.equal(humanApplied.object.field_locks['payload.title']?.locked_by, 'human');

  const doc = buildSearchDoc(applied.object);
  assert.equal(doc.object_id, 'obj_pipeline_real');
  assert.equal(doc.spec_urn, scoped[0]!.spec_urn);
  assert.ok(doc.title || doc.body, 'SearchDoc 投影应包含标题或正文');
  assert.ok(doc.fields && Object.keys(doc.fields).length > 0);
});

test('failure injection (non-mock): upstream 5xx returns upstream_error', async () => {
  const fault = http.createServer((_req, res) => {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'injected upstream failure' }));
  });
  await new Promise<void>((resolve) => fault.listen(0, '127.0.0.1', resolve));
  const addr = fault.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    const response = await fetch(`${base}/api/ai/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts: ['fault probe'],
        settings: { provider: 'openai_compatible', base_url: `http://127.0.0.1:${addr.port}/v1` },
      }),
    });
    assert.equal(response.status, 502);
    const data = (await response.json()) as { code: string; error: string };
    assert.equal(data.code, 'upstream_error');
    assert.ok(data.error.length > 0);
  } finally {
    await new Promise<void>((resolve) => fault.close(() => resolve()));
  }
});

test('failure injection (non-mock): hanging upstream returns upstream_timeout', async () => {
  const fault = http.createServer((_req, _res) => {
    // deliberately never respond; client-side timeout fires
  });
  await new Promise<void>((resolve) => fault.listen(0, '127.0.0.1', resolve));
  const addr = fault.address();
  assert.ok(addr && typeof addr === 'object');
  const previous = process.env.AI_EMBEDDING_TIMEOUT_MS;
  process.env.AI_EMBEDDING_TIMEOUT_MS = '60';
  try {
    const response = await fetch(`${base}/api/ai/embed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        texts: ['timeout probe'],
        settings: { provider: 'openai_compatible', base_url: `http://127.0.0.1:${addr.port}/v1` },
      }),
    });
    assert.equal(response.status, 504);
    const data = (await response.json()) as { code: string };
    assert.equal(data.code, 'upstream_timeout');
  } finally {
    if (previous === undefined) delete process.env.AI_EMBEDDING_TIMEOUT_MS;
    else process.env.AI_EMBEDDING_TIMEOUT_MS = previous;
    fault.closeAllConnections?.();
    await new Promise<void>((resolve) => fault.close(() => resolve()));
  }
});

test('failure injection (pure core): out-of-range spec and human lock conflict', () => {
  const allowed = [SPEC_URNS.TODO, SPEC_URNS.NOTE];
  const items = [
    { spec_urn: 'urn:shiguang:object:unknown:99', payload: {} },
    { spec_urn: SPEC_URNS.TODO, payload: { title: '合法待办', status: 'open' } },
  ];
  assert.deepEqual(
    filterTriageItemsByScope(items, allowed).map((i) => i.spec_urn),
    [SPEC_URNS.TODO]
  );

  const now = new Date().toISOString();
  const obj: ShiguangObject = {
    object_id: 'obj_lock_test',
    spec_urn: SPEC_URNS.TODO,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title: '人工标题', status: 'open' },
    field_locks: { 'payload.title': { locked_by: 'human', hlc: '0000000001000-00000-devA', updated_at: now } },
    version_hlc: '0000000001000-00000-devA',
    created_at: now,
    updated_at: now,
  };
  const aiOp: SyncOp = {
    op_id: 'op_ai_lock_conflict',
    object_id: obj.object_id,
    spec_urn: obj.spec_urn,
    hlc: '0000000002000-00000-devAI',
    device_id: 'ai_worker',
    app_id: 'triage',
    actor_kind: 'ai',
    op_type: 'set',
    path: 'payload.title',
    value_json: JSON.stringify('AI 改写标题'),
    created_at: now,
  };
  const result = applySyncOp(obj, aiOp);
  assert.equal(result.applied, false);
  assert.equal(result.reason, 'blocked_by_human_lock');
});
