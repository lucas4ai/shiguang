/**
 * Semantic (hybrid) search index + service (owner requirement 8 + follow-up).
 *
 * Provider-switchable embedding layer:
 * - `local` — the existing `AI_EMBEDDING_*` service (WeMM, preferred when configured);
 * - `siliconflow` — SiliconFlow `BAAI/bge-m3`.
 * `AI_SEMANTIC_EMBEDDING_PROVIDER=auto|local|siliconflow` (or a runtime override
 * stored in repo meta `semantic_provider_v1` from the settings UI) chooses the
 * primary; the other configured provider stays as the query-time fallback, so
 * the degradation chain is `local 失败 → siliconflow → 关键词`.
 *
 * Storage: the existing `embeddings` collection of the server repo
 * (`SHIGUANG_DATA_DIR/embeddings.json`), one row per object carrying
 * `provider` + `model` + `dimension` + `content_hash`. Vectors are NEVER
 * compared across spaces: a query vector is only ranked against rows produced
 * by the same provider + model (+ matching dimension). Switching provider or
 * model invalidates stale rows automatically (they no longer match the primary
 * space → re-queued and re-embedded; manual rebuild via the reindex endpoint).
 *
 * Lifecycle:
 * - incremental: `ServerRepository` notifies `notify()` after every search-doc
 *   write (create / edit) and removal (soft delete / purge / hard delete);
 * - backfill / rebuild: `backfill()` scans active objects and queues every
 *   missing / stale vector; runs at boot and on provider change / manual reindex;
 * - degradation: any embedding failure returns lexical results (or the next
 *   provider's space if it has vectors) + `semantic.status = 'unavailable'`;
 *   failures cool down 30s so a dead endpoint is not hammered per keystroke.
 */
import crypto from 'crypto';
import {
  buildEmbeddingText,
  rankByCosineSimilarity,
  rrfMerge,
  vectorSearchAllowed,
  type ObjectEmbedding,
  type SearchDoc,
  type SearchResult,
  type ShiguangObject,
} from '../../packages/core/src/index';
import {
  readAIEngineConfig,
  type SemanticEmbeddingProviderChoice,
  type SemanticEmbeddingProviderId,
} from './config';
import {
  normalizeSemanticProviderChoice,
  resolveSemanticProviders,
  rowMatchesProvider,
  type ResolvedSemanticProviders,
  type SemanticEmbeddingProvider,
} from './embedding-providers';

/** Repo meta key holding the runtime provider choice from the settings UI. */
export const SEMANTIC_PROVIDER_META_KEY = 'semantic_provider_v1';

