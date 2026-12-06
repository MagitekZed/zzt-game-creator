/**
 * Keyboard drawing (UI-SPEC §4.4–§4.5, §7.10, §20.2; ZZT EDITOR.PAS EditorLoop):
 *
 * - **Space** (keyboard modality; in mouse modality WP2 pans): apply the
 *   active tool at the cursor. Pencil: place (Modern/KevEdit); ZZT preset:
 *   ZZT's rule — plot if the cell is Empty (or Water/Fake for a stat brush),
 *   else erase. Eraser: erase. Fill: fill. Line/Rectangle/Select: set the
 *   shape anchor (arrows preview, Space commits, Esc cancels). Eyedropper:
 *   pick. Text: start typing. With a float: commit it.
 * - **Tab**: Draw mode on/off; every cursor move plots (WP0a's cursor
 *   commands call `plotAtCursor`). Like ZZT it also plots on entering.
 *   ZZT preset Shift+arrows plot, then move (WP0a calls plotAtCursor).
 *   One Tab-draw run (ended by Tab or 800 ms idle) = one undo step.
 * - **Enter**: inspect the cursor tile (Tile tab); an Object/Scroll opens its
 *   code; ZZT/KevEdit presets also pick it up into the brush ("copied tile").
 *   With a float: commit; with a placement prompt: next field.
 * - **Insert**: pick up only. **Del/Backspace**: erase at the cursor, or
 *   delete the selection (a moved float is deleted, a pasted one discarded).
 * - **F / X / f**: fill the selection with the brush, else flood fill at the
 *   cursor. **Shift+F**: random fill.
 */

import { E, getElement } from '../../core/elements'
import { tileIndex } from '../../core/model'
import type { Board } from '../../core/model'
import { statAt } from '../../core/ops'
import type { KeyEventLike } from '../../state/commands'
import type { Brush, BrushSource, KeymapPreset, ShapeAnchor } from '../../state/types'
import { revealRightDock } from '../shell/dockAccess'
import { ensureToolsLayer, registerToolsLayerHandler } from './keyLayer'
import { placeSingle } from './placementPrompt'
import { combineSelection, commitFloatChecked, deleteFloat, deleteSelection, fillSelection, rectMask } from './selectionService'
import type { GetState } from './shared'
import {
  announceRefusals,
  brushUsesStat,
  clearPreview,
  currentBoard,
  elementName,
  eraseAt,
  eraseColour,
  placeBrush,
  refuseIfReadOnly,
  replaceComputedBoard,
  setPreview,
  switchToolFromTool,
} from './shared'
import { enterTextMode } from './textMode'
import { openCodeAt, pickAt } from './tools/common'
import { fillAt } from './tools/fill'
import { commitLine, commitRect, linePreview, rectPreview } from './tools/shapes'

// ---------------------------------------------------------------------------
// Draw mode (Tab) and plotting
// ---------------------------------------------------------------------------

let drawRun = 0

/** Brushes chosen from an F-menu / the palette whose first plot is a single placement (see plotAtCursor). */
const SINGLE_PLACEMENT_SOURCES: ReadonlySet<BrushSource> = new Set<BrushSource>(['menu', 'palette', 'drop'])
let plottedBrush: Brush | null = null

/**
 * Plot at the keyboard cursor (EditorServices.plotAtCursor): the brush, or an
 * erase with the Eraser tool. Coalesced per Draw-mode run (800 ms idle ends it).
 * Paints until the stat table is full, then refuses cells (§7.0.6).
 *
 * Outside Draw mode, the FIRST plot of a brush freshly chosen from an
 * F-menu, the palette or a palette drop (WP2 places those through this
 * service) is a single placement with the placement prompt (§10.4); later
 * plots of the same brush (ZZT Shift+arrows) are plain plots.
 */
export function plotAtCursor(get: GetState): void {
  const s = get()
  const board = currentBoard(s)
  if (!board || board.parseError !== undefined) {
    refuseIfReadOnly(get)
    return
  }
  const { x, y } = s.editor.cursor
  const bi = s.editor.boardIndex
  const brush = s.editor.brush
  const erasing = s.editor.tool === 'eraser'
  if (!erasing && s.editor.mode !== 'draw' && brush !== plottedBrush && SINGLE_PLACEMENT_SOURCES.has(brush.source)) {
    plottedBrush = brush
    placeSingle(get, { x, y }, brush.source === 'menu' ? 'menu' : 'palette', brush)
    return
  }
  plottedBrush = brush
  const res = erasing ? eraseAt(board, x, y, eraseColour(s)) : placeBrush(board, x, y, brush)
  if (res.report.refused.length > 0) announceRefusals(get, res.report.refused)
  if (res.board === board) return
  const label = erasing ? 'Erase (draw mode)' : `Draw ${elementName(brush.element)}${s.editor.mode === 'draw' ? ' (draw mode)' : ''}`
  const redo = (b: Board): Board => (erasing ? eraseAt(b, x, y, eraseColour(s)) : placeBrush(b, x, y, brush)).board
  s.doc.apply(label, (w) => replaceComputedBoard(w, bi, board, res.board, redo), { boardIndex: bi, coalesceKey: `draw:${drawRun}` })
}

