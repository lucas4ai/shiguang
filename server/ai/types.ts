/**
 * Provider-agnostic AI contracts used by the Shiguang server.
 *
 * Chat and embedding engines are both pluggable: a provider module exports a
 * factory that returns one of these interfaces, and `registry.ts` decides which
 * provider a request should use. Adding a new engine (Anthropic, bge, voyage,
 * Ollama embeddings, ...) means adding one file plus one registry branch — no
 * changes to the HTTP routes or to the client.
 */

export type ChatProviderId = 'openai_compatible' | 'gemini';

/** Extension point: unknown ids are reported as unsupported until registered. */
export type EmbeddingProviderId = 'openai_compatible' | 'google' | (string & {});

/** Speech-to-text engines (OpenAI `/v1/audio/transcriptions` contract). */
export type TranscriptionProviderId = 'openai_compatible' | (string & {});

export interface ChatTextPart {
  type: 'text';
  text: string;
}

export interface ChatImagePart {
  type: 'image';
  /** e.g. image/png */
  mime_type: string;
  /** base64 payload without the data-url prefix */
  data: string;
}

export type ChatContentPart = ChatTextPart | ChatImagePart;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatContentPart[];
}

export interface ChatCompletionRequest {
  messages: ChatMessage[];
  system_instruction?: string;
  temperature?: number;
  max_tokens?: number;
  /** Ask for machine readable output (JSON). */
  response_format?: 'text' | 'json_object';
  /** Optional JSON schema hint for providers with native structured output. */
  response_schema?: Record<string, unknown>;
  timeout_ms?: number;
}

export interface ChatCompletionResult {
  text: string;
  provider_id: ChatProviderId;
  provider_label: string;
  model: string;
  latency_ms: number;
}

export interface ChatProvider {
  id: ChatProviderId;
  label: string;
  model: string;
  base_url: string;
  configured: boolean;
  supports_vision: boolean;
  complete(req: ChatCompletionRequest): Promise<ChatCompletionResult>;
}

export interface EmbeddingRequest {
  texts: string[];
  /** Override the provider default model. */
  model?: string;
  /** Override the provider default dimension (0/undefined = provider default). */
  dimension?: number;
  task_type?: string;
}

export interface EmbeddingResult {
  provider_id: EmbeddingProviderId;
  provider_label: string;
  model: string;
  dimension: number;
  vectors: number[][];
  latency_ms: number;
}

export interface EmbeddingProvider {
  id: EmbeddingProviderId;
  label: string;
  model: string;
  base_url: string;
  dimension: number;
  configured: boolean;
  embed(req: EmbeddingRequest): Promise<EmbeddingResult>;
}

export interface TranscriptionRequest {
  /** Decoded audio bytes (no data-url prefix). */
  audio: Uint8Array;
  /** e.g. audio/webm */
  mime_type: string;
  filename: string;
  /** Override the provider default model. */
  model?: string;
  /** Language hint (zh / en …); empty means auto detect. */
  language?: string;
  timeout_ms?: number;
}

export interface TranscriptionResult {
  provider_id: TranscriptionProviderId;
  provider_label: string;
  model: string;
  text: string;
  /** Audio duration reported upstream, when available. */
  duration_ms: number | null;
  latency_ms: number;
}

export interface TranscriptionProvider {
  id: TranscriptionProviderId;
  label: string;
  model: string;
  base_url: string;
  configured: boolean;
  transcribe(req: TranscriptionRequest): Promise<TranscriptionResult>;
}

export class AIProviderError extends Error {
  readonly provider: string;
  readonly status: number;
  readonly detail?: string;

  constructor(provider: string, message: string, status = 502, detail?: string) {
    super(message);
    this.name = 'AIProviderError';
    this.provider = provider;
    this.status = status;
    this.detail = detail;
  }
}
