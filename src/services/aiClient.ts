import type { EmbeddingProviderId, EmbeddingSettings } from '@shiguang/core';
import { authFetch } from './authToken';

/**
 * Browser-side client for the server AI gateway.
 *
 * All engines stay server-side: the browser only sends text and reads back
 * vectors or provider metadata, so API keys never enter the bundle.
 */

export interface AIProviderInfo {
  id: string;
  label: string;
  model: string;
  base_url: string;
  configured: boolean;
  supports_vision?: boolean;
  has_api_key?: boolean;
  /** 'gemini_env' = 复用 GEMINI_API_KEY；'loopback' = 本机端点免密钥 */
  key_source?: 'none' | 'server_env' | 'gemini_env' | 'loopback';
  dimension?: number;
}

export interface AIEngineDescription {
  chat: {
    default_provider: string;
    active_provider: string | null;
    fallback_order: string[];
    providers: AIProviderInfo[];
  };
  embedding: {
    default_provider: string;
    active_provider: string | null;
    fallback_order: string[];
    dimension_param: string;
    providers: AIProviderInfo[];
  };
  asr: {
    default_provider: string;
    active_provider: string | null;
    providers: AIProviderInfo[];
  };
  /**
   * Optional image engine (ADR-019). Without it image attachments degrade to
   * `unreadable` instead of failing the capture request.
   */
  vision?: {
    enabled: boolean;
    active_provider: string | null;
    api_style: 'chat' | 'responses' | null;
    providers: AIProviderInfo[];
  };
}

export interface EmbedResponse {
  provider: string;
  provider_id: EmbeddingProviderId;
  model: string;
  dimension: number;
  count: number;
  source: string;
  latency_ms: number;
  vectors: number[][];
}

export async function fetchAIProviders(): Promise<AIEngineDescription> {
  const response = await authFetch('/api/ai/providers');
  if (!response.ok) {
    throw new Error(`读取 AI 引擎状态失败：HTTP ${response.status}`);
  }
  return (await response.json()) as AIEngineDescription;
}

/** ADR-019：视觉通道是否启用（读不到状态时按「未启用」保守处理）。 */
export async function fetchVisionAvailable(): Promise<boolean> {
  try {
    const engines = await fetchAIProviders();
    return engines.vision?.enabled === true && Boolean(engines.vision?.active_provider);
  } catch {
    return false;
  }
}

export async function embedTexts(
  texts: string[],
  settings?: Partial<EmbeddingSettings> | null
): Promise<EmbedResponse> {
  const response = await authFetch('/api/ai/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts, settings: settings ?? undefined }),
  });
  const data = (await response.json().catch(() => null)) as
    | (Partial<EmbedResponse> & { error?: string })
    | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || `向量化失败：HTTP ${response.status}`);
  }
  if (!Array.isArray(data.vectors) || data.vectors.length !== texts.length) {
    throw new Error('向量端点返回的向量数量与输入不匹配。');
  }
  return data as EmbedResponse;
}

export interface TranscribeResponse {
  text: string;
  duration_ms: number | null;
  provider: string;
  provider_id: string;
  model: string;
  source: string;
  latency_ms: number;
}

const AUDIO_EXTENSIONS: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/flac': 'flac',
};

function audioFilename(blob: Blob, provided?: string): string {
  if (provided?.trim()) return provided.trim();
  const mime = (blob.type || '').split(';')[0].trim().toLowerCase();
  return `recording.${AUDIO_EXTENSIONS[mime] ?? 'webm'}`;
}

/**
 * Speech-to-text through the server gateway (local Qwen3-ASR by default).
 * The audio is uploaded as multipart, matching `POST /api/ai/transcribe`.
 */
export async function transcribeAudio(
  audio: Blob,
  options?: { filename?: string; language?: string; model?: string }
): Promise<TranscribeResponse> {
  const form = new FormData();
  form.append('file', audio, audioFilename(audio, options?.filename));
  if (options?.model?.trim()) form.append('model', options.model.trim());
  if (options?.language?.trim()) form.append('language', options.language.trim());

  const response = await authFetch('/api/ai/transcribe', { method: 'POST', body: form });
  const data = (await response.json().catch(() => null)) as
    | (Partial<TranscribeResponse> & { error?: string })
    | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || `语音转文字失败：HTTP ${response.status}`);
  }
  return {
    text: typeof data.text === 'string' ? data.text : '',
    duration_ms: typeof data.duration_ms === 'number' ? data.duration_ms : null,
    provider: data.provider ?? '',
    provider_id: data.provider_id ?? '',
    model: data.model ?? '',
    source: data.source ?? '',
    latency_ms: typeof data.latency_ms === 'number' ? data.latency_ms : 0,
  };
}

/**
 * Streaming speech-to-text: posts the audio to the server's SSE proxy and
 * forwards every cumulative-text event to `onPartial` while the answer is
 * still being produced. Resolves with the final result (same shape as
 * `transcribeAudio`).
 */
