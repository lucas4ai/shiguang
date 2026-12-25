import {
  applyPhraseBonus,
  buildDocTokenFields,
  buildSearchDoc,
  buildRunContributionRows,
  compareSearchResults,
  diffRunOutputs,
  extractCjkPhrases,
  listSpecs,
  normalizeLegacyBundle,
  planHistoryEntries,
  queryInvertedIndex,
  registerSpec,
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

/** Built-in spec URNs registered in `@shiguang/core` (custom recipes excluded). */
function builtinSpecUrns(): string[] {
  return Array.from(new Set(listSpecs().map((spec) => spec.spec_urn))).filter(
    (urn) => !urn.startsWith(CUSTOM_URN_PREFIX)
  );
}

export class ServerRepository implements ShiguangRepository {
  constructor(private readonly store: PersistentStore) {}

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

  stats(): ReturnType<PersistentStore['stats']> {
    return this.store.stats();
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

  async putObject(obj: ShiguangObject): Promise<void> {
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

  // ---- BlobStore ----

  async getBlob(blobId: string): Promise<BlobRecord | null> {
    return this.store.get<BlobRecord>('blobs', blobId) ?? null;
  }

  async listBlobs(): Promise<BlobRecord[]> {
    return this.store.getAll<BlobRecord>('blobs');
  }

  async putBlob(blob: BlobRecord): Promise<void> {
    this.store.put('blobs', blob.blob_id, blob);
  }

  async purgeBlob(blobId: string): Promise<void> {
    const existing = await this.getBlob(blobId);
    if (!existing) return;
    const purged: BlobRecord = {
      ...existing,
      local_state: 'purged',
      size_bytes: 0,
    };
    delete purged.data_url;
    await this.putBlob(purged);
  }

  // ---- Raw entries / processing runs / relations ----

  async listRawEntries(): Promise<RawEntry[]> {
    return this.store
      .getAll<RawEntry>('raw_entries')
      .sort((a, b) => b.captured_at.localeCompare(a.captured_at));
  }

  async putRawEntry(entry: RawEntry): Promise<void> {
    this.store.put('raw_entries', entry.raw_id, entry);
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

  /** Stores the doc and incrementally diffs it into the inverted index. */
  private writeDocWithIndex(doc: SearchDoc): void {
    const oldRow = this.store.get<DocTokenRow>('doc_tokens', doc.object_id);
    const nextTokenFields = buildDocTokenFields(doc);

    const touched = new Set<string>(oldRow?.tokens ?? []);
    for (const token of nextTokenFields.keys()) touched.add(token);

    for (const token of touched) {
      const oldTokenRow = this.store.get<InvertedTokenRow>('inverted_index', token);
      const oldPostingsForDoc = oldTokenRow
        ? oldTokenRow.postings.filter((p) => p.object_id === doc.object_id)
        : [];
      const fields = nextTokenFields.get(token);
      // unchanged (doc, token, fields) triple → skip the row write entirely
      if (samePostingFields(oldPostingsForDoc, fields)) continue;
      const rest = oldTokenRow
        ? oldTokenRow.postings.filter((p) => p.object_id !== doc.object_id)
        : [];
      if (!fields) {
        if (rest.length === 0) {
          if (oldTokenRow) this.store.delete('inverted_index', token);
        } else {
          this.store.put('inverted_index', token, { token, postings: rest });
        }
        continue;
      }
      this.store.put('inverted_index', token, {
        token,
        postings: [...rest, ...tokenPostingsForDoc(doc.spec_urn, doc.object_id, fields)],
      });
    }

    const nextTokens = Array.from(nextTokenFields.keys());
    if (!oldRow || !sameTokenList(oldRow.tokens, nextTokens)) {
      this.store.put('doc_tokens', doc.object_id, {
        object_id: doc.object_id,
        tokens: nextTokens,
      });
    }
    this.store.put('search_docs', doc.object_id, doc);
  }

  private removeDocWithIndex(objectId: string): void {
    const oldRow = this.store.get<DocTokenRow>('doc_tokens', objectId);
    if (oldRow) {
      for (const token of oldRow.tokens) {
        const row = this.store.get<InvertedTokenRow>('inverted_index', token);
        if (!row) continue;
        const rest = row.postings.filter((p) => p.object_id !== objectId);
        if (rest.length === 0) {
          this.store.delete('inverted_index', token);
        } else {
          this.store.put('inverted_index', token, { token, postings: rest });
        }
      }
      this.store.delete('doc_tokens', objectId);
    }
    this.store.delete('search_docs', objectId);
  }

  /**
   * Offline repair channel (ADR-003 §3.1/3.4): rebuilds search_docs from the
   * given objects and reconstructs the full inverted index + doc token tables
   * in the same pass.
   */
  async rebuildAll(objects: ShiguangObject[]): Promise<number> {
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
    now: Date = new Date()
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
        // Server-side has no browser timezone: write the reminder's own offset
        // through the pure kernel by using the local offset of `now`.
        tzOffsetMinutes: -now.getTimezoneOffset(),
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
  async ackDueReminders(items: ReadonlyArray<ReminderAckInput>, now: Date = new Date()): Promise<void> {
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
        now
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
    return {
      format: 'shiguang-export-v1',
      exported_at: new Date().toISOString(),
      device_id: deviceId,
      raw_entries: await this.listRawEntries(),
      blobs: await this.listBlobs(),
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
