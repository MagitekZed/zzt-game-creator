/**
 * Test helpers for WP8 persistence (not used by app code).
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryKv } from './kv'
import type { StorageLike } from './session'
import { createChannelHub } from './tabLock'
import type { ChannelFactory } from './tabLock'
import { startPersistence } from './runtime'
import type { PersistenceDeps, PersistenceRuntime } from './runtime'
import type { AppStore } from '../store'

/** In-memory localStorage. */
export function memoryStorage(): StorageLike & { readonly data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size
    },
  }
}

/** The bundled example game (public/samples/INKWELL.ZZT, written by src/examples/inkwell). */
export function exampleBytes(): Uint8Array {
  return new Uint8Array(readFileSync(resolve(process.cwd(), 'public/samples/INKWELL.ZZT')))
}

/** The DEMO.ZZT fixture bytes. */
export function demoBytes(): Uint8Array {
  // Relative to the project root (vitest's cwd), so it works in node and jsdom environments alike.
  return new Uint8Array(readFileSync(resolve(process.cwd(), 'src/core/__fixtures__/DEMO.ZZT')))
}

export interface TestPersistence {
  readonly runtime: PersistenceRuntime
  readonly kv: MemoryKv
  readonly storage: ReturnType<typeof memoryStorage>
  readonly hub: ChannelFactory
}

/** Starts persistence on `store` with memory storage, no window events and no Home switch. */
export function startTestPersistence(store: AppStore, deps: Partial<PersistenceDeps> & { hub?: ChannelFactory; kv?: MemoryKv } = {}): TestPersistence {
  const kv = deps.kv ?? new MemoryKv()
  const storage = (deps.storage as ReturnType<typeof memoryStorage> | undefined) ?? memoryStorage()
  const hub = deps.hub ?? createChannelHub()
  const runtime = startPersistence(store, {
    showHomeOnStart: false,
    events: null,
    fetchSample: async (id) => (id === 'example' ? exampleBytes() : demoBytes()),
    ...deps,
    kv,
    storage,
    channel: hub,
  })
  return { runtime, kv, storage, hub }
}

/** Lets queued promise callbacks run. */
export async function settle(times = 5): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise<void>((r) => setTimeout(r, 0))
}
