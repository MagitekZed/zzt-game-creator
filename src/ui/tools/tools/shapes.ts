/**
 * Straight line and rectangle operations (UI-SPEC §7.3, §7.4) shared by the
 * pointer tools and the keyboard two-step (Space, arrows, Space). Previews
 * and commits call core drawLine / drawRect / fillRect; both are previewable
 * gestures, so they are refused as a whole over the stat budget (§7.0.6).
 */

import { BOARD_HEIGHT, BOARD_WIDTH } from '../../../core/model'
import { E } from '../../../core/elements'
import { drawLine, drawRect, fillRect, linePoints } from '../../../core/ops'
import type { EditResult } from '../../../core/ops'
import type { Board } from '../../../core/model'
import type { Brush, CellPos } from '../../../state/types'
import type { Budget, GetState } from '../shared'
import {
  HUD_PLAYER_BRUSH,
  announceBudgetRefusal,
  budgetLabel,
  budgetOf,
  connectivityFor,
  currentBoard,
  elementName,
  followCursor,
  ghostFrom,
  placeOptions,
  plural,
  refuseIfReadOnly,
  rememberRecentElement,
  replaceComputedBoard,
} from '../shared'
import type { ToolPreview } from '../types'

const sign = (n: number): number => (n > 0 ? 1 : n < 0 ? -1 : 0)

/** Shift-snap for lines (§7.3): 0°, 45° or 90° from the anchor, kept on the board. */
export function snapLine(a: CellPos, c: CellPos): CellPos {
  const dx = c.x - a.x
  const dy = c.y - a.y
  const adx = Math.abs(dx)
  const ady = Math.abs(dy)
  if (adx >= 2 * ady) return { x: c.x, y: a.y }
  if (ady >= 2 * adx) return { x: a.x, y: c.y }
  const roomX = dx > 0 ? BOARD_WIDTH - a.x : a.x - 1
  const roomY = dy > 0 ? BOARD_HEIGHT - a.y : a.y - 1
  const d = Math.min(Math.max(adx, ady), roomX, roomY)
  return { x: a.x + sign(dx) * d, y: a.y + sign(dy) * d }
}

/** Shift = square in cells (§7.4), kept on the board. */
export function snapSquare(a: CellPos, c: CellPos): CellPos {
  const dx = c.x - a.x
  const dy = c.y - a.y
  const roomX = dx >= 0 ? BOARD_WIDTH - a.x : a.x - 1
  const roomY = dy >= 0 ? BOARD_HEIGHT - a.y : a.y - 1
  const d = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), roomX, roomY)
  return { x: a.x + (dx >= 0 ? 1 : -1) * d, y: a.y + (dy >= 0 ? 1 : -1) * d }
}

export function lineCells(a: CellPos, b: CellPos, connectivity: 4 | 8): CellPos[] {
  return linePoints(a.x, a.y, b.x, b.y, connectivity).map(([x, y]) => ({ x, y }))
}

export function rectCells(a: CellPos, b: CellPos, filled: boolean): CellPos[] {
  const x1 = Math.min(a.x, b.x)
  const x2 = Math.max(a.x, b.x)
  const y1 = Math.min(a.y, b.y)
  const y2 = Math.max(a.y, b.y)
  const out: CellPos[] = []
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) if (filled || x === x1 || x === x2 || y === y1 || y === y2) out.push({ x, y })
  return out
}

export function lineResult(board: Board, a: CellPos, b: CellPos, brush: Brush, connectivity: 4 | 8): EditResult {
  return drawLine(board, a.x, a.y, b.x, b.y, brush.element, brush.colour, { connectivity, ...placeOptions(brush) })
}

export function rectResult(board: Board, a: CellPos, b: CellPos, brush: Brush, filled: boolean): EditResult {
  const op = filled ? fillRect : drawRect
  return op(board, a.x, a.y, b.x, b.y, brush.element, brush.colour, placeOptions(brush))
}

