import {
  SPEC_URNS,
  compareHLC,
  planSelfContactSeed,
  sanitizeSelfContactFlag,
  SELF_CONTACT_SEEDED_META_KEY,
  parseBlobDataUrl,
  tickHLC,
  type ActivityLog,
  type AiDebugLog,
  type BlobRecord,
  type ExportBundle,
  type ObjectEmbedding,
  type ObjectRelation,
  type ObjectSnapshot,
  type ProcessingRun,
  type PutObjectOptions,
  type RawEntry,
  type ReminderAckInput,
  type ReminderSeenMap,
  type DueReminder,
  type SearchDoc,
  type SearchResult,
  type ShiguangObject,
  type ShiguangRepository,
  type SpecDefinition,
  type SyncOp,
} from '@shiguang/core';
import { createSeedDataset } from './seed-data';
import type { RepoHealth } from './repository';
import { clearPendingBlobFile, getPendingBlobFile } from '../utils/crypto';
import { getAuthToken, notifyUnauthorized } from '../services/authToken';
import { mergeObjectScopedPayload } from '../components/shared/scopeActions';

/**
 * `HttpRepository` — browser-side `ShiguangRepository` backed by the
 * server-side `/api/repo/*` data plane (ADR-008).
 *
 * Why server-side and not browser IndexedDB:
 * - one local server = one dataset; every browser / tab / device that opens
 *   the same service sees the exact same objects (local debugging friendly);
 * - data survives a browser profile wipe / cache clear because files live in
 *   `SHIGUANG_DATA_DIR` on the machine running the server;
 * - the derived search index (`search_docs` / `inverted_index` /
 *   `run_contributions`) is maintained on the server by the same
 *   `@shiguang/core` pure functions the IndexedDB repository used, so
 *   `query()` semantics (bigram AND, phrase bonus, history recall) are
 *   identical and shared by all clients.
 *
 * Every method is a thin JSON fetch; no client-side write cache is kept
 * (localhost round-trips are sub-millisecond) so concurrent tabs never
 * diverge on stale local state.
 */

export interface HttpRepositoryOptions {
  /** Origin of the Shiguang server; empty string = same origin. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Seed demo data when the server is empty and nothing was migrated. Default true. */
  seedOnEmpty?: boolean;
  /**
   * Upload an existing browser IndexedDB dataset to an empty server on first
   * boot (idempotent; the local IndexedDB copy is kept untouched). Default true.
   */
  migrateFromIndexedDb?: boolean;
  /** 显式 token 覆盖（测试用）；缺省读 localStorage `shiguang_auth_token`。 */
  authToken?: string;
}

interface RequestOptions {
  /** Treat HTTP 404 as `null` instead of throwing (get-by-id reads). */
  allowNotFound?: boolean;
  /** Observe the raw response before it is parsed (P0-9: read `X-Repo-Rebuilding`). */
  onResponse?: (response: Response) => void;
}

/**
 * Progress callback for the raw byte channel (P0-3). `percent` is 0–100 and
 * stays `undefined` while the total size is unknown (chunk-less streams).
 */
export type BlobUploadProgress = (written: number, total: number, percent?: number) => void;

export interface PutBlobOptions {
  onProgress?: BlobUploadProgress;
}

/** Server-side inline data_url cap (POST /blobs); larger bytes go raw. */
const INLINE_BLOB_LIMIT_BYTES = 512 * 1024;

/** Raw channel upload chunk (keeps progress callbacks frequent but cheap). */
const UPLOAD_CHUNK_BYTES = 1024 * 1024;

/**
 * Wraps a `Blob` into a `ReadableStream` chunked at 1MB and reports cumulative
 * progress after each chunk is pulled. Content-Length is still sent implicitly
 * because the wrapped stream has a known `size` via the `Blob` (the browser sets
 * it from the `Blob`-derived stream when available).
 */
function streamBlobWithProgress(
  body: Blob,
  total: number,
  onProgress: BlobUploadProgress
): ReadableStream<Uint8Array> {
  let offset = 0;
  onProgress(0, total, total > 0 ? 0 : undefined);
  return new ReadableStream<Uint8Array>({
    async pull(controller: ReadableStreamDefaultController<Uint8Array>) {
      if (offset >= body.size) {
        onProgress(total, total, total > 0 ? 100 : undefined);
        controller.close();
        return;
      }
      const slice = body.slice(offset, Math.min(offset + UPLOAD_CHUNK_BYTES, body.size));
      const bytes = new Uint8Array(await slice.arrayBuffer());
      offset += bytes.byteLength;
      controller.enqueue(bytes);
      onProgress(
        offset,
        total,
        total > 0 ? Math.min(100, Math.round((offset / total) * 100)) : undefined
      );
    },
  });
}
const BATCH_MAX_OPS = 500;

export type RepoBatchOpName =
  | 'putObject'
  | 'putRawEntry'
  | 'putProcessingRun'
  | 'putRelation'
  | 'appendOp'
  | 'putActivityLog'
  | 'putBlob'
  | 'upsertDoc'
  | 'setMeta'
  | 'deleteRawEntry'
  | 'deleteProcessingRun';

export interface RepoBatchOp {
  op: RepoBatchOpName;
  args: unknown;
}

