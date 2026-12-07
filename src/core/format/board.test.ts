/**
 * Board blocks built byte by byte (testUtils builders, independent of the
 * writer), checked against GAME.PAS › BoardOpen / BoardClose semantics
 * (docs/research/01-file-format.md §4) and the preserve/clean policy (§10.1).
 */

import { describe, expect, it } from 'vitest'
import { resolveCode } from '../model'
import type { Board } from '../model'
import { bytesEqual, readI16 } from '../bytes'
import { FormatError, ISSUE } from './errors'
import type { FormatIssue } from './errors'
import { boardByteSize, parseBoardBlock, serializeBoard } from './board'
import { decodeRle, encodeRle } from './rle'
import { DEFAULT_RLE, boardBlock, makeBoard, makeStat, rleBytes, semanticBoard } from './testUtils'
import type { StatSpec } from './testUtils'

const codes = (issues: FormatIssue[]): string[] => issues.map((i) => i.code)

/** Preserve must reproduce the block; clean must re-parse to the same semantics; sizes must agree. */
function expectRoundTrips(block: Uint8Array, board: Board): void {
  const preserve = serializeBoard(board, 'preserve')
  expect(bytesEqual(preserve, block)).toBe(true)
  expect(boardByteSize(board, 'preserve')).toBe(block.length)
  const clean = serializeBoard(board, 'clean')
  expect(boardByteSize(board, 'clean')).toBe(clean.length)
  const again = parseBoardBlock(clean)
  expect(semanticBoard(again.board)).toEqual(semanticBoard(board))
}

/** Offset of StatCount in a block whose RLE has `runs` triples. */
const statCountAt = (runs: number): number => 51 + 3 * runs + 86

describe('parseBoardBlock: a canonical block', () => {
  const block = boardBlock({ title: 'Title screen', info: { startX: 30, startY: 12 } })

  it('decodes every field (01 §4.1, §4.5, §4.7)', () => {
    const { board, issues } = parseBoardBlock(block, { boardIndex: 3 })
    expect(issues).toEqual([])
    expect(board.parseError).toBeUndefined()
    expect(board.title).toBe('Title screen')
    expect(board.elements[689]).toBe(4)
    expect(board.colors[689]).toBe(0x1f)
    expect(board.info).toEqual({
      maxShots: 255,
      isDark: 0,
      exits: [0, 0, 0, 0],
      reenterWhenZapped: 0,
      message: '',
      startPlayerX: 30,
      startPlayerY: 12,
      timeLimitSec: 0,
    })
    expect(board.stats).toHaveLength(1)
    expect(board.stats[0]).toMatchObject({ x: 30, y: 12, cycle: 1, follower: -1, leader: -1, code: '', bindIndex: 0 })
    expect(board.raw?.block.length).toBe(block.length)
    expect(board.raw?.rle.length).toBe(24)
    expect(board.raw?.surplus.length).toBe(0)
    expect(block.length).toBe(196) // 01 §11: 51 + 24 + 86 + 2 + 33
  })

  it('writes the same bytes in both modes (nothing to normalize)', () => {
    const { board } = parseBoardBlock(block)
    expect(bytesEqual(serializeBoard(board, 'clean'), block)).toBe(true)
    expectRoundTrips(block, board)
  })

  it('does not alias the input buffer', () => {
    const copy = block.slice()
    const { board } = parseBoardBlock(copy)
    copy.fill(0xee)
    expect(board.title).toBe('Title screen')
    expect(board.raw?.block[1]).toBe(0x54)
  })
})

