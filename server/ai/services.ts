/**
 * External service inventory + health checks (owner requirement 10).
 *
 * Enumerates every external dependency from the live configuration (chat
 * default + candidate pool, Gemini fallback, vision channel, generic embedding
 * engine, SiliconFlow OCR + semantic embedding, ASR, S3/MinIO blob store, local
 * doc parsers) and probes them with lightweight calls:
 * - OpenAI-compatible endpoints → `GET {base_url}/models` (also verifies the
 *   configured model shows up in the list);
 * - Google Gemini → `GET /v1beta/models` with the `x-goog-api-key` header;
 * - S3/MinIO → plain `GET` reachability probe (any HTTP response proves the
 *   endpoint answers);
 * - local CLI parsers → executable presence check (no network).
 *
 * Probes run with bounded concurrency (3) and a per-probe timeout (5s default).
 * Secrets never leave the server: responses carry only `has_key` + a masked
 * `key_masked` (e.g. `pk-••••azifs`). Results are cached server-side (5 min) so
 * page loads do not hammer external APIs; `refresh=1` forces a re-probe.
 */
import fs from 'node:fs';
import {
  readAIEngineConfig,
  isOpenAICompatibleConfigured,
  type AIEngineConfig,
  type SemanticEmbeddingProviderChoice,
  type SemanticEmbeddingProviderId,
} from './config';
import { resolveSemanticProviders } from './embedding-providers';
import { isAllowedProxyUrl, isLocalEndpoint, normalizeBaseUrl, truncate } from './net';

export type ExternalServiceKind =
  | 'llm'
  | 'embedding'
  | 'ocr'
  | 'asr'
  | 'vision'
  | 'storage'
  | 'local';

export type ExternalServiceProbe = 'models' | 'gemini_models' | 'url_reachable' | 'local' | 'none';

export type SecretRef =
  | 'none'
  | 'siliconflow'
  | 'chat'
  | 'chat_candidate'
  | 'gemini'
  | 'vision'
  | 'embedding'
  | 'asr';

export interface ExternalServiceDescriptor {
  id: string;
  name: string;
  purpose: string;
  kind: ExternalServiceKind;
  base_url: string;
  model: string;
  configured: boolean;
  has_key: boolean;
  /** Masked key (`pk-••••azifs`); empty when no key is configured. */
  key_masked: string;
  key_source: 'none' | 'server_env' | 'gemini_env' | 'loopback';
  probe: ExternalServiceProbe;
  /** Where the probe resolves the raw secret from (never serialized as a value). */
  secret_ref: SecretRef;
  candidate_index?: number;
  /** Local tool command string (kind: 'local'). */
  command?: string;
  /** Semantic search embedding role for this provider (if it is one). */
  semantic_role?: 'active' | 'fallback';
  /** Calibrated cosine floor (semantic embedding providers only). */
  min_similarity?: number;
}

export type ExternalServiceStatus = 'ok' | 'error' | 'unconfigured' | 'skipped';

export interface ExternalServiceCheck {
  status: ExternalServiceStatus;
  latency_ms: number | null;
  /** Whether the configured model showed up in the endpoint's model list. */
  model_available: boolean | null;
  error_code?: string;
  message: string;
  hint?: string;
  checked_at: string;
}

export interface ExternalServiceResult extends ExternalServiceDescriptor {
  result: ExternalServiceCheck;
}

export interface ExternalServicesHealth {
  checked_at: string;
  duration_ms: number;
  timeout_ms: number;
  cached: boolean;
  /** Which semantic embedding provider is active + the degradation chain. */
  semantic: {
    choice: SemanticEmbeddingProviderChoice;
    configured_choice: SemanticEmbeddingProviderChoice;
    provider: { id: SemanticEmbeddingProviderId; label: string; model: string; min_similarity: number } | null;
    fallback: { id: SemanticEmbeddingProviderId; label: string; model: string; min_similarity: number } | null;
    chain: Array<{ id: SemanticEmbeddingProviderId; label: string; model: string; min_similarity: number }>;
  };
  services: ExternalServiceResult[];
}

export const SERVICE_PROBE_TIMEOUT_MS = 5_000;
export const SERVICE_HEALTH_CACHE_MS = 5 * 60_000;
const PROBE_CONCURRENCY = 3;

