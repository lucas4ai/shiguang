import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  InvertedPosting,
  InvertedTokenRow,
} from '../../packages/core/src/index';

/**
 * Server-side persistence for the Shiguang repository (ADR-008).
 *
 * Phase 1 scope: single instance, single user, local deployment. Every
 * repository collection is kept in memory and mirrored under
 * `SHIGUANG_DATA_DIR` (default `~/.shiguang/data`):
 *
 * - zero new dependencies (no SQLite flag / native build needed on Node 22+);
 * - human-readable, trivially inspectable files (`objects.json`, `blobs.json` …);
 * - atomic per-collection snapshot writes (tmp file + rename) so a crash
 *   mid-write can never truncate the previous snapshot;
 * - incremental WAL (`<collection>.wal.ndjson`): a flush appends only the
 *   coalesced delta for dirty rows instead of rewriting the whole collection,
 *   and compacts back into the `*.json` snapshot once the WAL grows past the
 *   configured thresholds (or when a collection is small enough that a direct
 *   snapshot is cheaper);
 * - async, debounced and chunked serialization (yielding to the event loop)
 *   so flushing a large store neither blocks readers nor rewrites un-dirty
 *   collections;
 * - `flushSync()` remains the synchronous best-effort shutdown path.
 *
 * F-01: `inverted_index` is additionally backed by a secondary map
 * `token -> object_id -> InvertedPosting[]` so per-document index updates are
 * O(tokens × fields) instead of O(tokens × postings). The on-disk snapshot
 * shape stays `InvertedTokenRow[]` (materialized from the secondary map), so
 * no data migration is needed and `queryInvertedIndex()` sees the exact same
 * row shape as before.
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
  /** WAL compaction threshold: number of pending delta operations. */
  walCompactOps?: number;
  /** WAL compaction threshold: WAL bytes per collection. */
  walCompactBytes?: number;
}

interface CollectionFile {
  version: 1;
  collection: string;
  saved_at: string;
  rows: Record<string, unknown>;
}

type SimpleDeltaOp =
  | { op: 'put'; value: unknown }
  | { op: 'del' };

interface SimplePendingDelta {
  clear: boolean;
  ops: Map<string, SimpleDeltaOp>;
}

interface InvertedPendingDelta {
  clear: boolean;
  /** Whole-token row replacement (rebuild / direct store.put), null = delete. */
  tokenRows: Map<string, InvertedTokenRow | null>;
  /** token -> object_id -> postings (null = remove the object's postings). */
  postingOps: Map<string, Map<string, InvertedPosting[] | null>>;
}

interface PendingSimpleSnapshot {
  clear: boolean;
  ops: Map<string, SimpleDeltaOp>;
  opCount: number;
}

interface PendingInvertedSnapshot {
  clear: boolean;
  tokenRows: Map<string, InvertedTokenRow | null>;
  postingOps: Map<string, Map<string, InvertedPosting[] | null>>;
  opCount: number;
}

type PersistedDelta =
  | { kind: 'simple'; collection: RepoCollection; delta: PendingSimpleSnapshot }
  | { kind: 'inverted'; collection: 'inverted_index'; delta: PendingInvertedSnapshot };

interface CapturedSnapshot {
  inverted: boolean;
  entries: Array<[string, unknown]>;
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

/** Yield to the event loop only when the current serialization slice ran long. */
async function maybeYield(state: { last: number }, sliceMs = 4): Promise<void> {
  const now = Date.now();
  if (now - state.last < sliceMs) return;
  await new Promise<void>((resolve) => setImmediate(resolve));
  state.last = Date.now();
}

function isCanonicalArrayIndex(key: string): boolean {
  if (key.length === 0) return false;
  const n = Number(key);
  return Number.isInteger(n) && n >= 0 && n < 4294967295 && String(n) === key;
}

/**
 * Mirrors `Object.fromEntries(entries)` key enumeration order (array-index keys
 * first in ascending numeric order, then insertion order) so the async
 * snapshot serializer is byte-identical to the legacy `JSON.stringify` output.
 */
function orderRowsEntries(entries: Array<[string, unknown]>): Array<[string, unknown]> {
  const indexed: Array<[string, unknown]> = [];
  const rest: Array<[string, unknown]> = [];
  for (const entry of entries) {
    if (isCanonicalArrayIndex(entry[0])) indexed.push(entry);
    else rest.push(entry);
  }
  if (indexed.length === 0) return rest;
  indexed.sort((a, b) => Number(a[0]) - Number(b[0]));
  return [...indexed, ...rest];
}

/** Small stores are written directly as readable `*.json` snapshots. */
const DIRECT_SNAPSHOT_MAX_ROWS = 64;
const DEFAULT_WAL_COMPACT_OPS = 10_000;
const DEFAULT_WAL_COMPACT_BYTES = 4 * 1024 * 1024;

export class PersistentStore {
  readonly dataDir: string;
  private readonly debounceMs: number;
  private readonly walCompactOps: number;
  private readonly walCompactBytes: number;
  private readonly maps = new Map<RepoCollection, Map<string, unknown>>();
  /** F-01 secondary inverted index: token -> object_id -> postings. */
  private readonly invertedPostings = new Map<string, Map<string, InvertedPosting[]>>();
  private readonly dirty = new Set<RepoCollection>();

