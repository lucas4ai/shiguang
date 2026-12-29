import {
  SPEC_URNS,
  VersionConflictError,
  applyFeedbackToLog,
  applyPhraseBonus,
  applySyncOp,
  buildDocTokenFields,
  buildRunContributionRows,
  buildSearchDoc,
  compareHLC,
  compareSearchResults,
  diffRunOutputs,
  extractCjkPhrases,
  planHistoryEntries,
  queryInvertedIndex,
  registerSpec,
  tickHLC,
  tokenPostingsForDoc,
  tokenizeSearch,
  collectDueReminders,
  markReminderSeen,
  planSelfContactSeed,
  sanitizeSelfContactFlag,
  SELF_CONTACT_SEEDED_META_KEY,
  normalizeLegacyBundle,
  normalizeLegacyObject,
  reminderFromRef,
  sortAiDebugLogs,
  toReminderActivityLog,
  REMINDER_SEEN_META_KEY,
  validateCustomSpecRow,
  validateImportBundle,
  type AiDebugLog,
  type DebugLogVerdict,
  type DueReminder,
  type ReminderAckInput,
  type ReminderSeenMap,
  type ObjectEmbedding,
  type ActivityLog,
  type BlobRecord,
  type DocTokenRow,
  type ExportBundle,
  type InvertedPosting,
  type InvertedTokenRow,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingRun,
  type PutObjectOptions,
  type RawEntry,
  type RunContributionRow,
  type SearchDoc,
  type SearchHistoryEntry,
  type SearchIndexField,
  type SearchResult,
  type ShiguangObject,
  type ShiguangRepository,
  type SpecDefinition,
  type SyncOp,
  type SyncSettings,
} from '@shiguang/core';
import { createSeedDataset } from './seed-data';
import type { RepoHealth } from './repository';
import { BUILTIN_SPEC_URNS } from '../utils/objectMenu';

const DB_NAME = 'shiguang_local_hub';
// v4: adds `activity_log` (authoritative search-action records for the timeline).
// v5: adds `custom_specs` (user-defined object recipes, ADR-005 §4).
// v6: adds `ai_debug_logs` (AI debug / feedback logs, ADR-008 §2).
const DB_VERSION = 6;

const STORES = [
  'blobs',
  'raw_entries',
  'processing_runs',
  'objects',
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
  'ai_debug_logs',
  'meta',
] as const;

type StoreName = (typeof STORES)[number];

const INVERTED_INDEX_READY_KEY = 'inverted_index_v2_ready';
const PAYLOAD_MIGRATION_KEY = 'payload_schema_v2_ready';
const RUN_CONTRIBUTIONS_READY_KEY = 'run_contributions_v2_ready';
const BULK_CHUNK = 500;

// Defaults live in @shiguang/core; re-exported so older imports keep working.
export {
  DEFAULT_AI_SETTINGS,
  DEFAULT_EMBEDDING_SETTINGS,
  mergeAISettings,
  mergeEmbeddingSettings,
} from '@shiguang/core';

export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  channel: 'local_only',
  endpoint_url: '',
  device_id: `dev_web_${Math.random().toString(36).slice(2, 8)}`,
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('blobs')) {
        db.createObjectStore('blobs', { keyPath: 'blob_id' });
      }
      if (!db.objectStoreNames.contains('raw_entries')) {
        db.createObjectStore('raw_entries', { keyPath: 'raw_id' });
      }
      if (!db.objectStoreNames.contains('processing_runs')) {
        db.createObjectStore('processing_runs', { keyPath: 'run_id' });
      }
      if (!db.objectStoreNames.contains('objects')) {
        db.createObjectStore('objects', { keyPath: 'object_id' });
      }
      if (!db.objectStoreNames.contains('object_relations')) {
        db.createObjectStore('object_relations', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sync_ops')) {
        db.createObjectStore('sync_ops', { keyPath: 'op_id' });
      }
      if (!db.objectStoreNames.contains('object_snapshots')) {
        db.createObjectStore('object_snapshots', { keyPath: 'snapshot_id' });
      }
      if (!db.objectStoreNames.contains('search_docs')) {
        db.createObjectStore('search_docs', { keyPath: 'object_id' });
      }
      if (!db.objectStoreNames.contains('inverted_index')) {
        db.createObjectStore('inverted_index', { keyPath: 'token' });
      }
      if (!db.objectStoreNames.contains('doc_tokens')) {
        db.createObjectStore('doc_tokens', { keyPath: 'object_id' });
      }
      if (!db.objectStoreNames.contains('run_contributions')) {
        db.createObjectStore('run_contributions', { keyPath: 'object_id' });
      }
      if (!db.objectStoreNames.contains('embeddings')) {
        db.createObjectStore('embeddings', { keyPath: 'object_id' });
      }
      if (!db.objectStoreNames.contains('activity_log')) {
        db.createObjectStore('activity_log', { keyPath: 'log_id' });
      }
      if (!db.objectStoreNames.contains('custom_specs')) {
        db.createObjectStore('custom_specs', { keyPath: 'spec_urn' });
      }
      if (!db.objectStoreNames.contains('ai_debug_logs')) {
        db.createObjectStore('ai_debug_logs', { keyPath: 'log_id' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地 IndexedDB 数据库'));
  });
}

function reqAsPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function txPromise<T>(
  db: IDBDatabase,
  storeName: StoreName,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error(`IndexedDB operation failed on ${storeName}`));
  });
}

/**
 * Multi-store transaction whose requests are all issued synchronously inside
 * `fn`; resolves on transaction completion.
 */
