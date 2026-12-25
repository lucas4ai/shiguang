import type {
  AiDebugLog,
  BlobRecord,
  DebugLogVerdict,
  ExportBundle,
  ObjectRelation,
  ObjectSnapshot,
  ProcessingRun,
  RawEntry,
  SearchDoc,
  ShiguangObject,
  SpecDefinition,
  SyncOp,
} from './types';
import type { SearchResult } from './search-index';

export interface ObjectStore {
  getObject(objectId: string): Promise<ShiguangObject | null>;
  listObjects(options?: { specUrn?: string; includeDeleted?: boolean }): Promise<ShiguangObject[]>;
  putObject(obj: ShiguangObject): Promise<void>;
  /**
   * Hard-deletes one object and everything derived from it (search docs /
   * inverted index / ops / relations / run contributions / embeddings).
   * Only used to roll back an object created moments ago by a rejected undo
   * batch; normal user deletion stays a restorable soft-delete tombstone.
   */
  hardDeleteObject?(objectId: string): Promise<void>;
}

export interface OpLogStore {
  appendOp(op: SyncOp): Promise<void>;
  listOps(objectId?: string): Promise<SyncOp[]>;
  putSnapshot(snapshot: ObjectSnapshot): Promise<void>;
  listSnapshots(objectId?: string): Promise<ObjectSnapshot[]>;
}

export interface BlobStore {
  getBlob(blobId: string): Promise<BlobRecord | null>;
  listBlobs(): Promise<BlobRecord[]>;
  putBlob(blob: BlobRecord): Promise<void>;
  purgeBlob(blobId: string): Promise<void>;
}

export interface SearchIndex {
  upsertDoc(doc: SearchDoc): Promise<void>;
  removeDoc(objectId: string): Promise<void>;
  /** Point-read one stored SearchDoc (slice refreshes; null when absent/deleted). */
  getDoc(objectId: string): Promise<SearchDoc | null>;
  rebuildAll(objects: ShiguangObject[]): Promise<number>;
  /**
   * Lexical query over the bigram inverted index (ADR-003 §3.1/3.2):
   * results carry `score` + `matched_fields`, ordered score desc then
   * updated_at desc. Empty term returns all docs by updated_at desc.
   */
  query(term: string, options?: { specUrn?: string; includeHistory?: boolean }): Promise<SearchResult[]>;
}

export interface ShiguangRepository extends ObjectStore, OpLogStore, BlobStore, SearchIndex {
  listRawEntries(): Promise<RawEntry[]>;
  putRawEntry(entry: RawEntry): Promise<void>;
  /** Removes a raw entry (undo of a rejected capture submission). */
  deleteRawEntry?(rawId: string): Promise<void>;
  listProcessingRuns(rawId?: string): Promise<ProcessingRun[]>;
  putProcessingRun(run: ProcessingRun): Promise<void>;
  /** Removes a processing run and its run_contributions rows (undo rollback). */
  deleteProcessingRun?(runId: string): Promise<void>;
  listRelations(objectId?: string): Promise<ObjectRelation[]>;
  putRelation(relation: ObjectRelation): Promise<void>;
  /** Removes one relation by its natural key (`src_id`, `dst_id`, `kind`). */
  deleteRelation(relation: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>): Promise<void>;
  /** User-defined object recipes persisted in IndexedDB `custom_specs` (DB v5). */
  listCustomSpecs(): Promise<SpecDefinition[]>;
  putCustomSpec(spec: SpecDefinition): Promise<void>;
  removeCustomSpec(specUrn: string): Promise<void>;
  /**
   * AI debug / feedback logs persisted in IndexedDB `ai_debug_logs` (DB v6,
   * ADR-008). One row = one submission: user input → system processing →
   * user feedback. Writes are gated by the Settings switch, reads are not
   * (an old row stays readable / exportable after the switch is turned off).
   */
  putAiDebugLog(log: AiDebugLog): Promise<void>;
  /** All logs, newest `created_at` first. */
  listAiDebugLogs(): Promise<AiDebugLog[]>;
  deleteAiDebugLog(logId: string): Promise<void>;
  clearAiDebugLogs(): Promise<void>;
  /** Feedback edits go through this so `updated_at` is always consistent. */
  updateAiDebugLogFeedback?(
    logId: string,
    patch: { verdict?: DebugLogVerdict | undefined; note?: string | undefined }
  ): Promise<AiDebugLog | null>;
  exportBundle(deviceId: string): Promise<ExportBundle>;
  importBundle(bundle: ExportBundle): Promise<{ objects: number; rawEntries: number; ops: number }>;
  resetAll(): Promise<void>;
}
