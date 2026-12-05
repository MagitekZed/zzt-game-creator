/**
 * Straight line (UI-SPEC §7.3; L / Shift+3). Named "Straight line" so it is
 * never confused with the Line wall element.
 *
 * State machine:
 *   idle ──down──▶ dragging(anchor = cell)      live ghost along the path + HUD
 *   dragging ──move──▶ dragging (Shift snaps to 0/45/90°)
 *   dragging ──up──▶ idle: one undo step (core drawLine), or refused as a
 *                          whole over the stat budget ("Needs 23 stats · 9 free")
 *   dragging ──cancel/Esc──▶ idle (nothing changed)
 * Connectivity option [Auto · 4 · 8] (Auto = 4 for Line walls). The keyboard
 * two-step (Space, arrows, Space) lives in keyboardDrawing.ts.
 */

import type { CellPos } from '../../../state/types'
import type { ActiveGesture } from '../gesture'
import { beginGesture, endGesture } from '../gesture'
import { clearPreview, refuseIfReadOnly, setPreview } from '../shared'
import type { ToolModule } from '../types'
import { brushHoverPreview } from './pencil'
import { commitLine, linePreview, snapLine } from './shapes'

interface LineDrag extends ActiveGesture {
  anchor: CellPos
  current: CellPos
}

let drag: LineDrag | null = null

function makeDrag(anchor: CellPos): LineDrag {
  const d: LineDrag = {
    anchor,
    current: anchor,
    cancel() {
      if (drag === d) drag = null
      clearPreview()
    },
  }
  return d
}

export const lineCore: ToolModule = {
  id: 'line',

  onPointerDown(ev, ctx) {
    if (refuseIfReadOnly(ctx.getState)) return
    drag = makeDrag(ev.cell)
    beginGesture(drag)
    setPreview(linePreview(ctx.getState, drag.anchor, drag.current))
  },

  onPointerMove(ev, ctx) {
    if (!drag) {
      brushHoverPreview(ctx.getState, ev)
      return
    }
    const next = ev.shift ? snapLine(drag.anchor, ev.cell) : ev.cell
    if (next.x === drag.current.x && next.y === drag.current.y) return
    drag.current = next
    setPreview(linePreview(ctx.getState, drag.anchor, drag.current))
  },

  onPointerUp(ev, ctx) {
    const d = drag
    if (!d) return
    drag = null
    endGesture(d)
    clearPreview()
    const end = ev.shift ? snapLine(d.anchor, ev.cell) : ev.cell
    commitLine(ctx.getState, d.anchor, end)
  },

  onCancel() {
    if (drag) {
      endGesture(drag)
      drag.cancel()
    }
    drag = null
    clearPreview()
  },

  hint: () => 'Drag to draw a straight line · Shift snaps to 45° · keyboard: Space, arrows, Space',
  cursor: () => 'crosshair',
}
