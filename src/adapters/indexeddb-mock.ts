/**
 * Minimal IndexedDB shim for node-side unit tests of IndexedDBRepository
 * (zero new dependencies; the app itself always runs against the real
 * browser IndexedDB).
 *
 * Supports exactly the operations the repository uses:
 * - open() with version upgrade + onupgradeneeded (databases persist per
 *   factory instance, so a test can simulate an old v1 database);
 * - transactions over one or more stores (readonly/readwrite not enforced);
 * - get / getAll / put / delete / clear / createObjectStore /
 *   objectStoreNames.contains.
 *
 * Requests resolve on the microtask queue like real IDB events, so the
 * repository's await-chained transaction code runs unchanged. Transaction
 * completion fires when no request is pending; unlike real IDB the mock does
 * not enforce commit boundaries (late writes on a settled transaction are
 * still applied), which keeps the await-chaining pattern testable.
 */

export type MockOperation = 'get' | 'getAll' | 'put' | 'delete' | 'clear';

export interface MockIDBOptions {
  /** Synchronous observation hook for operation counting in tests. */
  onOperation?: (op: MockOperation, storeName: string) => void;
}

class MockRequest {
  result: unknown = undefined;
  error: Error | null = null;
  readyState = 'pending';
  onsuccess: ((event?: unknown) => void) | null = null;
  onerror: ((event?: unknown) => void) | null = null;
  onupgradeneeded: ((event?: unknown) => void) | null = null;
  source: unknown = null;
  transaction: unknown = null;
}

interface MockStoreData {
  keyPath: string;
  rows: Map<string, unknown>;
}

class MockTransaction {
  error: Error | null = null;
  oncomplete: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  private pending = 0;
  private finished = false;
  private readonly facades = new Map<string, MockObjectStoreFacade>();

  constructor(
    private readonly db: MockDatabase,
    private readonly options: MockIDBOptions
  ) {}

  objectStore(name: string): MockObjectStoreFacade {
    let facade = this.facades.get(name);
    if (!facade) {
      facade = new MockObjectStoreFacade(this, this.db, name, this.options);
      this.facades.set(name, facade);
    }
    return facade;
  }

  track(): void {
    this.pending += 1;
  }

  /** Fires the request callback, then schedules a completion check AFTER it.
   * The check runs on a MACROTASK (like real IDB): transactions only commit
   * when control returns to the event loop, so microtask-chained requests
   * (the repository's await pattern) keep the transaction alive. */
  schedule(
    request: MockRequest,
    kind: 'success' | 'error',
    value: unknown,
    error: Error | null
  ): void {
    queueMicrotask(() => {
      this.pending -= 1;
      if (kind === 'success') {
        request.readyState = 'done';
        request.result = value;
        request.onsuccess?.({ target: request });
      } else {
        request.readyState = 'done';
        request.error = error;
        request.onerror?.({ target: request });
      }
      setTimeout(() => {
        if (this.pending === 0 && !this.finished) {
          this.finished = true;
          this.oncomplete?.();
        }
      }, 0);
    });
  }

  abortWithError(error: Error): void {
    if (this.finished) return;
    this.finished = true;
    this.error = error;
    this.onabort?.();
  }
}

class MockObjectStoreFacade {
  constructor(
    private readonly tx: MockTransaction,
    private readonly db: MockDatabase,
    private readonly name: string,
    private readonly options: MockIDBOptions
  ) {}

  private store(): MockStoreData {
    const store = this.db.stores.get(this.name);
    if (!store) {
      throw new Error(`NotFoundError: no such object store '${this.name}'`);
    }
    return store;
  }

  private emit(op: MockOperation): void {
    this.options.onOperation?.(op, this.name);
  }

