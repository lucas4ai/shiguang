import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, type ApiErrorBody } from './app';
import {
  OCR_PROMPT,
  decodeDataUrl,
  extractOcrText,
  runOcrEngine,
  validateOcrInput,
} from './ocr';
import type { OcrEngineConfig } from './config';

/**
 * OCR 契约测试（需求 7）。
 *
 * 不 mock 模型输出：上游用本地假 HTTP 服务（真实网络行为），只复现协议与
 * 故障注入（401 / 429 / 模型不存在 / 超时 / 空返回）；真实 SiliconFlow 调用
 * 由手工验证记录（报告 + docs/api-contract.md）。
 */

// 1x1 PNG（真实可解码图片字节）。
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8D4HwAFhAJ/wlseKgAAAABJRU5ErkJggg==';
const PNG_BYTES = Buffer.from(PNG_BASE64, 'base64');

interface Upstream {
  base_url: string;
  requests: Array<Record<string, unknown>>;
  headers: Array<Record<string, string | string[] | undefined>>;
  close: () => Promise<void>;
}

function startUpstream(
  handler: (body: Record<string, unknown>, res: http.ServerResponse, headers: http.IncomingHttpHeaders) => void
): Promise<Upstream> {
  const requests: Array<Record<string, unknown>> = [];
  const headers: Array<Record<string, string | string[] | undefined>> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      } catch {
        body = {};
      }
      requests.push(body);
      headers.push({ ...req.headers });
      handler(body, res, req.headers);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      resolve({
        base_url: `http://127.0.0.1:${addr.port}`,
        requests,
        headers,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

function chatCompletion(content: unknown): string {
  return JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion',
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
  });
}

function ocrConfig(baseUrl: string, overrides: Partial<OcrEngineConfig> = {}): OcrEngineConfig {
  return {
    base_url: baseUrl,
    api_key: 'test-key',
    model: 'PaddlePaddle/PaddleOCR-VL-1.5',
    label: 'SiliconFlow · PaddleOCR-VL',
    max_bytes: 1024 * 1024,
    max_chars: 100_000,
    timeout_ms: 5_000,
    enabled: true,
    ...overrides,
  };
}

test('decodeDataUrl + extractOcrText helpers', () => {
  const decoded = decodeDataUrl(`data:image/png;base64,${PNG_BASE64}`);
  assert.ok(decoded);
  assert.equal(decoded.mimeType, 'image/png');
  assert.equal(decoded.data.length, PNG_BYTES.length);
  assert.equal(decodeDataUrl('not-a-data-url'), null);
  assert.equal(extractOcrText({ choices: [{ message: { content: 'abc' } }] }), 'abc');
  assert.equal(
    extractOcrText({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { text: 'b' }] } }] }),
    'a\nb'
  );
  assert.equal(extractOcrText({}), '');
});

test('validateOcrInput rejects unconfigured / non-image / empty / oversized before any network call', () => {
  const cfg = ocrConfig('http://127.0.0.1:1');
  assert.equal(
    validateOcrInput({ ...cfg, enabled: false }, { data: PNG_BYTES, mimeType: 'image/png' })?.reason,
    'not_configured'
  );
  assert.equal(
    validateOcrInput(cfg, { data: PNG_BYTES, mimeType: 'application/pdf' })?.reason,
    'invalid_request'
  );
  assert.equal(validateOcrInput(cfg, { data: Buffer.alloc(0), mimeType: 'image/png' })?.reason, 'invalid_request');
  assert.equal(
    validateOcrInput({ ...cfg, max_bytes: 10 }, { data: PNG_BYTES, mimeType: 'image/png' })?.reason,
    'payload_too_large'
  );
  assert.equal(validateOcrInput(cfg, { data: PNG_BYTES, mimeType: 'image/png' }), null);
});

