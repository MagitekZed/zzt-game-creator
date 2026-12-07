/**
 * The persistence runtime (WP8): opens browser storage, runs the autosave,
 * the multi-tab lock and the crash-detection heartbeat, and wires them to
 * the store. Started once by `OpenController` (or HomeScreen) on mount;
 * idempotent. The files slice reaches it through `getPersistence()` and
 * degrades gracefully (no storage) when it has not been started, e.g. in
 * store-only tests.
 */

import type { AppStore, RootState } from '../store'
import { isQuotaError, MemoryKv, openIndexedDb } from './kv'
import type { KvStore } from './kv'
import { WorldRepository } from './repository'
import { AutosaveService, isUnsaved, savedSyncPatch } from './autosave'
import type { AutosaveOptions } from './autosave'
import { PROBE_TIMEOUT_MS, TabLock, defaultChannelFactory } from './tabLock'
import type { ChannelFactory, LockState } from './tabLock'
import { SessionTracker, collectSessions, defaultSessionStorage, forgetSession, readLastWorld } from './session'
import type { StorageLike } from './session'
import { supportsFileSystemAccess } from './fileAccess'

export interface PersistenceDeps {
  /** Storage backend (default: IndexedDB, falling back to memory). */
  readonly kv?: KvStore | (() => Promise<KvStore>)
  readonly channel?: ChannelFactory
  /** Heartbeat storage (default localStorage); null disables crash detection. */
  readonly storage?: StorageLike | null
  readonly tabId?: string
  readonly now?: () => number
  /** Event target for pagehide / visibilitychange / beforeunload (default window); null = none. */
  readonly events?: EventTarget | null
  readonly autosave?: AutosaveOptions
  /** Loads a bundled sample world (default: fetch BASE_URL + samples/<file>, see SAMPLE_FILES). */
  readonly fetchSample?: (id?: SampleId) => Promise<Uint8Array>
  /** Show Home on start when nothing has been edited yet (default true). */
  readonly showHomeOnStart?: boolean
  /** How long crash recovery waits for a live tab to say it still has a world open (default PROBE_TIMEOUT_MS). */
  readonly probeMs?: number
}

export interface PersistenceRuntime {
  readonly store: AppStore
  readonly tabId: string
  /** Resolves when storage is open and the Home data (recent worlds, recovery) is loaded. */
  readonly ready: Promise<void>
  readonly autosave: AutosaveService
  readonly lock: TabLock
  readonly session: SessionTracker | null
  readonly now: () => number
  /** Liveness probe timeout for `lock.probe` (crash recovery, Discard). */
  readonly probeMs: number
  repo(): Promise<WorldRepository | null>
  fetchSample(id?: SampleId): Promise<Uint8Array>
  /** The next doc.loadWorld comes from the files slice (not a foreign load). */
  expectLoad(): void
  /** The document in the store is stored under `key`: start autosaving it, claim the tab lock. */
  attach(key: string): void
  /** Leave the current world (Home): flush and stop writing it, release the lock. */
  detach(): Promise<void>
  stop(): void
}

let current: PersistenceRuntime | null = null

export function getPersistence(): PersistenceRuntime | null {
  return current
}

function randomId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

/** A new storage key for a world. */
export function newWorldKey(): string {
  return `w-${randomId()}`
}

async function defaultKv(): Promise<KvStore> {
  try {
    return await openIndexedDb()
  } catch {
    return new MemoryKv()
  }
}

/**
 * The worlds bundled in public/samples: ZZT's own demo world, and the example
 * game built with this editor (src/examples/inkwell writes INKWELL.ZZT).
 */
export const SAMPLE_FILES = Object.freeze({ demo: 'DEMO.ZZT', example: 'INKWELL.ZZT' })
export type SampleId = keyof typeof SAMPLE_FILES