  // Coalesced pending deltas per collection (flushed to WAL / snapshot).
  private readonly pendingSimple = new Map<RepoCollection, SimplePendingDelta>();
  private pendingInverted: InvertedPendingDelta = {
    clear: false,
    tokenRows: new Map(),
    postingOps: new Map(),
  };

  // Tracked WAL state per collection (bytes + line count since last snapshot).
  private readonly walSizes = new Map<RepoCollection, number>();
  private readonly walOps = new Map<RepoCollection, number>();
  private readonly walNeedsNewline = new Map<RepoCollection, boolean>();

  private flushTimer: NodeJS.Timeout | null = null;
  private flushPromise: Promise<void> | null = null;
  private closed = false;

  constructor(options: PersistentStoreOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.debounceMs = options.debounceMs ?? 80;
    this.walCompactOps = options.walCompactOps ?? DEFAULT_WAL_COMPACT_OPS;
    this.walCompactBytes = options.walCompactBytes ?? DEFAULT_WAL_COMPACT_BYTES;
    fs.mkdirSync(this.dataDir, { recursive: true });
    for (const collection of REPO_COLLECTIONS) {
      this.maps.set(collection, new Map());
    }
    this.loadAll();
  }

  private fileFor(collection: RepoCollection): string {
    return path.join(this.dataDir, `${collection}.json`);
  }

  private walFileFor(collection: RepoCollection): string {
    return path.join(this.dataDir, `${collection}.wal.ndjson`);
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
        if (collection === 'inverted_index') {
          for (const [key, value] of Object.entries(rows ?? {})) {
            const row = value as InvertedTokenRow | undefined;
            const token = row && typeof row.token === 'string' ? row.token : key;
            const postings = Array.isArray(row?.postings) ? row.postings : [];
            this.setInvertedTokenRowNoRecord(token, postings);
          }
        } else {
          const map = this.mapFor(collection);
          for (const [key, value] of Object.entries(rows ?? {})) {
            map.set(key, value);
          }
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
    // Replay any WAL files on top of the snapshot baseline.
    for (const collection of REPO_COLLECTIONS) {
      this.replayWal(collection);
    }
  }

  /** Groups flat postings into the secondary map (first object position wins). */
  private setInvertedTokenRowNoRecord(token: string, postings: InvertedPosting[]): void {
    const bucket = new Map<string, InvertedPosting[]>();
    for (const posting of postings) {
      if (!posting || typeof posting.object_id !== 'string') continue;
      const list = bucket.get(posting.object_id);
      if (list) list.push(posting);
      else bucket.set(posting.object_id, [posting]);
    }
    this.invertedPostings.set(token, bucket);
  }

  private replayWal(collection: RepoCollection): void {
    const walFile = this.walFileFor(collection);
    if (!fs.existsSync(walFile)) return;
    let raw: string;
    try {
      raw = fs.readFileSync(walFile, 'utf8');
    } catch (err) {
      console.warn(
        `[repo] WAL ${walFile} 读取失败，忽略：${err instanceof Error ? err.message : String(err)}`
      );
      return;
    }
    if (!raw.trim()) {
      this.walSizes.set(collection, 0);
      this.walOps.set(collection, 0);
      return;
    }
    const validLines: string[] = [];
    const corruptLines: string[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as Record<string, unknown>;
        this.applyWalLine(collection, parsed);
        validLines.push(line);
      } catch {
        corruptLines.push(line);
      }
    }
    if (corruptLines.length > 0) {
      const quarantine = `${walFile}.corrupt-${Date.now()}`;
      console.warn(
        `[repo] WAL ${walFile} 含 ${corruptLines.length} 行无法解析，已隔离为 ${quarantine}`
      );
      try {
        fs.writeFileSync(quarantine, `${corruptLines.join('\n')}\n`, 'utf8');
      } catch {
        // best effort quarantine
      }
      try {
        if (validLines.length > 0) {
          fs.writeFileSync(walFile, `${validLines.join('\n')}\n`, 'utf8');
        } else {
          fs.unlinkSync(walFile);
        }
      } catch {
        // best effort rewrite
      }
    }
    if (validLines.length > 0) {
      const body = `${validLines.join('\n')}\n`;
      this.walSizes.set(collection, Buffer.byteLength(body, 'utf8'));
      this.walOps.set(collection, validLines.length);
    }
  }

