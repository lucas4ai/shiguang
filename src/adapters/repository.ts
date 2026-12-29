import type {
  ActivityLog,
  BlobRecord,
  ObjectEmbedding,
  ShiguangRepository,
} from '@shiguang/core';
import { IndexedDBRepository } from './indexeddb-repo';
import { HttpRepository, type BlobUploadProgress } from './http-repo';

// Re-exported so `App.tsx` can keep importing the defaults from the adapter
// entry point regardless of which repository implementation is active.
export {
  DEFAULT_AI_SETTINGS,
  DEFAULT_EMBEDDING_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  mergeAISettings,
  mergeEmbeddingSettings,
} from './indexeddb-repo';

export type { BlobUploadProgress } from './http-repo';

/**
 * 本地存储与健康（P0-9）：`GET /api/repo/health` 的一行状态（F-06 派生状态自愈 +
 * BlobStore 选择）。服务端是权威读者，前端只展示、绝不本地推断：
 * - `derived_consistent` —— 派生状态（`search_docs` / `inverted_index` /
 *   `doc_tokens` / `run_contributions`）与 objects 是否一致；
 * - `last_drift_repair_at` / `drift_repaired_count` —— 启动自愈的次数与最近时间；
 * - `rebuilding` —— 服务端正在后台重建派生索引（期间 `/query` 返回 `[]` 并带
 *   `X-Repo-Rebuilding: 1`）；
 * - `blob_store` —— BlobStore 描述（`local` 或 `s3 (endpoint=…, bucket=…, prefix=…)`）。
 */
export interface RepoHealth {
  ok: boolean;
  /** 服务端数据目录（`SHIGUANG_DATA_DIR`）；IndexedDB 逃生阀不返回。 */
  data_dir?: string;
  collections?: Record<string, number>;
  derived_consistent?: boolean;
  last_drift_repair_at?: string | null;
  drift_repaired_count?: number;
  rebuilding?: boolean;
  blob_store?: string;
}

/**
 * The concrete repository surface used by `App.tsx` / `semanticRetriever.ts`:
 * the shared `ShiguangRepository` contract plus the extra stores that the
 * IndexedDB implementation exposed as public methods (meta, embeddings,
 * activity log, boot seeding).
 */
export interface AppRepository extends ShiguangRepository {
  /**
   * Progress-aware raw upload (P0-3). Sends the whole `BlobRecord` the browser
   * just built (attachments are only persisted on submit, so the record does
   * not exist server-side yet). Resolves `'inline'` when the repository has no
   * raw upload channel (IndexedDB escape hatch / small base64 record) — callers
   * then treat the attachment as `uploaded` immediately, because the submit
   * path persists it anyway.
   */
  uploadBlobWithProgress: (
    blob: BlobRecord,
    onProgress?: BlobUploadProgress
  ) => Promise<'uploaded' | 'inline'>;
  ensureSeeded(): Promise<void>;
  getMeta<T>(key: string): Promise<T | null>;
  setMeta<T>(key: string, value: T): Promise<void>;
  getEmbedding(objectId: string): Promise<ObjectEmbedding | null>;
  putEmbedding(record: ObjectEmbedding): Promise<void>;
  listEmbeddings(): Promise<ObjectEmbedding[]>;
  /** Drops one cached vector (semantic index cleanup on delete / policy change). */
  deleteEmbedding(objectId: string): Promise<void>;
  putActivityLog(log: ActivityLog): Promise<void>;
  listActivityLogs(): Promise<ActivityLog[]>;
  /**
   * 本地存储与健康（P0-9）：服务端权威健康快照。
   * `IndexedDBRepository` 降级为 `{ ok: true }`（浏览器本地库没有派生自愈与
   * BlobStore 概念）；`HttpRepository` 读 `GET /api/repo/health`。
   */
  health?(): Promise<RepoHealth>;
  /**
   * 服务端权威派生状态全量重建（P0-9 / F-06）：空请求体，由服务端用自己
   * objects 重建；**不传客户端 objects**（避免陈旧快照覆盖索引，见 parity §4 R6）。
   */
  rebuildDerivedState?(): Promise<number>;
  /**
   * 订阅「服务端索引重建中」状态（仅 `HttpRepository` 有；读
   * `X-Repo-Rebuilding: 1` 与 health 的 `rebuilding`），返回取消订阅函数。
   */
  subscribeRebuilding?(listener: (rebuilding: boolean) => void): () => void;
}

/**
 * Repository selection (ADR-008):
 * - default → `HttpRepository` (the server at the same origin owns the data,
 *   so every browser/tab/device visiting this service shares one dataset);
 * - `VITE_USE_HTTP_REPO=0` (or `false` / `indexeddb`) → legacy browser-local
 *   `IndexedDBRepository`, kept as an escape hatch and as the migration source
 *   that `HttpRepository.ensureSeeded()` uploads on first connect.
 */
export function createRepository(): AppRepository {
  const flag = String(import.meta.env?.VITE_USE_HTTP_REPO ?? '')
    .trim()
    .toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'indexeddb') {
    return new IndexedDBRepository();
  }
  return new HttpRepository();
}

/** True when the app talks to the server repository (hybrid search available). */
export function usesHttpRepository(): boolean {
  const flag = String(import.meta.env?.VITE_USE_HTTP_REPO ?? '')
    .trim()
    .toLowerCase();
  return !(flag === '0' || flag === 'false' || flag === 'indexeddb');
}

export const repository: AppRepository = createRepository();
