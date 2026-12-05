/**
 * Text tool (UI-SPEC §7.8; T / Shift+8, or F4 at the cursor). A click places
 * the caret there and enters Text mode (textMode.ts does the typing); a
 * click while typing moves the caret and starts a new line column.
 */

import { clearPreview, setPreview } from '../shared'
import { enterTextMode } from '../textMode'
import type { ToolModule } from '../types'

export const textCore: ToolModule = {
  id: 'text',

  onPointerDown(ev, ctx) {
    if (!ev.inside) return
    clearPreview()
    enterTextMode(ctx.getState, ev.cell)
  },

  onPointerMove(ev, ctx) {
    if (!ev.inside || ctx.getState().editor.mode === 'text') {
      clearPreview()
      return
    }
    setPreview({ outline: { x: ev.cell.x, y: ev.cell.y, w: 1, h: 1 } })
  },

  onPointerUp() {},

  onCancel() {
    clearPreview()
  },

  hint: (ctx) =>
    ctx.getState().editor.mode === 'text' ? 'Type to write · Enter new line · Alt+A any character · Alt+C text colour · Esc finishes' : 'Click to start typing · F4 types at the cursor',
  cursor: () => 'text',
}