  private applyWalLine(collection: RepoCollection, line: Record<string, unknown>): void {
    const op = line.op;
    if (op === 'clear') {
      if (collection === 'inverted_index') this.invertedPostings.clear();
      else this.mapFor(collection).clear();
      return;
    }
    if (collection === 'inverted_index') {
      if (op === 'token') {
        if (typeof line.token !== 'string') throw new Error('bad token op');
        if (line.row === null) {
          this.invertedPostings.delete(line.token);
          return;
        }
        const row = line.row as InvertedTokenRow;
        if (!row || !Array.isArray(row.postings)) throw new Error('bad token row');
        this.setInvertedTokenRowNoRecord(line.token, row.postings);
        return;
      }
      if (op === 'posting') {
        if (typeof line.token !== 'string' || typeof line.object_id !== 'string') {
          throw new Error('bad posting op');
        }
        const token = line.token;
        const objectId = line.object_id;
        const postings = line.postings;
        if (postings === null) {
          const bucket = this.invertedPostings.get(token);
          if (!bucket) return;
          bucket.delete(objectId);
          if (bucket.size === 0) this.invertedPostings.delete(token);
          return;
        }
        if (!Array.isArray(postings)) throw new Error('bad postings');
        let bucket = this.invertedPostings.get(token);
        if (!bucket) {
          bucket = new Map();
          this.invertedPostings.set(token, bucket);
        }
        bucket.delete(objectId);
        bucket.set(objectId, postings as InvertedPosting[]);
        return;
      }
      throw new Error(`bad inverted WAL op: ${String(op)}`);
    }
    if (op === 'put') {
      if (typeof line.key !== 'string') throw new Error('bad put op');
      this.mapFor(collection).set(line.key, line.value);
      return;
    }
    if (op === 'del') {
      if (typeof line.key !== 'string') throw new Error('bad del op');
      this.mapFor(collection).delete(line.key);
      return;
    }
    throw new Error(`bad WAL op: ${String(op)}`);
  }

  private pendingSimpleFor(collection: RepoCollection): SimplePendingDelta {
    let delta = this.pendingSimple.get(collection);
    if (!delta) {
      delta = { clear: false, ops: new Map() };
      this.pendingSimple.set(collection, delta);
    }
    return delta;
  }

  private recordSimplePut(collection: RepoCollection, key: string, value: unknown): void {
    const delta = this.pendingSimpleFor(collection);
    delta.ops.set(key, { op: 'put', value });
  }

  private recordSimpleDelete(collection: RepoCollection, key: string): void {
    const delta = this.pendingSimpleFor(collection);
    delta.ops.set(key, { op: 'del' });
  }

  private recordSimpleClear(collection: RepoCollection): void {
    const delta = this.pendingSimpleFor(collection);
    delta.clear = true;
    delta.ops.clear();
  }

  // ---- collection primitives (synchronous, in-memory authoritative) ----

  get<T>(collection: RepoCollection, key: string): T | undefined {
    if (collection === 'inverted_index') {
      const bucket = this.invertedPostings.get(key);
      if (!bucket) return undefined;
      return this.materializeInvertedRow(key, bucket) as unknown as T;
    }
    return this.mapFor(collection).get(key) as T | undefined;
  }

  getAll<T>(collection: RepoCollection): T[] {
    if (collection === 'inverted_index') {
      const rows: InvertedTokenRow[] = [];
      for (const [token, bucket] of this.invertedPostings) {
        rows.push(this.materializeInvertedRow(token, bucket));
      }
      return rows as unknown as T[];
    }
    return Array.from(this.mapFor(collection).values()) as T[];
  }

  put<T>(collection: RepoCollection, key: string, value: T): void {
    if (collection === 'inverted_index') {
      const row = value as unknown as InvertedTokenRow;
      const postings = Array.isArray(row?.postings) ? row.postings : [];
      this.setInvertedTokenRowNoRecord(key, postings);
      // A whole-token replacement supersedes any earlier posting-level ops.
      this.pendingInverted.postingOps.delete(key);
      this.pendingInverted.tokenRows.set(key, { token: key, postings });
      this.markDirty(collection);
      return;
    }
    this.mapFor(collection).set(key, value);
    this.recordSimplePut(collection, key, value);
    this.markDirty(collection);
  }

