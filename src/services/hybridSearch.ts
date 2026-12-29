/**
 * Hybrid search client (owner requirement 8 + provider-switchable follow-up).
 *
 * `POST /api/ai/search` runs the server-side hybrid pipeline: lexical
 * inverted-index recall + semantic vector recall (provider-switchable: existing
 * `AI_EMBEDDING_*` WeMM service or SiliconFlow bge-m3), fused with RRF. When
 * semantic recall fails the server degrades to the next provider and finally to
 * lexical (`degraded: true` + `semantic.reason`). Only available on the server
 * repository (`usesHttpRepository()`); the IndexedDB escape hatch keeps lexical.
 */
import { authFetch } from './authToken';
import { usesHttpRepository } from '../adapters/repository';
import type { SearchResult } from '@shiguang/core';

export type SemanticStatusKind = 'ok' | 'skipped' | 'disabled' | 'unavailable' | 'empty_index';
export type SemanticEmbeddingProviderId = 'local' | 'siliconflow';
export type SemanticEmbeddingProviderChoice = 'auto' | SemanticEmbeddingProviderId;

export interface SemanticSearchMeta {
  status: SemanticStatusKind;
  provider?: SemanticEmbeddingProviderId;
  label?: string;
  model?: string;
  min_similarity?: number;
  fallback_used?: boolean;
  indexed?: number;
  candidates?: number;
  latency_ms?: number;
  reason?: string;
  hint?: string;
}

export interface HybridSearchResponse {
  results: SearchResult[];
  mode: 'hybrid' | 'lexical';
  degraded: boolean;
  semantic: SemanticSearchMeta;
}

export interface SemanticProviderStatus {
  id: SemanticEmbeddingProviderId;
  label: string;
  model: string;
  base_url: string;
  dimension: number;
  min_similarity: number;
  configured: boolean;
  indexed: number;
}

export interface SemanticIndexStatus {
  enabled: boolean;
  choice: SemanticEmbeddingProviderChoice;
  configured_choice: SemanticEmbeddingProviderChoice;
  override: SemanticEmbeddingProviderChoice | null;
  provider: SemanticProviderStatus | null;
  fallback: SemanticProviderStatus | null;
  chain: SemanticProviderStatus[];
  model: string;
  base_url: string;
  dimension: number;
  total_active: number;
  indexed: number;
  pending: number;
  running: boolean;
  last_error: string | null;
  last_indexed_at: string | null;
}

/** True when the server hybrid endpoint can serve this deployment's data. */
export function serverHybridSearchAvailable(): boolean {
  return usesHttpRepository();
}

export interface HybridSearchOptions {
  /** `includeHistory` matches the lexical `onQuery` option (raw input recall). */
  includeHistory?: boolean;
  specUrn?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export async function searchHybrid(
  term: string,
  options: HybridSearchOptions = {}
): Promise<HybridSearchResponse> {
  const doFetch = options.fetchImpl ?? fetch;
  const response = await authFetch(
    '/api/ai/search',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        term,
        ...(options.includeHistory ? { include_history: true } : {}),
        ...(options.specUrn ? { spec_urn: options.specUrn } : {}),
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    },
    doFetch
  );
  const data = (await response.json().catch(() => null)) as
    | (Partial<HybridSearchResponse> & { error?: string })
    | null;
  if (!response.ok || !data || !Array.isArray(data.results)) {
    throw new Error(data?.error || `混合检索失败：HTTP ${response.status}`);
  }
  const semantic = (data.semantic ?? { status: 'disabled' }) as SemanticSearchMeta;
  return {
    results: data.results as SearchResult[],
    mode: data.mode === 'hybrid' ? 'hybrid' : 'lexical',
    degraded: data.degraded === true,
    semantic,
  };
}

function normalizeProviderStatus(raw: unknown): SemanticProviderStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<SemanticProviderStatus>;
  if (row.id !== 'local' && row.id !== 'siliconflow') return null;
  return {
    id: row.id,
    label: row.label ?? row.id,
    model: row.model ?? '',
    base_url: row.base_url ?? '',
    dimension: row.dimension ?? 0,
    min_similarity: row.min_similarity ?? 0,
    configured: row.configured === true,
    indexed: row.indexed ?? 0,
  };
}

