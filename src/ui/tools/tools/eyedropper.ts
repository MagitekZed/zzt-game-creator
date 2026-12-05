/**
 * Eyedropper (UI-SPEC §7.7; I / Shift+7, or hold Alt with a paint tool).
 * Click picks the tile and its stat template (cycle, P1–P3, step, code by
 * value with its source note) into the brush and pushes a slot (editor
 * pickTile, §6.1 eyedropper reversal for $FE tiles). Alt+Shift+click (or the
 * option "Colour only") picks the colour only. After a pick the tool returns
 * to the Pencil (once the 400 ms double-click window has passed) unless
 * Settings › "Stay on eyedropper". Double-click on an Object/Scroll opens its code.
 */

import { clearPreview, currentBoard, elementName, setPreview, switchToolFromTool } from '../shared'
import type { ToolModule } from '../types'
import { DOUBLE_CLICK_MS, openCodeAt, pickAt } from './common'
import type { GetState } from '../shared'
import { tileIndex } from '../../../core/model'

let returnTimer: ReturnType<typeof setTimeout> | null = null

function clearReturn(): void {
  if (returnTimer !== null) clearTimeout(returnTimer)
  returnTimer = null
}

/** Return to the Pencil after a pick — after the double-click window, so a double-click can still open code. */
function scheduleReturn(get: GetState): void {
  clearReturn()
  if (get().prefs.stayOnEyedropper) return
  returnTimer = setTimeout(() => {
    returnTimer = null
    if (get().editor.tool === 'eyedropper') switchToolFromTool(get, 'pencil')
  }, DOUBLE_CLICK_MS)
}

export const eyedropperCore: ToolModule = {
  id: 'eyedropper',

  onPointerDown(ev, ctx) {
    const get = ctx.getState
    if (!ev.inside) return
    if ((ev.clickCount ?? 1) >= 2 && openCodeAt(get, ev.cell.x, ev.cell.y)) {
      clearReturn()
      return
    }
    const colourOnly = get().editor.toolOptions.eyedropperMode === 'colour' || (ev.alt && ev.shift)
    pickAt(get, ev.cell.x, ev.cell.y, colourOnly)
    scheduleReturn(get)
  },

  onPointerMove(ev, ctx) {
    if (!ev.inside) {
      clearPreview()
      return
    }
    const board = currentBoard(ctx.getState())
    const i = tileIndex(ev.cell.x, ev.cell.y)
    if (!board || i < 0) return
    setPreview({ outline: { x: ev.cell.x, y: ev.cell.y, w: 1, h: 1 }, label: elementName(board.elements[i]), labelAt: ev.cell })
  },

  onPointerUp() {},

  onCancel() {
    clearPreview()
  },

  hint: () => 'Click to pick up a tile · Alt+Shift+click picks the colour only · Insert picks at the cursor',
  cursor: () => 'copy',
}