describe('non-canonical but valid RLE (01 §4.4, §10.1)', () => {
  it('Count-0 runs are 256 tiles: preserved byte for byte, re-encoded canonically in clean mode', () => {
    // 689 empty tiles as 256 + 256 + 177, then the default tail.
    const rle: Array<[number, number, number]> = [[0, 0, 0], [0, 0, 0], [177, 0, 0], ...DEFAULT_RLE.slice(3)]
    const block = boardBlock({ rle })
    const { board, issues } = parseBoardBlock(block)
    expect(codes(issues)).toEqual([ISSUE.RLE_COUNT_ZERO])
    expect(board.elements[689]).toBe(4)
    expectRoundTrips(block, board)
    const clean = serializeBoard(board, 'clean')
    expect(Array.from(clean.subarray(51, 51 + 24))).toEqual(rleBytes(DEFAULT_RLE))
  })

  it('split runs are preserved, then canonical in clean mode', () => {
    const rle: Array<[number, number, number]> = [[1, 0, 0], [254, 0, 0], ...DEFAULT_RLE.slice(1)]
    const block = boardBlock({ rle })
    const { board, issues } = parseBoardBlock(block)
    expect(codes(issues)).toEqual([ISSUE.RLE_NONCANONICAL])
    expect(issues[0]?.severity).toBe('info')
    expectRoundTrips(block, board)
    expect(serializeBoard(board, 'clean').length).toBe(block.length - 3)
  })

  it('an overshooting last run is cut at tile 1500 and the following fields still parse', () => {
    const rle: Array<[number, number, number]> = [...DEFAULT_RLE.slice(0, 7), [200, 0, 0]]
    const block = boardBlock({ rle, title: 'Over', info: { maxShots: 9 } })
    const { board, issues } = parseBoardBlock(block)
    expect(codes(issues)).toEqual([ISSUE.RLE_OVERSHOOT])
    expect(board.parseError).toBeUndefined()
    expect(board.info.maxShots).toBe(9)
    expect(board.stats).toHaveLength(1)
    expectRoundTrips(block, board)
  })

  it('preserve keeps the original RLE while tiles are unchanged, and re-encodes after an edit', () => {
    const rle: Array<[number, number, number]> = [[1, 0, 0], [254, 0, 0], ...DEFAULT_RLE.slice(1)]
    const { board } = parseBoardBlock(boardBlock({ rle }))
    const elements = board.elements.slice()
    elements[0] = 22
    const edited = { ...board, elements }
    const out = serializeBoard(edited, 'preserve')
    expect(Array.from(out.subarray(51, 54))).toEqual([1, 22, 0])
    expect(bytesEqual(out.subarray(51, 51 + 27), encodeRle(elements, board.colors))).toBe(true)
    expect(boardByteSize(edited, 'preserve')).toBe(out.length)
  })
})

describe('too few tiles (01 §4.4: the decoder consumes the following bytes as runs)', () => {
  it('misparses the following fields without crashing', () => {
    // Runs total 1400 instead of 1500; BoardOpen then reads TBoardInfo bytes as triples.
    const rle: Array<[number, number, number]> = [
      [255, 0, 0],
      [255, 0, 0],
      [179, 0, 0],
      [1, 4, 0x1f],
      [255, 0, 0],
      [255, 0, 0],
      [200, 0, 0],
    ]
    const block = boardBlock({ rle, info: { maxShots: 255, isDark: 0, exits: [7, 0, 0, 0] } })
    const result = parseBoardBlock(block)
    // First info bytes read as a triple: Count 255 (MaxShots), element 0, colour 7: overshoots by 155.
    expect(result.board.elements[1400]).toBe(0)
    expect(result.board.colors[1400]).toBe(7)
    expect(codes(result.issues)).toContain(ISSUE.RLE_OVERSHOOT)
    // Everything after is shifted by 3 bytes: the stat record is cut short at the end of the block.
    expect(result.board.parseError).toBeDefined()
    expect(codes(result.issues)).toContain(ISSUE.BOARD_TRUNCATED)
    // Opaque: written back verbatim in both modes.
    expect(bytesEqual(serializeBoard(result.board, 'preserve'), block)).toBe(true)
    expect(bytesEqual(serializeBoard(result.board, 'clean'), block)).toBe(true)
  })
})