/** Minimal repository surface the semantic index needs (ServerRepository). */
export interface SemanticRepo {
  query(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<SearchResult[]>;
  getDoc(objectId: string): Promise<SearchDoc | null>;
  getObject(objectId: string): Promise<ShiguangObject | null>;
  listObjects(): Promise<ShiguangObject[]>;
  listEmbeddings(): Promise<ObjectEmbedding[]>;
  getEmbedding(objectId: string): Promise<ObjectEmbedding | null>;
  putEmbedding(record: ObjectEmbedding): Promise<void>;
  deleteEmbedding(objectId: string): Promise<void>;
  getMeta?<T>(key: string): Promise<T | null>;
  setMeta?<T>(key: string, value: T): Promise<void>;
  setSearchDocListener?(
    listener: (event: { object_id: string; removed: boolean; reset?: boolean }) => void
  ): void;
}

export type SemanticStatusKind = 'ok' | 'skipped' | 'disabled' | 'unavailable' | 'empty_index';

export interface SemanticSearchMeta {
  status: SemanticStatusKind;
  /** Provider that produced the query vector for this search. */
  provider?: SemanticEmbeddingProviderId;
  label?: string;
  model?: string;
  /** Cosine floor applied for that provider. */
  min_similarity?: number;
  /** True when the primary provider failed and a fallback space answered. */
  fallback_used?: boolean;
  /** Vectors scanned for this query (in the answering provider's space). */
  indexed?: number;
  /** Semantic hits that entered the fused ranking. */
  candidates?: number;
  latency_ms?: number;
  /** Human-readable degradation reason (shown in the search page hint). */
  reason?: string;
  hint?: string;
}

export interface HybridSearchResponse {
  results: SearchResult[];
  mode: 'hybrid' | 'lexical';
  /** True when semantic recall was expected but failed → lexical-only fallback. */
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
  /** Vectors currently indexed in this provider's space. */
  indexed: number;
}

export interface SemanticIndexStatus {
  enabled: boolean;
  /** Choice that currently drives ordering (meta override wins over env). */
  choice: SemanticEmbeddingProviderChoice;
  configured_choice: SemanticEmbeddingProviderChoice;
  override: SemanticEmbeddingProviderChoice | null;
  /** Active primary provider (null when none configured). */
  provider: SemanticProviderStatus | null;
  fallback: SemanticProviderStatus | null;
  chain: SemanticProviderStatus[];
  /** Flat primary fields kept for older consumers. */
  model: string;
  base_url: string;
  dimension: number;
  total_active: number;
  /** Vectors indexed in the active primary provider's space. */
  indexed: number;
  pending: number;
  running: boolean;
  last_error: string | null;
  last_indexed_at: string | null;
}

/** Flush batch size per pump (embedding requests are chunked further inside). */
const FLUSH_BATCH = 32;
/** After a failed upstream call, wait this long before trying again. */
const FAILURE_COOLDOWN_MS = 30_000;
/** Query embedding LRU size (hybrid search fires twice per keystroke: main + history count). */
const QUERY_CACHE_MAX = 64;

function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export class SemanticSearchService {
  private readonly pending = new Set<string>();
  private readonly pendingRemovals = new Set<string>();
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private cooldownUntil = 0;
  private lastError: string | null = null;
  private lastIndexedAt: string | null = null;
  private attached = false;
  private lastSpaceKey: string | null = null;
  private readonly queryCache = new Map<string, number[]>();

  constructor(private readonly repo: SemanticRepo) {}

  /** Wires the repo's search-doc listener and kicks off the startup backfill. */
  attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.repo.setSearchDocListener?.((event) => this.notify(event));
    const config = readAIEngineConfig().semantic;
    if (config.enabled) {
      // Background scan; never blocks boot or request handling.
      setTimeout(() => {
        void this.backfill(false).catch(() => undefined);
      }, 0);
    }
  }

  notify(event: { object_id: string; removed: boolean; reset?: boolean }): void {
    if (event.reset) {
      this.pending.clear();
      this.pendingRemovals.clear();
      void this.backfill(true).catch(() => undefined);
      return;
    }
    if (!event.object_id) return;
    if (event.removed) {
      this.pending.delete(event.object_id);
      this.pendingRemovals.add(event.object_id);
    } else {
      this.pendingRemovals.delete(event.object_id);
      this.pending.add(event.object_id);
    }
    this.schedule();
  }