  delete(collection: RepoCollection, key: string): boolean {
    if (collection === 'inverted_index') {
      const removed = this.invertedPostings.delete(key);
      if (!removed) return false;
      this.pendingInverted.postingOps.delete(key);
      this.pendingInverted.tokenRows.set(key, null);
      this.markDirty(collection);
      return true;
    }
    const removed = this.mapFor(collection).delete(key);
    if (removed) {
      this.recordSimpleDelete(collection, key);
      this.markDirty(collection);
    }
    return removed;
  }

  clear(collection: RepoCollection): void {
    if (collection === 'inverted_index') {
      this.invertedPostings.clear();
      this.pendingInverted.clear = true;
      this.pendingInverted.tokenRows.clear();
      this.pendingInverted.postingOps.clear();
      this.markDirty(collection);
      return;
    }
    this.mapFor(collection).clear();
    this.recordSimpleClear(collection);
    this.markDirty(collection);
  }

  size(collection: RepoCollection): number {
    if (collection === 'inverted_index') return this.invertedPostings.size;
    return this.mapFor(collection).size;
  }

  // ---- F-01 secondary inverted-index primitives ----

  /** Returns the postings of one (token, object_id) pair; O(1). */
  getInvertedPostings(token: string, objectId: string): InvertedPosting[] | undefined {
    return this.invertedPostings.get(token)?.get(objectId);
  }

  /**
   * Sets the postings of one (token, object_id) pair. Moves the object to the
   * end of the token bucket so materialized row order matches the legacy
   * `[...rest, ...new]` behavior.
   */
  setInvertedPostings(token: string, objectId: string, postings: InvertedPosting[]): void {
    let bucket = this.invertedPostings.get(token);
    if (!bucket) {
      bucket = new Map();
      this.invertedPostings.set(token, bucket);
    }
    bucket.delete(objectId);
    bucket.set(objectId, postings);

    let pending = this.pendingInverted.postingOps.get(token);
    if (!pending) {
      pending = new Map();
      this.pendingInverted.postingOps.set(token, pending);
    }
    pending.delete(objectId);
    pending.set(objectId, postings);
    this.markDirty('inverted_index');
  }

  /** Removes the postings of one (token, object_id) pair; O(1). */
  deleteInvertedPostings(token: string, objectId: string): boolean {
    const bucket = this.invertedPostings.get(token);
    if (!bucket || !bucket.has(objectId)) return false;
    bucket.delete(objectId);
    if (bucket.size === 0) this.invertedPostings.delete(token);

    let pending = this.pendingInverted.postingOps.get(token);
    if (!pending) {
      pending = new Map();
      this.pendingInverted.postingOps.set(token, pending);
    }
    pending.delete(objectId);
    pending.set(objectId, null);
    this.markDirty('inverted_index');
    return true;
  }

  private materializeInvertedRow(
    token: string,
    bucket: Map<string, InvertedPosting[]>
  ): InvertedTokenRow {
    const postings: InvertedPosting[] = [];
    for (const list of bucket.values()) {
      for (const posting of list) postings.push(posting);
    }
    return { token, postings };
  }

  /** Row counts per collection (operational introspection / health endpoint). */
  stats(): { data_dir: string; backend: 'json'; collections: Record<string, number> } {
    const collections: Record<string, number> = {};
    for (const collection of REPO_COLLECTIONS) {
      collections[collection] = this.size(collection);
    }
    return { data_dir: this.dataDir, backend: 'json', collections };
  }

  // ---- persistence ----

  private totalRowCount(): number {
    let total = 0;
    for (const collection of REPO_COLLECTIONS) total += this.size(collection);
    return total;
  }

  private hasPendingFor(collection: RepoCollection): boolean {
    if (collection === 'inverted_index') {
      if (this.pendingInverted.clear) return true;
      if (this.pendingInverted.tokenRows.size > 0) return true;
      for (const map of this.pendingInverted.postingOps.values()) {
        if (map.size > 0) return true;
      }
      return false;
    }
    const delta = this.pendingSimple.get(collection);
    if (!delta) return false;
    return delta.clear || delta.ops.size > 0;
  }

  private hasAnyPending(): boolean {
    for (const collection of REPO_COLLECTIONS) {
      if (this.hasPendingFor(collection)) return true;
    }
    return false;
  }

