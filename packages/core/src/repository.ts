import type {
  BlobRecord,
  ExportBundle,
  ObjectRelation,
  ObjectSnapshot,
  ProcessingRun,
  RawEntry,
  SearchDoc,
  ShiguangObject,
  SyncOp,
} from './types';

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
  rebuildAll(objects: ShiguangObject[]): Promise<number>;
  query(term: string, options?: { specUrn?: string }): Promise<SearchDoc[]>;
}

export interface ShiguangRepository extends ObjectStore, OpLogStore, BlobStore, SearchIndex {
  listRawEntries(): Promise<RawEntry[]>;
  putRawEntry(entry: RawEntry): Promise<void>;
  listProcessingRuns(rawId?: string): Promise<ProcessingRun[]>;
  putProcessingRun(run: ProcessingRun): Promise<void>;
  listRelations(objectId?: string): Promise<ObjectRelation[]>;
  putRelation(relation: ObjectRelation): Promise<void>;
  exportBundle(deviceId: string): Promise<ExportBundle>;
  importBundle(bundle: ExportBundle): Promise<{ objects: number; rawEntries: number; ops: number }>;
  resetAll(): Promise<void>;
}
