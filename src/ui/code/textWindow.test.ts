import { describe, expect, it } from 'vitest'
import { analyzeCode } from '../../core/oop/analyze'
import {
  HYPERLINK_SELECT_TITLE,
  TEXT_WINDOW_FRAME_COLS,
  TEXT_WINDOW_ROWS,
  drawMessageBar,
  drawTextWindow,
  gridRowBytes,
  hyperlinkOf,
  lineAtRow,
  messageColour,
  titleAfterMove,
  turnTextAt,
  windowTitle,
} from './textWindow'

const prog = (lines: string[]) => analyzeCode(lines.join('\r') + '\r')
const at = (g: ReturnType<typeof drawTextWindow>, x: number, y: number) => {
  const v = g.cells[y * g.cols + x] ?? 0
  return { ch: v & 0xff, attr: v >> 8 }
}

describe('turnTextAt: what one turn shows (OopExecute)', () => {
  const p = prog(['@Guide', '#end', ':touch', 'Hello!', '', 'Welcome.', '#end', ':shot', 'Ouch', '#end'])

  it('starts after the label before the caret and stops at the turn end', () => {
    expect(turnTextAt(p, 3).lines).toEqual(['Hello!', '', 'Welcome.'])
    expect(turnTextAt(p, 5).lines).toEqual(['Hello!', '', 'Welcome.'])
    expect(turnTextAt(p, 6).lines).toEqual(['Hello!', '', 'Welcome.'])
    expect(turnTextAt(p, 6).entryLine).toBe(3)
  })

  it('a caret on a label shows the turn that starts there', () => {
    expect(turnTextAt(p, 7).lines).toEqual(['Ouch'])
    expect(turnTextAt(p, 2).lines).toEqual(['Hello!', '', 'Welcome.'])
  })

  it('the start of the program runs until the first #end', () => {
    expect(turnTextAt(p, 0).lines).toEqual([])
  })

  it('blank lines count only after the first text line; lines are cut at 50', () => {
    const q = prog([':a', '', '', 'x'.repeat(60), '', '#end'])
    expect(turnTextAt(q, 3).lines).toEqual(['x'.repeat(50), ''])
  })

  it('labels do not stop linear flow, moves do', () => {
    const q = prog(['@a', 'One', '/n', 'Two', ':lbl', 'Three', '#end'])
    expect(turnTextAt(q, 1).lines).toEqual(['One'])
    expect(turnTextAt(q, 3).lines).toEqual(['Two', 'Three'])
  })

  it('the window title is the @ line, or Interaction / Scroll', () => {
    expect(windowTitle(prog(['@Guard of the gate']), 'object')).toBe('Guard of the gate')
    expect(windowTitle(prog(['@']), 'scroll')).toBe('Interaction')
    expect(windowTitle(prog(['Hi']), 'object')).toBe('Interaction')
    expect(windowTitle(prog(['Hi']), 'scroll')).toBe('Scroll')
  })
})