  private markDirty(collection: RepoCollection): void {
    if (this.closed) return;
    this.dirty.add(collection);
    if (this.flushTimer || this.flushPromise) return;
    this.scheduleFlush(this.debounceMs);
  }

  private scheduleFlush(delayMs: number): void {
    if (this.closed || this.flushTimer || this.flushPromise) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush().catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[repo] 数据落盘失败：${message}`);
        // Keep the pending delta (restored by drainDirty) and retry with backoff.
        this.scheduleFlush(Math.max(this.debounceMs, 200));
      });
    }, delayMs);
  }

  /** Writes every dirty collection; resolves when nothing is pending. */
  flush(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.flushPromise) {
      this.flushPromise = this.drainDirty().finally(() => {
        this.flushPromise = null;
        if (this.hasAnyPending() && !this.closed) {
          // A mutation may have landed after the drain loop's last check, or a
          // previous write failed and restored its delta.
          this.scheduleFlush(this.debounceMs);
        }
      });
    }
    return this.flushPromise;
  }

  private takePending(): PersistedDelta[] | null {
    const snapshot: PersistedDelta[] = [];
    for (const collection of REPO_COLLECTIONS) {
      if (collection === 'inverted_index') continue;
      const delta = this.pendingSimple.get(collection);
      if (!delta || (!delta.clear && delta.ops.size === 0)) continue;
      snapshot.push({
        kind: 'simple',
        collection,
        delta: {
          clear: delta.clear,
          ops: delta.ops,
          opCount: delta.ops.size + (delta.clear ? 1 : 0),
        },
      });
      this.pendingSimple.set(collection, { clear: false, ops: new Map() });
    }
    const inv = this.pendingInverted;
    const hasInverted =
      inv.clear || inv.tokenRows.size > 0 || this.hasPendingFor('inverted_index');
    if (hasInverted) {
      let postingCount = 0;
      for (const map of inv.postingOps.values()) postingCount += map.size;
      const tokenRows = inv.tokenRows;
      const postingOps = inv.postingOps;
      snapshot.push({
        kind: 'inverted',
        collection: 'inverted_index',
        delta: {
          clear: inv.clear,
          tokenRows,
          postingOps,
          opCount: tokenRows.size + postingCount + (inv.clear ? 1 : 0),
        },
      });
      this.pendingInverted = { clear: false, tokenRows: new Map(), postingOps: new Map() };
    }
    return snapshot.length > 0 ? snapshot : null;
  }

  private restorePending(delta: PersistedDelta): void {
    if (delta.kind === 'simple') {
      const pending = this.pendingSimple.get(delta.collection) ?? {
        clear: false,
        ops: new Map<string, SimpleDeltaOp>(),
      };
      this.pendingSimple.set(delta.collection, pending);
      if (pending.clear) {
        // A newer clear subsumes older deltas.
        return;
      }
      const merged = new Map<string, SimpleDeltaOp>();
      if (delta.delta.clear) pending.clear = true;
      for (const [key, op] of delta.delta.ops) {
        if (!pending.ops.has(key)) merged.set(key, op);
      }
      for (const [key, op] of pending.ops) merged.set(key, op);
      pending.ops = merged;
      return;
    }

    const inv = this.pendingInverted;
    if (inv.clear) return;
    const source = delta.delta;
    if (source.clear) inv.clear = true;

    // Whole-token rows: newer token replacements win; keep older ones if the
    // newer pending set only has posting-level mutations (they apply after).
    for (const [token, row] of source.tokenRows) {
      if (inv.tokenRows.has(token)) continue;
      inv.tokenRows.set(token, row);
    }
    for (const [token, map] of source.postingOps) {
      if (inv.tokenRows.has(token) && !source.tokenRows.has(token)) {
        // A newer token replacement subsumes older posting ops for this token.
        continue;
      }
      let pending = inv.postingOps.get(token);
      if (!pending) {
        pending = new Map();
        inv.postingOps.set(token, pending);
      }
      const merged = new Map<string, InvertedPosting[] | null>();
      for (const [objectId, postings] of map) {
        if (!pending.has(objectId)) merged.set(objectId, postings);
      }
      for (const [objectId, postings] of pending) merged.set(objectId, postings);
      inv.postingOps.set(token, merged);
    }
    // Re-establish token-row-before-posting ordering invariant for older rows:
    // if source had both, source tokenRows were applied before postingOps; when
    // merging with newer pending, keep older tokenRows and newer postingOps.
  }

  private async drainDirty(): Promise<void> {
    while (true) {
      const snapshot = this.takePending();
      if (!snapshot) break;
      let index = 0;
      try {
        for (; index < snapshot.length; index += 1) {
          const delta = snapshot[index]!;
          await this.persistDelta(delta);
          if (!this.hasPendingFor(delta.collection)) this.dirty.delete(delta.collection);
        }
      } catch (err) {
        for (let i = index; i < snapshot.length; i += 1) {
          const delta = snapshot[i]!;
          this.restorePending(delta);
          this.dirty.add(delta.collection);
        }
        throw err;
      }
    }
  }

  private hasNonEmptyWal(collection: RepoCollection): boolean {
    const walFile = this.walFileFor(collection);
    try {
      const stat = fs.statSync(walFile);
      return stat.size > 0;
    } catch {
      return false;
    }
  }

  private async appendWalChunk(
    collection: RepoCollection,
    chunk: string,
    opCount: number
  ): Promise<void> {
    const walFile = this.walFileFor(collection);
    const prefix = this.walNeedsNewline.get(collection) ? '\n' : '';
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    const existingBytes = this.walSizes.get(collection) ?? 0;
    try {
      await fs.promises.appendFile(walFile, `${prefix}${chunk}`, 'utf8');
    } catch (err) {
      // A partially appended line must not corrupt the next append; the loader
      // also ignores invalid trailing lines.
      this.walNeedsNewline.set(collection, true);
      throw err;
    }
    this.walNeedsNewline.set(collection, false);
    this.walSizes.set(
      collection,
      existingBytes + chunkBytes + Buffer.byteLength(prefix, 'utf8')
    );
    this.walOps.set(collection, (this.walOps.get(collection) ?? 0) + opCount);
  }

  private async persistDelta(delta: PersistedDelta): Promise<void> {
    const { collection } = delta;
    const deltaOps = delta.delta.opCount;
    const smallStore = this.totalRowCount() <= DIRECT_SNAPSHOT_MAX_ROWS;
    const existingOps = this.walOps.get(collection) ?? 0;
    const compactOps = existingOps + deltaOps >= this.walCompactOps;

    if (smallStore || compactOps) {
      // Capture synchronously before any await: the snapshot must match the
      // state right after this delta (excluding later mutations).
      const captured = this.captureSnapshot(collection);
      // A snapshot replaces the WAL baseline. If an older WAL is still on
      // disk, append this delta first so a crash between snapshot rename and
      // WAL unlink idempotently replays the exact same state onto the snapshot.
      if (this.hasNonEmptyWal(collection)) {
        const chunk = await this.serializeWalDelta(delta);
        await this.appendWalChunk(collection, chunk, deltaOps);
      }
      await this.writeSnapshot(collection, captured);
      await this.clearWal(collection);
      return;
    }

    let captured: CapturedSnapshot | null = null;
    const chunk = await this.serializeWalDelta(delta, () => {
      // If serialization yields, freeze the state before the first await so a
      // subsequent snapshot still matches the delta written to the WAL.
      if (!captured) captured = this.captureSnapshot(collection);
    });
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    const existingBytes = this.walSizes.get(collection) ?? 0;
    if (existingBytes + chunkBytes > this.walCompactBytes) {
      // Compact instead of letting the WAL grow past the threshold. Capture
      // before the append await so newer mutations stay out of the snapshot
      // and are flushed as a fresh WAL after the old one is dropped.
      if (!captured) captured = this.captureSnapshot(collection);
      await this.appendWalChunk(collection, chunk, deltaOps);
      await this.writeSnapshot(collection, captured);
      await this.clearWal(collection);
      return;
    }

    await this.appendWalChunk(collection, chunk, deltaOps);
  }

  private async clearWal(collection: RepoCollection): Promise<void> {
    const walFile = this.walFileFor(collection);
    try {
      await fs.promises.unlink(walFile);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        // The snapshot is already durable; a leftover WAL is idempotently
        // replayed on boot, so do not fail the flush.
        console.warn(`[repo] 清理 WAL ${walFile} 失败：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    this.walSizes.set(collection, 0);
    this.walOps.set(collection, 0);
    this.walNeedsNewline.set(collection, false);
  }