describe('truncated blocks become opaque (model.ts parseError; 01 §6.1)', () => {
  const full = boardBlock({ title: 'Cut', stats: [{}, { x: 5, y: 5, code: '@obj\r#end\r' }] })
  const cases: Array<[string, number]> = [
    ['empty block', 0],
    ['inside the title', 20],
    ['inside the tiles', 51 + 10],
    ['inside the board info', 51 + 24 + 40],
    ['before StatCount', 51 + 24 + 86 + 1],
    ['inside a stat record', 51 + 24 + 86 + 2 + 33 + 10],
    ['inside the code (DataLen beyond the block)', full.length - 4],
  ]
  for (const [what, cut] of cases) {
    it(`cut ${what}: opaque, raw.block kept, written verbatim`, () => {
      const block = full.slice(0, cut)
      const { board, issues } = parseBoardBlock(block, { boardIndex: 7 })
      expect(board.parseError).toMatch(/truncated/)
      const truncation = issues.filter((i) => i.code === ISSUE.BOARD_TRUNCATED)
      expect(truncation).toHaveLength(1)
      expect(truncation[0]).toMatchObject({ severity: 'error', board: 7 })
      expect(bytesEqual(board.raw?.block ?? new Uint8Array(1), block)).toBe(true)
      expect(board.elements).toHaveLength(1500)
      expect(bytesEqual(serializeBoard(board, 'preserve'), block)).toBe(true)
      expect(bytesEqual(serializeBoard(board, 'clean'), block)).toBe(true)
      expect(boardByteSize(board, 'clean')).toBe(block.length)
      expect(boardByteSize(board, 'preserve')).toBe(block.length)
    })
  }

  it('keeps a best-effort decode: the partial code of the cut stat', () => {
    const { board } = parseBoardBlock(full.slice(0, full.length - 4))
    expect(board.title).toBe('Cut')
    expect(board.stats).toHaveLength(2)
    expect(board.stats[1]?.code).toBe('@obj\r#')
  })
})

describe('surplus bytes inside a block (01 §6.1 "Too large: extra bytes are ignored")', () => {
  const block = boardBlock({ surplus: [1, 2, 3, 0xff] })

  it('are reported, kept in raw.surplus, preserved, and dropped by clean export', () => {
    const { board, issues } = parseBoardBlock(block)
    expect(codes(issues)).toEqual([ISSUE.BOARD_SURPLUS])
    expect(Array.from(board.raw?.surplus ?? [])).toEqual([1, 2, 3, 0xff])
    expectRoundTrips(block, board)
    expect(serializeBoard(board, 'clean').length).toBe(block.length - 4)
  })
})

describe('string fields (01 §0.3)', () => {
  it('junk tails are kept in preserve mode and zeroed in clean mode', () => {
    const block = boardBlock({
      title: 'Hall',
      titleTail: [0x41, 0x42, 0x43],
      info: { message: 'Hi', messageTail: [0x99, 0x98] },
    })
    const { board, issues } = parseBoardBlock(block)
    expect(issues).toEqual([])
    expect(board.title).toBe('Hall')
    expect(board.info.message).toBe('Hi')
    expectRoundTrips(block, board)
    const clean = serializeBoard(board, 'clean')
    expect(Array.from(clean.subarray(0, 8))).toEqual([4, 0x48, 0x61, 0x6c, 0x6c, 0, 0, 0])
    expect(Array.from(clean.subarray(51 + 24 + 7, 51 + 24 + 12))).toEqual([2, 0x48, 0x69, 0, 0])
  })

  it('an edited title is rewritten with a zeroed tail; the unchanged message keeps its junk', () => {
    const block = boardBlock({ title: 'Hall', titleTail: [0x41, 0x42], info: { message: 'Hi', messageTail: [0x99] } })
    const { board } = parseBoardBlock(block)
    const out = serializeBoard({ ...board, title: 'Ok' }, 'preserve')
    expect(Array.from(out.subarray(0, 7))).toEqual([2, 0x4f, 0x6b, 0, 0, 0, 0])
    expect(out[51 + 24 + 7 + 3]).toBe(0x99)
  })

  it('a length byte over capacity is reported, kept by preserve, clamped by clean', () => {
    const block = boardBlock({ title: 'X'.repeat(50), titleLength: 77 })
    const { board, issues } = parseBoardBlock(block)
    expect(codes(issues)).toEqual([ISSUE.STRING_TOO_LONG])
    expect(issues[0]?.severity).toBe('error')
    expect(board.title).toBe('X'.repeat(50))
    expect(bytesEqual(serializeBoard(board, 'preserve'), block)).toBe(true)
    expect(serializeBoard(board, 'clean')[0]).toBe(50)
  })

  it('the board message length over 58 is reported', () => {
    const { issues } = parseBoardBlock(boardBlock({ info: { message: 'm', messageLength: 59 } }))
    expect(codes(issues)).toEqual([ISSUE.STRING_TOO_LONG])
  })

  it('the writer cuts a too-long model title to 50 characters (a writer must keep L <= N)', () => {
    const out = serializeBoard(makeBoard({ title: 'Y'.repeat(60) }), 'clean')
    expect(out[0]).toBe(50)
    expect(out[50]).toBe(0x59)
  })
})

