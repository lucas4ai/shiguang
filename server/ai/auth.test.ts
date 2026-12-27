import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { SPEC_URNS } from '../../packages/core/src/index';
import { createApp } from './app';
import {
  SlidingWindowRateLimiter,
  checkStartupAuth,
  isLoopbackHost,
  resolveAuthConfig,
  tokenEquals,
} from './auth';
import { ServerRepository } from '../repo/engine';
import { PersistentStore } from '../repo/store';

/**
 * F-07 最小认证测试：
 * - 启动闸纯函数（非回环无 token 拒绝 / 回环兼容）；
 * - bearer token 中间件（401 / 200、白名单 health、header / query token）；
 * - 滑动窗口限流单测 + `/api/ai/*` 集成（第 21 次 429）；
 * - `/api/repo/reset` 二次确认。
 */

const TOKEN = 'test-token-0123456789abcdef0123456789abcdef';

test('isLoopbackHost accepts loopback literals only', () => {
  for (const host of ['127.0.0.1', 'localhost', 'LOCALHOST', '::1', '[::1]']) {
    assert.equal(isLoopbackHost(host), true, host);
  }
  for (const host of ['0.0.0.0', '::', '192.168.1.10', 'shiguang.liferecords.top', '', undefined, null]) {
    assert.equal(isLoopbackHost(host as unknown), false, String(host));
  }
});

test('checkStartupAuth rejects non-loopback HOST without SHIGUANG_AUTH_TOKEN', () => {
  const missing = checkStartupAuth({ HOST: '0.0.0.0' });
  assert.equal(missing.ok, false);
  assert.match(missing.message ?? '', /SHIGUANG_AUTH_TOKEN/);
  assert.match(missing.message ?? '', /0\.0\.0\.0/);

  assert.equal(checkStartupAuth({ HOST: '192.168.1.10' }).ok, false);
  assert.equal(checkStartupAuth({ HOST: '0.0.0.0', SHIGUANG_AUTH_TOKEN: '   ' }).ok, false);

  assert.equal(checkStartupAuth({ HOST: '0.0.0.0', SHIGUANG_AUTH_TOKEN: TOKEN }).ok, true);
  assert.equal(
    checkStartupAuth({ HOST: '0.0.0.0', SHIGUANG_AUTH_TOKEN: TOKEN, SHIGUANG_AUTH_ENABLED: 'false' }).ok,
    false
  );

  // 回环默认不需要 token（行为不变）
  assert.equal(checkStartupAuth({}).ok, true);
  assert.equal(checkStartupAuth({ HOST: '127.0.0.1' }).ok, true);
  assert.equal(checkStartupAuth({ HOST: 'localhost' }).ok, true);
  assert.equal(checkStartupAuth({ HOST: '::1' }).ok, true);
});

test('resolveAuthConfig parses token / enabled / AI rate limit from env', () => {
  const loopback = resolveAuthConfig({});
  assert.equal(loopback.enabled, false);
  assert.equal(loopback.rateLimitPerMin, 10);
  assert.equal(loopback.rateLimitWindowMs, 60_000);

  const secured = resolveAuthConfig({ SHIGUANG_AUTH_TOKEN: ` ${TOKEN} ` });
  assert.equal(secured.enabled, true);
  assert.equal(secured.token, TOKEN);

  const limited = resolveAuthConfig({ SHIGUANG_AUTH_TOKEN: TOKEN, AI_RATE_LIMIT_PER_MIN: '25' });
  assert.equal(limited.rateLimitPerMin, 25);
  assert.equal(resolveAuthConfig({ AI_RATE_LIMIT_PER_MIN: 'abc' }).rateLimitPerMin, 10);
  assert.equal(resolveAuthConfig({ AI_RATE_LIMIT_PER_MIN: '0' }).rateLimitPerMin, 10);

  const disabled = resolveAuthConfig({ SHIGUANG_AUTH_TOKEN: TOKEN, SHIGUANG_AUTH_ENABLED: 'false' });
  assert.equal(disabled.enabled, false);
});

