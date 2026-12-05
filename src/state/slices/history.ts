/**
 * History slice (UI-SPEC §16.1, §24.2, §25.5): a stack of World snapshots
 * with structural sharing, each with a ViewSnapshot so undo can navigate back
 * to the board and cursor where the change happened.
 *
 * Semantics:
 * - `past[i]` holds the document as it was BEFORE change i (label = that
 *   change). `future` holds the states after undone changes, last = next redo.
 * - Timeline index: `past.length` = number of applied changes. `jumpTo(i)`
 *   moves to the state after the first `i` changes (0 = the oldest state kept),
 *   so the History drawer's row for change k (1-based, newest first) jumps
 *   with `jumpTo(k)`.
 * - Coalescing (§16.1): a change whose `coalesceKey` equals the previous
 *   change's key, made within the coalesce window (800 ms by default) of it
 *   and with nothing to redo, merges into that entry.
 * - Depth: 500 entries or ~64 MB of estimated unique snapshot data, oldest
 *   dropped first.
 *
 * The pure helpers here (snapshotView, nextBoardRevs, worldChange, …) are
 * shared with the doc slice; this module never imports doc.ts at runtime.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import type { RootState, SliceCreator, StoreGet } from '../store'
import type { CellPos, EditorMeta, Rect, Selection } from '../types'

export const MAX_HISTORY = 500
export const MAX_HISTORY_BYTES = 64 * 1024 * 1024
export const COALESCE_MS = 800

/** What the user was looking at when a change was made (§16.1). */
export interface ViewSnapshot {
  readonly boardIndex: number
  readonly cursor: CellPos
  readonly selection: Selection | null
  readonly zoomStep: number
  readonly fit: boolean
  readonly scroll: { readonly x: number; readonly y: number }
}

export interface HistoryEntry {
  readonly label: string
  /** The world on the other side of this change (before it, in `past`; after it, in `future`). */
  readonly world: World
  /** Present only when the change modified doc.meta (apply opts.meta). */
  readonly meta?: EditorMeta
  /** Board the change affected (undo switches to it). */
  readonly boardIndex: number
  readonly view: ViewSnapshot
  /** When the change was first made. */
  readonly ts: number
  /** When the change was last extended by coalescing. */
  readonly updatedAt: number
  readonly coalesceKey?: string
  /** Estimated bytes this snapshot keeps alive (unshared boards). */
  readonly bytes: number
}

export interface HistoryState {
  readonly past: readonly HistoryEntry[]
  readonly future: readonly HistoryEntry[]
  /** Sum of `bytes` over past + future. */
  readonly bytes: number
}

export interface HistoryActions {
  /** Undo one change (cancels an open float or placement prompt instead, if any). Returns false if nothing to undo. */
  undo(): boolean
  redo(): boolean
  /** Move to the state after the first `i` changes (0..past.length + future.length). */
  jumpTo(i: number): boolean
  /** Drop all history (e.g. "Clear history" in the History drawer). */
  clear(): void
}

export type HistorySlice = HistoryState & HistoryActions

export const EMPTY_HISTORY: HistoryState = Object.freeze({ past: [], future: [], bytes: 0 })

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export function snapshotView(s: RootState): ViewSnapshot {
  return {
    boardIndex: s.editor.boardIndex,
    cursor: s.editor.cursor,
    selection: s.editor.selection,
    zoomStep: s.view.zoomStep,
    fit: s.view.fit,
    scroll: s.view.scroll,
  }
}

/** Indices of boards whose object identity differs between two worlds (includes added/removed indices). */
export function changedBoardIndices(prev: World, next: World): number[] {
  const n = Math.max(prev.boards.length, next.boards.length)
  const out: number[] = []
  for (let i = 0; i < n; i++) if (prev.boards[i] !== next.boards[i]) out.push(i)
  return out
}

/**
 * Board revisions after a world change: boards whose identity changed get
 * `rev` (the new doc.rev), the others keep their revision. The result has
 * one entry per board of `next`.
 */
export function nextBoardRevs(prev: World, next: World, prevRevs: readonly number[], rev: number): number[] {
  return next.boards.map((b, i) => (prev.boards[i] === b && prevRevs[i] !== undefined ? prevRevs[i] : rev))
}

/** The board a change is attributed to: the only changed board, else `fallback` if it changed, else the first changed one. */
export function inferBoardIndex(prev: World, next: World, fallback: number): number {
  if (prev.boards.length !== next.boards.length) return fallback
  const changed = changedBoardIndices(prev, next)
  if (changed.length === 0) return fallback
  if (changed.length === 1) return changed[0]
  return changed.includes(fallback) ? fallback : changed[0]
}

function boardCost(b: Board): number {
  let code = 0
  for (const s of b.stats) code += s.code.length
  return 3000 + b.stats.length * 48 + code * 2 + b.title.length * 2
}