/** Masks a credential for display; short keys collapse to a fixed dot mask. */
export function maskSecret(secret: string | null | undefined): string {
  const value = String(secret ?? '');
  if (!value) return '';
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 3)}••••${value.slice(-4)}`;
}

function keySourceFor(hasKey: boolean, baseUrl: string, google = false): ExternalServiceDescriptor['key_source'] {
  if (google) return hasKey ? 'gemini_env' : 'none';
  if (hasKey) return 'server_env';
  return baseUrl && isLocalEndpoint(baseUrl) ? 'loopback' : 'none';
}

function envValue(name: string): string {
  const raw = process.env[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Enumerates every external dependency from the live config. No secrets leak. */
export function describeExternalServices(
  config: AIEngineConfig = readAIEngineConfig(),
  options: { semanticChoice?: SemanticEmbeddingProviderChoice | null } = {}
): ExternalServiceDescriptor[] {
  const list: ExternalServiceDescriptor[] = [];
  const sfKey = config.ocr.api_key;
  const googleKey = config.chat.gemini.api_key;
  const resolvedSemantic = resolveSemanticProviders(config.semantic, options.semanticChoice);
  const semanticRoleFor = (id: SemanticEmbeddingProviderId): 'active' | 'fallback' | undefined => {
    if (resolvedSemantic.primary?.id === id) return 'active';
    if (resolvedSemantic.fallback?.id === id) return 'fallback';
    return undefined;
  };

  // 1) SiliconFlow OCR (requirement 7)
  list.push({
    id: 'siliconflow_ocr',
    name: 'SiliconFlow OCR',
    purpose: '图片识字 / OCR（PaddleOCR-VL）',
    kind: 'ocr',
    base_url: config.ocr.base_url,
    model: config.ocr.model,
    configured: config.ocr.enabled,
    has_key: Boolean(sfKey),
    key_masked: maskSecret(sfKey),
    key_source: keySourceFor(Boolean(sfKey), config.ocr.base_url),
    probe: 'models',
    secret_ref: 'siliconflow',
  });

  // 2) SiliconFlow semantic embedding (requirement 8) — shares the key above
  const sfSemantic = config.semantic.siliconflow;
  list.push({
    id: 'siliconflow_embedding',
    name: 'SiliconFlow 语义向量',
    purpose: '语义检索向量候选（bge-m3）',
    kind: 'embedding',
    base_url: sfSemantic.base_url,
    model: sfSemantic.model,
    configured: sfSemantic.configured,
    has_key: Boolean(sfSemantic.api_key),
    key_masked: maskSecret(sfSemantic.api_key),
    key_source: keySourceFor(Boolean(sfSemantic.api_key), sfSemantic.base_url),
    probe: 'models',
    secret_ref: 'siliconflow',
    ...(semanticRoleFor('siliconflow') ? { semantic_role: semanticRoleFor('siliconflow') } : {}),
    min_similarity: sfSemantic.min_similarity,
  });

  // 3) Chat default engine (AI_CHAT_*)
  list.push({
    id: 'chat_default',
    name: 'Chat 主引擎',
    purpose: 'AI 分流 / Agent / 回答生成',
    kind: 'llm',
    base_url: config.chat.openai.base_url,
    model: config.chat.openai.model,
    configured: isOpenAICompatibleConfigured(
      config.chat.openai.base_url,
      config.chat.openai.model,
      config.chat.openai.api_key
    ),
    has_key: Boolean(config.chat.openai.api_key),
    key_masked: maskSecret(config.chat.openai.api_key),
    key_source: keySourceFor(Boolean(config.chat.openai.api_key), config.chat.openai.base_url),
    probe: 'models',
    secret_ref: 'chat',
  });

  // 4) Chat candidate pool (ADR-021) — one row per candidate
  config.chat.candidates.forEach((candidate, index) => {
    list.push({
      id: `chat_pool_${index + 1}`,
      name: `Chat 候选 #${index + 1}`,
      purpose: '多模型轮询候选（ADR-021）',
      kind: 'llm',
      base_url: candidate.base_url,
      model: candidate.model,
      configured: candidate.configured,
      has_key: Boolean(candidate.api_key),
      key_masked: maskSecret(candidate.api_key),
      key_source: keySourceFor(Boolean(candidate.api_key), candidate.base_url),
      probe: 'models',
      secret_ref: 'chat_candidate',
      candidate_index: index,
    });
  });

  // 5) Gemini fallback chat / Google embeddings (only when configured)
  if (googleKey || config.chat.provider === 'gemini') {
    list.push({
      id: 'gemini_chat',
      name: 'Gemini Chat（回退）',
      purpose: 'Chat 回退引擎（GEMINI_API_KEY）',
      kind: 'llm',
      base_url: 'https://generativelanguage.googleapis.com/v1beta',
      model: config.chat.gemini.model,
      configured: Boolean(googleKey),
      has_key: Boolean(googleKey),
      key_masked: maskSecret(googleKey),
      key_source: keySourceFor(Boolean(googleKey), '', true),
      probe: 'gemini_models',
      secret_ref: 'gemini',
    });
  }

  // 6) Vision channel (ADR-019, opt-in)
  if (config.vision.provider || config.vision.enabled) {
    list.push({
      id: 'vision',
      name: '视觉通道（Vision）',
      purpose: '图片附件读图（ADR-019）',
      kind: 'vision',
      base_url: config.vision.base_url,
      model: config.vision.model,
      configured: config.vision.enabled,
      has_key: Boolean(config.vision.api_key),
      key_masked: maskSecret(config.vision.api_key),
      key_source: keySourceFor(Boolean(config.vision.api_key), config.vision.base_url),
      probe: 'models',
      secret_ref: 'vision',
    });
  }

  // 7) Local existing embedding engine (AI_EMBEDDING_*) — also the preferred
  //    semantic search embedding provider when configured.
  list.push({
    id: 'embedding_default',
    name: 'Embedding 引擎（本地 AI_EMBEDDING_*）',
    purpose: '语义检索向量首选 / 向量接口 /api/ai/embed（WeMM）',
    kind: 'embedding',
    base_url: config.embedding.openai.base_url,
    model: config.embedding.openai.model,
    configured: isOpenAICompatibleConfigured(
      config.embedding.openai.base_url,
      config.embedding.openai.model,
      config.embedding.openai.api_key
    ),
    has_key: Boolean(config.embedding.openai.api_key),
    key_masked: maskSecret(config.embedding.openai.api_key),
    key_source: keySourceFor(Boolean(config.embedding.openai.api_key), config.embedding.openai.base_url),
    probe: 'models',
    secret_ref: 'embedding',
    ...(semanticRoleFor('local') ? { semantic_role: semanticRoleFor('local') } : {}),
    min_similarity: config.semantic.local.min_similarity,
  });

  if (googleKey || config.embedding.provider === 'google') {
    list.push({
      id: 'embedding_google',
      name: 'Gemini Embedding',
      purpose: 'Google 向量适配器（GEMINI_API_KEY）',
      kind: 'embedding',
      base_url: 'https://generativelanguage.googleapis.com/v1beta',
      model: config.embedding.google.model,
      configured: Boolean(googleKey),
      has_key: Boolean(googleKey),
      key_masked: maskSecret(googleKey),
      key_source: keySourceFor(Boolean(googleKey), '', true),
      probe: 'gemini_models',
      secret_ref: 'gemini',
    });
  }

  // 8) ASR (speech-to-text)
  list.push({
    id: 'asr',
    name: '语音转文字（ASR）',
    purpose: '录音转写（Qwen3-ASR 本地默认）',
    kind: 'asr',
    base_url: config.transcription.base_url,
    model: config.transcription.model,
    configured: isOpenAICompatibleConfigured(
      config.transcription.base_url,
      config.transcription.model,
      config.transcription.api_key
    ),
    has_key: Boolean(config.transcription.api_key),
    key_masked: maskSecret(config.transcription.api_key),
    key_source: keySourceFor(Boolean(config.transcription.api_key), config.transcription.base_url),
    probe: 'models',
    secret_ref: 'asr',
  });

  // 9) S3 / MinIO blob store (ADR-017) — only when selected
  const blobStore = envValue('SHIGUANG_BLOB_STORE').toLowerCase();
  if (blobStore === 's3') {
    const endpoint = normalizeBaseUrl(envValue('SHIGUANG_S3_ENDPOINT'));
    const bucket = envValue('SHIGUANG_S3_BUCKET');
    const accessKey = envValue('SHIGUANG_S3_ACCESS_KEY_ID');
    const secretKey = envValue('SHIGUANG_S3_SECRET_ACCESS_KEY');
    list.push({
      id: 'blob_s3',
      name: 'S3 / MinIO 对象存储',
      purpose: '附件二进制存储（SHIGUANG_BLOB_STORE=s3）',
      kind: 'storage',
      base_url: endpoint,
      model: bucket,
      configured: Boolean(endpoint && bucket && accessKey && secretKey),
      has_key: Boolean(accessKey && secretKey),
      key_masked: maskSecret(accessKey),
      key_source: accessKey ? 'server_env' : 'none',
      probe: 'url_reachable',
      secret_ref: 'none',
    });
  }

  // 10) Local doc parser CLI tools (ADR-016) — only when configured
  for (const [id, name, envName, purpose] of [
    ['doc_markitdown', 'MarkItDown（本地文档解析）', 'SHIGUANG_MARKITDOWN_CMD', 'Word/PPT/Excel → Markdown（本机 CLI）'],
    ['doc_soffice', 'LibreOffice（本地转换）', 'SHIGUANG_SOFFICE_CMD', 'Office → PDF 预览（本机 CLI）'],
  ] as const) {
    const command = envValue(envName);
    if (!command) continue;
    list.push({
      id,
      name,
      purpose,
      kind: 'local',
      base_url: '',
      model: command,
      configured: true,
      has_key: false,
      key_masked: '',
      key_source: 'none',
      probe: 'local',
      secret_ref: 'none',
      command,
    });
  }

  return list;
}

