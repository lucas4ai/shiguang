import type {
  BlobRecord,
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
  listProcessingRuns(rawId?: string): Promise<ProcessingRun[]>;
  putProcessingRun(run: ProcessingRun): Promise<void>;
  listRelations(objectId?: string): Promise<ObjectRelation[]>;
  putRelation(relation: ObjectRelation): Promise<void>;
  /** User-defined object recipes persisted in IndexedDB `custom_specs` (DB v5). */
  listCustomSpecs(): Promise<SpecDefinition[]>;
  putCustomSpec(spec: SpecDefinition): Promise<void>;
  removeCustomSpec(specUrn: string): Promise<void>;
  exportBundle(deviceId: string): Promise<ExportBundle>;
  importBundle(bundle: ExportBundle): Promise<{ objects: number; rawEntries: number; ops: number }>;
  resetAll(): Promise<void>;
}
