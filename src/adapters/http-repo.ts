import {
  SPEC_URNS,
  type ActivityLog,
  type AiDebugLog,
  type BlobRecord,
  type ExportBundle,
  type ObjectEmbedding,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingRun,
  type RawEntry,
  type ReminderAckInput,
  type ReminderSeenMap,
  type DueReminder,
  type SearchDoc,
  type SearchResult,
  type ShiguangObject,
  type ShiguangRepository,
  type SpecDefinition,
  type SyncOp,
} from '@shiguang/core';
import { createSeedDataset } from './seed-data';

/**
 * `HttpRepository` — browser-side `ShiguangRepository` backed by the
 * server-side `/api/repo/*` data plane (ADR-008).
 *
 * Why server-side and not browser IndexedDB:
 * - one local server = one dataset; every browser / tab / device that opens
 *   the same service sees the exact same objects (local debugging friendly);
 * - data survives a browser profile wipe / cache clear because files live in
 *   `SHIGUANG_DATA_DIR` on the machine running the server;
 * - the derived search index (`search_docs` / `inverted_index` /
 *   `run_contributions`) is maintained on the server by the same
 *   `@shiguang/core` pure functions the IndexedDB repository used, so
 *   `query()` semantics (bigram AND, phrase bonus, history recall) are
 *   identical and shared by all clients.
 *
 * Every method is a thin JSON fetch; no client-side write cache is kept
 * (localhost round-trips are sub-millisecond) so concurrent tabs never
 * diverge on stale local state.
 */

export interface HttpRepositoryOptions {
  /** Origin of the Shiguang server; empty string = same origin. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Seed demo data when the server is empty and nothing was migrated. Default true. */
  seedOnEmpty?: boolean;
  /**
   * Upload an existing browser IndexedDB dataset to an empty server on first
   * boot (idempotent; the local IndexedDB copy is kept untouched). Default true.
   */
  migrateFromIndexedDb?: boolean;
}

interface RequestOptions {
  /** Treat HTTP 404 as `null` instead of throwing (get-by-id reads). */
  allowNotFound?: boolean;
}

export class HttpRepository implements ShiguangRepository {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly seedOnEmpty: boolean;
  private readonly migrateEnabled: boolean;

  constructor(options: HttpRepositoryOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.seedOnEmpty = options.seedOnEmpty ?? true;
    this.migrateEnabled = options.migrateFromIndexedDb ?? true;
  }