function normalizeChoice(raw: unknown): SemanticEmbeddingProviderChoice {
  return raw === 'local' || raw === 'siliconflow' || raw === 'auto' ? raw : 'auto';
}

function normalizeStatus(data: Partial<SemanticIndexStatus>): SemanticIndexStatus {
  const provider = normalizeProviderStatus(data.provider);
  return {
    enabled: data.enabled === true,
    choice: normalizeChoice(data.choice),
    configured_choice: normalizeChoice(data.configured_choice),
    override:
      data.override === 'local' || data.override === 'siliconflow' || data.override === 'auto'
        ? data.override
        : null,
    provider,
    fallback: normalizeProviderStatus(data.fallback),
    chain: Array.isArray(data.chain)
      ? data.chain.map(normalizeProviderStatus).filter((p): p is SemanticProviderStatus => Boolean(p))
      : [],
    model: data.model ?? provider?.model ?? '',
    base_url: data.base_url ?? provider?.base_url ?? '',
    dimension: data.dimension ?? provider?.dimension ?? 0,
    total_active: data.total_active ?? 0,
    indexed: data.indexed ?? provider?.indexed ?? 0,
    pending: data.pending ?? 0,
    running: data.running === true,
    last_error: data.last_error ?? null,
    last_indexed_at: data.last_indexed_at ?? null,
  };
}

export async function fetchSemanticStatus(
  options: { fetchImpl?: typeof fetch } = {}
): Promise<SemanticIndexStatus> {
  const doFetch = options.fetchImpl ?? fetch;
  const response = await authFetch('/api/ai/semantic/status', { method: 'GET' }, doFetch);
  const data = (await response.json().catch(() => null)) as
    | (Partial<SemanticIndexStatus> & { error?: string })
    | null;
  if (!response.ok || !data) {
    throw new Error(data?.error || `读取语义索引状态失败：HTTP ${response.status}`);
  }
  return normalizeStatus(data);
}

export async function reindexSemantic(
  force = true,
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{ ok: true; queued: number; status: SemanticIndexStatus }> {
  const doFetch = options.fetchImpl ?? fetch;
  const response = await authFetch(
    '/api/ai/semantic/reindex',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    },
    doFetch
  );
  const data = (await response.json().catch(() => null)) as
    | { ok?: boolean; queued?: number; status?: Partial<SemanticIndexStatus>; error?: string }
    | null;
  if (!response.ok || !data || data.ok !== true) {
    throw new Error(data?.error || `重建语义索引失败：HTTP ${response.status}`);
  }
  return {
    ok: true,
    queued: data.queued ?? 0,
    status: normalizeStatus(data.status ?? {}),
  };
}

/**
 * Switches the semantic embedding provider (`auto` | `local` | `siliconflow`).
 * Server-side this persists the choice and invalidates vectors from the old
 * model space (re-queued for re-embedding).
 */
export async function setSemanticProvider(
  provider: SemanticEmbeddingProviderChoice,
  options: { fetchImpl?: typeof fetch } = {}
): Promise<{ ok: true; choice: SemanticEmbeddingProviderChoice; queued: number; status: SemanticIndexStatus }> {
  const doFetch = options.fetchImpl ?? fetch;
  const response = await authFetch(
    '/api/ai/semantic/provider',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider }),
    },
    doFetch
  );
  const data = (await response.json().catch(() => null)) as
    | {
        ok?: boolean;
        choice?: SemanticEmbeddingProviderChoice;
        queued?: number;
        status?: Partial<SemanticIndexStatus>;
        error?: string;
      }
    | null;
  if (!response.ok || !data || data.ok !== true) {
    throw new Error(data?.error || `切换语义 provider 失败：HTTP ${response.status}`);
  }
  return {
    ok: true,
    choice: normalizeChoice(data.choice),
    queued: data.queued ?? 0,
    status: normalizeStatus(data.status ?? {}),
  };
}