function secretFor(descriptor: ExternalServiceDescriptor, config: AIEngineConfig): string {
  switch (descriptor.secret_ref) {
    case 'siliconflow':
      return config.ocr.api_key;
    case 'chat':
      return config.chat.openai.api_key;
    case 'chat_candidate':
      return config.chat.candidates[descriptor.candidate_index ?? -1]?.api_key ?? '';
    case 'gemini':
      return config.chat.gemini.api_key;
    case 'vision':
      return config.vision.api_key;
    case 'embedding':
      return config.embedding.openai.api_key;
    case 'asr':
      return config.transcription.api_key;
    default:
      return '';
  }
}

function result(
  status: ExternalServiceStatus,
  message: string,
  extra: Partial<ExternalServiceCheck> = {}
): ExternalServiceCheck {
  return {
    status,
    latency_ms: null,
    model_available: null,
    message,
    checked_at: new Date().toISOString(),
    ...extra,
  };
}

function classifyHttpFailure(status: number, body: string): ExternalServiceCheck {
  const snippet = truncate(body, 200);
  if (status === 401 || status === 403) {
    return result('error', '鉴权失败（HTTP 401/403）', {
      error_code: 'auth_failed',
      hint: '密钥无效或无权限：核对服务端环境文件里的 key 是否过期、是否多了引号。',
    });
  }
  if (status === 429) {
    return result('error', '限流或额度不足（HTTP 429）', {
      error_code: 'quota_exceeded',
      hint: '稍后重试，或到服务商控制台检查额度 / 免费模型配额。',
    });
  }
  if (status >= 500) {
    return result('error', `服务端错误（HTTP ${status}）${snippet ? `：${snippet}` : ''}`, {
      error_code: 'upstream_error',
      hint: '服务商侧暂时不可用或网关配置错误，稍后重试。',
    });
  }
  return result('error', `HTTP ${status}${snippet ? `：${snippet}` : ''}`, {
    error_code: 'upstream_error',
    hint: '检查 Base URL 是否指向正确的 OpenAI 兼容根路径（通常以 /v1 结尾）。',
  });
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ response?: Response; error?: ExternalServiceCheck; latencyMs: number }> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { response, latencyMs: Date.now() - started };
  } catch (err) {
    const timedOut =
      err instanceof Error &&
      (err.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(err.message));
    const latencyMs = Date.now() - started;
    return {
      latencyMs,
      error: timedOut
        ? result('error', `探测超时（${timeoutMs}ms）`, {
            latency_ms: latencyMs,
            error_code: 'timeout',
            hint: '网络不可达或端点响应过慢：检查本机网络 / 代理 / 端点地址。',
          })
        : result('error', `无法连接：${truncate(err instanceof Error ? err.message : String(err), 160)}`, {
            latency_ms: latencyMs,
            error_code: 'network_error',
            hint: '检查服务器到该端点的网络（是否本机服务未启动 / 需要 SSH 隧道 / 被防火墙拦截）。',
          }),
    };
  }
}

