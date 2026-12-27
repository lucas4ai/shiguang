import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_TOKEN_STORAGE_KEY,
  authFetch,
  authHeaders,
  clearAuthToken,
  getAuthToken,
  isUnauthorizedError,
  onUnauthorized,
  setAuthToken,
  withAuthTokenQuery,
} from './authToken';
import { HttpRepository } from '../adapters/http-repo';

function installLocalStorage(): { restore: () => void } {
  const data = new Map<string, string>();
  const mock = {
    getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    configurable: true,
    writable: true,
  });
  return {
    restore: () => {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    },
  };
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

test('auth token is stored under shiguang_auth_token and cleared on demand', () => {
  const env = installLocalStorage();
  try {
    assert.equal(getAuthToken(), '');
    setAuthToken('  abc123  ');
    assert.equal(localStorage.getItem(AUTH_TOKEN_STORAGE_KEY), 'abc123');
    assert.equal(getAuthToken(), 'abc123');
    assert.deepEqual(authHeaders(), { Authorization: 'Bearer abc123' });
    clearAuthToken();
    assert.equal(getAuthToken(), '');
    assert.deepEqual(authHeaders(), {});
    // 空 token 等价于清除
    setAuthToken('x');
    setAuthToken('   ');
    assert.equal(getAuthToken(), '');
  } finally {
    env.restore();
  }
});

test('authFetch attaches Authorization only when a token exists and keeps existing headers', async () => {
  const env = installLocalStorage();
  try {
    let seen: Headers | null = null;
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      seen = new Headers(init?.headers);
      return jsonResponse({ ok: true });
    }) as typeof fetch;

    await authFetch('/api/repo/objects', {}, fetchImpl);
    assert.equal(seen!.get('Authorization'), null);

    setAuthToken('secret-token');
    await authFetch(
      '/api/ai/triage',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      fetchImpl
    );
    assert.equal(seen!.get('Authorization'), 'Bearer secret-token');
    assert.equal(seen!.get('Content-Type'), 'application/json');

    // 已有 Authorization 时保留调用方显式值
    await authFetch(
      '/api/repo/objects',
      { headers: { Authorization: 'Bearer override' } },
      fetchImpl
    );
    assert.equal(seen!.get('Authorization'), 'Bearer override');
  } finally {
    env.restore();
  }
});

test('401 response clears token and notifies unauthorized listeners once', async () => {
  const env = installLocalStorage();
  try {
    setAuthToken('expired-token');
    let notifications = 0;
    const unsubscribe = onUnauthorized(() => {
      notifications += 1;
    });
    const fetchImpl = (async () =>
      jsonResponse({ error: '未认证', code: 'unauthorized' }, 401)) as typeof fetch;

    const response = await authFetch('/api/repo/objects', {}, fetchImpl);
    assert.equal(response.status, 401);
    assert.equal(getAuthToken(), '');
    assert.equal(notifications, 1);

    const err = new Error('HTTP 仓储请求失败：GET /objects → 401 未认证');
    assert.equal(isUnauthorizedError(err), true);
    assert.equal(isUnauthorizedError(new Error('HTTP 仓储请求失败：GET /objects → 500')), false);

    unsubscribe();
    await authFetch('/api/repo/objects', {}, fetchImpl);
    assert.equal(notifications, 1);
  } finally {
    env.restore();
  }
});

test('withAuthTokenQuery appends token for browser-navigated read URLs only when set', () => {
  const env = installLocalStorage();
  try {
    assert.equal(withAuthTokenQuery('/api/doc/preview/x'), '/api/doc/preview/x');
    setAuthToken('t k');
    assert.equal(withAuthTokenQuery('/api/doc/preview/x'), '/api/doc/preview/x?token=t%20k');
    assert.equal(
      withAuthTokenQuery('/api/doc/preview/x?format=html'),
      '/api/doc/preview/x?format=html&token=t%20k'
    );
  } finally {
    env.restore();
  }
});

test('HttpRepository sends stored bearer token and surfaces 401 through unauthorized hook', async () => {
  const env = installLocalStorage();
  try {
    setAuthToken('repo-token');
    const seenHeaders: Array<Record<string, string>> = [];
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenHeaders.push({ Authorization: headers.get('Authorization') ?? '' });
      return jsonResponse({ value: null });
    }) as typeof fetch;

    const repo = new HttpRepository({ baseUrl: 'http://x.test', fetchImpl, seedOnEmpty: false });
    await repo.getMeta('k');
    assert.equal(seenHeaders[0]!.Authorization, 'Bearer repo-token');

    let notified = 0;
    const unsubscribe = onUnauthorized(() => {
      notified += 1;
    });
    const unauthorizedFetch = (async () =>
      jsonResponse({ error: '未认证', code: 'unauthorized' }, 401)) as typeof fetch;
    const denied = new HttpRepository({
      baseUrl: 'http://x.test',
      fetchImpl: unauthorizedFetch,
      seedOnEmpty: false,
    });
    await assert.rejects(() => denied.getMeta('k'), /401/);
    assert.equal(getAuthToken(), '');
    assert.equal(notified, 1);
    unsubscribe();
  } finally {
    env.restore();
  }
});
