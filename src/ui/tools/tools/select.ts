/**
 * Select (UI-SPEC §7.6, §8; V / Shift+6). The selection is a 60×25 bitmask.
 *
 * Pointer state machine (mode = Shift ? add : Alt ? subtract : option):
 *   idle ──down outside the selection (or Shift/Alt)──▶ rect(anchor)
 *   rect ──move──▶ rect          live selection = combine(base, rectangle, mode); "W×H" chip
 *   rect ──up──▶ idle            no movement = click: that cell selected (per mode) and inspected
 *   idle ──down inside (Replace mode, or Alt)──▶ pending (Alt: copy)
 *   pending ──move──▶ floating   lift into a float (Move keeps stat order; Alt: Duplicate) and drag it
 *   pending ──up──▶ idle         click: select that cell and inspect it
 *   idle ──down inside a player-only selection──▶ player-drag ──up──▶ the player moved (one step)
 *   idle ──down on a resize handle (rectangular selection)──▶ resize ──up──▶ idle
 *   double-click ──▶ flood-select (ZZT match), or open the code of an Object/Scroll;
 *   Shift+double-click ──▶ select similar (same element and colour, whole board)
 *   any ──cancel/Esc──▶ the selection as it was before the gesture
 * Keyboard (Space anchor, Shift/Ctrl+Shift arrows, Ctrl+A) lives in
 * keyboardDrawing.ts / the commands.
 */

import { E, getElement } from '../../../core/elements'
import { tileIndex } from '../../../core/model'
import { pointerStore } from '../../../state/slices/pointer'
import { rectSelection } from '../../../state/slices/editor'
import type { CellPos, Selection } from '../../../state/types'
import type { ActiveGesture } from '../gesture'
import { Stroke, beginGesture, endGesture } from '../gesture'
import type { SelectMode } from '../selectionService'
import { combineSelection, duplicateSelection, moveSelection, rectMask, selectFloodAt, selectSimilarAt } from '../selectionService'
import type { GetState } from '../shared'
import { clearPreview, currentBoard, isPlayerCell, placeBrush, refuseIfReadOnly, setPreview } from '../shared'
import type { SelectionHandle, ToolModule, ToolPointerEvent } from '../types'
import { inspectCell, openCodeAt, programStatAt, startFloatDrag } from './common'

type SelectGesture =
  | { kind: 'rect'; anchor: CellPos; current: CellPos; mode: SelectMode; base: Selection | null; moved: boolean }
  | { kind: 'pending'; start: CellPos; copy: boolean; base: Selection }
  | { kind: 'player'; stroke: Stroke; start: CellPos }
  | { kind: 'resize'; handle: SelectionHandle; fixed: CellPos; moving: CellPos; base: Selection }

let g: SelectGesture | null = null

const gestureHandle: ActiveGesture = {
  cancel() {
    // Esc during a drag: put things back as they were.
    const cur = g
    g = null
    clearPreview()
    if (!cur || !cancelGet) return
    if (cur.kind === 'rect') cancelGet().editor.setSelection(cur.base)
    else if (cur.kind === 'resize' || cur.kind === 'pending') cancelGet().editor.setSelection(cur.base)
    else if (cur.kind === 'player') cur.stroke.cancel()
  },
}

let cancelGet: GetState | null = null

function modeOf(get: GetState, ev: ToolPointerEvent): SelectMode {
  if (ev.shift) return 'add'
  if (ev.alt) return 'subtract'
  return get().editor.toolOptions.selectMode
}

function inSelection(sel: Selection | null, c: CellPos): boolean {
  if (!sel) return false
  const i = tileIndex(c.x, c.y)
  return i >= 0 && sel.mask[i] !== 0
}

function isRectangular(sel: Selection): boolean {
  return sel.bounds !== null && sel.count === sel.bounds.w * sel.bounds.h
}

/** The fixed corner and the moving corner of a rectangular selection for a handle. */
function handleCorners(sel: Selection, h: SelectionHandle): { fixed: CellPos; moving: CellPos } {
  const b = sel.bounds as NonNullable<Selection['bounds']>
  const x1 = b.x
  const y1 = b.y
  const x2 = b.x + b.w - 1
  const y2 = b.y + b.h - 1
  const west = h.includes('w')
  const north = h.startsWith('n')
  return { fixed: { x: west ? x2 : x1, y: north ? y2 : y1 }, moving: { x: west ? x1 : x2, y: north ? y1 : y2 } }
}

function resizeTo(g0: Extract<SelectGesture, { kind: 'resize' }>, c: CellPos): CellPos {
  const horiz = g0.handle !== 'n' && g0.handle !== 's'
  const vert = g0.handle !== 'e' && g0.handle !== 'w'
  return { x: horiz ? c.x : g0.moving.x, y: vert ? c.y : g0.moving.y }
}

function rectPreviewFor(a: CellPos, b: CellPos, at: CellPos): void {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  const w = Math.abs(a.x - b.x) + 1
  const h = Math.abs(a.y - b.y) + 1
  setPreview({ outline: { x, y, w, h }, label: `${w}×${h}`, labelAt: at })
}

