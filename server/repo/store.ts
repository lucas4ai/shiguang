import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Server-side persistence for the Shiguang repository (ADR-008).
 *
 * Phase 1 scope: single instance, single user, local deployment. Every
 * repository collection is kept in memory and mirrored to one JSON file per
 * collection under `SHIGUANG_DATA_DIR` (default `~/.shiguang/data`):
 *
 * - zero new dependencies (no SQLite flag / native build needed on Node 22+);
 * - human-readable, trivially inspectable files (`objects.json`, `blobs.json` …);
 * - atomic per-collection writes (tmp file + rename) so a crash mid-write can
 *   never truncate the previous snapshot;
 * - writes are debounced (default 80ms) and flushed on shutdown / explicit
 *   `flush()`. The in-memory map is authoritative for readers, so a request
 *   always observes its own writes immediately.
 *
 * Multi-user / multi-writer sync is explicitly out of scope for Phase 1
 * (see ADR-008 §Phase 2/3).
 */

export const REPO_COLLECTIONS = [
  'objects',
  'raw_entries',
  'processing_runs',
  'object_relations',
  'sync_ops',
  'object_snapshots',
  'search_docs',
  'inverted_index',
  'doc_tokens',
  'run_contributions',
  'embeddings',
  'activity_log',
  'custom_specs',
  'blobs',
  'ai_debug_logs',
  'meta',
] as const;

export type RepoCollection = (typeof REPO_COLLECTIONS)[number];

export interface PersistentStoreOptions {
  dataDir: string;
  /** Debounce window for coalescing writes into one atomic file replace. */
  debounceMs?: number;
}

interface CollectionFile {
  version: 1;
  collection: string;
  saved_at: string;
  rows: Record<string, unknown>;
}

/**
 * `SHIGUANG_DATA_DIR` wins when set; otherwise `~/.shiguang/data` so the data
 * lives outside the repo checkout and survives rebuilds.
 */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.SHIGUANG_DATA_DIR?.trim();
  if (custom) return path.resolve(custom);
  return path.join(os.homedir(), '.shiguang', 'data');
}

export class PersistentStore {
  readonly dataDir: string;
  private readonly debounceMs: number;
  private readonly maps = new Map<RepoCollection, Map<string, unknown>>();
  private readonly dirty = new Set<RepoCollection>();
  private flushTimer: NodeJS.Timeout | null = null;
  private flushPromise: Promise<void> | null = null;
  private closed = false;

  constructor(options: PersistentStoreOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.debounceMs = options.debounceMs ?? 80;
    fs.mkdirSync(this.dataDir, { recursive: true });
    for (const collection of REPO_COLLECTIONS) {
      this.maps.set(collection, new Map());
    }
    this.loadAll();
  }

  private fileFor(collection: RepoCollection): string {
    return path.join(this.dataDir, `${collection}.json`);
  }

  private mapFor(collection: RepoCollection): Map<string, unknown> {
    const map = this.maps.get(collection);
    if (!map) throw new Error(`未知的仓储集合：${collection}`);
    return map;
  }