  private async serializeWalDelta(
    delta: PersistedDelta,
    beforeFirstYield?: () => void
  ): Promise<string> {
    const parts: string[] = [];
    const yieldState = { last: Date.now() };
    let counter = 0;
    let notifiedYield = false;
    const maybeYieldWal = async (): Promise<void> => {
      if (Date.now() - yieldState.last < 4) return;
      if (!notifiedYield) {
        notifiedYield = true;
        beforeFirstYield?.();
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
      yieldState.last = Date.now();
    };
    const push = async (line: string): Promise<void> => {
      parts.push(line, '\n');
      counter += 1;
      if (counter % 128 === 0) await maybeYieldWal();
    };
    if (delta.kind === 'simple') {
      if (delta.delta.clear) await push('{"op":"clear"}');
      for (const [key, op] of delta.delta.ops) {
        if (op.op === 'put') {
          await push(JSON.stringify({ key, op: 'put', value: op.value }));
        } else {
          await push(JSON.stringify({ key, op: 'del' }));
        }
      }
      return parts.join('');
    }
    const inv = delta.delta;
    if (inv.clear) await push('{"op":"clear"}');
    for (const [token, row] of inv.tokenRows) {
      await push(JSON.stringify({ op: 'token', token, row }));
    }
    for (const [token, map] of inv.postingOps) {
      for (const [objectId, postings] of map) {
        await push(JSON.stringify({ op: 'posting', token, object_id: objectId, postings }));
      }
    }
    return parts.join('');
  }

  private serializeWalDeltaSync(delta: PersistedDelta): string {
    if (delta.kind === 'simple') {
      const lines: string[] = [];
      if (delta.delta.clear) lines.push('{"op":"clear"}');
      for (const [key, op] of delta.delta.ops) {
        if (op.op === 'put') lines.push(JSON.stringify({ key, op: 'put', value: op.value }));
        else lines.push(JSON.stringify({ key, op: 'del' }));
      }
      return lines.length > 0 ? `${lines.join('\n')}\n` : '';
    }
    const inv = delta.delta;
    const lines: string[] = [];
    if (inv.clear) lines.push('{"op":"clear"}');
    for (const [token, row] of inv.tokenRows) {
      lines.push(JSON.stringify({ op: 'token', token, row }));
    }
    for (const [token, map] of inv.postingOps) {
      for (const [objectId, postings] of map) {
        lines.push(JSON.stringify({ op: 'posting', token, object_id: objectId, postings }));
      }
    }
    return lines.length > 0 ? `${lines.join('\n')}\n` : '';
  }

  /** Synchronously freezes the collection state so async serialization is consistent. */
  private captureSnapshot(collection: RepoCollection): CapturedSnapshot {
    if (collection === 'inverted_index') {
      const entries: Array<[string, unknown]> = [];
      for (const [token, bucket] of this.invertedPostings) {
        const postings: InvertedPosting[] = [];
        for (const list of bucket.values()) {
          for (const posting of list) postings.push(posting);
        }
        entries.push([token, postings]);
      }
      return { inverted: true, entries: orderRowsEntries(entries) };
    }
    return {
      inverted: false,
      entries: orderRowsEntries(Array.from(this.mapFor(collection).entries())),
    };
  }

  /** Async chunked snapshot serializer (byte-identical to JSON.stringify). */
  private async serializeSnapshot(
    collection: RepoCollection,
    captured: CapturedSnapshot
  ): Promise<string> {
    const savedAt = new Date().toISOString();
    const parts: string[] = [
      `{"version":1,"collection":${JSON.stringify(collection)},"saved_at":${JSON.stringify(savedAt)},"rows":{`,
    ];
    const yieldState = { last: Date.now() };
    let first = true;
    if (captured.inverted) {
      // Materialize one row at a time and yield between rows so hot shared
      // tokens cannot monopolize the event loop.
      for (const [token, rawPostings] of captured.entries) {
        const postings = rawPostings as InvertedPosting[];
        const row: InvertedTokenRow = { token, postings };
        parts.push(`${first ? '' : ','}${JSON.stringify(token)}:${JSON.stringify(row)}`);
        first = false;
        await maybeYield(yieldState);
      }
    } else {
      for (const [key, value] of captured.entries) {
        if (value === undefined) continue;
        const encoded = JSON.stringify(value);
        if (encoded === undefined) continue;
        parts.push(`${first ? '' : ','}${JSON.stringify(key)}:${encoded}`);
        first = false;
        await maybeYield(yieldState);
      }
    }
    parts.push('}}');
    return parts.join('');
  }

  private serializeSnapshotSync(collection: RepoCollection): string {
    let rows: Record<string, unknown>;
    if (collection === 'inverted_index') {
      rows = {};
      for (const [token, bucket] of this.invertedPostings) {
        const postings: InvertedPosting[] = [];
        for (const list of bucket.values()) {
          for (const posting of list) postings.push(posting);
        }
        rows[token] = { token, postings };
      }
    } else {
      rows = Object.fromEntries(this.mapFor(collection));
    }
    const payload: CollectionFile = {
      version: 1,
      collection,
      saved_at: new Date().toISOString(),
      rows,
    };
    return JSON.stringify(payload);
  }

  private async writeSnapshot(
    collection: RepoCollection,
    captured: CapturedSnapshot
  ): Promise<void> {
    const body = await this.serializeSnapshot(collection, captured);
    const file = this.fileFor(collection);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, body, 'utf8');
    await fs.promises.rename(tmp, file);
  }