/** Rough bytes kept alive by holding `before` when the live document is `after` (structural sharing aware). */
export function estimateSnapshotBytes(before: World, after: World): number {
  let bytes = 600
  for (let i = 0; i < before.boards.length; i++) {
    if (before.boards[i] !== after.boards[i]) bytes += boardCost(before.boards[i])
  }
  return bytes
}

/** Bounding rectangle of the cells (tiles or stat positions) that differ between two versions of a board. */
export function diffRect(a: Board | undefined, b: Board | undefined): Rect | null {
  if (!a || !b || a === b) return null
  let x1 = BOARD_WIDTH + 1
  let y1 = BOARD_HEIGHT + 1
  let x2 = 0
  let y2 = 0
  const add = (x: number, y: number): void => {
    if (x < 1 || x > BOARD_WIDTH || y < 1 || y > BOARD_HEIGHT) return
    if (x < x1) x1 = x
    if (y < y1) y1 = y
    if (x > x2) x2 = x
    if (y > y2) y2 = y
  }
  if (a.elements !== b.elements || a.colors !== b.colors) {
    for (let i = 0; i < a.elements.length; i++) {
      if (a.elements[i] !== b.elements[i] || a.colors[i] !== b.colors[i]) add((i % BOARD_WIDTH) + 1, Math.floor(i / BOARD_WIDTH) + 1)
    }
  }
  if (a.stats !== b.stats) {
    const n = Math.max(a.stats.length, b.stats.length)
    for (let i = 0; i < n; i++) {
      const sa = a.stats[i]
      const sb = b.stats[i]
      if (sa === sb) continue
      if (sa) add(sa.x, sa.y)
      if (sb) add(sb.x, sb.y)
    }
  }
  if (x2 === 0) return null
  return { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 }
}

/**
 * Record a change in history: clears the redo stack, then either merges into
 * the last entry (same coalesceKey within `windowMs`, nothing to redo) or
 * pushes `entry`, then trims to MAX_HISTORY / MAX_HISTORY_BYTES.
 */
export function recordChange(h: HistoryState, entry: HistoryEntry, windowMs: number = COALESCE_MS): HistoryState {
  const last = h.past[h.past.length - 1]
  if (
    entry.coalesceKey !== undefined &&
    last !== undefined &&
    last.coalesceKey === entry.coalesceKey &&
    h.future.length === 0 &&
    entry.updatedAt - last.updatedAt <= windowMs
  ) {
    const merged: HistoryEntry = { ...last, updatedAt: entry.updatedAt, meta: last.meta ?? entry.meta }
    return { past: [...h.past.slice(0, -1), merged], future: [], bytes: h.bytes }
  }
  const futureBytes = h.future.reduce((n, e) => n + e.bytes, 0)
  let past = [...h.past, entry]
  let bytes = h.bytes - futureBytes + entry.bytes
  let drop = 0
  while (past.length - drop > 1 && (past.length - drop > MAX_HISTORY || bytes > MAX_HISTORY_BYTES)) {
    bytes -= past[drop].bytes
    drop++
  }
  if (drop > 0) past = past.slice(drop)
  return { past, future: [], bytes }
}

/**
 * The state patch for replacing the live world (and optionally meta): bumps
 * doc.rev, recomputes boardRevs, and keeps editor board references valid when
 * the board count changes. History is not touched.
 */
export function worldChange(s: RootState, next: World, nextMeta: EditorMeta = s.doc.meta): Pick<RootState, 'doc' | 'editor'> {
  const prev = s.doc.world
  if (next === prev) {
    return { doc: nextMeta === s.doc.meta ? s.doc : { ...s.doc, meta: nextMeta }, editor: s.editor }
  }
  const rev = s.doc.rev + 1
  const boardRevs = nextBoardRevs(prev, next, s.doc.boardRevs, rev)
  const last = Math.max(0, next.boards.length - 1)
  let editor = s.editor
  if (editor.boardIndex > last || (editor.lastBoardIndex !== null && editor.lastBoardIndex > last) || (editor.inspected !== null && editor.inspected.boardIndex > last)) {
    const boardIndex = Math.min(editor.boardIndex, last)
    editor = {
      ...editor,
      boardIndex,
      lastBoardIndex: editor.lastBoardIndex !== null && editor.lastBoardIndex <= last ? editor.lastBoardIndex : null,
      inspected: editor.inspected !== null && editor.inspected.boardIndex <= last ? editor.inspected : null,
      selection: boardIndex === editor.boardIndex ? editor.selection : null,
    }
  }
  return { doc: { ...s.doc, world: next, meta: nextMeta, rev, boardRevs }, editor }
}

