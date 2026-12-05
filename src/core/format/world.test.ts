/**
 * World files built byte by byte, checked against GAME.PAS › WorldLoad /
 * WorldSave (docs/research/01-file-format.md §2, §3, §6, §10, §11).
 */

import { describe, expect, it } from 'vitest'
import type { World } from '../model'
import { bytesEqual, readI16, readU16 } from '../bytes'
import { FormatError, ISSUE } from './errors'
import type { FormatIssue } from './errors'
import { parseWorld, serializeWorld } from './world'
import { boardBlock, le16, makeBoard, makeStat, makeWorld, semanticWorld, worldBytes } from './testUtils'

const codes = (issues: FormatIssue[]): string[] => issues.map((i) => i.code)

/** 01 §11.2 hex dump of MINIMAL.ZZT (rows 0x030-0x1FF are all zero and omitted there too). */
const MINIMAL_HEX = `
0000: FF FF 00 00 00 00 00 00 00 00 00 00 00 00 00 64
0010: 00 00 00 00 00 00 00 00 00 00 00 00 00 07 4D 49
0020: 4E 49 4D 41 4C 00 00 00 00 00 00 00 00 00 00 00
0200: C4 00 0C 54 69 74 6C 65 20 73 63 72 65 65 6E 00
0210: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0220: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0230: 00 00 00 00 00 FF 00 00 FF 00 00 B3 00 00 01 04
0240: 1F FF 00 00 FF 00 00 FF 00 00 2D 00 00 FF 00 00
0250: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0260: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0270: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
0280: 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 1E
0290: 0C 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00
02A0: 00 00 00 00 00 1E 0C 00 00 00 00 01 00 00 00 00
02B0: FF FF FF FF 00 00 00 00 00 00 00 00 00 00 00 00
02C0: 00 00 00 00 00 00
`

function hexDump(text: string, size: number): Uint8Array {
  const out = new Uint8Array(size)
  for (const line of text.trim().split('\n')) {
    const [addr, rest] = line.split(':')
    const bytes = (rest ?? '').trim().split(/\s+/)
    bytes.forEach((b, i) => {
      out[parseInt(addr ?? '0', 16) + i] = parseInt(b, 16)
    })
  }
  return out
}

/** MINIMAL.ZZT built from the model (WorldCreate/BoardCreate-like values from 01 §11.1). */
function minimalWorld(): World {
  const board = makeBoard({
    title: 'Title screen',
    stats: [makeStat({ x: 30, y: 12, cycle: 1, follower: -1, leader: -1 })],
  })
  return makeWorld([board], { name: 'MINIMAL', health: 100 })
}

describe('01 §11 worked example: MINIMAL.ZZT (710 bytes)', () => {
  const expected = hexDump(MINIMAL_HEX, 710)

  it('is reproduced exactly by the clean writer', () => {
    const out = serializeWorld(minimalWorld(), { mode: 'clean' })
    expect(out.length).toBe(710)
    expect(readU16(out, 0x200)).toBe(196)
    expect(Array.from(out)).toEqual(Array.from(expected))
  })

  it('is reproduced by the preserve writer too (no raw bytes means zeros)', () => {
    expect(bytesEqual(serializeWorld(minimalWorld(), { mode: 'preserve' }), expected)).toBe(true)
  })

  it('parses back to the model', () => {
    const { world, issues } = parseWorld(expected)
    expect(issues).toEqual([])
    expect(semanticWorld(world)).toEqual(semanticWorld(minimalWorld()))
    expect(world.boards[0]?.info.startPlayerX).toBe(30)
    expect(world.boards[0]?.info.startPlayerY).toBe(12)
  })
})