async function probeModelsList(
  baseUrl: string,
  apiKey: string,
  model: string,
  timeoutMs: number
): Promise<ExternalServiceCheck> {
  if (!isAllowedProxyUrl(baseUrl)) {
    return result('error', 'Base URL 无效（需 http/https）。', {
      error_code: 'invalid_config',
      hint: '检查对应 *_BASE_URL 环境变量是否以 http:// 或 https:// 开头。',
    });
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const { response, error, latencyMs } = await fetchWithTimeout(
    `${baseUrl}/models`,
    { method: 'GET', headers },
    timeoutMs
  );
  if (error || !response) return error ?? result('error', '无响应', { latency_ms: latencyMs });

  if (response.status === 404 || response.status === 405) {
    // Endpoint reachable but no models listing (older gateways) → connectivity ok.
    return result('ok', '端点可达（该端点未提供模型列表，未校验模型名）', {
      latency_ms: latencyMs,
      model_available: null,
    });
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    return { ...classifyHttpFailure(response.status, body), latency_ms: latencyMs };
  }
  const payload = (await response.json().catch(() => null)) as
    | { data?: Array<{ id?: string }> }
    | Array<{ id?: string }>
    | null;
  const rows = Array.isArray(payload) ? payload : payload?.data;
  if (!Array.isArray(rows)) {
    return result('ok', '端点可达（模型列表格式无法解析，未校验模型名）', {
      latency_ms: latencyMs,
      model_available: null,
    });
  }
  const ids = rows.map((row) => String(row?.id ?? '')).filter(Boolean);
  const found = ids.some((id) => id === model);
  if (!found) {
    return result(
      'error',
      `端点可达，但模型列表里没有「${model}」（列表 ${ids.length} 个模型）`,
      {
        latency_ms: latencyMs,
        model_available: false,
        error_code: 'model_not_found',
        hint: '模型名可能写错或已下线：核对模型名（区分大小写），或在提供方控制台查看可用模型。',
      }
    );
  }
  return result('ok', `连通正常 · 模型可用（${ids.length} 个可用模型）`, {
    latency_ms: latencyMs,
    model_available: true,
  });
}

async function probeGeminiModels(
  apiKey: string,
  model: string,
  timeoutMs: number
): Promise<ExternalServiceCheck> {
  if (!apiKey) {
    return result('unconfigured', '未配置 GEMINI_API_KEY。', {
      hint: '如需 Gemini 引擎，在服务端环境文件配置 GEMINI_API_KEY（本机部署可忽略）。',
    });
  }
  const { response, error, latencyMs } = await fetchWithTimeout(
    'https://generativelanguage.googleapis.com/v1beta/models',
    { method: 'GET', headers: { Accept: 'application/json', 'x-goog-api-key': apiKey } },
    timeoutMs
  );
  if (error || !response) return error ?? result('error', '无响应', { latency_ms: latencyMs });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    return { ...classifyHttpFailure(response.status, body), latency_ms: latencyMs };
  }
  const payload = (await response.json().catch(() => null)) as
    | { models?: Array<{ name?: string }> }
    | null;
  const names = (payload?.models ?? [])
    .map((row) => String(row?.name ?? '').replace(/^models\//, ''))
    .filter(Boolean);
  const found = names.some((name) => name === model || name.startsWith(`${model}-`) || model.startsWith(`${name}-`));
  if (!found) {
    return result('error', `端点可达，但模型列表里没有「${model}」（列表 ${names.length} 个模型）`, {
      latency_ms: latencyMs,
      model_available: false,
      error_code: 'model_not_found',
      hint: '核对 GEMINI_CHAT_MODEL / GEMINI_EMBEDDING_MODEL 是否与可用模型一致。',
    });
  }
  return result('ok', `连通正常 · 模型可用（${names.length} 个可用模型）`, {
    latency_ms: latencyMs,
    model_available: true,
  });
}

async function probeUrlReachable(url: string, timeoutMs: number): Promise<ExternalServiceCheck> {
  if (!isAllowedProxyUrl(url)) {
    return result('error', '端点 URL 无效（需 http/https）。', {
      error_code: 'invalid_config',
      hint: '检查 SHIGUANG_S3_ENDPOINT。',
    });
  }
  const { response, error, latencyMs } = await fetchWithTimeout(
    url,
    { method: 'GET', headers: { Accept: '*/*' } },
    timeoutMs
  );
  if (error || !response) return error ?? result('error', '无响应', { latency_ms: latencyMs });
  if (response.status >= 500) {
    return result('error', `端点返回 HTTP ${response.status}`, {
      latency_ms: latencyMs,
      error_code: 'upstream_error',
      hint: '对象存储服务端错误：检查 MinIO / S3 服务状态。',
    });
  }
  // Any non-5xx answer (often 403 on the bucket root) proves connectivity.
  return result('ok', `端点可达（HTTP ${response.status}）`, { latency_ms: latencyMs, model_available: null });
}

function probeLocalCommand(command: string): ExternalServiceCheck {
  const executable = command.split(/\s+/)[0]?.replace(/^["']|["']$/g, '') ?? '';
  if (!executable) {
    return result('error', '命令字符串为空。', {
      error_code: 'invalid_config',
      hint: '检查对应的 SHIGUANG_*_CMD 环境变量。',
    });
  }
  try {
    fs.accessSync(executable, fs.constants.F_OK);
    return result('ok', '命令存在（本机工具，不联网探测）', {
      latency_ms: 0,
      model_available: null,
    });
  } catch {
    return result('error', `找不到可执行文件：${executable}`, {
      error_code: 'not_found',
      hint: '检查本机是否安装该工具，或修正 SHIGUANG_*_CMD 中的路径。',
    });
  }
}

async function probeOne(
  descriptor: ExternalServiceDescriptor,
  config: AIEngineConfig,
  timeoutMs: number
): Promise<ExternalServiceCheck> {
  if (!descriptor.configured) {
    return result('unconfigured', unconfiguredMessage(descriptor), {
      hint: unconfiguredHint(descriptor),
    });
  }
  const secret = secretFor(descriptor, config);
  switch (descriptor.probe) {
    case 'models':
      return probeModelsList(descriptor.base_url, secret, descriptor.model, timeoutMs);
    case 'gemini_models':
      return probeGeminiModels(secret, descriptor.model, timeoutMs);
    case 'url_reachable':
      return probeUrlReachable(descriptor.base_url, timeoutMs);
    case 'local':
      return probeLocalCommand(descriptor.command ?? descriptor.model);
    default:
      return result('skipped', '未定义探测方式。');
  }
}

function unconfiguredMessage(descriptor: ExternalServiceDescriptor): string {
  if (descriptor.kind === 'local') return '未配置。';
  if (descriptor.has_key) return '配置不完整。';
  return '未配置（缺少 key 或端点）。';
}

function unconfiguredHint(descriptor: ExternalServiceDescriptor): string {
  switch (descriptor.id) {
    case 'siliconflow_ocr':
    case 'siliconflow_embedding':
      return '在服务端本地环境文件（.env）填写 SILICONFLOW_API_KEY 后重启服务。';
    case 'chat_default':
      return '设置 AI_CHAT_BASE_URL / AI_CHAT_API_KEY / AI_CHAT_MODEL。';
    case 'embedding_default':
      return '设置 AI_EMBEDDING_BASE_URL / AI_EMBEDDING_MODEL（本机端点免密钥）。';
    case 'asr':
      return '设置 AI_ASR_BASE_URL / AI_ASR_MODEL（本地默认 http://localhost:8000/v1 · 需 SSH 隧道）。';
    case 'vision':
      return '视觉通道为可选增强：设置 AI_VISION_PROVIDER / AI_VISION_BASE_URL / AI_VISION_MODEL 启用。';
    case 'gemini_chat':
    case 'embedding_google':
      return '如需 Gemini 引擎，配置 GEMINI_API_KEY。';
    case 'blob_s3':
      return 'S3 模式需 SHIGUANG_S3_ENDPOINT / BUCKET / ACCESS_KEY_ID / SECRET_ACCESS_KEY。';
    default:
      return '按 .env.example 补齐该服务的配置后重启服务。';
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: Array<R | undefined> = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]!);
    }
  });
  await Promise.all(runners);
  return results as R[];
}

