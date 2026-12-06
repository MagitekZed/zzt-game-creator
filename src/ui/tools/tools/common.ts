/**
 * Pointer handling shared by every tool (UI-SPEC §4.6, §8.3), wrapped around
 * each tool module by `withCommon`:
 *
 * - MMB is ignored (WP2 pans); RMB follows Settings › Right mouse button:
 *   'erase' runs an Eraser stroke, 'pick' picks the tile (zedit2), 'menu'
 *   leaves it to WP2's context menu.
 * - Ctrl+LMB moves the keyboard cursor there and inspects; it never applies
 *   the tool. Ctrl+double-click on an Object/Scroll opens its code.
 * - While a float exists: pressing inside it drags it; pressing outside
 *   commits it (and does not apply the tool).
 * - Alt+LMB on paint tools is a temporary eyedropper (tile + stat template;
 *   Alt+Shift: colour only) and the tool stays.
 * - Double-clicks are detected from `clickCount` or from two presses on the
 *   same cell within 400 ms; the tool sees `clickCount: 2`.
 * - Every handler is guarded: tools never throw into the canvas.
 */

import { E } from '../../../core/elements'
import { statAt } from '../../../core/ops'
import { tileIndex } from '../../../core/model'
import type { ToolId } from '../../../state/types'
import { revealRightDock } from '../../shell/dockAccess'
import { commitFloatChecked } from '../selectionService'
import type { GetState } from '../shared'
import { currentBoard, guard } from '../shared'
import type { ToolContext, ToolModule, ToolPointerEvent } from '../types'

const PAINT_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['pencil', 'eraser', 'line', 'rect', 'fill', 'text'])

export const DOUBLE_CLICK_MS = 400

interface LastDown {
  readonly x: number
  readonly y: number
  readonly t: number
  readonly count: number
}

let lastDown: LastDown | null = null

/** Click count of a primary press (2 = double-click). */
export function clickCountOf(ev: ToolPointerEvent): number {
  if (ev.clickCount !== undefined && ev.clickCount > 0) {
    lastDown = { x: ev.cell.x, y: ev.cell.y, t: ev.timeStamp, count: ev.clickCount }
    return ev.clickCount
  }
  const prev = lastDown
  const count = prev && prev.x === ev.cell.x && prev.y === ev.cell.y && ev.timeStamp - prev.t <= DOUBLE_CLICK_MS ? prev.count + 1 : 1
  lastDown = { x: ev.cell.x, y: ev.cell.y, t: ev.timeStamp, count }
  return count
}

export function resetClickTracking(): void {
  lastDown = null
}

/** Object or Scroll with a stat at (x, y) → its stat index, else -1 (double-click opens code). */
export function programStatAt(get: GetState, x: number, y: number): number {
  const board = currentBoard(get())
  const i = tileIndex(x, y)
  if (i < 0) return -1
  const el = board.elements[i]
  if (el !== E.OBJECT && el !== E.SCROLL) return -1
  const si = statAt(board, x, y)
  return si > 0 ? si : -1
}

/** Open the code of the Object/Scroll at (x, y); true if there was one. */
export function openCodeAt(get: GetState, x: number, y: number): boolean {
  const si = programStatAt(get, x, y)
  if (si < 0) return false
  const s = get()
  s.editor.inspect({ boardIndex: s.editor.boardIndex, x, y, statIndex: si })
  get().code.openCode({ boardIndex: s.editor.boardIndex, statIndex: si })
  return true
}

/**
 * Ctrl+click: move the cursor there and inspect (§4.6). `reveal` (Ctrl+click,
 * the context menu's Inspect) also shows the inspector: below 1280 px it opens
 * the right flyout (r5-9). While the Code panel is open it stays (Ctrl+click
 * is its Follow selection gesture, §11.1), and the Tile tab shows the cell when
 * it closes. Select-tool clicks inspect without revealing.
 */
export function inspectCell(get: GetState, x: number, y: number, opts: { readonly reveal?: boolean } = {}): void {
  const s = get()
  s.editor.setCursor(x, y)
  get().editor.inspect({ boardIndex: s.editor.boardIndex, x, y })
  get().view.setLayout({ rightTab: 'tile', rightCollapsed: false })
  if (opts.reveal === true && !get().code.panelOpen) revealRightDock(get)
}

/** Pick the tile (and stat template) into the brush; Shift: colour only (§7.7). */
export function pickAt(get: GetState, x: number, y: number, colourOnly: boolean): void {
  get().editor.pickTile(x, y, { colourOnly, source: 'eyedropper' })
  const b = get().editor.brush
  get().view.showHud({ text: colourOnly ? 'Picked the colour' : `Picked ${E.PLAYER === b.element ? 'the player' : 'a tile'} into the brush`, kind: 'info', durationMs: 1000 })
}

