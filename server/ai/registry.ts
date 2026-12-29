/**
 * Engine registry: picks the chat / embedding engine for a request.
 *
 * Resolution order:
 *  1. Explicit client choice (custom OpenAI-compatible URL, or a named engine).
 *  2. The server default engine from env (e.g. the fuxinsoft gateway / local WeMM).
 *  3. The fallback engine (Gemini) when the default is not configured.
 *
 * To add a new engine: implement the `ChatProvider` or `EmbeddingProvider`
 * contract in a sibling module, add a branch in the resolver and list it in
 * `describeAIEngines`.
 */
import { readAIEngineConfig, type AIEngineConfig, type ChatCandidateConfig } from './config';
import { createRotatingChatProvider } from './chat/rotating';
import { createOpenAICompatibleChatProvider } from './chat/openai-compatible';
import { createOpenAIResponsesChatProvider } from './chat/openai-responses';
import { createGeminiChatProvider } from './chat/gemini';
import { createOpenAICompatibleEmbeddingProvider } from './embedding/openai-compatible';
import { createGoogleEmbeddingProvider } from './embedding/google';
import { createOpenAICompatibleTranscriptionProvider } from './transcription/openai-compatible';
import { isAllowedProxyUrl, isLocalEndpoint, isSameEndpoint, normalizeBaseUrl } from './net';
import {
  AIProviderError,
  type ChatProvider,
  type EmbeddingProvider,
  type EmbeddingProviderId,
  type TranscriptionProvider,
} from './types';

export interface ChatSettingsInput {
  mode?: string;
  provider_label?: string;
  base_url?: string;
  model_name?: string;
  chat_provider?: string;
}

export interface EmbeddingSettingsInput {
  enabled?: boolean;
  provider?: string;
  provider_label?: string;
  base_url?: string;
  model_name?: string;
  dimension?: number;
}

export interface ResolvedChatProvider {
  provider: ChatProvider;
  source: 'request_custom' | 'server_default' | 'fallback';
}

export interface ResolvedVisionProvider {
  provider: ChatProvider;
  source: 'server_default';
}

export interface ResolvedEmbeddingProvider {
  provider: EmbeddingProvider;
  source: 'request_custom' | 'server_default' | 'fallback';
}

export interface TranscriptionSettingsInput {
  /** Override the server default model. */
  model_name?: string;
  /** Language hint (zh / en …); empty means auto detect. */
  language?: string;
}

export interface ResolvedTranscriptionProvider {
  provider: TranscriptionProvider;
  source: 'request_custom' | 'server_default';
}

function serverOpenAICompatibleChat(config: AIEngineConfig): ChatProvider {
  return createOpenAICompatibleChatProvider({
    base_url: config.chat.openai.base_url,
    api_key: config.chat.openai.api_key,
    model: config.chat.openai.model,
    label: config.chat.openai.label,
    supports_vision: config.chat.openai.supports_vision,
    timeout_ms: config.chat.openai.timeout_ms,
  });
}

function serverGeminiChat(config: AIEngineConfig): ChatProvider {
  return createGeminiChatProvider({
    api_key: config.chat.gemini.api_key,
    model: config.chat.gemini.model,
    timeout_ms: config.chat.gemini.timeout_ms,
  });
}

function serverVisionChat(config: AIEngineConfig): ChatProvider {
  const vision = config.vision;
  const build =
    vision.api_style === 'responses'
      ? createOpenAIResponsesChatProvider
      : createOpenAICompatibleChatProvider;
  return build({
    base_url: vision.base_url,
    api_key: vision.api_key,
    model: vision.model,
    label: vision.label,
    supports_vision: true,
    timeout_ms: vision.timeout_ms,
  });
}

/**
 * Optional vision-only engine (ADR-019). Returns `null` when `AI_VISION_*` is
 * not configured, so callers fall back to the main chat engine + degradation.
 * Deliberately ignores client `settings`: the vision endpoint is a server-side
 * deployment detail and its key never leaves the backend.
 */
export function resolveVisionProvider(
  config: AIEngineConfig = readAIEngineConfig()
): ResolvedVisionProvider | null {
  if (!config.vision.enabled) return null;
  const provider = serverVisionChat(config);
  if (!provider.configured) return null;
  return { provider, source: 'server_default' };
}