describe('files that cannot be ZZT worlds throw FormatError (01 §3.2, §3.7)', () => {
  it('fewer than 512 bytes', () => {
    expect(() => parseWorld(new Uint8Array(511))).toThrow(FormatError)
    try {
      parseWorld(new Uint8Array(10))
    } catch (e) {
      expect((e as FormatError).code).toBe('too-short')
      expect((e as FormatError).message).toMatch(/512/)
    }
  })

  it('Super ZZT (marker -2) with a specific message', () => {
    const bytes = worldBytes({ marker: -2, blocks: [boardBlock()] })
    try {
      parseWorld(bytes)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(FormatError)
      expect((e as FormatError).code).toBe('super-zzt')
      expect((e as FormatError).message).toMatch(/Super ZZT/)
    }
  })

  it('any other marker below -1', () => {
    for (const marker of [-3, -32768]) {
      try {
        parseWorld(worldBytes({ marker, blocks: [boardBlock()] }))
        expect.unreachable()
      } catch (e) {
        expect((e as FormatError).code).toBe('newer-version')
        expect((e as FormatError).message).toMatch(/newer version of ZZT/)
      }
    }
  })
})

describe('header anomalies are issues, never crashes', () => {
  it('a legacy header (first int16 >= 0, info at offset 2) parses, preserves its layout, and clean converts it', () => {
    const bytes = worldBytes({
      layout: 'legacy',
      info: { name: 'OLD', health: 77, currentBoard: 1, ammo: 5 },
      blocks: [boardBlock({ title: 'a' }), boardBlock({ title: 'b' })],
    })
    expect(readI16(bytes, 0)).toBe(1)
    const { world, issues } = parseWorld(bytes)
    expect(codes(issues)).toEqual([ISSUE.LEGACY_HEADER])
    expect(world.headerFormat).toBe('legacy')
    expect(world.info).toMatchObject({ name: 'OLD', health: 77, currentBoard: 1, ammo: 5 })
    expect(world.boards.map((b) => b.title)).toEqual(['a', 'b'])
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
    const clean = serializeWorld(world, { mode: 'clean' })
    expect(readI16(clean, 0)).toBe(-1)
    expect(readI16(clean, 2)).toBe(1)
    expect(readI16(clean, 4 + 11)).toBe(77)
    const again = parseWorld(clean)
    expect(again.issues).toEqual([])
    expect(again.world.headerFormat).toBe('zzt32')
    expect(semanticWorld(again.world)).toEqual(semanticWorld(world))
  })

  it('a legacy world switched to the 3.2 layout is written in that layout even in preserve mode', () => {
    const bytes = worldBytes({ layout: 'legacy', info: { name: 'OLD' }, blocks: [boardBlock()] })
    const { world } = parseWorld(bytes)
    const out = serializeWorld({ ...world, headerFormat: 'zzt32' }, { mode: 'preserve' })
    const again = parseWorld(out)
    expect(again.world.headerFormat).toBe('zzt32')
    expect(again.world.info.name).toBe('OLD')
  })

  it('junk in name tails, unk1, unkPad and header padding is kept by preserve and zeroed by clean', () => {
    const bytes = worldBytes({
      info: { name: 'DEMO', nameTail: [0x36, 0x37], unk1: 1234, pad: [1, 2, 3] },
      headerJunk: { 0x117: 0xaa, 0x1ff: 0xbb },
      blocks: [boardBlock()],
    })
    const { world, issues } = parseWorld(bytes)
    expect(issues).toEqual([])
    expect(world.info.name).toBe('DEMO')
    expect(world.info.unk1).toBe(1234)
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
    const clean = serializeWorld(world, { mode: 'clean' })
    expect(clean[0x22]).toBe(0)
    expect(readI16(clean, 0x19)).toBe(0)
    expect(clean.subarray(0x109, 0x200).every((b) => b === 0)).toBe(true)
  })

  it('string lengths over capacity in the world name and flags are reported', () => {
    const bytes = worldBytes({ info: { name: 'N', nameLength: 21, flags: ['A'] }, blocks: [boardBlock()] })
    bytes[4 + 46] = 200 // flag 1 length byte
    const { world, issues } = parseWorld(bytes)
    expect(codes(issues)).toEqual([ISSUE.STRING_TOO_LONG, ISSUE.STRING_TOO_LONG])
    expect(world.info.name.length).toBe(20)
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
  })

  it('BoardCount > 100 is reported', () => {
    const blocks = Array.from({ length: 102 }, () => boardBlock())
    const { world, issues } = parseWorld(worldBytes({ blocks }))
    expect(world.boards).toHaveLength(102)
    expect(codes(issues)).toEqual([ISSUE.BOARD_COUNT_OVER_LIMIT])
  })

  it('a negative BoardCount reads no boards; preserve keeps the count, the following bytes are trailing', () => {
    const bytes = worldBytes({ boardCount: -3, blocks: [boardBlock()] })
    const { world, issues } = parseWorld(bytes)
    expect(world.boards).toEqual([])
    expect(codes(issues)).toEqual([ISSUE.BOARD_COUNT_NEGATIVE, ISSUE.TRAILING_BYTES])
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
  })
})

