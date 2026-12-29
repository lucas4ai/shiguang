/**
 * Server-side AI engine configuration.
 *
 * Everything is env driven so a deployment can swap engines without code
 * changes. Secrets never leave the server: the browser only receives provider
 * descriptors, never API keys.
 *
 * GEMINI_* values are read-only here: switching engines must never require
 * editing them, because the AI Studio deployment injects/owns those names.
 * Extra engines use their own AI_* variables (or the BYO_* aliases).
 */
import type { ChatProviderId, EmbeddingProviderId } from './types';
import { isAllowedProxyUrl, isLocalEndpoint, normalizeBaseUrl } from './net';

/** One endpoint/model entry in the server-side chat candidate pool (R11). */
export interface ChatCandidateConfig {
  /** Stable key `base_url::model` for cooldown bookkeeping and dedupe. */
  key: string;
  base_url: string;
  api_key: string;
  model: string;
  label: string;
  supports_vision: boolean;
  timeout_ms: number;
  configured: boolean;
}

interface OpenAICompatibleChatConfig {
  base_url: string;
  api_key: string;
  model: string;
  label: string;
  supports_vision: boolean;
  timeout_ms: number;
}

interface GeminiChatConfig {
  api_key: string;
  model: string;
  timeout_ms: number;
}

/** Wire protocol of a vision endpoint: `/chat/completions` or `/responses` (ADR-019). */
export type VisionApiStyle = 'chat' | 'responses';

/**
 * Optional second chat engine that is only used for image inputs (ADR-019).
 * Empty provider = disabled: the request keeps the main chat engine and takes
 * the graceful-degradation path (images become `unreadable`).
 */
export interface VisionEngineConfig {
  provider: 'openai_compatible' | '';
  base_url: string;
  api_key: string;
  model: string;
  label: string;
  api_style: VisionApiStyle;
  timeout_ms: number;
  /** Explicit provider + endpoint + model (a keyless loopback endpoint counts). */
  enabled: boolean;
}

interface OpenAICompatibleEmbeddingConfig {
  base_url: string;
  api_key: string;
  model: string;
  label: string;
  dimension: number;
  /** `dimension` (WeMM / vLLM), `dimensions` (OpenAI) or `off`. */
  dimension_param: 'dimension' | 'dimensions' | 'off';
  timeout_ms: number;
}

interface GoogleEmbeddingConfig {
  api_key: string;
  model: string;
  dimension: number;
  task_type: string;
  timeout_ms: number;
}

interface OpenAICompatibleTranscriptionConfig {
  base_url: string;
  api_key: string;
  model: string;
  label: string;
  /** Default language hint (zh / en …); empty means auto detect. */
  language: string;
  timeout_ms: number;
}

/**
 * SiliconFlow OCR (PaddleOCR-VL) — OpenAI-compatible `/chat/completions` with an
 * `image_url` data URL. Reads the shared SiliconFlow key/base URL so OCR and
 * the semantic embedding index share one credential (`SILICONFLOW_API_KEY`).
 */
export interface OcrEngineConfig {
  base_url: string;
  api_key: string;
  model: string;
  label: string;
  /** Raw image byte cap before base64 upload (SILICONFLOW_OCR_MAX_BYTES). */
  max_bytes: number;
  /** Extracted text cap returned to the browser (SILICONFLOW_OCR_MAX_CHARS). */
  max_chars: number;
  timeout_ms: number;
  /** Explicit base URL + model + key (or a keyless loopback endpoint). */
  enabled: boolean;
}

/**
 * Semantic (hybrid) search embedding engines (owner requirements 8 + follow-up):
 * the provider is switchable between the existing local `AI_EMBEDDING_*`
 * service (WeMM, preferred when configured) and SiliconFlow `BAAI/bge-m3`.
 * `AI_SEMANTIC_EMBEDDING_PROVIDER=auto|local|siliconflow` selects the primary;
 * the other configured provider stays as the query-time fallback
 * (local 失败 → siliconflow → 关键词).
 */
