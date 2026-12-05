/**
 * The ZZT text window, drawn exactly as the engine draws it (UI-SPEC §11.9).
 *
 * - What one turn shows: OopExecute (OOP.PAS:546-845) appends every text
 *   line it reaches to a text window until the turn ends; blank lines count
 *   only after the first text line; each line is a `string[50]`
 *   (TTextWindowLine). More than one line opens a window titled with the rest
 *   of the `@` line ('Interaction' / 'Scroll' without one); exactly one line
 *   goes to the message bar (DisplayMessage, ElementMessageTimerTick).
 * - How the window looks: TextWindowInit(5, 3, 50, 18) (ZZT.PAS:160) with
 *   TextWindowDrawOpen, TextWindowDraw and TextWindowDrawLine (TXTWIND.PAS):
 *   19 rows, frame in $0F, title row and text in $1E, the selected line's
 *   « » arrows in $1C, hyperlinks with a ► in $1D and white text, `$` lines
 *   centred in white. Text is not clipped: long lines overwrite the frame and
 *   run past it, exactly like VideoWriteText.
 *
 * Pure functions: cells are `(attr << 8) | char` like core/render.
 */

import type { ByteString } from '../../core/model'
import type { OopCommandOp, OopOp, Program } from '../../core/oop/analyze'
import { resolveLabel } from '../../core/oop/analyze'

/** TTextWindowLine = string[50]. */
export const TEXT_WINDOW_LINE_MAX = 50
/** TextWindowInit(5, 3, 50, 18). */
export const TEXT_WINDOW_WIDTH = 50
export const TEXT_WINDOW_HEIGHT = 18
/** Rows the window occupies on screen (TextWindowY .. TextWindowY + Height). */
export const TEXT_WINDOW_ROWS = TEXT_WINDOW_HEIGHT + 1
/** Columns the frame strings cover (Width - 5 inner + 4 frame characters). */
export const TEXT_WINDOW_FRAME_COLS = TEXT_WINDOW_WIDTH - 1
/** Columns from the window's left edge to the end of the 60-column board (text may run that far). */
export const TEXT_WINDOW_MAX_COLS = 60
/** Width of the board's message row (DisplayMessage centres within 60 columns). */
export const MESSAGE_BAR_COLS = 60
/** The selection title TextWindowSelect shows on a hyperlink line (hyperlinkAsSelect = true for objects and scrolls). */
export const HYPERLINK_SELECT_TITLE = '\xaePress ENTER to select this\xaf'
/** OopExecute stops after more than 32 commands in one turn (insCount > 32). */
const MAX_COMMANDS_PER_TURN = 32

const ATTR_FRAME = 0x0f
const ATTR_TEXT = 0x1e
const ATTR_ARROWS = 0x1c
const ATTR_LINK_MARK = 0x1d
const ATTR_BRIGHT = 0x1f

/** One turn's output: the lines appended to the text window, in order. */
export interface TurnText {
  readonly lines: readonly ByteString[]
  /** 0-based program line where the turn's entry point is (after the label, or 0). */
  readonly entryLine: number
  /** Program line of each window line (blank lines included). */
  readonly sourceLines: readonly number[]
}

/** The window title for a program: the rest of the `@` line, else 'Interaction' (objects) or 'Scroll'. */
export function windowTitle(program: Program, kind: 'object' | 'scroll'): ByteString {
  if (program.name === null) return kind === 'scroll' ? 'Scroll' : 'Interaction'
  const t = program.name.title.slice(0, TEXT_WINDOW_LINE_MAX)
  return t.length === 0 ? 'Interaction' : t
}

type Step = { readonly kind: 'label'; readonly line: number } | { readonly kind: 'op'; readonly op: OopOp }

function steps(program: Program): Step[] {
  const out: Step[] = []
  for (const line of program.lines) {
    if (line.kind === 'label') out.push({ kind: 'label', line: line.index })
    else for (const op of line.ops) out.push({ kind: 'op', op })
  }
  return out
}

