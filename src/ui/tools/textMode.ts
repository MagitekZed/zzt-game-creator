/**
 * Text mode (UI-SPEC §7.8, §20.2 "Text mode"; ZZT's F4 TextEntry,
 * EDITOR.PAS EditorLoop):
 *
 * - Enter with F4 (at the keyboard cursor) or a Text-tool click (at that
 *   cell); leave with F4 / Esc (ZZT preset: also Enter), a tool switch or a
 *   board switch.
 * - Printable keys write text tiles through core typeText: the element comes
 *   from the current text colour (§6.5), the colour byte is the CP437 code
 *   of the character; Unicode with a CP437 equivalent (é £ ░) is converted,
 *   anything else shakes the caret with "'€' isn't in ZZT's character set".
 *   The caret moves right and stops at column 60.
 * - Enter: Modern/KevEdit new line at the start column; ZZT exits.
 *   Backspace clears the cell to the left (erase semantics) and moves there;
 *   Del clears at the caret; arrows move (WP0a cursor commands).
 * - The player's cell is never written: the caret skips over it with a brief
 *   outline flash.
 * - Alt+A asks for the CP437 picker (`textModeStore.pickerOpen`; the picker
 *   component calls `insertPickedCharacter`); Alt+C cycles the text colour.
 * - One undo step per text session (enter → leave, or 2 s idle): every
 *   keystroke is a doc.apply with the session's coalesce key and a 2 s window.
 */

import { createStore } from 'zustand/vanilla'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import type { Board } from '../../core/model'
import { unicodeCharToCp437, unicodeToBstr } from '../../core/cp437'
import { typeText } from '../../core/ops'
import { textElementForFg } from '../../state/slices/editor'
import type { KeyEventLike } from '../../state/commands'
import type { CellPos } from '../../state/types'
import { ensureToolsLayer, registerToolsLayerHandler } from './keyLayer'
import { commitFloatChecked } from './selectionService'
import type { GetState } from './shared'
import { currentBoard, eraseAt, eraseColour, isPlayerCell, refuseIfReadOnly, replaceComputedBoard, setPreview } from './shared'
import { toolPreviewStore } from './types'

export interface TextModeState {
  /** The CP437 picker was requested with Alt+A (WP4's CP437Picker; WP2/WP1 mount it). */
  readonly pickerOpen: boolean
  /** Increments when the caret should shake (unmappable character) — the overlay animates it. */
  readonly shakeId: number
  /** Increments when the caret bumps the right edge (column 60). */
  readonly bumpId: number
  /** Current session number (coalesce key of its history entry). */
  readonly session: number
  openPicker(): void
  closePicker(): void
}

export const textModeStore = createStore<TextModeState>()((set) => ({
  pickerOpen: false,
  shakeId: 0,
  bumpId: 0,
  session: 0,
  openPicker: () => set({ pickerOpen: true }),
  closePicker: () => set({ pickerOpen: false }),
}))

/** Idle time that ends a text session's undo step (§7.8). */
export const TEXT_SESSION_IDLE_MS = 2000
const PLAYER_FLASH_MS = 200

function coalesceKey(): string {
  return `text:${textModeStore.getState().session}`
}

function caret(get: GetState): { x: number; y: number; startX: number } {
  const e = get().editor
  return e.textCaret ?? { x: e.cursor.x, y: e.cursor.y, startX: e.cursor.x }
}

/** The text element typed characters get: from the choice colour (§6.5). */
export function currentTextElement(get: GetState): number {
  return textElementForFg(get().editor.choice.fg)
}

/** Enter Text mode at `at` (default: the keyboard cursor). */
export function enterTextMode(get: GetState, at?: CellPos): boolean {
  if (refuseIfReadOnly(get)) return false
  if (get().editor.float && !commitFloatChecked(get)) return false
  if (at) get().editor.setCursor(at.x, at.y)
  textModeStore.setState((s) => ({ session: s.session + 1 }))
  if (get().editor.mode === 'text') {
    // Clicking again moves the caret and starts a new line column.
    get().editor.setCursor(get().editor.cursor.x, get().editor.cursor.y)
  } else {
    get().editor.setMode('text')
  }
  ensureToolsLayer(get)
  get().view.showHud({ text: 'Text mode · type to write · Enter new line · Esc or F4 to finish', kind: 'info', durationMs: 2400 })
  return true
}

