import {
  applyPhraseBonus,
  applySyncOp,
  buildDocTokenFields,
  buildSearchDoc,
  buildRunContributionRows,
  compareHLC,
  compareSearchResults,
  diffRunOutputs,
  extractCjkPhrases,
  listSpecs,
  normalizeLegacyBundle,
  planHistoryEntries,
  queryInvertedIndex,
  registerSpec,
  tickHLC,
  tokenPostingsForDoc,
  tokenizeSearch,
  validateCustomSpecRow,
  validateImportBundle,
  type ActivityLog,
  type AiDebugLog,
  applyFeedbackToLog,
  sortAiDebugLogs,
  collectDueReminders,
  DUE_REMINDER_DEFAULTS,
  markReminderSeen,
  REMINDER_SEEN_META_KEY,
  reminderFromRef,
  reminderLogId,
  toReminderActivityLog,
  type BlobRecord,
  type DocTokenRow,
  type ExportBundle,
  type InvertedPosting,
  type InvertedTokenRow,
  type ObjectEmbedding,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingRun,
  type PutObjectOptions,
  type RawEntry,
  type DueReminder,
  type ReminderAckInput,
  type ReminderSeenMap,
  type RunContributionRow,
  type SearchDoc,
  type SearchHistoryEntry,
  type SearchIndexField,
  type SearchResult,
  type ShiguangObject,
  type ShiguangRepository,
  type SpecDefinition,
  type SyncOp,
  VersionConflictError,
} from '../../packages/core/src/index';
import {
  LocalBlobStore,
  describeBlobStore,
  parseBlobDataUrl,
  toBlobDataUrl,
  type BlobRecordPort,
  type BlobStore,
} from '../../packages/core/src/index';
import type { PersistentStore, RepoCollection } from './store';

/**
 * `ServerRepository` — the server-side implementation of the
 * `ShiguangRepository` contract (ADR-008).
 *
 * Every method mirrors `src/adapters/indexeddb-repo.ts` one-for-one, but the
 * backing rows live in a `PersistentStore` (in-memory maps mirrored to JSON
 * files) instead of IndexedDB. Derived state is maintained here, on the
 * server, exactly like the IndexedDB repository maintained it in the browser:
 *
 * - `search_docs` / `inverted_index` / `doc_tokens` — rebuilt from objects via
 *   the same `@shiguang/core` pure functions (`buildSearchDoc`,
 *   `buildDocTokenFields`, `queryInvertedIndex`, …);
 * - `run_contributions` — object_id -> raw_ids map maintained incrementally by
 *   `putProcessingRun` / `deleteProcessingRun` / `deleteRawEntry` and used by
 *   `putObject` to derive `history_text`.
 *
 * Keeping the derived state on the server (instead of re-building it per
 * browser tab) means every connected tab/device searches the same index and
 * `query()` behaves identically to the IndexedDB implementation.
 */

const CUSTOM_URN_PREFIX = 'urn:shiguang:object:custom:';

/**
 * `LocalBlobStore` 的元数据端口：直接读写 `PersistentStore` 的 `blobs` 集合，
 * 因此本地模式的落盘形状与 ADR-008 完全一致（`blobs.json` 里一行一个
 * `BlobRecord`，二进制仍是 base64 `data_url`）。
 */
export function createStoreBlobRecordPort(store: PersistentStore): BlobRecordPort {
  return {
    async get(blobId) {
      return store.get<BlobRecord>('blobs', blobId) ?? null;
    },
    async put(record) {
      store.put('blobs', record.blob_id, record);
    },
  };
}

export interface ServerRepositoryOptions {
  /**
   * 二进制后端（ADR-017）。缺省 = `LocalBlobStore` 绑定同一 `PersistentStore`，
   * 与改造前的行为逐字节一致（`blobs.json` 一行即二进制 + 元数据）。
   */
  blobStore?: BlobStore;
  /**
   * F-06：为 true 时构造函数不做启动自检，由 `server.ts` 在端口监听之后
   * 显式调用 `runStartupSelfCheck()`（漂移修复走后台 setImmediate，不阻塞
   * 监听）。缺省 false：构造时同步完成轻量抽检 + 漂移自愈（测试 / 内嵌）。
   */
  deferStartupCheck?: boolean;
}

export interface DerivedStateCheckResult {
  driftDetected: boolean;
  driftCount: number;
  sampleSize: number;
  checkedObjects: number;
  objectCount: number;
  docCount: number;
  issues: string[];
  durationMs: number;
}

export interface StartupSelfCheckResult extends DerivedStateCheckResult {
  rebuilt: boolean;
  repairMs: number;
  rebuiltObjects: number;
}