export interface RepoBatchResult {
  ok: boolean;
  op_index?: number;
  error?: string;
  /** Machine-readable per-op conflict code (F-05: 'version_conflict'). */
  code?: string;
  details?: unknown;
}

interface PendingWrite {
  op: RepoBatchOp;
  resolve: () => void;
  reject: (err: Error) => void;
}

export class HttpRepository implements ShiguangRepository {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly seedOnEmpty: boolean;
  private readonly migrateEnabled: boolean;
  private readonly authTokenOverride?: string;
  private readonly pendingWrites: PendingWrite[] = [];
  private writeFlushScheduled = false;
  private writeFlushPromise: Promise<void> | null = null;
  /** F-05: last version_hlc observed per object_id (read-modify-write If-Match). */
  private readonly knownVersions = new Map<string, string>();
  /** F-05: last read snapshot per object_id (diff against stale writes on 409). */
  private readonly knownObjects = new Map<string, ShiguangObject>();
  /** Count of HTTP requests issued (diagnostics / tests). */
  requestCount = 0;

  constructor(options: HttpRepositoryOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.seedOnEmpty = options.seedOnEmpty ?? true;
    this.migrateEnabled = options.migrateFromIndexedDb ?? true;
    this.authTokenOverride = options.authToken;
  }

  private url(path: string): string {
    return `${this.baseUrl}/api/repo${path}`;
  }

  private async errorDetail(response: Response): Promise<string> {
    try {
      const parsed = (await response.json()) as { error?: string };
      return parsed?.error ?? '';
    } catch {
      return '';
    }
  }

