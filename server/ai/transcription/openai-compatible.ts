/**
 * OpenAI-compatible speech-to-text adapter (`POST /v1/audio/transcriptions`).
 *
 * Works with the local Qwen3-ASR vLLM server (`qwen3-asr-1.7b`), OpenAI Whisper,
 * faster-whisper gateways and other multipart-compatible endpoints.
 */
import {
  AIProviderError,
  type TranscriptionProvider,
  type TranscriptionRequest,
  type TranscriptionResult,
} from '../types';
import { isLocalEndpoint, truncate } from '../net';

export interface OpenAICompatibleTranscriptionConfig {
  base_url: string;
  api_key: string;
  model: string;
  /** Default language hint; empty means auto detect. */
  language?: string;
  label?: string;
  timeout_ms?: number;
}

/** Extensions used only to give the upstream a sensible filename. */
const MIME_EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

function guessFilename(mimeType: string, provided: string): string {
  if (provided.trim()) return provided.trim();
  const base = mimeType.split(';')[0].trim().toLowerCase();
  return `audio.${MIME_EXTENSIONS[base] ?? 'webm'}`;
}

interface RawTranscriptionPayload {
  text?: unknown;
  duration?: unknown;
  usage?: { type?: unknown; seconds?: unknown };
  error?: { message?: unknown } | string;
}

function readDurationMs(payload: RawTranscriptionPayload | null): number | null {
  if (!payload) return null;
  const usageSeconds = Number(payload.usage?.seconds);
  if (Number.isFinite(usageSeconds) && usageSeconds > 0) return Math.round(usageSeconds * 1000);
  const duration = Number(payload.duration);
  if (Number.isFinite(duration) && duration > 0) return Math.round(duration * 1000);
  return null;
}

export function createOpenAICompatibleTranscriptionProvider(
  cfg: OpenAICompatibleTranscriptionConfig
): TranscriptionProvider {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, '');
  const defaultModel = cfg.model.trim();
  const defaultLanguage = (cfg.language ?? '').trim();
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 180_000;
  const label = cfg.label?.trim() || 'OpenAI 兼容语音端点';

  return {
    id: 'openai_compatible',
    label,
    model: defaultModel,
    base_url: baseUrl,
    configured: Boolean(baseUrl && defaultModel && (cfg.api_key || isLocalEndpoint(baseUrl))),
    async transcribe(req: TranscriptionRequest): Promise<TranscriptionResult> {
      if (!baseUrl) {
        throw new AIProviderError('openai_compatible', '语音端点缺少 Base URL。', 400);
      }
      const model = (req.model ?? defaultModel).trim();
      if (!model) {
        throw new AIProviderError('openai_compatible', '语音端点缺少模型名称。', 400);
      }
      if (!req.audio || req.audio.byteLength === 0) {
        throw new AIProviderError('openai_compatible', '音频内容为空。', 400);
      }

      const started = Date.now();
      const headers: Record<string, string> = {};
      if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;

      const form = new FormData();
      const filename = guessFilename(req.mime_type, req.filename);
      // Copy into a fresh ArrayBuffer-backed view so the Blob constructor typing holds.
      const bytes = new Uint8Array(req.audio.byteLength);
      bytes.set(req.audio);
      form.append('file', new Blob([bytes], { type: req.mime_type || 'audio/webm' }), filename);
      form.append('model', model);
      form.append('response_format', 'json');
      const language = (req.language ?? defaultLanguage).trim();
      if (language) form.append('language', language);

      let upstream: Response;
      try {
        upstream = await fetch(`${baseUrl}/audio/transcriptions`, {
          method: 'POST',
          headers,
          body: form,
          signal: AbortSignal.timeout(req.timeout_ms ?? timeoutMs),
        });
      } catch (err) {
        const reason = err instanceof Error ? err.message : '网络错误';
        throw new AIProviderError('openai_compatible', `无法连接语音端点 ${baseUrl}：${truncate(reason, 200)}`, 502);
      }

      if (!upstream.ok) {
        const errorBody = truncate(await upstream.text().catch(() => ''), 400);
        throw new AIProviderError(
          'openai_compatible',
          `语音端点返回 HTTP ${upstream.status}${errorBody ? `：${errorBody}` : ''}`,
          upstream.status >= 500 ? 502 : upstream.status
        );
      }

      const payload = (await upstream.json().catch(() => null)) as RawTranscriptionPayload | null;
      const text = typeof payload?.text === 'string' ? payload.text.trim() : '';
      if (!payload) {
        throw new AIProviderError('openai_compatible', '语音端点未返回 JSON 结果。', 502);
      }

      return {
        provider_id: 'openai_compatible',
        provider_label: label,
        model,
        text,
        duration_ms: readDurationMs(payload),
        latency_ms: Date.now() - started,
      };
    },
  };
}

export interface StreamTranscribeOptions {
  /** Called with the cumulative text every time it grows. */
  onPartial: (cumulativeText: string) => void;
  signal?: AbortSignal;
}

/**
 * Streaming variant of `transcribe`: asks the upstream for `stream=true` SSE
 * chunks (`choices[].delta.text`, incremental fragments) and forwards the
 * cumulative text through `onPartial` as it arrives. Gateways that ignore
 * `stream` degrade gracefully: the one-shot JSON body is reported as a full
 * text through a single `onPartial` call.
 */