function serverOpenAICompatibleEmbedding(config: AIEngineConfig): EmbeddingProvider {
  return createOpenAICompatibleEmbeddingProvider({
    base_url: config.embedding.openai.base_url,
    api_key: config.embedding.openai.api_key,
    model: config.embedding.openai.model,
    label: config.embedding.openai.label,
    dimension: config.embedding.openai.dimension,
    dimension_param: config.embedding.openai.dimension_param,
    timeout_ms: config.embedding.openai.timeout_ms,
  });
}

function serverOpenAICompatibleTranscription(config: AIEngineConfig): TranscriptionProvider {
  return createOpenAICompatibleTranscriptionProvider({
    base_url: config.transcription.base_url,
    api_key: config.transcription.api_key,
    model: config.transcription.model,
    label: config.transcription.label,
    language: config.transcription.language,
    timeout_ms: config.transcription.timeout_ms,
  });
}

function serverGoogleEmbedding(config: AIEngineConfig): EmbeddingProvider {
  return createGoogleEmbeddingProvider({
    api_key: config.embedding.google.api_key,
    model: config.embedding.google.model,
    dimension: config.embedding.google.dimension,
    task_type: config.embedding.google.task_type,
    timeout_ms: config.embedding.google.timeout_ms,
  });
}

function serverChatPool(config: AIEngineConfig): ChatProvider[] {
  const seen = new Set<string>();
  const pool: ChatProvider[] = [];
  const addCandidate = (candidate: ChatCandidateConfig) => {
    if (!candidate.configured || seen.has(candidate.key)) return;
    const provider = createOpenAICompatibleChatProvider({
      base_url: candidate.base_url,
      api_key: candidate.api_key,
      model: candidate.model,
      label: candidate.label,
      supports_vision: candidate.supports_vision,
      timeout_ms: candidate.timeout_ms,
    });
    if (!provider.configured) return;
    seen.add(candidate.key);
    pool.push(provider);
  };

  // 1. Explicit candidate pool (AI_CHAT_CANDIDATES / AI_CHAT_MODELS) in env order.
  for (const candidate of config.chat.candidates) addCandidate(candidate);
  // 2. Legacy AI_CHAT_BASE_URL / AI_CHAT_MODEL remains a fallback candidate.
  addCandidate({
    key: `${config.chat.openai.base_url}::${config.chat.openai.model}`,
    base_url: config.chat.openai.base_url,
    api_key: config.chat.openai.api_key,
    model: config.chat.openai.model,
    label: config.chat.openai.label,
    supports_vision: config.chat.openai.supports_vision,
    timeout_ms: config.chat.openai.timeout_ms,
    configured: true,
  });
  // 3. Existing Gemini fallback stays available when configured.
  const gemini = serverGeminiChat(config);
  if (gemini.configured) {
    const key = `gemini::${gemini.model}`;
    if (!seen.has(key)) {
      seen.add(key);
      pool.push(gemini);
    }
  }
  return pool;
}

/**
 * Build the server-side chat provider. When `AI_CHAT_CANDIDATES` or
 * `AI_CHAT_MODELS` is configured, all chat callers share one rotating pool with
 * cooldown / failover; otherwise the legacy single-engine chain is untouched.
 */
