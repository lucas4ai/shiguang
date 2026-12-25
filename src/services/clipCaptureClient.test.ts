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