test('tokenEquals is constant-time equality and rejects empty/length mismatch', () => {
  assert.equal(tokenEquals(TOKEN, TOKEN), true);
  assert.equal(tokenEquals(`${TOKEN}x`, TOKEN), false);
  assert.equal(tokenEquals(TOKEN.slice(0, -1), TOKEN), false);
  assert.equal(tokenEquals('', TOKEN), false);
  assert.equal(tokenEquals(TOKEN, ''), false);
  assert.equal(tokenEquals('', ''), false);
});

test('SlidingWindowRateLimiter enforces per-key sliding window and recovers', () => {
  const limiter = new SlidingWindowRateLimiter(3, 60_000);
  assert.equal(limiter.consume('ip:a', 0).allowed, true);
  assert.equal(limiter.consume('ip:a', 1_000).allowed, true);
  assert.equal(limiter.consume('ip:a', 2_000).allowed, true);

  const blocked = limiter.consume('ip:a', 2_999);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.limit, 3);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(blocked.retryAfterSec, 58); // oldest(0) + 60_000 - 2999 = 57_001ms

  // 其它 key 不受影响
  assert.equal(limiter.consume('ip:b', 3_000).allowed, true);

  // 窗口滑过 t=0 的旧记录后恢复
  assert.equal(limiter.consume('ip:a', 60_000).allowed, true);
  // 紧接着第 4 次（窗口内已有 1000/2000/60000 三次）再次被拒
  assert.equal(limiter.consume('ip:a', 60_001).allowed, false);

  // prune 清掉完全过期的 key
  limiter.consume('ip:c', 0);
  limiter.prune(200_000);
  assert.equal(limiter.size(), 0);
});