export function resolveChatProvider(
  settings?: ChatSettingsInput,
  config: AIEngineConfig = readAIEngineConfig()
): ResolvedChatProvider {
  if (settings?.mode === 'custom_openai') {
    const baseUrl = normalizeBaseUrl(settings.base_url);
    const model = (settings.model_name ?? '').trim();
    if (!baseUrl || !isAllowedProxyUrl(baseUrl)) {
      throw new AIProviderError(
        'openai_compatible',
        '请先在设置中填写有效的自定义 OpenAI 兼容 Base URL（http/https）。',
        400
      );
    }
    if (!model) {
      throw new AIProviderError('openai_compatible', '请先在设置中填写自定义模型名称。', 400);
    }
    // The shared gateway key is only attached to the endpoint it belongs to.
    const useSharedKey = isSameEndpoint(baseUrl, config.chat.openai.base_url);
    const apiKey = useSharedKey ? config.chat.openai.api_key : config.chat.byo_api_key;
    return {
      source: 'request_custom',
      provider: createOpenAICompatibleChatProvider({
        base_url: baseUrl,
        api_key: apiKey,
        model,
        label: (settings.provider_label ?? '').trim() || '自定义 OpenAI 兼容节点',
        supports_vision: config.chat.openai.supports_vision,
        timeout_ms: config.chat.openai.timeout_ms,
      }),
    };
  }

  const pool = serverChatPool(config);
  if (pool.length > 0) {
    if (pool.length === 1) return { source: 'server_default', provider: pool[0]! };
    return {
      source: 'server_default',
      provider: createRotatingChatProvider({
        candidates: pool,
        cooldown_ms: config.chat.candidate_cooldown_ms,
        secrets: [
          config.chat.openai.api_key,
          ...config.chat.candidates.map((candidate) => candidate.api_key),
        ].filter(Boolean),
        onAttempt: (attempt) => {
          const detail = attempt.ok
            ? `✓ ${attempt.latency_ms}ms`
            : `✗ ${attempt.latency_ms}ms — ${attempt.reason ?? '未知错误'}`;
          console.log(
            `[ai/chat-pool] #${attempt.index + 1} ${attempt.label} · ${attempt.model} ${detail}`
          );
        },
      }),
    };
  }

  const chain: Array<{ source: ResolvedChatProvider['source']; provider: ChatProvider }> =
    config.chat.provider === 'gemini'
      ? [
          { source: 'server_default', provider: serverGeminiChat(config) },
          { source: 'fallback', provider: serverOpenAICompatibleChat(config) },
        ]
      : [
          { source: 'server_default', provider: serverOpenAICompatibleChat(config) },
          { source: 'fallback', provider: serverGeminiChat(config) },
        ];

  for (const candidate of chain) {
    if (candidate.provider.configured) return candidate;
  }

  throw new AIProviderError(
    'chat',
    '服务端尚未配置可用的 AI 引擎：请设置 AI_CHAT_BASE_URL / AI_CHAT_API_KEY / AI_CHAT_MODEL，或配置 GEMINI_API_KEY 作为回退。',
    503
  );
}

export function resolveEmbeddingProvider(
  settings?: EmbeddingSettingsInput,
  config: AIEngineConfig = readAIEngineConfig()
): ResolvedEmbeddingProvider {
  const requested = (settings?.provider ?? '').trim();

  const buildOpenAICompatible = (): EmbeddingProvider => {
    const baseUrl = normalizeBaseUrl(settings?.base_url) || config.embedding.openai.base_url;
    const model = (settings?.model_name ?? '').trim() || config.embedding.openai.model;
    if (!isAllowedProxyUrl(baseUrl)) {
      throw new AIProviderError('openai_compatible', '向量端点 Base URL 无效（需 http/https）。', 400);
    }
    const useSharedKey = isSameEndpoint(baseUrl, config.embedding.openai.base_url);
    const dimension = settings?.dimension && settings.dimension > 0
      ? settings.dimension
      : config.embedding.openai.dimension;
    return createOpenAICompatibleEmbeddingProvider({
      base_url: baseUrl,
      api_key: useSharedKey ? config.embedding.openai.api_key : config.embedding.byo_api_key,
      model,
      label: (settings?.provider_label ?? '').trim() || config.embedding.openai.label,
      dimension,
      dimension_param: config.embedding.openai.dimension_param,
      timeout_ms: config.embedding.openai.timeout_ms,
    });
  };

  if (settings?.enabled === false) {
    throw new AIProviderError('embedding', '向量引擎已在设置中关闭。', 409);
  }

  if (requested && requested !== 'openai_compatible' && requested !== 'google') {
    throw new AIProviderError(
      requested,
      `暂不支持向量引擎「${requested}」，当前可用：openai_compatible、google。`,
      400
    );
  }

  if (requested === 'google') {
    const provider = createGoogleEmbeddingProvider({
      api_key: config.embedding.google.api_key,
      model: (settings?.model_name ?? '').trim() || config.embedding.google.model,
      dimension: settings?.dimension && settings.dimension > 0
        ? settings.dimension
        : config.embedding.google.dimension,
      task_type: config.embedding.google.task_type,
      timeout_ms: config.embedding.google.timeout_ms,
    });
    if (!provider.configured) {
      throw new AIProviderError('google', 'Google 向量引擎不可用：服务端未配置 GEMINI_API_KEY。', 503);
    }
    return { source: 'request_custom', provider };
  }

  if (requested === 'openai_compatible') {
    const provider = buildOpenAICompatible();
    if (!provider.configured) {
      throw new AIProviderError(
        'openai_compatible',
        `向量端点 ${provider.base_url} 需要 API Key（AI_EMBEDDING_API_KEY / BYO_EMBEDDING_API_KEY），或指向本机地址。`,
        503
      );
    }
    return { source: 'request_custom', provider };
  }

  const chain: Array<{ source: ResolvedEmbeddingProvider['source']; provider: EmbeddingProvider }> =
    config.embedding.provider === 'google'
      ? [
          { source: 'server_default', provider: serverGoogleEmbedding(config) },
          { source: 'fallback', provider: serverOpenAICompatibleEmbedding(config) },
        ]
      : [
          { source: 'server_default', provider: serverOpenAICompatibleEmbedding(config) },
          { source: 'fallback', provider: serverGoogleEmbedding(config) },
        ];

  for (const candidate of chain) {
    if (candidate.provider.configured) return candidate;
  }

  throw new AIProviderError(
    'embedding',
    '服务端尚未配置可用的向量引擎：请设置 AI_EMBEDDING_BASE_URL / AI_EMBEDDING_MODEL，或配置 GEMINI_API_KEY。',
    503
  );
}

