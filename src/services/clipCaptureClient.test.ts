/**
 * 剪藏抓取客户端单测（ADR-010）。
 * 走注入的 fetch（覆盖 /api/clip/capture 契约的三态：成功 / 业务失败 / 请求失败）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCaptureFallbackNote,
  captureClip,
  ClipCaptureError,
  fetchPageForAgent,
} from './clipCaptureClient';

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

test('captureClip posts url and returns parsed success response', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(input);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return jsonResponse({
      ok: true,
      url: 'https://example.com/',
      final_url: 'https://example.com/',
      title: 'Example Domain',
      site_name: 'example.com',
      author: null,
      published_time: null,
      description: null,
      content_markdown: '# hi',
      content_chars: 4,
      strategy: 'semantic',
      content_extracted: true,
      html_blob_id: null,
      fetched_at: '2026-01-01T00:00:00.000Z',
    });
  }) as typeof fetch;
  const result = await captureClip('https://example.com', { fetchImpl });
  assert.equal(seenUrl, '/api/clip/capture');
  assert.equal(seenBody.url, 'https://example.com');
  assert.equal(seenBody.save_archive, undefined); // 默认不传（服务端默认 true）
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.title, 'Example Domain');
});

test('captureClip returns ok:false business failure without throwing', async () => {
  const fetchImpl = (async () =>
    jsonResponse({
      ok: false,
      url: 'https://example.com/missing',
      reason: 'http_error',
      message: '目标网页返回 HTTP 404。',
      status: 404,
    })) as typeof fetch;
  const result = await captureClip('https://example.com/missing', { fetchImpl });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'http_error');
    assert.equal(result.status, 404);
  }
});

test('captureClip throws ClipCaptureError on 400 invalid_request', async () => {
  const fetchImpl = (async () =>
    jsonResponse(
      { error: '禁止抓取内网 / 私有地址。', code: 'invalid_request', details: { reason: 'private_address' } },
      400
    )) as typeof fetch;
  await assert.rejects(
    () => captureClip('http://127.0.0.1/x', { fetchImpl }),
    (err: unknown) =>
      err instanceof ClipCaptureError && err.reason === 'private_address'
  );
});

test('captureClip throws ClipCaptureError on network failure / abort', async () => {
  const fetchImpl = (async () => {
    throw new Error('Failed to fetch');
  }) as typeof fetch;
  await assert.rejects(() => captureClip('https://example.com', { fetchImpl }), ClipCaptureError);
});

test('buildCaptureFallbackNote writes a recognizable warning blockquote', () => {
  const note = buildCaptureFallbackNote('timeout', '抓取超时（15 秒）。');
  assert.match(note, /^> ⚠️ 原文抓取失败（timeout）：抓取超时（15 秒）。/);
  assert.match(note, /仅存链接/);
  assert.match(note, /重新抓取/);
});

test('fetchPageForAgent posts only { url, expected_text } and returns parsed success', async () => {
  let seenUrl = '';
  let seenBody: Record<string, unknown> = {};
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    seenUrl = String(input);
    seenBody = JSON.parse(String(init?.body ?? '{}'));
    return jsonResponse({
      ok: true,
      url: 'https://example.com/blog/agent-loop',
      final_url: 'https://example.com/blog/agent-loop',
      title: 'Agent Loop',
      site_name: 'example.com',
      content_markdown: '# Agent Loop',
      content_chars: 11,
      fetched_at: '2026-01-01T00:00:00.000Z',
    });
  }) as typeof fetch;
  const sourceText = '帮我把这篇 https://example.com/blog/agent-loop 抓下来整理成笔记';
  const result = await fetchPageForAgent(
    'https://example.com/blog/agent-loop',
    sourceText,
    { fetchImpl }
  );
  assert.equal(seenUrl, '/api/ai/fetch-page');
  // 出站门禁：只带 url + expected_text（本地原文只用于服务端校验，不带对象字段）。
  assert.deepEqual(Object.keys(seenBody).sort(), ['expected_text', 'url']);
  assert.equal(seenBody.url, 'https://example.com/blog/agent-loop');
  assert.equal(seenBody.expected_text, sourceText);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.title, 'Agent Loop');
});

test('fetchPageForAgent keeps business failure as ok:false (HTTP 200)', async () => {
  const fetchImpl = (async () =>
    jsonResponse({
      ok: false,
      url: 'https://example.com/missing',
      reason: 'http_error',
      message: '目标网页返回 HTTP 404。',
      status: 404,
    })) as typeof fetch;
  const result = await fetchPageForAgent('https://example.com/missing', 'https://example.com/missing', {
    fetchImpl,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'http_error');
    assert.equal(result.status, 404);
  }
});

test('fetchPageForAgent throws ClipCaptureError on 400 url_not_in_source / network failure', async () => {
  const rejected = (async () =>
    jsonResponse(
      {
        error: '这个 URL 不在本次用户原文里。',
        code: 'invalid_request',
        details: { reason: 'url_not_in_source' },
      },
      400
    )) as typeof fetch;
  await assert.rejects(
    () => fetchPageForAgent('https://evil.example/x', '没有链接', { fetchImpl: rejected }),
    (err: unknown) =>
      err instanceof ClipCaptureError &&
      err.reason === 'url_not_in_source' &&
      /不在本次用户原文里/.test(err.message)
  );
  const broken = (async () => {
    throw new Error('Failed to fetch');
  }) as typeof fetch;
  await assert.rejects(
    () => fetchPageForAgent('https://example.com', 'https://example.com', { fetchImpl: broken }),
    (err: unknown) => err instanceof ClipCaptureError && err.reason === 'network_error'
  );
});