/**
 * Qwen3-ASR streams protocol scaffolding before the transcript:
 * `language None`, task tags, then `<asr_text>actual words</asr_text>`. This
 * returns '' while still inside the preamble, and only the wrapped payload
 * once the wrapper opens — the client never sees the scaffolding.
 */
function stripAsrWrapper(raw: string): string {
  const open = raw.indexOf('<asr_text>');
  if (open < 0) return '';
  const close = raw.lastIndexOf('</asr_text>');
  return close > open ? raw.slice(open + 10, close) : raw.slice(open + 10);
}

export async function streamTranscribeViaOpenAICompatible(
  cfg: OpenAICompatibleTranscriptionConfig,
  req: TranscriptionRequest,
  options: StreamTranscribeOptions
): Promise<TranscriptionResult> {
  const baseUrl = cfg.base_url.trim().replace(/\/+$/, '');
  const label = cfg.label?.trim() || 'OpenAI 兼容语音端点';
  const timeoutMs = cfg.timeout_ms && cfg.timeout_ms > 0 ? cfg.timeout_ms : 180_000;
  if (!baseUrl) {
    throw new AIProviderError('openai_compatible', '语音端点缺少 Base URL。', 400);
  }
  const model = (req.model ?? cfg.model).trim();
  if (!model) {
    throw new AIProviderError('openai_compatible', '语音端点缺少模型名称。', 400);
  }
  if (!req.audio || req.audio.byteLength === 0) {
    throw new AIProviderError('openai_compatible', '音频内容为空。', 400);
  }

  const started = Date.now();
  const headers: Record<string, string> = {};
  if (cfg.api_key) headers.Authorization = `Bearer ${cfg.api_key}`;

  const form = new FormData();
  const filename = guessFilename(req.mime_type, req.filename);
  const bytes = new Uint8Array(req.audio.byteLength);
  bytes.set(req.audio);
  form.append('file', new Blob([bytes], { type: req.mime_type || 'audio/webm' }), filename);
  form.append('model', model);
  form.append('response_format', 'json');
  const language = (req.language ?? (cfg.language ?? '')).trim();
  if (language) form.append('language', language);
  form.append('stream', 'true');
  form.append('stream_include_usage', 'true');

  let upstream: Response;
  try {
    upstream = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers,
      body: form,
      signal: options.signal ?? AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : '网络错误';
    throw new AIProviderError(
      'openai_compatible',
      `无法连接语音端点 ${baseUrl}：${truncate(reason, 200)}`,
      502
    );
  }

  if (!upstream.ok) {
    const errorBody = truncate(await upstream.text().catch(() => ''), 400);
    throw new AIProviderError(
      'openai_compatible',
      `语音端点返回 HTTP ${upstream.status}${errorBody ? `：${errorBody}` : ''}`,
      upstream.status >= 500 ? 502 : upstream.status
    );
  }

  const contentType = (upstream.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    // Gateway ignored stream=true — degrade to the one-shot JSON answer.
    const payload = (await upstream.json().catch(() => null)) as RawTranscriptionPayload | null;
    if (!payload) {
      throw new AIProviderError('openai_compatible', '语音端点未返回 JSON 结果。', 502);
    }
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (text) options.onPartial(text);
    return {
      provider_id: 'openai_compatible',
      provider_label: label,
      model,
      text,
      duration_ms: readDurationMs(payload),
      latency_ms: Date.now() - started,
    };
  }

  // SSE pass-through: accumulate `choices[].delta.text` fragments.
  const reader = upstream.body?.getReader();
  if (!reader) {
    throw new AIProviderError('openai_compatible', '语音端点流式响应为空。', 502);
  }
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let durationMs: number | null = null;
  let streamDone = false;

  const handleLine = (rawLine: string): void => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') {
      streamDone = true;
      return;
    }
    let chunk: {
      choices?: Array<{ delta?: { text?: unknown; content?: unknown }; finish_reason?: unknown }>;
      usage?: { seconds?: unknown } | null;
    } | null = null;
    try {
      chunk = JSON.parse(payload);
    } catch {
      return;
    }
    const delta = chunk?.choices?.[0]?.delta;
    const deltaText =
      typeof delta?.text === 'string' && delta.text
        ? delta.text
        : typeof delta?.content === 'string'
          ? delta.content
          : '';
    if (deltaText) {
      text += deltaText;
      const visible = stripAsrWrapper(text);
      if (visible) options.onPartial(visible);
    }
    const usageSeconds = Number(chunk?.usage?.seconds);
    if (Number.isFinite(usageSeconds) && usageSeconds > 0) {
      durationMs = Math.round(usageSeconds * 1000);
    }
    if (chunk?.choices?.[0]?.finish_reason) {
      streamDone = true;
    }
  };

  while (!streamDone) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineAt = buffer.indexOf('\n');
    while (newlineAt >= 0) {
      const line = buffer.slice(0, newlineAt);
      buffer = buffer.slice(newlineAt + 1);
      handleLine(line);
      if (streamDone) break;
      newlineAt = buffer.indexOf('\n');
    }
  }

  return {
    provider_id: 'openai_compatible',
    provider_label: label,
    model,
    text: stripAsrWrapper(text).trim(),
    duration_ms: durationMs,
    latency_ms: Date.now() - started,
  };
}
