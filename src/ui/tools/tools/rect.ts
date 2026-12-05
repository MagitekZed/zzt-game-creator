/**
 * Rectangle (UI-SPEC §7.4; R / Shift+4, again toggles Outline/Filled).
 *
 * State machine (as the Straight line):
 *   idle ──down──▶ dragging(anchor)   ghost + "12 × 5 · 60 tiles · +60 stats"
 *   dragging ──move──▶ dragging       Shift = square; Alt inverts Outline/Filled for this drag
 *   dragging ──up──▶ idle             one undo step (core drawRect / fillRect) or refused as a whole
 *   dragging ──cancel/Esc──▶ idle
 */

import type { CellPos } from '../../../state/types'
import type { ActiveGesture } from '../gesture'
import { beginGesture, endGesture } from '../gesture'
import type { GetState } from '../shared'
import { clearPreview, refuseIfReadOnly, setPreview } from '../shared'
import type { ToolModule, ToolPointerEvent } from '../types'
import { brushHoverPreview } from './pencil'
import { commitRect, rectPreview, snapSquare } from './shapes'

interface RectDrag extends ActiveGesture {
  anchor: CellPos
  current: CellPos
  filled: boolean
}

let drag: RectDrag | null = null

function filledFor(get: GetState, ev: ToolPointerEvent): boolean {
  const filled = get().editor.toolOptions.rectFilled
  return ev.alt ? !filled : filled
}

export const rectCore: ToolModule = {
  id: 'rect',

  onPointerDown(ev, ctx) {
    if (refuseIfReadOnly(ctx.getState)) return
    const d: RectDrag = {
      anchor: ev.cell,
      current: ev.cell,
      filled: ctx.getState().editor.toolOptions.rectFilled,
      cancel() {
        if (drag === d) drag = null
        clearPreview()
      },
    }
    drag = d
    beginGesture(d)
    setPreview(rectPreview(ctx.getState, d.anchor, d.current, d.filled))
  },

  onPointerMove(ev, ctx) {
    const d = drag
    if (!d) {
      brushHoverPreview(ctx.getState, ev)
      return
    }
    const next = ev.shift ? snapSquare(d.anchor, ev.cell) : ev.cell
    const filled = filledFor(ctx.getState, ev)
    if (next.x === d.current.x && next.y === d.current.y && filled === d.filled) return
    d.current = next
    d.filled = filled
    setPreview(rectPreview(ctx.getState, d.anchor, d.current, d.filled))
  },

  onPointerUp(ev, ctx) {
    const d = drag
    if (!d) return
    drag = null
    endGesture(d)
    clearPreview()
    const end = ev.shift ? snapSquare(d.anchor, ev.cell) : ev.cell
    commitRect(ctx.getState, d.anchor, end, filledFor(ctx.getState, ev))
  },

  onCancel() {
    if (drag) {
      endGesture(drag)
      drag.cancel()
    }
    drag = null
    clearPreview()
  },

  hint: (ctx) =>
    `Drag corner to corner · ${ctx.getState().editor.toolOptions.rectFilled ? 'Filled' : 'Outline'} · Shift square · Alt inverts · keyboard: Space, arrows, Space`,
  cursor: () => 'crosshair',
}