describe('board framing anomalies', () => {
  it('trailing bytes after the last board are kept by preserve and dropped by clean', () => {
    const bytes = worldBytes({ blocks: [boardBlock()], trailing: [0x1a, 0, 0x42] })
    const { world, issues } = parseWorld(bytes)
    expect(codes(issues)).toEqual([ISSUE.TRAILING_BYTES])
    expect(Array.from(world.trailing ?? [])).toEqual([0x1a, 0, 0x42])
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
    expect(serializeWorld(world, { mode: 'clean' }).length).toBe(bytes.length - 3)
  })

  it('a truncated last board becomes opaque; its bytes are kept and written with a matching length', () => {
    const second = boardBlock({ title: 'Second', stats: [{}, { x: 2, y: 2, code: '@x\r#end\r' }] })
    const cutAt = second.length - 5
    const bytes = worldBytes({ blocks: [boardBlock({ title: 'First' }), second.slice(0, cutAt)], declaredLengths: [undefined, second.length] })
    expect(readU16(bytes, 512 + 2 + 196)).toBe(second.length)
    const { world, issues } = parseWorld(bytes)
    expect(world.boards).toHaveLength(2)
    expect(world.boards[0]?.parseError).toBeUndefined()
    const last = world.boards[1]
    expect(last?.parseError).toMatch(/truncated/)
    expect(last?.title).toBe('Second')
    expect(issues).toEqual([expect.objectContaining({ code: ISSUE.BOARD_TRUNCATED, severity: 'error', board: 1 })])
    for (const mode of ['preserve', 'clean'] as const) {
      const out = serializeWorld(world, { mode })
      // Header, board 0 and the kept bytes of board 1, with the length prefix = the bytes that exist.
      const expected = bytes.slice()
      expected.set(le16(cutAt), 512 + 2 + 196)
      if (mode === 'clean') expect(bytesEqual(out.subarray(512), expected.subarray(512))).toBe(true)
      else expect(bytesEqual(out, expected)).toBe(true)
    }
  })

  it('a truncated last board that still decodes (only its surplus is missing) is opaque too', () => {
    const block = boardBlock({ surplus: [9, 9, 9, 9] })
    const bytes = worldBytes({ blocks: [block.slice(0, block.length - 2)], declaredLengths: [block.length] })
    const { world, issues } = parseWorld(bytes)
    expect(world.boards[0]?.parseError).toMatch(/file ends/)
    expect(codes(issues)).toEqual([ISSUE.BOARD_SURPLUS, ISSUE.BOARD_TRUNCATED])
  })

  it('missing boards are reported; only the boards present are written', () => {
    const bytes = worldBytes({ boardCount: 3, blocks: [boardBlock(), boardBlock()] })
    const { world, issues } = parseWorld(bytes)
    expect(world.boards).toHaveLength(2)
    expect(codes(issues)).toEqual([ISSUE.BOARDS_MISSING])
    const out = serializeWorld(world, { mode: 'preserve' })
    expect(readI16(out, 2)).toBe(1)
    expect(out.length).toBe(bytes.length)
  })

  it('a BoardLen shorter than the content: the board is opaque and the next board is read from the wrong offset (as in WorldLoad), without crashing', () => {
    const a = boardBlock({ title: 'A' })
    const b = boardBlock({ title: 'B' })
    const bytes = worldBytes({ blocks: [a, b], declaredLengths: [a.length - 40] })
    const { world, issues } = parseWorld(bytes)
    expect(world.boards[0]?.parseError).toBeDefined()
    expect(codes(issues)).toContain(ISSUE.BOARD_TRUNCATED)
    expect(world.boards).toHaveLength(2)
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
  })

  it('a zero BoardLen gives an opaque empty board', () => {
    const bytes = worldBytes({ blocks: [new Uint8Array(0)] })
    const { world } = parseWorld(bytes)
    expect(world.boards[0]?.parseError).toBeDefined()
    expect(world.boards[0]?.stats).toEqual([])
    expect(bytesEqual(serializeWorld(world, { mode: 'preserve' }), bytes)).toBe(true)
  })
})

