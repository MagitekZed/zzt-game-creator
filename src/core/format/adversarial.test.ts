/**
 * Adversarial verification of the format package (independent of the
 * implementer's own tests). Each rule is re-derived from the Pascal source:
 * GAME.PAS › BoardOpen / BoardClose / WorldLoad / WorldSave and
 * EDITOR.PAS › EditorTransferBoard, cross-checked with
 * docs/research/01-file-format.md.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Board } from '../model'
import { bytesEqual, readI16, readU16 } from '../bytes'
import { FormatError, ISSUE } from './errors'
import type { FormatIssue } from './errors'
import { boardByteSize, parseBoardBlock, serializeBoard } from './board'
import { decodeRle, encodeRle } from './rle'
import { parseWorld, serializeWorld } from './world'
import { parseBrd, serializeBrd } from './brd'
import {
  DEFAULT_RLE,
  boardBlock,
  concat,
  le16,
  makeBoard,
  makeRng,
  makeStat,
  makeWorld,
  semanticWorld,
  worldBytes,
} from './testUtils'

const DEMO = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))

const codes = (issues: FormatIssue[]): string[] => issues.map((i) => i.code)

/** Offset of StatCount inside a block whose RLE has `runs` triples (01 §4.1: 51 + 3R + 86). */
const statCountAt = (runs: number): number => 51 + 3 * runs + 86
/** Offset of stat record `i` when no earlier stat has code. */
const statAt = (runs: number, i: number): number => statCountAt(runs) + 2 + 33 * i

/** A uniform RLE covering exactly 1500 tiles: 5 x 255 + 225 (01 §4.10 minimum). */
const UNIFORM: Array<[number, number, number]> = [
  [255, 0, 0],
  [255, 0, 0],
  [255, 0, 0],
  [255, 0, 0],
  [255, 0, 0],
  [225, 0, 0],
]

// ---------------------------------------------------------------------------
// RLE boundaries (BoardOpen: `if rle.Count <= 0 then read`, `rle.Count := rle.Count - 1` on a byte)
// ---------------------------------------------------------------------------