export type SemanticEmbeddingProviderId = 'local' | 'siliconflow';
export type SemanticEmbeddingProviderChoice = 'auto' | SemanticEmbeddingProviderId;

export interface SemanticProviderConfig {
  id: SemanticEmbeddingProviderId;
  label: string;
  base_url: string;
  api_key: string;
  model: string;
  /** Expected vector dimension; 0 = accept whatever the endpoint returns. */
  dimension: number;
  /** Dimension field name accepted by the endpoint (`dimension` / `dimensions` / off). */
  dimension_param: 'dimension' | 'dimensions' | 'off';
  timeout_ms: number;
  /** Documents per embedding request while backfilling. */
  batch_size: number;
  /**
   * Cosine floor calibrated for THIS model's score distribution (the two models
   * have different noise floors — see docs/adr/003-retrieval.md §6.6).
   */
  min_similarity: number;
  configured: boolean;
}

export interface SemanticSearchConfig {
  /** Configured choice (`AI_SEMANTIC_EMBEDDING_PROVIDER`, default `auto`). */
  provider: SemanticEmbeddingProviderChoice;
  /** Vector recall top-K fused with the lexical channel via RRF. */
  top_k: number;
  /** Per-document embedding text cap (see `buildEmbeddingText`). */
  max_chars: number;
  local: SemanticProviderConfig;
  siliconflow: SemanticProviderConfig;
  /** True when at least one provider is configured. */
  enabled: boolean;
}

export interface ChatEngineConfig {
  provider: ChatProviderId;
  openai: OpenAICompatibleChatConfig;
  gemini: GeminiChatConfig;
  /** Extra key used only when a client points at a *different* authenticated gateway. */
  byo_api_key: string;
  /** Ordered multi-model candidate pool (env-driven; empty = legacy single-engine path). */
  candidates: ChatCandidateConfig[];
  /** Short cooldown after a candidate fails with 429 / 5xx / timeout. */
  candidate_cooldown_ms: number;
}

export interface EmbeddingEngineConfig {
  provider: EmbeddingProviderId;
  openai: OpenAICompatibleEmbeddingConfig;
  google: GoogleEmbeddingConfig;
  byo_api_key: string;
}

export interface AIEngineConfig {
  chat: ChatEngineConfig;
  /** Optional vision-only engine (ADR-019); `enabled: false` by default. */
  vision: VisionEngineConfig;
  embedding: EmbeddingEngineConfig;
  transcription: OpenAICompatibleTranscriptionConfig;
  ocr: OcrEngineConfig;
  semantic: SemanticSearchConfig;
}

const DEFAULTS = {
  chat_base_url: 'https://llm-api.fuxinsoft.cn/v1',
  chat_model: 'glm-5.x-fx',
  chat_timeout_ms: 120_000,
  gemini_chat_model: 'gemini-3.5-flash-lite',
  embedding_base_url: 'http://localhost:7860/v1',
  embedding_model: 'wemm-embedding-omni-0.9b',
  embedding_dimension: 1024,
  embedding_timeout_ms: 120_000,
  gemini_embedding_model: 'gemini-embedding-2',
  gemini_embedding_dimension: 3072,
  gemini_embedding_task_type: 'RETRIEVAL_DOCUMENT',
  transcription_base_url: 'http://localhost:8000/v1',
  transcription_model: 'qwen3-asr-1.7b',
  transcription_timeout_ms: 180_000,
  siliconflow_base_url: 'https://api.siliconflow.cn/v1',
  ocr_model: 'PaddlePaddle/PaddleOCR-VL-1.5',
  ocr_label: 'SiliconFlow · PaddleOCR-VL',
  ocr_max_bytes: 10 * 1024 * 1024,
  ocr_max_chars: 100_000,
  // PaddleOCR-VL cold start can take ~30s on SiliconFlow; 90s leaves headroom.
  ocr_timeout_ms: 90_000,
  semantic_embedding_model: 'BAAI/bge-m3',
  semantic_embedding_label: 'SiliconFlow · BAAI/bge-m3',
  semantic_timeout_ms: 15_000,
  semantic_top_k: 30,
  // Calibrated on real Chinese queries (docs/adr/003-retrieval.md §6.6):
  // bge-m3 noise floor is lower (~0.45 p90) than WeMM's (~0.47 p90, 0.545 max).
  semantic_siliconflow_min_similarity: 0.45,
  semantic_local_min_similarity: 0.5,
  semantic_max_chars: 1200,
  semantic_batch_size: 16,
} as const;

