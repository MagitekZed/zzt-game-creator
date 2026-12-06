/**
 * Document slice (UI-SPEC §24.2, BUILD-PLAN §2.2). The ONLY way to change the
 * world:
 *
 * - `apply(label, fn, opts)`: one undoable change. `fn` is a pure
 *   `World -> World` (src/core/ops); returning the same object is a no-op
 *   (no history, no revision).
 * - `begin(label, coalesceKey?)` → `update(fn)`* → `commit()` / `cancel()`:
 *   a transaction for strokes, text and code sessions, floats and placement
 *   prompts. Updates are live (rev/boardRevs bump, canvases redraw) but make
 *   one history entry on commit (none if nothing changed). `cancel()`
 *   restores the world as it was at `begin` byte-exactly.
 *
 * Rules:
 * - `apply`/`begin` seal whatever is open first: an open float is committed
 *   (or cancelled if its stamp is refused, editor.settleFloat), an open
 *   placement prompt is accepted, an open transaction is committed.
 *   Exception: while a placement prompt is open, `apply` folds its change into
 *   the prompt's transaction (Inspector edits during the prompt are part of
 *   the placement; Esc still removes everything).
 * - `rev` increases on every world replacement; `boardRevs[i]` is the `rev`
 *   at which board i last changed (by object identity), so thumbnail and
 *   validation caches can key on it.
 * - `meta` (EditorMeta) changes through `setMeta` (not undoable) or through
 *   `apply(..., { meta })` (undoable together with the world change).
 * - Stat identity (state/identity.ts): `loadWorld` gives every stat and
 *   program of the loaded world its identity (keeping the ones it already
 *   has, e.g. a world restored from browser storage) and converts editor
 *   metadata stored before identities existed (identityKeys.migrateLegacyKeys);
 *   every later replacement goes through history.worldChange, which gives
 *   new stats theirs. `doc.world` therefore may be a different object than
 *   the one passed to loadWorld (only when something had to be added).
 * - Multi-tab (UI-SPEC §15.3): while another tab holds this world's lock
 *   (docLock.isEditLocked), `apply` and `begin` refuse with a HUD and change
 *   nothing, `update` without an open transaction is ignored, and `setMeta`
 *   refuses edits of the author's metadata (docLock.USER_META_FIELDS). A
 *   transaction that was already open when the lock was lost may finish
 *   (its float or stroke is not left half-done).
 * - Home (rg-3/xp-4, docLock.isOffEditor): the world kept in memory is
 *   detached from storage, so `apply` and `begin` refuse quietly (a toast
 *   action clicked after leaving the editor changes nothing). loadWorld is
 *   unaffected.
 */

import type { World } from '../../core/model'
import { createWorld } from '../../core/create'
import type { RootState, SliceCreator } from '../store'
import type { EditorMeta, WorldOrigin } from '../types'
import {
  COALESCE_MS,
  EMPTY_HISTORY,
  boardIndexTable,
  estimateSnapshotBytes,
  invertBoardTable,
  inferBoardIndex,
  recordChange,
  snapshotView,
  worldChange,
} from './history'
import type { HistoryEntry, ViewSnapshot } from './history'
import { editorStateForWorld } from './editor'
import { isEditLocked, isOffEditor, isUserMetaEdit, refuseIfEditLocked } from './docLock'
import { ensureIdentity } from '../identity'
import { migrateLegacyKeys } from '../validation/identityKeys'

export interface Transaction {
  readonly label: string
  readonly coalesceKey?: string
  readonly coalesceWindowMs: number
  /** The world when the transaction began (cancel restores it; history stores it). */
  readonly base: World
  readonly view: ViewSnapshot
  /** editor.boardIndex at begin. */
  readonly boardIndex: number
  /** Explicit board attribution (BeginOptions.boardIndex). */
  readonly explicitBoardIndex?: number
  readonly startedAt: number
}

export interface ApplyOptions {
  /** Board the change belongs to (undo navigates there). Default: the only changed board, else the current board. */
  readonly boardIndex?: number
  /** Merge with the previous change if it had the same key and was made within the coalesce window. */
  readonly coalesceKey?: string
  /** Coalesce window, default 800 ms (§16.1). */
  readonly coalesceWindowMs?: number
  /** Undoable editor-metadata change made together with the world change. */
  readonly meta?: (m: EditorMeta) => EditorMeta
  /**
   * The change renumbers boards (insert, delete, move, duplicate, new title
   * screen): old index → new index, or null for a deleted board. The editor's
   * board references (current board, last board, inspected cell) follow their
   * boards, also on undo and redo (HistoryEntry.boardMap). Such a change is
   * never folded into an open placement prompt and never coalesced.
   */
  readonly boardMap?: (oldIndex: number) => number | null
  /**
   * The change replaces the whole world with one whose boards are not
   * numbered after this one's (Version history › Restore here): no board
   * numbering connects its two sides (HistoryEntry.replacesWorld), so a "no
   * longer in the world" row last seen across it names no board
   * (identity.lastSeen), an inspected stat the new world does not hold
   * goes on no board (history.worldChange, k1-1) and an inspected cell of a
   * board other than the one shown is dropped (k2-1). Such a change is never
   * folded into an open placement prompt and never coalesced.
   */
  readonly replacesWorld?: boolean
}

