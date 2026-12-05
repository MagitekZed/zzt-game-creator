/**
 * "View as in ZZT": the cells of ZZT's text window for a help document, as
 * TXTWIND.PAS draws it (TextWindowInit(5, 3, 50, 18) frame strings,
 * TextWindowDrawTitle, TextWindowDrawLine). Instead of ZZT's 18-row viewport
 * the whole document is laid out top to bottom (the drawer scrolls it); the
 * selected line gets ZZT's » « arrows. Pure: returns `(attr << 8) | char`
 * cells for src/render's blitCells.
 */

import type { HlpLine } from './parse'

/** TextWindowWidth (ZZT.PAS: TextWindowInit(5, 3, 50, 18)). */
export const ZZT_WINDOW_WIDTH = 50
/** The frame strings are Width − 1 = 49 characters wide. */
export const ZZT_VIEW_COLS = ZZT_WINDOW_WIDTH - 1
/** Rows before the first text line: top border, title, separator, the leading dotted separator (lpos 0). */
export const ZZT_VIEW_HEADER_ROWS = 4

const ATTR_FRAME = 0x0f
const ATTR_TEXT = 0x1e
const ATTR_BRIGHT = 0x1f
const ATTR_LINK_ARROW = 0x1d
const ATTR_ARROWS = 0x1c

const INNER = ZZT_WINDOW_WIDTH - 5 // 45

export interface ZztViewCells {
  readonly cols: number
  readonly rows: number
  readonly cells: Uint16Array
}

/** Row of text line `lineIndex` (0-based) in the view. */
export function zztViewRowOfLine(lineIndex: number): number {
  return ZZT_VIEW_HEADER_ROWS + lineIndex
}

/** Line index at a view row, or -1 for frame rows. */
export function zztViewLineAtRow(row: number, lineCount: number): number {
  const i = row - ZZT_VIEW_HEADER_ROWS
  return i >= 0 && i < lineCount ? i : -1
}

function charCode(ch: string): number {
  const c = ch.charCodeAt(0)
  return c <= 0xff ? c : 0x3f
}

/**
 * Build the view. `selected` is the 0-based index of the line with the
 * » « arrows (ZZT's current line), or -1 for none.
 */
export function zztViewCells(lines: readonly HlpLine[], title: string, selected = -1): ZztViewCells {
  const cols = ZZT_VIEW_COLS
  const rows = ZZT_VIEW_HEADER_ROWS + lines.length + 2
  const cells = new Uint16Array(cols * rows)
  const put = (x: number, y: number, attr: number, ch: number): void => {
    if (x < 0 || x >= cols || y < 0 || y >= rows) return
    cells[y * cols + x] = ((attr & 0xff) << 8) | (ch & 0xff)
  }
  const write = (x: number, y: number, attr: number, text: string): void => {
    for (let i = 0; i < text.length; i++) put(x + i, y, attr, charCode(text[i]))
  }
  const innerLine = String.fromCharCode(205).repeat(INNER)
  const innerEmpty = ' '.repeat(INNER)
  const strTop = String.fromCharCode(198, 209) + innerLine + String.fromCharCode(209, 181)
  const strBottom = String.fromCharCode(198, 207) + innerLine + String.fromCharCode(207, 181)
  const strSep = ' ' + String.fromCharCode(198) + innerLine + String.fromCharCode(181) + ' '
  const strText = ' ' + String.fromCharCode(179) + innerEmpty + String.fromCharCode(179) + ' '
  const arrows = String.fromCharCode(175) + ' '.repeat(INNER - 2) + String.fromCharCode(174)
  const sepChars = innerEmpty.split('')
  for (let i = 1; i <= Math.floor(ZZT_WINDOW_WIDTH / 5); i++) {
    const at = i * 5 + Math.floor((ZZT_WINDOW_WIDTH % 5) / 2) // 1-based Pascal index
    if (at <= INNER) sepChars[at - 1] = String.fromCharCode(7)
  }
  const innerSep = sepChars.join('')

  // Frame and title (TextWindowDrawOpen, TextWindowDrawTitle).
  write(0, 0, ATTR_FRAME, strTop)
  write(0, 1, ATTR_FRAME, strText)
  write(2, 1, ATTR_TEXT, innerEmpty)
  write(Math.trunc((ZZT_WINDOW_WIDTH - title.length) / 2), 1, ATTR_TEXT, title)
  write(0, 2, ATTR_FRAME, strSep)
  for (let y = 3; y < rows - 1; y++) write(0, y, ATTR_FRAME, strText)
  write(0, rows - 1, ATTR_FRAME, strBottom)
  // lpos 0 and LineCount + 1: dotted separators.
  write(2, 3, ATTR_TEXT, innerSep)
  write(2, rows - 2, ATTR_TEXT, innerSep)

  // Text lines (TextWindowDrawLine, withoutFormatting = false).
  lines.forEach((line, i) => {
    const y = zztViewRowOfLine(i)
    if (i === selected) write(2, y, ATTR_ARROWS, arrows)
    else write(2, y, ATTR_TEXT, innerEmpty)
    if (line.raw.length === 0) return
    let x = 4
    let attr = ATTR_TEXT
    switch (line.kind) {
      case 'link':
        put(x + 2, y, ATTR_LINK_ARROW, 16)
        x += 5
        attr = ATTR_BRIGHT
        break
      case 'label':
        attr = ATTR_BRIGHT
        break
      case 'centred':
        attr = ATTR_BRIGHT
        x = Math.trunc((ZZT_WINDOW_WIDTH - line.raw.length) / 2)
        break
      default:
        break
    }
    write(x, y, attr, line.text)
  })
  return { cols, rows, cells }
}