describe('serializeWorld', () => {
  it('writes BoardCount = boards - 1 and the world info at the documented offsets (01 §3.1)', () => {
    const world = makeWorld([makeBoard(), makeBoard(), makeBoard()], {
      ammo: -1,
      gems: 0x1234,
      keys: [1, 0, 1, 0, 1, 0, 1],
      currentBoard: 2,
      torches: 3,
      torchTicks: 200,
      energizerTicks: 75,
      score: 999,
      name: 'TEST',
      flags: ['ONE', '', '', '', '', '', '', '', '', 'TEN'],
      boardTimeSec: 4,
      boardTimeHsec: 5,
      isSave: 1,
    })
    const out = serializeWorld(world, { mode: 'clean' })
    expect(readI16(out, 0x002)).toBe(2)
    expect(readI16(out, 0x004)).toBe(-1)
    expect(readI16(out, 0x006)).toBe(0x1234)
    expect(Array.from(out.subarray(0x008, 0x00f))).toEqual([1, 0, 1, 0, 1, 0, 1])
    expect(readI16(out, 0x00f)).toBe(100)
    expect(readI16(out, 0x011)).toBe(2)
    expect(readI16(out, 0x013)).toBe(3)
    expect(readI16(out, 0x015)).toBe(200)
    expect(readI16(out, 0x017)).toBe(75)
    expect(readI16(out, 0x01b)).toBe(999)
    expect(Array.from(out.subarray(0x01d, 0x022))).toEqual([4, 0x54, 0x45, 0x53, 0x54])
    expect(Array.from(out.subarray(0x032, 0x036))).toEqual([3, 0x4f, 0x4e, 0x45])
    expect(Array.from(out.subarray(0x032 + 21 * 9, 0x032 + 21 * 9 + 4))).toEqual([3, 0x54, 0x45, 0x4e])
    expect(readI16(out, 0x104)).toBe(4)
    expect(readI16(out, 0x106)).toBe(5)
    expect(out[0x108]).toBe(1)
    const { world: again, issues } = parseWorld(out)
    expect(issues).toEqual([])
    expect(semanticWorld(again)).toEqual(semanticWorld(world))
  })

  it('writes an opaque board verbatim and keeps the other boards canonical', () => {
    const opaque = boardBlock({ title: 'cut' }).slice(0, 100)
    const { world } = parseWorld(worldBytes({ blocks: [boardBlock(), opaque] }))
    const out = serializeWorld(world, { mode: 'clean' })
    expect(bytesEqual(out.subarray(out.length - 100), opaque)).toBe(true)
  })
})