export interface BeginOptions {
  readonly boardIndex?: number
  readonly coalesceWindowMs?: number
}

export interface DocState {
  readonly world: World
  /** New for every loadWorld (autosave key, clip source). */
  readonly worldId: string
  readonly rev: number
  readonly boardRevs: readonly number[]
  readonly meta: EditorMeta
  readonly txn: Transaction | null
}

export interface DocActions {
  /**
   * Replace the document (open / new / restore). Clears history, resets
   * editor navigation and closes code buffers. Stats get their identities and
   * legacy meta keys are converted (see the module comment).
   */
  loadWorld(world: World, meta?: Partial<EditorMeta>, origin?: WorldOrigin): void
  /** One undoable change. Returns true when the world (or meta) changed; false (with a HUD) in a read-only tab. */
  apply(label: string, fn: (w: World) => World, opts?: ApplyOptions): boolean
  /** Open a transaction. Returns false (with a HUD, nothing sealed) when the tab is read-only (§15.3 Multi-tab). */
  begin(label: string, coalesceKey?: string, opts?: BeginOptions): boolean
  /** Live update inside the open transaction (without one it behaves like apply('Edit', fn), ignored in a read-only tab). */
  update(fn: (w: World) => World): void
  /** Close the transaction; returns true when it produced a history entry (or merged into one). */
  commit(): boolean
  /** Close the transaction and restore the world as it was at begin. */
  cancel(): void
  /** Rename the open transaction's history label (e.g. a float commit reporting what it pasted). */
  relabel(label: string): void
  /**
   * Non-undoable metadata change. Returns false (with a HUD, nothing changed)
   * when a read-only tab refuses an edit of the author's metadata
   * (docLock.USER_META_FIELDS); volatile fields change quietly.
   */
  setMeta(fn: (m: EditorMeta) => EditorMeta): boolean
}

export type DocSlice = DocState & DocActions

export const DEFAULT_ORIGIN: WorldOrigin = Object.freeze({ fileName: null, mode: 'clean' })

export function createDefaultMeta(origin: WorldOrigin = DEFAULT_ORIGIN): EditorMeta {
  return {
    atlasPositions: {},
    suppressions: [],
    ignoredDiagnostics: [],
    elementTemplates: {},
    favourites: [],
    recentElements: [],
    playtestOptions: null,
    cursorByBoard: {},
    origin,
  }
}

let fallbackIdCounter = 0

/** A fresh world ID (UUID where available). */
export function newWorldId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  fallbackIdCounter++
  return `w-${Date.now().toString(36)}-${fallbackIdCounter}-${Math.random().toString(36).slice(2, 10)}`
}