/** Tab: Draw mode on/off (ZZT: from Text mode, Tab leaves it). */
export function toggleDrawMode(get: GetState): void {
  const mode = get().editor.mode
  if (mode === 'draw' || mode === 'text') {
    get().editor.setMode('normal')
    get().view.showHud({ text: mode === 'draw' ? 'Draw mode off' : 'Text mode off', kind: 'info', durationMs: 1000 })
    return
  }
  drawRun++
  get().editor.setMode('draw')
  get().view.showHud({ text: 'Draw mode on · every move places the brush · Tab to stop', kind: 'info', durationMs: 1600 })
  plotAtCursor(get)
}

// ---------------------------------------------------------------------------
// Shape anchor (Space with Line / Rectangle / Select)
// ---------------------------------------------------------------------------

export function startShapeAnchor(get: GetState, tool: ShapeAnchor['tool']): void {
  const c = get().editor.cursor
  get().editor.setShapeAnchor({ x: c.x, y: c.y, tool })
  ensureToolsLayer(get)
  publishAnchorPreview(get)
}

export function publishAnchorPreview(get: GetState): void {
  const s = get()
  const a = s.editor.shapeAnchor
  if (!a) {
    clearPreview()
    return
  }
  const c = s.editor.cursor
  if (a.tool === 'line') setPreview(linePreview(get, a, c))
  else if (a.tool === 'rect') setPreview(rectPreview(get, a, c, s.editor.toolOptions.rectFilled))
  else {
    const w = Math.abs(a.x - c.x) + 1
    const h = Math.abs(a.y - c.y) + 1
    setPreview({ outline: { x: Math.min(a.x, c.x), y: Math.min(a.y, c.y), w, h }, label: `${w}×${h}`, labelAt: c })
  }
}

/** Second Space: draw the line / rectangle, or set the selection rectangle. */
export function commitShapeAnchor(get: GetState): boolean {
  const s = get()
  const a = s.editor.shapeAnchor
  if (!a) return false
  const c = s.editor.cursor
  s.editor.setShapeAnchor(null)
  clearPreview()
  if (a.tool === 'line') return commitLine(get, a, c)
  if (a.tool === 'rect') return commitRect(get, a, c, s.editor.toolOptions.rectFilled)
  const anchor = { x: a.x, y: a.y }
  get().editor.setSelection(combineSelection(get().editor.selection, rectMask(anchor, c), get().editor.toolOptions.selectMode, anchor))
  return true
}

export function cancelShapeAnchor(get: GetState): boolean {
  if (!get().editor.shapeAnchor) return false
  get().editor.setShapeAnchor(null)
  clearPreview()
  return true
}

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}
const NUMPAD: Readonly<Record<string, readonly [number, number]>> = {
  Numpad8: [0, -1],
  Numpad2: [0, 1],
  Numpad4: [-1, 0],
  Numpad6: [1, 0],
}

function anchorKey(ev: KeyEventLike, get: GetState): boolean {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) return false
  const d = ARROWS[ev.key] ?? NUMPAD[ev.code]
  if (d) {
    get().editor.moveCursor(d[0], d[1])
    publishAnchorPreview(get)
    return true
  }
  if (ev.key === ' ' || ev.key === 'Enter') {
    if (!ev.repeat) commitShapeAnchor(get)
    return true
  }
  return false
}

registerToolsLayerHandler({
  id: 'anchor',
  priority: 2,
  active: (s) => s.editor.shapeAnchor !== null,
  onKey: anchorKey,
})

// ---------------------------------------------------------------------------
// Space, Enter, Insert, Del, F
// ---------------------------------------------------------------------------

/** ZZT preset Space on the Pencil: plot if Empty (or Water/Fake for a stat brush), else erase (EditorLoop). */
export function zztSpace(get: GetState): boolean {
  const s = get()
  const board = currentBoard(s)
  const { x, y } = s.editor.cursor
  const el = board.elements[tileIndex(x, y)]
  const brush = s.editor.brush
  if (el === E.EMPTY || (getElement(el).placeableOnTop && brushUsesStat(brush))) return placeSingle(get, { x, y }, 'plot')
  return eraseAtCursor(get)
}

export function eraseAtCursor(get: GetState): boolean {
  if (refuseIfReadOnly(get)) return false
  const s = get()
  const { x, y } = s.editor.cursor
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  const res = eraseAt(board, x, y, eraseColour(s))
  if (res.report.refused.length > 0) {
    announceRefusals(get, res.report.refused)
    return false
  }
  if (res.board === board) return false
  return s.doc.apply('Erase', (w) => replaceComputedBoard(w, bi, board, res.board, (b) => eraseAt(b, x, y, eraseColour(s)).board), { boardIndex: bi })
}

