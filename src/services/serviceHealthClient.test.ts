import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearCachedServiceHealth,
  fetchServiceHealth,
  loadCachedServiceHealth,
  mergeServiceHealthRow,
  saveCachedServiceHealth,
  type ExternalServiceResult,
  type ExternalServicesHealth,
} from './serviceHealthClient';

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function row(id: string, status: ExternalServiceResult['result']['status']): ExternalServiceResult {
  return {
    id,
    name: id,
    purpose: 'p',
    kind: 'ocr',
    base_url: 'https://api.siliconflow.cn/v1',
    model: 'm',
    configured: true,
    has_key: true,
    key_masked: 'pk-••••1234',
    key_source: 'server_env',
    probe: 'models',
    result: {
      status,
      latency_ms: 12,
      model_available: status === 'ok' ? true : null,
      message: 'ok',
      checked_at: '2026-12-29T00:00:00.000Z',
    },
  };
}

test('fetchServiceHealth builds refresh/only query params and normalises the payload', async () => {
  const seen: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    seen.push(String(input));
    return jsonResponse({
      checked_at: '2026-12-29T01:00:00.000Z',
      duration_ms: 42,
      timeout_ms: 5000,
      cached: false,
      semantic: {
        choice: 'auto',
        configured_choice: 'auto',
        provider: { id: 'local', label: 'WeMM', model: 'wemm-embedding-omni-0.9b', min_similarity: 0.5 },
        fallback: { id: 'siliconflow', label: 'SF', model: 'BAAI/bge-m3', min_similarity: 0.45 },
        chain: [
          { id: 'local', label: 'WeMM', model: 'wemm-embedding-omni-0.9b', min_similarity: 0.5 },
          { id: 'siliconflow', label: 'SF', model: 'BAAI/bge-m3', min_similarity: 0.45 },
        ],
      },
      services: [row('siliconflow_ocr', 'ok')],
    });
  }) as typeof fetch;

  const res = await fetchServiceHealth({ refresh: true, only: 'siliconflow_ocr', fetchImpl });
  assert.equal(seen[0], '/api/ai/services/health?refresh=1&only=siliconflow_ocr');
  assert.equal(res.services[0]!.result.status, 'ok');
  assert.equal(res.timeout_ms, 5000);
  assert.equal(res.semantic?.provider?.id, 'local');
  assert.equal(res.semantic?.fallback?.id, 'siliconflow');

  await fetchServiceHealth({ fetchImpl });
  assert.equal(seen[1], '/api/ai/services/health');
});

test('fetchServiceHealth throws on error responses', async () => {
  const fetchImpl = (async () =>
    jsonResponse({ error: '外部服务检测失败。', code: 'internal_error' }, 500)) as typeof fetch;
  await assert.rejects(() => fetchServiceHealth({ fetchImpl }), /外部服务检测失败/);
});

test('mergeServiceHealthRow replaces one row and keeps the rest', () => {
  const health: ExternalServicesHealth = {
    checked_at: '2026-12-29T00:00:00.000Z',
    duration_ms: 10,
    timeout_ms: 5000,
    cached: false,
    services: [row('a', 'ok'), row('b', 'error')],
  };
  const updated = mergeServiceHealthRow(health, {
    ...row('b', 'ok'),
    result: { ...row('b', 'ok').result, checked_at: '2026-12-29T02:00:00.000Z' },
  });
  assert.equal(updated.services.length, 2);
  assert.equal(updated.services.find((s) => s.id === 'b')!.result.status, 'ok');
  assert.equal(updated.checked_at, '2026-12-29T02:00:00.000Z');
  // Appending an unknown row keeps both existing rows.
  const appended = mergeServiceHealthRow(health, row('c', 'ok'));
  assert.equal(appended.services.length, 3);
});

test('browser cache: fresh snapshot round-trips, stale snapshot is ignored, clear works', () => {
  const store = new Map<string, string>();
  const fakeLocalStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  const g = globalThis as unknown as { window?: unknown };
  const prevWindow = g.window;
  g.window = { localStorage: fakeLocalStorage };
  try {
    assert.equal(loadCachedServiceHealth(), null);
    const health: ExternalServicesHealth = {
      checked_at: '2026-12-29T00:00:00.000Z',
      duration_ms: 5,
      timeout_ms: 5000,
      cached: false,
      services: [row('siliconflow_ocr', 'ok')],
    };
    saveCachedServiceHealth(health, 1_000);
    const hit = loadCachedServiceHealth(1_000 + 60_000);
    assert.ok(hit);
    assert.equal(hit!.health.services[0]!.id, 'siliconflow_ocr');
    assert.equal(hit!.ageMs, 60_000);
    // Older than the 10-minute TTL → ignored.
    assert.equal(loadCachedServiceHealth(1_000 + 11 * 60_000), null);
    clearCachedServiceHealth();
    assert.equal(loadCachedServiceHealth(1_000 + 60_000), null);
  } finally {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
  }
});