describe('adversarial: RLE boundaries', () => {
  it('a Count-0 run starting at tile 1244 ends exactly at tile 1500 (no overshoot)', () => {
    // 4 x 255 = 1020, + 224 = 1244 tiles, then Count 0 = 256 tiles -> 1500.
    const bytes = new Uint8Array([255, 1, 1, 255, 1, 1, 255, 1, 1, 255, 1, 1, 224, 1, 1, 0, 2, 2])
    const r = decodeRle(bytes)
    expect(r.truncated).toBe(false)
    expect(r.tiles).toBe(1500)
    expect(r.overshoot).toBe(0)
    expect(r.zeroCountRuns).toBe(1)
    expect(r.end).toBe(18)
    expect(r.elements[1243]).toBe(1)
    expect(r.elements[1244]).toBe(2)
    expect(r.elements[1499]).toBe(2)
    expect(codes(r.issues)).toEqual([ISSUE.RLE_COUNT_ZERO])
  })

  it('a Count-0 run starting at tile 1245 overshoots by one tile', () => {
    const bytes = new Uint8Array([255, 1, 1, 255, 1, 1, 255, 1, 1, 255, 1, 1, 225, 1, 1, 0, 2, 2, 9, 9, 9])
    const r = decodeRle(bytes)
    expect(r.overshoot).toBe(1)
    expect(r.end).toBe(18) // the triple after it is not consumed
    expect(codes(r.issues).sort()).toEqual([ISSUE.RLE_COUNT_ZERO, ISSUE.RLE_OVERSHOOT].sort())
  })

  it('six Count-0 runs (6 x 256 = 1536) overshoot by 36 and the decoder stops after the sixth', () => {
    const bytes = new Uint8Array([0, 5, 5, 0, 5, 5, 0, 5, 5, 0, 5, 5, 0, 5, 5, 0, 5, 5, 7, 7, 7])
    const r = decodeRle(bytes)
    expect(r.runs).toBe(6)
    expect(r.end).toBe(18)
    expect(r.overshoot).toBe(36)
    expect(r.elements.every((e) => e === 5)).toBe(true)
  })

  it('a final run of 255 that ends exactly at tile 1500 is canonical', () => {
    // 1245 tiles of A then 255 of B.
    const elements = new Uint8Array(1500)
    elements.fill(2, 1245)
    const enc = encodeRle(elements, new Uint8Array(1500))
    // 4 x 255 = 1020, 1245 - 1020 = 225, then 255 tiles of element 2 closing at tile 1500.
    expect(Array.from(enc)).toEqual([255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 225, 0, 0, 255, 2, 0])
    const dec = decodeRle(enc)
    expect(dec.canonical).toBe(true)
    expect(dec.overshoot).toBe(0)
  })

  it('1500 identical tiles encode as 255 x 5 + 225 and the last tile alone closes a run', () => {
    const elements = new Uint8Array(1500)
    expect(Array.from(encodeRle(elements, new Uint8Array(1500)))).toEqual(UNIFORM.flat())
    elements[1499] = 7
    expect(Array.from(encodeRle(elements, new Uint8Array(1500)))).toEqual([
      255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 224, 0, 0, 1, 7, 0,
    ])
  })

  it('a run of exactly 256 identical tiles splits 255 + 1 (BoardClose: rle.Count < 255)', () => {
    const elements = new Uint8Array(1500).fill(3)
    elements.fill(4, 256)
    const enc = Array.from(encodeRle(elements, new Uint8Array(1500)))
    expect(enc.slice(0, 6)).toEqual([255, 3, 0, 1, 3, 0])
  })

  it('colour bytes above 127 and element bytes above 53 are kept exactly', () => {
    const elements = new Uint8Array(1500).fill(200)
    const colors = new Uint8Array(1500).fill(0xff)
    elements[0] = 0x80
    colors[0] = 0x80
    const enc = encodeRle(elements, colors)
    const dec = decodeRle(enc)
    expect(bytesEqual(dec.elements, elements)).toBe(true)
    expect(bytesEqual(dec.colors, colors)).toBe(true)
    expect(dec.canonical).toBe(true)
  })

  it('an empty buffer or an offset past the end is a truncation, never a throw', () => {
    expect(decodeRle(new Uint8Array(0)).truncated).toBe(true)
    expect(decodeRle(new Uint8Array(10), 100).truncated).toBe(true)
    expect(decodeRle(new Uint8Array([1, 1]), 0).tiles).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Signedness (Turbo Pascal integer = int16, byte = unsigned; 01 §0.2)
// ---------------------------------------------------------------------------

describe('adversarial: signedness of every numeric field', () => {
  const block = boardBlock({
    rle: UNIFORM,
    info: { maxShots: 0xff, isDark: 0x80, exits: [0xff, 0x81, 0x7f, 0x80], reenter: 0xfe, startX: 0xc8, startY: 0xff, timeLimit: -1 },
    stats: [
      {
        x: 0xff,
        y: 0x80,
        stepX: -1,
        stepY: -32768,
        cycle: 32767,
        p1: 0xff,
        p2: 0x80,
        p3: 0x81,
        follower: -2,
        leader: 0x7fff,
        underElement: 0xff,
        underColor: 0x80,
        dataPos: -1,
      },
    ],
  })

  it('decodes bytes as unsigned and integers as signed int16', () => {
    const { board } = parseBoardBlock(block)
    expect(board.info).toEqual({
      maxShots: 255,
      isDark: 128,
      exits: [255, 129, 127, 128],
      reenterWhenZapped: 254,
      message: '',
      startPlayerX: 200,
      startPlayerY: 255,
      timeLimitSec: -1,
    })
    const s = board.stats[0]
    expect(s).toMatchObject({
      x: 255,
      y: 128,
      stepX: -1,
      stepY: -32768,
      cycle: 32767,
      p1: 255,
      p2: 128,
      p3: 129,
      follower: -2,
      leader: 32767,
      underElement: 255,
      underColor: 128,
      dataPos: -1,
      code: '',
      bindIndex: 0,
    })
  })

  it('writes them back identically in both modes', () => {
    const { board } = parseBoardBlock(block)
    expect(bytesEqual(serializeBoard(board, 'preserve'), block)).toBe(true)
    expect(bytesEqual(serializeBoard(board, 'clean'), block)).toBe(true)
  })

  it('world info int16 fields are signed', () => {
    const bytes = worldBytes({
      info: { ammo: -1, gems: -32768, health: -10, currentBoard: -1, torches: 0x7fff, score: -5, boardTimeSec: -2, isSave: 0xff },
      blocks: [boardBlock()],
    })
    const { world } = parseWorld(bytes)
    expect(world.info).toMatchObject({
      ammo: -1,
      gems: -32768,
      health: -10,
      currentBoard: -1,
      torches: 32767,
      score: -5,
      boardTimeSec: -2,
      isSave: 255,
    })
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
    expect(bytesEqual(serializeWorld(world, { mode: 'clean' }), bytes)).toBe(true)
  })

  it('DataLen 0x8000 (-32768) is a bind to "stat 32768"; it survives both writers', () => {
    const b = boardBlock({ rle: UNIFORM, stats: [{}, { x: 2, y: 2, dataLen: -32768 }] })
    const { board, issues } = parseBoardBlock(b)
    expect(board.stats[1]?.bindIndex).toBe(32768)
    expect(codes(issues)).toEqual([ISSUE.BIND_FORWARD])
    expect(bytesEqual(serializeBoard(board, 'preserve'), b)).toBe(true)
    expect(bytesEqual(serializeBoard(board, 'clean'), b)).toBe(true)
    expect(boardByteSize(board, 'clean')).toBe(b.length)
  })
})

// ---------------------------------------------------------------------------
// BoardLen framing (WorldLoad: BlockRead into an integer, consumed as a Word size)
// ---------------------------------------------------------------------------

describe('adversarial: board length prefixes', () => {
  it('a BoardLen >= 0x8000 is read as an unsigned size and preserved', () => {
    const big = boardBlock({ rle: UNIFORM, surplus: Array.from({ length: 40000 }, (_, i) => i & 0xff) })
    expect(big.length).toBeGreaterThan(0x8000)
    const bytes = worldBytes({ blocks: [big, boardBlock()] })
    const { world, issues } = parseWorld(bytes)
    expect(world.boards).toHaveLength(2)
    expect(world.boards[1]?.parseError).toBeUndefined()
    expect(codes(issues)).toContain(ISSUE.BOARD_SURPLUS)
    expect(codes(issues)).toContain(ISSUE.BOARD_TOO_LARGE)
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
    expect(boardByteSize(world.boards[0] as Board, 'preserve')).toBe(big.length)
  })

  it('a code DataLen that runs past a middle board block makes only that board opaque', () => {
    const bad = boardBlock({ rle: UNIFORM, stats: [{ dataLen: 500, code: '@x\r' }] })
    const good = boardBlock({ title: 'after' })
    const bytes = worldBytes({ blocks: [boardBlock(), bad, good] })
    const { world, issues } = parseWorld(bytes)
    expect(world.boards[1]?.parseError).toBeDefined()
    expect(world.boards[2]?.parseError).toBeUndefined()
    expect(world.boards[2]?.title).toBe('after')
    expect(codes(issues)).toContain(ISSUE.BOARD_TRUNCATED)
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
    expect(bytesEqual(serializeWorld(world, { mode: 'clean' }), bytes)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// #bind (BoardClose writes the LAST earlier match; BoardOpen copies Stats[-DataLen])
// ---------------------------------------------------------------------------

describe('adversarial: binds', () => {
  it('a bind to a code-less stat resolves to no code and survives both writers', () => {
    // BoardOpen: DataLen := Stats[1].DataLen = 0, so stat 2 runs nothing.
    const b = boardBlock({ rle: UNIFORM, stats: [{}, { x: 2, y: 2 }, { x: 3, y: 2, dataLen: -1 }] })
    const { board, issues } = parseBoardBlock(b)
    expect(issues).toEqual([])
    expect(board.stats[2]?.bindIndex).toBe(1)
    expect(bytesEqual(serializeBoard(board, 'preserve'), b)).toBe(true)
    expect(bytesEqual(serializeBoard(board, 'clean'), b)).toBe(true)
  })

  it('two independent bind groups each get their own owner in clean mode', () => {
    const b = boardBlock({
      rle: UNIFORM,
      stats: [
        {},
        { x: 2, y: 2, code: 'A\r' },
        { x: 3, y: 2, code: 'BB\r' },
        { x: 4, y: 2, dataLen: -2 },
        { x: 5, y: 2, dataLen: -1 },
        { x: 6, y: 2, dataLen: -4 }, // ZZT style: highest earlier sharer of group 1 is stat 4
        { x: 7, y: 2, dataLen: -3 }, // group 2 via stat 3
      ],
    })
    const { board, issues } = parseBoardBlock(b)
    expect(issues).toEqual([])
    expect(bytesEqual(serializeBoard(board, 'preserve'), b)).toBe(true)
    const clean = serializeBoard(board, 'clean')
    const again = parseBoardBlock(clean).board
    expect(again.stats.map((s) => s.bindIndex)).toEqual([0, 0, 0, 2, 1, 1, 2])
    expect(again.stats.map((s) => s.code)).toEqual(['', 'A\r', 'BB\r', '', '', '', ''])
    expect(clean.length).toBe(b.length)
    expect(boardByteSize(board, 'clean')).toBe(clean.length)
  })

  it('the player (stat 0) bound to stat 1 is a forward bind', () => {
    const b = boardBlock({ rle: UNIFORM, stats: [{ dataLen: -1 }, { x: 2, y: 2, code: 'x\r' }] })
    const { issues } = parseBoardBlock(b)
    expect(issues.find((i) => i.code === ISSUE.BIND_FORWARD)?.stat).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Fuzzing: random byte mutations of DEMO.ZZT never crash, and preserve mode
// reproduces every file that is not truncated.
// ---------------------------------------------------------------------------

describe('adversarial: fuzzed DEMO.ZZT', () => {
  it('parse never throws anything but FormatError; preserve reproduces untruncated files; clean re-parses stably', () => {
    const rng = makeRng(0xdecaf)
    let checkedPreserve = 0
    let checkedClean = 0
    for (let round = 0; round < 300; round++) {
      const bytes = DEMO.slice()
      const flips = rng.int(1, 12)
      for (let f = 0; f < flips; f++) {
        // Bias towards the header and the first board's framing/RLE/info/stat area.
        const at = rng.chance(0.3) ? rng.int(0, 0x300) : rng.int(0, bytes.length - 1)
        bytes[at] = rng.int(0, 255)
      }
      // Sometimes cut the file or append junk.
      let file: Uint8Array = bytes
      if (rng.chance(0.15)) file = bytes.slice(0, rng.int(512, bytes.length))
      else if (rng.chance(0.15)) file = concat(bytes, Array.from({ length: rng.int(1, 50) }, () => rng.int(0, 255)))

      let parsed
      try {
        parsed = parseWorld(file)
      } catch (e) {
        expect(e).toBeInstanceOf(FormatError)
        continue
      }
      const { world, issues } = parsed
      const shortened = codes(issues).some((c) => c === ISSUE.BOARDS_MISSING) ||
        issues.some((i) => i.code === ISSUE.BOARD_TRUNCATED && i.message.includes('length prefix says'))
      const preserve = serializeWorld(world, { mode: 'preserve' })
      if (!shortened) {
        expect(bytesEqual(preserve, file)).toBe(true)
        checkedPreserve++
      }
      world.boards.forEach((b) => {
        expect(boardByteSize(b, 'preserve')).toBe(serializeBoard(b, 'preserve').length)
        expect(boardByteSize(b, 'clean')).toBe(serializeBoard(b, 'clean').length)
      })
      // Clean output must re-parse to the same semantic model (strings over capacity are cut
      // to the capacity the model already holds; opaque boards are verbatim).
      let clean: Uint8Array
      try {
        clean = serializeWorld(world, { mode: 'clean' })
      } catch (e) {
        expect(e).toBeInstanceOf(FormatError)
        continue
      }
      const again = parseWorld(clean).world
      // A board cut by the end of the file is opaque only because of its length prefix; once
      // written with a matching prefix it may decode completely, so skip the opacity check there.
      if (shortened) continue
      expect(semanticWorld(again)).toEqual(semanticWorld(world))
      expect(bytesEqual(serializeWorld(again, { mode: 'clean' }), clean)).toBe(true)
      checkedClean++
    }
    expect(checkedPreserve).toBeGreaterThan(100)
    expect(checkedClean).toBeGreaterThan(100)
  })
})

// ---------------------------------------------------------------------------
// Header (WorldLoad / WorldSave)
// ---------------------------------------------------------------------------

describe('adversarial: header', () => {
  it('a legacy header with BoardCount 0: health edit lands at offset 2 + 11', () => {
    const bytes = worldBytes({ layout: 'legacy', info: { health: 100, name: 'OLD', nameTail: [1, 2] }, blocks: [boardBlock()] })
    const { world } = parseWorld(bytes)
    expect(world.headerFormat).toBe('legacy')
    const out = serializeWorld({ ...world, info: { ...world.info, health: 7 } }, { mode: 'preserve' })
    expect(readI16(out, 0)).toBe(0)
    expect(readI16(out, 2 + 11)).toBe(7)
    expect(out[2 + 25 + 1 + 3]).toBe(1) // the name's junk tail survives
    const clean = serializeWorld(world, { mode: 'clean' })
    expect(readI16(clean, 0)).toBe(-1)
    expect(readI16(clean, 2)).toBe(0)
    expect(readI16(clean, 4 + 11)).toBe(100)
  })

  it('exactly 512 bytes with BoardCount 0: one missing board, no crash', () => {
    const bytes = worldBytes({ blocks: [] , boardCount: 0 })
    expect(bytes.length).toBe(512)
    const { world, issues } = parseWorld(bytes)
    expect(world.boards).toEqual([])
    expect(codes(issues)).toContain(ISSUE.BOARDS_MISSING)
  })

  it('a single stray byte where a length prefix should be is kept as trailing data', () => {
    const bytes = concat(worldBytes({ blocks: [boardBlock()], boardCount: 1 }), [0x42])
    const { world, issues } = parseWorld(bytes)
    expect(world.boards).toHaveLength(1)
    expect(codes(issues)).toContain(ISSUE.BOARDS_MISSING)
    const out = serializeWorld(world, { mode: 'preserve' })
    expect(readI16(out, 2)).toBe(0)
    expect(out[out.length - 1]).toBe(0x42)
  })

  it('marker -32768 is rejected as a newer version', () => {
    const bytes = worldBytes({ marker: -32768, blocks: [boardBlock()] })
    expect(() => parseWorld(bytes)).toThrow(FormatError)
  })
})

// ---------------------------------------------------------------------------
// .BRD (EditorTransferBoard)
// ---------------------------------------------------------------------------

describe('adversarial: .BRD', () => {
  it('a prefix of 0x8000+ is unsigned; import zeroes exits and the export writes them as 0', () => {
    const block = boardBlock({ rle: UNIFORM, info: { exits: [1, 2, 3, 4] }, surplus: new Array(33000).fill(7) })
    const file = concat(le16(block.length), block)
    const { board, issues } = parseBrd(file)
    expect(board.parseError).toBeUndefined()
    expect(board.info.exits).toEqual([0, 0, 0, 0])
    expect(codes(issues)).toContain(ISSUE.BRD_EXITS_RESET)
    const out = serializeBrd(board, 'preserve')
    expect(readU16(out, 0)).toBe(block.length)
    expect(Array.from(out.subarray(2 + 51 + 18 + 2, 2 + 51 + 18 + 6))).toEqual([0, 0, 0, 0])
  })
})

// ---------------------------------------------------------------------------
// Preserve overlay details
// ---------------------------------------------------------------------------

describe('adversarial: preserve overlay', () => {
  it('editing only a stat leaves every other byte of the block, including RLE and info pad, unchanged', () => {
    const b = boardBlock({
      title: 'T',
      titleTail: [9, 9, 9],
      rle: DEFAULT_RLE,
      info: { message: 'hi', messageTail: [5, 5], pad: [1, 2, 3, 4] },
      stats: [{ pointer: [1, 2, 3, 4], unk: [8, 8, 8, 8, 8, 8, 8, 8] }, { x: 2, y: 2, code: 'abc\r', pointer: [7, 7, 7, 7] }],
      surplus: [0xee],
    })
    const { board } = parseBoardBlock(b)
    const stats = board.stats.map((s, i) => (i === 1 ? { ...s, p1: 0x41 } : s))
    const out = serializeBoard({ ...board, stats }, 'preserve')
    expect(out.length).toBe(b.length)
    const diff: number[] = []
    for (let i = 0; i < b.length; i++) if (out[i] !== b[i]) diff.push(i)
    expect(diff).toEqual([statAt(8, 1) + 8])
  })

  it('a code edit changes DataLen and BoardLen but keeps the record junk', () => {
    const b = boardBlock({ rle: UNIFORM, stats: [{}, { x: 2, y: 2, code: 'abc\r', pointer: [7, 7, 7, 7], unk: [6] }] })
    const { board } = parseBoardBlock(b)
    const stats = board.stats.map((s, i) => (i === 1 ? { ...s, code: 'abcdef\r' } : s))
    const out = serializeBoard({ ...board, stats }, 'preserve')
    expect(out.length).toBe(b.length + 3)
    expect(readI16(out, statAt(6, 1) + 23)).toBe(7)
    expect(Array.from(out.subarray(statAt(6, 1) + 17, statAt(6, 1) + 21))).toEqual([7, 7, 7, 7])
    expect(out[statAt(6, 1) + 25]).toBe(6)
  })

  it('a new stat appended to a parsed board gets zero junk and the StatCount follows', () => {
    const b = boardBlock({ rle: UNIFORM, stats: [{ pointer: [1, 1, 1, 1] }] })
    const { board } = parseBoardBlock(b)
    const out = serializeBoard({ ...board, stats: [...board.stats, makeStat({ x: 5, y: 5 })] }, 'preserve')
    expect(readI16(out, statCountAt(6))).toBe(1)
    expect(Array.from(out.subarray(statAt(6, 0) + 17, statAt(6, 0) + 21))).toEqual([1, 1, 1, 1])
    expect(out.subarray(statAt(6, 1) + 17, statAt(6, 1) + 33).every((x) => x === 0)).toBe(true)
  })
})

describe('adversarial: clean writer against a model-built world', () => {
  it('a world with two boards and a bind group re-parses to the same model', () => {
    const b1 = makeBoard({
      title: 'one',
      stats: [makeStat(), makeStat({ x: 2, y: 2, code: '@o\r#end\r' }), makeStat({ x: 3, y: 2, bindIndex: 1 })],
    })
    const world = makeWorld([makeBoard({ title: 'Title screen' }), b1], { name: 'X' })
    const out = serializeWorld(world, { mode: 'clean' })
    const again = parseWorld(out)
    expect(again.issues).toEqual([])
    expect(semanticWorld(again.world)).toEqual(semanticWorld(world))
  })
})

describe('adversarial: random models with arbitrary (also invalid) binds and junk raw records', () => {
  it('boardByteSize equals the writer in both modes, and the written DataLen/StatCount/fields re-parse as written', () => {
    const rng = makeRng(77)
    for (let round = 0; round < 200; round++) {
      const n = rng.int(1, 12)
      const stats = Array.from({ length: n }, (_, i) => {
        const bindRoll = rng.int(0, 5)
        const bindIndex = bindRoll < 3 ? 0 : bindRoll === 3 ? rng.int(1, Math.max(1, i)) : rng.int(1, n + 2)
        const raw = rng.chance(0.5) ? Uint8Array.from({ length: 33 }, () => rng.int(0, 255)) : undefined
        const s = makeStat({
          x: rng.int(0, 255),
          y: rng.int(0, 255),
          stepX: rng.int(-32768, 32767),
          cycle: rng.int(-5, 5),
          dataPos: rng.int(-1, 30),
          bindIndex,
          code: bindIndex > 0 && rng.chance(0.7) ? '' : rng.bytes(rng.int(0, 20)),
        })
        return raw ? { ...s, raw } : s
      })
      const board = makeBoard({ stats })
      for (const mode of ['preserve', 'clean'] as const) {
        const out = serializeBoard(board, mode)
        expect(boardByteSize(board, mode)).toBe(out.length)
        const { board: again } = parseBoardBlock(out)
        expect(again.parseError).toBeUndefined()
        expect(again.stats).toHaveLength(n)
        again.stats.forEach((s, i) => {
          const m = stats[i]!
          expect([s.x, s.y, s.stepX, s.cycle, s.dataPos]).toEqual([m.x, m.y, m.stepX, m.cycle, m.dataPos])
          // A bound stat never carries its own code on disk (BoardOpen ignores it anyway).
          if (m.bindIndex > 0) {
            expect(s.code).toBe('')
            expect(s.bindIndex).toBeGreaterThan(0)
            if (mode === 'preserve') expect(s.bindIndex).toBe(m.bindIndex)
          } else {
            expect(s.code).toBe(m.code)
            expect(s.bindIndex).toBe(0)
          }
        })
      }
    }
  })
})