  private url(path: string): string {
    return `${this.baseUrl}/api/repo${path}`;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options: RequestOptions = {}
  ): Promise<T | null> {
    const init: RequestInit = { method };
    if (body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    const response = await this.fetchImpl(this.url(path), init);
    if (response.status === 404 && options.allowNotFound) return null;
    if (!response.ok) {
      let detail = '';
      try {
        const parsed = (await response.json()) as { error?: string };
        detail = parsed?.error ?? '';
      } catch {
        // non-JSON error body: keep the status only
      }
      throw new Error(
        `HTTP 仓储请求失败：${method} ${path} → ${response.status}${detail ? ` ${detail}` : ''}`
      );
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private async write(method: string, path: string, body?: unknown): Promise<void> {
    await this.request(method, path, body);
  }

  // ---- health ----

  async health(): Promise<{ ok: boolean; data_dir?: string; collections?: Record<string, number> }> {
    return (
      (await this.request<{ ok: boolean; data_dir?: string; collections?: Record<string, number> }>(
        'GET',
        '/health'
      )) ?? { ok: false }
    );
  }

  // ---- meta ----

  async getMeta<T>(key: string): Promise<T | null> {
    const row = await this.request<{ value: T | null }>(
      'GET',
      `/meta/${encodeURIComponent(key)}`
    );
    return row ? row.value : null;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    await this.write('PUT', `/meta/${encodeURIComponent(key)}`, { value });
  }

  // ---- ObjectStore ----

  async getObject(objectId: string): Promise<ShiguangObject | null> {
    return this.request<ShiguangObject>(
      'GET',
      `/objects/${encodeURIComponent(objectId)}`,
      undefined,
      { allowNotFound: true }
    );
  }

  async listObjects(options?: {
    specUrn?: string;
    includeDeleted?: boolean;
  }): Promise<ShiguangObject[]> {
    const params = new URLSearchParams();
    if (options?.specUrn) params.set('spec_urn', options.specUrn);
    if (options?.includeDeleted) params.set('include_deleted', '1');
    const query = params.toString();
    return (await this.request<ShiguangObject[]>('GET', `/objects${query ? `?${query}` : ''}`)) ?? [];
  }

  async putObject(obj: ShiguangObject): Promise<void> {
    await this.write('POST', '/objects', obj);
  }

  async hardDeleteObject(objectId: string): Promise<void> {
    await this.write('DELETE', `/objects/${encodeURIComponent(objectId)}`);
  }

  // ---- OpLogStore ----

  async appendOp(op: SyncOp): Promise<void> {
    await this.write('POST', '/ops', op);
  }

  async listOps(objectId?: string): Promise<SyncOp[]> {
    const query = objectId ? `?object_id=${encodeURIComponent(objectId)}` : '';
    return (await this.request<SyncOp[]>('GET', `/ops${query}`)) ?? [];
  }

  async putSnapshot(snapshot: ObjectSnapshot): Promise<void> {
    await this.write('POST', '/snapshots', snapshot);
  }

  async listSnapshots(objectId?: string): Promise<ObjectSnapshot[]> {
    const query = objectId ? `?object_id=${encodeURIComponent(objectId)}` : '';
    return (await this.request<ObjectSnapshot[]>('GET', `/snapshots${query}`)) ?? [];
  }

  // ---- BlobStore ----

  async getBlob(blobId: string): Promise<BlobRecord | null> {
    return this.request<BlobRecord>('GET', `/blobs/${encodeURIComponent(blobId)}`, undefined, {
      allowNotFound: true,
    });
  }

  async listBlobs(): Promise<BlobRecord[]> {
    return (await this.request<BlobRecord[]>('GET', '/blobs')) ?? [];
  }

  async putBlob(blob: BlobRecord): Promise<void> {
    await this.write('POST', '/blobs', blob);
  }

  async purgeBlob(blobId: string): Promise<void> {
    await this.write('POST', `/blobs/${encodeURIComponent(blobId)}/purge`);
  }

  // ---- raw entries / processing runs / relations ----

  async listRawEntries(): Promise<RawEntry[]> {
    return (await this.request<RawEntry[]>('GET', '/raw-entries')) ?? [];
  }

  async putRawEntry(entry: RawEntry): Promise<void> {
    await this.write('POST', '/raw-entries', entry);
  }

  async deleteRawEntry(rawId: string): Promise<void> {
    await this.write('DELETE', `/raw-entries/${encodeURIComponent(rawId)}`);
  }

  async listProcessingRuns(rawId?: string): Promise<ProcessingRun[]> {
    const query = rawId ? `?raw_id=${encodeURIComponent(rawId)}` : '';
    return (await this.request<ProcessingRun[]>('GET', `/processing-runs${query}`)) ?? [];
  }

  async putProcessingRun(run: ProcessingRun): Promise<void> {
    await this.write('POST', '/processing-runs', run);
  }

  async deleteProcessingRun(runId: string): Promise<void> {
    await this.write('DELETE', `/processing-runs/${encodeURIComponent(runId)}`);
  }

  async listRelations(objectId?: string): Promise<ObjectRelation[]> {
    const query = objectId ? `?object_id=${encodeURIComponent(objectId)}` : '';
    return (await this.request<ObjectRelation[]>('GET', `/relations${query}`)) ?? [];
  }

  async putRelation(relation: ObjectRelation): Promise<void> {
    await this.write('POST', '/relations', relation);
  }

  async deleteRelation(
    relation: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>
  ): Promise<void> {
    const params = new URLSearchParams({
      src_id: relation.src_id,
      dst_id: relation.dst_id,
      kind: relation.kind,
    });
    await this.write('DELETE', `/relations?${params.toString()}`);
  }

  // ---- custom specs ----

  async listCustomSpecs(): Promise<SpecDefinition[]> {
    return (await this.request<SpecDefinition[]>('GET', '/custom-specs')) ?? [];
  }

  async putCustomSpec(spec: SpecDefinition): Promise<void> {
    await this.write('POST', '/custom-specs', spec);
  }

  async removeCustomSpec(specUrn: string): Promise<void> {
    await this.write('DELETE', `/custom-specs/${encodeURIComponent(specUrn)}`);
  }

  // ---- AI debug logs (ADR-009) ----

  async putAiDebugLog(log: AiDebugLog): Promise<void> {
    await this.write('POST', '/ai-debug-logs', log);
  }

  async listAiDebugLogs(): Promise<AiDebugLog[]> {
    return (await this.request<AiDebugLog[]>('GET', '/ai-debug-logs')) ?? [];
  }

  async deleteAiDebugLog(logId: string): Promise<void> {
    await this.write('DELETE', `/ai-debug-logs/${encodeURIComponent(logId)}`);
  }

  async clearAiDebugLogs(): Promise<void> {
    await this.write('DELETE', '/ai-debug-logs');
  }

  async updateAiDebugLogFeedback(
    logId: string,
    patch: { verdict?: 'ok' | 'wrong' | 'unsure'; note?: string }
  ): Promise<AiDebugLog | null> {
    return this.request<AiDebugLog | null>(
      'POST',
      `/ai-debug-logs/${encodeURIComponent(logId)}/feedback`,
      patch
    );
  }

  // ---- SearchIndex (server-maintained inverted index) ----

  async upsertDoc(doc: SearchDoc): Promise<void> {
    await this.write('POST', '/search-docs', doc);
  }

  async removeDoc(objectId: string): Promise<void> {
    await this.write('DELETE', `/search-docs/${encodeURIComponent(objectId)}`);
  }

  async getDoc(objectId: string): Promise<SearchDoc | null> {
    return this.request<SearchDoc>(
      'GET',
      `/search-docs/${encodeURIComponent(objectId)}`,
      undefined,
      { allowNotFound: true }
    );
  }

  async rebuildAll(objects: ShiguangObject[]): Promise<number> {
    const result = await this.request<{ count: number }>('POST', '/search-docs/rebuild', {
      objects,
    });
    return result?.count ?? 0;
  }

  async query(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<SearchResult[]> {
    const params = new URLSearchParams({ term });
    if (options?.specUrn) params.set('spec_urn', options.specUrn);
    if (options?.includeHistory) params.set('include_history', '1');
    return (await this.request<SearchResult[]>('GET', `/query?${params.toString()}`)) ?? [];
  }

  // ---- embeddings ----

  async getEmbedding(objectId: string): Promise<ObjectEmbedding | null> {
    return this.request<ObjectEmbedding>(
      'GET',
      `/embeddings/${encodeURIComponent(objectId)}`,
      undefined,
      { allowNotFound: true }
    );
  }

  async putEmbedding(record: ObjectEmbedding): Promise<void> {
    await this.write('POST', '/embeddings', record);
  }

  async listEmbeddings(): Promise<ObjectEmbedding[]> {
    return (await this.request<ObjectEmbedding[]>('GET', '/embeddings')) ?? [];
  }

  // ---- activity log ----

  async putActivityLog(log: ActivityLog): Promise<void> {
    await this.write('POST', '/activity-logs', log);
  }

  async listActivityLogs(): Promise<ActivityLog[]> {
    return (await this.request<ActivityLog[]>('GET', '/activity-logs')) ?? [];
  }

  // ---- due reminders (ADR-015; server is the authoritative reader) ----

  async listDueReminders(
    now: Date = new Date()
  ): Promise<{ reminders: DueReminder[]; seen: ReminderSeenMap }> {
    const params = new URLSearchParams({ now: now.toISOString() });
    const result = await this.request<{ reminders: DueReminder[]; seen: ReminderSeenMap }>(
      'GET',
      `/reminders/due?${params.toString()}`
    );
    return { reminders: result?.reminders ?? [], seen: result?.seen ?? {} };
  }

  async ackDueReminders(
    items: ReadonlyArray<ReminderAckInput>,
    now: Date = new Date()
  ): Promise<void> {
    if (!items || items.length === 0) return;
    await this.write('POST', '/reminders/ack', { items, now: now.toISOString() });
  }

  // ---- export / import / reset ----

  async exportBundle(deviceId: string): Promise<ExportBundle> {
    const bundle = await this.request<ExportBundle>(
      'GET',
      `/export?device_id=${encodeURIComponent(deviceId)}`
    );
    if (!bundle) throw new Error('HTTP 仓储导出失败：空响应');
    return bundle;
  }

  async importBundle(
    bundle: ExportBundle
  ): Promise<{ objects: number; rawEntries: number; ops: number }> {
    const result = await this.request<{ objects: number; rawEntries: number; ops: number }>(
      'POST',
      '/import',
      { bundle }
    );
    return result ?? { objects: 0, rawEntries: 0, ops: 0 };
  }

  /**
   * Clears the server dataset and re-seeds the demo dataset, mirroring
   * `IndexedDBRepository.resetAll()` (clear + ensureSeeded).
   */
  async resetAll(): Promise<void> {
    await this.write('POST', '/reset');
    await this.seedDemoDataset();
    await this.setMeta('seeded_v1', true);
    await this.setMeta('seeded_notes_v2', true);
  }

  // ---- boot: seeding + one-shot IndexedDB migration ----

  /**
   * Boot entry (same contract as `IndexedDBRepository.ensureSeeded`):
   * 1. already seeded → optional v2 demo-note backfill, done;
   * 2. server empty + local IndexedDB has data → upload it once (idempotent,
   *    local copy untouched) and mark seeded;
   * 3. server empty + nothing local → seed the demo dataset;
   * 4. server non-empty but unseeded (e.g. imported manually) → just mark seeded.
   */
  async ensureSeeded(): Promise<void> {
    const seeded = await this.getMeta<boolean>('seeded_v1');
    if (seeded) {
      const notesSeeded = await this.getMeta<boolean>('seeded_notes_v2');
      if (!notesSeeded) {
        const existing = await this.listObjects({ includeDeleted: true });
        const hasDemo = existing.some((o) => o.object_id === 'obj_note_01');
        if (hasDemo) {
          const seed = createSeedDataset();
          const existingIds = new Set(existing.map((o) => o.object_id));
          for (const blob of seed.blobs) {
            if (!(await this.getBlob(blob.blob_id))) await this.putBlob(blob);
          }
          for (const o of seed.objects) {
            if (o.spec_urn === SPEC_URNS.NOTE && !existingIds.has(o.object_id)) {
              await this.putObject(o);
            }
          }
        }
        await this.setMeta('seeded_notes_v2', true);
      }
      return;
    }

    const existing = await this.listObjects({ includeDeleted: true });
    if (existing.length === 0) {
      const migrated = this.migrateEnabled ? await this.migrateFromLocalIndexedDb() : 0;
      if (migrated > 0) {
        await this.setMeta('migrated_from_indexeddb_at', new Date().toISOString());
        await this.setMeta('migrated_from_indexeddb_objects', migrated);
      } else if (this.seedOnEmpty) {
        await this.seedDemoDataset();
      }
    }

    await this.setMeta('seeded_v1', true);
    await this.setMeta('seeded_notes_v2', true);
  }

  /** Demo dataset identical to what `IndexedDBRepository.ensureSeeded()` writes. */
  private async seedDemoDataset(): Promise<void> {
    const seed = createSeedDataset();
    for (const b of seed.blobs) await this.putBlob(b);
    for (const r of seed.rawEntries) await this.putRawEntry(r);
    for (const run of seed.processingRuns) await this.putProcessingRun(run);
    for (const o of seed.objects) await this.putObject(o);
    for (const rel of seed.relations) await this.putRelation(rel);
    for (const op of seed.syncOps) await this.appendOp(op);
    for (const doc of seed.searchDocs) await this.upsertDoc(doc);
  }

  /**
   * One-shot upload of the browser's IndexedDB dataset to an empty server.
   * Returns the number of objects migrated (0 when there is nothing local or
   * IndexedDB is unavailable, e.g. private mode). Never deletes local data.
   */
  private async migrateFromLocalIndexedDb(): Promise<number> {
    if (typeof indexedDB === 'undefined') return 0;
    try {
      // Dynamic import: keeps the IndexedDB repository (and its mock-able
      // global) out of the HTTP hot path and out of non-browser bundles.
      const { IndexedDBRepository } = await import('./indexeddb-repo');
      const local = new IndexedDBRepository();
      const objects = await local.listObjects({ includeDeleted: true });
      if (objects.length === 0) return 0;
      const bundle = await local.exportBundle('dev_indexeddb_migration');
      const result = await this.importBundle(bundle);
      console.info(
        `[repo] 已从浏览器 IndexedDB 迁移 ${result.objects} 个对象到服务端（本地 IndexedDB 数据保留）`
      );
      return result.objects;
    } catch (err) {
      console.warn('[repo] 从浏览器 IndexedDB 迁移失败，跳过迁移：', err);
      return 0;
    }
  }
}
