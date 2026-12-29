/**
 * 外部服务健康检查客户端（需求 10）。
 *
 * 调用 `GET /api/ai/services/health`（服务端逐项轻量探测，5s 超时 / 并发 3 /
 * 5 分钟缓存；`refresh=1` 强制重探，`only=<id>` 只探单项）。
 *
 * 浏览器侧再缓存一份 10 分钟（localStorage），所以设置页刷新 / 重新打开时
 * 不会每次都打外部 API：命中缓存只刷新「最近检测时间」展示，点「一键检测」
 * 才会真正重探。响应里只有掩码 key，绝不含明文。
 */
import { authFetch } from './authToken';

export type ExternalServiceKind =
  | 'llm'
  | 'embedding'
  | 'ocr'
  | 'asr'
  | 'vision'
  | 'storage'
  | 'local';

export type ExternalServiceStatus = 'ok' | 'error' | 'unconfigured' | 'skipped';

export interface ExternalServiceResult {
  id: string;
  name: string;
  purpose: string;
  kind: ExternalServiceKind;
  base_url: string;
  model: string;
  configured: boolean;
  has_key: boolean;
  key_masked: string;
  key_source: 'none' | 'server_env' | 'gemini_env' | 'loopback';
  probe: string;
  command?: string;
  /** Semantic embedding role: active primary / query-time fallback. */
  semantic_role?: 'active' | 'fallback';
  min_similarity?: number;
  result: {
    status: ExternalServiceStatus;
    latency_ms: number | null;
    model_available: boolean | null;
    error_code?: string;
    message: string;
    hint?: string;
    checked_at: string;
  };
}

export interface ExternalServicesSemanticSummary {
  choice: 'auto' | 'local' | 'siliconflow';
  configured_choice: 'auto' | 'local' | 'siliconflow';
  provider: { id: string; label: string; model: string; min_similarity: number } | null;
  fallback: { id: string; label: string; model: string; min_similarity: number } | null;
  chain: Array<{ id: string; label: string; model: string; min_similarity: number }>;
}

export interface ExternalServicesHealth {
  checked_at: string;
  duration_ms: number;
  timeout_ms: number;
  cached: boolean;
  /** Which semantic embedding provider is active + the degradation chain. */
  semantic?: ExternalServicesSemanticSummary;
  services: ExternalServiceResult[];
}

export const SERVICE_HEALTH_CACHE_KEY = 'shiguang_service_health_v1';
export const SERVICE_HEALTH_CLIENT_TTL_MS = 10 * 60_000;

interface StoredCache {
  savedAt: number;
  health: ExternalServicesHealth;
}

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadCachedServiceHealth(
  now = Date.now()
): { health: ExternalServicesHealth; ageMs: number } | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(SERVICE_HEALTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCache;
    if (!parsed || typeof parsed.savedAt !== 'number' || !parsed.health?.services) return null;
    const ageMs = now - parsed.savedAt;
    if (ageMs < 0 || ageMs > SERVICE_HEALTH_CLIENT_TTL_MS) return null;
    return { health: parsed.health, ageMs };
  } catch {
    return null;
  }
}

export function saveCachedServiceHealth(health: ExternalServicesHealth, now = Date.now()): void {
  const store = storage();
  if (!store) return;
  try {
    const payload: StoredCache = { savedAt: now, health };
    store.setItem(SERVICE_HEALTH_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // quota / private mode: cache is best-effort
  }
}

export function clearCachedServiceHealth(): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(SERVICE_HEALTH_CACHE_KEY);
  } catch {
    // ignore
  }
}

export interface FetchServiceHealthOptions {
  refresh?: boolean;
  only?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function fetchServiceHealth(
  options: FetchServiceHealthOptions = {}
): Promise<ExternalServicesHealth> {
  const params = new URLSearchParams();
  if (options.refresh) params.set('refresh', '1');
  if (options.only) params.set('only', options.only);
  const query = params.toString();
  const doFetch = options.fetchImpl ?? fetch;
  const response = await authFetch(
    `/api/ai/services/health${query ? `?${query}` : ''}`,
    { method: 'GET', signal: AbortSignal.timeout(options.timeoutMs ?? 30_000) },
    doFetch
  );
  const data = (await response.json().catch(() => null)) as
    | (Partial<ExternalServicesHealth> & { error?: string })
    | null;
  if (!response.ok || !data || !Array.isArray(data.services)) {
    throw new Error(data?.error || `读取外部服务状态失败：HTTP ${response.status}`);
  }
  return {
    checked_at: data.checked_at ?? new Date().toISOString(),
    duration_ms: data.duration_ms ?? 0,
    timeout_ms: data.timeout_ms ?? 5000,
    cached: data.cached === true,
    ...(data.semantic ? { semantic: data.semantic } : {}),
    services: data.services as ExternalServiceResult[],
  };
}

/** Merges a single-row probe result into an existing snapshot. */
export function mergeServiceHealthRow(
  health: ExternalServicesHealth,
  row: ExternalServiceResult
): ExternalServicesHealth {
  const exists = health.services.some((s) => s.id === row.id);
  return {
    ...health,
    checked_at: row.result.checked_at || health.checked_at,
    services: exists
      ? health.services.map((s) => (s.id === row.id ? row : s))
      : [...health.services, row],
  };
}
