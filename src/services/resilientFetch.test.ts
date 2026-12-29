import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NetworkUnavailableError,
  RequestTimeoutError,
  RetryableHttpError,
  classifyRequestFailure,
  describeRequestFailure,
  isNetworkLikeError,
  resilientFetch,
} from './resilientFetch';

const noSleep = async () => {};

test('describeRequestFailure converts browser Load failed into readable Chinese hint', () => {
  const err = new TypeError('Load failed');
  assert.equal(isNetworkLikeError(err), true);
  assert.equal(classifyRequestFailure(err), 'network');
  const text = describeRequestFailure(err);
  assert.match(text, /网络不稳定/);
  assert.match(text, /保留原件可重试/);
  assert.ok(!/Load failed/i.test(text));
});

test('describeRequestFailure maps Failed to fetch / offline / timeout / 5xx / aborted', () => {
  assert.match(describeRequestFailure(new TypeError('Failed to fetch')), /网络不稳定/);
  assert.match(describeRequestFailure(new NetworkUnavailableError()), /当前无网络/);
  assert.match(describeRequestFailure(new RequestTimeoutError(40_000)), /网络超时/);
  assert.match(describeRequestFailure(new RetryableHttpError(503)), /服务暂时不可用（HTTP 503）/);
  assert.match(describeRequestFailure(new DOMException('Aborted', 'AbortError')), /请求已取消/);
  // 业务错误原样保留（仍可操作）
  assert.equal(
    describeRequestFailure(new Error('AI 未配置：请设置 AI_CHAT_BASE_URL')),
    'AI 未配置：请设置 AI_CHAT_BASE_URL'
  );
});

test('resilientFetch retries once on network error then returns response', async () => {
  let calls = 0;
  const retries: number[] = [];
  const fetchImpl = (async () => {
    calls += 1;
    if (calls === 1) throw new TypeError('Load failed');
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;
  const res = await resilientFetch('/api/ai/triage', { method: 'POST' }, {
    retries: 1,
    retryDelayMs: 1,
    sleep: noSleep,
    online: () => true,
    fetchImpl,
  });
  assert.equal(res.status, 200);
  assert.equal(calls, 2);
  assert.deepEqual(retries, []);
});

test('resilientFetch reports retry attempts and stops after exhausting retries', async () => {
  let calls = 0;
  const retryAttempts: number[] = [];
  const fetchImpl = (async () => {
    calls += 1;
    throw new TypeError('Load failed');
  }) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      resilientFetch('/api/ai/triage', {}, {
        retries: 1,
        retryDelayMs: 1,
        sleep: noSleep,
        online: () => true,
        fetchImpl,
        onRetry: (attempt) => retryAttempts.push(attempt),
      }),
    /Load failed/
  );
  assert.equal(calls, 2);
  assert.deepEqual(retryAttempts, [1]);
});

test('resilientFetch aborts on timeout and normalizes to RequestTimeoutError', async () => {
  let calls = 0;
  const fetchImpl = ((_input: unknown, init?: RequestInit) => {
    calls += 1;
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () =>
        reject(new DOMException('Aborted', 'AbortError'))
      );
    });
  }) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      resilientFetch('/api/ai/triage', {}, {
        timeoutMs: 10,
        retries: 0,
        retryDelayMs: 1,
        sleep: noSleep,
        online: () => true,
        fetchImpl,
      }),
    (err: unknown) => err instanceof RequestTimeoutError
  );
  assert.equal(calls, 1);
});

test('resilientFetch fails fast when offline without calling fetch', async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      resilientFetch('/api/ai/triage', {}, {
        retries: 1,
        sleep: noSleep,
        online: () => false,
        fetchImpl,
      }),
    (err: unknown) => err instanceof NetworkUnavailableError
  );
  assert.equal(calls, 0);
});

test('resilientFetch retries retryable gateway status 503 once then surfaces response', async () => {
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return new Response('busy', { status: calls === 1 ? 503 : 200 });
  }) as unknown as typeof fetch;
  const res = await resilientFetch('/api/ai/triage', {}, {
    retries: 1,
    retryDelayMs: 1,
    sleep: noSleep,
    online: () => true,
    fetchImpl,
  });
  assert.equal(calls, 2);
  assert.equal(res.status, 200);
});

test('resilientFetch does not retry external abort', async () => {
  let calls = 0;
  const controller = new AbortController();
  const fetchImpl = ((_input: unknown, init?: RequestInit) => {
    calls += 1;
    return new Promise<Response>((_resolve, reject) => {
      if (init?.signal?.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      init?.signal?.addEventListener('abort', () =>
        reject(new DOMException('Aborted', 'AbortError'))
      );
      // 外部 signal 在请求进行中取消（网络切换 / 页面卸载）。
      setTimeout(() => controller.abort(), 0);
    });
  }) as unknown as typeof fetch;
  await assert.rejects(
    () =>
      resilientFetch('/api/ai/triage', { signal: controller.signal }, {
        retries: 2,
        retryDelayMs: 1,
        sleep: noSleep,
        online: () => true,
        fetchImpl,
      }),
    (err: unknown) => err instanceof DOMException && err.name === 'AbortError'
  );
  assert.equal(calls, 1);
});
