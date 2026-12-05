/**
 * Hand (UI-SPEC §7.9; H / Shift+9): drag pans the canvas well
 * (view.setScroll, CSS px). With `clientX/clientY` on the events the pan is
 * pixel-exact; without them it pans in whole cells, keeping the grabbed cell
 * under the pointer. Space+drag and middle-drag panning with any tool are
 * WP2's (CanvasInputController).
 */

import type { CellPos } from '../../../state/types'
import type { ToolModule } from '../types'
import { toolPreviewStore } from '../types'

interface Pan {
  readonly cell: CellPos
  readonly clientX?: number
  readonly clientY?: number
  readonly scroll: { readonly x: number; readonly y: number }
}

let pan: Pan | null = null

/** CSS size of one board cell at the current zoom (8×14 device px per cell × zoom step ÷ DPR). */
export function cellCssSize(zoomStep: number): { w: number; h: number } {
  const dpr = typeof globalThis.devicePixelRatio === 'number' && globalThis.devicePixelRatio > 0 ? globalThis.devicePixelRatio : 1
  return { w: (8 * zoomStep) / dpr, h: (14 * zoomStep) / dpr }
}

export const handCore: ToolModule = {
  id: 'hand',

  onPointerDown(ev, ctx) {
    const s = ctx.getState()
    pan = {
      cell: ev.cell,
      ...(ev.clientX !== undefined && ev.clientY !== undefined ? { clientX: ev.clientX, clientY: ev.clientY } : {}),
      scroll: s.view.scroll,
    }
    toolPreviewStore.getState().setCursor('grabbing')
  },

  onPointerMove(ev, ctx) {
    const p = pan
    if (!p) return
    const v = ctx.getState().view
    if (p.clientX !== undefined && p.clientY !== undefined && ev.clientX !== undefined && ev.clientY !== undefined) {
      v.setScroll(Math.round(p.scroll.x - (ev.clientX - p.clientX)), Math.round(p.scroll.y - (ev.clientY - p.clientY)))
      return
    }
    // Cell fallback: the grabbed cell stays under the pointer.
    const dx = p.cell.x - ev.cell.x
    const dy = p.cell.y - ev.cell.y
    if (dx === 0 && dy === 0) return
    const size = cellCssSize(v.zoomStep)
    v.setScroll(Math.round(v.scroll.x + dx * size.w), Math.round(v.scroll.y + dy * size.h))
  },

  onPointerUp() {
    pan = null
    toolPreviewStore.getState().setCursor('default')
  },

  onCancel() {
    if (pan) toolPreviewStore.getState().setCursor('default')
    pan = null
  },

  hint: () => 'Drag to pan · Space+drag or middle-drag pans with any tool',
  cursor: () => (pan ? 'grabbing' : 'grab'),
}