describe('element IDs (01 §9; 04 E-ID-1/2)', () => {
  it('reports elements above 53 (error) and 46 (warning), keeping the values', () => {
    const rle: Array<[number, number, number]> = [[1, 200, 0], [1, 46, 0], [253, 0, 0], ...DEFAULT_RLE.slice(1)]
    const block = boardBlock({ rle, stats: [{ underElement: 99 }] })
    const { board, issues } = parseBoardBlock(block)
    expect(board.elements[0]).toBe(200)
    expect(board.elements[1]).toBe(46)
    expect(board.stats[0]?.underElement).toBe(99)
    const byCode = issues.map((i) => [i.code, i.severity, i.stat])
    expect(byCode).toContainEqual([ISSUE.ELEMENT_OUT_OF_RANGE, 'error', undefined])
    expect(byCode).toContainEqual([ISSUE.ELEMENT_UNDEFINED, 'warning', undefined])
    expect(byCode).toContainEqual([ISSUE.ELEMENT_OUT_OF_RANGE, 'error', 0])
    expectRoundTrips(block, board)
  })
})

describe('stat positions (01 §4.7 message timer; 04 S-POS)', () => {
  it('a stat at (0,0) is kept and reported as the message timer, at info level (ZZT writes it itself; harmless)', () => {
    const block = boardBlock({ stats: [{}, { x: 0, y: 0, p2: 5 }] })
    const { board, issues } = parseBoardBlock(block)
    expect(board.stats[1]).toMatchObject({ x: 0, y: 0, p2: 5 })
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.STAT_MESSAGE_TIMER, severity: 'info', stat: 1 })])
    // Nothing a "problems ZZT may trip on" notice would count (error or warning).
    expect(issues.filter((i) => i.severity !== 'info')).toEqual([])
    expectRoundTrips(block, board)
  })

  it('a stat outside the board is reported as an error', () => {
    const { issues } = parseBoardBlock(boardBlock({ stats: [{}, { x: 61, y: 3 }] }))
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.STAT_OUT_OF_BOARD, severity: 'error', stat: 1 })])
  })

  it('stat 0 at (0,0) is not the message timer (DisplayMessage only adds a new stat): it stays an out-of-board error', () => {
    const { issues } = parseBoardBlock(boardBlock({ stats: [{ x: 0, y: 0 }] }))
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.STAT_OUT_OF_BOARD, severity: 'error', stat: 0 })])
  })

  it('only exactly (0,0) is the message timer: other edge-ring positions stay out-of-board errors', () => {
    for (const [x, y] of [
      [0, 1],
      [1, 0],
      [0, 26],
      [61, 0],
    ] as const) {
      const { issues } = parseBoardBlock(boardBlock({ stats: [{}, { x, y }] }))
      expect(issues).toEqual([expect.objectContaining({ code: ISSUE.STAT_OUT_OF_BOARD, severity: 'error', stat: 1 })])
    }
  })
})

