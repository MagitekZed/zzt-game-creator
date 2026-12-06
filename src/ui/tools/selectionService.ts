/**
 * Selection service (UI-SPEC §8.1–§8.3, §7.5–§7.6, WP3): bitmask selection
 * building (replace / add / subtract, flood, similar, all), the operations on
 * a selection (delete, fill with brush, random fill, outline, recolour) and
 * the float life cycle helpers (move, duplicate, nudge, commit with
 * feedback, float keys T / U / Enter / Space / Del).
 *
 * Multi-cell operations are atomic: they run on a copy of the board with
 * core placeElement / eraseTile semantics (shared.placeBrush / eraseAt) and
 * are refused as a whole when they would need more stats than are free
 * (§7.0.6). Each is ONE undoable change.
 */

import type { Board } from '../../core/model'
import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, tileIndex } from '../../core/model'
import { deleteRegion } from '../../core/ops'
import type { EditResult, Refusal, RemovedStat } from '../../core/ops'
import { E } from '../../core/elements'
import { floodMask, rectSelection, selectionFromMask, similarMask } from '../../state/slices/editor'
import type { KeyEventLike } from '../../state/commands'
import type { Brush, CellPos, Selection } from '../../state/types'
import { floatWithoutStats, planStamp } from './floatOps'
import type { StampNotice } from './floatOps'
import { ensureToolsLayer, registerToolsLayerHandler } from './keyLayer'
import type { Budget, GetState } from './shared'
import {
  announceBudgetRefusal,
  budgetOf,
  currentBoard,
  elementName,
  eraseColour,
  maskCells,
  placeBrush,
  plural,
  refuseIfReadOnly,
  replaceComputedBoard,
} from './shared'

export type SelectMode = 'replace' | 'add' | 'subtract'

// ---------------------------------------------------------------------------
// Building selections
// ---------------------------------------------------------------------------

/** Combine `mask` with the current selection (§7.6 Replace / Add / Subtract). */
export function combineSelection(current: Selection | null, mask: Uint8Array, mode: SelectMode, anchor?: CellPos): Selection | null {
  let out: Uint8Array
  if (mode === 'replace' || !current) {
    if (mode === 'subtract') return current
    out = mask.slice()
  } else {
    out = current.mask.slice()
    for (let i = 0; i < BOARD_TILES; i++) {
      if (!mask[i]) continue
      out[i] = mode === 'add' ? 1 : 0
    }
  }
  const sel = selectionFromMask(out, anchor)
  return sel.count > 0 ? sel : null
}

export function rectMask(a: CellPos, b: CellPos): Uint8Array {
  return rectSelection(a, b).mask
}

export function selectAll(get: GetState): void {
  get().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: BOARD_WIDTH, y: BOARD_HEIGHT }))
}

export function selectSimilarAt(get: GetState, at: CellPos = get().editor.cursor, mode: SelectMode = 'replace'): void {
  const board = currentBoard(get())
  if (!board) return
  get().editor.setSelection(combineSelection(get().editor.selection, similarMask(board, at.x, at.y), mode))
}

export function selectFloodAt(get: GetState, at: CellPos = get().editor.cursor, mode: SelectMode = 'replace'): void {
  const board = currentBoard(get())
  if (!board) return
  get().editor.setSelection(combineSelection(get().editor.selection, floodMask(board, at.x, at.y, 'zzt'), mode))
}

/** Boundary cells of a mask: selected cells with a 4-neighbour outside the mask or the board (§7.6 Outline). */
export function outlineMask(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(BOARD_TILES)
  for (let i = 0; i < BOARD_TILES; i++) {
    if (!mask[i]) continue
    const x = i % BOARD_WIDTH
    const y = Math.floor(i / BOARD_WIDTH)
    const edge =
      x === 0 || x === BOARD_WIDTH - 1 || y === 0 || y === BOARD_HEIGHT - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - BOARD_WIDTH] || !mask[i + BOARD_WIDTH]
    if (edge) out[i] = 1
  }
  return out
}

/** "12 × 5 · 60 cells · 4 stats" (§7.6 options-bar readout). */
export function selectionSummary(board: Board, sel: Selection): string {
  const b = sel.bounds
  if (!b) return ''
  let stats = 0
  for (let i = 1; i < board.stats.length; i++) {
    const ti = tileIndex(board.stats[i].x, board.stats[i].y)
    if (ti >= 0 && sel.mask[ti]) stats++
  }
  return `${b.w} × ${b.h} · ${plural(sel.count, 'cell')} · ${plural(stats, 'stat')}`
}

// ---------------------------------------------------------------------------
// Operations on cells
// ---------------------------------------------------------------------------

/** Apply a per-cell op to every cell in order (atomic: the caller decides from the combined report). */
export function applyCells(board: Board, cells: readonly CellPos[], op: (b: Board, c: CellPos, k: number) => EditResult): EditResult {
  let b = board
  const added: number[] = []
  const removed: RemovedStat[] = []
  const refused: Refusal[] = []
  cells.forEach((c, k) => {
    const r = op(b, c, k)
    b = r.board
    // Indices refer to the intermediate boards; only the counts are used.
    added.push(...r.report.addedStats)
    removed.push(...r.report.removedStats)
    refused.push(...r.report.refused)
  })
  return { board: b, report: { removedStats: removed, addedStats: added, codeMoves: [], linksCut: [], refused } }
}

