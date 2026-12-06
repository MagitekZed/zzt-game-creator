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
 *   and with nothing to redo, merges into that entry, which takes the newest
 *   change's label (it describes the final state: "Object colour $1C").
 * - Meta: an entry with an undoable meta change restores its snapshot plus
 *   the non-undoable meta edits made since (restoreMeta, historyMeta.ts).
 *   World changes never rewrite meta: entries about a stat or a program name
 *   its identity (state/identity.ts), which the history worlds carry, so
 *   undo / redo / jump bring them back exactly by construction.
 * - Board renumbering (HistoryEntry.boardMap): editor references follow their
 *   boards; the flash compares the same board on both sides; a stand-in board
 *   shown for a removed one never becomes the last board. A version restore
 *   (HistoryEntry.replacesWorld) has no known renumbering: a "no longer in
 *   the world" row last seen across it names no board (identity.lastSeen).
 * - Undo / redo / jump act only in the editor (view.screen 'editor'): on
 *   Home the world kept in memory is detached from storage and must not
 *   change. A read-only tab (another tab holds the world's lock, §15.3)
 *   refuses them with a HUD.
 * - Depth: 500 entries or ~64 MB of estimated unique snapshot data, oldest
 *   dropped first.
 *
 * The pure helpers here (snapshotView, nextBoardRevs, worldChange, …) are
 * shared with the doc slice; this module never imports doc.ts at runtime.
 */

import type { Board, World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import type { RootState, SliceCreator, StoreGet } from '../store'
import type { CellPos, CellRef, EditorMeta, Rect, Selection } from '../types'
import { NO_BOARD, ensureIdentity, followStatRef } from '../identity'
import { isOffEditor, refuseIfEditLocked } from './docLock'
import { mergeMeta } from './historyMeta'

export const MAX_HISTORY = 500
export const MAX_HISTORY_BYTES = 64 * 1024 * 1024
export const COALESCE_MS = 800

/** What the user was looking at when a change was made (§16.1). */
export interface ViewSnapshot {
  readonly boardIndex: number
  /** The last board ("Go to last board") at that time. */
  readonly lastBoardIndex?: number | null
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
  /** Present only when the change modified doc.meta (apply opts.meta): the meta on this side of the change. */
  readonly meta?: EditorMeta
  /**
   * With `meta`: the meta on the other side right after the change (as set
   * live when the entry was made or crossed). Undo/redo restore `meta` plus
   * what changed in the live meta since, renumbered through `boardMap`, so
   * later non-undoable meta edits (ignored findings, line suppressions,
   * world-map positions, …) survive (historyMeta.mergeMeta, ba-2).
   */
  readonly metaOther?: EditorMeta
  /**
   * Present when the change renumbered boards (ApplyOptions.boardMap: board
   * insert/delete/move/duplicate, new title screen). `boardMap[i]` is the
   * index in `world` of the board numbered i on the other side of this entry
   * (null: that board does not exist in `world`). Undo/redo use it to keep
   * editor board references (current board, last board, inspected cell) on
   * their board.
   */
  readonly boardMap?: BoardIndexTable
  /**
   * Set when the change replaced the whole world with one whose boards are
   * not numbered after the other side's (ApplyOptions.replacesWorld: Version
   * history › Restore here); the entry made when crossing it keeps it. No
   * board numbering connects its two sides: a "no longer in the world" row
   * last seen across it names no board (identity.lastSeen), and crossing it
   * puts an inspected stat the other side does not hold on no board
   * (worldChange, k1-1) and drops an inspected cell of a board other than
   * the one shown (k2-1), also the one shown once Undo / Redo / a jump has
   * moved the view (travel, f1-1). Without it and without `boardMap` the
   * boards kept their numbers.
   */
  readonly replacesWorld?: true
  /** Board the change affected (undo switches to it). */
  readonly boardIndex: number
  /**
   * Set when `boardIndex` is a stand-in because the affected board does not
   * exist in `world` (e.g. redo of deleting the board the user was on shows
   * the board before it): the affected board in the other side's numbering.
   * The entry made when crossing this one navigates there, so every undo of
   * "Delete board N" shows board N again (r1-1).
   */
  readonly counterBoardIndex?: number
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

/** A board renumbering as a table: `table[i]` is the new index of board i, or null when it is gone. */
export type BoardIndexTable = readonly (number | null)[]

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

/** Tabulates a board index map (old index → new index or null) over `count` boards. */
export function boardIndexTable(map: (i: number) => number | null, count: number): (number | null)[] {
  return Array.from({ length: count }, (_, i) => map(i))
}

/** The inverse of a renumbering table, over `count` boards on its other side. */
export function invertBoardTable(table: BoardIndexTable, count: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: count }, () => null)
  table.forEach((to, from) => {
    if (to !== null && to >= 0 && to < count) out[to] = from
  })
  return out
}

/** The inspected reference after a board renumbering (remapEditorBoards). */
function remapInspected(ins: CellRef | null, mapped: number | null): CellRef | null {
  if (ins === null) return null
  if (mapped !== null) return mapped === ins.boardIndex ? ins : { ...ins, boardIndex: mapped }
  // Its board is gone (or it is already away on no board): a reference that names a stat stays on no board,
  // so followEditorStats keeps its identity and Undo of the delete brings it back (c1-4); a cell is dropped.
  if (ins.statIndex === undefined && ins.sid === undefined) return null
  return ins.boardIndex === NO_BOARD ? ins : { ...ins, boardIndex: NO_BOARD }
}

/**
 * Editor board references after the boards were renumbered (xp-6/st-3): the
 * current board, the last board, the inspected cell and an open placement
 * prompt follow their board. A reference to a board that is gone is cleared,
 * except an inspected stat, which goes on no board (NO_BOARD) while it is
 * away (c1-4); when the current board is gone the view moves to the board
 * before it (with that board's remembered cursor).
 */
export function remapEditorBoards(editor: RootState['editor'], table: BoardIndexTable, boardCount: number, meta: EditorMeta): RootState['editor'] {
  const map = (i: number): number | null => (i >= 0 && i < table.length ? (table[i] ?? null) : null)
  const last = Math.max(0, boardCount - 1)
  const mapped = map(editor.boardIndex)
  const gone = mapped === null
  const boardIndex = gone ? Math.max(0, Math.min(last, editor.boardIndex - 1)) : mapped
  const lastMapped = editor.lastBoardIndex === null ? null : map(editor.lastBoardIndex)
  const prompt = editor.placementPrompt
  const promptBoard = prompt === null ? null : map(prompt.ref.boardIndex)
  const next = {
    ...editor,
    boardIndex,
    lastBoardIndex: lastMapped === boardIndex ? null : lastMapped,
    inspected: remapInspected(editor.inspected, editor.inspected === null ? null : map(editor.inspected.boardIndex)),
    placementPrompt: prompt === null || promptBoard === null ? null : promptBoard === prompt.ref.boardIndex ? prompt : { ...prompt, ref: { ...prompt.ref, boardIndex: promptBoard } },
  }
  if (!gone) return next
  return {
    ...next,
    cursor: meta.cursorByBoard[boardIndex] ?? editor.cursor,
    selection: null,
    shapeAnchor: null,
    textCaret: null,
    mode: editor.mode === 'text' ? 'normal' : editor.mode,
  }
}

export function snapshotView(s: RootState): ViewSnapshot {
  return {
    boardIndex: s.editor.boardIndex,
    lastBoardIndex: s.editor.lastBoardIndex,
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
    entry.boardMap === undefined &&
    last.boardMap === undefined &&
    !entry.replacesWorld &&
    !last.replacesWorld &&
    last.coalesceKey === entry.coalesceKey &&
    h.future.length === 0 &&
    entry.updatedAt - last.updatedAt <= windowMs
  ) {
    const merged: HistoryEntry = {
      ...last,
      // The merged entry undoes both changes: name it after the final state.
      label: entry.label,
      updatedAt: entry.updatedAt,
      // Before the first change; after the newest one that changed meta.
      meta: last.meta ?? entry.meta,
      metaOther: entry.metaOther ?? last.metaOther,
    }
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

/** True when a reference names a stat that has an identity: an away stat (`sid`), or a stat >= 1 of `board` (its board before the change) that has one. */
function namesIdentifiedStat(ref: CellRef, board: Board | undefined): boolean {
  if (ref.sid !== undefined) return true
  const i = ref.statIndex
  return i !== undefined && i >= 1 && board?.stats[i]?.id !== undefined
}

/**
 * The inspected cell and an open placement prompt after a world change: the
 * stat they name follows its identity (index and cell; identity.followStatRef),
 * so the Inspector and the Stats list's active row keep showing the same stat
 * through reorders, removals of lower stats, X/Y edits, a Move (lift, then
 * stamp), Cut + Paste and their undo / redo (bb-7). While the stat is out of
 * the world the reference keeps its cell and the stat's identity (`sid`);
 * when its board was deleted, or the change replaced the world
 * (`replacesWorld`: a version restore, or undo / redo / a jump across one)
 * with one that does not hold it, it is on no board (identity.NO_BOARD)
 * until Undo, Redo, a jump, the paste of a Cut or a version restore brings
 * the stat back (c1-4, k1-1). A reference without an identified stat (a
 * cell: Ctrl+click, a Select-tool click, the cursor-follow, a Locate without
 * a stat; or the player, stat 0) has nothing to follow: across a world
 * replacement it keeps its number only on the board shown, together with the
 * view, and names no board (null) on any other one, so the Tile tab and
 * Ctrl+E never take another board's object for it (k2-1). Undo / Redo / a
 * jump move the view to the change's board after their steps: travel()
 * then clears such a cell left on another board (f1-1). `editor` is
 * already board-remapped.
 */
function followEditorStats(editor: RootState['editor'], prevEditor: RootState['editor'], prev: World, next: World, replacesWorld: boolean): RootState['editor'] {
  const ins = editor.inspected
  const pIns = prevEditor.inspected
  const names = (r: { readonly statIndex?: number; readonly sid?: string }): boolean => r.statIndex !== undefined || r.sid !== undefined
  const pBoard = pIns && pIns.boardIndex >= 0 ? prev.boards[pIns.boardIndex] : undefined
  let followed = ins && pIns && names(ins) ? followStatRef(ins, pBoard, next, replacesWorld) : ins
  // No board numbering crosses a world replacement (c2-1): a cell of another board than the one shown is dropped.
  if (replacesWorld && ins !== null && followed === ins && ins.boardIndex !== editor.boardIndex && !namesIdentifiedStat(ins, pBoard)) followed = null
  // On no board (its board was deleted, or the world was replaced without it) the reference must be an away stat (`sid`, no index); anything else is dropped.
  const inspected = followed && followed.boardIndex < 0 && (followed.statIndex !== undefined || followed.sid === undefined) ? null : followed
  const prompt = editor.placementPrompt
  const pPrompt = prevEditor.placementPrompt
  const ref = prompt && pPrompt && names(prompt.ref) ? followStatRef(prompt.ref, prev.boards[pPrompt.ref.boardIndex], next, replacesWorld) : prompt?.ref
  if (inspected === ins && (prompt === null || ref === prompt.ref)) return editor
  // A placement prompt needs its board (changes that remove boards seal it first; this is a guard).
  const placementPrompt = prompt === null || ref === prompt.ref || !ref ? prompt : ref.boardIndex < 0 ? null : { ...prompt, ref }
  return { ...editor, inspected, placementPrompt }
}

/**
 * The state patch for replacing the live world (and optionally meta): bumps
 * doc.rev, recomputes boardRevs, and keeps editor board references valid when
 * the board count changes. Every world replacement goes through here, so it
 * is where new stats get their identity (state/identity.ensureIdentity: the
 * live world always satisfies I1/I2). With `boardMap` (the boards were
 * renumbered: old index → new index or null) the editor references follow
 * their boards (remapEditorBoards) before the range clamp; the inspected stat
 * and a placement prompt's stat follow their identity. `replacesWorld`: the
 * change replaced the whole world and no board numbering connects its two
 * sides (ApplyOptions / HistoryEntry.replacesWorld: a version restore, and
 * undo / redo / a jump across one), so a referenced stat that `next` does
 * not hold goes on no board (identity.followStatRef, k1-1) and an inspected
 * cell of a board other than the one shown is dropped (k2-1; history travel
 * checks it again against the board it shows afterwards, f1-1). Meta is
 * never rewritten here. History is not touched.
 */
export function worldChange(s: RootState, nextIn: World, metaIn: EditorMeta = s.doc.meta, boardMap?: BoardIndexTable, replacesWorld = false): Pick<RootState, 'doc' | 'editor'> {
  const prev = s.doc.world
  if (nextIn === prev) {
    return { doc: metaIn === s.doc.meta ? s.doc : { ...s.doc, meta: metaIn }, editor: s.editor }
  }
  const next = ensureIdentity(prev, nextIn, boardMap)
  const nextMeta = metaIn
  const rev = s.doc.rev + 1
  const boardRevs = nextBoardRevs(prev, next, s.doc.boardRevs, rev)
  const last = Math.max(0, next.boards.length - 1)
  let editor = boardMap ? remapEditorBoards(s.editor, boardMap, next.boards.length, nextMeta) : s.editor
  editor = followEditorStats(editor, s.editor, prev, next, replacesWorld)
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

/**
 * Meta to restore when crossing a history entry (ba-2): the entry's snapshot
 * plus whatever changed in the live meta since the change (non-undoable
 * edits made later: ignored findings, line suppressions, map positions,
 * cursor moves …), renumbered into the entry's board numbering through its
 * boardMap; the origin always stays live (historyMeta.mergeMeta). Entries
 * about stats and programs name identities, which no renumbering touches.
 * Without a snapshot the live meta is kept.
 */
export function restoreMeta(entry: Pick<HistoryEntry, 'meta' | 'metaOther' | 'boardMap'>, live: EditorMeta): EditorMeta {
  const snap = entry.meta
  if (!snap) return live
  const other = entry.metaOther
  if (!other) return { ...snap, origin: live.origin }
  return mergeMeta(snap, other, live, entry.boardMap)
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

  interface Stepped {
    readonly entry: HistoryEntry
    /** Renumbering entry: live board index after the step → index before it (null: the board was not there). */
    readonly back?: BoardIndexTable
    /** The board shown was removed by the step, so the editor now shows a stand-in (the board before it). */
    readonly fellBack: boolean
  }

  /** Move one entry across. */
  const step = (dir: Direction): Stepped | null => {
    const s = get()
    const from = dir === 'undo' ? s.history.past : s.history.future
    const entry = from[from.length - 1]
    if (!entry) return null
    // A renumbering entry: the counter-entry maps the other way, and its board is in the live numbering.
    const back = entry.boardMap ? invertBoardTable(entry.boardMap, entry.world.boards.length) : undefined
    const mapped = back ? (back[entry.boardIndex] ?? null) : entry.boardIndex
    // The affected board does not exist on the live side (undo of "Delete board N" made on board N:
    // the redo shows the board before it): the counter remembers N for the entry made when it is
    // crossed, so the next undo shows board N again (r1-1).
    const counterBoard = entry.counterBoardIndex ?? mapped ?? Math.max(0, entry.boardIndex - 1)
    const counterCounter = entry.counterBoardIndex === undefined && mapped === null ? entry.boardIndex : undefined
    const fellBack = entry.boardMap !== undefined && (entry.boardMap[s.editor.boardIndex] ?? null) === null
    const meta = restoreMeta(entry, s.doc.meta)
    const patch = worldChange(s, entry.world, meta, entry.boardMap, entry.replacesWorld === true)
    const counter: HistoryEntry = {
      label: entry.label,
      world: s.doc.world,
      meta: entry.meta ? s.doc.meta : undefined,
      metaOther: entry.meta ? patch.doc.meta : undefined,
      boardMap: back,
      // Crossing a world replacement the other way replaces the world too.
      replacesWorld: entry.replacesWorld,
      boardIndex: counterBoard,
      counterBoardIndex: counterCounter,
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
    set({ ...patch, history: { ...s.history, ...history } })
    return { entry, back, fellBack }
  }

  /**
   * After undo/redo: switch to the affected board, restore cursor/selection,
   * flash the changed area, say what happened. `toBefore` maps a live board
   * index to its index in `prevWorld` (renumbering steps; null: identity).
   * `fellBack`: the board shown before navigating is a stand-in for a board a
   * step removed, so it never becomes the last board (r1-2).
   */
  const navigate = (
    entry: HistoryEntry,
    prevWorld: World,
    dir: Direction,
    count: number,
    toBefore: ((i: number) => number | null) | null,
    fellBack: boolean,
  ): void => {
    const s = get()
    const last = s.doc.world.boards.length - 1
    const bi = Math.max(0, Math.min(entry.boardIndex, last))
    const keptLast = s.editor.lastBoardIndex
    if (bi !== s.editor.boardIndex) s.editor.switchBoard(bi, { via: 'history' })
    const v = entry.view
    const atView = v.boardIndex === bi
    if (atView) {
      get().editor.setCursor(v.cursor.x, v.cursor.y)
      get().editor.setSelection(v.selection)
    }
    if (fellBack) {
      // The view's own last board when the whole view comes back, else the (renumbered) one from before the step.
      const vl = v.lastBoardIndex
      const fromView = atView && typeof vl === 'number' && vl !== bi && vl >= 0 && vl <= last ? vl : null
      const lastBoardIndex = fromView ?? (keptLast !== null && keptLast !== bi && keptLast <= last ? keptLast : null)
      if (get().editor.lastBoardIndex !== lastBoardIndex) set((st) => ({ editor: { ...st.editor, lastBoardIndex } }))
    }
    // Compare the same board on both sides (a renumbering step moves boards between indices, r1-8).
    const pi = toBefore ? toBefore(bi) : bi
    const rect = pi === null ? null : diffRect(prevWorld.boards[pi], get().doc.world.boards[bi])
    if (rect) get().view.flashRect(bi, rect, dir)
    const verb = dir === 'undo' ? 'Undid' : 'Redid'
    const text = count > 1 ? `${verb} ${count} changes · ${entry.label}` : `${verb}: ${entry.label}`
    get().view.showHud({ text, kind: 'info' })
  }

  /**
   * After Undo / Redo / a jump that crossed a world replacement (k2-1, f1-1):
   * each step kept an inspected cell (no identified stat: a cell, the player)
   * only together with the view it was on (followEditorStats), and navigate()
   * has since moved the view to the change's board. Its number goes with the
   * view, so on any other board than the one shown now it names another
   * board's cell: it is cleared. An identified stat (followed by its identity,
   * or away with its `sid`) is never touched here.
   */
  const keepCellWithView = (): void => {
    const s = get()
    const ins = s.editor.inspected
    if (ins === null || ins.boardIndex === s.editor.boardIndex || namesIdentifiedStat(ins, s.doc.world.boards[ins.boardIndex])) return
    set((st) => (st.editor.inspected === ins ? { editor: { ...st.editor, inspected: null } } : st))
  }

  const travel = (dir: Direction, steps: number): boolean => {
    const before = get().doc.world
    let crossed: HistoryEntry | null = null
    let done = 0
    let toBefore: ((i: number) => number | null) | null = null
    let fellBack = false
    let replaced = false
    for (let i = 0; i < steps; i++) {
      const r = step(dir)
      if (!r) break
      crossed = r.entry
      done++
      if (r.fellBack) fellBack = true
      if (r.entry.replacesWorld) replaced = true
      const back = r.back
      if (back) {
        const prev: ((i: number) => number | null) | null = toBefore
        toBefore = (b: number): number | null => {
          const j = b >= 0 && b < back.length ? (back[b] ?? null) : null
          return j === null || prev === null ? j : prev(j)
        }
      }
    }
    if (!crossed) return false
    navigate(crossed, before, dir, done, toBefore, fellBack)
    if (replaced) keepCellWithView()
    return true
  }

  /** Undo/redo need the editor: on Home the in-memory world is detached and must not change. */
  const inEditor = (): boolean => !isOffEditor(get())

  return {
    ...EMPTY_HISTORY,

    undo() {
      if (!inEditor()) return false
      if (settle()) return true
      if (refuseIfEditLocked(get)) return false
      return travel('undo', 1)
    },

    redo() {
      if (!inEditor() || refuseIfEditLocked(get)) return false
      settle()
      return travel('redo', 1)
    },

    jumpTo(i: number) {
      if (!inEditor() || refuseIfEditLocked(get)) return false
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
