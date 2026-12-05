/**
 * AutosaveService (UI-SPEC §15.5): writes the open document to browser
 * storage 800 ms after each change (at least every 5 s while changes keep
 * coming), on demand (`flush`, used on tab hide / pagehide / leaving the
 * world), and keeps the version-history ring: a snapshot every 5 minutes of
 * editing and one before every destructive operation (delete/clear board,
 * .BRD import/replace, restore), taken from the history entry that holds the
 * world as it was before the change.
 *
 * Runs on the main thread behind an async interface (BUILD-PLAN §3: workers
 * are optional while within budget; a structured clone of a world is a few
 * ms). Writes are serialized; what to write is captured synchronously when a
 * write is requested, so `flush()` followed by `doc.loadWorld()` still
 * stores the previous world.
 */

import type { World } from '../../core/model'
import type { AppStore, RootState } from '../store'
import type { EditorMeta } from '../types'
import type { HistoryEntry } from '../slices/history'
import { isQuotaError } from './kv'
import { summarize } from './repository'
import type { WorldRepository } from './repository'
import type { WorldSummary } from './types'

export const AUTOSAVE_DEBOUNCE_MS = 800
export const AUTOSAVE_MAX_WAIT_MS = 5000
export const SNAPSHOT_EVERY_MS = 5 * 60 * 1000

/** History labels of operations that get a "before" snapshot (§15.5). */
export const DESTRUCTIVE_LABEL = /\b(delete|clear|import|replace|restore|transfer)/i

export interface AutosaveOptions {
  readonly debounceMs?: number
  readonly maxWaitMs?: number
  readonly snapshotEveryMs?: number
  readonly now?: () => number
}

interface WriteJob {
  readonly key: string
  readonly world: World
  readonly meta: EditorMeta
  readonly worldChanged: boolean
  readonly metaChanged: boolean
  readonly state: RootState
}

export type AutosaveListener = (event: { readonly type: 'written'; readonly summary: WorldSummary } | { readonly type: 'error'; readonly error: unknown; readonly quota: boolean }) => void

/** The world to store: while a float is lifted the document lacks its tiles, so store the transaction's base. */
export function worldToStore(s: RootState): World {
  return s.editor.float && s.doc.txn ? s.doc.txn.base : s.doc.world
}

export function isUnsaved(s: RootState): boolean {
  return s.files.savedRev === null || s.files.savedRev !== s.doc.rev
}

/**
 * Dirty state follows the undo position (st-2): when the document is again
 * the very World the file holds (`files.savedWorld`, e.g. after undoing back
 * to it), the patch that marks it saved at the current revision; otherwise
 * null. Revision-based consumers (selectors, status bar, isUnsaved) then
 * work unchanged.
 */
export function savedSyncPatch(s: RootState): { readonly savedRev: number } | null {
  const f = s.files
  if (f.savedWorld === null || s.doc.world !== f.savedWorld || f.savedRev === s.doc.rev) return null
  return { savedRev: s.doc.rev }
}

export class AutosaveService {
  private readonly store: AppStore
  private readonly repo: () => Promise<WorldRepository | null>
  private readonly opts: Required<Omit<AutosaveOptions, 'now'>> & { now: () => number }
  private readonly listeners = new Set<AutosaveListener>()
  private unsubs: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private firstPendingAt: number | null = null
  private chain: Promise<void> = Promise.resolve()
  private key: string | null = null
  private lastWorld: World | null = null
  private lastMeta: EditorMeta | null = null
  private lastSummary: WorldSummary | null = null
  private lastSnapshotAt = 0
  /** The first write after attach stores world and metadata both (the record may not exist yet). */
  private needsFull = false
  private seenEntries = new WeakSet<HistoryEntry>()

  constructor(store: AppStore, repo: () => Promise<WorldRepository | null>, opts: AutosaveOptions = {}) {
    this.store = store
    this.repo = repo
    this.opts = {
      debounceMs: opts.debounceMs ?? AUTOSAVE_DEBOUNCE_MS,
      maxWaitMs: opts.maxWaitMs ?? AUTOSAVE_MAX_WAIT_MS,
      snapshotEveryMs: opts.snapshotEveryMs ?? SNAPSHOT_EVERY_MS,
      now: opts.now ?? Date.now,
    }
  }