interface CellsOpResult {
  readonly applied: boolean
  readonly budget: Budget
}

/** Run an atomic multi-cell op on the current board as one undoable change; refuse it when over the stat budget. */
function commitCellsOp(get: GetState, label: (b: Budget) => string, run: (board: Board) => EditResult): CellsOpResult | null {
  if (refuseIfReadOnly(get)) return null
  const s = get()
  const bi = s.editor.boardIndex
  const before = currentBoard(s)
  const res = run(before)
  const budget = budgetOf(before, res)
  if (budget.short > 0) {
    announceBudgetRefusal(get, budget)
    return { applied: false, budget }
  }
  if (res.board === before) return { applied: false, budget }
  const applied = get().doc.apply(label(budget), (w) => replaceComputedBoard(w, bi, before, res.board, (b) => run(b).board), { boardIndex: bi })
  return { applied, budget }
}

function selectionOrHud(get: GetState): Selection | null {
  const sel = get().editor.selection
  if (!sel || !sel.bounds) {
    get().view.showHud({ text: 'Select some tiles first (V, then drag).', kind: 'info' })
    return null
  }
  return sel
}

/** Delete (§8.2): erase semantics on every masked cell; the player is skipped. */
export function deleteSelection(get: GetState, sel: Selection | null = get().editor.selection, label?: string): boolean {
  if (!sel || !sel.bounds) return false
  const r = commitCellsOp(
    get,
    () => label ?? `Delete ${sel.bounds?.w}×${sel.bounds?.h}`,
    (board) => {
      const colour = eraseColour(get())
      const res = deleteRegion(board, sel.bounds as NonNullable<Selection['bounds']>, colour === undefined ? { mask: sel.mask } : { mask: sel.mask, color: colour })
      return { board: res.board, report: res.report }
    },
  )
  return r?.applied ?? false
}

/** Fill selection (§8.2 F): the brush into every masked cell, atomic budget check. */
export function fillSelection(get: GetState, brush: Brush = get().editor.brush): boolean {
  const sel = selectionOrHud(get)
  if (!sel) return false
  if (refuseIfPlayerBrush(get, brush)) return false
  const cells = maskCells(sel.mask)
  const r = commitCellsOp(
    get,
    (b) => `Fill ${plural(b.tiles, 'tile')} (${elementName(brush.element)})`,
    (board) => applyCells(board, cells, (b, c) => placeBrush(b, c.x, c.y, brush)),
  )
  return r?.applied ?? false
}

/** Outline (§7.6, KevEdit e): the brush on the mask's 4-neighbour boundary cells. */
export function outlineSelection(get: GetState, brush: Brush = get().editor.brush): boolean {
  const sel = selectionOrHud(get)
  if (!sel) return false
  if (refuseIfPlayerBrush(get, brush)) return false
  const cells = maskCells(outlineMask(sel.mask))
  const r = commitCellsOp(
    get,
    (b) => `Outline ${plural(b.tiles, 'tile')} (${elementName(brush.element)})`,
    (board) => applyCells(board, cells, (b, c) => placeBrush(b, c.x, c.y, brush)),
  )
  return r?.applied ?? false
}

/** Recolour with the brush colour (§4.7): Pencil "Colour only" on every masked cell. */
export function recolourSelection(get: GetState, brush: Brush = get().editor.brush): boolean {
  const sel = selectionOrHud(get)
  if (!sel) return false
  const cells = maskCells(sel.mask)
  const r = commitCellsOp(
    get,
    (b) => `Recolour ${plural(b.tiles, 'tile')}`,
    (board) => applyCells(board, cells, (b, c) => placeBrush(b, c.x, c.y, brush, 'colour')),
  )
  return r?.applied ?? false
}

/** Brushes random fill draws from: slots 6, 7, 8, 9, 0 (the first five slots) that hold a brush (§7.5). */
export function randomFillBrushes(get: GetState): Brush[] {
  return get()
    .editor.slots.slice(0, 5)
    .filter((b): b is Brush => b !== null)
}

/**
 * Random fill (§7.5, KevEdit F): each cell of the selection (or of the flood
 * region at the cursor) gets a uniformly random brush from slots 6–0.
 */
export function randomFill(get: GetState, rng: () => number = Math.random): boolean {
  const brushes = randomFillBrushes(get).filter((b) => b.element !== E.PLAYER)
  if (brushes.length === 0) {
    get().view.showHud({ text: 'Random fill uses the brushes in slots 6–0, and they are empty. Pick some tiles first.', kind: 'info' })
    return false
  }
  const s = get()
  const sel = s.editor.selection
  const board = currentBoard(s)
  const mask = sel?.bounds ? sel.mask : floodMask(board, s.editor.cursor.x, s.editor.cursor.y, s.editor.toolOptions.fillMode)
  const cells = maskCells(mask)
  const picks = cells.map(() => brushes[Math.min(brushes.length - 1, Math.floor(rng() * brushes.length))])
  const r = commitCellsOp(
    get,
    (b) => `Random fill ${plural(b.tiles, 'tile')}`,
    (b0) => applyCells(b0, cells, (b, c, k) => placeBrush(b, c.x, c.y, picks[k])),
  )
  return r?.applied ?? false
}

