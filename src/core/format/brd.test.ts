/**
 * .BRD board files: EDITOR.PAS › EditorTransferBoard (docs/research/01-file-format.md §8.1).
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Board } from '../model'
import { bytesEqual, readU16 } from '../bytes'
import { FormatError, ISSUE } from './errors'
import { serializeBoard } from './board'
import { parseBrd, serializeBrd } from './brd'
import { parseWorld } from './world'
import { boardBlock, concat, le16, semanticBoard } from './testUtils'

const DEMO = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))

describe('serializeBrd (export: int16 BoardLen + the board block, nothing else)', () => {
  it('is 2 + BoardLen bytes and keeps the exits', () => {
    const { world } = parseWorld(DEMO)
    for (const board of world.boards) {
      const brd = serializeBrd(board, 'preserve')
      expect(brd.length).toBe(2 + (board.raw?.block.length ?? 0))
      expect(readU16(brd, 0)).toBe(board.raw?.block.length)
      expect(bytesEqual(brd.subarray(2), board.raw?.block ?? new Uint8Array())).toBe(true)
    }
  })
})

describe('parseBrd (import)', () => {
  it('zeroes the four exits like ZZT, keeping everything else', () => {
    const block = boardBlock({ title: 'Exits', info: { exits: [1, 2, 3, 4] }, stats: [{}, { x: 9, y: 9, p3: 5 }] })
    const { board, issues } = parseBrd(concat(le16(block.length), block))
    expect(board.info.exits).toEqual([0, 0, 0, 0])
    expect(board.stats[1]?.p3).toBe(5) // passage destinations are not fixed up
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.BRD_EXITS_RESET, severity: 'info' })])
    // The original bytes are kept in raw; preserve writes the zeroed exits (ZZT persists them at BoardClose).
    expect(Array.from(board.raw?.info.subarray(2, 6) ?? [])).toEqual([1, 2, 3, 4])
    const out = serializeBoard(board, 'preserve')
    const expected = block.slice()
    expected.set([0, 0, 0, 0], 51 + 24 + 2)
    expect(bytesEqual(out, expected)).toBe(true)
  })

  it('round-trips DEMO boards (exits aside)', () => {
    const { world } = parseWorld(DEMO)
    const withExits = world.boards.filter((b) => b.info.exits.some((e) => e !== 0))
    expect(withExits.length).toBeGreaterThan(0)
    for (const board of world.boards) {
      const { board: imported } = parseBrd(serializeBrd(board, 'preserve'))
      const expected: Board = { ...board, info: { ...board.info, exits: [0, 0, 0, 0] } }
      expect(semanticBoard(imported)).toEqual(semanticBoard(expected))
      const clean = parseBrd(serializeBrd(board, 'clean'))
      expect(semanticBoard(clean.board)).toEqual(semanticBoard(expected))
    }
  })

  it('ignores and reports bytes after BoardLen', () => {
    const block = boardBlock()
    const { board, issues } = parseBrd(concat(le16(block.length), block, [1, 2, 3]))
    expect(board.parseError).toBeUndefined()
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.BRD_TRAILING })])
  })

  it('a truncated .BRD gives an opaque board', () => {
    const block = boardBlock()
    const { board, issues } = parseBrd(concat(le16(block.length), block.subarray(0, 150)))
    expect(board.parseError).toBeDefined()
    expect(issues.map((i) => i.code)).toContain(ISSUE.BOARD_TRUNCATED)
    expect(bytesEqual(serializeBrd(board, 'clean').subarray(2), block.subarray(0, 150))).toBe(true)
  })

  it('a block that decodes completely but is shorter than BoardLen is opaque too', () => {
    const block = boardBlock({ surplus: [7, 7] })
    const { board } = parseBrd(concat(le16(block.length), block.subarray(0, block.length - 1)))
    expect(board.parseError).toMatch(/shorter than its length prefix/)
  })

  it('throws FormatError for a file shorter than the length prefix', () => {
    expect(() => parseBrd(new Uint8Array(1))).toThrow(FormatError)
    expect(() => parseBrd(new Uint8Array(0))).toThrow(FormatError)
  })
})
