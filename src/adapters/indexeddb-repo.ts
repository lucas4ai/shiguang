import {
  SPEC_URNS,
  buildSearchDoc,
  searchDocMatches,
  type BlobRecord,
  type ExportBundle,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingRun,
  type RawEntry,
  type SearchDoc,
  type SearchHistoryEntry,
  type ShiguangObject,
  type ShiguangRepository,
  type SyncOp,
  type SyncSettings,
} from '@shiguang/core';
import { createSeedDataset } from './seed-data';

const DB_NAME = 'shiguang_local_hub';
const DB_VERSION = 1;

const STORES = [
  'blobs',
  'raw_entries',
  'processing_runs',
  'objects',
  'object_relations',
  'sync_ops',
  'object_snapshots',
  'search_docs',
  'meta',
] as const;

type StoreName = (typeof STORES)[number];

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
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地 IndexedDB 数据库'));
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

function relationKey(rel: ObjectRelation): string {
  return `${rel.src_id}::${rel.dst_id}::${rel.kind}`;
}

export class IndexedDBRepository implements ShiguangRepository {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase();
    }
    return this.dbPromise;
  }

  async ensureSeeded(): Promise<void> {
    const db = await this.getDB();
    const seeded = await txPromise<{ key: string; value: boolean } | undefined>(
      db,
      'meta',
      'readonly',
      (s) => s.get('seeded_v1')
    );
    if (seeded?.value) {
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
  }

  async getMeta<T>(key: string): Promise<T | null> {
    const db = await this.getDB();
    const row = await txPromise<{ key: string; value: T } | undefined>(db, 'meta', 'readonly', (s) =>
      s.get(key)
    );
    return row ? row.value : null;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'meta', 'readwrite', (s) => s.put({ key, value }));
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

  async putObject(obj: ShiguangObject): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'objects', 'readwrite', (s) => s.put(obj));
    if (obj.deleted_at) {
      await this.removeDoc(obj.object_id);
      return;
    }
    const previous = await this.getStoredDoc(obj.object_id);
    const history = await this.collectHistoryEntries(obj, previous);
    await this.upsertDoc(buildSearchDoc(obj, { history }));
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
   * 只要曾经贡献过它（由 processing_runs / 旧文档的 lineage 推导），就留一句原文。
   * AI 分流出来的结构化字段从不进入历史。
   */
  private async collectHistoryEntries(
    obj: ShiguangObject,
    previous: SearchDoc | null
  ): Promise<SearchHistoryEntry[]> {
    const existing: SearchHistoryEntry[] = (previous?.history_text ?? []).map((text) => ({
      raw_id: '',
      text,
      captured_at: '',
      replaced_at: '',
    }));

    const runs = await this.listProcessingRuns();
    const contributingRawIds = new Set<string>();
    for (const run of runs) {
      if (run.outputs?.some((out) => out.object_id === obj.object_id)) {
        contributingRawIds.add(run.raw_id);
      }
    }
    for (const rawId of obj.raw_entry_ids ?? []) contributingRawIds.delete(rawId);

    const raws = await this.listRawEntries();
    const rawsById = new Map(raws.map((r) => [r.raw_id, r]));

    const seen = new Set(existing.map((entry) => entry.text));
    const added: SearchHistoryEntry[] = [];
    for (const rawId of contributingRawIds) {
      const raw = rawsById.get(rawId);
      const text = raw?.content_text?.trim();
      if (!raw || !text || seen.has(text)) continue;
      seen.add(text);
      added.push({
        raw_id: raw.raw_id,
        text,
        captured_at: raw.captured_at,
        replaced_at: obj.updated_at,
      });
    }

    return [...existing, ...added];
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

  async listProcessingRuns(rawId?: string): Promise<ProcessingRun[]> {
    const db = await this.getDB();
    const all = await txPromise<ProcessingRun[]>(db, 'processing_runs', 'readonly', (s) =>
      s.getAll()
    );
    return all
      .filter((r) => (rawId ? r.raw_id === rawId : true))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async putProcessingRun(run: ProcessingRun): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'processing_runs', 'readwrite', (s) => s.put(run));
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

  // SearchIndex
  async upsertDoc(doc: SearchDoc): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'search_docs', 'readwrite', (s) => s.put(doc));
  }

  async removeDoc(objectId: string): Promise<void> {
    const db = await this.getDB();
    await txPromise(db, 'search_docs', 'readwrite', (s) => s.delete(objectId));
  }

  async rebuildAll(objects: ShiguangObject[]): Promise<number> {
    const db = await this.getDB();
    const previousDocs = await txPromise<SearchDoc[]>(db, 'search_docs', 'readonly', (s) =>
      s.getAll()
    );
    const previousById = new Map(previousDocs.map((doc) => [doc.object_id, doc]));

    await txPromise(db, 'search_docs', 'readwrite', (s) => s.clear());
    let count = 0;
    for (const obj of objects) {
      if (!obj.deleted_at) {
        const previous = previousById.get(obj.object_id) ?? null;
        const history = await this.collectHistoryEntries(obj, previous);
        await this.upsertDoc(buildSearchDoc(obj, { history }));
        count += 1;
      }
    }
    return count;
  }

  async query(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<SearchDoc[]> {
    const db = await this.getDB();
    const docs = await txPromise<SearchDoc[]>(db, 'search_docs', 'readonly', (s) => s.getAll());
    return docs
      .filter((doc) => (options?.specUrn ? doc.spec_urn === options.specUrn : true))
      .filter((doc) => searchDocMatches(doc, term, { includeHistory: options?.includeHistory }))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  // Export & Import
  async exportBundle(deviceId: string): Promise<ExportBundle> {
    const [raw_entries, blobs, processing_runs, objects, relations, sync_ops, snapshots] =
      await Promise.all([
        this.listRawEntries(),
        this.listBlobs(),
        this.listProcessingRuns(),
        this.listObjects({ includeDeleted: true }),
        this.listRelations(),
        this.listOps(),
        this.listSnapshots(),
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
    };
  }

  async importBundle(bundle: ExportBundle): Promise<{ objects: number; rawEntries: number; ops: number }> {
    for (const b of bundle.blobs ?? []) await this.putBlob(b);
    for (const r of bundle.raw_entries ?? []) await this.putRawEntry(r);
    for (const run of bundle.processing_runs ?? []) await this.putProcessingRun(run);
    for (const o of bundle.objects ?? []) await this.putObject(o);
    for (const rel of bundle.relations ?? []) await this.putRelation(rel);
    for (const op of bundle.sync_ops ?? []) await this.appendOp(op);
    for (const sn of bundle.snapshots ?? []) await this.putSnapshot(sn);
    await this.rebuildAll(bundle.objects ?? []);
    return {
      objects: (bundle.objects ?? []).length,
      rawEntries: (bundle.raw_entries ?? []).length,
      ops: (bundle.sync_ops ?? []).length,
    };
  }

  async resetAll(): Promise<void> {
    const db = await this.getDB();
    for (const storeName of STORES) {
      await txPromise(db, storeName, 'readwrite', (s) => s.clear());
    }
    await this.ensureSeeded();
  }
}

export const repository = new IndexedDBRepository();