interface FloatDrag {
  readonly start: { readonly x: number; readonly y: number }
  readonly fx: number
  readonly fy: number
}

let floatDrag: FloatDrag | null = null

function insideFloat(get: GetState, x: number, y: number): boolean {
  const f = get().editor.float
  if (!f) return false
  return x >= f.x && x < f.x + f.clip.w && y >= f.y && y < f.y + f.clip.h
}

/** Start dragging the float from a press inside it (Select's drag-to-move uses this too). */
export function startFloatDrag(get: GetState, x: number, y: number): void {
  const f = get().editor.float
  if (!f) return
  floatDrag = { start: { x, y }, fx: f.x, fy: f.y }
}

export function isFloatDragging(): boolean {
  return floatDrag !== null
}

function moveFloatDrag(get: GetState, x: number, y: number): void {
  const d = floatDrag
  const f = get().editor.float
  if (!d || !f) return
  const tx = d.fx + (x - d.start.x)
  const ty = d.fy + (y - d.start.y)
  if (tx !== f.x || ty !== f.y) get().editor.moveFloat(tx - f.x, ty - f.y)
}

export function endFloatDrag(): void {
  floatDrag = null
}

/** Wrap a tool module with the shared pointer behaviour (see module comment). */
export function withCommon(m: ToolModule, delegates: { eraser: () => ToolModule }): ToolModule {
  let delegate: ToolModule | null = null
  return {
    id: m.id,
    onPointerDown(ev: ToolPointerEvent, ctx: ToolContext): void {
      const get = ctx.getState
      guard(get, undefined, () => {
        delegate = null
        if (ev.button === 1) return
        if (ev.button === 2) {
          const rb = get().prefs.rightButton
          if (rb === 'erase' && !ev.shift) {
            delegate = delegates.eraser()
            delegate.onPointerDown({ ...ev, button: 0 }, ctx)
          } else if (rb === 'pick' && !ev.shift && ev.inside) {
            pickAt(get, ev.cell.x, ev.cell.y, false)
          }
          return
        }
        if (ev.button !== 0) return
        const count = clickCountOf(ev)
        if (ev.ctrl && !ev.alt) {
          if (count >= 2 && openCodeAt(get, ev.cell.x, ev.cell.y)) return
          if (ev.inside) inspectCell(get, ev.cell.x, ev.cell.y, { reveal: true })
          return
        }
        if (get().editor.float) {
          if (insideFloat(get, ev.cell.x, ev.cell.y)) startFloatDrag(get, ev.cell.x, ev.cell.y)
          else commitFloatChecked(get)
          return
        }
        if (ev.alt && PAINT_TOOLS.has(m.id)) {
          if (ev.inside) pickAt(get, ev.cell.x, ev.cell.y, ev.shift)
          return
        }
        m.onPointerDown({ ...ev, clickCount: count }, ctx)
      })
    },
    onPointerMove(ev, ctx) {
      guard(ctx.getState, undefined, () => {
        if (delegate) {
          delegate.onPointerMove(ev, ctx)
          return
        }
        if (floatDrag) {
          moveFloatDrag(ctx.getState, ev.cell.x, ev.cell.y)
          return
        }
        m.onPointerMove(ev, ctx)
      })
    },
    onPointerUp(ev, ctx) {
      guard(ctx.getState, undefined, () => {
        if (delegate) {
          const d = delegate
          delegate = null
          d.onPointerUp({ ...ev, button: 0 }, ctx)
          return
        }
        if (floatDrag) {
          moveFloatDrag(ctx.getState, ev.cell.x, ev.cell.y)
          floatDrag = null
          return
        }
        m.onPointerUp(ev, ctx)
      })
    },
    onCancel(ctx) {
      guard(ctx.getState, undefined, () => {
        if (delegate) {
          delegate.onCancel(ctx)
          delegate = null
        }
        floatDrag = null
        m.onCancel(ctx)
      })
    },
    ...(m.onKey ? { onKey: (ev, ctx) => guard(ctx.getState, false, () => (m.onKey ? m.onKey(ev, ctx) : false)) } : {}),
    hint: (ctx) => guard(null, '', () => m.hint(ctx)),
    cursor: (ctx) => {
      if (floatDrag) return 'grabbing'
      return guard(null, 'default', () => m.cursor(ctx))
    },
  }
}
