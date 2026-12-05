/**
 * Pencil (UI-SPEC §7.1; B / Shift+1).
 *
 * State machine:
 *   idle ──down──▶ stroking (doc.begin; the pressed cell is placed)
 *   stroking ──move──▶ stroking (Bresenham join from the last cell: 4-connected
 *                                for a Line-wall brush, 8 otherwise; each cell once)
 *   stroking ──up──▶ idle (doc.commit "Draw 34 tiles (Solid)"; a single click
 *                          of an Object/Scroll/Passage hands the transaction to
 *                          the placement prompt instead, §10.4)
 *   stroking ──cancel/Esc──▶ idle (doc.cancel: nothing changed)
 *   idle ──Shift+down──▶ stroking along a straight line from the last placed cell
 *   idle ──move──▶ idle (ghost of the brush under the pointer)
 *
 * Options: Affect [Tile · Colour only · Element only]. A Player brush moves
 * the player; dragging moves it continuously from the stroke's start state
 * and only the release counts (§7.0.1). Stat ceiling: cells after the 150th
 * stat are refused with a red X and the HUD (§7.0.6).
 */

import { E } from '../../../core/elements'
import { statAt } from '../../../core/ops'
import { tileIndex } from '../../../core/model'
import type { CellPos } from '../../../state/types'
import { Stroke } from '../gesture'
import { concludePlacement } from '../placementPrompt'
import type { GetState } from '../shared'
import {
  brushUsesStat,
  clearPreview,
  connectivityFor,
  currentBoard,
  elementName,
  followCursor,
  ghostFrom,
  onTopOf,
  placeBrush,
  plural,
  refuseIfReadOnly,
  rememberRecentElement,
  setPreview,
} from '../shared'
import type { ToolContext, ToolModule, ToolPointerEvent } from '../types'

const CLICK_PROMPT: ReadonlySet<number> = new Set([E.OBJECT, E.SCROLL, E.PASSAGE])

/** The last cell a Pencil/Eraser stroke placed, per world + board (Shift+click lines start there). */
let lastPlaced: { worldId: string; boardIndex: number; cell: CellPos } | null = null

export function lastPlacedCell(get: GetState): CellPos | null {
  const s = get()
  if (!lastPlaced || lastPlaced.worldId !== s.doc.worldId || lastPlaced.boardIndex !== s.editor.boardIndex) return null
  return lastPlaced.cell
}

export function rememberLastPlaced(get: GetState, cell: CellPos | null): void {
  if (!cell) return
  const s = get()
  lastPlaced = { worldId: s.doc.worldId, boardIndex: s.editor.boardIndex, cell }
}

export function resetLastPlaced(): void {
  lastPlaced = null
}

/** Ghost of the brush at the hovered cell (or a refused X over the player). */
export function brushHoverPreview(get: GetState, ev: ToolPointerEvent): void {
  if (!ev.inside) {
    clearPreview()
    return
  }
  const s = get()
  const board = currentBoard(s)
  if (!board || board.parseError !== undefined) {
    clearPreview()
    return
  }
  const res = placeBrush(board, ev.cell.x, ev.cell.y, s.editor.brush, s.editor.toolOptions.pencilAffect)
  if (res.report.refused.length > 0) {
    setPreview({ refused: [ev.cell] })
    return
  }
  const onTop = onTopOf(board, ev.cell.x, ev.cell.y, s.editor.brush)
  setPreview({ ghost: ghostFrom(res.board, [ev.cell]), ...(onTop ? { label: `on ${onTop}`, labelAt: ev.cell } : {}) })
}

interface PencilState {
  stroke: Stroke | null
  down: CellPos | null
  moved: boolean
}

const st: PencilState = { stroke: null, down: null, moved: false }

export const pencilCore: ToolModule = {
  id: 'pencil',

  onPointerDown(ev: ToolPointerEvent, ctx: ToolContext): void {
    const get = ctx.getState
    if (refuseIfReadOnly(get)) return
    st.stroke?.cancel()
    const s = get()
    const brush = s.editor.brush
    const affect = s.editor.toolOptions.pencilAffect
    const isPlayer = brush.element === E.PLAYER
    const stroke = new Stroke(get, (b, x, y) => placeBrush(b, x, y, brush, affect), {
      label: (n) => (isPlayer ? 'Move player' : `Draw ${plural(n, 'tile')} (${elementName(brush.element)})`),
      fromBase: isPlayer,
    })
    stroke.begin()
    st.stroke = stroke
    st.down = ev.cell
    st.moved = false
    clearPreview()
    const from = ev.shift && !isPlayer ? lastPlacedCell(get) : null
    if (from) {
      st.moved = true
      stroke.last = from
      stroke.lineTo(ev.cell.x, ev.cell.y, connectivityFor(s, brush))
    } else if (ev.inside) {
      stroke.applyCell(ev.cell.x, ev.cell.y)
    }
  },

  onPointerMove(ev, ctx) {
    const stroke = st.stroke
    if (stroke?.isOpen) {
      if (!ev.inside) return
      if (st.down && (ev.cell.x !== st.down.x || ev.cell.y !== st.down.y)) st.moved = true
      stroke.lineTo(ev.cell.x, ev.cell.y, connectivityFor(ctx.getState()))
      return
    }
    brushHoverPreview(ctx.getState, ev)
  },

  onPointerUp(_ev, ctx) {
    const stroke = st.stroke
    st.stroke = null
    if (!stroke) return
    const get = ctx.getState
    const brush = get().editor.brush
    const last = stroke.last
    rememberLastPlaced(get, last)
    if (last) followCursor(get, last)
    const changed = stroke.changedCount()
    if (!st.moved && last && changed > 0 && CLICK_PROMPT.has(brush.element) && get().editor.toolOptions.pencilAffect === 'tile') {
      const board = currentBoard(get())
      if (board.elements[tileIndex(last.x, last.y)] === brush.element && statAt(board, last.x, last.y) > 0) {
        stroke.handOver()
        rememberRecentElement(get, brush.element)
        concludePlacement(get, { boardIndex: stroke.boardIndex, x: last.x, y: last.y }, brush.element, 'click')
        return
      }
    }
    const committed = stroke.commit()
    if (!committed) return
    rememberRecentElement(get, brush.element)
    if (!st.moved && last && brushUsesStat(brush)) {
      const si = statAt(currentBoard(get()), last.x, last.y)
      if (si > 0) get().editor.inspect({ boardIndex: stroke.boardIndex, x: last.x, y: last.y, statIndex: si }, { auto: true })
    }
  },

  onCancel() {
    st.stroke?.cancel()
    st.stroke = null
    clearPreview()
  },

  hint: () => 'Click to paint · Alt pick · Shift+click line',
  cursor: () => 'crosshair',
}