/** Names accepted by `resolveEmbeddingProvider` today; extend when registering adapters. */
export function listEmbeddingProviderIds(): EmbeddingProviderId[] {
  return ['openai_compatible', 'google'];
}

/**
 * Speech-to-text always resolves to the server-configured engine: the audio
 * never leaves the deployment's own ASR endpoint (local Qwen3-ASR by default).
 */
export function resolveTranscriptionProvider(
  settings?: TranscriptionSettingsInput,
  config: AIEngineConfig = readAIEngineConfig()
): ResolvedTranscriptionProvider {
  const base = serverOpenAICompatibleTranscription(config);
  const model = (settings?.model_name ?? '').trim();
  if (!base.configured) {
    throw new AIProviderError(
      'transcription',
      '服务端尚未配置可用的语音引擎：请设置 AI_ASR_BASE_URL / AI_ASR_MODEL（本地默认 http://localhost:8000/v1 · qwen3-asr-1.7b）。',
      503
    );
  }
  if (!model || model === base.model) return { provider: base, source: 'server_default' };
  return {
    source: 'request_custom',
    provider: createOpenAICompatibleTranscriptionProvider({
      base_url: config.transcription.base_url,
      api_key: config.transcription.api_key,
      model,
      label: config.transcription.label,
      language: settings?.language ?? config.transcription.language,
      timeout_ms: config.transcription.timeout_ms,
    }),
  };
}

/** Where a provider's credential comes from, without exposing the value. */
export type ProviderKeySource = 'none' | 'server_env' | 'gemini_env' | 'loopback';

function keySourceForChat(id: string, config: AIEngineConfig): ProviderKeySource {
  if (id === 'gemini') {
    return process.env.AI_GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
      ? 'gemini_env'
      : 'none';
  }
  if (config.chat.openai.api_key) return 'server_env';
  return config.chat.openai.base_url && isLocalEndpoint(config.chat.openai.base_url) ? 'loopback' : 'none';
}

function keySourceForEmbedding(id: string, config: AIEngineConfig): ProviderKeySource {
  if (id === 'google') {
    return process.env.AI_GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY
      ? 'gemini_env'
      : 'none';
  }
  if (config.embedding.openai.api_key) return 'server_env';
  return config.embedding.openai.base_url && isLocalEndpoint(config.embedding.openai.base_url)
    ? 'loopback'
    : 'none';
}

export interface AIEngineDescription {
  chat: {
    default_provider: string;
    active_provider: string | null;
    fallback_order: string[];
    providers: Array<{
      id: string;
      label: string;
      model: string;
      base_url: string;
      configured: boolean;
      supports_vision: boolean;
      has_api_key: boolean;
      key_source: ProviderKeySource;
    }>;
    /** Ordered candidate pool (when AI_CHAT_CANDIDATES / AI_CHAT_MODELS is set). */
    pool: Array<{
      key: string;
      label: string;
      model: string;
      base_url: string;
      configured: boolean;
      supports_vision: boolean;
      has_api_key: boolean;
      key_source: ProviderKeySource;
    }>;
    candidate_cooldown_ms: number;
  };
  embedding: {
    default_provider: string;
    active_provider: string | null;
    fallback_order: string[];
    dimension_param: string;
    providers: Array<{
      id: string;
      label: string;
      model: string;
      base_url: string;
      dimension: number;
      configured: boolean;
      has_api_key: boolean;
      key_source: ProviderKeySource;
    }>;
  };
  asr: {
    default_provider: string;
    active_provider: string | null;
    providers: Array<{
      id: string;
      label: string;
      model: string;
      base_url: string;
      configured: boolean;
      has_api_key: boolean;
      key_source: ProviderKeySource;
    }>;
  };
  /**
   * Optional image engine (ADR-019). `enabled: false` means image inputs degrade
   * to `unreadable` on the main chat engine instead of being sent upstream.
   */
  vision: {
    enabled: boolean;
    active_provider: string | null;
    api_style: 'chat' | 'responses' | null;
    providers: Array<{
      id: string;
      label: string;
      model: string;
      base_url: string;
      configured: boolean;
      has_api_key: boolean;
      key_source: ProviderKeySource;
    }>;
  };
}

