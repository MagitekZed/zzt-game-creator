/**
 * A tiny promise-based key-value layer over IndexedDB (no dependencies),
 * plus an in-memory implementation with the same contract for tests and for
 * browsers where IndexedDB is unavailable (private modes, file:// pages).
 *
 * Keys are strings with out-of-line storage; `getAll`/`keys` accept a key
 * prefix (IDBKeyRange.bound(prefix, prefix + '￿')). Values must be
 * structured-cloneable (Worlds, Uint8Arrays, FileSystemFileHandles are).
 */

export const STORE_NAMES = ['summaries', 'worlds', 'metas', 'snapshots', 'snapshotWorlds', 'handles'] as const
export type StoreName = (typeof STORE_NAMES)[number]

export type KvOp =
  | { readonly type: 'put'; readonly store: StoreName; readonly key: string; readonly value: unknown }
  | { readonly type: 'delete'; readonly store: StoreName; readonly key: string }

export interface KvStore {
  /** 'indexeddb' persists across sessions; 'memory' is lost on reload. */
  readonly kind: 'indexeddb' | 'memory'
  get<T>(store: StoreName, key: string): Promise<T | undefined>
  put(store: StoreName, key: string, value: unknown): Promise<void>
  delete(store: StoreName, key: string): Promise<void>
  getAll<T>(store: StoreName, prefix?: string): Promise<T[]>
  keys(store: StoreName, prefix?: string): Promise<string[]>
  /** Several writes in one transaction (all or nothing). */
  batch(ops: readonly KvOp[]): Promise<void>
  close(): void
}

/** True for "storage is full" failures (QuotaExceededError, also when it aborted a transaction). */
export function isQuotaError(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false
  const name = (e as { name?: unknown }).name
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
}

// ---------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------

export const DB_NAME = 'zzt-game-creator'
export const DB_VERSION = 1

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'))
  })
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new DOMException('IndexedDB transaction aborted', 'AbortError'))
  })
}

function prefixRange(prefix: string | undefined): IDBKeyRange | undefined {
  if (prefix === undefined || prefix === '') return undefined
  return IDBKeyRange.bound(prefix, `${prefix}￿`)
}

class IdbKv implements KvStore {
  readonly kind = 'indexeddb' as const
  private readonly db: IDBDatabase

  constructor(db: IDBDatabase) {
    this.db = db
  }

  async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    const tx = this.db.transaction(store, 'readonly')
    const value = await request(tx.objectStore(store).get(key))
    return value as T | undefined
  }

  async put(store: StoreName, key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction(store, 'readwrite')
    tx.objectStore(store).put(value, key)
    await done(tx)
  }

  async delete(store: StoreName, key: string): Promise<void> {
    const tx = this.db.transaction(store, 'readwrite')
    tx.objectStore(store).delete(key)
    await done(tx)
  }

  async getAll<T>(store: StoreName, prefix?: string): Promise<T[]> {
    const tx = this.db.transaction(store, 'readonly')
    const values = await request(tx.objectStore(store).getAll(prefixRange(prefix)))
    return values as T[]
  }

  async keys(store: StoreName, prefix?: string): Promise<string[]> {
    const tx = this.db.transaction(store, 'readonly')
    const keys = await request(tx.objectStore(store).getAllKeys(prefixRange(prefix)))
    return keys.map(String)
  }

  async batch(ops: readonly KvOp[]): Promise<void> {
    if (ops.length === 0) return
    const stores = [...new Set(ops.map((o) => o.store))]
    const tx = this.db.transaction(stores, 'readwrite')
    for (const op of ops) {
      const s = tx.objectStore(op.store)
      if (op.type === 'put') s.put(op.value, op.key)
      else s.delete(op.key)
    }
    await done(tx)
  }

  close(): void {
    this.db.close()
  }
}

/** Opens (and creates/upgrades) the app database. Rejects when IndexedDB is unavailable. */
export function openIndexedDb(name: string = DB_NAME, factory: IDBFactory | undefined = globalThis.indexedDB): Promise<KvStore> {
  if (!factory) return Promise.reject(new Error('IndexedDB is not available in this browser'))
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest
    try {
      req = factory.open(name, DB_VERSION)
    } catch (e) {
      reject(e)
      return
    }
    req.onupgradeneeded = () => {
      const db = req.result
      for (const s of STORE_NAMES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s)
    }
    req.onsuccess = () => {
      const db = req.result
      // Another tab upgrading the schema: let it, this connection goes away.
      db.onversionchange = () => db.close()
      resolve(new IdbKv(db))
    }
    req.onerror = () => reject(req.error ?? new Error('Could not open IndexedDB'))
    req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'))
  })
}

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------

/** In-memory KvStore (tests, and the fallback when IndexedDB cannot be opened). */
export class MemoryKv implements KvStore {
  readonly kind = 'memory' as const
  private readonly data = new Map<StoreName, Map<string, unknown>>()
  /** Tests: make every write fail with this error (e.g. a QuotaExceededError). */
  failWritesWith: Error | null = null

  private map(store: StoreName): Map<string, unknown> {
    let m = this.data.get(store)
    if (!m) {
      m = new Map()
      this.data.set(store, m)
    }
    return m
  }

  private sortedKeys(store: StoreName, prefix?: string): string[] {
    return [...this.map(store).keys()].filter((k) => prefix === undefined || k.startsWith(prefix)).sort()
  }

  get<T>(store: StoreName, key: string): Promise<T | undefined> {
    return Promise.resolve(this.map(store).get(key) as T | undefined)
  }

  put(store: StoreName, key: string, value: unknown): Promise<void> {
    return this.batch([{ type: 'put', store, key, value }])
  }

  delete(store: StoreName, key: string): Promise<void> {
    return this.batch([{ type: 'delete', store, key }])
  }

  getAll<T>(store: StoreName, prefix?: string): Promise<T[]> {
    const m = this.map(store)
    return Promise.resolve(this.sortedKeys(store, prefix).map((k) => m.get(k) as T))
  }

  keys(store: StoreName, prefix?: string): Promise<string[]> {
    return Promise.resolve(this.sortedKeys(store, prefix))
  }

  batch(ops: readonly KvOp[]): Promise<void> {
    if (this.failWritesWith) return Promise.reject(this.failWritesWith)
    for (const op of ops) {
      if (op.type === 'put') this.map(op.store).set(op.key, op.value)
      else this.map(op.store).delete(op.key)
    }
    return Promise.resolve()
  }

  close(): void {}
}
