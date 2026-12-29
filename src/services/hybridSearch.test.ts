import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSemanticStatus, reindexSemantic, searchHybrid, setSemanticProvider } from './hybridSearch';

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

test('searchHybrid posts the term and normalises hybrid / degraded responses', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(input);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return jsonResponse({
      results: [
        {
          object_id: 'obj_1',
          spec_urn: 'urn:shiguang:object:note:1',
          title: '报销流程',
          body: '',
          facets: {},
          tags: [],
          updated_at: '2026-01-01T00:00:00.000Z',
          score: 0.03,
          matched_fields: ['title'],
          match_source: 'hybrid',
          semantic_similarity: 0.91,
        },
      ],
      mode: 'hybrid',
      degraded: false,
      semantic: { status: 'ok', model: 'BAAI/bge-m3', indexed: 12, candidates: 1, latency_ms: 180 },
    });
  }) as typeof fetch;

  const res = await searchHybrid('报销', { includeHistory: true, fetchImpl });
  assert.equal(seenUrl, '/api/ai/search');
  assert.equal(seenBody.term, '报销');
  assert.equal(seenBody.include_history, true);
  assert.equal(res.mode, 'hybrid');
  assert.equal(res.degraded, false);
  assert.equal(res.results[0]!.match_source, 'hybrid');
  assert.equal(res.semantic.model, 'BAAI/bge-m3');

  const degradedFetch = (async () =>
    jsonResponse({
      results: [],
      mode: 'lexical',
      degraded: true,
      semantic: { status: 'unavailable', reason: '向量服务超时（15000ms）。', hint: '稍后重试' },
    })) as typeof fetch;
  const degraded = await searchHybrid('报销', { fetchImpl: degradedFetch });
  assert.equal(degraded.degraded, true);
  assert.equal(degraded.semantic.status, 'unavailable');
  assert.match(degraded.semantic.reason ?? '', /超时/);
});

test('searchHybrid throws on error responses instead of returning fake results', async () => {
  const fetchImpl = (async () =>
    jsonResponse({ error: '混合检索失败：HTTP 500', code: 'internal_error' }, 500)) as typeof fetch;
  await assert.rejects(() => searchHybrid('x', { fetchImpl }), /混合检索失败/);
});

test('fetchSemanticStatus + reindexSemantic read the index endpoints', async () => {
  const statusFetch = (async (input: string | URL | Request) => {
    assert.match(String(input), /\/api\/ai\/semantic\/status$/);
    return jsonResponse({
      enabled: true,
      model: 'BAAI/bge-m3',
      base_url: 'https://api.siliconflow.cn/v1',
      dimension: 0,
      total_active: 10,
      indexed: 8,
      pending: 2,
      running: false,
      last_error: null,
      last_indexed_at: '2026-12-29T00:00:00.000Z',
    });
  }) as typeof fetch;
  const status = await fetchSemanticStatus({ fetchImpl: statusFetch });
  assert.equal(status.indexed, 8);
  assert.equal(status.total_active, 10);
  assert.equal(status.pending, 2);

  let seenBody: Record<string, unknown> = {};
  const reindexFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.match(String(input), /\/api\/ai\/semantic\/reindex$/);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return jsonResponse({ ok: true, queued: 3, force: true, status: { indexed: 0, total_active: 3 } });
  }) as typeof fetch;
  const result = await reindexSemantic(true, { fetchImpl: reindexFetch });
  assert.equal(seenBody.force, true);
  assert.equal(result.queued, 3);
});

test('fetchSemanticStatus normalises provider / fallback / chain / coverage fields', async () => {
  const fetchImpl = (async () =>
    jsonResponse({
      enabled: true,
      choice: 'local',
      configured_choice: 'auto',
      override: 'local',
      provider: {
        id: 'local',
        label: 'WeMM Embedding Omni（既有 AI_EMBEDDING_*）',
        model: 'wemm-embedding-omni-0.9b',
        base_url: 'http://127.0.0.1:21101/v1',
        dimension: 1024,
        min_similarity: 0.5,
        configured: true,
        indexed: 6,
      },
      fallback: {
        id: 'siliconflow',
        label: 'SiliconFlow · BAAI/bge-m3',
        model: 'BAAI/bge-m3',
        base_url: 'https://api.siliconflow.cn/v1',
        dimension: 0,
        min_similarity: 0.45,
        configured: true,
        indexed: 0,
      },
      chain: [
        { id: 'local', label: 'l', model: 'wemm', base_url: '', dimension: 1024, min_similarity: 0.5, configured: true, indexed: 6 },
        { id: 'siliconflow', label: 's', model: 'BAAI/bge-m3', base_url: '', dimension: 0, min_similarity: 0.45, configured: true, indexed: 0 },
      ],
      model: 'wemm-embedding-omni-0.9b',
      base_url: 'http://127.0.0.1:21101/v1',
      dimension: 1024,
      total_active: 6,
      indexed: 6,
      pending: 0,
      running: false,
      last_error: null,
      last_indexed_at: '2026-12-29T00:00:00.000Z',
    })) as typeof fetch;
  const status = await fetchSemanticStatus({ fetchImpl });
  assert.equal(status.choice, 'local');
  assert.equal(status.override, 'local');
  assert.equal(status.provider?.id, 'local');
  assert.equal(status.provider?.min_similarity, 0.5);
  assert.equal(status.fallback?.id, 'siliconflow');
  assert.deepEqual(status.chain.map((p) => p.id), ['local', 'siliconflow']);
  assert.equal(status.indexed, 6);
  assert.equal(status.total_active, 6);
});

test('setSemanticProvider posts the provider choice and returns the rebuilt status', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(input);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return jsonResponse({
      ok: true,
      choice: 'siliconflow',
      queued: 6,
      status: {
        enabled: true,
        choice: 'siliconflow',
        configured_choice: 'auto',
        override: 'siliconflow',
        provider:  { id: 'siliconflow', label: 's', model: 'BAAI/bge-m3', base_url: '', dimension: 0, min_similarity: 0.45, configured: true, indexed: 0 },
        fallback: null,
        chain: [],
        total_active: 6,
        indexed: 0,
        pending: 6,
      },
    });
  }) as typeof fetch;
  const result = await setSemanticProvider('siliconflow', { fetchImpl });
  assert.equal(seenUrl, '/api/ai/semantic/provider');
  assert.equal(seenBody.provider, 'siliconflow');
  assert.equal(result.choice, 'siliconflow');
  assert.equal(result.queued, 6);
  assert.equal(result.status.provider?.id, 'siliconflow');
  assert.equal(result.status.pending, 6);

  const rejecting = (async () =>
    jsonResponse({ error: 'provider 只能是 auto / local / siliconflow。', code: 'invalid_request' }, 400)) as typeof fetch;
  await assert.rejects(() => setSemanticProvider('local', { fetchImpl: rejecting }), /provider 只能/);
});
