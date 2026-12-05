/**
 * typeText against EDITOR.PAS F4 text entry (02 §13.6, §16).
 */

import { describe, expect, it } from 'vitest'
import { E } from '../elements'
import { typeText } from './text'
import { openBoard, tileAt, withStat } from './testUtils'

describe('typeText (F4)', () => {
  it('writes one text tile per character with the character in the colour byte', () => {
    const { board, report } = typeText(openBoard(), 5, 3, 'Hi!', E.TEXT_WHITE)
    expect([5, 6, 7].map((x) => tileAt(board, x, 3))).toEqual([
      { element: E.TEXT_WHITE, color: 0x48 },
      { element: E.TEXT_WHITE, color: 0x69 },
      { element: E.TEXT_WHITE, color: 0x21 },
    ])
    expect(report).toMatchObject({ written: 3, dropped: 0, refused: [] })
  })

  it('stops at the right edge', () => {
    const { board, report } = typeText(openBoard(), 58, 3, 'ABCD', E.TEXT_BLUE)
    expect(tileAt(board, 60, 3)).toEqual({ element: E.TEXT_BLUE, color: 0x43 })
    expect(report).toMatchObject({ written: 3, dropped: 1 })
  })

  it('stops at the player (ZZT cannot overwrite it)', () => {
    const { board, report } = typeText(openBoard(30, 12), 28, 12, 'abcd', E.TEXT_RED)
    expect(tileAt(board, 29, 12)).toEqual({ element: E.TEXT_RED, color: 0x62 })
    expect(tileAt(board, 30, 12).element).toBe(E.PLAYER)
    expect(tileAt(board, 31, 12).element).toBe(E.EMPTY)
    expect(report).toMatchObject({ written: 2, dropped: 2 })
    expect(report.refused[0]).toMatchObject({ x: 30, y: 12, reason: 'player' })
  })

  it('removes stats it types over and accepts every byte', () => {
    const b = withStat(openBoard(), 5, 3, E.OBJECT, 0x0e)
    const { board, report } = typeText(b, 5, 3, '\u0000ÿ', E.TEXT_GREEN)
    expect(board.stats).toHaveLength(1)
    expect(report.removedStats).toHaveLength(1)
    expect(tileAt(board, 5, 3)).toEqual({ element: E.TEXT_GREEN, color: 0 })
    expect(tileAt(board, 6, 3)).toEqual({ element: E.TEXT_GREEN, color: 0xff })
  })

  it('rejects non-text elements, Unicode text, and reports a start outside the board', () => {
    expect(() => typeText(openBoard(), 1, 1, 'a', E.SOLID)).toThrow(RangeError)
    expect(() => typeText(openBoard(), 1, 1, '░', E.TEXT_WHITE)).toThrow(RangeError)
    const b = openBoard()
    const out = typeText(b, 61, 1, 'a', E.TEXT_WHITE)
    expect(out.board).toBe(b)
    expect(out.report).toMatchObject({ written: 0, dropped: 1 })
  })
})
