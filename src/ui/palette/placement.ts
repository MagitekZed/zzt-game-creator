/**
 * Palette actions that change the document or editor state (UI-SPEC §9.1):
 * choose an element (with the text-tool and unsafe rules), place the brush
 * at the keyboard cursor (double-click / Shift+Enter), drop a dragged row on
 * a cell, arm the one-shot "move player" pointer, favourites, and the
 * "Recent" tracker (last 12 elements placed).
 *
 * Placement uses core ops through `doc.apply` / the placement-prompt
 * protocol of the editor slice; nothing here re-implements engine rules.
 */

import type { Board, World } from '../../core/model'
import { inBoard } from '../../core/model'
import { E, elementUsesStat, getElement, isTextElement } from '../../core/elements'
import { movePlayer, placeElement, refusalMessage } from '../../core/ops'
import type { EditResult } from '../../core/ops'
import type { AppStore, RootState } from '../../state/store'
import type { Brush, BrushSource } from '../../state/types'
import { elementLabel, isUnsafeElement } from './catalog'
import { toCoreTemplate } from './glyphs'
import { paletteStore } from './paletteStore'

/** Drag-and-drop type of a palette row (value: the element ID in decimal). */
export const ELEMENT_DRAG_TYPE = 'application/x-zgc-element'

/** Max entries in doc.meta.recentElements (§9.1 "last 12 elements placed"). */
export const RECENT_ELEMENT_COUNT = 12

type Get = () => RootState

function replaceBoard(world: World, i: number, board: Board): World {
  if (world.boards[i] === board) return world
  const boards = world.boards.slice()
  boards[i] = board
  return { ...world, boards }
}

/** The core edit that places `brush` at (x, y) on `board`. */
export function placeBrushOnBoard(board: Board, x: number, y: number, brush: Pick<Brush, 'element' | 'colour' | 'stat'>): EditResult {
  if (brush.element === E.PLAYER) return movePlayer(board, x, y)
  return placeElement(board, x, y, brush.element, brush.colour, {
    exactColor: true,
    ...(brush.stat && elementUsesStat(brush.element) ? { template: toCoreTemplate(brush.stat) } : {}),
  })
}

/**
 * Place the current brush at (x, y) of the current board (default: the
 * keyboard cursor). Stat elements follow the placement-prompt setting
 * (§10.4 "Always": doc.begin + update + editor.startPrompt; otherwise one
 * undoable change and the Tile inspector shows the new stat). Refusals
 * (player cell, stat limit, read-only board) show the HUD. Returns true when
 * the board changed.
 */
export function placeBrushAt(get: Get, at?: { x: number; y: number }): boolean {
  const s = get()
  const bi = s.editor.boardIndex
  const board = s.doc.world.boards[bi]
  const { x, y } = at ?? s.editor.cursor
  if (!board || !inBoard(x, y)) return false
  if (board.parseError !== undefined) {
    s.view.showHud({ text: "This board couldn't be read, so it can't be edited.", kind: 'refusal' })
    return false
  }
  const brush = s.editor.brush
  const name = elementLabel(brush.element)
  const result = placeBrushOnBoard(board, x, y, brush)
  if (result.board === board) {
    const refusal = result.report.refused[0]
    if (refusal) s.view.showHud({ text: refusalMessage(refusal.reason, refusal.x, refusal.y), kind: 'refusal' })
    return false
  }
  const label = brush.element === E.PLAYER ? 'Move player' : `Place ${name}`
  const statPlaced = brush.element !== E.PLAYER && elementUsesStat(brush.element)
  if (statPlaced && s.prefs.placementPrompts === 'always') {
    s.doc.begin(label, undefined, { boardIndex: bi })
    get().doc.update((w) => replaceBoard(w, bi, placeBrushOnBoard(w.boards[bi], x, y, brush).board))
    get().editor.startPrompt({ boardIndex: bi, x, y })
  } else {
    s.doc.apply(label, (w) => replaceBoard(w, bi, placeBrushOnBoard(w.boards[bi], x, y, brush).board), { boardIndex: bi })
    if (statPlaced) get().editor.inspect({ boardIndex: bi, x, y }, { auto: true })
  }
  return true
}

/**
 * Choose an element from the palette (§9.1 click / Enter): the brush colour
 * is re-derived from the choice colour (editor.setElement). A text style
 * also switches to the Text tool (§9.1 Text tab).
 */
