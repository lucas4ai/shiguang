/**
 * Hybrid search client (owner requirement 8).
 *
 * `POST /api/ai/search` runs the server-side hybrid pipeline: lexical
 * inverted-index recall + semantic vector recall (SiliconFlow BAAI/bge-m3),
 * fused with RRF. When semantic recall fails the server degrades to lexical
 * and reports `degraded: true` + `semantic.reason` so the search page can hint
 * without breaking results. Only available on the server repository
 * (`usesHttpRepository()`); the IndexedDB escape hatch keeps the lexical path.
 */
import { authFetch } from './authToken';
import { usesHttpRepository } from '../adapters/repository';
import type { SearchResult } from '@shiguang/core';

export type SemanticStatusKind = 'ok' | 'skipped' | 'disabled' | 'unavailable' | 'empty_index';

export interface SemanticSearchMeta {
  status: SemanticStatusKind;
  model?: string;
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

export interface SemanticIndexStatus {
  enabled: boolean;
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
  return {
    enabled: data.enabled === true,
    model: data.model ?? '',
    base_url: data.base_url ?? '',
    dimension: data.dimension ?? 0,
    total_active: data.total_active ?? 0,
    indexed: data.indexed ?? 0,
    pending: data.pending ?? 0,
    running: data.running === true,
    last_error: data.last_error ?? null,
    last_indexed_at: data.last_indexed_at ?? null,
  };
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
    | { ok?: boolean; queued?: number; status?: SemanticIndexStatus; error?: string }
    | null;
  if (!response.ok || !data || data.ok !== true) {
    throw new Error(data?.error || `重建语义索引失败：HTTP ${response.status}`);
  }
  return {
    ok: true,
    queued: data.queued ?? 0,
    status: (data.status ?? {}) as SemanticIndexStatus,
  };
}