export async function streamTranscribeAudio(
  audio: Blob,
  onPartial: (cumulativeText: string) => void,
  options?: { filename?: string; language?: string; model?: string; signal?: AbortSignal }
): Promise<TranscribeResponse> {
  const form = new FormData();
  form.append('file', audio, audioFilename(audio, options?.filename));
  if (options?.model?.trim()) form.append('model', options.model.trim());
  if (options?.language?.trim()) form.append('language', options.language.trim());

  const response = await authFetch('/api/ai/transcribe/stream', {
    method: 'POST',
    body: form,
    signal: options?.signal,
  });
  if (!response.ok || !response.body) {
    const data = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || `语音转写失败：HTTP ${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalText = '';
  let durationMs: number | null = null;
  let provider = '';
  let model = '';
  let streamDone = false;

  const handleEvent = (rawEvent: string): void => {
    const line = rawEvent.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') {
      streamDone = true;
      return;
    }
    let event: {
      text?: unknown;
      done?: unknown;
      error?: unknown;
      duration_ms?: unknown;
      provider?: unknown;
      model?: unknown;
    } | null = null;
    try {
      event = JSON.parse(payload);
    } catch {
      return;
    }
    if (!event) return;
    if (typeof event.error === 'string' && event.error) {
      throw new Error(event.error);
    }
    if (typeof event.text === 'string') {
      finalText = event.text;
      onPartial(finalText);
    }
    if (event.done === true) {
      if (typeof event.duration_ms === 'number') durationMs = event.duration_ms;
      if (typeof event.provider === 'string') provider = event.provider;
      if (typeof event.model === 'string') model = event.model;
      streamDone = true;
    }
  };

  while (!streamDone) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separator = buffer.indexOf('\n\n');
    while (separator >= 0) {
      const event = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      handleEvent(event);
      if (streamDone) break;
      separator = buffer.indexOf('\n\n');
    }
  }

  return {
    text: finalText,
    duration_ms: durationMs,
    provider,
    provider_id: '',
    model,
    source: '',
    latency_ms: 0,
  };
}

/** 0.5s of silence, so the settings page can probe the ASR link without a mic. */
export function createSilenceWav(seconds = 0.5): Blob {
  const sampleRate = 16000;
  const frames = Math.max(1, Math.floor(sampleRate * seconds));
  const buffer = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + frames * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, frames * 2, true);
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Cosine similarity for client-side ranking once vectors are cached locally. */export interface DistillPreferencesResponse {
  provider: string;
  provider_id: string;
  model_name: string;
  source: string;
  latency_ms: number;
  /** 参与提炼的反馈条数（0 = 没有可用反馈，服务端没调模型）。 */
  considered: number;
  /** 模型给出但被服务端清洗丢弃的候选数。 */
  rejected: number;
  preferences: Array<{ kind: string; text: string; evidence_log_ids: string[] }>;
}

/** 提炼失败的统一错误：`code` 来自服务端契约，客户端据此给不同文案。 */
export class PreferenceDistillError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'PreferenceDistillError';
    this.code = code;
  }
}

/**
 * 反馈驱动偏好提炼（ADR-014）：把本地日志里带反馈的记录裁剪后交给服务端
 * 真实模型归纳。失败时抛 `PreferenceDistillError`（客户端提示「提炼失败，
 * 请稍后」），**绝不**在客户端伪造候选。
 */
export async function distillPreferences(
  feedbackLogs: unknown,
  options?: { settings?: unknown; signal?: AbortSignal }
): Promise<DistillPreferencesResponse> {
  let response: Response;
  try {
    response = await authFetch('/api/ai/preferences/distill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback_logs: feedbackLogs, settings: options?.settings ?? undefined }),
      ...(options?.signal ? { signal: options.signal } : {}),
    });
  } catch (err) {
    throw new PreferenceDistillError(
      err instanceof Error ? err.message : '网络错误',
      'network_error'
    );
  }
  const data = (await response.json().catch(() => null)) as
    | (Partial<DistillPreferencesResponse> & { error?: string; code?: string })
    | null;
  if (!response.ok || !data) {
    throw new PreferenceDistillError(
      data?.error || `偏好提炼失败：HTTP ${response.status}`,
      data?.code || 'upstream_error'
    );
  }
  return {
    provider: data.provider ?? '',
    provider_id: data.provider_id ?? '',
    model_name: data.model_name ?? '',
    source: data.source ?? '',
    latency_ms: data.latency_ms ?? 0,
    considered: data.considered ?? 0,
    rejected: data.rejected ?? 0,
    preferences: Array.isArray(data.preferences) ? data.preferences : [],
  };
}

/** Cosine similarity for client-side ranking once vectors are cached locally. */
export function cosineSimilarity(a: number[] | null | undefined, b: number[] | null | undefined): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