  private schedule(delay = 30): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().catch(() => undefined);
    }, delay);
    // Never keep a test / node process alive just for index bookkeeping.
    this.timer.unref?.();
  }

  private async readOverride(): Promise<SemanticEmbeddingProviderChoice | null> {
    if (!this.repo.getMeta) return null;
    try {
      const raw = await this.repo.getMeta<string>(SEMANTIC_PROVIDER_META_KEY);
      return normalizeSemanticProviderChoice(raw);
    } catch {
      return null;
    }
  }

  private async resolve(): Promise<ResolvedSemanticProviders> {
    return resolveSemanticProviders(readAIEngineConfig().semantic, await this.readOverride());
  }

  /**
   * Detects a provider/model switch (env change or UI override): drops cached
   * query vectors and queues every stale row for re-embedding under the new
   * primary space — old vectors are invalidated instead of being mixed.
   */
  private syncProviderChoice(resolved: ResolvedSemanticProviders): void {
    const key = resolved.primary ? resolved.primary.space : 'none';
    const changed = this.lastSpaceKey !== null && this.lastSpaceKey !== key;
    this.lastSpaceKey = key;
    if (!changed) return;
    this.queryCache.clear();
    this.cooldownUntil = 0;
    this.lastError = null;
    void this.backfill(false).catch(() => undefined);
  }

  /**
   * Scans active objects and queues every missing / stale embedding (missing,
   * different provider/model/dimension than the primary, or changed content).
   * Returns how many object ids were queued.
   */
  async backfill(force: boolean): Promise<number> {
    const resolved = await this.resolve();
    if (!resolved.primary) return 0;
    this.syncProviderChoice(resolved);
    const primary = resolved.primary;
    const [objects, embeddings] = await Promise.all([
      this.repo.listObjects(),
      this.repo.listEmbeddings(),
    ]);
    const byId = new Map(embeddings.map((row) => [row.object_id, row]));
    const active = objects.filter((obj) => !obj.deleted_at && !obj.purged_at);
    const activeIds = new Set(active.map((obj) => obj.object_id));

    // Drop vectors whose object is gone.
    for (const row of embeddings) {
      if (!activeIds.has(row.object_id)) this.pendingRemovals.add(row.object_id);
    }

    let queued = 0;
    for (const obj of active) {
      if (!vectorSearchAllowed(obj.privacy)) continue;
      const doc = await this.repo.getDoc(obj.object_id);
      if (!doc) continue;
      const text = buildEmbeddingText(doc, readAIEngineConfig().semantic.max_chars);
      if (!text) continue;
      const stored = byId.get(obj.object_id);
      if (
        !force &&
        stored &&
        rowMatchesProvider(stored, primary) &&
        stored.content_hash === sha256Hex(text)
      ) {
        continue;
      }
      this.pending.add(obj.object_id);
      queued += 1;
    }
    this.schedule(10);
    return queued;
  }

  private async flush(): Promise<void> {
    if (this.running) return;
    const config = readAIEngineConfig().semantic;
    const resolved = await this.resolve();
    if (!config.enabled || !resolved.primary) {
      this.pending.clear();
      this.pendingRemovals.clear();
      return;
    }
    this.syncProviderChoice(resolved);
    if (Date.now() < this.cooldownUntil) return;

    const primary = resolved.primary;
    this.running = true;
    try {
      // 1) Clean up vectors of removed / purged objects.
      for (const id of Array.from(this.pendingRemovals)) {
        try {
          await this.repo.deleteEmbedding(id);
        } catch {
          // best effort cleanup; a stale row is ignored at query time
        }
        this.pendingRemovals.delete(id);
      }

      if (this.pending.size === 0) return;
      const batch = Array.from(this.pending).slice(0, FLUSH_BATCH);
      const need: Array<{ object_id: string; text: string; hash: string }> = [];

      for (const objectId of batch) {
        const doc = await this.repo.getDoc(objectId);
        const obj = await this.repo.getObject(objectId);
        if (!doc || !obj || obj.deleted_at || obj.purged_at || !vectorSearchAllowed(obj.privacy)) {
          this.pending.delete(objectId);
          if (!doc || !obj) this.pendingRemovals.add(objectId);
          continue;
        }
        const text = buildEmbeddingText(doc, config.max_chars);
        const hash = sha256Hex(text);
        const stored = await this.repo.getEmbedding(objectId);
        if (
          stored &&
          rowMatchesProvider(stored, primary) &&
          stored.content_hash === hash
        ) {
          this.pending.delete(objectId);
          continue;
        }
        need.push({ object_id: objectId, text, hash });
      }

      if (need.length === 0) return;

      // 2) Embed with the chain in order (primary → fallback). Rows record the
      //    provider/model that actually produced them, so query ranking only
      //    ever compares vectors from the same space.
      let used: { provider: SemanticEmbeddingProvider; vectors: number[][]; model: string } | null = null;
      let lastFailure: { message: string } | null = null;
      for (const provider of resolved.chain) {
        const outcome = await provider.embed(need.map((item) => item.text || ' '));
        if (outcome.ok) {
          used = { provider, vectors: outcome.vectors, model: outcome.model };
          break;
        }
        lastFailure = { message: outcome.message };
      }
      if (!used) {
        this.lastError = lastFailure?.message ?? '语义向量服务不可用';
        this.cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
        // Keep ids pending: the next notify / manual reindex retries them.
        return;
      }

      const nowIso = new Date().toISOString();
      for (let i = 0; i < need.length; i += 1) {
        const item = need[i]!;
        const vector = used.vectors[i];
        if (!Array.isArray(vector) || vector.length === 0) continue;
        await this.repo.putEmbedding({
          object_id: item.object_id,
          vector,
          provider: used.provider.id,
          model: used.model,
          dimension: vector.length,
          updated_at: nowIso,
          content_hash: item.hash,
        });
        this.pending.delete(item.object_id);
      }
      this.lastIndexedAt = nowIso;
      this.lastError = null;
      this.cooldownUntil = 0;
    } finally {
      this.running = false;
      if (this.pending.size > 0 && Date.now() >= this.cooldownUntil) {
        this.schedule(10);
      }
    }
  }

  /** Manually (re)builds the semantic index under the active provider. */
  async reindex(force = true): Promise<number> {
    this.cooldownUntil = 0;
    this.queryCache.clear();
    return this.backfill(force);
  }

  /**
   * Persists a runtime provider choice (`auto` | `local` | `siliconflow`) in
   * repo meta and queues a rebuild of every stale vector. Returns queue count.
   */
  async setProviderChoice(raw: unknown): Promise<{ choice: SemanticEmbeddingProviderChoice; queued: number }> {
    const choice = normalizeSemanticProviderChoice(raw);
    if (!choice) {
      throw new Error('provider 只能是 auto / local / siliconflow。');
    }
    if (!this.repo.setMeta) {
      throw new Error('当前仓储不支持保存 provider 选择。');
    }
    await this.repo.setMeta(SEMANTIC_PROVIDER_META_KEY, choice);
    this.lastSpaceKey = null;
    this.cooldownUntil = 0;
    this.lastError = null;
    this.queryCache.clear();
    const queued = await this.backfill(false);
    return { choice, queued };
  }

  async status(): Promise<SemanticIndexStatus> {
    const config = readAIEngineConfig().semantic;
    const resolved = await this.resolve();
    this.syncProviderChoice(resolved);
    const [objects, embeddings] = await Promise.all([
      this.repo.listObjects(),
      this.repo.listEmbeddings(),
    ]);
    const eligibleIds = new Set(
      objects
        .filter((obj) => !obj.deleted_at && !obj.purged_at && vectorSearchAllowed(obj.privacy))
        .map((obj) => obj.object_id)
    );
    const allProviders = [resolved.primary, resolved.fallback].filter(
      (p): p is SemanticEmbeddingProvider => Boolean(p)
    );
    // Also count spaces that exist in storage but are no longer in the chain
    // (e.g. rows left over after a provider switch, before re-embedding finishes).
    const extraIds = new Set<string>();
    for (const row of embeddings) {
      const known = allProviders.some((p) => rowMatchesProvider(row, p));
      if (!known && row.provider) extraIds.add(`${row.provider}::${row.model}`);
    }
    const statusOf = (provider: SemanticEmbeddingProvider): SemanticProviderStatus => ({
      id: provider.id,
      label: provider.label,
      model: provider.model,
      base_url: provider.base_url,
      dimension: provider.dimension,
      min_similarity: provider.min_similarity,
      configured: provider.configured,
      indexed: embeddings.filter(
        (row) => eligibleIds.has(row.object_id) && rowMatchesProvider(row, provider)
      ).length,
    });
    const primaryStatus = resolved.primary ? statusOf(resolved.primary) : null;
    const fallbackStatus = resolved.fallback ? statusOf(resolved.fallback) : null;
    return {
      enabled: config.enabled,
      choice: resolved.choice,
      configured_choice: resolved.configured_choice,
      override: resolved.override,
      provider: primaryStatus,
      fallback: fallbackStatus,
      chain: resolved.chain.map(statusOf),
      model: primaryStatus?.model ?? '',
      base_url: primaryStatus?.base_url ?? '',
      dimension: primaryStatus?.dimension ?? 0,
      total_active: eligibleIds.size,
      indexed: primaryStatus?.indexed ?? 0,
      pending: this.pending.size + this.pendingRemovals.size,
      running: this.running,
      last_error: this.lastError,
      last_indexed_at: this.lastIndexedAt,
    };
  }

  private rememberQuery(key: string, vector: number[]): void {
    if (this.queryCache.size >= QUERY_CACHE_MAX) {
      const oldest = this.queryCache.keys().next().value;
      if (oldest !== undefined) this.queryCache.delete(oldest);
    }
    this.queryCache.set(key, vector);
  }

  /**
   * Hybrid search: lexical inverted-index recall + semantic vector recall from
   * the first provider in the chain whose space actually yields results,
   * fused with RRF (k=60). Empty queries stay lexical (browse mode).
   *
   * Degradation chain: primary (local) fails or has no vectors → fallback
   * (siliconflow) → keyword only (`degraded: true` when every provider errored,
   * `empty_index` when services answered but nothing has been embedded yet).
   */
  async search(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<HybridSearchResponse> {
    const config = readAIEngineConfig().semantic;
    const trimmed = (term ?? '').trim();
    const lexical = await this.repo.query(term, options);

    if (!trimmed) {
      return {
        results: lexical,
        mode: 'lexical',
        degraded: false,
        semantic: { status: 'skipped' },
      };
    }
    const resolved = await this.resolve();
    if (resolved.chain.length === 0) {
      return {
        results: lexical,
        mode: 'lexical',
        degraded: false,
        semantic: {
          status: 'disabled',
          model: config.siliconflow.model,
          reason: '语义检索未配置（缺少 AI_EMBEDDING_* 与 SILICONFLOW_API_KEY）',
        },
      };
    }
    this.syncProviderChoice(resolved);

    const started = Date.now();
    let lastFailure: { message: string; hint: string } | null = null;
    let embeddingsCache: ObjectEmbedding[] | null = null;
    let anySpaceEmpty = false;

    for (const provider of resolved.chain) {
      const key = `${provider.space}::${trimmed}`;
      let queryVector = this.queryCache.get(key);
      if (!queryVector) {
        const outcome = await provider.embed([trimmed]);
        if (!outcome.ok) {
          lastFailure = { message: outcome.message, hint: outcome.hint };
          continue;
        }
        queryVector = outcome.vectors[0] ?? [];
        if (queryVector.length > 0) this.rememberQuery(key, queryVector);
      }
      if (queryVector.length === 0) {
        anySpaceEmpty = true;
        continue;
      }

      if (!embeddingsCache) embeddingsCache = await this.repo.listEmbeddings();
      const candidates = embeddingsCache
        .filter((row) => rowMatchesProvider(row, provider, queryVector!.length))
        .map((row) => ({ object_id: row.object_id, embedding: row.vector }));

      if (candidates.length === 0) {
        anySpaceEmpty = true;
        continue;
      }

      const ranked = rankByCosineSimilarity(queryVector, candidates, {
        minSimilarity: provider.min_similarity,
        limit: config.top_k,
      });

      const semanticHits: SearchResult[] = [];
      for (const hit of ranked) {
        const doc = await this.repo.getDoc(hit.object_id);
        if (!doc) continue;
        const obj = await this.repo.getObject(hit.object_id);
        if (!obj || obj.deleted_at || obj.purged_at || !vectorSearchAllowed(obj.privacy)) continue;
        if (options?.specUrn && doc.spec_urn !== options.specUrn) continue;
        semanticHits.push({
          ...doc,
          score: hit.similarity,
          matched_fields: [],
          semantic_similarity: hit.similarity,
          match_source: 'semantic',
        });
      }

      const results = rrfMerge(lexical, semanticHits, 60);
      const fallbackUsed = resolved.primary ? provider.id !== resolved.primary.id : false;
      return {
        results,
        mode: 'hybrid',
        degraded: false,
        semantic: {
          status: 'ok',
          provider: provider.id,
          label: provider.label,
          model: provider.model,
          min_similarity: provider.min_similarity,
          fallback_used: fallbackUsed,
          indexed: candidates.length,
          candidates: semanticHits.length,
          latency_ms: Date.now() - started,
        },
      };
    }

    const primary = resolved.primary!;
    if (lastFailure) {
      this.cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
      this.lastError = lastFailure.message;
      return {
        results: lexical,
        mode: 'lexical',
        degraded: true,
        semantic: {
          status: 'unavailable',
          provider: primary.id,
          label: primary.label,
          model: primary.model,
          latency_ms: Date.now() - started,
          reason: lastFailure.message,
          hint: lastFailure.hint,
        },
      };
    }
    return {
      results: lexical,
      mode: 'lexical',
      degraded: false,
      semantic: {
        status: 'empty_index',
        provider: primary.id,
        label: primary.label,
        model: primary.model,
        indexed: 0,
        latency_ms: Date.now() - started,
        reason: anySpaceEmpty
          ? `语义索引尚未在「${primary.label}」空间回填（后台构建中）`
          : '语义索引尚未回填（后台构建中）',
      },
    };
  }
}

const services = new WeakMap<object, SemanticSearchService>();

export function getSemanticService(repo: SemanticRepo): SemanticSearchService {
  let service = services.get(repo);
  if (!service) {
    service = new SemanticSearchService(repo);
    services.set(repo, service);
  }
  return service;
}

/**
 * Attaches the search-doc listener + startup backfill to a repository.
 * Called explicitly by `server.ts` (boot) and lazily by the semantic routes,
 * so tests that construct a repository without semantic env never go online.
 */
export function attachSemanticIndex(repo: SemanticRepo): SemanticSearchService {
  const service = getSemanticService(repo);
  service.attach();
  return service;
}