/** Loads a bundled sample world (public/samples/<file> under the site's base path). */
export async function defaultFetchSample(id: SampleId = 'demo'): Promise<Uint8Array> {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/'
  const res = await fetch(`${base}samples/${SAMPLE_FILES[id]}`)
  if (!res.ok) throw new Error(`The sample world could not be loaded (HTTP ${res.status}).`)
  return new Uint8Array(await res.arrayBuffer())
}

function setFiles(store: AppStore, patch: Partial<RootState['files']> | ((f: RootState['files']) => Partial<RootState['files']>)): void {
  store.setState((s) => ({ files: { ...s.files, ...(typeof patch === 'function' ? patch(s.files) : patch) } }))
}

/** Starts persistence for `store` (idempotent; a second call with another store replaces the first). */
export function startPersistence(store: AppStore, deps: PersistenceDeps = {}): PersistenceRuntime {
  if (current && current.store === store) return current
  current?.stop()

  const now = deps.now ?? Date.now
  const tabId = deps.tabId ?? randomId()
  const storage = deps.storage === undefined ? defaultSessionStorage() : deps.storage
  const events = deps.events === undefined ? (typeof window !== 'undefined' ? window : null) : deps.events

  // Home first, unless the user is already editing (no flash of the editor).
  if (deps.showHomeOnStart !== false) {
    const s = store.getState()
    if (s.view.screen === 'editor' && s.history.past.length === 0 && s.files.currentKey === null) s.view.setScreen('home')
  }

  let kvPromise: Promise<KvStore> | null = null
  const kv = (): Promise<KvStore> => {
    if (!kvPromise) {
      const k = deps.kv
      kvPromise = k === undefined ? defaultKv() : typeof k === 'function' ? k() : Promise.resolve(k)
    }
    return kvPromise
  }
  let repoPromise: Promise<WorldRepository | null> | null = null
  const repo = (): Promise<WorldRepository | null> => {
    if (!repoPromise) {
      repoPromise = kv().then(
        (k) => new WorldRepository(k, { snapshotsKept: () => store.getState().prefs.snapshotsKept }),
        () => null,
      )
    }
    return repoPromise
  }

  const autosave = new AutosaveService(store, repo, { ...deps.autosave, now })
  let expectingLoad = false
  let detachedWorldId: string | null = null
  let detachedKey: string | null = null

  const onLock = (key: string, state: LockState): void => {
    if (store.getState().files.currentKey !== key) return
    setFiles(store, (f) => ({
      lock: state,
      notices:
        state === 'readonly'
          ? [...f.notices.filter((n) => n.kind !== 'readonly'), { id: 'readonly', kind: 'readonly', tone: 'warning', message: '', action: 'takeLock' }]
          : f.notices.filter((n) => n.kind !== 'readonly'),
    }))
    if (state === 'owner') autosave.attach(key, null)
  }

  const lock = new TabLock({
    tabId,
    channel: deps.channel ?? defaultChannelFactory,
    onChange: onLock,
    beforeYield: () => autosave.flush(),
    now,
  })
  const session = storage ? new SessionTracker(storage, tabId, now) : null

  const unsubs: (() => void)[] = []

  unsubs.push(
    autosave.subscribe((e) => {
      if (e.type === 'written') {
        setFiles(store, (f) => ({
          recent: [e.summary, ...f.recent.filter((r) => r.id !== e.summary.id)].sort((a, b) => b.editedAt - a.editedAt),
          notices: f.notices.filter((n) => n.kind !== 'storageFull'),
        }))
      } else if (e.quota) {
        setFiles(store, (f) =>
          f.notices.some((n) => n.kind === 'storageFull')
            ? {}
            : { notices: [...f.notices, { id: 'storageFull', kind: 'storageFull', tone: 'block', message: '', action: 'save' }] },
        )
      }
    }),
  )

  const runtime: PersistenceRuntime = {
    store,
    tabId,
    ready: Promise.resolve(),
    autosave,
    lock,
    session,
    now,
    probeMs: deps.probeMs ?? PROBE_TIMEOUT_MS,
    repo,
    fetchSample: deps.fetchSample ?? defaultFetchSample,
    expectLoad() {
      expectingLoad = true
    },
    attach(key) {
      detachedKey = null
      detachedWorldId = null
      if (store.getState().files.unstoredKey !== null) setFiles(store, { unstoredKey: null })
      autosave.attach(key, null)
      lock.claim(key)
      session?.setWorld(key)
    },
    async detach() {
      const s = store.getState()
      const key = s.files.currentKey
      await autosave.flush()
      // The last write failed (e.g. storage full): the latest changes exist only in this tab's memory (ba-1).
      // (A read-only tab never stores anything: the other tab has the latest copy.)
      const after = store.getState()
      const unstored = key !== null && s.files.lock === 'owner' && after.files.autosave.state === 'error' && after.doc.worldId === s.doc.worldId
      autosave.detach()
      if (key) {
        detachedKey = key
        detachedWorldId = s.doc.worldId
      }
      lock.claim(null)
      session?.setWorld(null)
      setFiles(store, (f) => ({
        currentKey: null,
        // The world just left is the one to continue.
        lastKey: key ?? f.lastKey,
        unstoredKey: unstored ? key : null,
        notices: f.notices.filter((n) => n.kind === 'storageFull' || n.kind === 'storageMemory'),
      }))
    },
    stop() {
      for (const u of unsubs) u()
      autosave.stop()
      lock.close()
      session?.stop()
      if (current === runtime) current = null
    },
  }
  current = runtime

  // Foreign loads (bootstrap, other packages calling doc.loadWorld): the document is not stored yet.
  unsubs.push(
    store.subscribe(
      (s) => s.doc.worldId,
      () => {
        if (expectingLoad) {
          expectingLoad = false
          return
        }
        if (store.getState().files.currentKey !== null) {
          void autosave.flush()
          autosave.detach()
          lock.claim(null)
          setFiles(store, { currentKey: null, handle: null, handleState: 'none', snapshots: [] })
        }
        detachedKey = null
        detachedWorldId = null
        // The document whose changes were only in memory is gone.
        if (store.getState().files.unstoredKey !== null) setFiles(store, { unstoredKey: null })
      },
    ),
  )

  // Leaving for Home by any route (app mark, app.home) detaches; coming back to the same document re-attaches.
  unsubs.push(
    store.subscribe(
      (s) => s.view.screen,
      (screen) => {
        const s = store.getState()
        if (screen === 'home' && s.files.currentKey !== null) {
          void runtime.detach().then(() => s.files.refreshRecent())
        } else if (screen === 'editor' && s.files.currentKey === null && detachedKey !== null && s.doc.worldId === detachedWorldId) {
          const key = detachedKey
          const unstored = s.files.unstoredKey === key
          setFiles(store, { currentKey: key })
          runtime.attach(key)
          // Changes the last autosave couldn't store (storage full): try again now (ba-1).
          if (unstored) void autosave.writeNow()
        }
      },
    ),
  )

  // Saved state follows the undo position (st-2): back on the very World the file holds = saved again.
  unsubs.push(
    store.subscribe(
      (s) => s.doc.rev,
      () => {
        const patch = savedSyncPatch(store.getState())
        if (patch) setFiles(store, patch)
      },
    ),
  )

  // An unstored document that gets edited in the editor becomes a stored world (lazy adopt).
  unsubs.push(
    store.subscribe(
      (s) => s.doc.rev,
      () => {
        const s = store.getState()
        if (s.files.currentKey === null && s.view.screen === 'editor' && s.history.past.length > 0 && !expectingLoad) {
          s.files.adoptCurrentWorld()
        }
      },
    ),
  )

  // Page lifecycle.
  if (events) {
    const onHide = (): void => {
      session?.markClean()
      void autosave.flush()
    }
    const onShow = (ev: Event): void => {
      if ((ev as PageTransitionEvent).persisted) session?.resume()
    }
    const onVisibility = (): void => {
      if (typeof document === 'undefined') return
      const hidden = document.visibilityState === 'hidden'
      // A hidden tab's timers get throttled: its heartbeat record says so (crash detection waits longer).
      session?.setHidden(hidden)
      if (hidden) void autosave.flush()
    }
    const onFreeze = (): void => session?.setHidden(true)
    const onResume = (): void => session?.setHidden(typeof document !== 'undefined' && document.visibilityState === 'hidden')
    const onBeforeUnload = (ev: Event): void => {
      const s = store.getState()
      const pending = autosave.busy
      const unsavedToFile = s.prefs.promptOnClose && s.files.currentKey !== null && isUnsaved(s)
      if (pending) void autosave.flush()
      if (pending || unsavedToFile) {
        ev.preventDefault()
        ;(ev as BeforeUnloadEvent).returnValue = ''
      }
    }
    events.addEventListener('pagehide', onHide)
    events.addEventListener('pageshow', onShow)
    events.addEventListener('beforeunload', onBeforeUnload)
    const onDocument = typeof document !== 'undefined' && typeof window !== 'undefined' && events === window
    if (onDocument) {
      document.addEventListener('visibilitychange', onVisibility)
      document.addEventListener('freeze', onFreeze)
      document.addEventListener('resume', onResume)
    }
    unsubs.push(() => {
      events.removeEventListener('pagehide', onHide)
      events.removeEventListener('pageshow', onShow)
      events.removeEventListener('beforeunload', onBeforeUnload)
      if (onDocument) {
        document.removeEventListener('visibilitychange', onVisibility)
        document.removeEventListener('freeze', onFreeze)
        document.removeEventListener('resume', onResume)
      }
    })
  }

  autosave.start()

  // Load Home data.
  const collected = storage ? collectSessions(storage, now()) : { crashed: [], maybe: [] }
  const lastKey = readLastWorld(storage)
  session?.start()
  if (session && typeof document !== 'undefined' && events !== null && typeof window !== 'undefined' && events === window) {
    session.setHidden(document.visibilityState === 'hidden')
  }
  ;(runtime as { ready: Promise<void> }).ready = (async () => {
    const r = await repo()
    const k = await kv().catch(() => null)
    const storageKind: RootState['files']['storage'] = k ? k.kind : 'none'
    let recent: RootState['files']['recent'] = []
    try {
      recent = r ? await r.listSummaries() : []
    } catch (e) {
      if (isQuotaError(e)) recent = []
    }
    // r3-6: a recent record whose tab doesn't answer belongs to a tab that crashed moments ago ("Aw, Snap" → Reload,
    // a session restore): report it now and forget it, so it never turns up later for an unrelated session.
    const gone = await Promise.all(collected.maybe.map(async (m) => ((await lock.probeTab(m.tabId, runtime.probeMs)) ? null : m)))
    const crashed = [...collected.crashed]
    for (const m of gone) {
      if (!m) continue
      if (storage) forgetSession(storage, m.tabId)
      crashed.push({ key: m.key, beat: m.beat })
    }
    crashed.sort((a, b) => b.beat - a.beat)
    let recovery: RootState['files']['recovery'] = null
    for (const c of crashed) {
      const summary = recent.find((x) => x.id === c.key)
      if (summary && summary.unsaved) {
        // A quiet heartbeat is not proof of a crash: a throttled or slow tab that still has the world open answers.
        if (await lock.probe(summary.id, runtime.probeMs)) continue
        const last = r ? await r.lastSavedSnapshot(summary.id).catch(() => null) : null
        recovery = { key: summary.id, name: summary.name, editedAt: summary.editedAt, hasLastSaved: last !== null }
        break
      }
    }
    setFiles(store, {
      ready: true,
      storage: storageKind,
      fsAccess: supportsFileSystemAccess(),
      recent,
      recovery,
      lastKey: lastKey && recent.some((x) => x.id === lastKey) ? lastKey : null,
    })
  })()

  return runtime
}

/** Stops the running persistence (tests). */
export function stopPersistence(): void {
  current?.stop()
  current = null
}