  private async sendRaw(
    method: string,
    path: string,
    init: RequestInit = {}
  ): Promise<Response> {
    this.requestCount += 1;
    const headers = new Headers(init.headers);
    const token = this.authTokenOverride ?? getAuthToken();
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const response = await this.fetchImpl(this.url(path), { ...init, method, headers });
    if (response.status === 401) notifyUnauthorized();
    return response;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options: RequestOptions = {}
  ): Promise<T | null> {
    // Reads and direct writes must observe any queued batch writes first.
    await this.flushWrites();
    const init: RequestInit = {};
    if (body !== undefined) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body);
    }
    const response = await this.sendRaw(method, path, init);
    options.onResponse?.(response);
    if (response.status === 404 && options.allowNotFound) return null;
    if (!response.ok) {
      const detail = await this.errorDetail(response);
      throw new Error(
        `HTTP 仓储请求失败：${method} ${path} → ${response.status}${detail ? ` ${detail}` : ''}`
      );
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private async write(method: string, path: string, body?: unknown): Promise<void> {
    await this.request(method, path, body);
  }

  // ---- write queue aggregation (same-tick writes -> one POST /batch) ----

  private enqueueWrite(op: RepoBatchOpName, args: unknown): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.pendingWrites.push({ op: { op, args }, resolve, reject });
      this.scheduleFlush();
    });
  }

  private scheduleFlush(): void {
    if (this.writeFlushScheduled) return;
    this.writeFlushScheduled = true;
    queueMicrotask(() => {
      void this.flushWrites();
    });
  }

  private flushWrites(): Promise<void> {
    this.writeFlushScheduled = false;
    if (this.writeFlushPromise) return this.writeFlushPromise;
    if (this.pendingWrites.length === 0) return Promise.resolve();
    const run = (async () => {
      while (this.pendingWrites.length > 0) {
        const chunk = this.pendingWrites.splice(0, BATCH_MAX_OPS);
        try {
          const results = await this.sendBatch(chunk.map((item) => item.op));
          for (let index = 0; index < chunk.length; index += 1) {
            const item = chunk[index]!;
            const result = results[index];
            if (result?.ok) {
              this.rememberWrittenObject(item.op);
              item.resolve();
            } else if (item.op.op === 'putObject' && result?.code === 'version_conflict') {
              try {
                await this.retryPutObjectConflict(item.op, result);
                item.resolve();
              } catch (err) {
                item.reject(err instanceof Error ? err : new Error(String(err)));
              }
            } else {
              item.reject(
                new Error(
                  `HTTP 仓储批量写入失败：${item.op.op}${result?.error ? ` ${result.error}` : ''}`
                )
              );
            }
          }
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          for (const item of chunk) item.reject(error);
        }
      }
    })().finally(() => {
      this.writeFlushPromise = null;
      if (this.pendingWrites.length > 0) this.scheduleFlush();
    });
    this.writeFlushPromise = run;
    return run;
  }

  private rememberWrittenObject(op: RepoBatchOp): void {
    if (op.op !== 'putObject') return;
    const entity = op.args as (Partial<ShiguangObject> & { expected_version_hlc?: string }) | null;
    if (
      entity &&
      typeof entity === 'object' &&
      typeof entity.object_id === 'string' &&
      typeof entity.version_hlc === 'string'
    ) {
      const { expected_version_hlc: _expected, ...rest } = entity;
      this.rememberObject(rest as ShiguangObject);
    }
  }

  private snapshotObject(obj: ShiguangObject): ShiguangObject {
    return {
      ...obj,
      raw_entry_ids: [...(obj.raw_entry_ids ?? [])],
      tags: [...(obj.tags ?? [])],
      payload: { ...(obj.payload ?? {}) },
      field_locks: { ...(obj.field_locks ?? {}) },
      privacy: { ...(obj.privacy ?? {}) },
    };
  }

  private rememberObject(obj: ShiguangObject | null | undefined): void {
    if (obj && typeof obj.object_id === 'string' && typeof obj.version_hlc === 'string') {
      this.knownVersions.set(obj.object_id, obj.version_hlc);
      this.knownObjects.set(obj.object_id, this.snapshotObject(obj));
    }
  }

  /**
   * F-05: on 409 version_conflict merge the local write onto `details.current`
   * with `mergeObjectScopedPayload` semantics (field union / append / union
   * arrays / locks) and retry exactly once via PUT with If-Match. A second
   * conflict propagates to the caller.
   *
   * `incoming` is derived by diffing the local write against the snapshot we
   * last read, so unchanged fields are not re-applied (append-text fields
   * would otherwise duplicate stale content).
   */
  private async retryPutObjectConflict(op: RepoBatchOp, result: RepoBatchResult): Promise<void> {
    const rawLocal = op.args as ShiguangObject & { expected_version_hlc?: string };
    if (!rawLocal || typeof rawLocal.object_id !== 'string') {
      throw new Error('HTTP 仓储版本冲突重试失败：本地对象无效。');
    }
    const { expected_version_hlc: _expected, ...local } = rawLocal;
    const details = (result.details ?? {}) as { current?: ShiguangObject | null };
    const current = details.current ?? null;
    if (!current || typeof current.version_hlc !== 'string') {
      throw new Error(`HTTP 仓储版本冲突：${result.error ?? '对象已被更新'}`);
    }
    const base = this.knownObjects.get(current.object_id) ?? null;
    const basePayload = (base?.payload ?? {}) as Record<string, unknown>;
    const localPayload = (local.payload ?? {}) as Record<string, unknown>;
    const patch: Record<string, unknown> = {};
    if (base) {
      for (const [key, value] of Object.entries(localPayload)) {
        if (JSON.stringify(value) !== JSON.stringify(basePayload[key])) patch[key] = value;
      }
    } else {
      Object.assign(patch, localPayload);
    }
    const baseTags = new Set(base?.tags ?? []);
    const addedTags = (local.tags ?? []).filter((tag) => !baseTags.has(tag));
    const mergedPayload = mergeObjectScopedPayload(current, patch, addedTags);
    // mergeObjectScopedPayload protects a few fields from AI overwrites; for
    // human concurrent writes preserve a changed protected field when the
    // current side still matches base (or the local HLC is newer).
    for (const key of Object.keys(patch)) {
      const localValue = patch[key];
      if (JSON.stringify(mergedPayload.payload[key]) !== JSON.stringify(current.payload?.[key])) {
        continue;
      }
      if (JSON.stringify(localValue) === JSON.stringify(current.payload?.[key])) continue;
      const currentUnchanged = JSON.stringify(current.payload?.[key]) === JSON.stringify(basePayload[key]);
      if (currentUnchanged || compareHLC(local.version_hlc, current.version_hlc) >= 0) {
        if (localValue === undefined) delete mergedPayload.payload[key];
        else mergedPayload.payload[key] = localValue;
      }
    }
    const nextVersion =
      compareHLC(local.version_hlc, current.version_hlc) > 0
        ? local.version_hlc
        : tickHLC(current.version_hlc, 'client');
    const merged: ShiguangObject = {
      ...current,
      ...local,
      object_id: current.object_id,
      created_at: current.created_at ?? local.created_at,
      payload: mergedPayload.payload,
      tags: mergedPayload.tags,
      raw_entry_ids: Array.from(
        new Set([...(current.raw_entry_ids ?? []), ...(local.raw_entry_ids ?? [])])
      ),
      field_locks: { ...(current.field_locks ?? {}), ...(local.field_locks ?? {}) },
      version_hlc: nextVersion,
      updated_at:
        (local.updated_at ?? '') > (current.updated_at ?? '')
          ? local.updated_at
          : current.updated_at,
    };
    if (local.deleted_at !== base?.deleted_at && local.deleted_at) {
      merged.deleted_at = local.deleted_at;
    }
    const response = await this.sendRaw('PUT', `/objects/${encodeURIComponent(current.object_id)}`, {
      headers: {
        'Content-Type': 'application/json',
        'If-Match': current.version_hlc,
      },
      body: JSON.stringify(merged),
    });
    if (!response.ok) {
      const detail = await this.errorDetail(response);
      throw new Error(
        `HTTP 仓储版本冲突重试失败：PUT /objects/${current.object_id} → ${response.status}${
          detail ? ` ${detail}` : ''
        }`
      );
    }
    this.rememberObject(merged);
  }

  private async sendBatch(ops: RepoBatchOp[]): Promise<RepoBatchResult[]> {
    const response = await this.sendRaw('POST', '/batch', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ops }),
    });
    if (!response.ok) {
      const detail = await this.errorDetail(response);
      throw new Error(
        `HTTP 仓储请求失败：POST /batch → ${response.status}${detail ? ` ${detail}` : ''}`
      );
    }
    const data = (await response.json()) as { results?: RepoBatchResult[] };
    if (!data || !Array.isArray(data.results)) {
      throw new Error('HTTP 仓储批量响应格式无效。');
    }
    return data.results;
  }

  /** Public explicit batch API (chunks into ≤500-op requests). */
  async batch(ops: RepoBatchOp[]): Promise<RepoBatchResult[]> {
    await this.flushWrites();
    const all: RepoBatchResult[] = [];
    for (let offset = 0; offset < ops.length; offset += BATCH_MAX_OPS) {
      const chunk = ops.slice(offset, offset + BATCH_MAX_OPS);
      const results = await this.sendBatch(chunk);
      for (let index = 0; index < chunk.length; index += 1) {
        const result = results[index] ?? { ok: false, error: '缺少批量结果。' };
        all.push({ ...result, op_index: offset + index });
      }
    }
    return all;
  }

  // ---- health ----

  /**
   * 本地存储与健康（P0-9）：直接读 `GET /api/repo/health`（服务端权威：集合计数、
   * `derived_consistent` / `last_drift_repair_at` / `drift_repaired_count` / `rebuilding`
   * 与 `blob_store`）。顺带把服务端 `rebuilding` 同步给 banner 订阅者。
   */
  async health(): Promise<RepoHealth> {
    const health = (await this.request<RepoHealth>('GET', '/health')) ?? { ok: false };
    this.setRebuilding(Boolean(health.rebuilding));
    return health;
  }

  // ---- 服务端索引重建中状态（P0-9 / F-06：E5） ----

  private rebuilding = false;
  private readonly rebuildingListeners = new Set<(rebuilding: boolean) => void>();

  /**
   * 订阅「服务端派生索引重建中」。注册时立即回放当前值，方便 App 的 banner
   * 不必额外轮询。返回取消订阅函数。
   */
  subscribeRebuilding(listener: (rebuilding: boolean) => void): () => void {
    this.rebuildingListeners.add(listener);
    listener(this.rebuilding);
    return () => {
      this.rebuildingListeners.delete(listener);
    };
  }

  /** Current cached flag (diagnostics / tests). */
  isRebuilding(): boolean {
    return this.rebuilding;
  }

  private setRebuilding(next: boolean): void {
    if (this.rebuilding === next) return;
    this.rebuilding = next;
    for (const listener of this.rebuildingListeners) listener(next);
  }

  // ---- meta ----

  async getMeta<T>(key: string): Promise<T | null> {
    const row = await this.request<{ value: T | null }>(
      'GET',
      `/meta/${encodeURIComponent(key)}`
    );
    return row ? row.value : null;
  }

  async setMeta<T>(key: string, value: T): Promise<void> {
    await this.enqueueWrite('setMeta', { key, value });
  }

  // ---- ObjectStore ----

  async getObject(objectId: string): Promise<ShiguangObject | null> {
    const object = await this.request<ShiguangObject>(
      'GET',
      `/objects/${encodeURIComponent(objectId)}`,
      undefined,
      { allowNotFound: true }
    );
    this.rememberObject(object);
    return object;
  }

  async listObjects(options?: {
    specUrn?: string;
    includeDeleted?: boolean;
  }): Promise<ShiguangObject[]> {
    const params = new URLSearchParams();
    if (options?.specUrn) params.set('spec_urn', options.specUrn);
    if (options?.includeDeleted) params.set('include_deleted', '1');
    const query = params.toString();
    const objects =
      (await this.request<ShiguangObject[]>('GET', `/objects${query ? `?${query}` : ''}`)) ?? [];
    for (const object of objects) this.rememberObject(object);
    return objects;
  }

  async putObject(obj: ShiguangObject, options?: PutObjectOptions): Promise<void> {
    if (obj && obj.spec_urn === SPEC_URNS.CONTACT && obj.payload?.is_self === true) {
      // 全局唯一兜底：另一条联系人声称 is_self 时降级为 false（保留既有「我」）。
      const all = await this.listObjects({ includeDeleted: true });
      const sanitized = sanitizeSelfContactFlag(obj.payload, obj.object_id, all);
      if (sanitized !== obj.payload) obj = { ...obj, payload: sanitized };
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      throw new Error('HTTP 仓储请求失败：POST /objects → 400 对象必须是 JSON 对象。');
    }
    if (typeof obj.object_id !== 'string' || !obj.object_id.trim()) {
      throw new Error('HTTP 仓储请求失败：POST /objects → 400 对象缺少合法的 object_id。');
    }
    if (options?.mode === 'merge_ops') {
      await this.flushWrites();
      const payload: Record<string, unknown> = {
        object_id: obj.object_id,
        mode: 'merge_ops',
        ops: options.ops ?? [],
      };
      const expected = options.expectedVersionHlc ?? this.knownVersions.get(obj.object_id);
      if (expected) payload.expected_version_hlc = expected;
      const result = await this.request<{ ok: boolean; object?: ShiguangObject }>(
        'POST',
        '/objects',
        payload
      );
      this.rememberObject(result?.object);
      return;
    }
    const expected = options?.expectedVersionHlc ?? this.knownVersions.get(obj.object_id);
    const args = expected ? { ...obj, expected_version_hlc: expected } : obj;
    await this.enqueueWrite('putObject', args);
  }

  async hardDeleteObject(objectId: string): Promise<void> {
    await this.write('DELETE', `/objects/${encodeURIComponent(objectId)}`);
  }

  // ---- OpLogStore ----

  async appendOp(op: SyncOp): Promise<void> {
    await this.enqueueWrite('appendOp', op);
  }

  async listOps(objectId?: string): Promise<SyncOp[]> {
    const query = objectId ? `?object_id=${encodeURIComponent(objectId)}` : '';
    return (await this.request<SyncOp[]>('GET', `/ops${query}`)) ?? [];
  }

  async putSnapshot(snapshot: ObjectSnapshot): Promise<void> {
    await this.write('POST', '/snapshots', snapshot);
  }

  async listSnapshots(objectId?: string): Promise<ObjectSnapshot[]> {
    const query = objectId ? `?object_id=${encodeURIComponent(objectId)}` : '';
    return (await this.request<ObjectSnapshot[]>('GET', `/snapshots${query}`)) ?? [];
  }

  // ---- BlobStore ----

  async getBlob(blobId: string): Promise<BlobRecord | null> {
    return this.request<BlobRecord>('GET', `/blobs/${encodeURIComponent(blobId)}`, undefined, {
      allowNotFound: true,
    });
  }

  async listBlobs(): Promise<BlobRecord[]> {
    return (await this.request<BlobRecord[]>('GET', '/blobs')) ?? [];
  }

  async putBlob(blob: BlobRecord, options: PutBlobOptions = {}): Promise<void> {
    // Reads the File once: `getPendingBlobFile` must be consumed either way,
    // and the raw channel needs the exact bytes it registered.
    const pendingFile = getPendingBlobFile(blob.blob_id);
    const decoded = parseBlobDataUrl(blob.data_url);
    const inlineBytes = decoded?.bytes.byteLength ?? 0;
    const rawBody: Blob | null = pendingFile
      ? pendingFile
      : decoded && inlineBytes > INLINE_BLOB_LIMIT_BYTES
        ? new Blob([decoded.bytes as unknown as BlobPart])
        : null;
    if (rawBody) {
      await this.putBlobRaw(blob, rawBody, options.onProgress);
      clearPendingBlobFile(blob.blob_id);
      return;
    }
    await this.enqueueWrite('putBlob', blob);
  }

  /**
   * Raw byte upload (F-03) with real progress (P0-3).
   *
   * `fetch` has no upload-progress event, so when a progress listener is
   * attached the body becomes a `ReadableStream` that reports how many bytes
   * the browser actually pulled out of it (this is as close to `XMLHttpRequest`
   * `upload.onprogress` as `fetch` allows without a new dependency). Without a
   * listener the plain `Blob` body is used, so existing callers are byte-identical.
   */
  private async putBlobRaw(
    blob: BlobRecord,
    body: Blob,
    onProgress?: BlobUploadProgress
  ): Promise<void> {
    const params = new URLSearchParams();
    if (blob.filename) params.set('filename', blob.filename);
    if (blob.created_at) params.set('created_at', blob.created_at);
    const query = params.toString();
    const path = `/blobs/raw${query ? `?${query}` : ''}`;
    const total = typeof body.size === 'number' ? body.size : 0;
    const init: RequestInit & { duplex?: 'half' } = {
      headers: { 'Content-Type': blob.mime_type || 'application/octet-stream' },
    };
    if (onProgress) {
      init.body = streamBlobWithProgress(body, total, onProgress);
      // Required by fetch implementations (Node undici, Chrome) when the body
      // is a stream instead of a Blob; ignored by others.
      init.duplex = 'half';
    } else {
      init.body = body;
    }
    const response = await this.sendRaw('POST', path, init);
    if (!response.ok) {
      const detail = await this.errorDetail(response);
      throw new Error(
        `HTTP 仓储请求失败：POST /blobs/raw → ${response.status}${detail ? ` ${detail}` : ''}`
      );
    }
    const data = (await response.json()) as { blob_id?: string };
    if (
      blob.blob_id.startsWith('blob:sha256:') &&
      data.blob_id &&
      data.blob_id !== blob.blob_id
    ) {
      throw new Error(
        `HTTP 仓储附件校验失败：服务端 blob_id ${data.blob_id} 与本地 ${blob.blob_id} 不一致。`
      );
    }
  }

  /**
   * Progress-aware raw upload (P0-3): same `/blobs/raw` channel `putBlob`
   * uses for large files, but it sends the whole `BlobRecord` so the
   * attachment exists server-side **before** submit (that is what makes
   * `POST /api/doc/parse` able to read it), and it reports byte progress.
   */
  async uploadBlobWithProgress(
    blob: BlobRecord,
    onProgress?: BlobUploadProgress
  ): Promise<'uploaded' | 'inline'> {
    await this.flushWrites();
    const pendingFile = getPendingBlobFile(blob.blob_id);
    const decoded = parseBlobDataUrl(blob.data_url);
    const body: Blob | null = pendingFile
      ? pendingFile
      : decoded
        ? new Blob([decoded.bytes as unknown as BlobPart])
        : null;
    if (!body) return 'inline';
    await this.putBlobRaw(blob, body, onProgress);
    clearPendingBlobFile(blob.blob_id);
    return 'uploaded';
  }

  async purgeBlob(blobId: string): Promise<void> {
    await this.write('POST', `/blobs/${encodeURIComponent(blobId)}/purge`);
  }

  // ---- raw entries / processing runs / relations ----

  async listRawEntries(): Promise<RawEntry[]> {
    return (await this.request<RawEntry[]>('GET', '/raw-entries')) ?? [];
  }

  async putRawEntry(entry: RawEntry): Promise<void> {
    await this.enqueueWrite('putRawEntry', entry);
  }

  async deleteRawEntry(rawId: string): Promise<void> {
    await this.enqueueWrite('deleteRawEntry', { raw_id: rawId });
  }

  async listProcessingRuns(rawId?: string): Promise<ProcessingRun[]> {
    const query = rawId ? `?raw_id=${encodeURIComponent(rawId)}` : '';
    return (await this.request<ProcessingRun[]>('GET', `/processing-runs${query}`)) ?? [];
  }

  async putProcessingRun(run: ProcessingRun): Promise<void> {
    await this.enqueueWrite('putProcessingRun', run);
  }

  async deleteProcessingRun(runId: string): Promise<void> {
    await this.enqueueWrite('deleteProcessingRun', { run_id: runId });
  }

  async listRelations(objectId?: string): Promise<ObjectRelation[]> {
    const query = objectId ? `?object_id=${encodeURIComponent(objectId)}` : '';
    return (await this.request<ObjectRelation[]>('GET', `/relations${query}`)) ?? [];
  }

  async putRelation(relation: ObjectRelation): Promise<void> {
    await this.enqueueWrite('putRelation', relation);
  }

  async deleteRelation(
    relation: Pick<ObjectRelation, 'src_id' | 'dst_id' | 'kind'>
  ): Promise<void> {
    const params = new URLSearchParams({
      src_id: relation.src_id,
      dst_id: relation.dst_id,
      kind: relation.kind,
    });
    await this.write('DELETE', `/relations?${params.toString()}`);
  }

  // ---- custom specs ----

  async listCustomSpecs(): Promise<SpecDefinition[]> {
    return (await this.request<SpecDefinition[]>('GET', '/custom-specs')) ?? [];
  }

  async putCustomSpec(spec: SpecDefinition): Promise<void> {
    await this.write('POST', '/custom-specs', spec);
  }

  async removeCustomSpec(specUrn: string): Promise<void> {
    await this.write('DELETE', `/custom-specs/${encodeURIComponent(specUrn)}`);
  }

  // ---- AI debug logs (ADR-009) ----

  async putAiDebugLog(log: AiDebugLog): Promise<void> {
    await this.write('POST', '/ai-debug-logs', log);
  }

  async listAiDebugLogs(): Promise<AiDebugLog[]> {
    return (await this.request<AiDebugLog[]>('GET', '/ai-debug-logs')) ?? [];
  }

  async deleteAiDebugLog(logId: string): Promise<void> {
    await this.write('DELETE', `/ai-debug-logs/${encodeURIComponent(logId)}`);
  }

  async clearAiDebugLogs(): Promise<void> {
    await this.write('DELETE', '/ai-debug-logs');
  }

  async updateAiDebugLogFeedback(
    logId: string,
    patch: { verdict?: 'ok' | 'wrong' | 'unsure'; note?: string }
  ): Promise<AiDebugLog | null> {
    return this.request<AiDebugLog | null>(
      'POST',
      `/ai-debug-logs/${encodeURIComponent(logId)}/feedback`,
      patch
    );
  }

  // ---- SearchIndex (server-maintained inverted index) ----

  async upsertDoc(doc: SearchDoc): Promise<void> {
    await this.enqueueWrite('upsertDoc', doc);
  }

  async removeDoc(objectId: string): Promise<void> {
    await this.write('DELETE', `/search-docs/${encodeURIComponent(objectId)}`);
  }

  async getDoc(objectId: string): Promise<SearchDoc | null> {
    return this.request<SearchDoc>(
      'GET',
      `/search-docs/${encodeURIComponent(objectId)}`,
      undefined,
      { allowNotFound: true }
    );
  }

  async rebuildAll(objects: ShiguangObject[]): Promise<number> {
    const result = await this.request<{ count: number }>('POST', '/search-docs/rebuild', {
      objects,
    });
    return result?.count ?? 0;
  }

  /**
   * 服务端权威派生状态全量重建（P0-9 / F-06）：**空请求体**，服务端用自己
   * 的 objects 重建 `search_docs` + 倒排 + `run_contributions`。不走 `rebuildAll`
   * 的 `{ objects }` 体，避开多端陈旧快照覆盖索引的风险（parity §4 R6）。
   */
  async rebuildDerivedState(): Promise<number> {
    const result = await this.request<{ count: number }>('POST', '/search-docs/rebuild', {});
    return result?.count ?? 0;
  }

  async query(
    term: string,
    options?: { specUrn?: string; includeHistory?: boolean }
  ): Promise<SearchResult[]> {
    const params = new URLSearchParams({ term });
    if (options?.specUrn) params.set('spec_urn', options.specUrn);
    if (options?.includeHistory) params.set('include_history', '1');
    // P0-9 / E5：重建期间 /query 返回 [] + `X-Repo-Rebuilding: 1`；读到这个头
    // 就点亮 App 级 banner（下一次成功查询自动熄灭），避免「重建中空结果」被
    // 误判成数据丢失。
    const results = await this.request<SearchResult[]>(
      'GET',
      `/query?${params.toString()}`,
      undefined,
      {
        onResponse: (response) => {
          this.setRebuilding(response.headers?.get('X-Repo-Rebuilding') === '1');
        },
      }
    );
    return results ?? [];
  }

  // ---- embeddings ----

  async getEmbedding(objectId: string): Promise<ObjectEmbedding | null> {
    return this.request<ObjectEmbedding>(
      'GET',
      `/embeddings/${encodeURIComponent(objectId)}`,
      undefined,
      { allowNotFound: true }
    );
  }

  async putEmbedding(record: ObjectEmbedding): Promise<void> {
    await this.write('POST', '/embeddings', record);
  }

  async listEmbeddings(): Promise<ObjectEmbedding[]> {
    return (await this.request<ObjectEmbedding[]>('GET', '/embeddings')) ?? [];
  }

  async deleteEmbedding(objectId: string): Promise<void> {
    await this.write('DELETE', `/embeddings/${encodeURIComponent(objectId)}`);
  }

  // ---- activity log ----

  async putActivityLog(log: ActivityLog): Promise<void> {
    await this.enqueueWrite('putActivityLog', log);
  }

  async listActivityLogs(): Promise<ActivityLog[]> {
    return (await this.request<ActivityLog[]>('GET', '/activity-logs')) ?? [];
  }

  // ---- due reminders (ADR-015; server is the authoritative reader) ----

  async listDueReminders(
    now: Date = new Date(),
    tzOffsetMinutes?: number
  ): Promise<{ reminders: DueReminder[]; seen: ReminderSeenMap }> {
    const params = new URLSearchParams({ now: now.toISOString() });
    if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
      params.set('tz_offset_minutes', String(Math.round(tzOffsetMinutes)));
    }
    const result = await this.request<{ reminders: DueReminder[]; seen: ReminderSeenMap }>(
      'GET',
      `/reminders/due?${params.toString()}`
    );
    return { reminders: result?.reminders ?? [], seen: result?.seen ?? {} };
  }

  async ackDueReminders(
    items: ReadonlyArray<ReminderAckInput>,
    now: Date = new Date(),
    tzOffsetMinutes?: number
  ): Promise<void> {
    if (!items || items.length === 0) return;
    await this.write('POST', '/reminders/ack', {
      items,
      now: now.toISOString(),
      ...(typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)
        ? { tz_offset_minutes: Math.round(tzOffsetMinutes) }
        : {}),
    });
  }

  // ---- export / import / reset ----

  async exportBundle(deviceId: string): Promise<ExportBundle> {
    const bundle = await this.request<ExportBundle>(
      'GET',
      `/export?device_id=${encodeURIComponent(deviceId)}`
    );
    if (!bundle) throw new Error('HTTP 仓储导出失败：空响应');
    for (const object of bundle.objects ?? []) this.rememberObject(object);
    return bundle;
  }

  async importBundle(
    bundle: ExportBundle
  ): Promise<{ objects: number; rawEntries: number; ops: number }> {
    const result = await this.request<{ objects: number; rawEntries: number; ops: number }>(
      'POST',
      '/import',
      { bundle }
    );
    return result ?? { objects: 0, rawEntries: 0, ops: 0 };
  }

  /**
   * Clears the server dataset and re-seeds the demo dataset, mirroring
   * `IndexedDBRepository.resetAll()` (clear + ensureSeeded).
   */
  async resetAll(): Promise<void> {
    // F-07 二次确认：服务端 /reset 要求 { confirm: "RESET" }。
    await this.write('POST', '/reset', { confirm: 'RESET' });
    await this.seedDemoDataset();
    await this.batch([
      { op: 'setMeta', args: { key: 'seeded_v1', value: true } },
      { op: 'setMeta', args: { key: 'seeded_notes_v2', value: true } },
    ]);
    await this.ensureSelfContact();
  }

  // ---- boot: seeding + one-shot IndexedDB migration ----

  /**
   * Boot entry (same contract as `IndexedDBRepository.ensureSeeded`):
   * 1. already seeded → optional v2 demo-note backfill, done;
   * 2. server empty + local IndexedDB has data → upload it once (idempotent,
   *    local copy untouched) and mark seeded;
   * 3. server empty + nothing local → seed the demo dataset;
   * 4. server non-empty but unseeded (e.g. imported manually) → just mark seeded.
   */
  /**
   * 自我联系人（「我」）幂等种子：没有 live 的 is_self 联系人时补建一条并记 meta。
   * 先于 seeded_v1 判断执行，升级后的既有数据集也能自动补上「我」。
   */
  private async ensureSelfContact(): Promise<void> {
    if (await this.getMeta<boolean>(SELF_CONTACT_SEEDED_META_KEY)) return;
    const objects = await this.listObjects({ includeDeleted: true });
    const plan = planSelfContactSeed({ objects, deviceId: 'http-repo' });
    if (plan.object) {
      await this.putObject(plan.object);
    }
    await this.setMeta(SELF_CONTACT_SEEDED_META_KEY, true);
  }

  async ensureSeeded(): Promise<void> {
    const seeded = await this.getMeta<boolean>('seeded_v1');
    if (seeded) {
      const notesSeeded = await this.getMeta<boolean>('seeded_notes_v2');
      if (!notesSeeded) {
        const existing = await this.listObjects({ includeDeleted: true });
        const hasDemo = existing.some((o) => o.object_id === 'obj_note_01');
        if (hasDemo) {
          const seed = createSeedDataset();
          const existingIds = new Set(existing.map((o) => o.object_id));
          const ops: RepoBatchOp[] = [];
          for (const blob of seed.blobs) {
            if (!(await this.getBlob(blob.blob_id))) ops.push({ op: 'putBlob', args: blob });
          }
          for (const o of seed.objects) {
            if (o.spec_urn === SPEC_URNS.NOTE && !existingIds.has(o.object_id)) {
              ops.push({ op: 'putObject', args: o });
            }
          }
          ops.push({ op: 'setMeta', args: { key: 'seeded_notes_v2', value: true } });
          await this.runBatchChecked(ops);
        } else {
          await this.setMeta('seeded_notes_v2', true);
        }
      }
      await this.ensureSelfContact();
      return;
    }

    const existing = await this.listObjects({ includeDeleted: true });
    const tailOps: RepoBatchOp[] = [
      { op: 'setMeta', args: { key: 'seeded_v1', value: true } },
      { op: 'setMeta', args: { key: 'seeded_notes_v2', value: true } },
    ];
    if (existing.length === 0) {
      const migrated = this.migrateEnabled ? await this.migrateFromLocalIndexedDb() : 0;
      if (migrated > 0) {
        tailOps.push(
          { op: 'setMeta', args: { key: 'migrated_from_indexeddb_at', value: new Date().toISOString() } },
          { op: 'setMeta', args: { key: 'migrated_from_indexeddb_objects', value: migrated } }
        );
        await this.runBatchChecked(tailOps);
      } else if (this.seedOnEmpty) {
        await this.seedDemoDataset(tailOps);
      } else {
        await this.runBatchChecked(tailOps);
      }
      await this.ensureSelfContact();
      return;
    }
    await this.runBatchChecked(tailOps);
    await this.ensureSelfContact();
  }

  private async runBatchChecked(ops: RepoBatchOp[]): Promise<void> {
    if (ops.length === 0) return;
    const results = await this.batch(ops);
    const failed = results.find((result) => !result.ok);
    if (failed) {
      throw new Error(
        `HTTP 仓储批量写入失败：op_index=${failed.op_index ?? '?'}${failed.error ? ` ${failed.error}` : ''}`
      );
    }
  }

  /** Demo dataset identical to what `IndexedDBRepository.ensureSeeded()` writes. */
  private async seedDemoDataset(extraOps: RepoBatchOp[] = []): Promise<void> {
    const seed = createSeedDataset();
    const ops: RepoBatchOp[] = [
      ...seed.blobs.map((b) => ({ op: 'putBlob' as const, args: b })),
      ...seed.rawEntries.map((r) => ({ op: 'putRawEntry' as const, args: r })),
      ...seed.processingRuns.map((run) => ({ op: 'putProcessingRun' as const, args: run })),
      ...seed.objects.map((o) => ({ op: 'putObject' as const, args: o })),
      ...seed.relations.map((rel) => ({ op: 'putRelation' as const, args: rel })),
      ...seed.syncOps.map((op) => ({ op: 'appendOp' as const, args: op })),
      ...seed.searchDocs.map((doc) => ({ op: 'upsertDoc' as const, args: doc })),
      ...extraOps,
    ];
    await this.runBatchChecked(ops);
  }

  /**
   * One-shot upload of the browser's IndexedDB dataset to an empty server.
   * Returns the number of objects migrated (0 when there is nothing local or
   * IndexedDB is unavailable, e.g. private mode). Never deletes local data.
   */
  private async migrateFromLocalIndexedDb(): Promise<number> {
    if (typeof indexedDB === 'undefined') return 0;
    try {
      // Dynamic import: keeps the IndexedDB repository (and its mock-able
      // global) out of the HTTP hot path and out of non-browser bundles.
      const { IndexedDBRepository } = await import('./indexeddb-repo');
      const local = new IndexedDBRepository();
      const objects = await local.listObjects({ includeDeleted: true });
      if (objects.length === 0) return 0;
      const bundle = await local.exportBundle('dev_indexeddb_migration');
      const result = await this.importBundle(bundle);
      console.info(
        `[repo] 已从浏览器 IndexedDB 迁移 ${result.objects} 个对象到服务端（本地 IndexedDB 数据保留）`
      );
      return result.objects;
    } catch (err) {
      console.warn('[repo] 从浏览器 IndexedDB 迁移失败，跳过迁移：', err);
      return 0;
    }
  }
}
