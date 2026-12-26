import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from './app';
import {
  UNREADABLE_IMAGE_NOTE,
  isVisionRejection,
  imageAttachments,
  sanitizeTriageAttachments,
} from './triage';
import { extractResponsesText } from './chat/openai-responses';
import { readAIEngineConfig } from './config';
import { describeAIEngines, resolveVisionProvider } from './registry';

/**
 * ADR-019 视觉通道契约测试。
 *
 * 这里**不 mock 模型输出**：所有上游都是本地假 HTTP 服务（真实网络行为），
 * 用来复现两类真实情况——
 * 1. 纯文本上游收到 image content 时回 400
 *    `messages.content.type only support the value in ['text']`（fuxinsoft
 *    `/chat/completions` 的真实文案，docs/adr/019 有记录）；
 * 2. 支持视觉的上游按 `/v1/responses` 契约返回 `output[].output_text`。
 *
 * 断言的是**降级行为**（200 + unreadable + 文本 triage），不是模型内容。
 */

// 1x1 PNG（真实可解码的图片字节，不是编造的模型输出）。
const PINK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8D4HwAFhAJ/wlseKgAAAABJRU5ErkJggg==';
const PINK_DATA_URL = `data:image/png;base64,${PINK_PNG_BASE64}`;

interface Upstream {
  base_url: string;
  close: () => Promise<void>;
  /** 每个请求的 body（JSON 解析后），用于断言「图片到底有没有被送上去」。 */
  requests: Array<Record<string, unknown>>;
}

function startUpstream(
  handler: (body: Record<string, unknown>, res: http.ServerResponse) => void
): Promise<Upstream> {
  const requests: Array<Record<string, unknown>> = [];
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
      handler(body, res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr !== 'object') throw new Error('upstream did not bind');
      resolve({
        base_url: `http://127.0.0.1:${addr.port}/v1`,
        requests,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

/** 纯文本上游：任何 image content 都 400（fuxinsoft 的真实文案）。 */
function textOnlyUpstream(): Promise<Upstream> {
  return startUpstream((body, res) => {
    const messages = JSON.stringify(body.messages ?? body.input ?? []);
    if (/"image_url"|"input_image"/.test(messages)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            message: "litellm.BadRequestError: Custom_openaiException - messages.content.type only support the value in ['text']",
          },
        })
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                items: [],
                answer: '文本已按纯文本通道处理（图片当前不可读）。',
              }),
            },
          },
        ],
      })
    );
  });
}

/** 视觉上游：按 /v1/responses 契约回 output_text（真实结构，内容固定可断言）。 */
function visionUpstream(answer = '{"items":[],"answer":"图片是一张粉色小图。"}'): Promise<Upstream> {
  return startUpstream((_body, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'resp_local_fake',
        model: 'fake-vision-model',
        status: 'completed',
        output: [
          {
            type: 'reasoning',
            content: [{ type: 'output_text', text: 'reasoning chain that must be ignored' }],
          },
          {
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: answer }],
          },
        ],
      })
    );
  });
}

const VISION_ENV_KEYS = [
  'AI_VISION_PROVIDER',
  'AI_VISION_BASE_URL',
  'AI_VISION_API_KEY',
  'AI_VISION_MODEL',
  'AI_VISION_API_STYLE',
  'AI_VISION_TIMEOUT_MS',
  'AI_CHAT_BASE_URL',
  'AI_CHAT_API_KEY',
  'AI_CHAT_MODEL',
  'AI_CHAT_VISION',
] as const;