  private writeSnapshotSync(collection: RepoCollection): void {
    const body = this.serializeSnapshotSync(collection);
    const file = this.fileFor(collection);
    const tmp = `${file}.${process.pid}.sync.tmp`;
    fs.writeFileSync(tmp, body, 'utf8');
    fs.renameSync(tmp, file);
  }

  private appendWalChunkSync(
    collection: RepoCollection,
    chunk: string,
    opCount: number
  ): void {
    const walFile = this.walFileFor(collection);
    const prefix = this.walNeedsNewline.get(collection) ? '\n' : '';
    const chunkBytes = Buffer.byteLength(chunk, 'utf8');
    const existingBytes = this.walSizes.get(collection) ?? 0;
    try {
      fs.appendFileSync(walFile, `${prefix}${chunk}`, 'utf8');
    } catch (err) {
      this.walNeedsNewline.set(collection, true);
      throw err;
    }
    this.walNeedsNewline.set(collection, false);
    this.walSizes.set(
      collection,
      existingBytes + chunkBytes + Buffer.byteLength(prefix, 'utf8')
    );
    this.walOps.set(collection, (this.walOps.get(collection) ?? 0) + opCount);
  }

  private clearWalSync(collection: RepoCollection): void {
    const walFile = this.walFileFor(collection);
    try {
      fs.unlinkSync(walFile);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        console.warn(
          `[repo] 清理 WAL ${walFile} 失败：${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    this.walSizes.set(collection, 0);
    this.walOps.set(collection, 0);
    this.walNeedsNewline.set(collection, false);
  }

  /**
   * Synchronous best-effort flush for process shutdown (`SIGINT` / `SIGTERM` /
   * `exit`), where awaiting an async write is not an option. When `all` is
   * false (normal exit fallback) only pending deltas are written; when `all`
   * is set every collection is rewritten as a full snapshot.
   */
  flushSync(all = false): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (all) {
      for (const collection of REPO_COLLECTIONS) {
        this.writeSnapshotSync(collection);
        this.clearWalSync(collection);
      }
      this.pendingSimple.clear();
      this.pendingInverted.clear = false;
      this.pendingInverted.tokenRows.clear();
      this.pendingInverted.postingOps.clear();
      this.dirty.clear();
      return;
    }

    const snapshot = this.takePending();
    if (!snapshot) return;
    let index = 0;
    try {
      for (; index < snapshot.length; index += 1) {
        const delta = snapshot[index]!;
        const { collection } = delta;
        const smallStore = this.totalRowCount() <= DIRECT_SNAPSHOT_MAX_ROWS;
        const existingOps = this.walOps.get(collection) ?? 0;
        const compactOps = existingOps + delta.delta.opCount >= this.walCompactOps;
        if (smallStore || compactOps) {
          if (this.hasNonEmptyWal(collection)) {
            this.appendWalChunkSync(collection, this.serializeWalDeltaSync(delta), delta.delta.opCount);
          }
          this.writeSnapshotSync(collection);
          this.clearWalSync(collection);
        } else {
          const chunk = this.serializeWalDeltaSync(delta);
          const chunkBytes = Buffer.byteLength(chunk, 'utf8');
          const existingBytes = this.walSizes.get(collection) ?? 0;
          if (existingBytes + chunkBytes > this.walCompactBytes) {
            this.appendWalChunkSync(collection, chunk, delta.delta.opCount);
            this.writeSnapshotSync(collection);
            this.clearWalSync(collection);
          } else {
            this.appendWalChunkSync(collection, chunk, delta.delta.opCount);
          }
        }
        if (!this.hasPendingFor(collection)) this.dirty.delete(collection);
      }
    } catch (err) {
      for (let i = index; i < snapshot.length; i += 1) {
        const delta = snapshot[i]!;
        this.restorePending(delta);
        this.dirty.add(delta.collection);
      }
      throw err;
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