/** Meta to restore from a history entry: its snapshot, keeping volatile fields (cursors, origin) from the live meta. */
function restoreMeta(entryMeta: EditorMeta | undefined, live: EditorMeta): EditorMeta {
  if (!entryMeta) return live
  return { ...entryMeta, cursorByBoard: live.cursorByBoard, origin: live.origin }
}

// ---------------------------------------------------------------------------
// Slice
// ---------------------------------------------------------------------------

type Direction = 'undo' | 'redo'

export const createHistorySlice: SliceCreator<HistorySlice> = (set, get) => {
  /** Cancel an open float / placement prompt; seal any other open transaction. Returns true if something was cancelled. */
  const settle = (): boolean => {
    const s = get()
    let cancelled = false
    if (s.editor.float) cancelled = s.editor.cancelFloat() || cancelled
    if (get().editor.placementPrompt) {
      get().editor.cancelPrompt()
      cancelled = true
    }
    if (get().doc.txn) get().doc.commit()
    return cancelled
  }

  /** Move one entry across; returns the crossed entry and the world before the move. */
  const step = (dir: Direction): { entry: HistoryEntry; prevWorld: World } | null => {
    const s = get()
    const from = dir === 'undo' ? s.history.past : s.history.future
    const entry = from[from.length - 1]
    if (!entry) return null
    const counter: HistoryEntry = {
      label: entry.label,
      world: s.doc.world,
      meta: entry.meta ? s.doc.meta : undefined,
      boardIndex: entry.boardIndex,
      // Where the user was when stepping: undo then redo returns there.
      view: snapshotView(s),
      ts: entry.ts,
      updatedAt: Date.now(),
      bytes: entry.bytes,
    }
    const history: HistoryState =
      dir === 'undo'
        ? { past: s.history.past.slice(0, -1), future: [...s.history.future, counter], bytes: s.history.bytes }
        : { past: [...s.history.past, counter], future: s.history.future.slice(0, -1), bytes: s.history.bytes }
    const patch = worldChange(s, entry.world, restoreMeta(entry.meta, s.doc.meta))
    set({ ...patch, history: { ...s.history, ...history } })
    return { entry, prevWorld: s.doc.world }
  }

  /** After undo/redo: switch to the affected board, restore cursor/selection, flash the changed area, say what happened. */
  const navigate = (entry: HistoryEntry, prevWorld: World, dir: Direction, count: number): void => {
    const s = get()
    const last = s.doc.world.boards.length - 1
    const bi = Math.max(0, Math.min(entry.boardIndex, last))
    if (bi !== s.editor.boardIndex) s.editor.switchBoard(bi, { via: 'history' })
    const v = entry.view
    if (v.boardIndex === bi) {
      get().editor.setCursor(v.cursor.x, v.cursor.y)
      get().editor.setSelection(v.selection)
    }
    const rect = diffRect(prevWorld.boards[bi], get().doc.world.boards[bi])
    if (rect) get().view.flashRect(bi, rect, dir)
    const verb = dir === 'undo' ? 'Undid' : 'Redid'
    const text = count > 1 ? `${verb} ${count} changes · ${entry.label}` : `${verb}: ${entry.label}`
    get().view.showHud({ text, kind: 'info' })
  }

  const travel = (dir: Direction, steps: number): boolean => {
    const before = get().doc.world
    let crossed: HistoryEntry | null = null
    let done = 0
    for (let i = 0; i < steps; i++) {
      const r = step(dir)
      if (!r) break
      crossed = r.entry
      done++
    }
    if (!crossed) return false
    navigate(crossed, before, dir, done)
    return true
  }

  return {
    ...EMPTY_HISTORY,

    undo() {
      if (settle()) return true
      return travel('undo', 1)
    },

    redo() {
      settle()
      return travel('redo', 1)
    },

    jumpTo(i: number) {
      settle()
      const h = get().history
      const total = h.past.length + h.future.length
      const target = Math.max(0, Math.min(total, Math.trunc(i)))
      const cur = h.past.length
      if (target === cur) return false
      return target < cur ? travel('undo', cur - target) : travel('redo', target - cur)
    },

    clear() {
      set((s) => ({ history: { ...s.history, ...EMPTY_HISTORY } }))
    },
  }
}

/** True when there is something to undo (or an open float/prompt that undo would cancel). */
export function canUndo(s: RootState): boolean {
  return s.history.past.length > 0 || s.editor.float !== null || s.editor.placementPrompt !== null || (s.doc.txn !== null && s.doc.world !== s.doc.txn.base)
}

export function canRedo(s: RootState): boolean {
  return s.history.future.length > 0
}

/** For tests and services that only hold a getter. */
export function historyTimeline(get: StoreGet): { labels: string[]; position: number } {
  const h = get().history
  return { labels: [...h.past.map((e) => e.label), ...[...h.future].reverse().map((e) => e.label)], position: h.past.length }
}