function playerOnly(get: GetState, sel: Selection | null): CellPos | null {
  if (!sel || sel.count !== 1 || !sel.bounds) return null
  const board = currentBoard(get())
  const c = { x: sel.bounds.x, y: sel.bounds.y }
  return isPlayerCell(board, c.x, c.y) ? c : null
}

export const selectCore: ToolModule = {
  id: 'select',

  onPointerDown(ev, ctx) {
    const get = ctx.getState
    cancelGet = get
    g = null
    clearPreview()
    const cell = ev.cell
    const count = ev.clickCount ?? 1
    if (count >= 2 && ev.inside) {
      if (!ev.shift && programStatAt(get, cell.x, cell.y) > 0) {
        openCodeAt(get, cell.x, cell.y)
        return
      }
      if (ev.shift) selectSimilarAt(get, cell, 'replace')
      else selectFloodAt(get, cell, 'replace')
      get().editor.inspect({ boardIndex: get().editor.boardIndex, x: cell.x, y: cell.y })
      return
    }
    const sel = get().editor.selection
    if (ev.handle && sel && isRectangular(sel)) {
      const { fixed, moving } = handleCorners(sel, ev.handle)
      g = { kind: 'resize', handle: ev.handle, fixed, moving, base: sel }
      beginGesture(gestureHandle)
      return
    }
    // Inside the selection: drag moves it (Alt: a copy) — unless the options bar is in Add/Subtract mode.
    const plainMode = get().editor.toolOptions.selectMode === 'replace'
    if (sel && !ev.shift && inSelection(sel, cell) && (plainMode || ev.alt)) {
      const p = playerOnly(get, sel)
      if (p && !ev.alt) {
        if (refuseIfReadOnly(get)) return
        const brush = { element: E.PLAYER, colour: getElement(E.PLAYER).color, source: 'default' as const }
        const stroke = new Stroke(get, (b, x, y) => placeBrush(b, x, y, brush), { label: () => 'Move player', fromBase: true })
        // The stroke is the active gesture (Esc cancels it).
        stroke.begin()
        g = { kind: 'player', stroke, start: cell }
        return
      }
      g = { kind: 'pending', start: cell, copy: ev.alt, base: sel }
      beginGesture(gestureHandle)
      return
    }
    const mode = modeOf(get, ev)
    const base = get().editor.selection
    g = { kind: 'rect', anchor: cell, current: cell, mode, base, moved: false }
    beginGesture(gestureHandle)
    get().editor.setSelection(combineSelection(base, rectMask(cell, cell), mode, cell))
    rectPreviewFor(cell, cell, cell)
  },

  onPointerMove(ev, ctx) {
    const get = ctx.getState
    const cur = g
    if (!cur) return
    const cell = ev.cell
    switch (cur.kind) {
      case 'rect': {
        if (cell.x === cur.current.x && cell.y === cur.current.y) return
        cur.current = cell
        cur.moved = true
        get().editor.setSelection(combineSelection(cur.base, rectMask(cur.anchor, cell), cur.mode, cur.anchor))
        rectPreviewFor(cur.anchor, cell, cell)
        return
      }
      case 'pending': {
        if (cell.x === cur.start.x && cell.y === cur.start.y) return
        g = null
        endGesture(gestureHandle)
        const ok = cur.copy ? duplicateSelection(get) : moveSelection(get)
        if (!ok) return
        if (cur.copy) get().editor.moveFloat(-1, -1)
        startFloatDrag(get, cur.start.x, cur.start.y)
        const f = get().editor.float
        if (f) get().editor.moveFloat(cell.x - cur.start.x, cell.y - cur.start.y)
        return
      }
      case 'player':
        cur.stroke.applyCell(cell.x, cell.y)
        return
      case 'resize': {
        const moving = resizeTo(cur, cell)
        get().editor.setSelection(rectSelection(cur.fixed, moving, cur.fixed))
        rectPreviewFor(cur.fixed, moving, cell)
        return
      }
    }
  },

  onPointerUp(ev, ctx) {
    const get = ctx.getState
    const cur = g
    g = null
    if (cur?.kind !== 'player') endGesture(gestureHandle)
    clearPreview()
    if (!cur) return
    switch (cur.kind) {
      case 'rect':
        if (!cur.moved && ev.inside) inspectCell(get, cur.anchor.x, cur.anchor.y)
        return
      case 'pending':
        if (ev.inside) {
          get().editor.setSelection(rectSelection(ev.cell, ev.cell, ev.cell))
          inspectCell(get, ev.cell.x, ev.cell.y)
        }
        return
      case 'player': {
        cur.stroke.commit()
        const p = currentBoard(get()).stats[0]
        if (p) get().editor.setSelection(rectSelection({ x: p.x, y: p.y }, { x: p.x, y: p.y }))
        return
      }
      case 'resize':
        return
    }
  },

  onCancel(ctx) {
    cancelGet = ctx.getState
    if (g) {
      endGesture(gestureHandle)
      gestureHandle.cancel()
    }
    g = null
    clearPreview()
  },

  hint: () => 'Drag to select · Shift adds · Alt subtracts · double-click selects the matching area · drag inside moves',
  cursor: (ctx) => {
    const hover = pointerStore.getState().hover
    const sel = ctx.getState().editor.selection
    if (hover && inSelection(sel, hover)) return 'move'
    return 'crosshair'
  },
}