  private loadAll(): void {
    for (const collection of REPO_COLLECTIONS) {
      const file = this.fileFor(collection);
      if (!fs.existsSync(file)) continue;
      try {
        const raw = fs.readFileSync(file, 'utf8');
        if (!raw.trim()) continue;
        const parsed = JSON.parse(raw) as Partial<CollectionFile> | Record<string, unknown>;
        const rows =
          parsed && typeof parsed === 'object' && 'rows' in parsed && parsed.rows
            ? (parsed.rows as Record<string, unknown>)
            : (parsed as Record<string, unknown>);
        const map = this.mapFor(collection);
        for (const [key, value] of Object.entries(rows ?? {})) {
          map.set(key, value);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const quarantine = `${file}.corrupt-${Date.now()}`;
        console.warn(
          `[repo] 数据文件 ${file} 无法解析，已备份为 ${quarantine} 并以空集合启动：${message}`
        );
        try {
          fs.renameSync(file, quarantine);
        } catch {
          // best effort quarantine
        }
      }
    }
  }

  // ---- collection primitives (synchronous, in-memory authoritative) ----

  get<T>(collection: RepoCollection, key: string): T | undefined {
    return this.mapFor(collection).get(key) as T | undefined;
  }

  getAll<T>(collection: RepoCollection): T[] {
    return Array.from(this.mapFor(collection).values()) as T[];
  }

  put<T>(collection: RepoCollection, key: string, value: T): void {
    this.mapFor(collection).set(key, value);
    this.markDirty(collection);
  }

  delete(collection: RepoCollection, key: string): boolean {
    const removed = this.mapFor(collection).delete(key);
    if (removed) this.markDirty(collection);
    return removed;
  }

  clear(collection: RepoCollection): void {
    this.mapFor(collection).clear();
    this.markDirty(collection);
  }

  size(collection: RepoCollection): number {
    return this.mapFor(collection).size;
  }

  /** Row counts per collection (operational introspection / health endpoint). */
  stats(): { data_dir: string; backend: 'json'; collections: Record<string, number> } {
    const collections: Record<string, number> = {};
    for (const collection of REPO_COLLECTIONS) {
      collections[collection] = this.mapFor(collection).size;
    }
    return { data_dir: this.dataDir, backend: 'json', collections };
  }

  // ---- persistence ----

  private markDirty(collection: RepoCollection): void {
    if (this.closed) return;
    this.dirty.add(collection);
    if (this.flushTimer || this.flushPromise) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush().catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[repo] 数据落盘失败：${message}`);
      });
    }, this.debounceMs);
  }

  /** Writes every dirty collection atomically; resolves when nothing is pending. */
  flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.flushPromise) {
      this.flushPromise = this.drainDirty().finally(() => {
        this.flushPromise = null;
        // A mutation may have landed after the drain loop's last check.
        if (this.dirty.size > 0 && !this.flushTimer && !this.closed) {
          this.markDirty(Array.from(this.dirty)[0]);
        }
      });
    }
    return this.flushPromise;
  }

  private async drainDirty(): Promise<void> {
    while (this.dirty.size > 0) {
      const collections = Array.from(this.dirty);
      this.dirty.clear();
      for (const collection of collections) {
        await this.writeCollection(collection);
      }
    }
  }

  private serialize(collection: RepoCollection): string {
    const rows = Object.fromEntries(this.mapFor(collection));
    const payload: CollectionFile = {
      version: 1,
      collection,
      saved_at: new Date().toISOString(),
      rows,
    };
    return JSON.stringify(payload);
  }

  private async writeCollection(collection: RepoCollection): Promise<void> {
    const body = this.serialize(collection);
    const file = this.fileFor(collection);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, body, 'utf8');
    await fs.promises.rename(tmp, file);
  }

  private writeCollectionSync(collection: RepoCollection): void {
    const body = this.serialize(collection);
    const file = this.fileFor(collection);
    const tmp = `${file}.${process.pid}.sync.tmp`;
    fs.writeFileSync(tmp, body, 'utf8');
    fs.renameSync(tmp, file);
  }

  /**
   * Synchronous best-effort flush for process shutdown (`SIGINT` / `SIGTERM` /
   * `exit`), where awaiting an async write is not an option. Writes every
   * collection that is dirty, plus every collection when `all` is set.
   */
  flushSync(all = false): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const targets = all ? REPO_COLLECTIONS : Array.from(this.dirty);
    for (const collection of targets) {
      this.writeCollectionSync(collection);
      this.dirty.delete(collection);
    }
  }

  /** Flushes pending writes and stops accepting new dirty marks. */
  async close(): Promise<void> {
    await this.flush();
    this.closed = true;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }
}