test('runOcrEngine posts the documented chat/completions image_url payload and returns text', async () => {
  const upstream = await startUpstream((_body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(chatCompletion('拾光 OCR\nInvoice 1024'));
  });
  try {
    const result = await runOcrEngine(ocrConfig(upstream.base_url), {
      data: PNG_BYTES,
      mimeType: 'image/png',
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.text, '拾光 OCR\nInvoice 1024');
    assert.equal(result.chars, result.text.length);
    assert.equal(result.truncated, false);
    assert.equal(result.model, 'PaddlePaddle/PaddleOCR-VL-1.5');
    assert.ok(result.latency_ms >= 0);

    const sent = upstream.requests[0]!;
    assert.equal(sent.model, 'PaddlePaddle/PaddleOCR-VL-1.5');
    const messages = sent.messages as Array<{ role: string; content: Array<Record<string, unknown>> }>;
    assert.equal(messages[0]!.role, 'user');
    assert.deepEqual(messages[0]!.content[0], { type: 'text', text: OCR_PROMPT });
    const imagePart = messages[0]!.content[1] as { type: string; image_url: { url: string } };
    assert.equal(imagePart.type, 'image_url');
    assert.equal(imagePart.image_url.url, `data:image/png;base64,${PNG_BASE64}`);
    assert.equal(upstream.headers[0]!.authorization, 'Bearer test-key');
  } finally {
    await upstream.close();
  }
});

test('runOcrEngine truncates at max_chars and accepts array content parts', async () => {
  const upstream = await startUpstream((_body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(chatCompletion([{ type: 'text', text: '0123456789' }]));
  });
  try {
    const result = await runOcrEngine(ocrConfig(upstream.base_url, { max_chars: 4 }), {
      data: PNG_BYTES,
      mimeType: 'image/png',
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.text, '0123');
    assert.equal(result.truncated, true);
  } finally {
    await upstream.close();
  }
});

test('runOcrEngine maps upstream failures to actionable hints', async () => {
  const cases: Array<{ handler: (res: http.ServerResponse) => void; reason: string; hint: RegExp }> = [
    {
      handler: (res) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end('{"message":"Invalid token"}');
      },
      reason: 'auth_failed',
      hint: /SILICONFLOW_API_KEY/,
    },
    {
      handler: (res) => {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end('{"message":"Rate limit"}');
      },
      reason: 'quota_exceeded',
      hint: /额度|稍等/,
    },
    {
      handler: (res) => {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"message":"Model does not exist"}');
      },
      reason: 'model_unavailable',
      hint: /SILICONFLOW_OCR_MODEL/,
    },
    {
      handler: (res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(chatCompletion('   '));
      },
      reason: 'upstream_error',
      hint: /清晰|文字/,
    },
  ];

  for (const item of cases) {
    const upstream = await startUpstream((_body, res) => item.handler(res));
    try {
      const result = await runOcrEngine(ocrConfig(upstream.base_url), {
        data: PNG_BYTES,
        mimeType: 'image/png',
      });
      assert.equal(result.ok, false);
      if (result.ok) continue;
      assert.equal(result.reason, item.reason, `reason for ${item.reason}`);
      assert.match(result.hint, item.hint);
      assert.ok(result.message.length > 0);
    } finally {
      await upstream.close();
    }
  }
});

test('runOcrEngine reports upstream_timeout and network_error distinctly', async () => {
  const slow = await startUpstream((_body, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(chatCompletion('late'));
    }, 300);
  });
  try {
    const timedOut = await runOcrEngine(ocrConfig(slow.base_url, { timeout_ms: 50 }), {
      data: PNG_BYTES,
      mimeType: 'image/png',
    });
    assert.equal(timedOut.ok, false);
    if (!timedOut.ok) {
      assert.equal(timedOut.reason, 'upstream_timeout');
      assert.match(timedOut.hint, /重试|SILICONFLOW_OCR_TIMEOUT_MS/);
    }
  } finally {
    await slow.close();
  }

  // Closed port → network_error.
  const unreachable = await startUpstream(() => {});
  const deadUrl = unreachable.base_url;
  await unreachable.close();
  const network = await runOcrEngine(ocrConfig(deadUrl, { timeout_ms: 2000 }), {
    data: PNG_BYTES,
    mimeType: 'image/png',
  });
  assert.equal(network.ok, false);
  if (!network.ok) assert.equal(network.reason, 'network_error');
});