  get attachedKey(): string | null {
    return this.key
  }

  subscribe(l: AutosaveListener): () => void {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }

  private emit(e: Parameters<AutosaveListener>[0]): void {
    for (const l of this.listeners) l(e)
  }

  start(): void {
    if (this.unsubs.length > 0) return
    const st = this.store
    this.unsubs.push(st.subscribe((s) => s.doc.rev, () => this.onChange()))
    this.unsubs.push(st.subscribe((s) => s.doc.meta, () => this.onChange()))
    this.unsubs.push(st.subscribe((s) => s.history.past, (past) => this.onHistory(past)))
    for (const e of st.getState().history.past) this.seenEntries.add(e)
  }

  stop(): void {
    for (const u of this.unsubs) u()
    this.unsubs = []
    this.clearTimer()
  }

  /** The document now in the store is stored under `key` (already written, or about to be by the caller). */
  attach(key: string, summary: WorldSummary | null): void {
    const s = this.store.getState()
    this.key = key
    this.lastWorld = worldToStore(s)
    this.lastMeta = s.doc.meta
    this.lastSummary = summary
    this.lastSnapshotAt = this.opts.now()
    this.firstPendingAt = null
    this.needsFull = true
    this.clearTimer()
    for (const e of s.history.past) this.seenEntries.add(e)
    this.setState('idle')
  }

