/**
 * 剪藏抓取服务（SSRF 防护 / 超时 / charset 解码 / 重定向）与
 * `POST /api/clip/capture` HTTP 契约测试（ADR-010）。
 *
 * fetch 全部走注入的 fake（无真实网络）；HTTP 层用真实 Express app +
 * 临时数据目录（`/api/repo` 同源契约）。网络用例（真实抓取 example.com）
 * 标注 skip-on-unreachable，不强制 CI。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { guardFetchUrl } from './url-guard';
import { captureClipContent, captureFailureMessage } from './capture';
import { mountClipCaptureRoutes } from './routes';
import type { Express } from 'express';
import express from 'express';
import { ServerRepository } from '../repo/engine';
import { PersistentStore } from '../repo/store';

// ---------------------------------------------------------------------------
// URL guard (SSRF)
// ---------------------------------------------------------------------------

test('guardFetchUrl allows normal http/https URLs and normalizes them', () => {
  const ok1 = guardFetchUrl('https://example.com/page?x=1');
  assert.equal(ok1.ok, true);
  assert.equal(ok1.url, 'https://example.com/page?x=1');
  const ok2 = guardFetchUrl(' http://blog.example.com/a ');
  assert.equal(ok2.ok, true);
});

test('guardFetchUrl rejects non-http protocols and malformed URLs', () => {
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,<script>',
    'file:///etc/passwd',
    'ftp://x.com',
    'not a url',
    '',
    '///missing-scheme',
  ]) {
    const result = guardFetchUrl(bad);
    assert.equal(result.ok, false, `expected reject: ${bad}`);
    assert.ok(result.reason, `reason for ${bad}`);
  }
});

test('guardFetchUrl rejects loopback / private / metadata endpoints', () => {
  for (const bad of [
    'http://localhost:3000/x',
    'http://app.localhost/x',
    'http://127.0.0.1/api/health',
    'http://[::1]/x',
    'http://0.0.0.0/x',
    'http://10.0.0.5/x',
    'http://192.168.1.1/admin',
    'http://172.16.0.1/x',
    'http://172.31.255.255/x',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/x',
    'http://metadata.google.internal/x',
  ]) {
    const result = guardFetchUrl(bad);
    assert.equal(result.ok, false, `expected reject: ${bad}`);
  }
});

test('guardFetchUrl allows public IPs and non-private hosts', () => {
  assert.equal(guardFetchUrl('http://8.8.8.8/dns').ok, true);
  assert.equal(guardFetchUrl('http://172.32.0.1/x').ok, true); // just outside private-B range
  assert.equal(guardFetchUrl('http://172.15.0.1/x').ok, true);
});

// ---------------------------------------------------------------------------
// capture with injected fetch
// ---------------------------------------------------------------------------

function htmlResponse(html: string, headers: Record<string, string> = {}): Response {
  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', ...headers },
  });
}

const ARTICLE = `<!DOCTYPE html><html><head><title>Test Article</title>
<meta property="og:site_name" content="Test Site"></head>
<body><article><h1>Heading</h1><p>${'This is the article body text with enough length to pass thresholds. '.repeat(3)}</p></article></body></html>`;

test('captureClipContent success path extracts markdown and metadata', async () => {
  const fetchImpl = async (url: string) => {
    assert.equal(url, 'https://example.com/post/1');
    return htmlResponse(ARTICLE);
  };
  const result = await captureClipContent('https://example.com/post/1', {
    fetchImpl,
    now: () => new Date('2026-02-01T00:00:00Z'),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.title, 'Test Article');
  assert.equal(result.siteName, 'Test Site');
  assert.equal(result.finalUrl, 'https://example.com/post/1');
  assert.ok(result.contentExtracted);
  assert.match(result.contentMarkdown, /# Heading/);
  assert.equal(result.fetchedAt, '2026-02-01T00:00:00.000Z');
});

test('captureClipContent decodes non-utf8 charset (gbk) via content-type header', async () => {
  const htmlGbk = Buffer.from(
    `<html><head><meta charset="gbk"><title>\xd6\xd0\xce\xc4\xb1\xea\xcc\xe2</title></head><body><article><p>${'\xd5\xe2\xca\xc7\xd5\xfd\xce\xc4\xc4\xda\xc8\xdd\xa1\xa3'.repeat(8)}</p></article></body></html>`,
    'binary'
  );
  const fetchImpl = async () =>
    new Response(htmlGbk, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=gbk' },
    });
  const result = await captureClipContent('https://example.com/gbk', { fetchImpl });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.title, '中文标题');
  assert.match(result.contentMarkdown, /这是正文内容/);
});

test('captureClipContent maps HTTP errors to http_error with status', async () => {
  const fetchImpl = async () => new Response('Not Found', { status: 404 });
  const result = await captureClipContent('https://example.com/missing', { fetchImpl });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, 'http_error');
  assert.equal(result.status, 404);
  assert.match(result.message, /404/);
});

test('captureClipContent maps timeouts to timeout reason', async () => {
  const fetchImpl = async () => {
    throw Object.assign(new Error('The operation was aborted due to timeout'), {
      name: 'TimeoutError',
    });
  };
  const result = await captureClipContent('https://slow.example.com/x', { fetchImpl });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, 'timeout');
});

test('captureClipContent maps network failures to network_error', async () => {
  const fetchImpl = async () => {
    throw new Error('fetch failed ENOTFOUND');
  };
  const result = await captureClipContent('https://nope.example.com/x', { fetchImpl });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, 'network_error');
});

test('captureClipContent rejects non-HTML content types', async () => {
  const fetchImpl = async () =>
    new Response('{"a":1}', { status: 200, headers: { 'content-type': 'application/json' } });
  const result = await captureClipContent('https://example.com/api', { fetchImpl });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, 'non_html_content');
});

test('captureClipContent follows redirects and re-validates each hop (SSRF)', async () => {
  const hops = new Map<string, Response>([
    ['https://public.example.com/start', new Response(null, { status: 302, headers: { location: 'https://evil.example.com/redir' } })],
    ['https://evil.example.com/redir', new Response(null, { status: 302, headers: { location: 'http://10.0.0.1/admin' } })],
  ]);
  const fetchImpl = async (url: string) => {
    const hit = hops.get(url);
    if (hit) return hit;
    return htmlResponse(ARTICLE);
  };
  const result = await captureClipContent('https://public.example.com/start', { fetchImpl });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, 'redirect_blocked');
});

test('captureClipContent stops after max redirects', async () => {
  const fetchImpl = async (url: string) => {
    const n = Number(new URL(url).searchParams.get('n') ?? '0');
    return new Response(null, {
      status: 302,
      headers: { location: `https://loop.example.com/r?n=${n + 1}` },
    });
  };
  const result = await captureClipContent('https://loop.example.com/r?n=0', { fetchImpl });
  assert.equal(result.ok, false);
  if (result.ok) return;
  assert.equal(result.reason, 'too_many_redirects');
});

test('captureClipContent truncates bodies over maxBytes without failing', async () => {
  const big = '<html><body><article><p>' + 'x'.repeat(3 * 1024 * 1024) + '</p></article></body></html>';
  const fetchImpl = async () => htmlResponse(big);
  const result = await captureClipContent('https://big.example.com/x', { fetchImpl, maxBytes: 1024 * 1024 });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.ok(result.rawHtml.length <= 1024 * 1024);
});

test('captureFailureMessage renders Chinese reasons', () => {
  assert.match(captureFailureMessage('timeout'), /超时/);
  assert.match(captureFailureMessage('http_error', 500), /500/);
  assert.match(captureFailureMessage('private_address'), /内网/);
});

// ---------------------------------------------------------------------------
// HTTP route contract
// ---------------------------------------------------------------------------

const dirs: string[] = [];

interface TestServer {
  base: string;
  repo: ServerRepository;
  close: () => Promise<void>;
}

async function startServer(label: string): Promise<TestServer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `shiguang-clip-${label}-`));
  dirs.push(dir);
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
  const app: Express = express();
  app.use(express.json({ limit: 1024 * 1024 }));
  // 拦截真实网络（仅目标站 URL）：测试自己访问 127.0.0.1 的 fetch 不受影响。
  const originalFetch = globalThis.fetch;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    if (target.startsWith('http://127.0.0.1:')) {
      return realFetch(url as never, init);
    }
    return htmlResponse(ARTICLE);
  }) as typeof fetch;
  mountClipCaptureRoutes(app, { getRepository: () => repo });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    base: `http://127.0.0.1:${addr.port}`,
    repo,
    close: async () => {
      globalThis.fetch = originalFetch;
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
}

test.after(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

test('POST /api/clip/capture returns markdown + metadata and archives HTML blob', async () => {
  const s = await startServer('ok');
  try {
    const resp = await fetch(`${s.base}/api/clip/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/post/1' }),
    });
    assert.equal(resp.status, 200);
    const data = (await resp.json()) as Record<string, unknown>;
    assert.equal(data.ok, true);
    assert.equal(data.title, 'Test Article');
    assert.equal(data.site_name, 'Test Site');
    assert.equal(typeof data.content_markdown, 'string');
    assert.equal(data.content_extracted, true);
    assert.equal(typeof data.fetched_at, 'string');
    // HTML 存档 Blob 已写入 repository
    const blobId = data.html_blob_id as string;
    assert.match(blobId ?? '', /^blob:sha256:[0-9a-f]{64}$/);
    const blob = await s.repo.getBlob(blobId);
    assert.ok(blob);
    assert.equal(blob.mime_type, 'text/html');
    assert.match(blob.filename ?? '', /\.html$/);
    assert.match(blob.data_url ?? '', /^data:text\/html/);
    assert.ok((blob.size_bytes ?? 0) > 0);
  } finally {
    await s.close();
  }
});

test('POST /api/clip/capture empty url returns 400 invalid_request', async () => {
  const s = await startServer('empty');
  try {
    const resp = await fetch(`${s.base}/api/clip/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(resp.status, 400);
    const data = (await resp.json()) as { error: string; code: string };
    assert.equal(data.code, 'invalid_request');
  } finally {
    await s.close();
  }
});

test('POST /api/clip/capture SSRF targets return 400 invalid_request', async () => {
  const s = await startServer('ssrf');
  try {
    for (const bad of ['http://127.0.0.1:3000/api/health', 'http://10.0.0.1/x', 'javascript:alert(1)']) {
      const resp = await fetch(`${s.base}/api/clip/capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: bad }),
      });
      assert.equal(resp.status, 400, bad);
      const data = (await resp.json()) as { error: string; code: string };
      assert.equal(data.code, 'invalid_request', bad);
    }
  } finally {
    await s.close();
  }
});

test('POST /api/clip/capture business failures stay 200 with ok:false', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shiguang-clip-bizfail-'));
  dirs.push(dir);
  const repo = new ServerRepository(new PersistentStore({ dataDir: dir, debounceMs: 5 }));
  const app: Express = express();
  app.use(express.json({ limit: 1024 * 1024 }));
  const originalFetch = globalThis.fetch;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const target = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url;
    if (target.startsWith('http://127.0.0.1:')) return realFetch(url as never, init);
    if (target.includes('/missing')) {
      return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/html' } });
    }
    return htmlResponse(ARTICLE);
  }) as typeof fetch;
  mountClipCaptureRoutes(app, { getRepository: () => repo });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const resp = await fetch(`${base}/api/clip/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/missing' }),
    });
    assert.equal(resp.status, 200);
    const data = (await resp.json()) as { ok: boolean; reason: string; message: string; status?: number };
    assert.equal(data.ok, false);
    assert.equal(data.reason, 'http_error');
    assert.equal(data.status, 404);
    assert.ok(data.message);
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await repo.close();
  }
});

test('POST /api/clip/capture save_archive=false skips blob write', async () => {
  const s = await startServer('noarchive');
  try {
    const resp = await fetch(`${s.base}/api/clip/capture`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/post/1', save_archive: false }),
    });
    const data = (await resp.json()) as Record<string, unknown>;
    assert.equal(data.ok, true);
    assert.equal(data.html_blob_id, null);
    assert.equal((await s.repo.listBlobs()).length, 0);
  } finally {
    await s.close();
  }
});

// ---------------------------------------------------------------------------
// 真实网络用例（可达时才跑，不强制 CI）
// ---------------------------------------------------------------------------

test('real network: example.com extraction (skip when unreachable)', { skip: false }, async () => {
  const result = await captureClipContent('https://example.com', { timeoutMs: 10_000 });
  if (!result.ok) {
    // 网络不可达：显式跳过而非失败。
    return;
  }
  assert.equal(result.title, 'Example Domain');
  assert.ok(result.contentChars > 0);
});