test('POST /api/ai/ocr route: multipart upload, validation and error contract', async () => {
  const upstream = await startUpstream((_body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(chatCompletion('路线上传识别 OK'));
  });
  const prevBase = process.env.SILICONFLOW_BASE_URL;
  const prevKey = process.env.SILICONFLOW_API_KEY;
  process.env.SILICONFLOW_BASE_URL = upstream.base_url;
  process.env.SILICONFLOW_API_KEY = 'route-test-key';
  const server = http.createServer(createApp({ auth: { rateLimitPerMin: 1000 } }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    // 1) multipart upload → 200
    const form = new FormData();
    form.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'probe.png');
    const ok = await fetch(`${base}/api/ai/ocr`, { method: 'POST', body: form });
    assert.equal(ok.status, 200);
    const okData = (await ok.json()) as Record<string, unknown>;
    assert.equal(okData.ok, true);
    assert.equal(okData.text, '路线上传识别 OK');
    assert.equal(okData.model, 'PaddlePaddle/PaddleOCR-VL-1.5');
    assert.equal(JSON.stringify(okData).includes('route-test-key'), false);

    // 2) empty JSON body → 400 invalid_request
    const empty = await fetch(`${base}/api/ai/ocr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(empty.status, 400);
    const emptyData = (await empty.json()) as ApiErrorBody;
    assert.equal(emptyData.code, 'invalid_request');

    // 3) multipart with a non-image → 400 invalid_request
    const badForm = new FormData();
    badForm.append('file', new Blob([Buffer.from('plain text')], { type: 'text/plain' }), 'note.txt');
    const bad = await fetch(`${base}/api/ai/ocr`, { method: 'POST', body: badForm });
    assert.equal(bad.status, 400);
    assert.equal(((await bad.json()) as ApiErrorBody).code, 'invalid_request');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await upstream.close();
    if (prevBase === undefined) delete process.env.SILICONFLOW_BASE_URL;
    else process.env.SILICONFLOW_BASE_URL = prevBase;
    if (prevKey === undefined) delete process.env.SILICONFLOW_API_KEY;
    else process.env.SILICONFLOW_API_KEY = prevKey;
  }
});

test('POST /api/ai/ocr route maps upstream 401 to 502 with hint and never leaks the key', async () => {
  const upstream = await startUpstream((_body, res) => {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end('{"message":"Invalid token"}');
  });
  const prevBase = process.env.SILICONFLOW_BASE_URL;
  const prevKey = process.env.SILICONFLOW_API_KEY;
  process.env.SILICONFLOW_BASE_URL = upstream.base_url;
  process.env.SILICONFLOW_API_KEY = 'super-secret-ocr-key';
  const server = http.createServer(createApp({ auth: { rateLimitPerMin: 1000 } }));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const form = new FormData();
    form.append('file', new Blob([PNG_BYTES], { type: 'image/png' }), 'probe.png');
    const res = await fetch(`${base}/api/ai/ocr`, { method: 'POST', body: form });
    assert.equal(res.status, 502);
    const raw = await res.text();
    assert.equal(raw.includes('super-secret-ocr-key'), false);
    const body = JSON.parse(raw) as ApiErrorBody & { details?: { reason?: string; hint?: string } };
    assert.equal(body.code, 'upstream_error');
    assert.equal(body.details?.reason, 'auth_failed');
    assert.match(body.details?.hint ?? '', /SILICONFLOW_API_KEY/);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await upstream.close();
    if (prevBase === undefined) delete process.env.SILICONFLOW_BASE_URL;
    else process.env.SILICONFLOW_BASE_URL = prevBase;
    if (prevKey === undefined) delete process.env.SILICONFLOW_API_KEY;
    else process.env.SILICONFLOW_API_KEY = prevKey;
  }
});