export const createDocSlice: SliceCreator<DocSlice> = (set, get) => {
  /** Seal open editor gestures and transactions before a new change. */
  const seal = (): void => {
    get().editor.settleFloat()
    if (get().editor.placementPrompt) {
      set((st) => ({ editor: { ...st.editor, placementPrompt: null } }))
    }
    if (get().doc.txn) get().doc.commit()
  }

  const setDoc = (fn: (s: RootState) => Partial<DocState>): void => set((s) => ({ doc: { ...s.doc, ...fn(s) } }))

  const initialWorld = createWorld()

  return {
    world: initialWorld,
    worldId: newWorldId(),
    rev: 0,
    boardRevs: initialWorld.boards.map(() => 0),
    meta: createDefaultMeta(),
    txn: null,

    loadWorld(input, meta, origin) {
      set((s) => {
        const rev = s.doc.rev + 1
        const world = ensureIdentity(null, input)
        const nextMeta: EditorMeta = { ...createDefaultMeta(origin ?? meta?.origin ?? DEFAULT_ORIGIN), ...meta }
        const finalMeta: EditorMeta = migrateLegacyKeys(origin ? { ...nextMeta, origin } : nextMeta, world)
        return {
          doc: {
            ...s.doc,
            world,
            worldId: newWorldId(),
            rev,
            boardRevs: world.boards.map(() => rev),
            meta: finalMeta,
            txn: null,
          },
          history: { ...s.history, ...EMPTY_HISTORY },
          editor: { ...s.editor, ...editorStateForWorld(world, finalMeta) },
          view: { ...s.view, fit: true, scroll: { x: 0, y: 0 }, centerMode: 'board', flash: null },
          // Code buffers point at {boardIndex, statIndex} of the previous world.
          code: { ...s.code, buffers: [], active: -1, panelOpen: false, maximized: false, reveal: null },
        }
      })
    },

    apply(label, fn, opts = {}) {
      if (isOffEditor(get()) || refuseIfEditLocked(get)) return false
      const pre = get()
      if (pre.doc.txn && pre.editor.placementPrompt && !opts.boardMap && !opts.replacesWorld) {
        // Fold into the placement transaction (see module comment).
        const before = pre.doc.world
        const after = fn(before)
        const metaAfter = opts.meta ? opts.meta(pre.doc.meta) : pre.doc.meta
        if (after === before && metaAfter === pre.doc.meta) return false
        set((s) => worldChange(s, after, metaAfter))
        return true
      }
      seal()
      const s = get()
      const before = s.doc.world
      const after = fn(before)
      const metaBefore = s.doc.meta
      const metaAfter = opts.meta ? opts.meta(metaBefore) : metaBefore
      if (after === before && metaAfter === metaBefore) return false
      const now = Date.now()
      // Renumbered boards: forward table for the live editor, its inverse on the entry (other side → `before`).
      const forward = opts.boardMap && after !== before ? boardIndexTable(opts.boardMap, before.boards.length) : undefined
      set((st) => {
        const patch = worldChange(st, after, metaAfter, forward, opts.replacesWorld === true)
        const entry: HistoryEntry = {
          label,
          world: before,
          meta: metaAfter !== metaBefore ? metaBefore : undefined,
          // The meta as set live: undo keeps what changes after it (historyMeta.mergeMeta).
          metaOther: metaAfter !== metaBefore ? patch.doc.meta : undefined,
          boardMap: forward ? invertBoardTable(forward, after.boards.length) : undefined,
          replacesWorld: opts.replacesWorld && after !== before ? true : undefined,
          boardIndex: opts.boardIndex ?? inferBoardIndex(before, after, s.editor.boardIndex),
          view: snapshotView(s),
          ts: now,
          updatedAt: now,
          coalesceKey: opts.coalesceKey,
          bytes: estimateSnapshotBytes(before, after),
        }
        return { ...patch, history: { ...st.history, ...recordChange(st.history, entry, opts.coalesceWindowMs ?? COALESCE_MS) } }
      })
      return true
    },

    begin(label, coalesceKey, opts = {}) {
      if (isOffEditor(get()) || refuseIfEditLocked(get)) return false
      seal()
      const s = get()
      const txn: Transaction = {
        label,
        coalesceKey,
        coalesceWindowMs: opts.coalesceWindowMs ?? COALESCE_MS,
        base: s.doc.world,
        view: snapshotView(s),
        boardIndex: s.editor.boardIndex,
        explicitBoardIndex: opts.boardIndex,
        startedAt: Date.now(),
      }
      setDoc(() => ({ txn }))
      return true
    },

    update(fn) {
      const s = get()
      if (!s.doc.txn) {
        // Read-only tab: the refused begin already said why (a stroke calls update per cell). Home: nothing changes.
        if (isEditLocked(s) || isOffEditor(s)) return
        console.warn('doc.update() without an open transaction; recording it as a single change')
        get().doc.apply('Edit', fn)
        return
      }
      const next = fn(s.doc.world)
      if (next === s.doc.world) return
      set((st) => worldChange(st, next))
    },

    commit() {
      const s = get()
      const t = s.doc.txn
      if (!t) return false
      if (s.doc.world === t.base) {
        setDoc(() => ({ txn: null }))
        return false
      }
      const now = Date.now()
      const entry: HistoryEntry = {
        label: t.label,
        world: t.base,
        boardIndex: t.explicitBoardIndex ?? inferBoardIndex(t.base, s.doc.world, t.boardIndex),
        view: t.view,
        ts: t.startedAt,
        updatedAt: now,
        coalesceKey: t.coalesceKey,
        bytes: estimateSnapshotBytes(t.base, s.doc.world),
      }
      set((st) => ({
        doc: { ...st.doc, txn: null },
        history: { ...st.history, ...recordChange(st.history, entry, t.coalesceWindowMs) },
      }))
      return true
    },

    cancel() {
      const t = get().doc.txn
      if (!t) return
      set((st) => {
        const patch = worldChange(st, t.base)
        return { ...patch, doc: { ...patch.doc, txn: null } }
      })
    },

    relabel(label) {
      const t = get().doc.txn
      if (!t) return
      setDoc(() => ({ txn: { ...t, label } }))
    },

    setMeta(fn) {
      const s = get()
      const next = fn(s.doc.meta)
      if (next === s.doc.meta) return true
      // A read-only tab never writes: refuse the author's own metadata edits rather than drop them later (r1-5).
      if (isUserMetaEdit(s.doc.meta, next) && refuseIfEditLocked(get)) return false
      setDoc(() => ({ meta: next }))
      return true
    },
  }
}