function setEnv(values: Partial<Record<(typeof VISION_ENV_KEYS)[number], string>>): () => void {
  const previous = new Map<string, string | undefined>();
  for (const key of VISION_ENV_KEYS) previous.set(key, process.env[key]);
  for (const key of VISION_ENV_KEYS) {
    const value = values[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const key of VISION_ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

let server: http.Server;
let base: string;

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  base = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function postTriage(body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(`${base}/api/ai/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, data };
}

function imageAttachment(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    blob_id: 'blob_pink_png',
    mime_type: 'image/png',
    filename: '粉色小图.png',
    data_url: PINK_DATA_URL,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 纯函数契约
// ---------------------------------------------------------------------------

test('isVisionRejection recognises the documented text-only 400 and hides unrelated 5xx', () => {
  // 真实网关文案（fuxinsoft / LiteLLM）。
  assert.equal(
    isVisionRejection({
      status: 400,
      message:
        "AI 端点返回 HTTP 400：litellm.BadRequestError - messages.content.type only support the value in ['text']",
    }),
    true
  );
  assert.equal(isVisionRejection({ status: 400, message: 'Unsupported content part' }), true);
  // 4xx 但没有视觉线索 → 不当成视觉拒绝（应原样上抛）。
  assert.equal(isVisionRejection({ status: 400, message: 'model not found' }), false);
  // 5xx 超时 → 不是「模型不支持图片」。
  assert.equal(isVisionRejection({ status: 504, name: 'TimeoutError', message: 'timeout' }), false);
  assert.equal(isVisionRejection(new Error('随便的错误')), false);
  assert.equal(isVisionRejection(undefined), false);
});

test('imageAttachments / sanitizeTriageAttachments keep only forwardable images', () => {
  const cleaned = sanitizeTriageAttachments([
    imageAttachment(),
    { blob_id: 'blob_pdf', mime_type: 'application/pdf', filename: 'a.pdf', data_url: 'data:application/pdf;base64,AA==' },
    { blob_id: 'blob_meta_only', mime_type: 'image/jpeg', filename: 'b.jpg' },
    'not-an-object',
  ]);
  const images = imageAttachments(cleaned);
  // 只有带 data_url 的 image/* 才算可送上游的图片（metadata-only 的 jpg 不算）。
  assert.deepEqual(
    images.map((att) => att.blob_id),
    ['blob_pink_png']
  );
});

test('extractResponsesText reads output_text of message items and drops reasoning', () => {
  assert.equal(
    extractResponsesText({
      output: [
        { type: 'reasoning', content: [{ type: 'output_text', text: 'ignore me' }] },
        { type: 'message', content: [{ type: 'output_text', text: '{"items":[]}' }] },
      ],
    }),
    '{"items":[]}'
  );
  assert.equal(extractResponsesText({ output: [] }), '');
});

// ---------------------------------------------------------------------------
// 配置 / 能力描述
// ---------------------------------------------------------------------------

test('AI_VISION_* is opt-in: empty env keeps vision disabled', () => {
  const restore = setEnv({});
  try {
    const config = readAIEngineConfig();
    assert.equal(config.vision.enabled, false);
    assert.equal(config.vision.provider, '');
    assert.equal(resolveVisionProvider(config), null);
    const engines = describeAIEngines(config);
    assert.equal(engines.vision.enabled, false);
    assert.equal(engines.vision.active_provider, null);
    assert.deepEqual(engines.vision.providers, []);
  } finally {
    restore();
  }
});

test('vision engine resolves from AI_VISION_* and never exposes the key in descriptors', () => {
  const restore = setEnv({
    AI_VISION_PROVIDER: 'openai_compatible',
    AI_VISION_BASE_URL: 'https://vision.example.test/v1',
    AI_VISION_API_KEY: 'sk-vision-secret',
    AI_VISION_MODEL: 'glm-5.x',
    AI_VISION_API_STYLE: 'responses',
    AI_VISION_TIMEOUT_MS: '9000',
  });
  try {
    const config = readAIEngineConfig();
    assert.equal(config.vision.enabled, true);
    assert.equal(config.vision.api_style, 'responses');
    assert.equal(config.vision.timeout_ms, 9000);
    const resolved = resolveVisionProvider(config);
    assert.ok(resolved);
    assert.equal(resolved!.provider.supports_vision, true);
    assert.equal(resolved!.provider.model, 'glm-5.x');

    const engines = describeAIEngines(config);
    assert.equal(engines.vision.enabled, true);
    assert.equal(engines.vision.active_provider, 'openai_compatible');
    assert.equal(engines.vision.api_style, 'responses');
    const serialized = JSON.stringify(engines);
    assert.equal(serialized.includes('sk-vision-secret'), false);
    assert.equal(engines.vision.providers[0]!.has_api_key, true);
  } finally {
    restore();
  }
});

test('/api/ai/providers and /api/health report vision availability without secrets', async () => {
  const upstream = await visionUpstream();
  const restore = setEnv({
    AI_VISION_PROVIDER: 'openai_compatible',
    AI_VISION_BASE_URL: upstream.base_url,
    AI_VISION_API_KEY: 'sk-vision-secret',
    AI_VISION_MODEL: 'fake-vision-model',
    AI_VISION_API_STYLE: 'responses',
  });
  try {
    const providers = await fetch(`${base}/api/ai/providers`);
    assert.equal(providers.status, 200);
    const body = (await providers.json()) as Record<string, unknown>;
    const vision = body.vision as { enabled: boolean; active_provider: string | null };
    assert.equal(vision.enabled, true);
    assert.equal(vision.active_provider, 'openai_compatible');
    assert.equal(JSON.stringify(body).includes('sk-vision-secret'), false);

    const health = await fetch(`${base}/api/health`);
    const healthBody = (await health.json()) as {
      engines: { vision: { enabled: boolean; active_provider: string | null } };
    };
    assert.equal(healthBody.engines.vision.enabled, true);
    assert.equal(healthBody.engines.vision.active_provider, 'openai_compatible');
  } finally {
    restore();
    await upstream.close();
  }
});

// ---------------------------------------------------------------------------
// 方案 C：优雅降级（HTTP 200 + unreadable，绝不 400/500）
// ---------------------------------------------------------------------------

test('vision not configured + image → 200 with unreadable, main chat still runs', async () => {
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
    // 部署方已经在 env 里声明主引擎不支持视觉，且没配视觉通道。
    AI_CHAT_VISION: 'false',
  });
  try {
    const { status, data } = await postTriage({
      text: '看看这张图，记成一条笔记',
      modality: 'image',
      attachments: [imageAttachment()],
    });
    assert.equal(status, 200, `降级路径必须 200，实际 ${status}：${JSON.stringify(data)}`);
    assert.equal(data.code, undefined);
    const unreadable = data.unreadable as string[];
    assert.ok(Array.isArray(unreadable) && unreadable.length > 0);
    assert.match(unreadable.join('\n'), /图片不可读/);
    const vision = data.vision as { used: boolean; degraded: boolean; reason: string };
    assert.equal(vision.used, false);
    assert.equal(vision.degraded, true);
    assert.match(vision.reason, /未配置/);
    // 主 chat 只收到文本：图片没有被送到纯文本上游。
    assert.equal(JSON.stringify(chat.requests).includes('image_url'), false);
  } finally {
    restore();
    await chat.close();
  }
});

test('main chat claims vision but upstream 400s on image → retried as text, 200 + unreadable', async () => {
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
    // 关键：部署方误以为网关支持视觉（AI_CHAT_VISION=true 是默认）。
    AI_CHAT_VISION: 'true',
  });
  try {
    const { status, data } = await postTriage({
      text: '这张截图里写了什么？',
      modality: 'image',
      attachments: [imageAttachment()],
    });
    assert.equal(status, 200, `上游拒绝图片时必须降级而不是 400，实际 ${status}`);
    const unreadable = (data.unreadable as string[]) ?? [];
    assert.match(unreadable.join('\n'), /图片不可读/);
    const vision = data.vision as { degraded: boolean; reason: string };
    assert.equal(vision.degraded, true);
    assert.match(vision.reason, /拒绝图片/);
    // 重试请求没有图片 part（纯文本重跑）。
    assert.equal(chat.requests.length, 2);
    assert.equal(JSON.stringify(chat.requests[1]).includes('image_url'), false);
  } finally {
    restore();
    await chat.close();
  }
});

test('image-only input still answers 200 (never 400) when vision is unavailable', async () => {
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
  });
  try {
    const { status, data } = await postTriage({
      text: '',
      modality: 'image',
      attachments: [imageAttachment()],
    });
    assert.equal(status, 200);
    const answer = data.answer as { text?: string } | string | undefined;
    const answerText = typeof answer === 'string' ? answer : answer?.text ?? '';
    // 模型给了答案就尊重模型；模型没给（items 为空且无 answer）时必须回一句
    // 「图片不可读」，而不是空回复或 400。两个分支都不得是错误契约。
    assert.equal(typeof answerText, 'string');
    assert.equal(data.code, undefined);
    const unreadable = (data.unreadable as string[]) ?? [];
    assert.match(unreadable.join('\n'), /图片不可读/);
    assert.equal(data.items instanceof Array, true);
  } finally {
    restore();
    await chat.close();
  }
});

test('empty text and empty attachments still 400 invalid_request (unchanged contract)', async () => {
  const { status, data } = await postTriage({ text: '', attachments: [] });
  assert.equal(status, 400);
  assert.equal(data.code, 'invalid_request');
});

// ---------------------------------------------------------------------------
// 视觉通道接通（/v1/responses）
// ---------------------------------------------------------------------------

test('configured vision engine serves the image through /v1/responses, chat stays text-only', async () => {
  const vision = await visionUpstream('{"items":[],"answer":"图片是一张粉色小图。"}');
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
    AI_VISION_PROVIDER: 'openai_compatible',
    AI_VISION_BASE_URL: vision.base_url,
    AI_VISION_API_KEY: 'sk-vision-test',
    AI_VISION_MODEL: 'fake-vision-model',
    AI_VISION_API_STYLE: 'responses',
  });
  try {
    const { status, data } = await postTriage({
      text: '这张图是什么颜色？',
      modality: 'image',
      attachments: [imageAttachment()],
    });
    assert.equal(status, 200, `视觉路径必须 200，实际 ${status}：${JSON.stringify(data)}`);
    assert.equal(data.model_name, 'fake-vision-model');
    assert.equal(data.unreadable, undefined);
    const visionInfo = data.vision as { used: boolean; degraded: boolean };
    assert.equal(visionInfo.used, true);
    assert.equal(visionInfo.degraded, false);
    assert.deepEqual(data.answer, { text: '图片是一张粉色小图。' });
    // 图片只发给视觉通道：主 chat 一次请求都没发。
    assert.equal(chat.requests.length, 0);
    assert.equal(vision.requests.length, 1);
    const sent = JSON.stringify(vision.requests[0]);
    assert.match(sent, /input_image/);
    assert.match(sent, /data:image\/png;base64,/);
    // responses 风格：JSON 输出要求走 text.format，而不是 response_format。
    assert.deepEqual((vision.requests[0] as { text?: unknown }).text, {
      format: { type: 'json_object' },
    });
  } finally {
    restore();
    await vision.close();
    await chat.close();
  }
});

test('vision upstream failure falls back to the main chat engine with a documented reason', async () => {
  const failing = await startUpstream((_body, res) => {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'vision upstream unavailable' } }));
  });
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
    AI_VISION_PROVIDER: 'openai_compatible',
    AI_VISION_BASE_URL: failing.base_url,
    AI_VISION_API_KEY: 'sk-vision-test',
    AI_VISION_MODEL: 'fake-vision-model',
    AI_VISION_API_STYLE: 'responses',
  });
  try {
    const { status, data } = await postTriage({
      text: '这张图里有什么？',
      modality: 'image',
      attachments: [imageAttachment()],
    });
    assert.equal(status, 200, `视觉失败必须回退主 chat（200），实际 ${status}`);
    const vision = data.vision as { used: boolean; degraded: boolean; reason: string };
    assert.equal(vision.used, false);
    assert.equal(vision.degraded, true);
    assert.match(vision.reason, /视觉通道调用失败/);
    const unreadable = (data.unreadable as string[]) ?? [];
    assert.match(unreadable.join('\n'), /图片不可读/);
    // 回退后由主 chat 完成：它只收到文本。
    assert.equal(chat.requests.length, 1);
    assert.equal(JSON.stringify(chat.requests[0]).includes('image_url'), false);
    // 模型标签如实反映真正作答的引擎。
    assert.equal(data.model_name, 'text-only-model');
  } finally {
    restore();
    await failing.close();
    await chat.close();
  }
});

test('text-only captures never touch the vision engine', async () => {
  const vision = await visionUpstream();
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
    AI_VISION_PROVIDER: 'openai_compatible',
    AI_VISION_BASE_URL: vision.base_url,
    AI_VISION_API_KEY: 'sk-vision-test',
    AI_VISION_MODEL: 'fake-vision-model',
    AI_VISION_API_STYLE: 'responses',
  });
  try {
    const { status, data } = await postTriage({ text: '明天下午三点和张博士开会', modality: 'text' });
    assert.equal(status, 200);
    assert.equal(vision.requests.length, 0);
    assert.equal(chat.requests.length, 1);
    assert.equal(data.vision, undefined);
    assert.equal(data.unreadable, undefined);
  } finally {
    restore();
    await vision.close();
    await chat.close();
  }
});

// ---------------------------------------------------------------------------
// agent：有图片也不 5xx，记 corrections
// ---------------------------------------------------------------------------

test('POST /api/ai/agent reports images as corrections instead of failing', async () => {
  const chat = await textOnlyUpstream();
  const restore = setEnv({
    AI_CHAT_BASE_URL: chat.base_url,
    AI_CHAT_API_KEY: 'sk-chat-test',
    AI_CHAT_MODEL: 'text-only-model',
  });
  try {
    const response = await fetch(`${base}/api/ai/agent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: '顺便把这张图整理成笔记',
        attachments: [imageAttachment()],
      }),
    });
    const data = (await response.json()) as { corrections?: string[]; steps?: unknown[] };
    assert.equal(response.status, 200);
    const corrections = data.corrections ?? [];
    assert.ok(corrections.length > 0, '应有图片不可读的 correction');
    assert.match(corrections.join('\n'), new RegExp(UNREADABLE_IMAGE_NOTE));
    assert.equal(JSON.stringify(chat.requests).includes('image_url'), false);
  } finally {
    restore();
    await chat.close();
  }
});