  /** Stop writing (Home, read-only tab). Call flush() first to keep the latest changes. */
  detach(): void {
    this.key = null
    this.lastWorld = null
    this.lastMeta = null
    this.lastSummary = null
    this.firstPendingAt = null
    this.clearTimer()
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private setState(state: RootState['files']['autosave']['state'], at?: number): void {
    this.store.setState((s) => ({
      files: { ...s.files, autosave: { state, at: at ?? s.files.autosave.at } },
    }))
  }

  private writable(s: RootState): boolean {
    return this.key !== null && s.files.currentKey === this.key && s.files.lock === 'owner'
  }

  private onChange(): void {
    const s = this.store.getState()
    if (!this.writable(s)) return
    if (worldToStore(s) === this.lastWorld && s.doc.meta === this.lastMeta) return
    const now = this.opts.now()
    if (this.firstPendingAt === null) this.firstPendingAt = now
    if (s.files.autosave.state !== 'pending' && s.files.autosave.state !== 'writing') this.setState('pending')
    this.clearTimer()
    const wait = Math.max(0, Math.min(this.opts.debounceMs, this.firstPendingAt + this.opts.maxWaitMs - now))
    this.timer = setTimeout(() => {
      this.timer = null
      void this.flush()
    }, wait)
  }

  private onHistory(past: readonly HistoryEntry[]): void {
    const last = past[past.length - 1]
    const fresh = last !== undefined && !this.seenEntries.has(last)
    for (const e of past) this.seenEntries.add(e)
    if (!fresh || !last) return
    const s = this.store.getState()
    if (!this.writable(s)) return
    const shrank = last.world.boards.length > s.doc.world.boards.length
    if (DESTRUCTIVE_LABEL.test(last.label) || shrank) void this.snapshot(`Before ${last.label}`, last.world)
  }

  private capture(): WriteJob | null {
    const s = this.store.getState()
    if (!this.writable(s) || this.key === null) return null
    const world = worldToStore(s)
    const meta = s.doc.meta
    const worldChanged = world !== this.lastWorld
    const metaChanged = meta !== this.lastMeta
    if (!worldChanged && !metaChanged) return null
    const full = this.needsFull
    // Claim it now so later changes compare against what this job writes.
    this.lastWorld = world
    this.lastMeta = meta
    return { key: this.key, world, meta, worldChanged: worldChanged || full, metaChanged: metaChanged || full, state: s }
  }

  /** Writes the whole record now (a world just stored under this key). */
  writeNow(): Promise<void> {
    this.lastWorld = null
    this.lastMeta = null
    this.needsFull = true
    return this.flush()
  }

  /**
   * Re-writes the summary from the current state (after a file write or a
   * save-mode change), in order with the other writes so an older summary
   * never overwrites a newer one.
   */
  refreshSummary(): Promise<void> {
    const key = this.key
    const s = this.store.getState()
    if (!key || !this.writable(s)) return this.chain
    const job: WriteJob = { key, world: worldToStore(s), meta: s.doc.meta, worldChanged: false, metaChanged: false, state: s }
    this.chain = this.chain.then(() => this.perform(job))
    return this.chain
  }

  /** Writes pending changes now. Resolves when every requested write has finished. */
  flush(): Promise<void> {
    this.clearTimer()
    this.firstPendingAt = null
    const job = this.capture()
    if (job) {
      this.chain = this.chain.then(() => this.perform(job))
    } else if (this.store.getState().files.autosave.state === 'pending') {
      this.setState('idle')
    }
    return this.chain
  }

  private summaryFor(job: WriteJob, now: number): WorldSummary {
    const f = job.state.files
    const prev = this.lastSummary
    if (!job.worldChanged && prev && prev.id === job.key) {
      return {
        ...prev,
        unsaved: isUnsaved(job.state),
        savedAt: f.savedAt,
        saveMode: f.saveMode,
        source: f.handle ? 'file' : 'browser',
        fileName: job.state.doc.meta.origin.fileName ?? prev.fileName,
      }
    }
    return summarize({
      id: job.key,
      world: job.world,
      fileName: job.state.doc.meta.origin.fileName ?? prev?.fileName ?? null,
      editedAt: job.worldChanged ? now : (prev?.editedAt ?? now),
      savedAt: f.savedAt,
      source: f.handle ? 'file' : 'browser',
      unsaved: isUnsaved(job.state),
      saveMode: f.saveMode,
    })
  }

  private async perform(job: WriteJob): Promise<void> {
    const repo = await this.repo()
    if (!repo) return
    const now = this.opts.now()
    const summary = this.summaryFor(job, now)
    if (this.key === job.key) this.setState('writing')
    try {
      await repo.saveDoc(job.key, {
        ...(job.worldChanged ? { world: job.world } : {}),
        ...(job.metaChanged ? { meta: job.meta } : {}),
        summary,
      })
      if (this.key === job.key) {
        if (job.worldChanged && job.metaChanged) this.needsFull = false
        this.lastSummary = summary
        const st = this.store.getState()
        const stillDirty = worldToStore(st) !== this.lastWorld || st.doc.meta !== this.lastMeta
        this.setState(stillDirty ? 'pending' : 'idle', now)
      }
      this.emit({ type: 'written', summary })
      if (job.worldChanged && now - this.lastSnapshotAt >= this.opts.snapshotEveryMs) {
        this.lastSnapshotAt = now
        await this.snapshotOf(repo, job.key, job.world, 'Autosave (every 5 minutes of editing)')
      }
    } catch (error) {
      // Let the next change try again with this data.
      if (this.key === job.key) {
        if (job.worldChanged && this.lastWorld === job.world) this.lastWorld = null
        if (job.metaChanged && this.lastMeta === job.meta) this.lastMeta = null
        this.setState('error')
      }
      this.emit({ type: 'error', error, quota: isQuotaError(error) })
    }
  }

  private async snapshotOf(repo: WorldRepository, key: string, world: World, reason: string, savedToFile = false): Promise<void> {
    try {
      await repo.addSnapshot(key, world, reason, { at: this.opts.now(), savedToFile })
      if (this.store.getState().files.currentKey === key) {
        const snapshots = await repo.listSnapshots(key)
        this.store.setState((s) => (s.files.currentKey === key ? { files: { ...s.files, snapshots } } : {}))
      }
    } catch (error) {
      this.emit({ type: 'error', error, quota: isQuotaError(error) })
    }
  }

  /** Adds a version-history snapshot of `world` (default: the current document) for the attached world. */
  snapshot(reason: string, world?: World, opts: { readonly savedToFile?: boolean } = {}): Promise<void> {
    const key = this.key
    const s = this.store.getState()
    // A read-only tab (the world is edited in another tab) never adds to the shared version history.
    if (!key || !this.writable(s)) return Promise.resolve()
    const w = world ?? worldToStore(s)
    this.chain = this.chain.then(async () => {
      const repo = await this.repo()
      if (repo) await this.snapshotOf(repo, key, w, reason, opts.savedToFile === true)
    })
    return this.chain
  }

  /** True while a write is waiting or running (beforeunload). */
  get busy(): boolean {
    const st = this.store.getState().files.autosave.state
    return this.timer !== null || st === 'pending' || st === 'writing'
  }
}
