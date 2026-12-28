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
import type { DueReminder, ReminderSeenMap } from './due-reminders';

/**
 * One ack entry: `object_id` + the reminder identity that actually rang
 * (`reminder_at` value, or the bill's date-only `due_at`). ADR-015 §3.
 */
export interface ReminderAckInput {
  object_id: string;
  reminder_at: string;
}

export interface PutObjectOptions {
  /**
   * 乐观并发（F-05）：调用方读到的当前 version_hlc。提供时若服务端现有
   * 对象版本不一致，抛出 `VersionConflictError`（HTTP 层映射为 409
   * `version_conflict` 并附带当前对象）。缺省保持旧的无条件写入语义。
   */
  expectedVersionHlc?: string;
  /**
   * `merge_ops`：把 `ops` 逐条经 `applySyncOp` 合并到现有对象后只写一次；
   * 重复的 `op_id` 幂等跳过。缺省 `replace`。
   */
  mode?: 'replace' | 'merge_ops';
  ops?: SyncOp[];
}

/** Optimistic concurrency conflict (current object carried for client merge). */
export class VersionConflictError extends Error {
  readonly code = 'version_conflict';
  constructor(
    readonly current: ShiguangObject | null,
    readonly expectedVersionHlc?: string
  ) {
    const currentHlc = current?.version_hlc ?? '(none)';
    super(
      `版本冲突：对象已被更新（current_version_hlc=${currentHlc}${
        expectedVersionHlc ? `，expected=${expectedVersionHlc}` : ''
      }）。`
    );
    this.name = 'VersionConflictError';
  }
}

export interface ObjectStore {
  getObject(objectId: string): Promise<ShiguangObject | null>;
  listObjects(options?: { specUrn?: string; includeDeleted?: boolean }): Promise<ShiguangObject[]>;
  putObject(obj: ShiguangObject, options?: PutObjectOptions): Promise<void>;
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

/**
 * BlobRecord 元数据 CRUD（`blobs` 集合契约）。
 *
 * 注意与 `blob-store.ts` 的 `BlobStore`（二进制字节 put/get/delete/exists，
 * ADR-017 的二进制后端）区分：这里只管业务元数据行的读写。
 */
export interface BlobRecordStore {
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

export interface ShiguangRepository extends ObjectStore, OpLogStore, BlobRecordStore, SearchIndex {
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
  updateAiDebugLogFeedback(
    logId: string,
    patch: { verdict?: DebugLogVerdict | undefined; note?: string | undefined }
  ): Promise<AiDebugLog | null>;
  /**
   * Due reminders that should ring right now (ADR-015): a read-only query over
   * the objects + the `reminder_seen_v1` idempotency map. `now` defaults to the
   * caller's clock; the pure kernel (`collectDueReminders`) does the deciding.
   * `tzOffsetMinutes` is the client's local offset in minutes east of UTC
   * (`-now.getTimezoneOffset()`) — it decides the bill `due_at` local day
   * boundary for servers running in UTC (Docker). Implementations must NOT
   * mutate any object or mark anything as seen.
   */
  listDueReminders?(
    now?: Date,
    tzOffsetMinutes?: number
  ): Promise<{ reminders: DueReminder[]; seen: ReminderSeenMap }>;
  /**
   * Marks reminders as rung: updates `reminder_seen_v1` and appends one
   * `kind: 'system'` ActivityLog row per item (ADR-015 §3). No object field is
   * ever written — a reminder never changes what it reminds about. `now`
   * defaults to the caller's clock; passing the ring time keeps the log copy
   * byte-identical between the client row and the authoritative server row.
   * `tzOffsetMinutes` is the client's local offset (see `listDueReminders`).
   */
  ackDueReminders?(
    items: ReadonlyArray<ReminderAckInput>,
    now?: Date,
    tzOffsetMinutes?: number
  ): Promise<void>;
  exportBundle(deviceId: string): Promise<ExportBundle>;
  importBundle(bundle: ExportBundle): Promise<{ objects: number; rawEntries: number; ops: number }>;
  resetAll(): Promise<void>;
}