function relationKey(rel: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>): string {
  return `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
}

function samePostingFields(
  postings: InvertedPosting[] | undefined,
  fields: SearchIndexField[] | undefined
): boolean {
  const length = postings?.length ?? 0;
  if (length !== (fields?.length ?? 0)) return false;
  if (length === 0) return true;
  // Lightweight array comparison (no Set allocation): order-independent like
  // the previous Set-based check, but O(F²) over the tiny per-token field list.
  for (let i = 0; i < fields!.length; i += 1) {
    const field = fields![i]!;
    let found = false;
    for (let j = 0; j < postings!.length; j += 1) {
      if (postings![j]!.field === field) {
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

function sameTokenList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  for (const token of a) {
    if (!setB.has(token)) return false;
  }
  return true;
}

/** Builds the full inverted-index rows for a set of docs (rebuild path). */
function accumulateIndexRows(docs: SearchDoc[]): {
  tokenRows: InvertedTokenRow[];
  docTokenRows: DocTokenRow[];
} {
  const postingsByToken = new Map<string, InvertedPosting[]>();
  const docTokenRows: DocTokenRow[] = [];
  for (const doc of docs) {
    const tokenFields = buildDocTokenFields(doc);
    docTokenRows.push({ object_id: doc.object_id, tokens: Array.from(tokenFields.keys()) });
    for (const [token, fields] of tokenFields) {
      const postings = postingsByToken.get(token) ?? [];
      postings.push(...tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields));
      postingsByToken.set(token, postings);
    }
  }
  const tokenRows = Array.from(postingsByToken.entries()).map(([token, postings]) => ({
    token,
    postings,
  }));
  return { tokenRows, docTokenRows };
}

function samePostings(a: InvertedPosting[] | undefined, b: InvertedPosting[]): boolean {
  const left = a ?? [];
  if (left.length !== b.length) return false;
  const key = (p: InvertedPosting): string => `${p.object_id}|${p.field}|${p.weight}`;
  const leftKeys = left.map(key).sort();
  const rightKeys = b.map(key).sort();
  for (let i = 0; i < leftKeys.length; i += 1) {
    if (leftKeys[i] !== rightKeys[i]) return false;
  }
  return true;
}

/** Built-in spec URNs registered in `@shiguang/core` (custom recipes excluded). */
function builtinSpecUrns(): string[] {
  return Array.from(new Set(listSpecs().map((spec) => spec.spec_urn))).filter(
    (urn) => !urn.startsWith(CUSTOM_URN_PREFIX)
  );
}

export class ServerRepository implements ShiguangRepository {
  private readonly blobStore: BlobStore;
  private rebuilding = false;
  private derivedConsistent = true;
  private lastDriftRepairAt: string | null = null;
  private driftRepairedCount = 0;
  private startupSelfCheckResult: StartupSelfCheckResult | null = null;
  private startupSelfCheckStarted = false;
  /**
   * Optional observer for search-doc lifecycle (hybrid search semantic index).
   * Never called unless a listener is registered (semantic routes / server boot),
   * so plain repository tests / CLI usage stay offline.
   */
  private searchDocListener:
    | ((event: { object_id: string; removed: boolean; reset?: boolean }) => void)
    | null = null;

  /** Registers the search-doc change listener (one listener; last write wins). */
  setSearchDocListener(
    listener: ((event: { object_id: string; removed: boolean; reset?: boolean }) => void) | null
  ): void {
    this.searchDocListener = listener;
  }

  constructor(
    private readonly store: PersistentStore,
    options: ServerRepositoryOptions = {}
  ) {
    this.blobStore =
      options.blobStore ??
      new LocalBlobStore({ records: createStoreBlobRecordPort(store) });
    if (!options.deferStartupCheck) {
      this.runStartupSelfCheckSync();
    }
  }

  /** 二进制后端实例（路由层流式代理用）。 */
  get blob_store(): BlobStore {
    return this.blobStore;
  }

  // ---- persistence helpers ----

  /** Flushes pending writes to disk (used by the HTTP layer / shutdown). */
  flush(): Promise<void> {
    return this.store.flush();
  }

  flushSync(all = false): void {
    this.store.flushSync(all);
  }

  async close(): Promise<void> {
    await this.store.close();
  }

  stats(): ReturnType<PersistentStore['stats']> & {
    blob_store: string;
    derived_consistent: boolean;
    last_drift_repair_at: string | null;
    drift_repaired_count: number;
    rebuilding: boolean;
  } {
    return {
      ...this.store.stats(),
      blob_store: describeBlobStore(this.blobStore),
      derived_consistent: this.derivedConsistent,
      last_drift_repair_at: this.lastDriftRepairAt,
      drift_repaired_count: this.driftRepairedCount,
      rebuilding: this.rebuilding,
    };
  }

  isDerivedRebuilding(): boolean {
    return this.rebuilding;
  }

  isDerivedConsistent(): boolean {
    return this.derivedConsistent;
  }

  // ---- meta ----

  async getMeta<T>(key: string): Promise<T | null> {
    const value = this.store.get<T>('meta', key);
    return value === undefined ? null : value;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    this.store.put('meta', key, value);
  }

  // ---- ObjectStore ----

  async getObject(objectId: string): Promise<ShiguangObject | null> {
    return this.store.get<ShiguangObject>('objects', objectId) ?? null;
  }

  async listObjects(options?: {
    specUrn?: string;
    includeDeleted?: boolean;
  }): Promise<ShiguangObject[]> {
    return this.store
      .getAll<ShiguangObject>('objects')
      .filter((obj) => (options?.includeDeleted ? true : !obj.deleted_at))
      .filter((obj) => (options?.specUrn ? obj.spec_urn === options.specUrn : true))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async putObject(obj: ShiguangObject, options?: PutObjectOptions): Promise<void> {
    if (options?.mode === 'merge_ops') {
      const existing = this.store.get<ShiguangObject>('objects', obj.object_id) ?? null;
      if (!existing) {
        throw new Error(`对象不存在：${obj.object_id}`);
      }
      if (
        options.expectedVersionHlc &&
        existing.version_hlc !== options.expectedVersionHlc
      ) {
        throw new VersionConflictError(existing, options.expectedVersionHlc);
      }
      let current = existing;
      let changed = false;
      for (const op of options.ops ?? []) {
        if (!op || typeof op.op_id !== 'string' || !op.op_id.trim()) {
          throw new Error('SyncOp 缺少合法的 op_id。');
        }
        if (op.object_id !== obj.object_id) {
          throw new Error(`SyncOp object_id（${op.object_id}）与目标对象（${obj.object_id}）不一致。`);
        }
        // 幂等：同一 op_id 已落 sync_ops 则跳过，不重复应用也不改版本。
        if (this.store.get<SyncOp>('sync_ops', op.op_id)) continue;
        let applied: ReturnType<typeof applySyncOp>;
        try {
          applied = applySyncOp(current, op);
        } catch (err) {
          throw new Error(`应用 SyncOp ${op.op_id} 失败：${err instanceof Error ? err.message : String(err)}`);
        }
        this.store.put('sync_ops', op.op_id, op);
        if (applied.applied) {
          current = applied.object;
          changed = true;
        }
      }
      if (!changed) return;
      if (compareHLC(current.version_hlc, existing.version_hlc) <= 0) {
        current = { ...current, version_hlc: tickHLC(existing.version_hlc, 'server') };
      }
      this.writeObjectAndIndex(current);
      return;
    }
    if (options?.expectedVersionHlc) {
      const existing = this.store.get<ShiguangObject>('objects', obj.object_id) ?? null;
      if (existing && existing.version_hlc !== options.expectedVersionHlc) {
        throw new VersionConflictError(existing, options.expectedVersionHlc);
      }
    }
    this.writeObjectAndIndex(obj);
  }

  private writeObjectAndIndex(obj: ShiguangObject): void {
    this.store.put('objects', obj.object_id, obj);
    if (obj.deleted_at || obj.purged_at) {
      this.removeDocWithIndex(obj.object_id);
      return;
    }
    const previous = this.getStoredDoc(obj.object_id);
    const history = this.collectHistoryEntries(obj, previous);
    this.writeDocWithIndex(buildSearchDoc(obj, { history }));
  }

  /** Undo support: hard-deletes an object and everything derived from it. */
  async hardDeleteObject(objectId: string): Promise<void> {
    this.store.delete('objects', objectId);
    for (const op of this.store.getAll<SyncOp>('sync_ops')) {
      if (op.object_id === objectId) this.store.delete('sync_ops', op.op_id);
    }
    for (const rel of this.store.getAll<ObjectRelation>('object_relations')) {
      if (rel.src_id === objectId || rel.dst_id === objectId) {
        this.store.delete('object_relations', relationKey(rel));
      }
    }
    this.store.delete('run_contributions', objectId);
    this.store.delete('embeddings', objectId);
    this.removeDocWithIndex(objectId);
  }

  // ---- OpLogStore ----

  async appendOp(op: SyncOp): Promise<void> {
    this.store.put('sync_ops', op.op_id, op);
  }

  async listOps(objectId?: string): Promise<SyncOp[]> {
    return this.store
      .getAll<SyncOp>('sync_ops')
      .filter((op) => (objectId ? op.object_id === objectId : true))
      .sort((a, b) => b.hlc.localeCompare(a.hlc));
  }

  async putSnapshot(snapshot: ObjectSnapshot): Promise<void> {
    this.store.put('object_snapshots', snapshot.snapshot_id, snapshot);
  }

  async listSnapshots(objectId?: string): Promise<ObjectSnapshot[]> {
    return this.store
      .getAll<ObjectSnapshot>('object_snapshots')
      .filter((sn) => (objectId ? sn.object_id === objectId : true))
      .sort((a, b) => b.through_hlc.localeCompare(a.through_hlc));
  }

  // ---- Blob 元数据 + 二进制（ADR-017） ----

  /** 元数据行（s3 模式下行内无 base64 时，按需从 BlobStore 回填 `data_url`）。 */
  async getBlob(blobId: string): Promise<BlobRecord | null> {
    const row = this.store.get<BlobRecord>('blobs', blobId) ?? null;
    if (!row) return null;
    if (row.local_state === 'purged' || row.data_url) return row;
    // s3 模式：服务端代理拉取二进制并回填 data_url，调用方（文档解析 / JSON
    // 路由 / 导出包）看到的形状与 local 模式完全一致，且不暴露对象存储 URL。
    try {
      const bytes = await this.blobStore.get(blobId);
      if (bytes) return { ...row, data_url: toBlobDataUrl(bytes, row.mime_type) };
    } catch (err) {
      console.warn(
        `[repo] BlobStore 读取 ${blobId} 失败，返回元数据：${err instanceof Error ? err.message : String(err)}`
      );
    }
    return row;
  }

  async listBlobs(): Promise<BlobRecord[]> {
    const rows = this.store.getAll<BlobRecord>('blobs');
    if (this.blobStore.describe?.().backend !== 's3') return rows;
    // s3 模式：回填 data_url，让 /api/repo/blobs 的响应形状与 local 模式完全
    // 一致（前端仍用 blob_id 引用 + data_url 渲染，零改动；local 模式本就
    // 返回全量 base64，只是这里多一跳对象存储）。逐条 best-effort，单行
    // 失败不拖垮列表。分批限流，避免一次打满连接池。
    const backfilled: BlobRecord[] = new Array(rows.length);
    const pending = rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.local_state !== 'purged' && !row.data_url);
    const batchSize = 8;
    for (let offset = 0; offset < pending.length; offset += batchSize) {
      const batch = pending.slice(offset, offset + batchSize);
      const settled = await Promise.all(
        batch.map(async ({ row }) => {
          try {
            const bytes = await this.blobStore.get(row.blob_id);
            return bytes ? { ...row, data_url: toBlobDataUrl(bytes, row.mime_type) } : row;
          } catch {
            return row;
          }
        })
      );
      batch.forEach(({ index }, position) => {
        backfilled[index] = settled[position]!;
      });
    }
    rows.forEach((row, index) => {
      if (!backfilled[index]) backfilled[index] = row;
    });
    return backfilled;
  }

  /**
   * 写 blob：二进制交给注入的 `BlobStore`，元数据（`filename` / `local_state` /
   * `created_at` / 缩略图 id）留在 `blobs` 集合。
   *
   * - local 模式：`LocalBlobStore` 写的就是同一行（含 base64 `data_url`），
   *   结果与改造前逐字节一致；
   * - s3 模式：二进制进对象存储，行内 `local_state` 记为 `remote_only`、
   *   不再保留 `data_url`（避免把大 base64 塞回 JSON）。
   *
   * `data_url` 解码失败（历史 / 异常行）时只落元数据，不阻断写入。
   */
  async putBlob(blob: BlobRecord): Promise<void> {
    const decoded = parseBlobDataUrl(blob.data_url);
    const existing = this.store.get<BlobRecord>('blobs', blob.blob_id) ?? null;
    if (decoded) {
      await this.blobStore.put(blob.blob_id, decoded.bytes, blob.mime_type);
    }
    const s3Mode = this.blobStore.describe?.().backend === 's3';
    const next: BlobRecord = {
      ...(existing ?? {}),
      ...blob,
      blob_id: blob.blob_id,
      size_bytes:
        typeof blob.size_bytes === 'number' && blob.size_bytes > 0
          ? blob.size_bytes
          : decoded
            ? decoded.bytes.byteLength
            : (existing?.size_bytes ?? 0),
      local_state:
        s3Mode && decoded
          ? 'remote_only'
          : (blob.local_state ?? existing?.local_state ?? 'present'),
    };
    if ((s3Mode && decoded) || (!decoded && !blob.data_url)) {
      delete next.data_url;
    }
    this.store.put('blobs', next.blob_id, next);
  }

  /**
   * 读二进制（路由层流式代理 / 文档解析用）：
   * 本地有 base64 就先返回本地（零网络）；否则问 `BlobStore`（s3 模式下即
   * 对象存储）。两边都没有返回 null。
   */
  async getBlobBytes(
    blobId: string
  ): Promise<{ bytes: Uint8Array; mime_type: string; source: 'local' | 'blob_store' } | null> {
    // 注意：这里读「落盘行」而不是 getBlob()——s3 模式下 getBlob 会按需回填
    // data_url，那会让来源语义失真（明明从对象存储拉的，却报成 local）。
    const stored = this.store.get<BlobRecord>('blobs', blobId) ?? null;
    const localDecoded = parseBlobDataUrl(stored?.data_url);
    if (localDecoded) {
      return {
        bytes: localDecoded.bytes,
        mime_type: stored?.mime_type || localDecoded.contentType,
        source: 'local',
      };
    }
    const bytes = await this.blobStore.get(blobId);
    if (!bytes) return null;
    return {
      bytes,
      mime_type: stored?.mime_type || 'application/octet-stream',
      source: 'blob_store',
    };
  }

  /**
   * 读二进制失败时**回退本地**（s3 模式漂移 / 迁移未完成 / 对象存储短暂不可用）：
   * 只读本地 `blobs.json`，绝不因网络问题让预览与解析整体失败。
   */
  async getBlobBytesWithFallback(
    blobId: string
  ): Promise<{ bytes: Uint8Array; mime_type: string; source: 'local' | 'blob_store' } | null> {
    try {
      return await this.getBlobBytes(blobId);
    } catch (err) {
      console.warn(
        `[repo] BlobStore 读取 ${blobId} 失败，回退本地：${err instanceof Error ? err.message : String(err)}`
      );
      const record = await this.getBlob(blobId);
      const localDecoded = parseBlobDataUrl(record?.data_url);
      if (!localDecoded) return null;
      return {
        bytes: localDecoded.bytes,
        mime_type: record?.mime_type || localDecoded.contentType,
        source: 'local',
      };
    }
  }

  /**
   * 清理 blob：二进制两边都删（对象存储 + 本地 base64），元数据行保留为
   * `local_state: 'purged'` 墓碑（与改造前一致，引用它的对象不受影响）。
   */
  async purgeBlob(blobId: string): Promise<void> {
    const existing = await this.getBlob(blobId);
    if (!existing) return;
    try {
      await this.blobStore.delete(blobId);
    } catch (err) {
      console.warn(
        `[repo] 清理 blob ${blobId} 二进制失败（元数据仍标记 purged）：${err instanceof Error ? err.message : String(err)}`
      );
    }
    const purged: BlobRecord = {
      ...existing,
      local_state: 'purged',
      size_bytes: 0,
    };
    delete purged.data_url;
    this.store.put('blobs', purged.blob_id, purged);
  }

  // ---- Raw entries / processing runs / relations ----

  async listRawEntries(): Promise<RawEntry[]> {
    // 契约只做主键形状校验，历史数据可能缺 captured_at（QA 观察：整个列表
    // 接口 502 就因为一行 undefined.localeCompare）。排序前对空值兜底，
    // 缺字段的行排到最后而不是让整个接口挂掉。
    return this.store
      .getAll<RawEntry>('raw_entries')
      .sort((a, b) =>
        String(b?.captured_at ?? '').localeCompare(String(a?.captured_at ?? ''))
      );
  }

  async putRawEntry(entry: RawEntry): Promise<void> {
    // 写入口兜底：缺 captured_at 时补 now（ISO），保证列表排序与
    // 历史页时间轴始终有可比字段。
    const capturedAt =
      typeof entry?.captured_at === 'string' && entry.captured_at.trim()
        ? entry.captured_at
        : new Date().toISOString();
    this.store.put('raw_entries', entry.raw_id, { ...entry, captured_at: capturedAt });
  }

  /** Undo support: removes a raw entry and drops it from contribution rows. */
  async deleteRawEntry(rawId: string): Promise<void> {
    for (const row of this.store.getAll<RunContributionRow>('run_contributions')) {
      if (!row.raw_ids.includes(rawId)) continue;
      const next = row.raw_ids.filter((id) => id !== rawId);
      if (next.length === 0) this.store.delete('run_contributions', row.object_id);
      else this.store.put('run_contributions', row.object_id, { ...row, raw_ids: next });
    }
    this.store.delete('raw_entries', rawId);
  }

  async listProcessingRuns(rawId?: string): Promise<ProcessingRun[]> {
    return this.store
      .getAll<ProcessingRun>('processing_runs')
      .filter((r) => (rawId ? r.raw_id === rawId : true))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /**
   * Stores the run AND incrementally maintains the `run_contributions` map
   * (object_id -> raw_ids) for the objects this run's outputs gained/lost.
   */
  async putProcessingRun(run: ProcessingRun): Promise<void> {
    const previous = this.store.get<ProcessingRun>('processing_runs', run.run_id);
    const { added, removed } = diffRunOutputs(previous?.outputs, run.outputs);
    const touched = Array.from(new Set([...added, ...removed]));
    for (const objectId of touched) {
      const row = this.store.get<RunContributionRow>('run_contributions', objectId) ?? {
        object_id: objectId,
        raw_ids: [],
      };
      const ids = new Set(row.raw_ids);
      if (added.includes(objectId)) ids.add(run.raw_id);
      if (removed.includes(objectId)) ids.delete(run.raw_id);
      if (ids.size === 0) {
        this.store.delete('run_contributions', objectId);
      } else {
        this.store.put('run_contributions', objectId, {
          object_id: objectId,
          raw_ids: Array.from(ids),
        });
      }
    }
    this.store.put('processing_runs', run.run_id, run);
  }

  /**
   * Undo support: removes a processing run and rolls back its
   * run_contributions rows (keeping raw_ids still produced by other runs of
   * the same raw entry).
   */
  async deleteProcessingRun(runId: string): Promise<void> {
    const run = this.store.get<ProcessingRun>('processing_runs', runId);
    if (!run) return;
    const allRuns = this.store.getAll<ProcessingRun>('processing_runs');
    const remainingOutputs = new Set<string>();
    for (const other of allRuns) {
      if (other.run_id === runId) continue;
      if (other.raw_id !== run.raw_id) continue;
      if (other.status !== 'succeeded') continue;
      for (const out of other.outputs ?? []) remainingOutputs.add(out.object_id);
    }
    const affected = Array.from(new Set((run.outputs ?? []).map((out) => out.object_id))).filter(
      (objectId) => !remainingOutputs.has(objectId)
    );
    for (const objectId of affected) {
      const row = this.store.get<RunContributionRow>('run_contributions', objectId);
      if (!row) continue;
      const next = row.raw_ids.filter((id) => id !== run.raw_id);
      if (next.length === 0) this.store.delete('run_contributions', objectId);
      else this.store.put('run_contributions', objectId, { ...row, raw_ids: next });
    }
    this.store.delete('processing_runs', runId);
  }

  async listRelations(objectId?: string): Promise<ObjectRelation[]> {
    return this.store
      .getAll<ObjectRelation>('object_relations')
      .filter((r) => (objectId ? r.src_id === objectId || r.dst_id === objectId : true));
  }

  async putRelation(relation: ObjectRelation): Promise<void> {
    this.store.put('object_relations', relationKey(relation), relation);
  }

  async deleteRelation(
    relation: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>
  ): Promise<void> {
    this.store.delete('object_relations', relationKey(relation));
  }

  // ---- Custom specs (ADR-005 §4) ----

  async listCustomSpecs(): Promise<SpecDefinition[]> {
    return this.store
      .getAll<SpecDefinition>('custom_specs')
      .sort((a, b) => a.spec_urn.localeCompare(b.spec_urn));
  }

  async putCustomSpec(spec: SpecDefinition): Promise<void> {
    this.store.put('custom_specs', spec.spec_urn, spec);
  }

  async removeCustomSpec(specUrn: string): Promise<void> {
    this.store.delete('custom_specs', specUrn);
  }

  // ---- SearchIndex ----

  async upsertDoc(doc: SearchDoc): Promise<void> {
    this.writeDocWithIndex(doc);
  }

  async removeDoc(objectId: string): Promise<void> {
    this.removeDocWithIndex(objectId);
  }

  async getDoc(objectId: string): Promise<SearchDoc | null> {
    return this.getStoredDoc(objectId);
  }

  private getStoredDoc(objectId: string): SearchDoc | null {
    return this.store.get<SearchDoc>('search_docs', objectId) ?? null;
  }

  /**
   * History 只存「用户原始输入文本」：凡是不再属于当前对象的 raw_entries，
   * 只要曾经贡献过它（由 run_contributions 增量映射推导），就留一句原文。
   */
  private collectHistoryEntries(
    obj: ShiguangObject,
    previous: SearchDoc | null
  ): SearchHistoryEntry[] {
    const row = this.store.get<RunContributionRow>('run_contributions', obj.object_id);
    const directIds = new Set(obj.raw_entry_ids ?? []);
    const contributed = (row?.raw_ids ?? []).filter((id) => !directIds.has(id));

    const rawsById = new Map<string, RawEntry>();
    for (const id of contributed) {
      const raw = this.store.get<RawEntry>('raw_entries', id);
      if (raw) rawsById.set(id, raw);
    }
    return planHistoryEntries(obj, previous, contributed, rawsById);
  }

  /**
   * Stores the doc and incrementally diffs it into the inverted index via the
   * `(token, object_id)` secondary map: O(tokens × fields), no full-row filter.
   */
  private writeDocWithIndex(doc: SearchDoc): void {
    const oldRow = this.store.get<DocTokenRow>('doc_tokens', doc.object_id);
    const nextTokenFields = buildDocTokenFields(doc);

    const touched = new Set<string>(oldRow?.tokens ?? []);
    for (const token of nextTokenFields.keys()) touched.add(token);

    for (const token of touched) {
      const fields = nextTokenFields.get(token);
      const oldPostingsForDoc = this.store.getInvertedPostings(token, doc.object_id);
      // unchanged (doc, token, fields) triple → skip the row write entirely
      if (samePostingFields(oldPostingsForDoc, fields)) continue;
      if (!fields) {
        this.store.deleteInvertedPostings(token, doc.object_id);
        continue;
      }
      this.store.setInvertedPostings(
        token,
        doc.object_id,
        tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields)
      );
    }

    const nextTokens = Array.from(nextTokenFields.keys());
    if (!oldRow || !sameTokenList(oldRow.tokens, nextTokens)) {
      this.store.put('doc_tokens', doc.object_id, {
        object_id: doc.object_id,
        tokens: nextTokens,
      });
    }
    this.store.put('search_docs', doc.object_id, doc);
    this.searchDocListener?.({ object_id: doc.object_id, removed: false });
  }

  private removeDocWithIndex(objectId: string): void {
    const oldRow = this.store.get<DocTokenRow>('doc_tokens', objectId);
    if (oldRow) {
      for (const token of oldRow.tokens) {
        this.store.deleteInvertedPostings(token, objectId);
      }
      this.store.delete('doc_tokens', objectId);
    }
    this.store.delete('search_docs', objectId);
    this.searchDocListener?.({ object_id: objectId, removed: true });
  }

  /**
   * Offline repair channel (ADR-003 §3.1/3.4): rebuilds search_docs from the
   * given objects and reconstructs the full inverted index + doc token tables
   * in the same pass.
   */
  async rebuildAll(objects: ShiguangObject[]): Promise<number> {
    return this.rebuildAllSync(objects);
  }

  private rebuildAllSync(objects: ShiguangObject[]): number {
    const previousById = new Map(
      this.store.getAll<SearchDoc>('search_docs').map((doc) => [doc.object_id, doc])
    );

    const docs: SearchDoc[] = [];
    let count = 0;
    for (const obj of objects) {
      if (obj.deleted_at) continue;
      const previous = previousById.get(obj.object_id) ?? null;
      const history = this.collectHistoryEntries(obj, previous);
      docs.push(buildSearchDoc(obj, { history }));
      count += 1;
    }

    const { tokenRows, docTokenRows } = accumulateIndexRows(docs);
    this.store.clear('search_docs');
    this.store.clear('inverted_index');
    this.store.clear('doc_tokens');
    for (const doc of docs) this.store.put('search_docs', doc.object_id, doc);
    for (const row of tokenRows) this.store.put('inverted_index', row.token, row);
    for (const row of docTokenRows) this.store.put('doc_tokens', row.object_id, row);
    // Full rebuild invalidates every vector's staleness check → ask the
    // semantic indexer to rescan (it still skips unchanged content hashes).
    this.searchDocListener?.({ object_id: '', removed: false, reset: true });
    return count;
  }

  /**
   * F-06 lightweight derived-state self check (startup / health):
   * - key sets: every active object has a search_doc and no stale docs remain;
   * - sample (first `sampleSize` active objects by updated_at desc): rebuild
   *   the expected doc with `buildSearchDoc`, compare `search_docs`,
   *   `doc_tokens` and every `(token, object_id)` posting list against the
   *   incremental `inverted_index` state;
   * - `run_contributions` is compared against `buildRunContributionRows`.
   */
  verifyDerivedState(sampleSize = 50): DerivedStateCheckResult {
    const started = performance.now();
    const issues: string[] = [];
    const objects = this.store.getAll<ShiguangObject>('objects');
    const active = objects.filter((obj) => !obj.deleted_at && !obj.purged_at);
    const activeIds = new Set(active.map((obj) => obj.object_id));
    const docs = new Map(
      this.store.getAll<SearchDoc>('search_docs').map((doc) => [doc.object_id, doc])
    );
    for (const obj of active) {
      if (!docs.has(obj.object_id)) issues.push(`missing_search_doc:${obj.object_id}`);
    }
    for (const id of docs.keys()) {
      if (!activeIds.has(id)) issues.push(`stale_search_doc:${id}`);
    }
    const sample = [...active]
      .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
      .slice(0, Math.max(0, sampleSize));
    for (const obj of sample) {
      const storedDoc = docs.get(obj.object_id);
      if (!storedDoc) continue;
      const history = this.collectHistoryEntries(obj, storedDoc);
      const expectedDoc = buildSearchDoc(obj, { history });
      if (JSON.stringify(expectedDoc) !== JSON.stringify(storedDoc)) {
        issues.push(`search_doc_mismatch:${obj.object_id}`);
        continue;
      }
      const tokenFields = buildDocTokenFields(expectedDoc);
      const storedTokens = this.store.get<DocTokenRow>('doc_tokens', obj.object_id);
      if (!storedTokens || !sameTokenList(storedTokens.tokens, Array.from(tokenFields.keys()))) {
        issues.push(`doc_tokens_mismatch:${obj.object_id}`);
      }
      for (const [token, fields] of tokenFields) {
        const expectedPostings = tokenPostingsForDoc(
          expectedDoc.spec_urn,
          expectedDoc.object_id,
          fields
        );
        const actualPostings = this.store.getInvertedPostings(token, obj.object_id);
        if (!samePostings(actualPostings, expectedPostings)) {
          issues.push(`posting_mismatch:${token}@${obj.object_id}`);
          break;
        }
      }
    }
    // run_contributions: compare derived map from processing_runs.
    const runs = this.store.getAll<ProcessingRun>('processing_runs');
    const expectedContrib = buildRunContributionRows(runs);
    const actualRows = this.store.getAll<RunContributionRow>('run_contributions');
    const actualContrib = new Map(actualRows.map((row) => [row.object_id, new Set(row.raw_ids)]));
    if (expectedContrib.size !== actualContrib.size) {
      issues.push('run_contributions_mismatch');
    } else {
      for (const [objectId, expectedIds] of expectedContrib) {
        const actualIds = actualContrib.get(objectId);
        if (!actualIds || actualIds.size !== expectedIds.size) {
          issues.push(`run_contributions_mismatch:${objectId}`);
          break;
        }
        for (const rawId of expectedIds) {
          if (!actualIds.has(rawId)) {
            issues.push(`run_contributions_mismatch:${objectId}`);
            break;
          }
        }
      }
    }
    const durationMs = performance.now() - started;
    return {
      driftDetected: issues.length > 0,
      driftCount: issues.length,
      sampleSize: sample.length,
      checkedObjects: active.length,
      objectCount: objects.length,
      docCount: docs.size,
      issues: issues.slice(0, 20),
      durationMs: Math.round(durationMs * 100) / 100,
    };
  }

  /** One-shot self-heal from authoritative objects (keeps history via rebuild). */
  private applyDerivedRepair(driftCount: number): number {
    this.rebuilding = true;
    try {
      const objects = this.store.getAll<ShiguangObject>('objects');
      const rebuiltObjects = this.rebuildAllSync(objects);
      this.rebuildRunContributions();
      this.derivedConsistent = true;
      this.lastDriftRepairAt = new Date().toISOString();
      this.driftRepairedCount += Math.max(1, driftCount);
      return rebuiltObjects;
    } finally {
      this.rebuilding = false;
    }
  }

  private logStartupSelfCheck(result: StartupSelfCheckResult): void {
    console.log(
      `[repo] startup self-check ${JSON.stringify({
        drift_detected: result.driftDetected,
        rebuilt: result.rebuilt,
        drift_count: result.driftCount,
        sample_size: result.sampleSize,
        checked_objects: result.checkedObjects,
        rebuilt_objects: result.rebuiltObjects,
        duration_ms: result.durationMs,
        repair_ms: result.repairMs,
      })}`
    );
  }

  /** Constructor path: lightweight check + synchronous in-memory repair. */
  private runStartupSelfCheckSync(): StartupSelfCheckResult {
    if (this.startupSelfCheckStarted) return this.startupSelfCheckResult!;
    this.startupSelfCheckStarted = true;
    const check = this.verifyDerivedState();
    if (!check.driftDetected) {
      this.derivedConsistent = true;
      const result: StartupSelfCheckResult = {
        ...check,
        rebuilt: false,
        repairMs: 0,
        rebuiltObjects: 0,
      };
      this.startupSelfCheckResult = result;
      this.logStartupSelfCheck(result);
      return result;
    }
    console.warn(
      `[repo] derived state drift detected (${check.driftCount} issues); rebuilding index in background`
    );
    const repairStart = performance.now();
    const rebuiltObjects = this.applyDerivedRepair(check.driftCount);
    const result: StartupSelfCheckResult = {
      ...check,
      rebuilt: true,
      repairMs: Math.round((performance.now() - repairStart) * 100) / 100,
      rebuiltObjects,
    };
    this.startupSelfCheckResult = result;
    this.logStartupSelfCheck(result);
    return result;
  }

  /**
   * F-06 async startup hook (server.ts calls this after `listen()`): when
   * drift is detected the full rebuild is scheduled on `setImmediate` so port
   * binding is not blocked; while rebuilding `query()` returns `[]` and the
   * route sets `X-Repo-Rebuilding: 1`.
   */
  async runStartupSelfCheck(): Promise<StartupSelfCheckResult> {
    if (this.startupSelfCheckStarted) {
      if (this.startupSelfCheckResult) return this.startupSelfCheckResult;
      return {
        driftDetected: false,
        driftCount: 0,
        sampleSize: 0,
        checkedObjects: 0,
        objectCount: 0,
        docCount: 0,
        issues: [],
        durationMs: 0,
        rebuilt: false,
        repairMs: 0,
        rebuiltObjects: 0,
      };
    }
    this.startupSelfCheckStarted = true;
    const check = this.verifyDerivedState();
    if (!check.driftDetected) {
      this.derivedConsistent = true;
      const result: StartupSelfCheckResult = {
        ...check,
        rebuilt: false,
        repairMs: 0,
        rebuiltObjects: 0,
      };
      this.startupSelfCheckResult = result;
      this.logStartupSelfCheck(result);
      return result;
    }
    this.derivedConsistent = false;
    this.rebuilding = true;
    console.warn(
      `[repo] derived state drift detected (${check.driftCount} issues); rebuilding index in background`
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    const repairStart = performance.now();
    const rebuiltObjects = this.applyDerivedRepair(check.driftCount);
    const result: StartupSelfCheckResult = {
      ...check,
      rebuilt: true,
      repairMs: Math.round((performance.now() - repairStart) * 100) / 100,
      rebuiltObjects,
    };
    this.startupSelfCheckResult = result;
    this.logStartupSelfCheck(result);
    return result;
  }

  /** Manual full derived rebuild from authoritative server objects. */
  async rebuildDerivedState(): Promise<number> {
    const objects = this.store.getAll<ShiguangObject>('objects');
    const count = this.rebuildAllSync(objects);
    this.rebuildRunContributions();
    this.derivedConsistent = true;
    return count;
  }

  /**
   * Lexical query over the bigram inverted index (ADR-003 §3.1/3.2):
   * tokenize -> AND-intersect candidates from token rows -> score by field
   * weights -> fetch hit docs -> score desc, updated_at desc.
   */
  async query(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<SearchResult[]> {
    // F-06: rebuild in progress → return empty; route marks X-Repo-Rebuilding: 1.
    if (this.rebuilding) return [];
    const specUrn = options?.specUrn;
    const tokens = tokenizeSearch(term);

    if (tokens.length === 0) {
      return this.store
        .getAll<SearchDoc>('search_docs')
        .filter((doc) => (specUrn ? doc.spec_urn === specUrn : true))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((doc) => ({ ...doc, score: 0, matched_fields: [] as SearchIndexField[] }));
    }

    const rows = tokens.map((token) => this.store.get<InvertedTokenRow>('inverted_index', token));
    const candidates = queryInvertedIndex(tokens, rows, {
      includeHistory: options?.includeHistory ?? false,
    });
    if (candidates.length === 0) return [];

    const results: SearchResult[] = [];
    for (const candidate of candidates) {
      const doc = this.store.get<SearchDoc>('search_docs', candidate.object_id);
      if (!doc) continue;
      if (specUrn && doc.spec_urn !== specUrn) continue;
      results.push({ ...doc, score: candidate.score, matched_fields: candidate.matched_fields });
    }
    // Exact CJK phrase (>=3 chars) bonus channel (检索粒度最终决策 §2)
    const phrases = extractCjkPhrases(term);
    if (phrases.length > 0) {
      applyPhraseBonus(results, phrases, { includeHistory: options?.includeHistory ?? false });
    }
    results.sort(compareSearchResults);
    return results;
  }

  // ---- Embeddings (optional semantic recall, ADR-003 §3.6) ----

  async getEmbedding(objectId: string): Promise<ObjectEmbedding | null> {
    return this.store.get<ObjectEmbedding>('embeddings', objectId) ?? null;
  }

  async putEmbedding(record: ObjectEmbedding): Promise<void> {
    this.store.put('embeddings', record.object_id, record);
  }

  async deleteEmbedding(objectId: string): Promise<void> {
    this.store.delete('embeddings', objectId);
  }

  async listEmbeddings(): Promise<ObjectEmbedding[]> {
    return this.store.getAll<ObjectEmbedding>('embeddings');
  }

  // ---- Activity log (timeline only; never enters the inverted index) ----

  async putActivityLog(log: ActivityLog): Promise<void> {
    this.store.put('activity_log', log.log_id, log);
  }

  async listActivityLogs(): Promise<ActivityLog[]> {
    return this.store.getAll<ActivityLog>('activity_log');
  }

  // ---- Due reminders (ADR-015: the server is the authoritative reader) ----

  /**
   * Read-only: objects + `meta.reminder_seen_v1` -> the reminders that are due
   * at `now`. Nothing is written, so any number of clients (and any number of
   * re-queries) observe the same answer until someone acks.
   */
  async listDueReminders(
    now: Date = new Date(),
    tzOffsetMinutes?: number
  ): Promise<{ reminders: DueReminder[]; seen: ReminderSeenMap }> {
    const seen = (this.store.get<ReminderSeenMap>('meta', REMINDER_SEEN_META_KEY) ?? {}) as
      | ReminderSeenMap
      | null;
    const safeSeen: ReminderSeenMap =
      seen && typeof seen === 'object' && !Array.isArray(seen) ? seen : {};
    const reminders = collectDueReminders({
      now,
      objects: this.store.getAll<ShiguangObject>('objects'),
      seen: safeSeen,
      options: {
        // The client's local offset rides on the query: bill `due_at` day
        // boundaries follow the user's wall clock, not the server's (a Docker
        // server defaults to UTC, which shifted the day for UTC+8 users).
        tzOffsetMinutes:
          typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
            ? tzOffsetMinutes
            : -now.getTimezoneOffset(),
        silenceWindowHours: DUE_REMINDER_DEFAULTS.silenceWindowHours,
      },
    });
    return { reminders, seen: safeSeen };
  }

  /**
   * Acks reminders: `meta.reminder_seen_v1` grows by one entry per item and one
   * `kind: 'system'` ActivityLog row is appended per item. Objects are never
   * touched (ADR-015 §4 — a reminder must not mutate what it reminds about).
   */
  async ackDueReminders(
    items: ReadonlyArray<ReminderAckInput>,
    now: Date = new Date(),
    tzOffsetMinutes?: number
  ): Promise<void> {
    const accepted = (items ?? []).filter(
      (item): item is ReminderAckInput =>
        Boolean(item) && typeof item.object_id === 'string' && Boolean(item.object_id.trim()) &&
        typeof item.reminder_at === 'string' && Boolean(item.reminder_at.trim())
    );
    if (accepted.length === 0) return;

    const previous = (this.store.get<ReminderSeenMap>('meta', REMINDER_SEEN_META_KEY) ?? {}) as
      | ReminderSeenMap
      | null;
    const safePrevious: ReminderSeenMap =
      previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
    const next = markReminderSeen(safePrevious, accepted);
    this.store.put('meta', REMINDER_SEEN_META_KEY, next);

    for (const item of accepted) {
      const object = this.store.get<ShiguangObject>('objects', item.object_id);
      const reminder = reminderFromRef(
        {
          object_id: item.object_id,
          reminder_at: item.reminder_at,
          ...(object ? { spec_urn: object.spec_urn } : {}),
          ...(object ? { title: typeof object.payload?.title === 'string' ? object.payload.title : '' } : {}),
        },
        now,
        tzOffsetMinutes
      );
      this.store.put(
        'activity_log',
        reminderLogId(reminder),
        toReminderActivityLog(reminder, now)
      );
    }
  }

  // ---- AI debug logs (ADR-009; local audit trail, never enters search) ----

  async putAiDebugLog(log: AiDebugLog): Promise<void> {
    this.store.put('ai_debug_logs', log.log_id, log);
  }

  async listAiDebugLogs(): Promise<AiDebugLog[]> {
    return sortAiDebugLogs(this.store.getAll<AiDebugLog>('ai_debug_logs'));
  }

  async deleteAiDebugLog(logId: string): Promise<void> {
    this.store.delete('ai_debug_logs', logId);
  }

  async clearAiDebugLogs(): Promise<void> {
    this.store.clear('ai_debug_logs');
  }

  async updateAiDebugLogFeedback(
    logId: string,
    patch: { verdict?: 'ok' | 'wrong' | 'unsure'; note?: string }
  ): Promise<AiDebugLog | null> {
    const existing = this.store.get<AiDebugLog>('ai_debug_logs', logId);
    if (!existing) return null;
    const next = applyFeedbackToLog(existing, patch, new Date().toISOString());
    this.store.put('ai_debug_logs', logId, next);
    return next;
  }

  // ---- Export / import ----

  async exportBundle(deviceId: string): Promise<ExportBundle> {
    // 导出包必须自包含：s3 模式下逐个回填 data_url（失败时保留元数据并继续）。
    const blobRows = await this.listBlobs();
    const blobs = await Promise.all(
      blobRows.map(async (row) => {
        if (row.data_url || row.local_state === 'purged') return row;
        try {
          const bytes = await this.blobStore.get(row.blob_id);
          return bytes ? { ...row, data_url: toBlobDataUrl(bytes, row.mime_type) } : row;
        } catch {
          return row;
        }
      })
    );
    return {
      format: 'shiguang-export-v1',
      exported_at: new Date().toISOString(),
      device_id: deviceId,
      raw_entries: await this.listRawEntries(),
      blobs,
      processing_runs: await this.listProcessingRuns(),
      objects: await this.listObjects({ includeDeleted: true }),
      relations: await this.listRelations(),
      sync_ops: await this.listOps(),
      snapshots: await this.listSnapshots(),
      custom_specs: await this.listCustomSpecs(),
      ai_debug_logs: await this.listAiDebugLogs(),
    };
  }

  async importBundle(
    bundle: ExportBundle
  ): Promise<{ objects: number; rawEntries: number; ops: number }> {
    const normalizedBundle = normalizeLegacyBundle(bundle, { now: new Date().toISOString() });
    const builtinUrns = builtinSpecUrns();
    const validation = validateImportBundle(normalizedBundle, { builtinUrns });
    if (!validation.ok) {
      throw new Error(
        `导入包校验失败（${validation.issues.length} 处）：${validation.issues
          .slice(0, 5)
          .map((issue) => `${issue.path || '(bundle)'} ${issue.message}`)
          .join('；')}${validation.issues.length > 5 ? ' …' : ''}`
      );
    }
    for (const spec of normalizedBundle.custom_specs ?? []) {
      const check = validateCustomSpecRow(spec, builtinUrns);
      if (!check.valid) {
        console.warn(
          '[import] 隔离不合规定义：',
          JSON.stringify({
            spec_urn: (spec as { spec_urn?: string })?.spec_urn,
            reason: check.reason,
          })
        );
        continue;
      }
      await this.putCustomSpec(spec);
      registerSpec(spec);
    }
    for (const b of normalizedBundle.blobs ?? []) await this.putBlob(b);
    for (const r of normalizedBundle.raw_entries ?? []) await this.putRawEntry(r);
    for (const run of normalizedBundle.processing_runs ?? []) await this.putProcessingRun(run);
    for (const o of normalizedBundle.objects ?? []) await this.putObject(o);
    for (const rel of normalizedBundle.relations ?? []) await this.putRelation(rel);
    for (const op of normalizedBundle.sync_ops ?? []) await this.appendOp(op);
    for (const sn of normalizedBundle.snapshots ?? []) await this.putSnapshot(sn);
    for (const log of normalizedBundle.ai_debug_logs ?? []) {
      if (!log || typeof log.log_id !== 'string' || !log.log_id) continue;
      await this.putAiDebugLog(log);
    }
    await this.rebuildAll(normalizedBundle.objects ?? []);
    return {
      objects: (normalizedBundle.objects ?? []).length,
      rawEntries: (normalizedBundle.raw_entries ?? []).length,
      ops: (normalizedBundle.sync_ops ?? []).length,
    };
  }

  /**
   * Wipes every collection (keeps no seed data). The browser `HttpRepository`
   * re-seeds right after, mirroring `IndexedDBRepository.resetAll()` which
   * clears and then re-runs `ensureSeeded()`.
   */
  async resetAll(): Promise<void> {
    const collections: RepoCollection[] = [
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
    ];
    for (const collection of collections) this.store.clear(collection);
  }

  /** 启动日志用：`local` 或 `s3 (endpoint=…, bucket=…, prefix=…)`，不含密钥。 */
  describeBlobStore(): string {
    return describeBlobStore(this.blobStore);
  }

  /** Self-heal entry: rebuild run_contributions from processing_runs (used on boot/tests). */
  rebuildRunContributions(): void {
    const runs = this.store.getAll<ProcessingRun>('processing_runs');
    const rows = buildRunContributionRows(runs);
    this.store.clear('run_contributions');
    for (const [object_id, ids] of rows.entries()) {
      this.store.put('run_contributions', object_id, {
        object_id,
        raw_ids: Array.from(ids),
      } satisfies RunContributionRow);
    }
  }
}
