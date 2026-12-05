/**
 * Eraser (UI-SPEC §7.2; E / Shift+2). Click/drag erases with ZZT's erase
 * (core eraseTile, §7.0.5): a non-player stat is removed (its Under shows
 * through), then the cell becomes Empty keeping its colour byte, or `$00`
 * with Settings › "Erase leaves: Empty $00". The player's cell is skipped
 * (HUD; over it the cursor is not-allowed with a red outline). Shift+click
 * erases a straight line from the last cell. One stroke = one transaction,
 * like the Pencil (same state machine, no placement prompt).
 */

import { pointerStore } from '../../../state/slices/pointer'
import type { CellPos } from '../../../state/types'
import { Stroke } from '../gesture'
import type { GetState } from '../shared'
import { clearPreview, currentBoard, eraseAt, eraseColour, followCursor, isPlayerCell, plural, refuseIfReadOnly, setPreview } from '../shared'
import type { ToolContext, ToolModule, ToolPointerEvent } from '../types'
import { toolPreviewStore } from '../types'
import { lastPlacedCell, rememberLastPlaced } from './pencil'

interface EraserState {
  stroke: Stroke | null
}

const st: EraserState = { stroke: null }

function overPlayer(get: GetState, c: CellPos | null): boolean {
  if (!c) return false
  const board = currentBoard(get())
  return board ? isPlayerCell(board, c.x, c.y) : false
}

export const eraserCore: ToolModule = {
  id: 'eraser',

  onPointerDown(ev: ToolPointerEvent, ctx: ToolContext): void {
    const get = ctx.getState
    if (refuseIfReadOnly(get)) return
    st.stroke?.cancel()
    const colour = eraseColour(get())
    const stroke = new Stroke(get, (b, x, y) => eraseAt(b, x, y, colour), { label: (n) => `Erase ${plural(n, 'tile')}` })
    stroke.begin()
    st.stroke = stroke
    clearPreview()
    const from = ev.shift ? lastPlacedCell(get) : null
    if (from) {
      stroke.last = from
      stroke.lineTo(ev.cell.x, ev.cell.y, 8)
    } else if (ev.inside) {
      stroke.applyCell(ev.cell.x, ev.cell.y)
    }
  },

  onPointerMove(ev, ctx) {
    const stroke = st.stroke
    if (stroke?.isOpen) {
      if (ev.inside) stroke.lineTo(ev.cell.x, ev.cell.y, 8)
      return
    }
    if (!ev.inside) {
      clearPreview()
      return
    }
    if (overPlayer(ctx.getState, ev.cell)) {
      setPreview({ refused: [ev.cell] })
      toolPreviewStore.getState().setCursor('not-allowed')
    } else {
      setPreview({ ghost: [{ x: ev.cell.x, y: ev.cell.y }] })
      toolPreviewStore.getState().setCursor('default')
    }
  },

  onPointerUp(_ev, ctx) {
    const stroke = st.stroke
    st.stroke = null
    if (!stroke) return
    const get = ctx.getState
    rememberLastPlaced(get, stroke.last)
    if (stroke.last) followCursor(get, stroke.last)
    stroke.commit()
  },

  onCancel() {
    st.stroke?.cancel()
    st.stroke = null
    clearPreview()
    if (toolPreviewStore.getState().cursor === 'not-allowed') toolPreviewStore.getState().setCursor('default')
  },

  hint: () => 'Click to erase · Shift+click erases a line · Del erases at the cursor',
  cursor: (ctx) => (overPlayer(ctx.getState, pointerStore.getState().hover) ? 'not-allowed' : 'cell'),
}