export function chooseElement(get: Get, element: number, source: BrushSource = 'palette'): void {
  get().editor.setElement(element, source)
  if (isTextElement(element)) get().editor.setTool('text')
}

/** Set the brush to `element` and place it at the keyboard cursor (double-click / Shift+Enter). */
export function chooseAndPlace(get: Get, element: number): boolean {
  get().editor.setElement(element, 'palette')
  return placeBrushAt(get)
}

/** Read a palette row drag (WP2's canvas drop target uses this). */
export function readElementDrag(dt: Pick<DataTransfer, 'getData' | 'types'> | null | undefined): number | null {
  if (!dt || !Array.from(dt.types ?? []).includes(ELEMENT_DRAG_TYPE)) return null
  const n = Number.parseInt(dt.getData(ELEMENT_DRAG_TYPE), 10)
  return Number.isInteger(n) && n >= 0 && n <= 255 ? n : null
}

/**
 * Drop a dragged palette row on cell (x, y) of the current board (§4.6):
 * sets the brush (source 'drop', so it is pushed into the slots) and places
 * it there. Unsafe elements are refused outside Expert mode.
 */
export function dropElementAt(get: Get, element: number, x: number, y: number): boolean {
  if (isUnsafeElement(element) && get().prefs.experience !== 'expert') {
    get().view.showHud({ text: `${elementLabel(element)} can only be placed in Expert mode.`, kind: 'refusal' })
    return false
  }
  get().editor.setElement(element, 'drop')
  return placeBrushAt(get, { x, y })
}

// ---------------------------------------------------------------------------
// Favourites (doc.meta.favourites, non-undoable metadata)
// ---------------------------------------------------------------------------

export function isFavourite(s: RootState, element: number): boolean {
  return s.doc.meta.favourites.includes(element)
}

export function toggleFavourite(get: Get, element: number): void {
  get().doc.setMeta((m) => ({
    ...m,
    favourites: m.favourites.includes(element) ? m.favourites.filter((e) => e !== element) : [...m.favourites, element],
  }))
}

/** Move favourite `element` to position `to` (drag to reorder, Alt+↑/↓). */
export function moveFavourite(get: Get, element: number, to: number): void {
  get().doc.setMeta((m) => {
    const from = m.favourites.indexOf(element)
    if (from < 0) return m
    const list = m.favourites.filter((e) => e !== element)
    const at = Math.max(0, Math.min(list.length, to))
    list.splice(at, 0, element)
    return list.every((e, i) => e === m.favourites[i]) ? m : { ...m, favourites: list }
  })
}

// ---------------------------------------------------------------------------
// One-shot "move player" pointer (§9.1 Player row)
// ---------------------------------------------------------------------------

type StoreLike = Pick<AppStore, 'getState' | 'subscribe'>

let disarmCurrent: ((restore: boolean) => void) | null = null

/** Is the move-player pointer armed? */
export function isMovePlayerArmed(): boolean {
  return disarmCurrent !== null
}

/** Cancel the armed move-player pointer, restoring the previous brush and tool (Esc). */
export function cancelMovePlayer(): boolean {
  if (!disarmCurrent) return false
  disarmCurrent(true)
  return true
}

/**
 * Arm the one-shot "move player" pointer: the brush becomes the Player
 * (WP3's pencil moves stat 0 with it, §7.0.1) and the Pencil is selected.
 * After the player has moved the previous brush and tool come back; Esc
 * (or `cancelMovePlayer`) restores them without moving. Picking another
 * brush disarms it.
 */