describe('StatCount (01 §4.6)', () => {
  it('StatCount 0 with code on the player: the code is read and kept', () => {
    const block = boardBlock({ stats: [{ code: '@player\r#end\r' }] })
    expect(readI16(block, statCountAt(8))).toBe(0)
    const { board, issues } = parseBoardBlock(block)
    expect(issues).toEqual([])
    expect(board.stats).toHaveLength(1)
    expect(board.stats[0]?.code).toBe('@player\r#end\r')
    expectRoundTrips(block, board)
    expect(boardByteSize(board)).toBe(196 + 13)
  })

  it('StatCount > 150 is reported and every record is still read', () => {
    const stats: StatSpec[] = Array.from({ length: 153 }, (_, i) => ({ x: (i % 60) + 1, y: Math.floor(i / 60) + 1 }))
    const block = boardBlock({ stats })
    const { board, issues } = parseBoardBlock(block)
    expect(board.stats).toHaveLength(153)
    expect(codes(issues)).toEqual([ISSUE.STAT_COUNT_OVER_LIMIT])
    expectRoundTrips(block, board)
  })

  it('negative StatCount loads no stats; preserve keeps the exact value, clean writes -1', () => {
    const block = boardBlock({ stats: [], statCount: -5 })
    const { board, issues } = parseBoardBlock(block)
    expect(board.stats).toEqual([])
    expect(codes(issues)).toEqual([ISSUE.STAT_COUNT_NEGATIVE])
    expect(bytesEqual(serializeBoard(board, 'preserve'), block)).toBe(true)
    expect(readI16(serializeBoard(board, 'clean'), statCountAt(8))).toBe(-1)
  })
})

describe('#bind: negative DataLen (01 §4.8)', () => {
  /** Owner 1 with code; 2 binds to 1; 3 binds to 2 (ZZT's BoardClose writes the highest earlier sharer). */
  const zztStyle = boardBlock({
    stats: [
      {},
      { x: 2, y: 2, code: '@a\r#walk n\r', pointer: [7, 0, 0xd3, 0x39] },
      { x: 3, y: 2, dataLen: -1, pointer: [7, 0, 0xd3, 0x39] },
      { x: 4, y: 2, dataLen: -2, pointer: [7, 0, 0xd3, 0x39] },
    ],
  })

  it('reads bindIndex = k as stored and resolves the shared code', () => {
    const { board, issues } = parseBoardBlock(zztStyle)
    expect(issues).toEqual([])
    expect(board.stats.map((s) => s.bindIndex)).toEqual([0, 0, 1, 2])
    expect(board.stats.map((s) => s.code)).toEqual(['', '@a\r#walk n\r', '', ''])
    expect(resolveCode(board, 3)).toBe('@a\r#walk n\r')
  })

  it('preserve keeps the highest-k references; clean rewrites every member to -owner', () => {
    const { board } = parseBoardBlock(zztStyle)
    expectRoundTrips(zztStyle, board)
    const clean = serializeBoard(board, 'clean')
    const statsAt = statCountAt(8) + 2
    const dataLen = (i: number, codeBefore: number): number => readI16(clean, statsAt + 33 * i + codeBefore + 23)
    expect(dataLen(1, 0)).toBe(11)
    expect(dataLen(2, 11)).toBe(-1)
    expect(dataLen(3, 11)).toBe(-1)
    // Clean zeroes the junk Data pointers.
    expect(Array.from(clean.subarray(statsAt + 33 + 17, statsAt + 33 + 21))).toEqual([0, 0, 0, 0])
    // Code is counted once (04 §4.2).
    expect(boardByteSize(board)).toBe(196 + 3 * 33 + 11)
  })

  it('a forward bind is reported, kept as read, and written back unchanged in both modes', () => {
    const block = boardBlock({ stats: [{}, { x: 2, y: 2, dataLen: -2 }, { x: 3, y: 3, code: 'x\r' }] })
    const { board, issues } = parseBoardBlock(block)
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.BIND_FORWARD, severity: 'error', stat: 1 })])
    expect(board.stats[1]?.bindIndex).toBe(2)
    expectRoundTrips(block, board)
    expect(bytesEqual(serializeBoard(board, 'clean'), block)).toBe(true)
  })

  it('a self bind and a bound player are reported', () => {
    const self = parseBoardBlock(boardBlock({ stats: [{}, { x: 2, y: 2, dataLen: -1 }] }))
    expect(codes(self.issues)).toEqual([ISSUE.BIND_SELF])
    const player = parseBoardBlock(boardBlock({ stats: [{ dataLen: -1 }, { x: 2, y: 2, code: 'a\r' }] }))
    expect(codes(player.issues)).toEqual([ISSUE.BIND_FORWARD])
  })

  it('clean mode leaves a chain through an invalid bind as read', () => {
    // 2 -> 1 (valid link), but 1 -> 3 (forward): no owner can be derived.
    const block = boardBlock({ stats: [{}, { x: 2, y: 2, dataLen: -3 }, { x: 3, y: 2, dataLen: -1 }, { x: 4, y: 2, code: 'z\r' }] })
    const { board } = parseBoardBlock(block)
    expect(bytesEqual(serializeBoard(board, 'clean'), block)).toBe(true)
  })
})

