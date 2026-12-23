import type { AISettings, EmbeddingProviderId, EmbeddingSettings } from './types';

/**
 * Client-side defaults. They mirror the server's env defaults so a fresh
 * browser profile talks to the same engines the deployment was built for.
 */
export const DEFAULT_EMBEDDING_SETTINGS: EmbeddingSettings = {
  enabled: true,
  provider: 'openai_compatible',
  provider_label: 'WeMM Embedding Omni',
  base_url: 'http://localhost:7860/v1',
  model_name: 'wemm-embedding-omni-0.9b',
  dimension: 1024,
};

export const DEFAULT_AI_SETTINGS: AISettings = {
  mode: 'builtin',
  provider_label: '服务端默认路由',
  base_url: 'https://llm-api.fuxinsoft.cn/v1',
  model_name: 'glm-5.x-fx',
  prompt_version: 'v1.0',
  auto_triage_on_capture: true,
  chat_provider: 'openai_compatible',
  embedding: DEFAULT_EMBEDDING_SETTINGS,
};

export const EMBEDDING_PROVIDER_LABELS: Record<string, string> = {
  openai_compatible: 'OpenAI 兼容（WeMM / vLLM / Ollama）',
  google: 'Google Gemini Embedding',
};

export function mergeEmbeddingSettings(
  partial: Partial<EmbeddingSettings> | null | undefined,
  fallback: EmbeddingSettings = DEFAULT_EMBEDDING_SETTINGS
): EmbeddingSettings {
  if (!partial) return { ...fallback };
  return {
    ...fallback,
    ...partial,
    dimension:
      Number.isFinite(partial.dimension) && Number(partial.dimension) >= 0
        ? Number(partial.dimension)
        : fallback.dimension,
  };
}

/** Merge settings persisted by an older build with the current defaults. */
export function mergeAISettings(
  saved: Partial<AISettings> | null | undefined,
  fallback: AISettings = DEFAULT_AI_SETTINGS
): AISettings {
  if (!saved) {
    return { ...fallback, embedding: { ...(fallback.embedding ?? DEFAULT_EMBEDDING_SETTINGS) } };
  }
  return {
    ...fallback,
    ...saved,
    embedding: mergeEmbeddingSettings(saved.embedding, fallback.embedding ?? DEFAULT_EMBEDDING_SETTINGS),
  };
}

/** Embedding provider ids the client can offer today. */
export function listEmbeddingProviders(): EmbeddingProviderId[] {
  return ['openai_compatible', 'google'];
}
