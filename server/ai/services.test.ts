import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from './app';
import { readAIEngineConfig } from './config';
import {
  clearExternalServicesCache,
  describeExternalServices,
  maskSecret,
  runExternalServicesHealth,
} from './services';

/**
 * External services health-check contract tests (requirement 10).
 *
 * Upstream is a real local HTTP server that speaks the OpenAI-compatible
 * `/models` wire format (and injects 401 / 404 / slow responses); assertions
 * cover enumeration, masking, probe classification, bounded concurrency,
 * caching and the route contract — never real vendor calls.
 */

interface FakeVendor {
  base_url: string;
  hits: number;
  maxInFlight: number;
  setBehavior: (behavior: {
    status?: number;
    models?: string[];
    delayMs?: number;
    body?: string;
  }) => void;
  close: () => Promise<void>;
}

function startVendor(models: string[]): Promise<FakeVendor> {
  let behavior: { status?: number; models?: string[]; delayMs?: number; body?: string } = { models };
  let inFlight = 0;
  let maxInFlight = 0;
  let hits = 0;
  const server = http.createServer((req, res) => {
    hits += 1;
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const delay = behavior.delayMs ?? 0;
    const respond = () => {
      inFlight -= 1;
      if (!req.url?.endsWith('/models')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end('{"error":"not found"}');
        return;
      }
      if (behavior.status && behavior.status !== 200) {
        res.writeHead(behavior.status, { 'Content-Type': 'application/json' });
        res.end(behavior.body ?? '{"message":"forced"}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: (behavior.models ?? []).map((id) => ({ id })) }));
    };
    if (delay > 0) setTimeout(respond, delay);
    else respond();
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      resolve({
        base_url: `http://127.0.0.1:${addr.port}`,
        get hits() {
          return hits;
        },
        get maxInFlight() {
          return maxInFlight;
        },
        setBehavior: (next) => {
          behavior = next;
        },
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

const ENV_KEYS = [
  'SILICONFLOW_BASE_URL',
  'SILICONFLOW_API_KEY',
  'AI_CHAT_BASE_URL',
  'AI_CHAT_API_KEY',
  'AI_CHAT_MODEL',
  'AI_CHAT_MODELS',
  'AI_CHAT_CANDIDATES',
  'AI_CHAT_PROVIDER',
  'AI_EMBEDDING_BASE_URL',
  'AI_EMBEDDING_MODEL',
  'AI_EMBEDDING_API_KEY',
  'AI_EMBEDDING_PROVIDER',
  'AI_ASR_BASE_URL',
  'AI_ASR_MODEL',
  'AI_ASR_API_KEY',
  'AI_VISION_PROVIDER',
  'AI_VISION_BASE_URL',
  'AI_VISION_MODEL',
  'AI_VISION_API_KEY',
  'GEMINI_API_KEY',
  'AI_GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'AI_SEMANTIC_EMBEDDING_PROVIDER',
  'AI_SEMANTIC_MIN_SIMILARITY',
  'AI_SEMANTIC_LOCAL_MIN_SIMILARITY',
  'AI_SEMANTIC_SILICONFLOW_MIN_SIMILARITY',
  'AI_SEMANTIC_TIMEOUT_MS',
  'AI_SEMANTIC_TOP_K',
  'AI_SEMANTIC_DIMENSION',
  'SHIGUANG_BLOB_STORE',
  'SHIGUANG_S3_ENDPOINT',
  'SHIGUANG_S3_BUCKET',
  'SHIGUANG_S3_ACCESS_KEY_ID',
  'SHIGUANG_S3_SECRET_ACCESS_KEY',
  'SHIGUANG_MARKITDOWN_CMD',
  'SHIGUANG_SOFFICE_CMD',
] as const;

function snapshotEnv(): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) out[key] = process.env[key];
  return out;
}

function restoreEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    const value = snapshot[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
}

test('maskSecret hides the credential body and keeps only head + tail', () => {
  assert.equal(maskSecret(''), '');
  assert.equal(maskSecret('short'), '••••');
  assert.equal(maskSecret('pk-test-siliconflow-secret-9876'), 'pk-••••9876');
  assert.equal(maskSecret('pk-test-siliconflow-secret-9876').includes('siliconflow'), false);
});

test('describeExternalServices enumerates every configured dependency and never leaks raw keys', () => {
  const snapshot = snapshotEnv();
  try {
    clearEnv();
    process.env.SILICONFLOW_API_KEY = 'pk-raw-siliconflow-secret-9876';
    process.env.AI_CHAT_BASE_URL = 'https://chat.example.com/v1';
    process.env.AI_CHAT_API_KEY = 'sk-raw-chat-secret-1111';
    process.env.AI_CHAT_MODEL = 'glm-test';
    process.env.AI_CHAT_MODELS = 'glm-a;glm-b';
    process.env.GEMINI_API_KEY = 'gem-raw-secret-2222';
    process.env.AI_VISION_PROVIDER = 'openai_compatible';
    process.env.AI_VISION_BASE_URL = 'https://vision.example.com/v1';
    process.env.AI_VISION_MODEL = 'vl-test';
    process.env.AI_VISION_API_KEY = 'sk-raw-vision-3333';
    process.env.AI_EMBEDDING_BASE_URL = 'http://localhost:7860/v1';
    process.env.AI_EMBEDDING_MODEL = 'wemm-test';
    process.env.AI_ASR_BASE_URL = 'http://localhost:8000/v1';
    process.env.AI_ASR_MODEL = 'asr-test';
    process.env.SHIGUANG_BLOB_STORE = 's3';
    process.env.SHIGUANG_S3_ENDPOINT = 'https://minio.example.local';
    process.env.SHIGUANG_S3_BUCKET = 'shiguang-media';
    process.env.SHIGUANG_S3_ACCESS_KEY_ID = 'minio-access-key-0001';
    process.env.SHIGUANG_S3_SECRET_ACCESS_KEY = 'minio-secret-key-0002';
    process.env.SHIGUANG_MARKITDOWN_CMD = 'python -m markitdown';

    const descriptors = describeExternalServices(readAIEngineConfig());
    const ids = descriptors.map((d) => d.id);
    for (const expected of [
      'siliconflow_ocr',
      'siliconflow_embedding',
      'chat_default',
      'chat_pool_1',
      'chat_pool_2',
      'gemini_chat',
      'vision',
      'embedding_default',
      'embedding_google',
      'asr',
      'blob_s3',
      'doc_markitdown',
    ]) {
      assert.ok(ids.includes(expected), `missing descriptor: ${expected}`);
    }

    const serialized = JSON.stringify(descriptors);
    for (const secret of [
      'pk-raw-siliconflow-secret-9876',
      'sk-raw-chat-secret-1111',
      'gem-raw-secret-2222',
      'sk-raw-vision-3333',
      'minio-access-key-0001',
      'minio-secret-key-0002',
    ]) {
      assert.equal(serialized.includes(secret), false, `raw secret leaked: ${secret.slice(0, 6)}…`);
    }

    const ocr = descriptors.find((d) => d.id === 'siliconflow_ocr')!;
    assert.equal(ocr.configured, true);
    assert.equal(ocr.key_masked, 'pk-••••9876');
    assert.equal(ocr.model, 'PaddlePaddle/PaddleOCR-VL-1.5');
    assert.equal(ocr.probe, 'models');

    const semantic = descriptors.find((d) => d.id === 'siliconflow_embedding')!;
    assert.equal(semantic.model, 'BAAI/bge-m3');
    assert.equal(semantic.key_masked, 'pk-••••9876');
    // default provider auto → local AI_EMBEDDING_* (configured: localhost:7860) is
    // active, SiliconFlow is the query-time fallback.
    assert.equal(semantic.semantic_role, 'fallback');
    assert.equal(semantic.min_similarity, 0.45);
    const localEmbedding = descriptors.find((d) => d.id === 'embedding_default')!;
    assert.equal(localEmbedding.semantic_role, 'active');
    assert.equal(localEmbedding.min_similarity, 0.5);

    const s3 = descriptors.find((d) => d.id === 'blob_s3')!;
    assert.equal(s3.configured, true);
    assert.equal(s3.probe, 'url_reachable');

    const local = descriptors.find((d) => d.id === 'doc_markitdown')!;
    assert.equal(local.kind, 'local');
    assert.equal(local.probe, 'local');

    // Unconfigured dependencies are still listed with their actionable hint.
    clearEnv();
    const bare = describeExternalServices(readAIEngineConfig());
    const bareIds = bare.map((d) => d.id);
    assert.ok(bareIds.includes('siliconflow_ocr'));
    assert.ok(bareIds.includes('siliconflow_embedding'));
    assert.equal(bare.find((d) => d.id === 'siliconflow_ocr')!.configured, false);
    assert.equal(bare.find((d) => d.id === 'siliconflow_ocr')!.key_masked, '');
    // Bare env: only the default loopback local embedding survives → active;
    // SiliconFlow is unconfigured so it is not part of the chain.
    assert.equal(bare.find((d) => d.id === 'embedding_default')!.semantic_role, 'active');
    assert.equal(bare.find((d) => d.id === 'siliconflow_embedding')!.semantic_role, undefined);
    assert.equal(bare.find((d) => d.id === 'siliconflow_embedding')!.configured, false);
  } finally {
    restoreEnv(snapshot);
  }
});

async function withFakeVendorEnv(
  models: string[],
  run: (vendor: FakeVendor) => Promise<void>
): Promise<void> {
  const snapshot = snapshotEnv();
  const vendor = await startVendor(models);
  clearExternalServicesCache();
  try {
    clearEnv();
    process.env.SILICONFLOW_BASE_URL = vendor.base_url;
    process.env.SILICONFLOW_API_KEY = 'pk-test-siliconflow-key-4321';
    process.env.AI_CHAT_BASE_URL = vendor.base_url;
    process.env.AI_CHAT_API_KEY = 'sk-test-chat-key-8765';
    process.env.AI_CHAT_MODEL = 'glm-test';
    process.env.AI_EMBEDDING_BASE_URL = vendor.base_url;
    process.env.AI_EMBEDDING_MODEL = 'wemm-test';
    process.env.AI_EMBEDDING_API_KEY = 'sk-test-embed-key-1111';
    process.env.AI_ASR_BASE_URL = vendor.base_url;
    process.env.AI_ASR_MODEL = 'asr-test';
    process.env.AI_ASR_API_KEY = 'sk-test-asr-key-2222';
    await run(vendor);
  } finally {
    await vendor.close();
    restoreEnv(snapshot);
    clearExternalServicesCache();
  }
}

test('health check probes each service against a models list and reports latency + model availability', async () => {
  await withFakeVendorEnv(
    ['PaddlePaddle/PaddleOCR-VL-1.5', 'BAAI/bge-m3', 'glm-test', 'wemm-test', 'asr-test'],
    async (vendor) => {
      const health = await runExternalServicesHealth({ refresh: true, timeoutMs: 2000 });
      assert.equal(health.cached, false);
      assert.equal(health.timeout_ms, 2000);
      const byId = new Map(health.services.map((s) => [s.id, s]));
      for (const id of ['siliconflow_ocr', 'siliconflow_embedding', 'chat_default', 'embedding_default', 'asr']) {
        const row = byId.get(id)!;
        assert.equal(row.result.status, 'ok', `${id}: ${row.result.message}`);
        assert.equal(row.result.model_available, true, id);
        assert.equal(typeof row.result.latency_ms, 'number');
        assert.ok(row.result.latency_ms! >= 0);
      }
      // Masked keys only — never the raw secret.
      const serialized = JSON.stringify(health);
      assert.equal(serialized.includes('pk-test-siliconflow-key-4321'), false);
      assert.equal(serialized.includes('sk-test-chat-key-8765'), false);
      assert.equal(byId.get('siliconflow_ocr')!.key_masked, 'pk-••••4321');
      assert.ok(vendor.hits >= 5);

      // Health output declares the active semantic provider + degradation chain.
      assert.equal(health.semantic.choice, 'auto');
      assert.equal(health.semantic.provider?.id, 'local');
      assert.equal(health.semantic.provider?.model, 'wemm-test');
      assert.equal(health.semantic.provider?.min_similarity, 0.5);
      assert.equal(health.semantic.fallback?.id, 'siliconflow');
      assert.equal(health.semantic.fallback?.min_similarity, 0.45);
      assert.deepEqual(health.semantic.chain.map((p) => p.id), ['local', 'siliconflow']);
      assert.equal(byId.get('embedding_default')!.semantic_role, 'active');
      assert.equal(byId.get('siliconflow_embedding')!.semantic_role, 'fallback');
    }
  );
});

test('health check honours a runtime semantic provider override and invalidates its cache', async () => {
  await withFakeVendorEnv(
    ['PaddlePaddle/PaddleOCR-VL-1.5', 'BAAI/bge-m3', 'glm-test', 'wemm-test', 'asr-test'],
    async (vendor) => {
      const first = await runExternalServicesHealth({ refresh: true, timeoutMs: 2000 });
      assert.equal(first.semantic.provider?.id, 'local');
      const hitsAfterFirst = vendor.hits;

      // Cached without override → still the env default chain.
      const cached = await runExternalServicesHealth({ timeoutMs: 2000 });
      assert.equal(cached.cached, true);
      assert.equal(vendor.hits, hitsAfterFirst);

      // Runtime override (repo meta from the settings switch) changes the active
      // provider + row roles and forces a fresh probe.
      const overridden = await runExternalServicesHealth({
        refresh: false,
        semanticChoice: 'siliconflow',
        timeoutMs: 2000,
      });
      assert.equal(overridden.cached, false);
      assert.equal(overridden.semantic.choice, 'siliconflow');
      assert.equal(overridden.semantic.provider?.id, 'siliconflow');
      assert.equal(overridden.semantic.fallback?.id, 'local');
      assert.deepEqual(overridden.semantic.chain.map((p) => p.id), ['siliconflow', 'local']);
      const byId = new Map(overridden.services.map((s) => [s.id, s]));
      assert.equal(byId.get('siliconflow_embedding')!.semantic_role, 'active');
      assert.equal(byId.get('embedding_default')!.semantic_role, 'fallback');
      assert.ok(vendor.hits > hitsAfterFirst, 'override triggers a fresh probe');
    }
  );
});

test('health check classifies missing model / auth failure / timeout with actionable hints', async () => {
  await withFakeVendorEnv(['some-other-model'], async (vendor) => {
    const health = await runExternalServicesHealth({ refresh: true, timeoutMs: 2000 });
    const ocr = health.services.find((s) => s.id === 'siliconflow_ocr')!;
    assert.equal(ocr.result.status, 'error');
    assert.equal(ocr.result.error_code, 'model_not_found');
    assert.equal(ocr.result.model_available, false);
    assert.match(ocr.result.hint ?? '', /模型名/);

    vendor.setBehavior({ status: 401, body: '{"message":"Invalid token"}' });
    clearExternalServicesCache();
    const auth = await runExternalServicesHealth({ refresh: true, timeoutMs: 2000 });
    const chat = auth.services.find((s) => s.id === 'chat_default')!;
    assert.equal(chat.result.status, 'error');
    assert.equal(chat.result.error_code, 'auth_failed');
    assert.match(chat.result.hint ?? '', /密钥/);

    vendor.setBehavior({ delayMs: 400, models: ['glm-test'] });
    clearExternalServicesCache();
    const slow = await runExternalServicesHealth({ refresh: true, timeoutMs: 80 });
    const ocrSlow = slow.services.find((s) => s.id === 'siliconflow_ocr')!;
    assert.equal(ocrSlow.result.status, 'error');
    assert.equal(ocrSlow.result.error_code, 'timeout');
    assert.match(ocrSlow.result.hint ?? '', /网络|超时/);
  });
});

test('health check caches results (5 min) and refresh / only behave as documented', async () => {
  await withFakeVendorEnv(
    ['PaddlePaddle/PaddleOCR-VL-1.5', 'BAAI/bge-m3', 'glm-test', 'wemm-test', 'asr-test'],
    async (vendor) => {
      const first = await runExternalServicesHealth({ refresh: true, timeoutMs: 2000 });
      assert.equal(first.cached, false);
      const hitsAfterFirst = vendor.hits;

      const cached = await runExternalServicesHealth({ timeoutMs: 2000 });
      assert.equal(cached.cached, true);
      assert.equal(vendor.hits, hitsAfterFirst, 'cached call must not hit external APIs');

      const only = await runExternalServicesHealth({ refresh: true, only: 'siliconflow_ocr', timeoutMs: 2000 });
      assert.equal(only.services.length, 1);
      assert.equal(only.services[0]!.id, 'siliconflow_ocr');
      assert.equal(only.services[0]!.result.status, 'ok');
      assert.equal(vendor.hits, hitsAfterFirst + 1, 'only probes one service');

      const unknown = await runExternalServicesHealth({ refresh: true, only: 'nope', timeoutMs: 2000 });
      assert.deepEqual(unknown.services, []);
    }
  );
});

test('health check probes with bounded concurrency (max 3 in flight)', async () => {
  await withFakeVendorEnv(
    ['PaddlePaddle/PaddleOCR-VL-1.5', 'BAAI/bge-m3', 'glm-test', 'glm-a', 'glm-b', 'glm-c', 'wemm-test', 'asr-test'],
    async (vendor) => {
      // AI_CHAT_MODELS only applies when no candidates exist; set it now.
      process.env.AI_CHAT_MODELS = 'glm-a;glm-b;glm-c';
      vendor.setBehavior({
        delayMs: 60,
        models: ['PaddlePaddle/PaddleOCR-VL-1.5', 'BAAI/bge-m3', 'glm-test', 'glm-a', 'glm-b', 'glm-c', 'wemm-test', 'asr-test'],
      });
      clearExternalServicesCache();
      const health = await runExternalServicesHealth({ refresh: true, timeoutMs: 2000 });
      assert.ok(health.services.length >= 8, 'expected all enumerated services');
      assert.ok(vendor.maxInFlight <= 3, `max concurrency should be <= 3, got ${vendor.maxInFlight}`);
      assert.ok(vendor.maxInFlight >= 2, 'probes should actually run in parallel');
    }
  );
});

test('local CLI probes check executable presence (ok / not_found)', async () => {
  const snapshot = snapshotEnv();
  clearExternalServicesCache();
  try {
    clearEnv();
    process.env.SHIGUANG_MARKITDOWN_CMD = `${process.execPath} -m markitdown`;
    process.env.SHIGUANG_SOFFICE_CMD = '/definitely/missing/soffice --headless';
    const health = await runExternalServicesHealth({ refresh: true, timeoutMs: 500 });
    const md = health.services.find((s) => s.id === 'doc_markitdown')!;
    const soffice = health.services.find((s) => s.id === 'doc_soffice')!;
    assert.equal(md.result.status, 'ok');
    assert.equal(md.result.latency_ms, 0);
    assert.equal(soffice.result.status, 'error');
    assert.equal(soffice.result.error_code, 'not_found');
    assert.match(soffice.result.hint ?? '', /SHIGUANG_\*_CMD/);
  } finally {
    restoreEnv(snapshot);
    clearExternalServicesCache();
  }
});

test('GET /api/ai/services/health returns structured results without leaking secrets', async () => {
  await withFakeVendorEnv(
    ['PaddlePaddle/PaddleOCR-VL-1.5', 'BAAI/bge-m3', 'glm-test', 'wemm-test', 'asr-test'],
    async (vendor) => {
      const server = http.createServer(createApp({ auth: { rateLimitPerMin: 1000 } }));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const base = `http://127.0.0.1:${addr.port}`;
      try {
        const res = await fetch(`${base}/api/ai/services/health?refresh=1`);
        assert.equal(res.status, 200);
        const raw = await res.text();
        assert.equal(raw.includes('pk-test-siliconflow-key-4321'), false);
        const data = JSON.parse(raw) as {
          checked_at: string;
          cached: boolean;
          services: Array<{ id: string; result: { status: string } }>;
        };
        assert.equal(data.cached, false);
        assert.ok(data.services.some((s) => s.id === 'siliconflow_ocr' && s.result.status === 'ok'));

        // Server-side cache serves the next call without probing again.
        const hitsAfterProbe = vendor.hits;
        const cachedRes = await fetch(`${base}/api/ai/services/health`);
        const cachedData = (await cachedRes.json()) as { cached: boolean };
        assert.equal(cachedData.cached, true);
        assert.equal(vendor.hits, hitsAfterProbe);

        const onlyRes = await fetch(`${base}/api/ai/services/health?refresh=1&only=siliconflow_embedding`);
        const onlyData = (await onlyRes.json()) as { services: Array<{ id: string }> };
        assert.equal(onlyData.services.length, 1);
        assert.equal(onlyData.services[0]!.id, 'siliconflow_embedding');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    }
  );
});
