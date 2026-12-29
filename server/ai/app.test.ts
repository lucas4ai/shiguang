import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, isAllowedOrigin, type ApiErrorBody } from './app';

let server: http.Server;
let base: string;

test.before(async () => {
  // 本文件只测既有 AI 契约（不测限流）；限流单独在 auth.test.ts 覆盖。
  server = http.createServer(createApp({ auth: { rateLimitPerMin: 1000 } }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  base = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function postJson(
  route: string,
  body: unknown
): Promise<{ status: number; headers: Headers; data: ApiErrorBody | Record<string, unknown> }> {
  const response = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as ApiErrorBody | Record<string, unknown>;
  return { status: response.status, headers: response.headers, data };
}

test('every request echoes x-request-id and health/providers succeed', async () => {
  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.match(health.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);

  const providers = await fetch(`${base}/api/ai/providers`);
  assert.equal(providers.status, 200);
  assert.match(providers.headers.get('x-request-id') ?? '', /^[0-9a-f-]{36}$/);
});

test('POST /api/ai/transcribe and /stream return invalid_request on non-multipart', async () => {
  for (const route of ['/api/ai/transcribe', '/api/ai/transcribe/stream']) {
    const response = await fetch(`${base}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(response.status, 400);
    const data = (await response.json()) as ApiErrorBody;
    assert.equal(data.code, 'invalid_request');
    assert.ok(typeof data.error === 'string' && data.error.length > 0);
  }
});

test('POST /api/ai/triage returns invalid_request when input and attachments are empty', async () => {
  const { status, data } = await postJson('/api/ai/triage', {});
  assert.equal(status, 400);
  assert.equal((data as ApiErrorBody).code, 'invalid_request');
});

test('POST /api/ai/embed batch validation returns invalid_request with details', async () => {
  const empty = await postJson('/api/ai/embed', { texts: [] });
  assert.equal(empty.status, 400);
  assert.equal((empty.data as ApiErrorBody).code, 'invalid_request');

  const tooMany = await postJson('/api/ai/embed', { texts: Array(65).fill('hello') });
  assert.equal(tooMany.status, 400);
  assert.equal((tooMany.data as ApiErrorBody).code, 'invalid_request');
  assert.deepEqual((tooMany.data as ApiErrorBody).details, { max_texts: 64 });

  const tooLong = await postJson('/api/ai/embed', { texts: ['x'.repeat(8001)] });
  assert.equal(tooLong.status, 400);
  assert.equal((tooLong.data as ApiErrorBody).code, 'invalid_request');

  const badBaseUrl = await postJson('/api/ai/embed', {
    texts: ['hello'],
    settings: { base_url: 'file:///etc/passwd' },
  });
  assert.equal(badBaseUrl.status, 400);
  assert.equal((badBaseUrl.data as ApiErrorBody).code, 'invalid_request');
});

test('POST /api/ai/embed upstream failure maps to upstream_error', async () => {
  const { status, data } = await postJson('/api/ai/embed', {
    texts: ['hello'],
    settings: { provider: 'openai_compatible', base_url: 'http://127.0.0.1:1/v1' },
  });
  assert.equal(status, 502);
  assert.equal((data as ApiErrorBody).code, 'upstream_error');
  assert.equal((data as ApiErrorBody).provider, 'openai_compatible');
});

test('POST /api/ai/embed upstream timeout maps to upstream_timeout (504)', async () => {
  const slow = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ index: 0, embedding: [0.1, 0.2] }] }));
    }, 400);
  });
  await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
  const addr = slow.address();
  assert.ok(addr && typeof addr === 'object');
  const previous = process.env.AI_EMBEDDING_TIMEOUT_MS;
  process.env.AI_EMBEDDING_TIMEOUT_MS = '60';
  try {
    const { status, data } = await postJson('/api/ai/embed', {
      texts: ['hello'],
      settings: { provider: 'openai_compatible', base_url: `http://127.0.0.1:${addr.port}/v1` },
    });
    assert.equal(status, 504);
    assert.equal((data as ApiErrorBody).code, 'upstream_timeout');
  } finally {
    if (previous === undefined) delete process.env.AI_EMBEDDING_TIMEOUT_MS;
    else process.env.AI_EMBEDDING_TIMEOUT_MS = previous;
    await new Promise<void>((resolve) => slow.close(() => resolve()));
  }
});

test('unknown /api route and oversized JSON body return unified error codes', async () => {
  const missing = await fetch(`${base}/api/does-not-exist`);
  assert.equal(missing.status, 404);
  assert.equal(((await missing.json()) as ApiErrorBody).code, 'not_found');

  const huge = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'x'.repeat(11 * 1024 * 1024) }),
  });
  assert.equal(huge.status, 413);
  assert.equal(((await huge.json()) as ApiErrorBody).code, 'payload_too_large');
});