export function exitTextMode(get: GetState): void {
  if (get().editor.mode === 'text') get().editor.setMode('normal')
  if (textModeStore.getState().pickerOpen) textModeStore.getState().closePicker()
}

/** F4 (§7.10): toggle Text mode at the keyboard cursor. */
export function toggleTextMode(get: GetState): boolean {
  if (get().editor.mode === 'text') {
    exitTextMode(get)
    return true
  }
  return enterTextMode(get)
}

function flashCell(c: CellPos): void {
  const prev = toolPreviewStore.getState().preview
  setPreview({ ...(prev ?? {}), outline: { x: c.x, y: c.y, w: 1, h: 1 } })
  setTimeout(() => {
    const p = toolPreviewStore.getState().preview
    if (p?.outline && p.outline.x === c.x && p.outline.y === c.y && p.outline.w === 1) {
      const { outline: _outline, ...rest } = p
      setPreview(Object.keys(rest).length > 0 ? rest : null)
    }
  }, PLAYER_FLASH_MS)
}

function advance(get: GetState, x: number): void {
  if (x < BOARD_WIDTH) get().editor.moveCursor(1, 0)
  else textModeStore.setState((s) => ({ bumpId: s.bumpId + 1 }))
}

/** Type one CP437 byte at the caret. Returns true when a tile was written. */
export function typeCharCode(get: GetState, code: number): boolean {
  if (refuseIfReadOnly(get)) return false
  const s = get()
  const { x, y } = caret(get)
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  if (isPlayerCell(board, x, y)) {
    flashCell({ x, y })
    advance(get, x)
    return false
  }
  const el = currentTextElement(get)
  const res = typeText(board, x, y, String.fromCharCode(code & 0xff), el)
  if (res.board !== board) {
    const redo = (b: Board): Board => typeText(b, x, y, String.fromCharCode(code & 0xff), el).board
    s.doc.apply('Type text', (w) => replaceComputedBoard(w, bi, board, res.board, redo), { boardIndex: bi, coalesceKey: coalesceKey(), coalesceWindowMs: TEXT_SESSION_IDLE_MS })
  }
  advance(get, x)
  return res.report.written > 0
}

/** Type one Unicode character (converted to CP437, §7.8). */
export function typeUnicodeChar(get: GetState, ch: string): boolean {
  const code = unicodeCharToCp437(ch)
  if (code === undefined) {
    textModeStore.setState((st) => ({ shakeId: st.shakeId + 1 }))
    get().view.showHud({ text: `'${ch}' isn't in ZZT's character set`, kind: 'refusal' })
    return false
  }
  return typeCharCode(get, code)
}

/** The CP437 picker chose a character (Alt+A, §7.8): type it and close the picker. */
export function insertPickedCharacter(get: GetState, code: number): boolean {
  textModeStore.getState().closePicker()
  if (get().editor.mode !== 'text') enterTextMode(get)
  return typeCharCode(get, code)
}

/** Backspace (§7.8): clear the cell to the left (erase semantics) and move there. */
export function textBackspace(get: GetState): void {
  if (refuseIfReadOnly(get)) return
  const { x, y } = caret(get)
  if (x <= 1) return
  const s = get()
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  if (isPlayerCell(board, x - 1, y)) {
    flashCell({ x: x - 1, y })
  } else {
    const res = eraseAt(board, x - 1, y, eraseColour(s))
    if (res.board !== board) {
      const redo = (b: Board): Board => eraseAt(b, x - 1, y, eraseColour(s)).board
      s.doc.apply('Type text', (w) => replaceComputedBoard(w, bi, board, res.board, redo), { boardIndex: bi, coalesceKey: coalesceKey(), coalesceWindowMs: TEXT_SESSION_IDLE_MS })
    }
  }
  get().editor.moveCursor(-1, 0)
}

