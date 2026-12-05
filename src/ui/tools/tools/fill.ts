/**
 * Fill (UI-SPEC §7.5; G / Shift+5, again toggles the match mode).
 *
 * - Click = 4-way flood fill with core floodFill: ZZT match (same element
 *   and colour; a start on Empty matches Empty of any colour —
 *   EditorFloodFill) or Same element (colour ignored). Shift+click fills
 *   every matching cell on the board. No 256-cell queue limit; never crosses
 *   or replaces the player.
 * - Previewable: refused as a whole over the stat budget (HUD "Needs 312
 *   stats · 113 free").
 * - Hover preview (Settings, default on): after the pointer rests 150 ms
 *   the region is tinted (ghost cells without glyphs) with "312 tiles" and,
 *   for stat brushes, "+312 stats — 113 free"; blocked when over budget.
 *
 * State machine: idle ──move──▶ waiting(150 ms) ──timer──▶ previewing ──move──▶ waiting
 *                any ──down──▶ fill (one undo step) ──▶ idle
 */

import type { Board } from '../../../core/model'
import { BOARD_TILES, tileIndex } from '../../../core/model'
import { E } from '../../../core/elements'
import { floodFill } from '../../../core/ops'
import type { EditResult } from '../../../core/ops'
import { floodMask } from '../../../state/slices/editor'
import type { Brush, CellPos } from '../../../state/types'
import type { GetState } from '../shared'
import {
  HUD_PLAYER,
  HUD_PLAYER_BRUSH,
  announceBudgetRefusal,
  budgetOf,
  clearPreview,
  currentBoard,
  elementName,
  followCursor,
  isPlayerCell,
  maskCells,
  placeOptions,
  plural,
  refuseIfReadOnly,
  rememberRecentElement,
  replaceBoard,
  setPreview,
  statNeedMessage,
} from '../shared'
import type { ToolModule } from '../types'

export const FILL_PREVIEW_DELAY_MS = 150

export type FillMode = 'zzt' | 'sameElement'

export function fillResult(board: Board, at: CellPos, brush: Brush, mode: FillMode, global: boolean): EditResult {
  return floodFill(board, at.x, at.y, brush.element, brush.colour, mode, { ...placeOptions(brush), ...(global ? { global: true } : {}) })
}

/** Cells a fill from `at` would cover (the region, before placement). */
export function fillRegion(board: Board, at: CellPos, mode: FillMode, global: boolean): Uint8Array {
  if (!global) return floodMask(board, at.x, at.y, mode)
  const i = tileIndex(at.x, at.y)
  const mask = new Uint8Array(BOARD_TILES)
  if (i < 0) return mask
  const el = board.elements[i]
  const col = board.colors[i]
  for (let j = 0; j < BOARD_TILES; j++) {
    if (board.elements[j] !== el) continue
    if (mode === 'sameElement' || el === E.EMPTY || board.colors[j] === col) mask[j] = 1
  }
  return mask
}

/** Fill at a cell with the brush (one undo step). Returns true when the board changed. */
export function fillAt(get: GetState, at: CellPos, opts: { global?: boolean } = {}): boolean {
  if (refuseIfReadOnly(get)) return false
  const s = get()
  const brush = s.editor.brush
  if (brush.element === E.PLAYER) {
    s.view.showHud({ text: HUD_PLAYER_BRUSH, kind: 'refusal' })
    return false
  }
  const board = currentBoard(s)
  if (isPlayerCell(board, at.x, at.y)) {
    s.view.showHud({ text: HUD_PLAYER, kind: 'refusal', why: 'S-PLR-1' })
    return false
  }
  const bi = s.editor.boardIndex
  const res = fillResult(board, at, brush, s.editor.toolOptions.fillMode, opts.global === true)
  const budget = budgetOf(board, res)
  if (budget.short > 0) {
    announceBudgetRefusal(get, budget)
    return false
  }
  followCursor(get, at)
  if (res.board === board) return false
  const ok = get().doc.apply(`Fill ${plural(budget.tiles, 'tile')} (${elementName(brush.element)})`, (w) => replaceBoard(w, bi, res.board), { boardIndex: bi })
  if (ok) rememberRecentElement(get, brush.element)
  return ok
}

/** Publish the fill hover preview for `at` now (the tool calls it after the 150 ms rest). */
export function publishFillPreview(get: GetState, at: CellPos, global: boolean): void {
  const s = get()
  const board = currentBoard(s)
  const brush = s.editor.brush
  if (!board || board.parseError !== undefined || brush.element === E.PLAYER || isPlayerCell(board, at.x, at.y)) {
    clearPreview()
    return
  }
  const mode = s.editor.toolOptions.fillMode
  const region = maskCells(fillRegion(board, at, mode, global))
  const res = fillResult(board, at, brush, mode, global)
  const b = budgetOf(board, res)
  const blocked = b.short > 0
  let label = plural(region.length, 'tile')
  if (blocked) label += ` · ${statNeedMessage(b.need, b.free)}`
  else if (b.need > 0) label += ` · +${b.need} stats — ${b.free} free`
  setPreview({ ghost: region.map((c) => ({ x: c.x, y: c.y })), label, labelAt: at, ...(blocked ? { blocked: true } : {}) })
}

let timer: ReturnType<typeof setTimeout> | null = null

function clearTimer(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

export const fillCore: ToolModule = {
  id: 'fill',

  onPointerDown(ev, ctx) {
    clearTimer()
    clearPreview()
    if (!ev.inside) return
    fillAt(ctx.getState, ev.cell, { global: ev.shift })
  },

  onPointerMove(ev, ctx) {
    clearTimer()
    clearPreview()
    if (!ev.inside || ev.buttons !== 0 || !ctx.getState().prefs.fillHoverPreview) return
    const at = ev.cell
    const global = ev.shift
    timer = setTimeout(() => {
      timer = null
      publishFillPreview(ctx.getState, at, global)
    }, FILL_PREVIEW_DELAY_MS)
  },

  onPointerUp() {},

  onCancel() {
    clearTimer()
    clearPreview()
  },

  hint: (ctx) =>
    `Click to fill (${ctx.getState().editor.toolOptions.fillMode === 'zzt' ? 'ZZT match' : 'same element'}) · Shift+click fills every match`,
  cursor: () => 'crosshair',
}
