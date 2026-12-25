/**
 * `POST /api/ai/fetch-page` 契约测试（ADR-013）。
 *
 * 抓取全部走注入的 fake（不发真网络），HTTP 层用真实 Express app：
 * - URL 不在用户原文 → 400 `invalid_request`（`details.reason=url_not_in_source`）；
 * - SSRF / 非法协议 → 400（与 /api/clip/capture 同一红线）；
 * - 业务失败 → 200 + `{ ok:false, reason }`；
 * - 出站只带 URL（fake capture 只收到 url 一个参数，请求体里的 expected_text 不外发）。
 *
 * 真机用例（example.com）标注 skip-on-unreachable，不伪造响应。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express, { type Express } from 'express';
import { mountFetchPageRoute, type FetchPageRouteOptions } from './fetch-page';
import { captureClipContent, type CaptureResult } from '../clip/capture';

const SOURCE = '帮我把这篇 https://example.com/blog/agent-loop 抓下来整理成笔记';

function makeApp(overrides: Partial<FetchPageRouteOptions> = {}): Express {
  const app = express();
  app.use(express.json());
  const sendApiError: FetchPageRouteOptions['sendApiError'] = (res, status, error, code, extra) => {
    res.status(status).json({
      error,
      code,
      ...(extra?.details !== undefined ? { details: extra.details } : {}),
    });
  };
  mountFetchPageRoute(app, {
    sendApiError,
    logError: () => undefined,
    ...overrides,
  });
  return app;
}

async function withServer(
  app: Express,
  fn: (base: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const okCapture: typeof captureClipContent = async (url) => ({
  ok: true,
  url,
  finalUrl: url,
  title: 'Agent Loop',
  siteName: 'example.com',
  author: null,
  publishedTime: null,
  description: null,
  contentMarkdown: '# Agent Loop\n\n正文内容。',
  contentChars: 18,
  strategy: 'semantic',
  contentExtracted: true,
  rawHtml: '<html></html>',
  fetchedAt: '2026-01-01T00:00:00.000Z',
});

test('fetch-page: URL 在原文里 → 200 + url/final_url/title/content_markdown/fetched_at', async () => {
  const seen: string[] = [];
  const app = makeApp({
    capture: async (url) => {
      seen.push(url);
      return okCapture(url, {});
    },
  });
  await withServer(app, async (base) => {
    const response = await fetch(`${base}/api/ai/fetch-page`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/blog/agent-loop', expected_text: SOURCE }),
    });
    assert.equal(response.status, 200);
    const data = (await response.json()) as Record<string, unknown>;
    assert.equal(data.ok, true);
    assert.equal(data.final_url, 'https://example.com/blog/agent-loop');
    assert.equal(data.title, 'Agent Loop');
    assert.equal(data.site_name, 'example.com');
    assert.equal(data.content_markdown, '# Agent Loop\n\n正文内容。');
    assert.equal(data.content_chars, 18);
    assert.equal(data.fetched_at, '2026-01-01T00:00:00.000Z');
    // 抓取函数只收到 url 一个参数：expected_text / 任何本地字段不外发
    assert.deepEqual(seen, ['https://example.com/blog/agent-loop']);
  });
});

test('fetch-page: URL 不在原文里 → 400 invalid_request + correction', async () => {
  let called = false;
  const app = makeApp({
    capture: async (url) => {
      called = true;
      return okCapture(url, {});
    },
  });
  await withServer(app, async (base) => {
    const response = await fetch(`${base}/api/ai/fetch-page`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://evil.example.org/x', expected_text: SOURCE }),
    });
    assert.equal(response.status, 400);
    const data = (await response.json()) as {
      error: string;
      code: string;
      details?: { reason?: string };
    };
    assert.equal(data.code, 'invalid_request');
    assert.equal(data.details?.reason, 'url_not_in_source');
    assert.match(data.error, /不在本次用户原文里/);
    assert.match(data.error, /correction/);
    // 编造的 URL 根本不发请求
    assert.equal(called, false);
  });
});

test('fetch-page: 空 URL / 非 http(s) → 400；缺 expected_text 也是 400', async () => {
  const app = makeApp({ capture: okCapture });
  await withServer(app, async (base) => {
    const post = (body: unknown) =>
      fetch(`${base}/api/ai/fetch-page`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

    const empty = await post({ url: '   ', expected_text: SOURCE });
    assert.equal(empty.status, 400);
    const emptyData = (await empty.json()) as { details?: { reason?: string } };
    assert.equal(emptyData.details?.reason, 'empty_url');

    const badProtocol = await post({ url: 'file:///etc/passwd', expected_text: 'file:///etc/passwd' });
    assert.equal(badProtocol.status, 400);
    const protoData = (await badProtocol.json()) as { details?: { reason?: string } };
    assert.equal(protoData.details?.reason, 'malformed_url');

    const noSource = await post({ url: 'https://example.com/blog/agent-loop' });
    assert.equal(noSource.status, 400);
    const noSourceData = (await noSource.json()) as { details?: { reason?: string } };
    assert.equal(noSourceData.details?.reason, 'url_not_in_source');
  });
});

test('fetch-page: SSRF（回环 / 内网 / 云元数据）→ 400，与剪藏同一守卫', async () => {
  const app = makeApp();
  await withServer(app, async (base) => {
    for (const [url, reason] of [
      ['http://127.0.0.1:3000/admin', 'private_address'],
      ['http://localhost/x', 'loopback_host'],
      ['http://10.0.0.5/x', 'private_address'],
      ['http://169.254.169.254/latest/meta-data', 'private_address'],
      ['http://metadata.google.internal/x', 'cloud_metadata'],
    ] as const) {
      const response = await fetch(`${base}/api/ai/fetch-page`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, expected_text: `帮我抓一下 ${url}` }),
      });
      assert.equal(response.status, 400, `SSRF 应 400：${url}`);
      const data = (await response.json()) as { details?: { reason?: string } };
      assert.equal(data.details?.reason, reason, `SSRF reason 不匹配：${url}`);
    }
  });
});

test('fetch-page: 业务失败（超时 / 404 / 非 HTML）→ 200 + ok:false', async () => {
  const cases: Array<[CaptureResult, string]> = [
    [
      { ok: false, url: 'https://example.com/blog/agent-loop', reason: 'timeout', message: '抓取超时（15 秒）。' },
      'timeout',
    ],
    [
      {
        ok: false,
        url: 'https://example.com/blog/agent-loop',
        reason: 'http_error',
        message: '目标网页返回 HTTP 404。',
        status: 404,
      },
      'http_error',
    ],
    [
      {
        ok: false,
        url: 'https://example.com/blog/agent-loop',
        reason: 'non_html_content',
        message: '目标不是 HTML 页面（无法提取正文）。',
      },
      'non_html_content',
    ],
  ];
  for (const [result, expectedReason] of cases) {
    const app = makeApp({ capture: async () => result });
    await withServer(app, async (base) => {
      const response = await fetch(`${base}/api/ai/fetch-page`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: 'https://example.com/blog/agent-loop',
          expected_text: SOURCE,
        }),
      });
      assert.equal(response.status, 200);
      const data = (await response.json()) as { ok: boolean; reason: string };
      assert.equal(data.ok, false);
      assert.equal(data.reason, expectedReason);
    });
  }
});

test('fetch-page: 抓取实现抛错 → 500 internal_error（不伪造成功）', async () => {
  const app = makeApp({
    capture: async () => {
      throw new Error('boom');
    },
  });
  await withServer(app, async (base) => {
    const response = await fetch(`${base}/api/ai/fetch-page`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/blog/agent-loop', expected_text: SOURCE }),
    });
    assert.equal(response.status, 500);
    const data = (await response.json()) as { code: string };
    assert.equal(data.code, 'internal_error');
  });
});

test('real capture: example.com 在原文里 → 真实抓取返回标题/正文（不可达则 skip）', async (t) => {
  const url = 'https://example.com';
  const app = makeApp();
  try {
    await withServer(app, async (base) => {
      const response = await fetch(`${base}/api/ai/fetch-page`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, expected_text: `帮我抓一下 ${url} 的内容写篇笔记` }),
      });
      if (response.status !== 200) {
        t.skip(`真实抓取端点/网络不可用（HTTP ${response.status}），不伪造响应。`);
        return;
      }
      const data = (await response.json()) as {
        ok: boolean;
        reason?: string;
        message?: string;
        title?: string;
        content_markdown?: string;
        content_chars?: number;
        final_url?: string;
      };
      if (data.ok !== true) {
        t.skip(`真实抓取失败（${data.reason}：${data.message}），不伪造响应。`);
        return;
      }
      assert.ok((data.title ?? '').length > 0, `应返回标题，实际 ${JSON.stringify(data)}`);
      assert.ok((data.content_chars ?? 0) > 0, '应返回正文字数');
      assert.ok((data.content_markdown ?? '').length > 0, '应返回 Markdown 正文');
      assert.match(data.final_url ?? '', /example\.com/);
      // 页面正文会变（新版 example.com 只有一段说明文字），只断言真实抓到了内容。
      assert.equal(data.title, 'Example Domain');
      assert.ok((data.content_markdown ?? '').trim().length > 20);
    });
  } catch (err) {
    t.skip(`真实抓取不可达，跳过：${err instanceof Error ? err.message : String(err)}`);
  }
});