/** Del in Text mode: clear the cell at the caret. */
export function textDelete(get: GetState): void {
  if (refuseIfReadOnly(get)) return
  const { x, y } = caret(get)
  const s = get()
  const bi = s.editor.boardIndex
  const board = currentBoard(s)
  if (isPlayerCell(board, x, y)) {
    flashCell({ x, y })
    return
  }
  const res = eraseAt(board, x, y, eraseColour(s))
  if (res.board !== board) {
    const redo = (b: Board): Board => eraseAt(b, x, y, eraseColour(s)).board
    s.doc.apply('Type text', (w) => replaceComputedBoard(w, bi, board, res.board, redo), { boardIndex: bi, coalesceKey: coalesceKey(), coalesceWindowMs: TEXT_SESSION_IDLE_MS })
  }
}

/** Enter: new line at the start column (Modern/KevEdit, option "newline"), or leave Text mode (ZZT / option "exit"). */
export function textEnter(get: GetState): void {
  const s = get()
  if (s.prefs.keymap === 'zzt' || s.editor.toolOptions.textEnter === 'exit') {
    exitTextMode(get)
    return
  }
  const c = caret(get)
  if (c.y >= BOARD_HEIGHT) {
    textModeStore.setState((st) => ({ bumpId: st.bumpId + 1 }))
    return
  }
  get().editor.moveCursor(c.startX - c.x, 1)
}

/** Alt+C (§7.8): cycle the text colour through the seven text styles (choice fg 9–15). */
export function cycleTextColour(get: GetState): void {
  const c = get().editor.choice
  const fg = c.fg >= 9 && c.fg <= 15 ? (c.fg === 15 ? 9 : c.fg + 1) : 9
  get().editor.setChoice({ ...c, fg })
}

/** Ctrl+V of plain text in Text mode (§7.8): typed line by line from the caret, one undo step. */
export function typeTextLines(get: GetState, text: string): number {
  if (refuseIfReadOnly(get)) return 0
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/u, '').split('\n')
  const start = caret(get)
  const s = get()
  const bi = s.editor.boardIndex
  const el = currentTextElement(get)
  const from = currentBoard(s)
  let board = from
  let written = 0
  let skipped = 0
  let lastX = start.x
  let lastY = start.y
  const typed: Array<{ x0: number; y: number; text: string }> = []
  lines.forEach((line, k) => {
    const y = start.y + k
    if (y > BOARD_HEIGHT) return
    const conv = unicodeToBstr(line, { replacement: '' })
    skipped += Array.from(line).length - conv.value.length
    const x0 = k === 0 ? start.x : start.startX
    const res = typeText(board, x0, y, conv.value, el)
    typed.push({ x0, y, text: conv.value })
    board = res.board
    written += res.report.written
    lastY = y
    lastX = Math.min(BOARD_WIDTH, x0 + res.report.written)
  })
  if (written > 0) {
    const result = board
    const redo = (b: Board): Board => typed.reduce((acc, t) => typeText(acc, t.x0, t.y, t.text, el).board, b)
    s.doc.apply('Type text', (w) => replaceComputedBoard(w, bi, from, result, redo), { boardIndex: bi, coalesceKey: coalesceKey(), coalesceWindowMs: TEXT_SESSION_IDLE_MS })
  }
  const c = caret(get)
  get().editor.moveCursor(lastX - c.x, lastY - c.y)
  if (skipped > 0) get().view.toast({ kind: 'info', message: `${skipped} character${skipped === 1 ? '' : 's'} with no ZZT equivalent ${skipped === 1 ? 'was' : 'were'} skipped.` })
  return written
}

function textKey(ev: KeyEventLike, get: GetState): boolean {
  if (ev.ctrlKey || ev.metaKey) return false
  if (ev.altKey) {
    if (ev.code === 'KeyA') {
      if (!ev.repeat) textModeStore.getState().openPicker()
      return true
    }
    if (ev.code === 'KeyC') {
      if (!ev.repeat) cycleTextColour(get)
      return true
    }
    return false
  }
  switch (ev.key) {
    case 'Escape':
      exitTextMode(get)
      return true
    case 'Enter':
      textEnter(get)
      return true
    case 'Backspace':
      textBackspace(get)
      return true
    case 'Delete':
      textDelete(get)
      return true
    default:
      break
  }
  const chars = Array.from(ev.key)
  if (chars.length !== 1) return false
  typeUnicodeChar(get, ev.key)
  return true
}

registerToolsLayerHandler({
  id: 'text',
  priority: 1,
  active: (s) => s.editor.mode === 'text',
  onKey: textKey,
})