describe('drawTextWindow: TXTWIND.PAS geometry and colours', () => {
  const lines = ['$Welcome', 'Plain text', '!yes;Say yes', 'x'.repeat(50)]
  const g = drawTextWindow(lines, 'Guide')

  it('is 19 rows with the frame in $0F', () => {
    expect(g.rows).toBe(TEXT_WINDOW_ROWS)
    expect(gridRowBytes(g, 0).slice(0, TEXT_WINDOW_FRAME_COLS)).toBe('\xc6\xd1' + '\xcd'.repeat(45) + '\xd1\xb5')
    expect(gridRowBytes(g, 18).slice(0, TEXT_WINDOW_FRAME_COLS)).toBe('\xc6\xcf' + '\xcd'.repeat(45) + '\xcf\xb5')
    expect(gridRowBytes(g, 2).slice(0, TEXT_WINDOW_FRAME_COLS)).toBe(' \xc6' + '\xcd'.repeat(45) + '\xb5 ')
    expect(at(g, 1, 5)).toEqual({ ch: 0xb3, attr: 0x0f })
    expect(at(g, 0, 0).attr).toBe(0x0f)
  })

  it('centres the title in $1E', () => {
    const x = Math.trunc((50 - 5) / 2)
    expect(gridRowBytes(g, 1).slice(x, x + 5)).toBe('Guide')
    expect(at(g, x, 1).attr).toBe(0x1e)
    expect(at(g, 2, 1)).toEqual({ ch: 0x20, attr: 0x1e })
  })

  it('selects line 1 in the middle row with » « arrows in $1C', () => {
    expect(at(g, 2, 10)).toEqual({ ch: 0xaf, attr: 0x1c })
    expect(at(g, 46, 10)).toEqual({ ch: 0xae, attr: 0x1c })
  })

  it('centres $ lines in white without the $', () => {
    const x = Math.trunc((50 - '$Welcome'.length) / 2)
    expect(gridRowBytes(g, 10).slice(x, x + 7)).toBe('Welcome')
    expect(at(g, x, 10).attr).toBe(0x1f)
  })

  it('draws plain text at column 4 in $1E and hyperlinks with ► in $1D and white text at column 9', () => {
    expect(gridRowBytes(g, 11).slice(4, 14)).toBe('Plain text')
    expect(at(g, 4, 11).attr).toBe(0x1e)
    expect(at(g, 6, 12)).toEqual({ ch: 0x10, attr: 0x1d })
    expect(gridRowBytes(g, 12).slice(9, 16)).toBe('Say yes')
    expect(at(g, 9, 12).attr).toBe(0x1f)
  })

  it('does not clip long lines: they overwrite the frame and widen the grid', () => {
    expect(g.cols).toBe(54)
    expect(at(g, 47, 13)).toEqual({ ch: 0x78, attr: 0x1e })
    expect(at(g, 53, 13).ch).toBe(0x78)
  })

  it('draws the dotted separators before line 1 and after the last line', () => {
    const row9 = gridRowBytes(g, 9)
    expect([6, 11, 16, 21, 26, 31, 36, 41, 46].every((c) => row9.charCodeAt(c) === 7)).toBe(true)
    expect(row9.charCodeAt(5)).toBe(0x20)
    expect(gridRowBytes(g, 14).charCodeAt(6)).toBe(7)
  })

  it('a hyperlink without ";" shows the whole line', () => {
    const h = drawTextWindow(['!nolink here', 'x'], 'T')
    expect(gridRowBytes(h, 10).slice(9, 21)).toBe('!nolink here')
  })

  it('scrolls with the selection and maps rows back to lines', () => {
    const many = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`)
    const s = drawTextWindow(many, 'T', { linePos: 10 })
    expect(gridRowBytes(s, 10).slice(4, 11)).toBe('Line 10')
    expect(gridRowBytes(s, 3).slice(4, 10)).toBe('Line 3')
    expect(lineAtRow(many, 10, 3)).toBe(3)
    expect(lineAtRow(many, 10, 1)).toBeNull()
  })

  it('shows the selection title on hyperlinks after a move', () => {
    expect(titleAfterMove(lines, 3, 'Guide')).toBe(HYPERLINK_SELECT_TITLE)
    expect(titleAfterMove(lines, 2, 'Guide')).toBe('Guide')
    const s = drawTextWindow(lines, 'Guide', { linePos: 3, titleOverride: HYPERLINK_SELECT_TITLE })
    expect(gridRowBytes(s, 1)).toContain('Press ENTER to select this')
  })

  it('reads hyperlinks like TextWindowSelect (20 characters, cut at ";")', () => {
    expect(hyperlinkOf('!yes;Say yes')).toBe('yes')
    expect(hyperlinkOf('!door:open;Open')).toBe('door:open')
    expect(hyperlinkOf('!' + 'a'.repeat(25) + ';x')).toBe('a'.repeat(20))
    expect(hyperlinkOf('!-help;Help')).toBeNull()
    expect(hyperlinkOf('text')).toBeNull()
  })
})

describe('drawMessageBar', () => {
  it('centres " message " on the 60-column bottom row in colour 9 + P2 mod 7', () => {
    const g = drawMessageBar('Hello')
    const x = Math.trunc((60 - 5) / 2)
    expect(gridRowBytes(g, 0).slice(x, x + 7)).toBe(' Hello ')
    expect(at(g as ReturnType<typeof drawTextWindow>, x + 1, 0).attr).toBe(messageColour(22))
    expect(messageColour(22)).toBe(10)
    expect(messageColour(21)).toBe(9)
    expect(messageColour(20)).toBe(15)
  })
})