function refuseIfPlayerBrush(get: GetState, brush: Brush): boolean {
  if (brush.element !== E.PLAYER) return false
  get().view.showHud({ text: 'Each board has exactly one player — click with the Pencil to move it.', kind: 'refusal' })
  return true
}

// ---------------------------------------------------------------------------
// Float life cycle (§8.2–§8.3)
// ---------------------------------------------------------------------------

/** Move (M / m / drag inside): lift the selection into a float. */
export function moveSelection(get: GetState): boolean {
  if (refuseIfReadOnly(get)) return false
  if (!get().editor.selection) return false
  const ok = get().editor.liftFloat()
  if (ok) ensureToolsLayer(get)
  return ok
}

/** Duplicate (Ctrl+D / Alt+drag inside): a float of a copy offset +1,+1. */
export function duplicateSelection(get: GetState): boolean {
  if (refuseIfReadOnly(get)) return false
  if (!get().editor.selection) return false
  const ok = get().editor.liftFloat({ copy: true })
  if (ok) ensureToolsLayer(get)
  return ok
}

/** Alt+arrows: move the float, or lift the selection and move it (§8.2). */
export function nudgeSelection(get: GetState, dx: number, dy: number): boolean {
  if (get().editor.float) {
    get().editor.moveFloat(dx, dy)
    return true
  }
  if (!moveSelection(get)) return false
  get().editor.moveFloat(dx, dy)
  return true
}

/**
 * Commit the float with feedback (Enter / Space / click outside): when the
 * stat budget refuses it, the HUD explains and a toast offers "Paste only
 * tiles without stats" (§8.4).
 */
export function commitFloatChecked(get: GetState): boolean {
  const s = get()
  const f = s.editor.float
  if (!f) return false
  const board = s.doc.world.boards[f.boardIndex]
  const plan = board ? planStamp(board, f, s.doc.worldId) : null
  if (plan && !plan.ok && plan.reason === 'budget') {
    s.view.showHud({ text: plan.message, kind: 'refusal', why: 'S-CNT-3' })
    s.view.toast({
      id: 'zgc.tools.floatBudget',
      kind: 'warning',
      message: `${plan.message}. The paste was not placed.`,
      actions: [{ label: 'Paste only tiles without stats', run: () => commitFloatWithoutStats(get) }],
    })
    return false
  }
  const ok = get().editor.commitFloat()
  if (ok && plan?.ok) announceStampNotices(get, plan.notices)
  return ok
}

/** Toasts with actions after a successful stamp (player not copied, shared code; §8.4). */
function announceStampNotices(get: GetState, notices: readonly StampNotice[]): void {
  for (const n of notices) get().view.toast({ kind: 'info', message: n.message, ...(n.action ? { actions: [n.action] } : {}) })
}

/** "Paste only tiles without stats": drop the stat cells from the float and commit (§8.4). */
export function commitFloatWithoutStats(get: GetState): boolean {
  const f = get().editor.float
  if (!f) return false
  const stripped = floatWithoutStats(f)
  if (!stripped) return false
  get().editor.setFloat(stripped)
  return get().editor.commitFloat()
}

/**
 * Del with a float: a pasted / duplicated float is discarded; a moved float
 * is deleted (its source stays erased) as one undo step.
 */
export function deleteFloat(get: GetState): boolean {
  const f = get().editor.float
  if (!f) return false
  if (f.origin !== 'move') return get().editor.cancelFloat()
  get().editor.setFloat(null)
  if (get().doc.txn) {
    get().doc.relabel(`Delete ${f.clip.w}×${f.clip.h}`)
    get().doc.commit()
  }
  return true
}

function floatKey(ev: KeyEventLike, get: GetState): boolean {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) return false
  const f = get().editor.float
  if (!f) return false
  switch (ev.key) {
    case 'Enter':
    case ' ':
      if (!ev.repeat) commitFloatChecked(get)
      return true
    case 'Delete':
    case 'Backspace':
      deleteFloat(get)
      return true
    default:
      break
  }
  const k = ev.key.toLowerCase()
  if (k === 't') {
    if (!ev.repeat) get().editor.setFloatOption('skipEmpty', !f.skipEmpty)
    return true
  }
  if (k === 'u') {
    if (!ev.repeat) get().editor.setFloatOption('underMode', f.underMode === 'keep' ? 'destination' : 'keep')
    return true
  }
  return false
}

registerToolsLayerHandler({
  id: 'float',
  priority: 0,
  active: (s) => s.editor.float !== null,
  onKey: floatKey,
})