function envStr(key: string): string {
  const raw = process.env[key];
  if (typeof raw !== 'string') return '';
  // docker run --env-file keeps surrounding quotes verbatim on some versions;
  // strip them so semicolon/JSON candidate lists parse identically everywhere.
  let value = raw.trim();
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

function envNum(key: string, fallback: number): number {
  const value = Number(envStr(key));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envBool(key: string, fallback: boolean): boolean {
  const raw = envStr(key).toLowerCase();
  if (!raw) return fallback;
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
}

function envFloat(key: string, fallback: number): number {
  const raw = envStr(key);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function normalizeChatProvider(raw: string): ChatProviderId {
  const value = raw.toLowerCase().replace(/[-_\s]/g, '');
  if (value === 'gemini' || value === 'google' || value === 'builtin') return 'gemini';
  return 'openai_compatible';
}

function normalizeEmbeddingProvider(raw: string): EmbeddingProviderId {
  const value = raw.toLowerCase().replace(/[-_\s]/g, '');
  if (value === 'google' || value === 'gemini') return 'google';
  if (value === 'openai' || value === 'openaicompatible' || value === 'wemm') return 'openai_compatible';
  return 'openai_compatible';
}

function chatLabelFromEnv(): string {
  const explicit = envStr('AI_CHAT_LABEL');
  if (explicit) return explicit;
  const model = envStr('AI_CHAT_MODEL') || DEFAULTS.chat_model;
  try {
    const host = new URL(normalizeBaseUrl(envStr('AI_CHAT_BASE_URL') || DEFAULTS.chat_base_url)).host;
    return `${host} · ${model}`;
  } catch {
    return model;
  }
}

function normalizeSemanticProviderChoice(raw: string): SemanticEmbeddingProviderChoice {
  const value = raw.toLowerCase().replace(/[-_\s]/g, '');
  if (value === 'local' || value === 'existing' || value === 'wemm' || value === 'ai_embedding') return 'local';
  if (value === 'siliconflow' || value === 'bge' || value === 'bgem3') return 'siliconflow';
  return 'auto';
}

function readVisionApiStyle(raw: string): VisionApiStyle {
  const value = raw.toLowerCase().replace(/[-_\s]/g, '');
  return value === 'responses' || value === 'response' ? 'responses' : 'chat';
}

function normalizeVisionProvider(raw: string): 'openai_compatible' | '' {
  const value = raw.toLowerCase().replace(/[-_\s]/g, '');
  if (!value) return '';
  // Only one integration exists today; any non-empty value that is not an
  // explicit "off" switch is treated as the OpenAI-compatible family.
  if (value === 'off' || value === 'none' || value === 'disabled' || value === 'false') return '';
  return 'openai_compatible';
}

function visionLabelFromEnv(baseUrl: string, model: string): string {
  const explicit = envStr('AI_VISION_LABEL');
  if (explicit) return explicit;
  try {
    return `${new URL(baseUrl).host} · ${model}（视觉）`;
  } catch {
    return `${model}（视觉）`;
  }
}

function readDimensionParam(raw: string): 'dimension' | 'dimensions' | 'off' {
  const value = raw.toLowerCase();
  if (value === 'off' || value === 'none' || value === 'disabled') return 'off';
  if (value === 'dimensions' || value === 'openai') return 'dimensions';
  return 'dimension';
}

function candidateLabelFromEnv(baseUrl: string, model: string): string {
  try {
    return `${new URL(baseUrl).host} · ${model}`;
  } catch {
    return model;
  }
}

/**
 * Parse `AI_CHAT_CANDIDATES` (semicolon lines `base_url|model|api_key[|label]` or a
 * JSON array of objects) and `AI_CHAT_MODELS` (models separated by `;` / `,`,
 * sharing `AI_CHAT_BASE_URL` + `AI_CHAT_API_KEY`).
 *
 * The returned descriptors never carry a secret in `label`; `api_key` stays
 * server-side only and is scrubbed before logging.
 */
export function parseChatCandidateEnv(
  rawCandidates: string,
  rawModels: string,
  fallback: { base_url: string; api_key: string; timeout_ms: number; supports_vision: boolean }
): ChatCandidateConfig[] {
  const entries: Array<{
    base_url: string;
    api_key: string;
    model: string;
    label: string;
    supports_vision: boolean;
    timeout_ms: number;
  }> = [];

  if (rawCandidates.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(rawCandidates) as unknown;
      if (Array.isArray(parsed)) {
        for (const row of parsed) {
          if (!row || typeof row !== 'object') continue;
          const item = row as Record<string, unknown>;
          const baseUrl = normalizeBaseUrl(item.base_url);
          const model = typeof item.model === 'string' ? item.model.trim() : '';
          if (!baseUrl || !model || !isAllowedProxyUrl(baseUrl)) continue;
          const shareFallbackKey = baseUrl === fallback.base_url;
          entries.push({
            base_url: baseUrl,
            model,
            api_key:
              typeof item.api_key === 'string' && item.api_key.trim()
                ? item.api_key.trim()
                : shareFallbackKey
                  ? fallback.api_key
                  : '',
            label:
              typeof item.label === 'string' && item.label.trim()
                ? item.label.trim()
                : candidateLabelFromEnv(baseUrl, model),
            supports_vision: item.supports_vision === true,
            timeout_ms:
              typeof item.timeout_ms === 'number' && item.timeout_ms > 0
                ? item.timeout_ms
                : fallback.timeout_ms,
          });
        }
      }
    } catch {
      // Invalid JSON → ignore the pool and keep the legacy single-engine path.
    }
  } else {
    for (const line of rawCandidates.split(/[;\n]+/)) {
      const parts = line
        .split('|')
        .map((part) => part.trim().replace(/^["']|["']$/g, '').trim());
      const baseUrl = normalizeBaseUrl(parts[0]);
      const model = parts[1] ?? '';
      if (!baseUrl || !model || !isAllowedProxyUrl(baseUrl)) continue;
      const apiKey = parts[2] || (baseUrl === fallback.base_url ? fallback.api_key : '');
      entries.push({
        base_url: baseUrl,
        model,
        api_key: apiKey,
        label: parts[3] || candidateLabelFromEnv(baseUrl, model),
        supports_vision: false, // Text-only default for explicit candidate entries.
        timeout_ms: fallback.timeout_ms,
      });
    }
  }

  // Convenience: AI_CHAT_MODELS + shared AI_CHAT_BASE_URL / AI_CHAT_API_KEY.
  if (entries.length === 0 && rawModels.trim()) {
    for (const part of rawModels.split(/[;,\n]+/)) {
      const model = part.trim();
      if (!model || !fallback.base_url) continue;
      entries.push({
        base_url: fallback.base_url,
        model,
        api_key: fallback.api_key,
        label: candidateLabelFromEnv(fallback.base_url, model),
        supports_vision: fallback.supports_vision,
        timeout_ms: fallback.timeout_ms,
      });
    }
  }

  const seen = new Set<string>();
  const out: ChatCandidateConfig[] = [];
  for (const entry of entries) {
    const key = `${entry.base_url}::${entry.model}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      ...entry,
      key,
      configured: Boolean(
        entry.base_url &&
          entry.model &&
          isAllowedProxyUrl(entry.base_url) &&
          (entry.api_key || isLocalEndpoint(entry.base_url))
      ),
    });
  }
  return out;
}

export function readAIEngineConfig(): AIEngineConfig {
  const googleApiKey =
    envStr('AI_GEMINI_API_KEY') || envStr('GOOGLE_API_KEY') || envStr('GEMINI_API_KEY');
  const openaiChatKey = envStr('AI_CHAT_API_KEY') || envStr('BYO_AI_API_KEY');
  const explicitChatProvider = envStr('AI_CHAT_PROVIDER');
  const chatProviderFallback: ChatProviderId =
    !openaiChatKey && googleApiKey ? 'gemini' : 'openai_compatible';
  const explicitEmbeddingProvider = envStr('AI_EMBEDDING_PROVIDER');
  const hasExplicitEmbeddingEndpoint = Boolean(
    envStr('AI_EMBEDDING_BASE_URL') ||
      envStr('AI_EMBEDDING_API_KEY') ||
      envStr('BYO_EMBEDDING_API_KEY')
  );
  const embeddingProviderFallback: EmbeddingProviderId =
    !hasExplicitEmbeddingEndpoint && googleApiKey ? 'google' : 'openai_compatible';

  // ADR-019: the vision engine is opt-in. Nothing configured → disabled, and
  // image inputs degrade to `unreadable` instead of failing the request.
  const visionProvider = normalizeVisionProvider(envStr('AI_VISION_PROVIDER'));
  const visionBaseUrl = normalizeBaseUrl(envStr('AI_VISION_BASE_URL'));
  const visionModel = envStr('AI_VISION_MODEL');
  const visionApiKey = envStr('AI_VISION_API_KEY') || openaiChatKey;
  const visionEnabled = Boolean(
    visionProvider &&
      visionBaseUrl &&
      visionModel &&
      (visionApiKey || isLocalEndpoint(visionBaseUrl))
  );

  const embeddingOpenai: OpenAICompatibleEmbeddingConfig = {
    base_url: normalizeBaseUrl(envStr('AI_EMBEDDING_BASE_URL') || DEFAULTS.embedding_base_url),
    api_key: envStr('AI_EMBEDDING_API_KEY') || envStr('BYO_EMBEDDING_API_KEY'),
    model: envStr('AI_EMBEDDING_MODEL') || DEFAULTS.embedding_model,
    label: envStr('AI_EMBEDDING_LABEL') || 'WeMM Embedding Omni',
    dimension: envNum('AI_EMBEDDING_DIMENSION', DEFAULTS.embedding_dimension),
    dimension_param: readDimensionParam(envStr('AI_EMBEDDING_DIMENSION_PARAM')),
    timeout_ms: envNum('AI_EMBEDDING_TIMEOUT_MS', DEFAULTS.embedding_timeout_ms),
  };

  // Semantic search provider chain (owner follow-up): existing local
  // AI_EMBEDDING_* (WeMM) is preferred when configured; SiliconFlow bge-m3 is
  // the secondary. Per-provider thresholds are calibrated separately
  // (`AI_SEMANTIC_MIN_SIMILARITY` overrides both when set).
  const legacyThreshold = envStr('AI_SEMANTIC_MIN_SIMILARITY')
    ? envFloat('AI_SEMANTIC_MIN_SIMILARITY', 0)
    : null;
  const semanticBatchSize = Math.max(1, Math.floor(envNum('AI_SEMANTIC_BATCH_SIZE', DEFAULTS.semantic_batch_size)));
  const semanticTimeout = envNum('AI_SEMANTIC_TIMEOUT_MS', DEFAULTS.semantic_timeout_ms);
  const localConfigured = Boolean(
    embeddingOpenai.base_url &&
      embeddingOpenai.model &&
      isAllowedProxyUrl(embeddingOpenai.base_url) &&
      (embeddingOpenai.api_key || isLocalEndpoint(embeddingOpenai.base_url))
  );
  const sfSemanticBaseUrl = normalizeBaseUrl(
    envStr('SILICONFLOW_BASE_URL') || DEFAULTS.siliconflow_base_url
  );
  const sfSemanticKey = envStr('SILICONFLOW_API_KEY');
  const sfSemanticModel = envStr('SILICONFLOW_EMBEDDING_MODEL') || DEFAULTS.semantic_embedding_model;
  const sfSemanticConfigured = Boolean(
    sfSemanticBaseUrl &&
      sfSemanticModel &&
      isAllowedProxyUrl(sfSemanticBaseUrl) &&
      (sfSemanticKey || isLocalEndpoint(sfSemanticBaseUrl))
  );
  const semantic: SemanticSearchConfig = {
    provider: normalizeSemanticProviderChoice(envStr('AI_SEMANTIC_EMBEDDING_PROVIDER')),
    top_k: Math.max(1, Math.floor(envNum('AI_SEMANTIC_TOP_K', DEFAULTS.semantic_top_k))),
    max_chars: Math.max(64, Math.floor(envFloat('AI_SEMANTIC_MAX_CHARS', DEFAULTS.semantic_max_chars))),
    local: {
      id: 'local',
      label: `${embeddingOpenai.label}（既有 AI_EMBEDDING_*）`,
      base_url: embeddingOpenai.base_url,
      api_key: embeddingOpenai.api_key,
      model: embeddingOpenai.model,
      dimension: embeddingOpenai.dimension,
      dimension_param: embeddingOpenai.dimension_param,
      timeout_ms: semanticTimeout,
      batch_size: semanticBatchSize,
      min_similarity:
        legacyThreshold ??
        envFloat('AI_SEMANTIC_LOCAL_MIN_SIMILARITY', DEFAULTS.semantic_local_min_similarity),
      configured: localConfigured,
    },
    siliconflow: {
      id: 'siliconflow',
      label: envStr('SILICONFLOW_EMBEDDING_LABEL') || DEFAULTS.semantic_embedding_label,
      base_url: sfSemanticBaseUrl,
      api_key: sfSemanticKey,
      model: sfSemanticModel,
      dimension: Math.max(0, Math.floor(envFloat('AI_SEMANTIC_DIMENSION', 0))),
      dimension_param: 'off',
      timeout_ms: semanticTimeout,
      batch_size: semanticBatchSize,
      min_similarity:
        legacyThreshold ??
        envFloat('AI_SEMANTIC_SILICONFLOW_MIN_SIMILARITY', DEFAULTS.semantic_siliconflow_min_similarity),
      configured: sfSemanticConfigured,
    },
    enabled: localConfigured || sfSemanticConfigured,
  };

  return {
    chat: {
      provider: explicitChatProvider
        ? normalizeChatProvider(explicitChatProvider)
        : chatProviderFallback,
      openai: {
        base_url: normalizeBaseUrl(envStr('AI_CHAT_BASE_URL') || DEFAULTS.chat_base_url),
        // BYO_AI_API_KEY stays supported for older deployments.
        api_key: openaiChatKey,
        model: envStr('AI_CHAT_MODEL') || DEFAULTS.chat_model,
        label: chatLabelFromEnv(),
        supports_vision: envBool('AI_CHAT_VISION', true),
        timeout_ms: envNum('AI_CHAT_TIMEOUT_MS', DEFAULTS.chat_timeout_ms),
      },
      gemini: {
        // Aliases first, GEMINI_API_KEY last: existing AI Studio values stay untouched.
        api_key: googleApiKey,
        model: envStr('GEMINI_CHAT_MODEL') || DEFAULTS.gemini_chat_model,
        timeout_ms: envNum('AI_CHAT_TIMEOUT_MS', DEFAULTS.chat_timeout_ms),
      },
      byo_api_key: envStr('BYO_AI_API_KEY'),
      candidates: parseChatCandidateEnv(envStr('AI_CHAT_CANDIDATES'), envStr('AI_CHAT_MODELS'), {
        base_url: normalizeBaseUrl(envStr('AI_CHAT_BASE_URL') || DEFAULTS.chat_base_url),
        api_key: openaiChatKey,
        timeout_ms: envNum('AI_CHAT_TIMEOUT_MS', DEFAULTS.chat_timeout_ms),
        supports_vision: envBool('AI_CHAT_VISION', true),
      }),
      candidate_cooldown_ms: envNum('AI_CHAT_COOLDOWN_MS', 60_000),
    },
    vision: {
      provider: visionProvider,
      base_url: visionBaseUrl,
      api_key: visionApiKey,
      model: visionModel,
      label: visionBaseUrl && visionModel ? visionLabelFromEnv(visionBaseUrl, visionModel) : '',
      api_style: readVisionApiStyle(envStr('AI_VISION_API_STYLE')),
      timeout_ms: envNum('AI_VISION_TIMEOUT_MS', envNum('AI_CHAT_TIMEOUT_MS', DEFAULTS.chat_timeout_ms)),
      enabled: visionEnabled,
    },
    embedding: {
      provider: explicitEmbeddingProvider
        ? normalizeEmbeddingProvider(explicitEmbeddingProvider)
        : embeddingProviderFallback,
      openai: embeddingOpenai,
      google: {
        api_key:
          envStr('AI_GEMINI_API_KEY') || envStr('GOOGLE_API_KEY') || envStr('GEMINI_API_KEY'),
        model: envStr('GEMINI_EMBEDDING_MODEL') || DEFAULTS.gemini_embedding_model,
        dimension: envNum('GEMINI_EMBEDDING_DIMENSION', DEFAULTS.gemini_embedding_dimension),
        task_type: envStr('GEMINI_EMBEDDING_TASK_TYPE') || DEFAULTS.gemini_embedding_task_type,
        timeout_ms: envNum('AI_EMBEDDING_TIMEOUT_MS', DEFAULTS.embedding_timeout_ms),
      },
      byo_api_key: envStr('BYO_EMBEDDING_API_KEY'),
    },
    transcription: {
      base_url: normalizeBaseUrl(
        envStr('AI_ASR_BASE_URL') || DEFAULTS.transcription_base_url
      ),
      api_key: envStr('AI_ASR_API_KEY'),
      model: envStr('AI_ASR_MODEL') || DEFAULTS.transcription_model,
      label: envStr('AI_ASR_LABEL') || 'Qwen3-ASR（本地）',
      language: envStr('AI_ASR_LANGUAGE'),
      timeout_ms: envNum('AI_ASR_TIMEOUT_MS', DEFAULTS.transcription_timeout_ms),
    },
    ocr: (() => {
      const baseUrl = normalizeBaseUrl(
        envStr('SILICONFLOW_BASE_URL') || DEFAULTS.siliconflow_base_url
      );
      const apiKey = envStr('SILICONFLOW_API_KEY');
      const model = envStr('SILICONFLOW_OCR_MODEL') || DEFAULTS.ocr_model;
      return {
        base_url: baseUrl,
        api_key: apiKey,
        model,
        label: envStr('SILICONFLOW_OCR_LABEL') || DEFAULTS.ocr_label,
        max_bytes: envNum('SILICONFLOW_OCR_MAX_BYTES', DEFAULTS.ocr_max_bytes),
        max_chars: envNum('SILICONFLOW_OCR_MAX_CHARS', DEFAULTS.ocr_max_chars),
        timeout_ms: envNum('SILICONFLOW_OCR_TIMEOUT_MS', DEFAULTS.ocr_timeout_ms),
        enabled: Boolean(
          baseUrl && model && isAllowedProxyUrl(baseUrl) && (apiKey || isLocalEndpoint(baseUrl))
        ),
      };
    })(),
    semantic,
  };
}

/** A keyless loopback endpoint is considered configured (local vLLM/LM Studio etc.). */
export function isOpenAICompatibleConfigured(baseUrl: string, model: string, apiKey: string): boolean {
  return Boolean(baseUrl && model && (apiKey || isLocalEndpoint(baseUrl)));
}