function shapePreview(res: EditResult, cells: CellPos[], budget: Budget, prefix: string, labelAt: CellPos): ToolPreview {
  const blocked = budget.short > 0
  const playerRefused = res.report.refused.filter((r) => r.reason === 'player').map((r) => ({ x: r.x, y: r.y }))
  return {
    ghost: blocked ? cells.map((c) => ({ x: c.x, y: c.y })) : ghostFrom(res.board, cells),
    ...(playerRefused.length > 0 ? { refused: playerRefused } : {}),
    label: budgetLabel(budget, prefix),
    labelAt,
    ...(blocked ? { blocked: true } : {}),
  }
}

/** Preview of a straight line from a to b with the current brush (HUD "18 tiles · +18 stats · 37/150"). */
export function linePreview(get: GetState, a: CellPos, b: CellPos): ToolPreview | null {
  const s = get()
  const board = currentBoard(s)
  const brush = s.editor.brush
  if (!board || board.parseError !== undefined) return null
  const cells = lineCells(a, b, connectivityFor(s, brush))
  if (brush.element === E.PLAYER) return { ghost: cells.map((c) => ({ x: c.x, y: c.y })), label: HUD_PLAYER_BRUSH, blocked: true, labelAt: b }
  const res = lineResult(board, a, b, brush, connectivityFor(s, brush))
  return shapePreview(res, cells, budgetOf(board, res), '', b)
}

/** Preview of a rectangle ("12 × 5 · 60 tiles · +60 stats"). */
export function rectPreview(get: GetState, a: CellPos, b: CellPos, filled: boolean): ToolPreview | null {
  const s = get()
  const board = currentBoard(s)
  const brush = s.editor.brush
  if (!board || board.parseError !== undefined) return null
  const cells = rectCells(a, b, filled)
  const w = Math.abs(b.x - a.x) + 1
  const h = Math.abs(b.y - a.y) + 1
  const outline = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h }
  if (brush.element === E.PLAYER) return { outline, label: HUD_PLAYER_BRUSH, blocked: true, labelAt: b }
  const res = rectResult(board, a, b, brush, filled)
  return { ...shapePreview(res, cells, budgetOf(board, res), `${w} × ${h} · `, b), outline }
}

/** Draw the straight line (one undo step). Returns true when the board changed. */
export function commitLine(get: GetState, a: CellPos, b: CellPos): boolean {
  if (refuseIfReadOnly(get)) return false
  const s = get()
  const brush = s.editor.brush
  if (brush.element === E.PLAYER) {
    s.view.showHud({ text: HUD_PLAYER_BRUSH, kind: 'refusal' })
    return false
  }
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  const res = lineResult(board, a, b, brush, connectivityFor(s, brush))
  const budget = budgetOf(board, res)
  if (budget.short > 0) {
    announceBudgetRefusal(get, budget)
    return false
  }
  followCursor(get, b)
  if (res.board === board) return false
  const conn = connectivityFor(s, brush)
  const ok = get().doc.apply(`Line ${plural(budget.tiles, 'tile')} (${elementName(brush.element)})`, (w) => replaceComputedBoard(w, bi, board, res.board, (x) => lineResult(x, a, b, brush, conn).board), {
    boardIndex: bi,
  })
  if (ok) rememberRecentElement(get, brush.element)
  return ok
}

/** Draw the rectangle (one undo step). */
export function commitRect(get: GetState, a: CellPos, b: CellPos, filled: boolean): boolean {
  if (refuseIfReadOnly(get)) return false
  const s = get()
  const brush = s.editor.brush
  if (brush.element === E.PLAYER) {
    s.view.showHud({ text: HUD_PLAYER_BRUSH, kind: 'refusal' })
    return false
  }
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  const res = rectResult(board, a, b, brush, filled)
  const budget = budgetOf(board, res)
  if (budget.short > 0) {
    announceBudgetRefusal(get, budget)
    return false
  }
  followCursor(get, b)
  if (res.board === board) return false
  const w = Math.abs(b.x - a.x) + 1
  const h = Math.abs(b.y - a.y) + 1
  const label = `${filled ? 'Filled rectangle' : 'Rectangle'} ${w}×${h} (${elementName(brush.element)})`
  const ok = get().doc.apply(label, (wld) => replaceComputedBoard(wld, bi, board, res.board, (x) => rectResult(x, a, b, brush, filled).board), { boardIndex: bi })
  if (ok) rememberRecentElement(get, brush.element)
  return ok
}