describe('writer', () => {
  it('serializeBoard(preserve) of a board without raw bytes equals clean', () => {
    const board = makeBoard({ title: 'New', stats: [makeStat(), makeStat({ x: 3, y: 3, code: '#end\r' })] })
    expect(bytesEqual(serializeBoard(board, 'preserve'), serializeBoard(board, 'clean'))).toBe(true)
  })

  it('preserve keeps a stat record\'s pointer junk when only its position changes', () => {
    const block = boardBlock({ stats: [{ pointer: [1, 2, 3, 4], unk: [5, 6, 7, 8, 9, 10, 11, 12] }] })
    const { board } = parseBoardBlock(block)
    const moved = { ...board, stats: [{ ...(board.stats[0] ?? makeStat()), x: 31 }] }
    const out = serializeBoard(moved, 'preserve')
    const at = statCountAt(8) + 2
    expect(out[at]).toBe(31)
    expect(Array.from(out.subarray(at + 17, at + 21))).toEqual([1, 2, 3, 4])
    expect(Array.from(out.subarray(at + 25, at + 33))).toEqual([5, 6, 7, 8, 9, 10, 11, 12])
  })

  it('preserve zeroes the Data pointer of a stat that loses its code or bind (01 §4.7 bind-detection hazard)', () => {
    const block = boardBlock({
      stats: [
        { pointer: [9, 9, 9, 9] }, // DataLen 0 with junk: ZZT's own, kept
        { x: 2, y: 2, code: 'a\r', pointer: [7, 0, 0xd3, 0x39] },
        { x: 3, y: 2, dataLen: -1, pointer: [7, 0, 0xd3, 0x39] },
        { x: 4, y: 2, code: 'b\r', pointer: [8, 0, 0xd3, 0x39] },
      ],
    })
    const { board } = parseBoardBlock(block)
    const stats = board.stats.map((s, i) => (i === 1 ? { ...s, code: '' } : i === 2 ? { ...s, bindIndex: 0 } : s))
    const out = serializeBoard({ ...board, stats }, 'preserve')
    const at = statCountAt(8) + 2
    const ptr = (offset: number): number[] => Array.from(out.subarray(offset + 17, offset + 21))
    expect(ptr(at)).toEqual([9, 9, 9, 9])
    expect(ptr(at + 33)).toEqual([0, 0, 0, 0])
    expect(ptr(at + 66)).toEqual([0, 0, 0, 0])
    expect(ptr(at + 99)).toEqual([8, 0, 0xd3, 0x39])
    const again = parseBoardBlock(out).board
    expect(again.stats.map((s) => [s.code, s.bindIndex])).toEqual([
      ['', 0],
      ['', 0],
      ['', 0],
      ['b\r', 0],
    ])
  })

  it('throws FormatError for code longer than a DataLen can describe', () => {
    const board = makeBoard({ stats: [makeStat(), makeStat({ x: 2, y: 2, code: 'a'.repeat(40000) })] })
    expect(() => serializeBoard(board, 'clean')).toThrow(FormatError)
    expect(boardByteSize(board)).toBe(196 + 33 + 40000)
  })

  it('reports a board block above 20,000 bytes (04 B-SIZE-1)', () => {
    const big = boardBlock({ stats: [{}, { x: 2, y: 2, code: 'a'.repeat(20000) }] })
    const { board, issues } = parseBoardBlock(big)
    expect(codes(issues)).toEqual([ISSUE.BOARD_TOO_LARGE])
    expectRoundTrips(big, board)
  })

  it('clean RLE decodes back to the model tiles', () => {
    const board = makeBoard()
    const dec = decodeRle(serializeBoard(board, 'clean'), 51)
    expect(bytesEqual(dec.elements, board.elements)).toBe(true)
  })
})
