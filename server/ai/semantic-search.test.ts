import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '../../packages/core/src/index';
import { createApp } from './app';
import { attachSemanticIndex, SEMANTIC_PROVIDER_META_KEY } from './semantic-index';
import { ServerRepository } from '../repo/engine';
import { PersistentStore } from '../repo/store';
import type { SemanticEmbeddingProviderChoice } from './config';

/**
 * Hybrid (semantic + lexical) search contract tests (requirement 8 +
 * provider-switchable follow-up).
 *
 * Upstreams are real local HTTP servers speaking the OpenAI-compatible
 * `/embeddings` wire format with deterministic **test vectors** and DIFFERENT
 * dimensions per provider (local = 2-dim, siliconflow = 3-dim) so dimension-
 * agnostic storage / cosine / space isolation are exercised for real:
 * - local (AI_EMBEDDING_*) vectors: [1,0] finance, [0,1] travel, [1,1] other
 * - siliconflow (bge-m3) vectors: [1,0,0] finance, [0,1,0] travel, [0,0,1] other
 */

const LOCAL_VECTOR = (text: string): number[] => {
  if (/发票|报销|单据|财务/.test(text)) return [1, 0];
  if (/旅行|徒步|云南/.test(text)) return [0, 1];
  return [1, 1];
};
const SF_VECTOR = (text: string): number[] => {
  if (/发票|报销|单据|财务/.test(text)) return [1, 0, 0];
  if (/旅行|徒步|云南/.test(text)) return [0, 1, 0];
  return [0, 0, 1];
};

interface FakeEmbeddingUpstream {
  base_url: string;
  requests: Array<{ model: string; input: string[] }>;
  setStatus: (status: number) => void;
  close: () => Promise<void>;
}

