/**
 * Semantic (hybrid) search index + service (owner requirement 8).
 *
 * Storage: reuses the existing `embeddings` collection of the server repo
 * (`SHIGUANG_DATA_DIR/embeddings.json`), i.e. one `ObjectEmbedding` row per
 * object with the content hash it was built from. No vector DB: brute-force
 * cosine in JS is single-digit milliseconds for a few thousand 1024-dim rows
 * (scale ceiling documented in docs/adr/003-retrieval.md §6).
 *
 * Index lifecycle:
 * - incremental: `ServerRepository` notifies `notify()` after every search-doc
 *   write (create / edit) and removal (soft delete / purge / hard delete);
 * - backfill / rebuild: `backfill()` scans active objects and queues every
 *   missing or stale vector; runs at boot (`attachSemanticIndex`) and on the
 *   manual reindex endpoint;
 * - degradation: any embedding failure returns lexical results + a typed
 *   `semantic.status = 'unavailable'` reason so SearchView can show a hint;
 *   the failure is remembered with a cooldown so a dead endpoint is not
 *   hammered on every keystroke.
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
import { readAIEngineConfig, type SemanticSearchConfig } from './config';
import { embedWithSemanticEngine } from './embeddings';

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
  setSearchDocListener?(
    listener: (event: { object_id: string; removed: boolean; reset?: boolean }) => void
  ): void;
}

export type SemanticStatusKind = 'ok' | 'skipped' | 'disabled' | 'unavailable' | 'empty_index';

export interface SemanticSearchMeta {
  status: SemanticStatusKind;
  model?: string;
  /** Vectors scanned for this query. */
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

  /**
   * Scans active objects and queues every missing / stale embedding. Returns
   * how many object ids were queued.
   */
  async backfill(force: boolean): Promise<number> {
    const config = readAIEngineConfig().semantic;
    if (!config.enabled) return 0;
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
      const text = buildEmbeddingText(doc, config.max_chars);
      if (!text) continue;
      const stored = byId.get(obj.object_id);
      if (
        !force &&
        stored &&
        stored.content_hash === sha256Hex(text) &&
        stored.model === config.model &&
        (config.dimension === 0 || stored.dimension === config.dimension)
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
    if (!config.enabled) {
      this.pending.clear();
      this.pendingRemovals.clear();
      return;
    }
    if (Date.now() < this.cooldownUntil) return;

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
          stored.content_hash === hash &&
          stored.model === config.model &&
          (config.dimension === 0 || stored.dimension === config.dimension)
        ) {
          this.pending.delete(objectId);
          continue;
        }
        need.push({ object_id: objectId, text, hash });
      }

      if (need.length === 0) return;

      const outcome = await embedWithSemanticEngine(
        config,
        need.map((item) => item.text || ' ')
      );
      if (!outcome.ok) {
        this.lastError = outcome.message;
        this.cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
        // Keep ids pending: the next notify / manual reindex retries them.
        return;
      }

      const nowIso = new Date().toISOString();
      for (let i = 0; i < need.length; i += 1) {
        const item = need[i]!;
        const vector = outcome.vectors[i];
        if (!Array.isArray(vector) || vector.length === 0) continue;
        await this.repo.putEmbedding({
          object_id: item.object_id,
          vector,
          model: outcome.model,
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

  /** Manually (re)builds the semantic index; returns how many docs were queued. */
  async reindex(force = true): Promise<number> {
    this.cooldownUntil = 0;
    return this.backfill(force);
  }

  async status(): Promise<SemanticIndexStatus> {
    const config = readAIEngineConfig().semantic;
    const [objects, embeddings] = await Promise.all([
      this.repo.listObjects(),
      this.repo.listEmbeddings(),
    ]);
    const activeIds = new Set(
      objects
        .filter((obj) => !obj.deleted_at && !obj.purged_at && vectorSearchAllowed(obj.privacy))
        .map((obj) => obj.object_id)
    );
    const indexed = embeddings.filter(
      (row) =>
        activeIds.has(row.object_id) &&
        row.model === config.model &&
        (config.dimension === 0 || row.dimension === config.dimension)
    ).length;
    return {
      enabled: config.enabled,
      model: config.model,
      base_url: config.base_url,
      dimension: config.dimension,
      total_active: activeIds.size,
      indexed,
      pending: this.pending.size + this.pendingRemovals.size,
      running: this.running,
      last_error: this.lastError,
      last_indexed_at: this.lastIndexedAt,
    };
  }

  private cacheKey(config: SemanticSearchConfig, term: string): string {
    return `${config.model}::${term}`;
  }

  private rememberQuery(key: string, vector: number[]): void {
    if (this.queryCache.size >= QUERY_CACHE_MAX) {
      const oldest = this.queryCache.keys().next().value;
      if (oldest !== undefined) this.queryCache.delete(oldest);
    }
    this.queryCache.set(key, vector);
  }

  /**
   * Hybrid search: lexical inverted-index recall + semantic vector recall,
   * fused with RRF (k=60). Empty queries stay lexical (browse mode) and never
   * call the embedding endpoint.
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
    if (!config.enabled) {
      return {
        results: lexical,
        mode: 'lexical',
        degraded: false,
        semantic: {
          status: 'disabled',
          model: config.model,
          reason: '语义检索未配置（缺少 SILICONFLOW_API_KEY）',
        },
      };
    }

    // Query embedding (LRU cached: SearchView asks main + history in parallel).
    const key = this.cacheKey(config, trimmed);
    const started = Date.now();
    let queryVector = this.queryCache.get(key);
    if (!queryVector) {
      const outcome = await embedWithSemanticEngine(config, [trimmed]);
      if (!outcome.ok) {
        this.cooldownUntil = Date.now() + FAILURE_COOLDOWN_MS;
        this.lastError = outcome.message;
        return {
          results: lexical,
          mode: 'lexical',
          degraded: true,
          semantic: {
            status: 'unavailable',
            model: config.model,
            latency_ms: Date.now() - started,
            reason: outcome.message,
            hint: outcome.hint,
          },
        };
      }
      queryVector = outcome.vectors[0] ?? [];
      if (queryVector.length > 0) this.rememberQuery(key, queryVector);
    }

    const embeddings = await this.repo.listEmbeddings();
    const candidates = embeddings
      .filter((row) => row.vector.length === queryVector!.length)
      .map((row) => ({ object_id: row.object_id, embedding: row.vector }));

    if (queryVector.length === 0 || candidates.length === 0) {
      return {
        results: lexical,
        mode: 'lexical',
        degraded: false,
        semantic: {
          status: 'empty_index',
          model: config.model,
          indexed: candidates.length,
          latency_ms: Date.now() - started,
          reason: '语义索引尚未回填（后台构建中）',
        },
      };
    }

    const ranked = rankByCosineSimilarity(queryVector, candidates, {
      minSimilarity: config.min_similarity,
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
    return {
      results,
      mode: 'hybrid',
      degraded: false,
      semantic: {
        status: 'ok',
        model: config.model,
        indexed: candidates.length,
        candidates: semanticHits.length,
        latency_ms: Date.now() - started,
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