/** Space (§20.2). Returns false when it does not apply (mouse modality, Hand), so the key is not consumed. */
export function applyAtCursor(get: GetState, preset: KeymapPreset = get().prefs.keymap): boolean {
  const s = get()
  if (s.editor.float) {
    commitFloatChecked(get)
    return true
  }
  if (s.editor.shapeAnchor) {
    commitShapeAnchor(get)
    return true
  }
  if (s.editor.modality === 'mouse') return false
  const c = s.editor.cursor
  switch (s.editor.tool) {
    case 'pencil':
      if (preset === 'zzt') zztSpace(get)
      else placeSingle(get, c, 'key')
      return true
    case 'eraser':
      eraseAtCursor(get)
      return true
    case 'line':
    case 'rect':
    case 'select':
      if (s.editor.tool !== 'select' && refuseIfReadOnly(get)) return true
      startShapeAnchor(get, s.editor.tool)
      return true
    case 'fill':
      fillAt(get, c)
      return true
    case 'eyedropper':
      pickAt(get, c.x, c.y, s.editor.toolOptions.eyedropperMode === 'colour')
      if (!get().prefs.stayOnEyedropper) switchToolFromTool(get, 'pencil')
      return true
    case 'text':
      enterTextMode(get, c)
      return true
    case 'hand':
      return false
  }
}

/** Enter (§7.10, §20.2). */
export function inspectAtCursor(get: GetState, preset: KeymapPreset = get().prefs.keymap): boolean {
  const s = get()
  if (s.editor.float) {
    commitFloatChecked(get)
    return true
  }
  if (s.editor.placementPrompt) {
    s.editor.advancePrompt()
    return true
  }
  if (s.editor.shapeAnchor) {
    commitShapeAnchor(get)
    return true
  }
  const { x, y } = s.editor.cursor
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  const si = statAt(board, x, y)
  s.editor.inspect({ boardIndex: bi, x, y, ...(si >= 0 ? { statIndex: si } : {}) })
  get().view.setLayout({ rightTab: 'tile', rightCollapsed: false })
  if (preset === 'zzt' || preset === 'kevedit') get().editor.pickTile(x, y, { source: 'pickup' })
  // An Object/Scroll opens its code; anything else: focus the Tile panel's first field (§7.10,
  // like ZZT's Enter opening the stat editor). Esc returns focus to the board.
  if (openCodeAt(get, x, y)) return true
  // The Tile tab must be on screen (r5-9): the open Code panel takes the RightDock's place, so
  // close it as Shift+I does; below 1280 px open the right flyout (bb-6). The layout request
  // above changes nothing when the Tile tab is already chosen, so the shell can't see it.
  if (get().code.panelOpen) get().code.closePanel()
  revealRightDock(get)
  focusInspectorFirstField(6)
  return true
}

/** The Tile panel's first editable control (the selector StatsList's double-click uses). */
export const INSPECTOR_FIRST_FIELD_SELECTOR =
  '[data-inspector-panel="tile"] [role="slider"], [data-inspector-panel="tile"] input, [data-inspector-panel="tile"] [role="radio"][tabindex="0"]'

/**
 * Move focus to the Tile panel's first field once the Inspector has rendered
 * the inspected cell (next frame; retried for `attempts` frames while the dock
 * or its flyout is still opening). No-op without a DOM (tests, workers).
 */
export function focusInspectorFirstField(attempts = 2): void {
  if (typeof document === 'undefined' || typeof requestAnimationFrame !== 'function') return
  requestAnimationFrame(() => {
    const first = document.querySelector<HTMLElement>(INSPECTOR_FIRST_FIELD_SELECTOR)
    if (first) first.focus()
    else if (attempts > 1) focusInspectorFirstField(attempts - 1)
  })
}

/** Insert: pick up the cursor tile into the brush (all presets). */
export function pickUpAtCursor(get: GetState): boolean {
  const { x, y } = get().editor.cursor
  get().editor.pickTile(x, y, { source: 'pickup' })
  get().view.showHud({ text: `Brush: ${elementName(get().editor.brush.element)}`, kind: 'info', durationMs: 1000 })
  return true
}

/** Del / Backspace (§7.10). */
export function eraseAtCursorOrSelection(get: GetState): boolean {
  const s = get()
  if (s.editor.float) return deleteFloat(get)
  if (s.editor.selection) return deleteSelection(get)
  return eraseAtCursor(get)
}

/** F (Modern) / X (ZZT) / f (KevEdit): fill the selection, else flood fill at the cursor (§7.5). */
export function fillAtCursorOrSelection(get: GetState): boolean {
  if (get().editor.selection) return fillSelection(get)
  return fillAt(get, get().editor.cursor)
}