function txBulk(
  db: IDBDatabase,
  storeNames: StoreName | StoreName[],
  mode: IDBTransactionMode,
  fn: (stores: Record<StoreName, IDBObjectStore>) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const names = (Array.isArray(storeNames) ? storeNames : [storeNames]) as StoreName[];
    const tx = db.transaction(names, mode);
    const stores = {} as Record<StoreName, IDBObjectStore>;
    for (const name of names) stores[name] = tx.objectStore(name);
    try {
      fn(stores);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error(`IndexedDB transaction failed on ${names.join(',')}`));
    tx.onabort = () => reject(tx.error ?? new Error(`IndexedDB transaction aborted on ${names.join(',')}`));
  });
}

/** Chunked bulk puts so large rebuilds don't hold one huge transaction. */
async function bulkPut<T>(db: IDBDatabase, storeName: StoreName, rows: T[]): Promise<void> {
  for (let i = 0; i < rows.length; i += BULK_CHUNK) {
    const chunk = rows.slice(i, i + BULK_CHUNK);
    await txBulk(db, storeName, 'readwrite', (stores) => {
      for (const row of chunk) stores[storeName].put(row as Record<string, unknown>);
    });
  }
}

// db-scoped meta helpers (usable during connection init without touching getDB)
function metaGet<T>(db: IDBDatabase, key: string): Promise<T | null> {
  return txPromise<{ key: string; value: T } | undefined>(db, 'meta', 'readonly', (s) =>
    s.get(key)
  ).then((row) => (row ? row.value : null));
}

function metaSet<T>(db: IDBDatabase, key: string, value: T): Promise<void> {
  return txPromise(db, 'meta', 'readwrite', (s) => s.put({ key, value })).then(() => undefined);
}

function getAllRequest<T>(db: IDBDatabase, storeName: StoreName): Promise<T[]> {
  return txPromise<T[]>(db, storeName, 'readonly', (s) => s.getAll());
}

