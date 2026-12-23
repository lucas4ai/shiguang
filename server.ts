import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runAITriage, type TriageAttachmentInput } from './server/ai/triage';
import { readAIEngineConfig } from './server/ai/config';
import {
  describeAIEngines,
  resolveEmbeddingProvider,
  resolveTranscriptionProvider,
} from './server/ai/registry';
import { isAllowedProxyUrl } from './server/ai/net';
import { parseAudioMultipart } from './server/ai/transcription/multipart';
import { streamTranscribeViaOpenAICompatible } from './server/ai/transcription/openai-compatible';
import { AIProviderError } from './server/ai/types';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';
const envPort = Number(process.env.PORT);
const nginxPort = Number(process.env.NGINX_PORT);
const PORT =
  !isProduction && envPort && nginxPort && envPort === nginxPort
    ? Number(process.env.DEFAULT_APP_PORT || 3000)
    : Number(process.env.PORT || 3000);

function sendAIError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof AIProviderError) {
    const status = err.status >= 400 && err.status <= 599 ? err.status : 502;
    res.status(status).json({ error: err.message, provider: err.provider });
    return;
  }
  const message = err instanceof Error ? err.message : fallbackMessage;
  res.status(502).json({ error: message });
}

const app = express();
app.use(express.json({ limit: '15mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  const engines = describeAIEngines();
  res.json({
    ok: true,
    hasBuiltinAI: Boolean(process.env.GEMINI_API_KEY),
    hasCustomAIKey: Boolean(process.env.BYO_AI_API_KEY),
    engines: {
      chat: {
        default_provider: engines.chat.default_provider,
        active_provider: engines.chat.active_provider,
      },
      embedding: {
        default_provider: engines.embedding.default_provider,
        active_provider: engines.embedding.active_provider,
      },
      asr: {
        default_provider: engines.asr.default_provider,
        active_provider: engines.asr.active_provider,
      },
    },
  });
});

/** Provider descriptors for the settings UI (no secrets). */
app.get('/api/ai/providers', (_req: Request, res: Response) => {
  res.json(describeAIEngines());
});

/** ~25 MB covers well over the 30 minute cap of the local ASR model. */
const MAX_TRANSCRIBE_BYTES = 25 * 1024 * 1024;

/**
 * Speech-to-text. Accepts `multipart/form-data` with `file=<audio>` plus the
 * optional OpenAI fields `model` / `language`, and proxies to the configured
 * OpenAI-compatible ASR endpoint (local Qwen3-ASR by default).
 */
app.post(
  '/api/ai/transcribe',
  express.raw({ type: 'multipart/form-data', limit: MAX_TRANSCRIBE_BYTES }),
  async (req: Request, res: Response) => {
    try {
      const contentType = req.headers['content-type'] ?? '';
      const body = Buffer.isBuffer(req.body) ? req.body : null;
      if (!body || !contentType.toLowerCase().startsWith('multipart/form-data')) {
        res.status(400).json({ error: '请以 multipart/form-data 上传音频文件（字段名 file）。' });
        return;
      }

      const form = parseAudioMultipart(body, contentType);
      if (!form || form.data.byteLength === 0) {
        res.status(400).json({ error: '缺少音频数据，请重新录音或上传音频文件。' });
        return;
      }

      const mimeType = (form.mime_type || 'audio/webm').toLowerCase();
      if (!mimeType.startsWith('audio/')) {
        res.status(400).json({ error: '音频格式无效，请重新录音。' });
        return;
      }

      const { provider, source } = resolveTranscriptionProvider({
        model_name: form.fields.model,
        language: form.fields.language,
      });

      const result = await provider.transcribe({
        audio: form.data,
        mime_type: mimeType,
        filename: form.filename,
      });

      res.json({
        text: result.text,
        duration_ms: result.duration_ms,
        provider: result.provider_label,
        provider_id: result.provider_id,
        model: result.model,
        source,
        latency_ms: result.latency_ms,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '未知服务端错误';
      console.error('[api/ai/transcribe] error:', message);
      sendAIError(res, err, `语音转文字失败：${message}`);
    }
  }
);

/**
 * Streaming speech-to-text proxy: forwards the upstream's SSE stream to the
 * browser as `data: {"text":"<cumulative>"}` events, ending with a `done`
 * event and `[DONE]`. Lets the client render partial text while the audio is
 * still being transcribed.
 */
app.post(
  '/api/ai/transcribe/stream',
  express.raw({ type: 'multipart/form-data', limit: MAX_TRANSCRIBE_BYTES }),
  async (req: Request, res: Response) => {
    const contentType = req.headers['content-type'] ?? '';
    const body = Buffer.isBuffer(req.body) ? req.body : null;
    if (!body || !contentType.toLowerCase().startsWith('multipart/form-data')) {
      res.status(400).json({ error: '请以 multipart/form-data 上传音频文件（字段名 file）。' });
      return;
    }
    const form = parseAudioMultipart(body, contentType);
    if (!form || form.data.byteLength === 0) {
      res.status(400).json({ error: '缺少音频数据，请重新录音或上传音频文件。' });
      return;
    }
    const mimeType = (form.mime_type || 'audio/webm').toLowerCase();
    if (!mimeType.startsWith('audio/')) {
      res.status(400).json({ error: '音频格式无效，请重新录音。' });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    try {
      const cfg = readAIEngineConfig().transcription;
      const result = await streamTranscribeViaOpenAICompatible(
        {
          base_url: cfg.base_url,
          api_key: cfg.api_key,
          model: cfg.model,
          label: cfg.label,
          language: cfg.language,
          timeout_ms: cfg.timeout_ms,
        },
        {
          audio: form.data,
          mime_type: mimeType,
          filename: form.filename,
          model: form.fields.model,
          language: form.fields.language,
        },
        {
          onPartial: (cumulativeText: string) => {
            res.write(`data: ${JSON.stringify({ text: cumulativeText })}\n\n`);
          },
        }
      );
      res.write(
        `data: ${JSON.stringify({
          done: true,
          text: result.text,
          duration_ms: result.duration_ms,
          provider: result.provider_label,
          provider_id: result.provider_id,
          model: result.model,
          latency_ms: result.latency_ms,
        })}\n\n`
      );
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err) {
      const message = err instanceof Error ? err.message : '未知服务端错误';
      console.error('[api/ai/transcribe/stream] error:', message);
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.end();
    }
  }
);

app.post('/api/ai/triage', async (req: Request, res: Response) => {
  try {
    const {
      text = '',
      modality = 'text',
      attachments = [],
      settings = {},
      tz_offset_minutes,
      time_zone,
    } = req.body ?? {};

    const cleanText = typeof text === 'string' ? text.trim() : '';
    const safeAttachments: TriageAttachmentInput[] = Array.isArray(attachments) ? attachments : [];
    if (!cleanText && safeAttachments.length === 0) {
      res.status(400).json({ error: '输入内容与附件不能同时为空。' });
      return;
    }

    const promptVersion =
      settings && typeof settings.prompt_version === 'string' && settings.prompt_version
        ? settings.prompt_version
        : 'v1.0';

    const result = await runAITriage({
      text: cleanText,
      modality: typeof modality === 'string' ? modality : 'text',
      attachments: safeAttachments,
      settings,
      tz_offset_minutes: typeof tz_offset_minutes === 'number' ? tz_offset_minutes : undefined,
      time_zone: typeof time_zone === 'string' ? time_zone : undefined,
    });

    res.json({
      provider: result.provider_label,
      provider_id: result.provider_id,
      model_name: result.model_name,
      prompt_version: promptVersion,
      source: result.source,
      latency_ms: result.latency_ms,
      items: result.items,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知服务端错误';
    console.error('[api/ai/triage] error:', message);
    sendAIError(res, err, 'AI 分流失败');
  }
});

const MAX_EMBED_TEXTS = 64;
const MAX_EMBED_CHARS = 8000;

app.post('/api/ai/embed', async (req: Request, res: Response) => {
  try {
    const { texts, text, settings = {}, model, dimension } = req.body ?? {};

    const requested: string[] = Array.isArray(texts)
      ? texts.filter((item: unknown): item is string => typeof item === 'string')
      : typeof text === 'string'
        ? [text]
        : [];
    const cleaned = requested.map((item) => item.trim()).filter(Boolean);

    if (cleaned.length === 0) {
      res.status(400).json({ error: '请提供待向量化的文本（texts 数组或 text 字符串）。' });
      return;
    }
    if (cleaned.length > MAX_EMBED_TEXTS) {
      res.status(400).json({ error: `单次最多向量化 ${MAX_EMBED_TEXTS} 段文本。` });
      return;
    }
    if (cleaned.some((item) => item.length > MAX_EMBED_CHARS)) {
      res.status(400).json({ error: `单段文本不能超过 ${MAX_EMBED_CHARS} 字符。` });
      return;
    }

    if (settings && typeof settings.base_url === 'string' && settings.base_url.trim()) {
      if (!isAllowedProxyUrl(settings.base_url.trim())) {
        res.status(400).json({ error: '向量端点 Base URL 无效（需 http/https）。' });
        return;
      }
    }

    const { provider, source } = resolveEmbeddingProvider(settings);
    const result = await provider.embed({
      texts: cleaned,
      ...(typeof model === 'string' && model.trim() ? { model: model.trim() } : {}),
      ...(Number.isFinite(Number(dimension)) && Number(dimension) > 0
        ? { dimension: Number(dimension) }
        : {}),
    });

    res.json({
      provider: result.provider_label,
      provider_id: result.provider_id,
      model: result.model,
      dimension: result.dimension,
      count: result.vectors.length,
      source,
      latency_ms: result.latency_ms,
      vectors: result.vectors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知服务端错误';
    console.error('[api/ai/embed] error:', message);
    sendAIError(res, err, '向量化失败');
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Shiguang server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