function endsTurn(op: OopOp): boolean {
  if (op.type === 'move' || op.type === 'end') return true
  if (op.type !== 'command') return false
  if (op.failed) return true
  switch (op.command) {
    case 'GO':
    case 'SHOOT':
    case 'THROWSTAR':
    case 'IDLE':
    case 'END':
    case 'DIE':
    case 'BECOME':
      return true
    default:
      return false
  }
}

/** An unconditional jump inside this program (#restart, #label, #send self:label to an existing label). */
function jumpsSelf(program: Program, op: OopCommandOp): boolean {
  if (op.command === 'RESTART') return true
  if (!op.send || (op.command !== 'SEND' && op.command !== null)) return false
  const t = op.send.target
  if (t !== null && t !== 'SELF') return false
  return op.send.label === 'RESTART' || resolveLabel(program, op.send.label) !== undefined
}

function stepLine(st: Step): number {
  return st.kind === 'label' ? st.line : st.op.line
}

/**
 * The text shown by the turn that contains `line` (0-based): execution starts
 * at the nearest entry point at or before it (program start, after a label,
 * after an instruction that ends the turn) and runs until the turn ends.
 * Conditions are assumed to hold (a preview shows what can appear); jumps and
 * conditional moves end the preview.
 */
export function turnTextAt(program: Program, line: number): TurnText {
  const st = steps(program)
  const entries: number[] = [0]
  st.forEach((s, k) => {
    if (s.kind === 'label') entries.push(k + 1)
    else if (!s.op.conditional && endsTurn(s.op)) entries.push(k + 1)
  })
  // The first step on or after the caret line; a label on the caret line starts the turn after it.
  let ref = st.findIndex((s) => stepLine(s) >= line)
  if (ref < 0) ref = st.length
  const atRef = st[ref]
  if (atRef && atRef.kind === 'label' && atRef.line === line) ref++
  let entry = 0
  for (const e of entries) if (e <= ref && e > entry) entry = e
  const lines: ByteString[] = []
  const sourceLines: number[] = []
  let commands = 0
  for (let j = entry; j < st.length; j++) {
    const s = st[j]
    if (!s || s.kind !== 'op') continue
    const op = s.op
    if (op.type === 'text') {
      lines.push(op.text.slice(0, TEXT_WINDOW_LINE_MAX))
      sourceLines.push(op.line)
      continue
    }
    if (op.type === 'blank') {
      if (lines.length > 0) {
        lines.push('')
        sourceLines.push(op.line)
      }
      continue
    }
    if (op.type === 'end' || op.type === 'move') break
    commands++
    if (!op.conditional && (endsTurn(op) || jumpsSelf(program, op))) break
    if (commands > MAX_COMMANDS_PER_TURN) break
  }
  const first = st[entry]
  const entryLine = first ? stepLine(first) : program.lines.length
  return { lines, entryLine, sourceLines }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

/** A grid of text-mode cells. */
export interface CellGrid {
  readonly cols: number
  readonly rows: number
  /** `(attr << 8) | char`, row-major. */
  readonly cells: Uint16Array
}

class Screen {
  readonly cells: Uint16Array
  maxCol = 0
  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {
    this.cells = new Uint16Array(cols * rows)
  }
  /** VideoWriteText: writes bytes left to right, no clipping except the grid itself. */
  write(x: number, y: number, attr: number, text: ByteString | readonly number[]): void {
    if (y < 0 || y >= this.rows) return
    const n = text.length
    for (let i = 0; i < n; i++) {
      const cx = x + i
      if (cx < 0 || cx >= this.cols) continue
      const ch = typeof text === 'string' ? text.charCodeAt(i) & 0xff : (text[i] ?? 0) & 0xff
      this.cells[y * this.cols + cx] = ((attr & 0xff) << 8) | ch
      if (cx + 1 > this.maxCol) this.maxCol = cx + 1
    }
  }
}

const INNER = TEXT_WINDOW_WIDTH - 5
const innerEmpty = (): number[] => new Array<number>(INNER).fill(0x20)
const innerLine = (): number[] => new Array<number>(INNER).fill(0xcd)
const STR_TOP = [0xc6, 0xd1, ...innerLine(), 0xd1, 0xb5]
const STR_BOTTOM = [0xc6, 0xcf, ...innerLine(), 0xcf, 0xb5]
const STR_SEP = [0x20, 0xc6, ...innerLine(), 0xb5, 0x20]
const STR_TEXT = [0x20, 0xb3, ...innerEmpty(), 0xb3, 0x20]
const STR_INNER_EMPTY = innerEmpty()
const STR_INNER_ARROWS = (() => {
  const a = innerEmpty()
  a[0] = 0xaf
  a[INNER - 1] = 0xae
  return a
})()
const STR_INNER_SEP = (() => {
  const a = innerEmpty()
  // TextWindowStrInnerSep[i * 5 + ((Width mod 5) div 2)] := #7, i = 1..Width div 5; only positions within the 45-character string show.
  for (let i = 1; i <= Math.floor(TEXT_WINDOW_WIDTH / 5); i++) {
    const p = i * 5 + Math.floor((TEXT_WINDOW_WIDTH % 5) / 2)
    if (p <= INNER) a[p - 1] = 0x07
  }
  return a
})()

function drawTitle(scr: Screen, title: ByteString): void {
  scr.write(2, 1, ATTR_TEXT, STR_INNER_EMPTY)
  scr.write(Math.trunc((TEXT_WINDOW_WIDTH - title.length) / 2), 1, ATTR_TEXT, title)
}

/** Pascal Pos(';', s): 1-based index, 0 when absent. */
function posSemicolon(s: ByteString): number {
  return s.indexOf(';') + 1
}

function drawLine(scr: Screen, lines: readonly ByteString[], linePos: number, lpos: number): void {
  const half = Math.trunc(TEXT_WINDOW_HEIGHT / 2)
  const y = lpos - linePos + half + 1
  if (lpos === linePos) scr.write(2, y, ATTR_ARROWS, STR_INNER_ARROWS)
  else scr.write(2, y, ATTR_TEXT, STR_INNER_EMPTY)
  const count = lines.length
  if (lpos > 0 && lpos <= count) {
    const line = lines[lpos - 1] ?? ''
    let offset = 1
    let colour = ATTR_TEXT
    let x = 4
    if (line.length > 0) {
      switch (line[0]) {
        case '!':
          offset = posSemicolon(line) + 1
          scr.write(x + 2, y, ATTR_LINK_MARK, [0x10])
          x += 5
          colour = ATTR_BRIGHT
          break
        case ':':
          offset = posSemicolon(line) + 1
          colour = ATTR_BRIGHT
          break
        case '$':
          offset = 2
          colour = ATTR_BRIGHT
          x = x - 4 + Math.trunc((TEXT_WINDOW_WIDTH - line.length) / 2)
          break
      }
    }
    scr.write(x, y, colour, line.slice(offset - 1))
  } else if (lpos === 0 || lpos === count + 1) {
    scr.write(2, y, ATTR_TEXT, STR_INNER_SEP)
  }
}

export interface TextWindowOptions {
  /** The selected line (1-based, TTextWindowState.LinePos). Default 1. */
  readonly linePos?: number
  /** The title row text; default `title`. TextWindowSelect shows HYPERLINK_SELECT_TITLE after moving onto a `!` line. */
  readonly titleOverride?: ByteString
}

/**
 * The text window after TextWindowDrawOpen + TextWindowDraw, in window-local
 * cells. The grid is TEXT_WINDOW_FRAME_COLS wide, or wider (up to
 * TEXT_WINDOW_MAX_COLS) when a line runs past the frame.
 */
export function drawTextWindow(lines: readonly ByteString[], title: ByteString, opts: TextWindowOptions = {}): CellGrid {
  const linePos = Math.max(1, Math.min(opts.linePos ?? 1, Math.max(1, lines.length)))
  const scr = new Screen(TEXT_WINDOW_MAX_COLS, TEXT_WINDOW_ROWS)
  const t = title.slice(0, TEXT_WINDOW_LINE_MAX)
  // TextWindowDrawOpen (final state of the opening animation).
  for (let iy = Math.trunc(TEXT_WINDOW_HEIGHT / 2); iy >= 0; iy--) {
    scr.write(0, iy + 1, ATTR_FRAME, STR_TEXT)
    scr.write(0, TEXT_WINDOW_HEIGHT - iy - 1, ATTR_FRAME, STR_TEXT)
    scr.write(0, iy, ATTR_FRAME, STR_TOP)
    scr.write(0, TEXT_WINDOW_HEIGHT - iy, ATTR_FRAME, STR_BOTTOM)
  }
  scr.write(0, 2, ATTR_FRAME, STR_SEP)
  drawTitle(scr, t)
  // TextWindowDraw.
  const half = Math.trunc(TEXT_WINDOW_HEIGHT / 2)
  for (let i = 0; i <= TEXT_WINDOW_HEIGHT - 4; i++) drawLine(scr, lines, linePos, linePos - half + i + 2)
  drawTitle(scr, opts.titleOverride ?? t)
  return crop(scr, Math.max(TEXT_WINDOW_FRAME_COLS, scr.maxCol))
}

function crop(scr: Screen, cols: number): CellGrid {
  if (cols === scr.cols) return { cols, rows: scr.rows, cells: scr.cells }
  const out = new Uint16Array(cols * scr.rows)
  for (let y = 0; y < scr.rows; y++) out.set(scr.cells.subarray(y * scr.cols, y * scr.cols + cols), y * cols)
  return { cols, rows: scr.rows, cells: out }
}

/** The message bar colour for timer value `p2` (ElementMessageTimerTick: 9 + P2 mod 7). */
export function messageColour(p2: number): number {
  return 9 + (((p2 % 7) + 7) % 7)
}

/** DisplayMessage(200, …) at the default game speed: P2 = 200 div (TickTimeDuration + 1), TickTimeDuration = 8. */
export const MESSAGE_START_P2 = Math.trunc(200 / 9)

/** The board's bottom row with a one-line message, as ElementMessageTimerTick draws it. */
export function drawMessageBar(message: ByteString, p2: number = MESSAGE_START_P2): CellGrid {
  const scr = new Screen(MESSAGE_BAR_COLS, 1)
  const m = message.slice(0, TEXT_WINDOW_LINE_MAX)
  scr.write(Math.trunc((60 - m.length) / 2), 0, messageColour(p2), ` ${m} `)
  return { cols: scr.cols, rows: 1, cells: scr.cells }
}

/** The 0-based window row of the line at `lpos` for a given selection (the selected line is row 10). */
export function rowOfLine(linePos: number, lpos: number): number {
  return lpos - linePos + Math.trunc(TEXT_WINDOW_HEIGHT / 2) + 1
}

/** The line (1-based) drawn at window `row`, or null for frame/title rows and rows outside the text. */
export function lineAtRow(lines: readonly ByteString[], linePos: number, row: number): number | null {
  if (row < 3 || row > TEXT_WINDOW_HEIGHT - 1) return null
  const lpos = row - Math.trunc(TEXT_WINDOW_HEIGHT / 2) - 1 + linePos
  return lpos >= 1 && lpos <= lines.length ? lpos : null
}

/** The hyperlink of a window line ('!label;text' → 'label', '!target:label' → 'target:label'), as TextWindowSelect reads it, or null. */
export function hyperlinkOf(line: ByteString): ByteString | null {
  if (line[0] !== '!') return null
  // pointerStr := Copy(line, 2, Length - 1), a string[20], then cut at ';'.
  let p = line.slice(1, 21)
  const semi = p.indexOf(';')
  if (semi >= 0) p = p.slice(0, semi)
  if (p.startsWith('-')) return null // help-file link
  return p
}

/** The title after moving the selection to `linePos` (TextWindowSelect). */
export function titleAfterMove(lines: readonly ByteString[], linePos: number, title: ByteString): ByteString {
  return (lines[linePos - 1] ?? '')[0] === '!' ? HYPERLINK_SELECT_TITLE : title
}

/** Plain-text rendering of a grid row (CP437 bytes as a ByteString), for tests and screen readers. */
export function gridRowBytes(grid: CellGrid, row: number): ByteString {
  let s = ''
  for (let x = 0; x < grid.cols; x++) s += String.fromCharCode((grid.cells[row * grid.cols + x] ?? 0) & 0xff)
  return s
}