function relationKey(rel: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>): string {
  return `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
}

function samePostingFields(
  postings: InvertedPosting[],
  fields: SearchIndexField[] | undefined
): boolean {
  if (postings.length !== (fields?.length ?? 0)) return false;
  if (postings.length === 0) return true;
  const oldFields = new Set(postings.map((p) => p.field));
  const newFields = new Set(fields ?? []);
  if (oldFields.size !== newFields.size) return false;
  for (const field of oldFields) {
    if (!newFields.has(field)) return false;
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

export class IndexedDBRepository implements ShiguangRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase().then(async (db) => {
        await this.ensurePayloadMigration(db);
        await this.ensureSearchStructures(db);
        return db;
      });
    }
    return this.dbPromise;
  }

  /**
   * One-shot local dev data migration (unified schema: content / status /
   * pinned_at / captured_at / progress / due_at / key_points /
   * trigger_context + idea relations in the relations store). Existing
   * IndexedDB payloads are normalized and written back; extracted relations
   * are appended to object_relations; search docs + inverted index are
   * rebuilt from the migrated objects. Guarded by a meta flag.
   */
  private async ensurePayloadMigration(db: IDBDatabase): Promise<void> {
    const ready = await metaGet<boolean>(db, PAYLOAD_MIGRATION_KEY);
    if (ready) return;
    const existing = await getAllRequest<ShiguangObject>(db, 'objects');
    const now = new Date().toISOString();
    const migrated: ShiguangObject[] = [];
    const changed: ShiguangObject[] = [];
    const relationRows: Array<ObjectRelation & { id: string }> = [];
    for (const obj of existing) {
      const result = normalizeLegacyObject(obj, { now });
      migrated.push(result.object);
      if (result.changed) changed.push(result.object);
      for (const rel of result.relations) relationRows.push({ ...rel, id: relationKey(rel) });
    }
    if (changed.length > 0) await bulkPut(db, 'objects', changed);
    if (relationRows.length > 0) {
      await txBulk(db, 'object_relations', 'readwrite', (stores) => {
        for (const row of relationRows) stores.object_relations.put(row);
      });
    }
    if (changed.length > 0 || relationRows.length > 0) {
      const previousDocs = await getAllRequest<SearchDoc>(db, 'search_docs');
      const previousById = new Map(previousDocs.map((doc) => [doc.object_id, doc]));
      const docs: SearchDoc[] = [];
      for (const obj of migrated) {
        if (obj.deleted_at || obj.purged_at) continue;
        const previous = previousById.get(obj.object_id) ?? null;
        const historyEntries = (previous?.history_text ?? []).map((text) => ({
          raw_id: '',
          text,
          captured_at: obj.created_at,
          replaced_at: obj.created_at,
        }));
        docs.push(buildSearchDoc(obj, { history: historyEntries }));
      }
      const { tokenRows, docTokenRows } = accumulateIndexRows(docs);
      await txBulk(db, ['search_docs', 'inverted_index', 'doc_tokens'], 'readwrite', (stores) => {
        stores.search_docs.clear();
        stores.inverted_index.clear();
        stores.doc_tokens.clear();
      });
      await bulkPut(db, 'search_docs', docs);
      await bulkPut(db, 'inverted_index', tokenRows);
      await bulkPut(db, 'doc_tokens', docTokenRows);
      await metaSet(db, INVERTED_INDEX_READY_KEY, true);
    }
    await metaSet(db, PAYLOAD_MIGRATION_KEY, true);
  }

  /**
   * Self-heal for databases upgraded from v1 (ADR-003 §3.1/3.4): the new
   * stores start empty, so on first open the inverted index is rebuilt once
   * from the existing search_docs and the run->object->raw contribution map
   * from the existing processing_runs. Flags in `meta` keep this one-shot.
   */
  private async ensureSearchStructures(db: IDBDatabase): Promise<void> {
    const invertedReady = await metaGet<boolean>(db, INVERTED_INDEX_READY_KEY);
    if (!invertedReady) {
      await this.rebuildInvertedIndexFromDocs(db);
      await metaSet(db, INVERTED_INDEX_READY_KEY, true);
    }
    const runsReady = await metaGet<boolean>(db, RUN_CONTRIBUTIONS_READY_KEY);
    if (!runsReady) {
      await this.rebuildRunContributions(db);
      await metaSet(db, RUN_CONTRIBUTIONS_READY_KEY, true);
    }
  }

  private async rebuildInvertedIndexFromDocs(db: IDBDatabase): Promise<void> {
    const docs = await getAllRequest<SearchDoc>(db, 'search_docs');
    const { tokenRows, docTokenRows } = accumulateIndexRows(docs);
    await txBulk(db, ['inverted_index', 'doc_tokens'], 'readwrite', (stores) => {
      stores.inverted_index.clear();
      stores.doc_tokens.clear();
    });
    await bulkPut(db, 'inverted_index', tokenRows);
    await bulkPut(db, 'doc_tokens', docTokenRows);
  }

  private async rebuildRunContributions(db: IDBDatabase): Promise<void> {
    const runs = await getAllRequest<ProcessingRun>(db, 'processing_runs');
    const rows = buildRunContributionRows(runs);
    const list: RunContributionRow[] = Array.from(rows.entries()).map(([object_id, ids]) => ({
      object_id,
      raw_ids: Array.from(ids),
    }));
    await txBulk(db, 'run_contributions', 'readwrite', (stores) => {
      stores.run_contributions.clear();
    });
    await bulkPut(db, 'run_contributions', list);
  }

  async ensureSeeded(): Promise<void> {
    const db = await this.getDB();
    const seeded = await metaGet<boolean>(db, 'seeded_v1');
    if (seeded) {
      // v2 migration: backfill extra demo notes into existing demo datasets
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
      // 自我联系人（「我」）一次性种子/迁移：老数据集补上，新库已有则 no-op。
      await this.ensureSelfContact();
      return;
    }

    const existing = await this.listObjects({ includeDeleted: true });
    if (existing.length === 0) {
      const seed = createSeedDataset();
      for (const b of seed.blobs) await this.putBlob(b);
      for (const r of seed.rawEntries) await this.putRawEntry(r);
      for (const run of seed.processingRuns) await this.putProcessingRun(run);
      for (const o of seed.objects) await this.putObject(o);
      for (const rel of seed.relations) await this.putRelation(rel);
      for (const op of seed.syncOps) await this.appendOp(op);
      for (const doc of seed.searchDocs) await this.upsertDoc(doc);
    }

    await this.setMeta('seeded_v1', true);
    await this.setMeta('seeded_notes_v2', true);
    await this.ensureSelfContact();
  }

  async getMeta<T>(key: string): Promise<T | null> {
    const db = await this.getDB();
    return metaGet<T>(db, key);
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    const db = await this.getDB();
    await metaSet(db, key, value);
  }

  // ObjectStore
  async getObject(objectId: string): Promise<ShiguangObject | null> {
    const db = await this.getDB();
    const item = await txPromise<ShiguangObject | undefined>(db, 'objects', 'readonly', (s) =>
      s.get(objectId)
    );
    return item ?? null;
  }

  async listObjects(options?: { specUrn?: string; includeDeleted?: boolean }): Promise<ShiguangObject[]> {
    const db = await this.getDB();
    const all = await txPromise<ShiguangObject[]>(db, 'objects', 'readonly', (s) => s.getAll());
    return all
      .filter((obj) => (options?.includeDeleted ? true : !obj.deleted_at))
      .filter((obj) => (options?.specUrn ? obj.spec_urn === options.specUrn : true))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  /** Undo support: hard-deletes an object created within an undo batch. */
  async hardDeleteObject(objectId: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(
      ['objects', 'sync_ops', 'object_relations', 'run_contributions', 'embeddings'],
      'readwrite'
    );
    const objectsStore = tx.objectStore('objects');
    const opsStore = tx.objectStore('sync_ops');
    const relStore = tx.objectStore('object_relations');
    const [ops, rels] = await Promise.all([
      reqAsPromise<Array<Record<string, unknown>>>(opsStore.getAll()),
      reqAsPromise<Array<Record<string, unknown>>>(relStore.getAll()),
    ]);
    objectsStore.delete(objectId);
    for (const op of ops) {
      if (op.object_id === objectId) opsStore.delete(String(op.op_id));
    }
    for (const rel of rels) {
      if (rel.src_id === objectId || rel.dst_id === objectId) {
        relStore.delete(String(rel.id));
      }
    }
    tx.objectStore('run_contributions').delete(objectId);
    tx.objectStore('embeddings').delete(objectId);
    await txComplete(tx);
    await this.removeDocWithIndex(objectId);
  }

  async putObject(obj: ShiguangObject, options?: PutObjectOptions): Promise<void> {
    const db = await this.getDB();
    if (options?.mode === 'merge_ops') {
      const existing = (await this.getObject(obj.object_id)) ?? null;
      if (!existing) throw new Error(`对象不存在：${obj.object_id}`);
      if (options.expectedVersionHlc && existing.version_hlc !== options.expectedVersionHlc) {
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
        const existingOp = await txPromise<SyncOp | undefined>(
          db,
          'sync_ops',
          'readonly',
          (s) => s.get(op.op_id)
        );
        if (existingOp) continue;
        const applied = applySyncOp(current, op);
        await txPromise(db, 'sync_ops', 'readwrite', (s) => s.put(op));
        if (applied.applied) {
          current = applied.object;
          changed = true;
        }
      }
      if (!changed) return;
      if (compareHLC(current.version_hlc, existing.version_hlc) <= 0) {
        current = { ...current, version_hlc: tickHLC(existing.version_hlc, 'local') };
      }
      await this.writeObjectAndIndex(current);
      return;
    }
    if (options?.expectedVersionHlc) {
      const existing = await this.getObject(obj.object_id);
      if (existing && existing.version_hlc !== options.expectedVersionHlc) {
        throw new VersionConflictError(existing, options.expectedVersionHlc);
      }
    }
    await this.writeObjectAndIndex(obj);
  }

  /**
   * 自我联系人（「我」）幂等种子：没有 live 的 is_self 联系人时补建一条并记 meta。
   * 独立于 seeded_v1，所以升级后的既有数据集首次启动也会自动补上「我」。
   */
  private async ensureSelfContact(): Promise<void> {
    if (await this.getMeta<boolean>(SELF_CONTACT_SEEDED_META_KEY)) return;
    const objects = await this.listObjects({ includeDeleted: true });
    const plan = planSelfContactSeed({ objects, deviceId: 'indexeddb' });
    if (plan.object) {
      await this.writeObjectAndIndex(plan.object);
      if (plan.op) await this.appendOp(plan.op);
    }
    await this.setMeta(SELF_CONTACT_SEEDED_META_KEY, true);
  }

  private async writeObjectAndIndex(obj: ShiguangObject): Promise<void> {
    const db = await this.getDB();
    // 全局唯一兜底：另一条联系人声称 is_self 时降级为 false（保留既有「我」）。
    if (obj.spec_urn === SPEC_URNS.CONTACT && (obj.payload as Record<string, unknown>)?.is_self === true) {
      const all = await this.listObjects({ includeDeleted: true });
      const sanitized = sanitizeSelfContactFlag(obj.payload as Record<string, unknown>, obj.object_id, all);
      if (sanitized !== obj.payload) obj = { ...obj, payload: sanitized };
    }
    await txPromise(db, 'objects', 'readwrite', (s) => s.put(obj));
    if (obj.deleted_at || obj.purged_at) {
      await this.removeDoc(obj.object_id);
      return;
    }
    const previous = await this.getStoredDoc(obj.object_id);
    const history = await this.collectHistoryEntries(obj, previous);
    await this.writeDocWithIndex(buildSearchDoc(obj, { history }));
  }

  private async getStoredDoc(objectId: string): Promise<SearchDoc | null> {
    const db = await this.getDB();
    const doc = await txPromise<SearchDoc | undefined>(db, 'search_docs', 'readonly', (s) =>
      s.get(objectId)
    );
    return doc ?? null;
  }

  /**
   * History 只存「用户原始输入文本」：凡是不再属于当前对象的 raw_entries，
   * 只要曾经贡献过它（由 run_contributions 增量映射推导），就留一句原文。
   * AI 分流出来的结构化字段从不进入历史。
   *
   * O(1) per object write (ADR-003 §3.4)：只点查本对象的贡献映射行和对应的
   * raw_entries，不再全表扫描 processing_runs / raw_entries。
   */
  private async collectHistoryEntries(
    obj: ShiguangObject,
    previous: SearchDoc | null
  ): Promise<SearchHistoryEntry[]> {
    const db = await this.getDB();
    const row = await txPromise<RunContributionRow | undefined>(
      db,
      'run_contributions',
      'readonly',
      (s) => s.get(obj.object_id)
    );
    const directIds = new Set(obj.raw_entry_ids ?? []);
    const contributed = (row?.raw_ids ?? []).filter((id) => !directIds.has(id));

    const rawsById = new Map<string, RawEntry>();
    if (contributed.length > 0) {
      const tx = db.transaction('raw_entries', 'readonly');
      const store = tx.objectStore('raw_entries');
      const raws = await Promise.all(
        contributed.map((id) => reqAsPromise<RawEntry | undefined>(store.get(id)))
      );
      contributed.forEach((id, i) => {
        const raw = raws[i];
        if (raw) rawsById.set(id, raw);
      });
    }

    return planHistoryEntries(obj, previous, contributed, rawsById);
  }

  // OpLogStore
  async appendOp(op: SyncOp): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'sync_ops', 'readwrite', (s) => s.put(op));
  }

  async listOps(objectId?: string): Promise<SyncOp[]> {
    const db = await this.getDB();
    const all = await txPromise<SyncOp[]>(db, 'sync_ops', 'readonly', (s) => s.getAll());
    return all
      .filter((op) => (objectId ? op.object_id === objectId : true))
      .sort((a, b) => b.hlc.localeCompare(a.hlc));
  }

  async putSnapshot(snapshot: ObjectSnapshot): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'object_snapshots', 'readwrite', (s) => s.put(snapshot));
  }

  async listSnapshots(objectId?: string): Promise<ObjectSnapshot[]> {
    const db = await this.getDB();
    const all = await txPromise<ObjectSnapshot[]>(db, 'object_snapshots', 'readonly', (s) =>
      s.getAll()
    );
    return all
      .filter((sn) => (objectId ? sn.object_id === objectId : true))
      .sort((a, b) => b.through_hlc.localeCompare(a.through_hlc));
  }

  // BlobStore
  async getBlob(blobId: string): Promise<BlobRecord | null> {
    const db = await this.getDB();
    const item = await txPromise<BlobRecord | undefined>(db, 'blobs', 'readonly', (s) =>
      s.get(blobId)
    );
    return item ?? null;
  }

  async listBlobs(): Promise<BlobRecord[]> {
    const db = await this.getDB();
    return txPromise<BlobRecord[]>(db, 'blobs', 'readonly', (s) => s.getAll());
  }

  async putBlob(blob: BlobRecord): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'blobs', 'readwrite', (s) => s.put(blob));
  }

  /**
   * Escape-hatch repository: there is no raw upload channel (bytes are stored
   * in IndexedDB on submit), so the attachment is「已上传」the moment its record
   * exists. Always resolves `'inline'`; the progress callback is never called.
   */
  async uploadBlobWithProgress(): Promise<'uploaded' | 'inline'> {
    return 'inline';
  }

  async purgeBlob(blobId: string): Promise<void> {
    const existing = await this.getBlob(blobId);
    if (!existing) return;
    await this.putBlob({
      ...existing,
      data_url: undefined,
      local_state: 'purged',
      size_bytes: 0,
    });
  }

  // Raw Entries & Processing Runs & Relations
  async listRawEntries(): Promise<RawEntry[]> {
    const db = await this.getDB();
    const all = await txPromise<RawEntry[]>(db, 'raw_entries', 'readonly', (s) => s.getAll());
    return all.sort((a, b) => b.captured_at.localeCompare(a.captured_at));
  }

  async putRawEntry(entry: RawEntry): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'raw_entries', 'readwrite', (s) => s.put(entry));
  }

  /** Undo support: removes a raw entry and drops it from contribution rows. */
  async deleteRawEntry(rawId: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['raw_entries', 'run_contributions'], 'readwrite');
    const rawStore = tx.objectStore('raw_entries');
    const contribStore = tx.objectStore('run_contributions');
    const rows = await reqAsPromise<RunContributionRow[]>(contribStore.getAll());
    for (const row of rows) {
      if (!row.raw_ids.includes(rawId)) continue;
      const next = row.raw_ids.filter((id) => id !== rawId);
      if (next.length === 0) contribStore.delete(row.object_id);
      else contribStore.put({ ...row, raw_ids: next });
    }
    rawStore.delete(rawId);
    await txComplete(tx);
  }

  /**
   * Undo support: removes a processing run and rolls back its
   * run_contributions rows (keeping raw_ids still produced by other runs of
   * the same raw entry).
   */
  async deleteProcessingRun(runId: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['processing_runs', 'run_contributions'], 'readwrite');
    const runsStore = tx.objectStore('processing_runs');
    const contribStore = tx.objectStore('run_contributions');
    const run = await reqAsPromise<ProcessingRun | undefined>(runsStore.get(runId));
    if (!run) {
      await txComplete(tx);
      return;
    }
    const allRuns = await reqAsPromise<ProcessingRun[]>(runsStore.getAll());
    const remainingOutputs = new Set<string>();
    for (const other of allRuns) {
      if (other.run_id === runId) continue;
      if (other.raw_id !== run.raw_id) continue;
      if (other.status !== 'succeeded') continue;
      for (const out of other.outputs ?? []) remainingOutputs.add(out.object_id);
    }
    const affected = Array.from(
      new Set((run.outputs ?? []).map((out) => out.object_id))
    ).filter((objectId) => !remainingOutputs.has(objectId));
    const rows = await Promise.all(
      affected.map((objectId) =>
        reqAsPromise<RunContributionRow | undefined>(contribStore.get(objectId))
      )
    );
    affected.forEach((objectId, i) => {
      const row = rows[i];
      if (!row) return;
      const next = row.raw_ids.filter((id) => id !== run.raw_id);
      if (next.length === 0) contribStore.delete(objectId);
      else contribStore.put({ ...row, raw_ids: next });
    });
    runsStore.delete(runId);
    await txComplete(tx);
  }

  async listProcessingRuns(rawId?: string): Promise<ProcessingRun[]> {
    const db = await this.getDB();
    const all = await txPromise<ProcessingRun[]>(db, 'processing_runs', 'readonly', (s) =>
      s.getAll()
    );
    return all
      .filter((r) => (rawId ? r.raw_id === rawId : true))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /**
   * Stores the run AND incrementally maintains the `run_contributions` map
   * (object_id -> raw_ids) for the objects this run's outputs gained/lost
   * versus the previously stored version of the same run. O(outputs) per put.
   */
  async putProcessingRun(run: ProcessingRun): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['processing_runs', 'run_contributions'], 'readwrite');
    const runsStore = tx.objectStore('processing_runs');
    const contribStore = tx.objectStore('run_contributions');

    const previous = await reqAsPromise<ProcessingRun | undefined>(runsStore.get(run.run_id));
    const { added, removed } = diffRunOutputs(previous?.outputs, run.outputs);
    const touched = Array.from(new Set([...added, ...removed]));
    if (touched.length > 0) {
      const rows = await Promise.all(
        touched.map((objectId) =>
          reqAsPromise<RunContributionRow | undefined>(contribStore.get(objectId))
        )
      );
      touched.forEach((objectId, i) => {
        const row = rows[i] ?? { object_id: objectId, raw_ids: [] };
        const ids = new Set(row.raw_ids);
        if (added.includes(objectId)) ids.add(run.raw_id);
        if (removed.includes(objectId)) ids.delete(run.raw_id);
        if (ids.size === 0) {
          contribStore.delete(objectId);
        } else {
          contribStore.put({ object_id: objectId, raw_ids: Array.from(ids) });
        }
      });
    }
    runsStore.put(run);
    await txComplete(tx);
  }

  async listRelations(objectId?: string): Promise<ObjectRelation[]> {
    const db = await this.getDB();
    const all = await txPromise<Array<ObjectRelation & { id: string }>>(
      db,
      'object_relations',
      'readonly',
      (s) => s.getAll()
    );
    return all
      .filter((r) => (objectId ? r.src_id === objectId || r.dst_id === objectId : true))
      .map(({ id: _id, ...rest }) => rest);
  }

  async putRelation(relation: ObjectRelation): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'object_relations', 'readwrite', (s) =>
      s.put({ ...relation, id: relationKey(relation) })
    );
  }

  async deleteRelation(
    relation: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>
  ): Promise<void> {
    const db = await this.getDB();
    await txPromise<undefined>(db, 'object_relations', 'readwrite', (s) =>
      s.delete(relationKey(relation))
    );
  }

  // Custom object recipes (ADR-005 §4)
  async listCustomSpecs(): Promise<SpecDefinition[]> {
    const db = await this.getDB();
    const all = await txPromise<SpecDefinition[]>(db, 'custom_specs', 'readonly', (s) =>
      s.getAll()
    );
    return all.sort((a, b) => a.spec_urn.localeCompare(b.spec_urn));
  }

  async putCustomSpec(spec: SpecDefinition): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'custom_specs', 'readwrite', (s) => s.put(spec));
  }

  async removeCustomSpec(specUrn: string): Promise<void> {
    const db = await this.getDB();
    await txPromise<undefined>(db, 'custom_specs', 'readwrite', (s) => s.delete(specUrn));
  }

  // SearchIndex
  /** Stores the doc and incrementally diffs it into the inverted index (one transaction). */
  async upsertDoc(doc: SearchDoc): Promise<void> {
    await this.writeDocWithIndex(doc);
  }

  async removeDoc(objectId: string): Promise<void> {
    await this.removeDocWithIndex(objectId);
  }

  async getDoc(objectId: string): Promise<SearchDoc | null> {
    return this.getStoredDoc(objectId);
  }

  private async writeDocWithIndex(doc: SearchDoc): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['search_docs', 'inverted_index', 'doc_tokens'], 'readwrite');
    const docsStore = tx.objectStore('search_docs');
    const indexStore = tx.objectStore('inverted_index');
    const tokensStore = tx.objectStore('doc_tokens');

    // Remove the old doc's tokens, then write the new doc's tokens (ADR-003 §3.1).
    const oldRow = await reqAsPromise<DocTokenRow | undefined>(tokensStore.get(doc.object_id));
    const nextTokenFields = buildDocTokenFields(doc);

    const touched = new Set<string>(oldRow?.tokens ?? []);
    for (const token of nextTokenFields.keys()) touched.add(token);
    const tokenList = Array.from(touched);
    const oldRows = await Promise.all(
      tokenList.map((token) =>
        reqAsPromise<InvertedTokenRow | undefined>(indexStore.get(token))
      )
    );

    tokenList.forEach((token, i) => {
      const oldTokenRow = oldRows[i];
      const oldPostingsForDoc = oldTokenRow
        ? oldTokenRow.postings.filter((p) => p.object_id === doc.object_id)
        : [];
      const fields = nextTokenFields.get(token);
      // unchanged (doc, token, fields) triple → skip the row write entirely
      if (samePostingFields(oldPostingsForDoc, fields)) return;
      const rest = oldTokenRow
        ? oldTokenRow.postings.filter((p) => p.object_id !== doc.object_id)
        : [];
      if (!fields) {
        if (rest.length === 0) {
          if (oldTokenRow) indexStore.delete(token);
        } else {
          indexStore.put({ token, postings: rest });
        }
        return;
      }
      indexStore.put({
        token,
        postings: [...rest, ...tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields)],
      });
    });

    const nextTokens = Array.from(nextTokenFields.keys());
    if (!oldRow || !sameTokenList(oldRow.tokens, nextTokens)) {
      tokensStore.put({ object_id: doc.object_id, tokens: nextTokens });
    }
    docsStore.put(doc);
    await txComplete(tx);
  }

  private async removeDocWithIndex(objectId: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(['search_docs', 'inverted_index', 'doc_tokens'], 'readwrite');
    const docsStore = tx.objectStore('search_docs');
    const indexStore = tx.objectStore('inverted_index');
    const tokensStore = tx.objectStore('doc_tokens');

    const oldRow = await reqAsPromise<DocTokenRow | undefined>(tokensStore.get(objectId));
    if (oldRow) {
      const oldRows = await Promise.all(
        oldRow.tokens.map((token) =>
          reqAsPromise<InvertedTokenRow | undefined>(indexStore.get(token))
        )
      );
      oldRow.tokens.forEach((token, i) => {
        const row = oldRows[i];
        if (!row) return;
        const rest = row.postings.filter((p) => p.object_id !== objectId);
        if (rest.length === 0) {
          indexStore.delete(token);
        } else {
          indexStore.put({ token, postings: rest });
        }
      });
      tokensStore.delete(objectId);
    }
    docsStore.delete(objectId);
    await txComplete(tx);
  }

  /**
   * Offline repair channel (ADR-003 §3.1/3.4): rebuilds search_docs from the
   * given objects and reconstructs the full inverted index + doc token tables
   * in the same pass. `run_contributions` is independent of docs and is
   * maintained incrementally by putProcessingRun / self-heal.
   */
  async rebuildAll(objects: ShiguangObject[]): Promise<number> {
    const db = await this.getDB();
    const previousDocs = await getAllRequest<SearchDoc>(db, 'search_docs');
    const previousById = new Map(previousDocs.map((doc) => [doc.object_id, doc]));

    const docs: SearchDoc[] = [];
    let count = 0;
    for (const obj of objects) {
      if (obj.deleted_at) continue;
      const previous = previousById.get(obj.object_id) ?? null;
      const history = await this.collectHistoryEntries(obj, previous);
      docs.push(buildSearchDoc(obj, { history }));
      count += 1;
    }

    const { tokenRows, docTokenRows } = accumulateIndexRows(docs);
    await txBulk(db, ['search_docs', 'inverted_index', 'doc_tokens'], 'readwrite', (stores) => {
      stores.search_docs.clear();
      stores.inverted_index.clear();
      stores.doc_tokens.clear();
    });
    await bulkPut(db, 'search_docs', docs);
    await bulkPut(db, 'inverted_index', tokenRows);
    await bulkPut(db, 'doc_tokens', docTokenRows);
    return count;
  }

  /**
   * Lexical query over the bigram inverted index (ADR-003 §3.1/3.2):
   * tokenize -> AND-intersect candidate docIds from token rows -> score by
   * field weights -> fetch hit docs -> score desc, updated_at desc.
   * Empty term keeps the legacy "everything by updated_at desc" behavior.
   */
  async query(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<SearchResult[]> {
    const db = await this.getDB();
    const specUrn = options?.specUrn;
    const tokens = tokenizeSearch(term);

    if (tokens.length === 0) {
      const docs = await getAllRequest<SearchDoc>(db, 'search_docs');
      return docs
        .filter((doc) => (specUrn ? doc.spec_urn === specUrn : true))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((doc) => ({ ...doc, score: 0, matched_fields: [] as SearchIndexField[] }));
    }

    const indexTx = db.transaction('inverted_index', 'readonly');
    const indexStore = indexTx.objectStore('inverted_index');
    const rows = await Promise.all(
      tokens.map((token) => reqAsPromise<InvertedTokenRow | undefined>(indexStore.get(token)))
    );
    const candidates = queryInvertedIndex(tokens, rows, {
      includeHistory: options?.includeHistory ?? false,
    });
    if (candidates.length === 0) return [];

    const docsTx = db.transaction('search_docs', 'readonly');
    const docsStore = docsTx.objectStore('search_docs');
    const docs = await Promise.all(
      candidates.map((c) => reqAsPromise<SearchDoc | undefined>(docsStore.get(c.object_id)))
    );

    const results: SearchResult[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const doc = docs[i];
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

  // Lazy vector cache for optional semantic recall (ADR-003 §3.6).
  async getEmbedding(objectId: string): Promise<ObjectEmbedding | null> {
    const db = await this.getDB();
    const row = await txPromise<ObjectEmbedding | undefined>(db, 'embeddings', 'readonly', (s) =>
      s.get(objectId)
    );
    return row ?? null;
  }

  async putEmbedding(record: ObjectEmbedding): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'embeddings', 'readwrite', (s) => s.put(record));
  }

  async listEmbeddings(): Promise<ObjectEmbedding[]> {
    const db = await this.getDB();
    return txPromise<ObjectEmbedding[]>(db, 'embeddings', 'readonly', (s) => s.getAll());
  }

  async deleteEmbedding(objectId: string): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'embeddings', 'readwrite', (s) => s.delete(objectId));
  }

  // Authoritative search-action log (timeline only; never enters inverted index).
  async putActivityLog(log: ActivityLog): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'activity_log', 'readwrite', (s) => s.put(log));
  }

  async listActivityLogs(): Promise<ActivityLog[]> {
    const db = await this.getDB();
    return txPromise<ActivityLog[]>(db, 'activity_log', 'readonly', (s) => s.getAll());
  }

  // Due reminders (ADR-015) — the IndexedDB escape hatch runs the same pure
  // kernel over the local objects and keeps the same `meta.reminder_seen_v1`
  // map, so switching repositories never re-rings an already-acked reminder.
  async listDueReminders(
    now: Date = new Date(),
    tzOffsetMinutes?: number
  ): Promise<{ reminders: DueReminder[]; seen: ReminderSeenMap }> {
    const [objects, seen] = await Promise.all([
      this.listObjects(),
      this.getMeta<ReminderSeenMap>(REMINDER_SEEN_META_KEY).catch(() => null),
    ]);
    const safeSeen: ReminderSeenMap =
      seen && typeof seen === 'object' && !Array.isArray(seen) ? seen : {};
    const reminders = collectDueReminders({
      now,
      objects,
      seen: safeSeen,
      options: {
        tzOffsetMinutes:
          typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
            ? tzOffsetMinutes
            : -now.getTimezoneOffset(),
      },
    });
    return { reminders, seen: safeSeen };
  }

  /** Acks reminders locally: seen map + one `kind:'system'` ActivityLog row. */
  async ackDueReminders(
    items: ReadonlyArray<ReminderAckInput>,
    now: Date = new Date(),
    tzOffsetMinutes?: number
  ): Promise<void> {
    const accepted = (items ?? []).filter(
      (item) =>
        Boolean(item) &&
        typeof item.object_id === 'string' &&
        Boolean(item.object_id.trim()) &&
        typeof item.reminder_at === 'string' &&
        Boolean(item.reminder_at.trim())
    );
    if (accepted.length === 0) return;
    const previous = await this.getMeta<ReminderSeenMap>(REMINDER_SEEN_META_KEY);
    const safePrevious: ReminderSeenMap =
      previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
    await this.setMeta(REMINDER_SEEN_META_KEY, markReminderSeen(safePrevious, accepted));
    for (const item of accepted) {
      const object = await this.getObject(item.object_id);
      const reminder = reminderFromRef(
        {
          object_id: item.object_id,
          reminder_at: item.reminder_at,
          ...(object ? { spec_urn: object.spec_urn } : {}),
          ...(object && typeof object.payload?.title === 'string'
            ? { title: object.payload.title }
            : {}),
        },
        now,
        tzOffsetMinutes
      );
      await this.putActivityLog(toReminderActivityLog(reminder, now));
    }
  }

  // AI debug / feedback logs (ADR-008): one row per submission. Rows are
  // capped by `buildAiDebugLog`; listing is newest-first for the settings list.
  async putAiDebugLog(log: AiDebugLog): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'ai_debug_logs', 'readwrite', (s) => s.put(log));
  }

  async listAiDebugLogs(): Promise<AiDebugLog[]> {
    const db = await this.getDB();
    const rows = await txPromise<AiDebugLog[]>(db, 'ai_debug_logs', 'readonly', (s) =>
      s.getAll()
    );
    return sortAiDebugLogs(rows ?? []);
  }

  async deleteAiDebugLog(logId: string): Promise<void> {
    const db = await this.getDB();
    await txPromise<undefined>(db, 'ai_debug_logs', 'readwrite', (s) => s.delete(logId));
  }

  async clearAiDebugLogs(): Promise<void> {
    const db = await this.getDB();
    await txPromise<undefined>(db, 'ai_debug_logs', 'readwrite', (s) => s.clear());
  }

  /** Feedback edit (三态 / 说明): read-modify-write so `updated_at` stays truthful. */
  async updateAiDebugLogFeedback(
    logId: string,
    patch: { verdict?: DebugLogVerdict | undefined; note?: string | undefined }
  ): Promise<AiDebugLog | null> {
    const db = await this.getDB();
    const existing = await txPromise<AiDebugLog | undefined>(db, 'ai_debug_logs', 'readonly', (s) =>
      s.get(logId)
    );
    if (!existing) return null;
    const next = applyFeedbackToLog(existing, patch, new Date().toISOString());
    await txPromise(db, 'ai_debug_logs', 'readwrite', (s) => s.put(next));
    return next;
  }

  // Export & Import
  async exportBundle(deviceId: string): Promise<ExportBundle> {
    const [
      raw_entries,
      blobs,
      processing_runs,
      objects,
      relations,
      sync_ops,
      snapshots,
      custom_specs,
      ai_debug_logs,
    ] = await Promise.all([
      this.listRawEntries(),
      this.listBlobs(),
      this.listProcessingRuns(),
      this.listObjects({ includeDeleted: true }),
      this.listRelations(),
      this.listOps(),
      this.listSnapshots(),
      this.listCustomSpecs(),
      this.listAiDebugLogs(),
    ]);

    return {
      format: 'shiguang-export-v1',
      exported_at: new Date().toISOString(),
      device_id: deviceId,
      raw_entries,
      blobs,
      processing_runs,
      objects,
      relations,
      sync_ops,
      snapshots,
      custom_specs,
      ai_debug_logs,
    };
  }

  async importBundle(bundle: ExportBundle): Promise<{ objects: number; rawEntries: number; ops: number }> {
    // 旧导出包兼容：先把旧字段名一次性迁移成当前 schema（copy，不改入参），
    // 并把旧 payload 里的关联 id 列表转成 bundle.relations，再走全量校验。
    const normalizedBundle = normalizeLegacyBundle(bundle, { now: new Date().toISOString() });
    // ADR-005 定稿 §3.2：结构校验 + spec_urn 合法性 + 逐对象 schema 必填字段
    // 校验 + 拒绝空 objects。校验失败直接拒绝，绝不写入任何一个 store（否则
    // 空 bundle 会通过 rebuildAll([]) 清空检索索引）。
    const validation = validateImportBundle(normalizedBundle, { builtinUrns: BUILTIN_SPEC_URNS });
    if (!validation.ok) {
      throw new Error(
        `导入包校验失败（${validation.issues.length} 处）：${validation.issues
          .slice(0, 5)
          .map((issue) => `${issue.path || '(bundle)'} ${issue.message}`)
          .join('；')}${validation.issues.length > 5 ? ' …' : ''}`
      );
    }
    // 自定义配方：逐行校验后入库并注册；不合格行隔离（警告并跳过，不落库）。
    for (const spec of normalizedBundle.custom_specs ?? []) {
      const check = validateCustomSpecRow(spec, BUILTIN_SPEC_URNS);
      if (!check.valid) {
        console.warn(
          '[import] 隔离不合规定义：',
          JSON.stringify({ spec_urn: (spec as { spec_urn?: string })?.spec_urn, reason: check.reason })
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
    // ADR-008：AI 调试日志随包回灌；缺字段 / 空数组合法（旧包没有这个 store）。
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

  async resetAll(): Promise<void> {
    const db = await this.getDB();
    for (const storeName of STORES) {
      await txPromise(db, storeName, 'readwrite', (s) => s.clear());
    }
    await this.ensureSeeded();
  }

  /**
   * 本地存储与健康（P0-9）的降级实现：浏览器本地库没有服务端派生自愈与
   * BlobStore 概念，只需告诉调用方「可用」。
   */
  async health(): Promise<RepoHealth> {
    return { ok: true };
  }

  /**
   * 本地全量重建（P0-9）：逃生阀里「权威」就是本地 objects，因此用当前
   * 对象列表调 `rebuildAll`（与服务端空体同语义）。
   */
  async rebuildDerivedState(): Promise<number> {
    const objects = await this.listObjects();
    return this.rebuildAll(objects);
  }
}

function txComplete(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export const repository = new IndexedDBRepository();