/** Provider descriptors for the settings UI. Never includes secrets. */
export function describeAIEngines(config: AIEngineConfig = readAIEngineConfig()): AIEngineDescription {
  const openaiChat = serverOpenAICompatibleChat(config);
  const geminiChat = serverGeminiChat(config);
  const openaiEmbedding = serverOpenAICompatibleEmbedding(config);
  const googleEmbedding = serverGoogleEmbedding(config);
  const transcription = serverOpenAICompatibleTranscription(config);
  const vision = serverVisionChat(config);
  const visionProviderId = config.vision.enabled ? vision.id : null;

  const chatChain = config.chat.provider === 'gemini' ? [geminiChat, openaiChat] : [openaiChat, geminiChat];
  const embeddingChain =
    config.embedding.provider === 'google' ? [googleEmbedding, openaiEmbedding] : [openaiEmbedding, googleEmbedding];

  return {
    chat: {
      default_provider: config.chat.provider,
      active_provider: chatChain.find((provider) => provider.configured)?.id ?? null,
      fallback_order: chatChain.map((provider) => provider.id),
      providers: [openaiChat, geminiChat].map((provider) => ({
        id: provider.id,
        label: provider.label,
        model: provider.model,
        base_url: provider.base_url,
        configured: provider.configured,
        supports_vision: provider.supports_vision,
        has_api_key:
          provider.id === 'openai_compatible'
            ? Boolean(config.chat.openai.api_key)
            : Boolean(config.chat.gemini.api_key),
        key_source: keySourceForChat(provider.id, config),
      })),
      pool: config.chat.candidates.map((candidate) => ({
        key: candidate.key,
        label: candidate.label,
        model: candidate.model,
        base_url: candidate.base_url,
        configured: candidate.configured,
        supports_vision: candidate.supports_vision,
        has_api_key: Boolean(candidate.api_key),
        key_source: candidate.api_key
          ? 'server_env'
          : isLocalEndpoint(candidate.base_url)
            ? 'loopback'
            : 'none',
      })),
      candidate_cooldown_ms: config.chat.candidate_cooldown_ms,
    },
    embedding: {
      default_provider: config.embedding.provider,
      active_provider: embeddingChain.find((provider) => provider.configured)?.id ?? null,
      fallback_order: embeddingChain.map((provider) => provider.id),
      dimension_param: config.embedding.openai.dimension_param,
      providers: [openaiEmbedding, googleEmbedding].map((provider) => ({
        id: provider.id,
        label: provider.label,
        model: provider.model,
        base_url: provider.base_url,
        dimension: provider.dimension,
        configured: provider.configured,
        has_api_key: Boolean(
          provider.id === 'openai_compatible' ? config.embedding.openai.api_key : config.embedding.google.api_key
        ),
        key_source: keySourceForEmbedding(provider.id, config),
      })),
    },
    asr: {
      default_provider: 'openai_compatible',
      active_provider: transcription.configured ? transcription.id : null,
      providers: [
        {
          id: transcription.id,
          label: transcription.label,
          model: transcription.model,
          base_url: transcription.base_url,
          configured: transcription.configured,
          has_api_key: Boolean(config.transcription.api_key),
          key_source: config.transcription.api_key
            ? 'server_env'
            : config.transcription.base_url && isLocalEndpoint(config.transcription.base_url)
              ? 'loopback'
              : 'none',
        },
      ],
    },
    vision: {
      enabled: config.vision.enabled,
      active_provider: config.vision.enabled && vision.configured ? vision.id : null,
      api_style: config.vision.enabled ? config.vision.api_style : null,
      providers: visionProviderId
        ? [
            {
              id: vision.id,
              label: vision.label,
              model: vision.model,
              base_url: vision.base_url,
              configured: vision.configured,
              // Only the *presence* of a key is exposed, never its value.
              has_api_key: Boolean(config.vision.api_key),
              key_source: config.vision.api_key
                ? 'server_env'
                : config.vision.base_url && isLocalEndpoint(config.vision.base_url)
                  ? 'loopback'
                  : 'none',
            },
          ]
        : [],
    },
  };
}