export function armMovePlayer(store: StoreLike, opts: { pushLayer?: (close: () => void) => () => void } = {}): () => void {
  if (disarmCurrent) disarmCurrent(false)
  const s = store.getState()
  const prev = { brush: s.editor.brush, slot: s.editor.slotIndex, tool: s.editor.tool }
  const bi = s.editor.boardIndex
  const worldId = s.doc.worldId
  const p0 = s.doc.world.boards[bi]?.stats[0]
  const start = p0 ? { x: p0.x, y: p0.y } : null

  s.editor.setElement(E.PLAYER, 'default')
  store.getState().editor.setTool('pencil')
  store.getState().view.showHud({ text: 'Click where the player should go · Esc cancels', kind: 'info', durationMs: 4000 })
  paletteStore.getState().setMovePlayerArmed(true)

  const restore = (): void => {
    const ed = (): RootState['editor'] => store.getState().editor
    if (prev.slot >= 0) ed().selectSlot(prev.slot)
    if (ed().brush.element === E.PLAYER || prev.slot < 0) {
      const src: BrushSource = prev.brush.source === 'slot' || prev.brush.source === 'pattern' ? prev.brush.source : 'default'
      ed().setBrush(prev.brush, src)
    }
    if (ed().tool !== prev.tool) ed().setTool(prev.tool)
  }
  const moved = (st: RootState): boolean => {
    const p = st.doc.world.boards[bi]?.stats[0]
    return p !== undefined && start !== null && (p.x !== start.x || p.y !== start.y)
  }

  let popLayer: (() => void) | null = null
  let unsubscribe: () => void = () => undefined
  const disarm = (doRestore: boolean): void => {
    if (disarmCurrent !== disarm) return
    disarmCurrent = null
    unsubscribe()
    popLayer?.()
    paletteStore.getState().setMovePlayerArmed(false)
    if (doRestore) restore()
  }
  disarmCurrent = disarm
  unsubscribe = store.subscribe(
    (st) => st,
    (st) => {
      if (st.editor.brush.element !== E.PLAYER || st.editor.boardIndex !== bi || st.doc.worldId !== worldId) disarm(false)
      // Moved: restore once a drag stroke (open transaction) has been committed.
      else if (moved(st) && st.doc.txn === null) disarm(true)
    },
  )
  if (opts.pushLayer) popLayer = opts.pushLayer(() => disarm(true))
  return () => disarm(true)
}

// ---------------------------------------------------------------------------
// Recent elements tracker (§9.1 ★ tab "Recent (last 12 elements placed)")
// ---------------------------------------------------------------------------

/**
 * Is the world change from `prev` to `next` a new edit (not undo/redo/a
 * history jump/a cancelled transaction/a world load)?
 */
export function isNewEdit(prev: RootState, next: RootState): boolean {
  if (prev.doc.worldId !== next.doc.worldId) return false
  const ph = prev.history
  const nh = next.history
  if (ph === nh) return next.doc.txn !== null // live update inside a stroke/transaction
  if (nh.future.length > ph.future.length) return false // undo / jump back
  if (nh.past.length > ph.past.length + 1) return false // jump forward
  if (nh.future.length < ph.future.length) {
    const top = nh.past[nh.past.length - 1]
    const redone = ph.future[ph.future.length - 1]
    if (top && redone && top.ts === redone.ts && top.label === redone.label) return false // redo
  }
  return true
}

/** True when some cell of `next` became `element` (it was something else in `prev`). */
export function boardGainedElement(prev: Board, next: Board, element: number): boolean {
  if (prev === next) return false
  const a = prev.elements
  const b = next.elements
  if (a === b) return false
  for (let i = 0; i < b.length; i++) if (b[i] === element && a[i] !== element) return true
  // Same element, new stat (e.g. a stat placed over a statless tile of the same element is rare; colour-only changes are not placements).
  return false
}

/** The recent list with `element` moved/added to the front (max 12). */
export function pushRecent(list: readonly number[], element: number): number[] {
  return [element, ...list.filter((e) => e !== element)].slice(0, RECENT_ELEMENT_COUNT)
}

const tracked = new WeakSet<object>()

/**
 * Keep doc.meta.recentElements up to date: whenever a new edit makes the
 * brush element appear on a board it is moved to the front. Installed once
 * per store; returns an uninstall function.
 */
export function installRecentTracker(store: StoreLike): () => void {
  if (tracked.has(store)) return () => undefined
  tracked.add(store)
  let prev = store.getState()
  const unsub = store.subscribe(
    (s) => s.doc.world,
    () => {
      const next = store.getState()
      const before = prev
      prev = next
      if (!isNewEdit(before, next)) return
      const element = next.editor.brush.element
      const pw = before.doc.world
      const nw = next.doc.world
      if (pw.boards.length !== nw.boards.length) return
      let gained = false
      for (let i = 0; i < nw.boards.length && !gained; i++) gained = boardGainedElement(pw.boards[i], nw.boards[i], element)
      if (!gained) return
      if (next.doc.meta.recentElements[0] === element) return
      next.doc.setMeta((m) => ({ ...m, recentElements: pushRecent(m.recentElements, element) }))
    },
  )
  return () => {
    unsub()
    tracked.delete(store)
  }
}

/** Display name for HUD/toasts. */
export function elementDisplayName(element: number): string {
  return elementLabel(element) || getElement(element).displayName
}