async function startWithAuth(auth: {
  token?: string;
  enabled?: boolean;
  rateLimitPerMin?: number;
  rateLimitWindowMs?: number;
}): Promise<{ base: string; close: () => Promise<void> }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-auth-'));
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
  const server = http.createServer(createApp({ repository: repo, auth }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    base: `http://127.0.0.1:${addr.port}`,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function request(
  base: string,
  method: string,
  route: string,
  options: { headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ status: number; headers: Headers; data: any }> {
  const init: RequestInit = { method, headers: { ...(options.headers ?? {}) } };
  if (options.body !== undefined) {
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const response = await fetch(`${base}${route}`, init);
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, headers: response.headers, data };
}

test('bearer auth: missing/wrong token -> 401 unauthorized for repo/doc/clip/ai; correct -> 200', async () => {
  const srv = await startWithAuth({ token: TOKEN, rateLimitPerMin: 100 });
  try {
    for (const [method, route, body] of [
      ['GET', '/api/repo/objects', undefined],
      ['GET', '/api/repo/export', undefined],
      ['POST', '/api/repo/reset', { confirm: 'RESET' }],
      ['GET', '/api/ai/providers', undefined],
      ['POST', '/api/ai/triage', {}],
      ['POST', '/api/ai/embed', { texts: [] }],
      ['POST', '/api/doc/parse', { blob_id: 'blob:x' }],
      ['POST', '/api/clip/capture', { url: 'https://example.com' }],
    ] as Array<[string, string, unknown]>) {
      const missing = await request(srv.base, method, route, { body });
      assert.equal(missing.status, 401, `${method} ${route} missing token`);
      assert.equal(missing.data.code, 'unauthorized');
      assert.equal(typeof missing.data.error, 'string');
    }

    const wrong = await request(srv.base, 'GET', '/api/repo/objects', {
      headers: { Authorization: `Bearer ${TOKEN}-wrong` },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.code, 'unauthorized');

    const basic = await request(srv.base, 'GET', '/api/repo/objects', {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    });
    assert.equal(basic.status, 401);

    const okBearer = await request(srv.base, 'GET', '/api/repo/objects', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(okBearer.status, 200);
    assert.deepEqual(okBearer.data, []);

    const okHeader = await request(srv.base, 'GET', '/api/repo/objects', {
      headers: { 'X-Shiguang-Token': TOKEN },
    });
    assert.equal(okHeader.status, 200);

    const aiAuthorized = await request(srv.base, 'POST', '/api/ai/triage', {
      headers: { Authorization: `Bearer ${TOKEN}` },
      body: {},
    });
    assert.equal(aiAuthorized.status, 400);
    assert.equal(aiAuthorized.data.code, 'invalid_request');

    const docAuthorized = await request(srv.base, 'POST', '/api/doc/parse', {
      headers: { Authorization: `Bearer ${TOKEN}` },
      body: { blob_id: '' },
    });
    assert.equal(docAuthorized.status, 400);
    assert.equal(docAuthorized.data.code, 'invalid_request');

    // 未知 API 路由未认证也是 401；携带 token 才是 404 not_found。
    const unknownUnauth = await request(srv.base, 'GET', '/api/does-not-exist');
    assert.equal(unknownUnauth.status, 401);
    const unknownAuth = await request(srv.base, 'GET', '/api/does-not-exist', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(unknownAuth.status, 404);
    assert.equal(unknownAuth.data.code, 'not_found');
  } finally {
    await srv.close();
  }
});

test('anonymous health whitelist exposes liveness/counts only, not sensitive fields', async () => {
  const srv = await startWithAuth({ token: TOKEN, rateLimitPerMin: 100 });
  try {
    const health = await request(srv.base, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.deepEqual(health.data, { ok: true });

    const repoHealth = await request(srv.base, 'GET', '/api/repo/health');
    assert.equal(repoHealth.status, 200);
    assert.equal(repoHealth.data.ok, true);
    assert.equal(repoHealth.data.backend, 'json');
    assert.equal(typeof repoHealth.data.collections.objects, 'number');
    assert.equal(repoHealth.data.data_dir, undefined);
    assert.equal(repoHealth.data.blob_store, undefined);

    const authedHealth = await request(srv.base, 'GET', '/api/health', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(authedHealth.status, 200);
    assert.ok(authedHealth.data.engines);
    assert.equal(typeof authedHealth.data.hasBuiltinAI, 'boolean');

    const authedRepoHealth = await request(srv.base, 'GET', '/api/repo/health', {
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    assert.equal(authedRepoHealth.status, 200);
    assert.equal(typeof authedRepoHealth.data.data_dir, 'string');
    assert.equal(typeof authedRepoHealth.data.blob_store, 'string');
  } finally {
    await srv.close();
  }
});

test('query token is accepted only for preview / raw media GET navigation', async () => {
  const srv = await startWithAuth({ token: TOKEN, rateLimitPerMin: 100 });
  try {
    // 普通 API 不接受 query token
    const list = await request(srv.base, 'GET', `/api/repo/objects?token=${TOKEN}`);
    assert.equal(list.status, 401);

    // 预览路由接受 query token（不存在 blob → 404，而不是 401）
    const preview = await request(
      srv.base,
      'GET',
      `/api/doc/preview/${encodeURIComponent('blob:missing')}?token=${TOKEN}`
    );
    assert.equal(preview.status, 404);
    assert.equal(preview.data.code, 'not_found');

    // 原始字节 GET 同样放行到路由层（不存在 → 404）
    const raw = await request(
      srv.base,
      'GET',
      `/api/repo/blobs/${encodeURIComponent('blob:missing')}/raw?token=${TOKEN}`
    );
    assert.equal(raw.status, 404);
    assert.equal(raw.data.code, 'not_found');

    // 错误 query token 仍然 401
    const badPreview = await request(
      srv.base,
      'GET',
      `/api/doc/preview/${encodeURIComponent('blob:missing')}?token=wrong`
    );
    assert.equal(badPreview.status, 401);
  } finally {
    await srv.close();
  }
});

test('loopback-compat: no token configured -> auth disabled, behavior unchanged', async () => {
  const srv = await startWithAuth({ enabled: false });
  try {
    const list = await request(srv.base, 'GET', '/api/repo/objects');
    assert.equal(list.status, 200);

    const health = await request(srv.base, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.ok(health.data.engines);

    const repoHealth = await request(srv.base, 'GET', '/api/repo/health');
    assert.equal(repoHealth.status, 200);
    assert.equal(typeof repoHealth.data.data_dir, 'string');
  } finally {
    await srv.close();
  }
});

test('POST /api/repo/reset requires { confirm: "RESET" } even with valid token', async () => {
  const srv = await startWithAuth({ token: TOKEN, rateLimitPerMin: 100 });
  const headers = { Authorization: `Bearer ${TOKEN}` };
  try {
    const put = await request(srv.base, 'POST', '/api/repo/objects', {
      headers,
      body: {
        object_id: 'obj_keep',
        spec_urn: SPEC_URNS.NOTE,
        schema_version: '1.0.0',
        raw_entry_ids: [],
        tags: [],
        privacy: { local_only: false, allow_vector: true },
        payload: { title: '保留', content: 'x' },
        field_locks: {},
        version_hlc: '0000000001000-00000-devA',
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
    });
    assert.equal(put.status, 200);

    const missing = await request(srv.base, 'POST', '/api/repo/reset', { headers });
    assert.equal(missing.status, 400);
    assert.equal(missing.data.code, 'invalid_request');
    assert.deepEqual(missing.data.details, { required: { confirm: 'RESET' } });
    const wrong = await request(srv.base, 'POST', '/api/repo/reset', {
      headers,
      body: { confirm: 'reset' },
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.data.code, 'invalid_request');
    const kept = await request(srv.base, 'GET', '/api/repo/objects', { headers });
    assert.equal(kept.data.length, 1);

    const ok = await request(srv.base, 'POST', '/api/repo/reset', {
      headers,
      body: { confirm: 'RESET' },
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.data, { ok: true });
    const after = await request(srv.base, 'GET', '/api/repo/objects', { headers });
    assert.deepEqual(after.data, []);
  } finally {
    await srv.close();
  }
});

test('AI rate limit: 21st rapid triage call returns 429 rate_limited with retry_after', async () => {
  const srv = await startWithAuth({ token: TOKEN, rateLimitPerMin: 20, rateLimitWindowMs: 60_000 });
  const headers = { Authorization: `Bearer ${TOKEN}` };
  try {
    for (let i = 1; i <= 20; i += 1) {
      const response = await request(srv.base, 'POST', '/api/ai/triage', { headers, body: {} });
      assert.equal(response.status, 400, `call ${i} should pass limiter and hit validation`);
      assert.equal(response.data.code, 'invalid_request');
    }
    const limited = await request(srv.base, 'POST', '/api/ai/triage', { headers, body: {} });
    assert.equal(limited.status, 429);
    assert.equal(limited.data.code, 'rate_limited');
    assert.ok(limited.data.details.retry_after >= 1);
    assert.equal(limited.data.details.limit, 20);
    assert.equal(limited.data.details.window_ms, 60_000);
    assert.equal(limited.headers.get('retry-after'), String(limited.data.details.retry_after));
    assert.equal(limited.headers.get('x-ratelimit-limit'), '20');

    // 其它 AI 端点共享同一额度桶 → 也已被限流
    const embed = await request(srv.base, 'POST', '/api/ai/embed', {
      headers,
      body: { texts: [] },
    });
    assert.equal(embed.status, 429);

    // 非 AI 数据面不受 AI 限流影响
    const repoList = await request(srv.base, 'GET', '/api/repo/objects', { headers });
    assert.equal(repoList.status, 200);
  } finally {
    await srv.close();
  }
});

test('AI rate limit: unauthorized requests do not consume quota; default limit is 10/min', async () => {
  const previous = process.env.AI_RATE_LIMIT_PER_MIN;
  delete process.env.AI_RATE_LIMIT_PER_MIN;
  const srv = await startWithAuth({ token: TOKEN });
  try {
    for (let i = 0; i < 5; i += 1) {
      const unauth = await request(srv.base, 'POST', '/api/ai/triage', { body: {} });
      assert.equal(unauth.status, 401);
    }
    const headers = { Authorization: `Bearer ${TOKEN}` };
    for (let i = 1; i <= 10; i += 1) {
      const response = await request(srv.base, 'POST', '/api/ai/triage', { headers, body: {} });
      assert.equal(response.status, 400, `call ${i}`);
    }
    const limited = await request(srv.base, 'POST', '/api/ai/triage', { headers, body: {} });
    assert.equal(limited.status, 429);
    assert.equal(limited.data.code, 'rate_limited');
  } finally {
    if (previous === undefined) delete process.env.AI_RATE_LIMIT_PER_MIN;
    else process.env.AI_RATE_LIMIT_PER_MIN = previous;
    await srv.close();
  }
});