function startEmbeddingUpstream(
  vectorFor: (text: string) => number[],
  defaultModel: string
): Promise<FakeEmbeddingUpstream> {
  const requests: Array<{ model: string; input: string[] }> = [];
  let forcedStatus = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      let body: { model?: string; input?: string[] | string } = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as typeof body;
      } catch {
        body = {};
      }
      const inputs = Array.isArray(body.input) ? body.input : [String(body.input ?? '')];
      requests.push({ model: body.model ?? '', input: inputs });
      if (forcedStatus) {
        res.writeHead(forcedStatus, { 'Content-Type': 'application/json' });
        res.end('{"message":"forced failure"}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          model: body.model ?? defaultModel,
          data: inputs.map((text, index) => ({ index, embedding: vectorFor(text) })),
        })
      );
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      resolve({
        base_url: `http://127.0.0.1:${addr.port}`,
        requests,
        setStatus: (status: number) => {
          forcedStatus = status;
        },
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

function note(
  id: string,
  title: string,
  content: string,
  overrides: Partial<ShiguangObject> = {}
): ShiguangObject {
  return {
    object_id: id,
    spec_urn: SPEC_URNS.NOTE,
    schema_version: '1.0.0',
    raw_entry_ids: [],
    tags: [],
    privacy: { local_only: false, allow_vector: true },
    payload: { title, content, status: 'draft' },
    field_locks: {},
    version_hlc: '0000000001000-00000-devA',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

async function waitFor(check: () => Promise<boolean> | boolean, timeoutMs = 4000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('waitFor timed out');
}

interface HarnessOptions {
  /** AI_SEMANTIC_EMBEDDING_PROVIDER; default 'siliconflow' for legacy tests. */
  provider?: SemanticEmbeddingProviderChoice;
  /** Whether the local AI_EMBEDDING_* service is configured (default false). */
  localConfigured?: boolean;
}

interface Harness {
  base: string;
  repo: ServerRepository;
  sf: FakeEmbeddingUpstream;
  local: FakeEmbeddingUpstream;
  post: (route: string, body: unknown) => Promise<{ status: number; data: Record<string, unknown> }>;
  get: (route: string) => Promise<{ status: number; data: Record<string, unknown> }>;
  close: () => Promise<void>;
}

const ENV_KEYS = [
  'SILICONFLOW_BASE_URL',
  'SILICONFLOW_API_KEY',
  'SILICONFLOW_EMBEDDING_MODEL',
  'AI_EMBEDDING_BASE_URL',
  'AI_EMBEDDING_API_KEY',
  'AI_EMBEDDING_MODEL',
  'AI_EMBEDDING_DIMENSION',
  'AI_EMBEDDING_DIMENSION_PARAM',
  'AI_EMBEDDING_TIMEOUT_MS',
  'AI_SEMANTIC_EMBEDDING_PROVIDER',
  'AI_SEMANTIC_MIN_SIMILARITY',
  'AI_SEMANTIC_LOCAL_MIN_SIMILARITY',
  'AI_SEMANTIC_SILICONFLOW_MIN_SIMILARITY',
  'AI_SEMANTIC_TIMEOUT_MS',
  'AI_SEMANTIC_TOP_K',
  'AI_SEMANTIC_DIMENSION',
] as const;

async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const provider = options.provider ?? 'siliconflow';
  const localConfigured = options.localConfigured === true;
  const sf = await startEmbeddingUpstream(SF_VECTOR, 'BAAI/bge-m3');
  const local = await startEmbeddingUpstream(LOCAL_VECTOR, 'wemm-test');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-semantic-'));
  const prev: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) prev[key] = process.env[key];
  for (const key of ENV_KEYS) delete process.env[key];

  process.env.SILICONFLOW_BASE_URL = sf.base_url;
  process.env.SILICONFLOW_API_KEY = 'test-key';
  process.env.AI_SEMANTIC_EMBEDDING_PROVIDER = provider;
  process.env.AI_SEMANTIC_LOCAL_MIN_SIMILARITY = '0.5';
  process.env.AI_SEMANTIC_SILICONFLOW_MIN_SIMILARITY = '0.5';
  process.env.AI_SEMANTIC_TIMEOUT_MS = '3000';
  if (localConfigured) {
    process.env.AI_EMBEDDING_BASE_URL = local.base_url;
    process.env.AI_EMBEDDING_API_KEY = 'local-key';
    process.env.AI_EMBEDDING_MODEL = 'wemm-test';
    // Fake local endpoint returns 2-dim test vectors; dimension comes from config.
    process.env.AI_EMBEDDING_DIMENSION = '2';
    process.env.AI_EMBEDDING_DIMENSION_PARAM = 'dimension';
    process.env.AI_EMBEDDING_TIMEOUT_MS = '3000';
  } else {
    // Remote endpoint without a key → the local provider stays unconfigured.
    process.env.AI_EMBEDDING_BASE_URL = 'https://disabled.example.com/v1';
    process.env.AI_EMBEDDING_API_KEY = '';
    process.env.AI_EMBEDDING_MODEL = 'wemm-test';
  }

  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }), {
    deferStartupCheck: true,
  });
  const server = http.createServer(createApp({ repository: repo, auth: { rateLimitPerMin: 1000 } }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;

  const request = async (method: string, route: string, body?: unknown) => {
    const response = await fetch(`${base}${route}`, {
      method,
      ...(body !== undefined
        ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: response.status, data };
  };

  return {
    base,
    repo,
    sf,
    local,
    post: (route, body) => request('POST', route, body),
    get: (route) => request('GET', route),
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await sf.close();
      await local.close();
      await repo.close();
      fs.rmSync(dir, { recursive: true, force: true });
      for (const key of ENV_KEYS) {
        const value = prev[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

test('siliconflow provider: incremental create/edit/delete + hybrid fusion over HTTP', async () => {
  const h = await startHarness({ provider: 'siliconflow' });
  attachSemanticIndex(h.repo);
  try {
    const invoice = note('obj_invoice', '报销流程说明', '差旅发票贴票后提交财务');
    const travel = note('obj_travel', '周末旅行计划', '去云南徒步');
    const secret = note('obj_secret', '私密发票', '本地保存不出网', {
      privacy: { local_only: true, allow_vector: false },
    });
    await h.repo.putObject(invoice);
    await h.repo.putObject(travel);
    await h.repo.putObject(secret);

    // 1) Incremental indexing: create → embedding row stored with provider/model/dim/hash.
    await waitFor(async () => (await h.repo.getEmbedding('obj_invoice')) !== null);
    await waitFor(async () => (await h.repo.getEmbedding('obj_travel')) !== null);
    const invoiceRow = await h.repo.getEmbedding('obj_invoice');
    assert.deepEqual(invoiceRow!.vector, [1, 0, 0]);
    assert.equal(invoiceRow!.provider, 'siliconflow');
    assert.equal(invoiceRow!.model, 'BAAI/bge-m3');
    assert.equal(invoiceRow!.dimension, 3);
    assert.ok(typeof invoiceRow!.content_hash === 'string' && invoiceRow!.content_hash.length === 64);
    // local_only objects never leave the device → no embedding.
    assert.equal(await h.repo.getEmbedding('obj_secret'), null);
    assert.equal(h.local.requests.length, 0, 'siliconflow-only mode must not touch the local endpoint');

    // 2) Hybrid hit: query matches the invoice document on BOTH channels.
    const hybrid = await h.post('/api/ai/search', { term: '报销' });
    assert.equal(hybrid.status, 200);
    assert.equal(hybrid.data.mode, 'hybrid');
    assert.equal(hybrid.data.degraded, false);
    const semanticMeta = hybrid.data.semantic as Record<string, unknown>;
    assert.equal(semanticMeta.status, 'ok');
    assert.equal(semanticMeta.provider, 'siliconflow');
    assert.equal(semanticMeta.model, 'BAAI/bge-m3');
    assert.equal(semanticMeta.min_similarity, 0.5);
    assert.equal(semanticMeta.fallback_used, false);
    const results = hybrid.data.results as Array<Record<string, unknown>>;
    const top = results[0]!;
    assert.equal(top.object_id, 'obj_invoice');
    assert.equal(top.match_source, 'hybrid');
    assert.equal(top.semantic_similarity, 1);
    // Travel doc is orthogonal to the query vector → filtered by minSimilarity.
    assert.equal(results.some((r) => r.object_id === 'obj_travel'), false);

    // 3) Semantic-only recall: no lexical token overlap, only vector similarity.
    const semanticOnly = await h.post('/api/ai/search', { term: '单据审核' });
    assert.equal(semanticOnly.data.mode, 'hybrid');
    const semResults = semanticOnly.data.results as Array<Record<string, unknown>>;
    assert.equal(semResults.length, 1);
    assert.equal(semResults[0]!.object_id, 'obj_invoice');
    assert.equal(semResults[0]!.match_source, 'semantic');
    assert.deepEqual(semResults[0]!.matched_fields, []);
    assert.equal((semanticOnly.data.semantic as Record<string, unknown>).candidates, 1);

    // 4) Content edit → incremental re-embed (vector changes, hash changes).
    const oldHash = invoiceRow!.content_hash;
    await h.repo.putObject({
      ...invoice,
      payload: { title: '季度总结', content: '本季度交付复盘', status: 'draft' },
      updated_at: '2026-01-02T00:00:00.000Z',
    });
    await waitFor(async () => {
      const row = await h.repo.getEmbedding('obj_invoice');
      return Boolean(row && row.content_hash !== oldHash && row.vector[0] === 0);
    });
    const afterEdit = await h.post('/api/ai/search', { term: '单据审核' });
    assert.equal((afterEdit.data.results as unknown[]).length, 0);

    // 5) Soft delete → search doc removed → vector cleaned up.
    await h.repo.putObject({ ...invoice, deleted_at: '2026-01-03T00:00:00.000Z' });
    await waitFor(async () => (await h.repo.getEmbedding('obj_invoice')) === null);

    // 6) Status + manual reindex endpoint.
    const status = await h.get('/api/ai/semantic/status');
    assert.equal(status.status, 200);
    assert.equal(status.data.enabled, true);
    assert.equal(status.data.choice, 'siliconflow');
    assert.equal((status.data.provider as Record<string, unknown>).id, 'siliconflow');
    assert.equal((status.data.provider as Record<string, unknown>).model, 'BAAI/bge-m3');
    assert.equal(status.data.model, 'BAAI/bge-m3');
    assert.equal(status.data.total_active, 1); // only obj_travel remains active
    assert.equal(status.data.indexed, 1);
    const reindex = await h.post('/api/ai/semantic/reindex', {});
    assert.equal(reindex.status, 200);
    assert.equal(reindex.data.ok, true);
    assert.equal(reindex.data.queued, 1);
  } finally {
    await h.close();
  }
});

test('auto prefers the configured local AI_EMBEDDING_* service and stores generic-dimension vectors', async () => {
  const h = await startHarness({ provider: 'auto', localConfigured: true });
  attachSemanticIndex(h.repo);
  try {
    const invoice = note('obj_invoice', '报销流程说明', '差旅发票贴票后提交财务');
    const travel = note('obj_travel', '周末旅行计划', '去云南徒步');
    await h.repo.putObject(invoice);
    await h.repo.putObject(travel);
    await waitFor(async () => (await h.repo.getEmbedding('obj_invoice')) !== null);
    await waitFor(async () => (await h.repo.getEmbedding('obj_travel')) !== null);

    const row = await h.repo.getEmbedding('obj_invoice');
    assert.equal(row!.provider, 'local');
    assert.equal(row!.model, 'wemm-test');
    assert.equal(row!.dimension, 2, 'local fake endpoint returns 2-dim vectors');
    assert.deepEqual(row!.vector, [1, 0]);
    assert.equal(h.sf.requests.length, 0, 'auto + configured local must not call SiliconFlow');

    const status = await h.get('/api/ai/semantic/status');
    assert.equal(status.data.choice, 'auto');
    assert.equal(status.data.configured_choice, 'auto');
    const provider = status.data.provider as Record<string, unknown>;
    assert.equal(provider.id, 'local');
    assert.equal(provider.model, 'wemm-test');
    assert.equal(provider.dimension, 2, 'dimension follows the local provider config (generic, not 1024-only)');
    assert.equal(provider.min_similarity, 0.5);
    assert.equal(status.data.indexed, 2);
    assert.deepEqual(
      (status.data.chain as Array<Record<string, unknown>>).map((p) => p.id),
      ['local', 'siliconflow']
    );
    // Local-space coverage counted rows of dimension 2.
    assert.equal((status.data.fallback as Record<string, unknown>).indexed, 0);

    const hybrid = await h.post('/api/ai/search', { term: '单据审核' });
    assert.equal(hybrid.data.mode, 'hybrid');
    const meta = hybrid.data.semantic as Record<string, unknown>;
    assert.equal(meta.provider, 'local');
    assert.equal(meta.model, 'wemm-test');
    assert.equal(meta.fallback_used, false);
    const results = hybrid.data.results as Array<Record<string, unknown>>;
    assert.equal(results[0]!.object_id, 'obj_invoice');
    assert.equal(results[0]!.semantic_similarity, 1);
  } finally {
    await h.close();
  }
});

test('switching provider invalidates the old vector space and re-embeds (no cross-model comparison)', async () => {
  const h = await startHarness({ provider: 'siliconflow', localConfigured: true });
  attachSemanticIndex(h.repo);
  try {
    const invoice = note('obj_invoice', '报销流程说明', '差旅发票贴票后提交财务');
    await h.repo.putObject(invoice);
    await waitFor(async () => (await h.repo.getEmbedding('obj_invoice')) !== null);
    const before = await h.repo.getEmbedding('obj_invoice');
    assert.equal(before!.provider, 'siliconflow');
    assert.equal(before!.dimension, 3);

    // Switch to local via the settings-facing endpoint.
    const switched = await h.post('/api/ai/semantic/provider', { provider: 'local' });
    assert.equal(switched.status, 200);
    assert.equal(switched.data.ok, true);
    assert.equal(switched.data.choice, 'local');
    assert.equal(switched.data.queued, 1);
    const statusAfter = switched.data.status as Record<string, unknown>;
    assert.equal(statusAfter.choice, 'local');
    assert.equal((statusAfter.provider as Record<string, unknown>).id, 'local');
    // Persisted in repo meta so a restart keeps the switch.
    assert.equal(await h.repo.getMeta<string>(SEMANTIC_PROVIDER_META_KEY), 'local');

    // Old 3-dim rows are re-embedded into the 2-dim local space.
    await waitFor(async () => {
      const row = await h.repo.getEmbedding('obj_invoice');
      return Boolean(row && row.provider === 'local' && row.dimension === 2);
    });
    const after = await h.repo.getEmbedding('obj_invoice');
    assert.equal(after!.provider, 'local');
    assert.equal(after!.model, 'wemm-test');
    assert.equal(after!.dimension, 2);
    assert.deepEqual(after!.vector, [1, 0]);

    const hybrid = await h.post('/api/ai/search', { term: '单据审核' });
    const meta = hybrid.data.semantic as Record<string, unknown>;
    assert.equal(meta.provider, 'local');
    assert.equal(meta.model, 'wemm-test');
    assert.equal(meta.indexed, 1);
    assert.equal((hybrid.data.results as Array<Record<string, unknown>>)[0]!.object_id, 'obj_invoice');

    // Invalid provider is rejected.
    const bad = await h.post('/api/ai/semantic/provider', { provider: 'openai' });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'invalid_request');
  } finally {
    await h.close();
  }
});

test('vectors from different provider spaces are never mixed in one ranking', async () => {
  const h = await startHarness({ provider: 'local', localConfigured: true });
  attachSemanticIndex(h.repo);
  try {
    const finance = note('obj_finance', '报销流程说明', '差旅发票贴票后提交财务');
    const travel = note('obj_travel', '周末旅行计划', '去云南徒步');
    await h.repo.putObject(finance);
    await h.repo.putObject(travel);
    await waitFor(async () => (await h.repo.getEmbedding('obj_finance')) !== null);
    await waitFor(async () => (await h.repo.getEmbedding('obj_travel')) !== null);

    // Force obj_travel's row into the siliconflow space (3-dim vector, exact
    // match for the finance query) — it must NOT be compared against a local
    // 2-dim query vector.
    await h.repo.putEmbedding({
      object_id: 'obj_travel',
      vector: [1, 0, 0],
      provider: 'siliconflow',
      model: 'BAAI/bge-m3',
      dimension: 3,
      updated_at: '2026-01-02T00:00:00.000Z',
      content_hash: 'manual-sf-space',
    });

    const localSearch = await h.post('/api/ai/search', { term: '单据审核' });
    const localMeta = localSearch.data.semantic as Record<string, unknown>;
    assert.equal(localMeta.provider, 'local');
    assert.equal(localMeta.indexed, 1, 'only the local-space row is scanned');
    const localIds = (localSearch.data.results as Array<Record<string, unknown>>).map((r) => r.object_id);
    assert.ok(localIds.includes('obj_finance'));
    assert.equal(localIds.includes('obj_travel'), false, 'siliconflow-space row must not leak into local ranking');

    // Explicitly selecting siliconflow ranks only the siliconflow-space row.
    await h.repo.setMeta(SEMANTIC_PROVIDER_META_KEY, 'siliconflow');
    const sfSearch = await h.post('/api/ai/search', { term: '单据审核' });
    const sfMeta = sfSearch.data.semantic as Record<string, unknown>;
    assert.equal(sfMeta.provider, 'siliconflow');
    assert.equal(sfMeta.indexed, 1);
    const sfIds = (sfSearch.data.results as Array<Record<string, unknown>>).map((r) => r.object_id);
    assert.ok(sfIds.includes('obj_travel'));
    assert.equal(sfIds.includes('obj_finance'), false);
  } finally {
    await h.close();
  }
});

test('degradation chain: local failure → siliconflow → keyword-only (degraded)', async () => {
  const h = await startHarness({ provider: 'auto', localConfigured: true });
  attachSemanticIndex(h.repo);
  try {
    // Local endpoint down during indexing → flush falls back to SiliconFlow and
    // rows are stored in the siliconflow space (served as the query-time fallback).
    h.local.setStatus(500);
    const invoice = note('obj_invoice', '报销流程说明', '差旅发票贴票后提交财务');
    await h.repo.putObject(invoice);
    await waitFor(async () => (await h.repo.getEmbedding('obj_invoice')) !== null);
    const row = await h.repo.getEmbedding('obj_invoice');
    assert.equal(row!.provider, 'siliconflow');
    assert.equal(row!.dimension, 3);

    // Query: primary local fails → fallback siliconflow answers (fallback_used=true).
    const viaFallback = await h.post('/api/ai/search', { term: '单据审核' });
    assert.equal(viaFallback.data.mode, 'hybrid');
    assert.equal(viaFallback.data.degraded, false);
    const fallbackMeta = viaFallback.data.semantic as Record<string, unknown>;
    assert.equal(fallbackMeta.provider, 'siliconflow');
    assert.equal(fallbackMeta.fallback_used, true);
    const fallbackResults = viaFallback.data.results as Array<Record<string, unknown>>;
    assert.equal(fallbackResults[0]!.object_id, 'obj_invoice');
    assert.equal(fallbackResults[0]!.match_source, 'semantic');

    // Now SiliconFlow fails too → fresh query degrades to keyword-only.
    h.sf.setStatus(500);
    const degraded = await h.post('/api/ai/search', { term: '财务' });
    assert.equal(degraded.status, 200);
    assert.equal(degraded.data.mode, 'lexical');
    assert.equal(degraded.data.degraded, true);
    const meta = degraded.data.semantic as Record<string, unknown>;
    assert.equal(meta.status, 'unavailable');
    assert.equal(meta.provider, 'local');
    assert.match(String(meta.reason ?? ''), /HTTP 500|超时|失败/);
    assert.ok(String(meta.hint ?? '').length > 0);
    // Lexical results are still returned for the keyword.
    const results = degraded.data.results as Array<Record<string, unknown>>;
    assert.ok(results.some((r) => r.object_id === 'obj_invoice'));
  } finally {
    await h.close();
  }
});

test('hybrid search reports disabled (no provider configured) and empty_index without failing', async () => {
  const disabled = await startHarness({ provider: 'auto', localConfigured: false });
  try {
    // Remove SiliconFlow too → no provider configured at all.
    delete process.env.SILICONFLOW_API_KEY;
    process.env.SILICONFLOW_BASE_URL = 'https://api.siliconflow.cn/v1';
    await disabled.repo.putObject(note('obj_travel', '周末旅行计划', '去云南徒步'));
    const res = await disabled.post('/api/ai/search', { term: '旅行' });
    assert.equal(res.status, 200);
    assert.equal(res.data.mode, 'lexical');
    assert.equal(res.data.degraded, false);
    assert.equal((res.data.semantic as Record<string, unknown>).status, 'disabled');
    assert.equal((res.data.results as unknown[]).length, 1);
  } finally {
    await disabled.close();
  }

  const empty = await startHarness({ provider: 'siliconflow' });
  attachSemanticIndex(empty.repo);
  try {
    // Query before any object exists → embedding call succeeds but index is empty.
    const res = await empty.post('/api/ai/search', { term: '单据审核' });
    assert.equal(res.status, 200);
    assert.equal(res.data.mode, 'lexical');
    assert.equal(res.data.degraded, false);
    assert.equal((res.data.semantic as Record<string, unknown>).status, 'empty_index');
  } finally {
    await empty.close();
  }
});

test('POST /api/ai/search validates the request and empty terms skip the embedding endpoints', async () => {
  const h = await startHarness({ provider: 'siliconflow' });
  attachSemanticIndex(h.repo);
  try {
    const bad = await h.post('/api/ai/search', {});
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'invalid_request');

    const beforeSf = h.sf.requests.length;
    const beforeLocal = h.local.requests.length;
    const browse = await h.post('/api/ai/search', { term: '   ' });
    assert.equal(browse.status, 200);
    assert.equal(browse.data.mode, 'lexical');
    assert.equal((browse.data.semantic as Record<string, unknown>).status, 'skipped');
    assert.equal(h.sf.requests.length, beforeSf);
    assert.equal(h.local.requests.length, beforeLocal);
  } finally {
    await h.close();
  }
});

test('semantic index tracks content hash deterministically (same text → no re-embed)', async () => {
  const h = await startHarness({ provider: 'siliconflow' });
  attachSemanticIndex(h.repo);
  try {
    const doc = note('obj_a', '报销流程', '发票贴票');
    await h.repo.putObject(doc);
    await waitFor(async () => (await h.repo.getEmbedding('obj_a')) !== null);
    const callsAfterCreate = h.sf.requests.length;
    const row = await h.repo.getEmbedding('obj_a');
    const expectedHash = crypto
      .createHash('sha256')
      .update('标题：报销流程\n正文：发票贴票')
      .digest('hex');
    assert.equal(row!.content_hash, expectedHash);
    assert.equal(row!.provider, 'siliconflow');

    // Touch without content change: flush skips the embedding request.
    await h.repo.putObject({ ...doc, updated_at: '2026-01-05T00:00:00.000Z' });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(h.sf.requests.length, callsAfterCreate);
  } finally {
    await h.close();
  }
});