  private run(op: MockOperation, fn: () => unknown): MockRequest {
    this.emit(op);
    const request = new MockRequest();
    this.tx.track();
    let value: unknown;
    let error: Error | null = null;
    try {
      value = fn();
    } catch (err) {
      error = err instanceof Error ? err : new Error(String(err));
    }
    this.tx.schedule(request, error ? 'error' : 'success', value, error);
    return request;
  }

  get(key: string): MockRequest {
    return this.run('get', () => this.store().rows.get(key));
  }

  getAll(): MockRequest {
    return this.run('getAll', () => Array.from(this.store().rows.values()));
  }

  put(value: Record<string, unknown>): MockRequest {
    return this.run('put', () => {
      const store = this.store();
      const key = value[store.keyPath];
      if (key === undefined || key === null) {
        throw new Error(`DataError: keyPath '${store.keyPath}' missing on put into ${this.name}`);
      }
      store.rows.set(String(key), value);
      return value;
    });
  }

  delete(key: string): MockRequest {
    return this.run('delete', () => {
      this.store().rows.delete(key);
      return undefined;
    });
  }

  clear(): MockRequest {
    return this.run('clear', () => {
      this.store().rows.clear();
      return undefined;
    });
  }
}

class MockDatabase {
  version: number;
  readonly stores = new Map<string, MockStoreData>();

  constructor(
    version: number,
    private readonly options: MockIDBOptions
  ) {
    this.version = version;
  }

  get objectStoreNames(): { contains: (name: string) => boolean } {
    return {
      contains: (name: string) => this.stores.has(name),
    };
  }

  createObjectStore(name: string, options?: { keyPath?: string }): void {
    if (this.stores.has(name)) {
      throw new Error(`ConstraintError: object store '${name}' already exists`);
    }
    this.stores.set(name, { keyPath: options?.keyPath ?? '', rows: new Map() });
  }

  transaction(names: string | string[], _mode?: string): MockTransaction {
    const list = Array.isArray(names) ? names : [names];
    for (const name of list) {
      if (!this.stores.has(name)) {
        const tx = new MockTransaction(this, this.options);
        tx.abortWithError(new Error(`NotFoundError: no such object store '${name}'`));
        return tx;
      }
    }
    return new MockTransaction(this, this.options);
  }
}

class MockFactory {
  readonly databases = new Map<string, MockDatabase>();

  constructor(private readonly options: MockIDBOptions) {}

  open(name: string, version = 1): MockRequest {
    const request = new MockRequest();
    let db = this.databases.get(name);
    const needsUpgrade = !db || version > db.version;
    if (!db) {
      db = new MockDatabase(version, this.options);
      this.databases.set(name, db);
    } else if (version > db.version) {
      db.version = version;
    }
    request.result = db;
    queueMicrotask(() => {
      if (needsUpgrade) {
        request.onupgradeneeded?.({ target: request });
      }
      queueMicrotask(() => {
        request.onsuccess?.({ target: request });
      });
    });
    return request;
  }

  /** Test-only escape hatch to inspect stored rows. */
  rows(dbName: string, store: string): Map<string, unknown> | undefined {
    return this.databases.get(dbName)?.stores.get(store)?.rows;
  }
}

export interface IndexedDBMock {
  factory: IDBFactory;
  /** Test-only: direct row access, e.g. rows('inverted_index'). */
  rows: (store: string) => Map<string, unknown> | undefined;
}

export const MOCK_DB_NAME = 'shiguang_local_hub';

export function createIndexedDBMock(options: MockIDBOptions = {}): IndexedDBMock {
  const factory = new MockFactory(options);
  return {
    factory: factory as unknown as IDBFactory,
    rows: (store: string) => factory.rows(MOCK_DB_NAME, store),
  };
}

/** Installs a fresh mock as the global `indexedDB` used by the repository. */
export function installIndexedDBMock(options: MockIDBOptions = {}): IndexedDBMock {
  const mock = createIndexedDBMock(options);
  (globalThis as { indexedDB?: unknown }).indexedDB = mock.factory;
  return mock;
}
