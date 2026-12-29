import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS, type ShiguangObject } from '../../packages/core/src/index';
import { createApp } from './app';
import { attachSemanticIndex } from './semantic-index';
import { ServerRepository } from '../repo/engine';
import { PersistentStore } from '../repo/store';

/**
 * Hybrid (semantic + lexical) search contract tests (requirement 8).
 *
 * Upstream is a real local HTTP server that speaks the OpenAI-compatible
 * `/embeddings` wire format and assigns **deterministic test vectors** by
 * keyword — assertions cover index maintenance, vector recall, RRF fusion,
 * privacy filtering and lexical degradation, not model quality. Real
 * SiliconFlow bge-m3 recall was verified by hand (see the delivery report).
 */

const VECTOR_FOR = (text: string): number[] => {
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

function startEmbeddingUpstream(): Promise<FakeEmbeddingUpstream> {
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
          model: body.model ?? 'BAAI/bge-m3',
          data: inputs.map((text, index) => ({ index, embedding: VECTOR_FOR(text) })),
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

interface Harness {
  base: string;
  repo: ServerRepository;
  upstream: FakeEmbeddingUpstream;
  post: (route: string, body: unknown) => Promise<{ status: number; data: Record<string, unknown> }>;
  get: (route: string) => Promise<{ status: number; data: Record<string, unknown> }>;
  close: () => Promise<void>;
}

async function startHarness(options: { enabled?: boolean } = {}): Promise<Harness> {
  const upstream = await startEmbeddingUpstream();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-semantic-'));
  const prev = {
    base: process.env.SILICONFLOW_BASE_URL,
    key: process.env.SILICONFLOW_API_KEY,
    min: process.env.AI_SEMANTIC_MIN_SIMILARITY,
    timeout: process.env.AI_SEMANTIC_TIMEOUT_MS,
  };
  process.env.SILICONFLOW_BASE_URL = options.enabled === false ? 'https://api.siliconflow.cn/v1' : upstream.base_url;
  process.env.SILICONFLOW_API_KEY = options.enabled === false ? '' : 'test-key';
  process.env.AI_SEMANTIC_MIN_SIMILARITY = '0.5';
  process.env.AI_SEMANTIC_TIMEOUT_MS = '3000';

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
    upstream,
    post: (route, body) => request('POST', route, body),
    get: (route) => request('GET', route),
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await upstream.close();
      await repo.close();
      fs.rmSync(dir, { recursive: true, force: true });
      for (const [key, value] of [
        ['SILICONFLOW_BASE_URL', prev.base],
        ['SILICONFLOW_API_KEY', prev.key],
        ['AI_SEMANTIC_MIN_SIMILARITY', prev.min],
        ['AI_SEMANTIC_TIMEOUT_MS', prev.timeout],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

test('semantic index: incremental create/edit/delete + hybrid fusion over HTTP', async () => {
  const h = await startHarness();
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

    // 1) Incremental indexing: create → embedding row stored with content hash.
    await waitFor(async () => (await h.repo.getEmbedding('obj_invoice')) !== null);
    await waitFor(async () => (await h.repo.getEmbedding('obj_travel')) !== null);
    const invoiceRow = await h.repo.getEmbedding('obj_invoice');
    assert.deepEqual(invoiceRow!.vector, [1, 0, 0]);
    assert.equal(invoiceRow!.model, 'BAAI/bge-m3');
    assert.equal(invoiceRow!.dimension, 3);
    assert.ok(typeof invoiceRow!.content_hash === 'string' && invoiceRow!.content_hash.length === 64);
    // local_only objects never leave the device → no embedding.
    assert.equal(await h.repo.getEmbedding('obj_secret'), null);

    // 2) Hybrid hit: query matches the invoice document on BOTH channels.
    const hybrid = await h.post('/api/ai/search', { term: '报销' });
    assert.equal(hybrid.status, 200);
    assert.equal(hybrid.data.mode, 'hybrid');
    assert.equal(hybrid.data.degraded, false);
    const semanticMeta = hybrid.data.semantic as Record<string, unknown>;
    assert.equal(semanticMeta.status, 'ok');
    assert.equal(semanticMeta.model, 'BAAI/bge-m3');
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
    assert.ok((semanticOnly.data.semantic as Record<string, unknown>).candidates === 1);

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

test('hybrid search degrades to lexical with an explicit reason when the embedding endpoint fails', async () => {
  const h = await startHarness();
  attachSemanticIndex(h.repo);
  try {
    const travel = note('obj_travel', '周末旅行计划', '去云南徒步');
    await h.repo.putObject(travel);
    await waitFor(async () => (await h.repo.getEmbedding('obj_travel')) !== null);

    h.upstream.setStatus(500);
    const degraded = await h.post('/api/ai/search', { term: '旅行' });
    assert.equal(degraded.status, 200);
    assert.equal(degraded.data.mode, 'lexical');
    assert.equal(degraded.data.degraded, true);
    const meta = degraded.data.semantic as Record<string, unknown>;
    assert.equal(meta.status, 'unavailable');
    assert.match(String(meta.reason ?? ''), /HTTP 500/);
    assert.ok(String(meta.hint ?? '').length > 0);
    // Lexical results are still returned.
    const results = degraded.data.results as Array<Record<string, unknown>>;
    assert.ok(results.some((r) => r.object_id === 'obj_travel'));

    // A second call still degrades (cooldown) and never throws.
    h.upstream.setStatus(0);
    const again = await h.post('/api/ai/search', { term: '旅行' });
    assert.equal(again.status, 200);
    assert.ok(Array.isArray(again.data.results));
  } finally {
    await h.close();
  }
});

test('hybrid search reports disabled (no key) and empty_index (nothing embedded yet) without failing', async () => {
  const disabled = await startHarness({ enabled: false });
  try {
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

  const empty = await startHarness();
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

test('POST /api/ai/search validates the request and empty terms skip the embedding endpoint', async () => {
  const h = await startHarness();
  attachSemanticIndex(h.repo);
  try {
    const bad = await h.post('/api/ai/search', {});
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'invalid_request');

    const before = h.upstream.requests.length;
    const browse = await h.post('/api/ai/search', { term: '   ' });
    assert.equal(browse.status, 200);
    assert.equal(browse.data.mode, 'lexical');
    assert.equal((browse.data.semantic as Record<string, unknown>).status, 'skipped');
    assert.equal(h.upstream.requests.length, before);
  } finally {
    await h.close();
  }
});

test('semantic index tracks content hash deterministically (same text → no re-embed)', async () => {
  const h = await startHarness();
  attachSemanticIndex(h.repo);
  try {
    const doc = note('obj_a', '报销流程', '发票贴票');
    await h.repo.putObject(doc);
    await waitFor(async () => (await h.repo.getEmbedding('obj_a')) !== null);
    const callsAfterCreate = h.upstream.requests.length;
    const row = await h.repo.getEmbedding('obj_a');
    const expectedHash = crypto
      .createHash('sha256')
      .update('标题：报销流程\n正文：发票贴票')
      .digest('hex');
    assert.equal(row!.content_hash, expectedHash);

    // Touch without content change: flush skips the embedding request.
    await h.repo.putObject({ ...doc, updated_at: '2026-01-05T00:00:00.000Z' });
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(h.upstream.requests.length, callsAfterCreate);
  } finally {
    await h.close();
  }
});
