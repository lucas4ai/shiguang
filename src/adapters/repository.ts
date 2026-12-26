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
  putActivityLog(log: ActivityLog): Promise<void>;
  listActivityLogs(): Promise<ActivityLog[]>;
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

export const repository: AppRepository = createRepository();