// ---------------------------------------------------------------------------
// 简单 Origin 校验（ADR-005 定稿 §3.1）：服务端持有上游密钥，跨站浏览器请求
// 必须在进入任何路由前被 403 forbidden 拒绝。
// ---------------------------------------------------------------------------

test('isAllowedOrigin allows same-host, loopback and configured APP_URL origins', () => {
  assert.equal(isAllowedOrigin(undefined, 'localhost:3000'), true); // curl / SSR
  assert.equal(isAllowedOrigin('', 'localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173', 'localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://myapp.localhost:3000', 'localhost:3000'), true);
  assert.equal(isAllowedOrigin('http://[::1]:3000', 'localhost:3000'), true);
  assert.equal(isAllowedOrigin('not a url', 'localhost:3000'), false);
  assert.equal(isAllowedOrigin('ftp://localhost:3000', 'localhost:3000'), false);
});

test('cross-site Origin is rejected with 403 forbidden before any route runs', async () => {
  const evil = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ text: 'hi' }),
  });
  assert.equal(evil.status, 403);
  const evilData = (await evil.json()) as ApiErrorBody;
  assert.equal(evilData.code, 'forbidden');

  const evilGet = await fetch(`${base}/api/health`, {
    headers: { Origin: 'https://evil.example' },
  });
  assert.equal(evilGet.status, 403);

  // 同源（本机回环）请求照常通过：空 body 命中业务校验（400 invalid_request）。
  const sameOrigin = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${new URL(base).port}` },
    body: JSON.stringify({}),
  });
  assert.equal(sameOrigin.status, 400);
  const sameData = (await sameOrigin.json()) as ApiErrorBody;
  assert.equal(sameData.code, 'invalid_request');
});

test('POST /api/ai/attendees/resolve validates input and resolves attendees (deterministic fallback)', async () => {
  const empty = await postJson('/api/ai/attendees/resolve', { text: '   ' });
  assert.equal(empty.status, 400);
  assert.equal((empty.data as ApiErrorBody).code, 'invalid_request');

  const { status, data } = await postJson('/api/ai/attendees/resolve', {
    text: '跟张三、赵六开会',
    contacts: [
      { object_id: 'obj_self_contact', title: '我', is_self: true },
      { object_id: 'obj_zhangsan', title: '张三' },
    ],
    self_contact_id: 'obj_self_contact',
    // 指向不可达的本机端口：LLM 抽取失败自动降级为确定性抽取（仍 200）。
    settings: {
      mode: 'custom_openai',
      base_url: 'http://127.0.0.1:1/v1',
      api_key: 'test-key',
      model_name: 'unreachable-model',
    },
  });
  assert.equal(status, 200);
  const payload = data as {
    resolution?: {
      resolved?: Array<{ mention: string; contact_id: string }>;
      unmatched?: Array<{ mention: string }>;
      include_self?: boolean;
      self_contact_id?: string | null;
      actions?: Array<{ type: string; self?: boolean; contact_id?: string }>;
    };
    prompt_version?: string;
  };
  assert.ok(payload.resolution);
  assert.equal(payload.prompt_version, 'attendee-v1');
  assert.equal(payload.resolution!.include_self, true);
  assert.equal(payload.resolution!.self_contact_id, 'obj_self_contact');
  assert.deepEqual(
    payload.resolution!.resolved!.map((r) => [r.mention, r.contact_id]),
    [['张三', 'obj_zhangsan']]
  );
  assert.deepEqual(payload.resolution!.unmatched!.map((u) => u.mention), ['赵六']);
  assert.ok(
    payload.resolution!.actions!.some((a) => a.type === 'join_resolved' && a.self === true)
  );
  assert.ok(payload.resolution!.actions!.some((a) => a.type === 'create_contact_and_join'));
});