interface CacheEntry {
  fingerprint: string;
  at: number;
  payload: ExternalServicesHealth;
}

let cache: CacheEntry | null = null;

function fingerprintOf(
  config: AIEngineConfig,
  semanticChoice?: SemanticEmbeddingProviderChoice | null
): string {
  const descriptors = describeExternalServices(config, { semanticChoice });
  return JSON.stringify(
    descriptors.map((d) => [
      d.id,
      d.base_url,
      d.model,
      d.configured,
      d.has_key,
      maskSecret(secretFor(d, config)),
      d.command ?? '',
      d.semantic_role ?? '',
    ])
  );
}

export interface HealthCheckOptions {
  /** Force a re-probe (ignore the 5-minute cache). */
  refresh?: boolean;
  /** Probe only one service id (per-row「检测」button). */
  only?: string;
  /** Per-probe timeout override (tests). */
  timeoutMs?: number;
  /** Clock override (tests). */
  now?: number;
  /** Runtime semantic provider override from repo meta (settings switch). */
  semanticChoice?: SemanticEmbeddingProviderChoice | null;
}

/**
 * Runs (or serves from cache) the external services health check. Never
 * throws: an unexpected probe error becomes an `error` result for that row.
 */
export async function runExternalServicesHealth(
  options: HealthCheckOptions = {},
  config: AIEngineConfig = readAIEngineConfig()
): Promise<ExternalServicesHealth> {
  const timeoutMs =
    options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : SERVICE_PROBE_TIMEOUT_MS;
  const now = options.now ?? Date.now();
  const fingerprint = fingerprintOf(config, options.semanticChoice ?? null);

  if (
    !options.only &&
    !options.refresh &&
    cache &&
    cache.fingerprint === fingerprint &&
    now - cache.at < SERVICE_HEALTH_CACHE_MS
  ) {
    return { ...cache.payload, cached: true };
  }

  const resolvedSemantic = resolveSemanticProviders(config.semantic, options.semanticChoice);
  const semanticSummary: ExternalServicesHealth['semantic'] = {
    choice: resolvedSemantic.choice,
    configured_choice: resolvedSemantic.configured_choice,
    provider: resolvedSemantic.primary
      ? {
          id: resolvedSemantic.primary.id,
          label: resolvedSemantic.primary.label,
          model: resolvedSemantic.primary.model,
          min_similarity: resolvedSemantic.primary.min_similarity,
        }
      : null,
    fallback: resolvedSemantic.fallback
      ? {
          id: resolvedSemantic.fallback.id,
          label: resolvedSemantic.fallback.label,
          model: resolvedSemantic.fallback.model,
          min_similarity: resolvedSemantic.fallback.min_similarity,
        }
      : null,
    chain: resolvedSemantic.chain.map((p) => ({
      id: p.id,
      label: p.label,
      model: p.model,
      min_similarity: p.min_similarity,
    })),
  };

  const all = describeExternalServices(config, { semanticChoice: options.semanticChoice ?? null });
  const selected = options.only ? all.filter((d) => d.id === options.only) : all;
  if (options.only && selected.length === 0) {
    return {
      checked_at: new Date(now).toISOString(),
      duration_ms: 0,
      timeout_ms: timeoutMs,
      cached: false,
      semantic: semanticSummary,
      services: [],
    };
  }

  const started = Date.now();
  const checks = await mapWithConcurrency(selected, PROBE_CONCURRENCY, async (descriptor) => {
    try {
      return await probeOne(descriptor, config, timeoutMs);
    } catch (err) {
      return result('error', `探测异常：${truncate(err instanceof Error ? err.message : String(err), 160)}`, {
        error_code: 'probe_failed',
        hint: '稍后重试；若持续失败请检查服务端日志。',
      });
    }
  });
  const services: ExternalServiceResult[] = selected.map((descriptor, index) => ({
    ...descriptor,
    result: checks[index]!,
  }));
  const payload: ExternalServicesHealth = {
    checked_at: new Date(now).toISOString(),
    duration_ms: Date.now() - started,
    timeout_ms: timeoutMs,
    cached: false,
    semantic: semanticSummary,
    services,
  };

  if (options.only) {
    // Merge the single-row result back into the cached snapshot when present.
    if (cache && cache.fingerprint === fingerprint) {
      const byId = new Map(cache.payload.services.map((s) => [s.id, s]));
      for (const row of services) byId.set(row.id, row);
      cache = {
        fingerprint,
        at: now,
        payload: { ...cache.payload, checked_at: payload.checked_at, services: Array.from(byId.values()) },
      };
    }
  } else {
    cache = { fingerprint, at: now, payload };
  }
  return payload;
}

/** Test hook: clears the module-level health cache. */
export function clearExternalServicesCache(): void {
  cache = null;
}
