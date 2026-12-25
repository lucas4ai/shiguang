import type {
  ActivityLog,
  ObjectEmbedding,
  ShiguangRepository,
} from '@shiguang/core';
import { IndexedDBRepository } from './indexeddb-repo';
import { HttpRepository } from './http-repo';

// Re-exported so `App.tsx` can keep importing the defaults from the adapter
// entry point regardless of which repository implementation is active.
export {
  DEFAULT_AI_SETTINGS,
  DEFAULT_EMBEDDING_SETTINGS,
  DEFAULT_SYNC_SETTINGS,
  mergeAISettings,
  mergeEmbeddingSettings,
} from './indexeddb-repo';

/**
 * The concrete repository surface used by `App.tsx` / `semanticRetriever.ts`:
 * the shared `ShiguangRepository` contract plus the extra stores that the
 * IndexedDB implementation exposed as public methods (meta, embeddings,
 * activity log, boot seeding).
 */
export interface AppRepository extends ShiguangRepository {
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
