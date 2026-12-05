/**
 * Acceptance tests against the official DEMO.ZZT written by ZZT 3.2 itself
 * (Reconstruction of ZZT, RES/DEMO.ZZT, 26,465 bytes, 16 boards; MIT).
 * docs/DESIGN.md §3.5 and docs/research/01-file-format.md §10.1 item 4, §13.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Board, World } from '../model'
import { bytesEqual, readU16 } from '../bytes'
import { boardByteSize, parseBoardBlock, serializeBoard } from './board'
import { encodeRle } from './rle'
import { parseWorld, serializeWorld } from './world'
import { semanticWorld } from './testUtils'

const DEMO = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))

/** Original board blocks located by walking the length prefixes from 0x200 (01 §2). */
function originalBlocks(bytes: Uint8Array): Uint8Array[] {
  const blocks: Uint8Array[] = []
  let pos = 512
  while (pos < bytes.length) {
    const len = readU16(bytes, pos)
    blocks.push(bytes.subarray(pos + 2, pos + 2 + len))
    pos += 2 + len
  }
  return blocks
}

describe('DEMO.ZZT: parse', () => {
  const { world, issues } = parseWorld(DEMO)

  it('is 26,465 bytes with 16 boards and parses with no issues', () => {
    expect(DEMO.length).toBe(26465)
    expect(world.boards).toHaveLength(16)
    expect(issues).toEqual([])
    expect(world.trailing).toBeUndefined()
    expect(world.boards.every((b) => b.parseError === undefined && b.raw?.surplus.length === 0)).toBe(true)
  })

  it('decodes the header fields at the documented offsets (01 §3.1, §13)', () => {
    // 0x000 FF FF marker, 0x002 BoardCount 15, 0x00F Health 100, 0x011 CurrentBoard 1, 0x01D Name "DEMO".
    expect(world.headerFormat).toBe('zzt32')
    expect(world.info.name).toBe('DEMO')
    expect(world.info.currentBoard).toBe(1)
    expect(world.info.health).toBe(100)
    expect(world.info.isSave).toBe(0)
    expect(world.info.keys).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(world.info.flags).toEqual(Array(10).fill(''))
    // The junk byte after "DEMO" (0x22 = '6') is kept in the raw header only.
    expect(world.rawHeader?.[0x22]).toBe(0x36)
  })

  it('finds what the research log recorded: player tile (4, $1F), CR-only code, no binds (01 §13)', () => {
    expect(world.boards[0]?.title).toBe('Demonstration Screen')
    let codeStats = 0
    for (const board of world.boards) {
      const p = board.stats[0]
      expect(p).toBeDefined()
      const at = ((p?.y ?? 0) - 1) * 60 + ((p?.x ?? 0) - 1)
      expect(board.elements[at]).toBe(4)
      expect(board.colors[at]).toBe(0x1f)
      expect(board.info.startPlayerX).toBe(0)
      for (const s of board.stats) {
        expect(s.bindIndex).toBe(0)
        if (s.code.length > 0) {
          codeStats++
          expect(s.code.endsWith('\r')).toBe(true)
          expect(s.code).not.toMatch(/[\n\0]/)
        }
      }
    }
    expect(codeStats).toBe(9)
    // Player stat junk left by BoardCreate (01 §4.7): StepX 144, StepY 22016, Follower 315, Leader -30208, DataPos 28752.
    const p0 = world.boards[0]?.stats[0]
    expect([p0?.stepX, p0?.stepY, p0?.follower, p0?.leader, p0?.dataPos]).toEqual([144, 22016, 315, -30208, 28752])
  })
})

describe('DEMO.ZZT: preserve mode (01 §10.1)', () => {
  const { world } = parseWorld(DEMO)

  it('re-saves byte-identical', () => {
    const out = serializeWorld(world, { mode: 'preserve' })
    expect(out.length).toBe(DEMO.length)
    expect(bytesEqual(out, DEMO)).toBe(true)
  })

  it('serializeBoard(preserve) reproduces every original block, and boardByteSize matches', () => {
    const blocks = originalBlocks(DEMO)
    expect(blocks).toHaveLength(16)
    world.boards.forEach((board, i) => {
      const block = blocks[i] as Uint8Array
      expect(bytesEqual(serializeBoard(board, 'preserve'), block)).toBe(true)
      expect(boardByteSize(board, 'preserve')).toBe(block.length)
      expect(bytesEqual(board.raw?.block ?? new Uint8Array(0), block)).toBe(true)
    })
  })

  it('parseBoardBlock on each original block gives the same board as parseWorld', () => {
    const blocks = originalBlocks(DEMO)
    world.boards.forEach((board, i) => {
      const { board: again, issues } = parseBoardBlock(blocks[i] as Uint8Array, { boardIndex: i })
      expect(issues).toEqual([])
      expect(again).toEqual(board)
    })
  })

  it('after a tile edit, only that board changes and its junk bytes survive', () => {
    const blocks = originalBlocks(DEMO)
    const target = 2
    const board = world.boards[target] as Board
    const elements = board.elements.slice()
    const colors = board.colors.slice()
    // Put a yellow Normal wall at (2,2) (row-major index 61).
    elements[61] = 22
    colors[61] = 0x0e
    const edited: World = {
      ...world,
      boards: world.boards.map((b, i) => (i === target ? { ...b, elements, colors } : b)),
    }
    const out = serializeWorld(edited, { mode: 'preserve' })
    const outBlocks = originalBlocks(out)
    outBlocks.forEach((block, i) => {
      if (i !== target) expect(bytesEqual(block, blocks[i] as Uint8Array)).toBe(true)
    })
    const reparsed = parseWorld(out)
    expect(reparsed.issues).toEqual([])
    const b2 = reparsed.world.boards[target] as Board
    expect(b2.elements[61]).toBe(22)
    expect(b2.colors[61]).toBe(0x0e)
    // Title tail, board-info bytes and every 33-byte stat record (pointers, unk) are the original bytes.
    expect(bytesEqual(b2.raw?.title ?? new Uint8Array(), board.raw?.title ?? new Uint8Array(1))).toBe(true)
    expect(bytesEqual(b2.raw?.info ?? new Uint8Array(), board.raw?.info ?? new Uint8Array(1))).toBe(true)
    b2.stats.forEach((s, i) => {
      expect(bytesEqual(s.raw ?? new Uint8Array(), board.stats[i]?.raw ?? new Uint8Array(1))).toBe(true)
    })
    expect(boardByteSize(edited.boards[target] as Board, 'preserve')).toBe(outBlocks[target]?.length)
  })

  it('after a header edit, only the edited bytes change', () => {
    const edited: World = { ...world, info: { ...world.info, ammo: 25, flags: ['SECRET', ...world.info.flags.slice(1)] } }
    const out = serializeWorld(edited, { mode: 'preserve' })
    const changed: number[] = []
    for (let i = 0; i < out.length; i++) if (out[i] !== DEMO[i]) changed.push(i)
    // Ammo at 0x004; flag 1 at 0x032 (length 6 + "SECRET").
    expect(changed).toEqual([0x004, 0x032, 0x033, 0x034, 0x035, 0x036, 0x037, 0x038])
    // The junk tail of the unchanged name survives.
    expect(out[0x22]).toBe(0x36)
  })

  it('renaming the world rewrites the name field with a zeroed tail', () => {
    const out = serializeWorld({ ...world, info: { ...world.info, name: 'MY' } }, { mode: 'preserve' })
    expect(Array.from(out.subarray(0x1d, 0x1d + 21))).toEqual([2, 0x4d, 0x59, ...Array(18).fill(0)])
  })
})

describe('DEMO.ZZT: clean mode (01 §10)', () => {
  const { world } = parseWorld(DEMO)
  const clean = serializeWorld(world, { mode: 'clean' })

  it('canonical RLE equals the RLE ZZT itself wrote, for every board', () => {
    world.boards.forEach((board) => {
      expect(bytesEqual(encodeRle(board.elements, board.colors), board.raw?.rle ?? new Uint8Array())).toBe(true)
    })
  })

  it('has the same length as the original (same RLE, no binds, no surplus) and the -1 header', () => {
    expect(clean.length).toBe(DEMO.length)
    expect(Array.from(clean.subarray(0, 4))).toEqual([0xff, 0xff, 15, 0])
    // Name tail and header padding are zero.
    expect(clean[0x22]).toBe(0)
    expect(clean.subarray(0x117, 0x200).every((b) => b === 0)).toBe(true)
  })

  it('re-parses to the same semantic model (tiles, info, stats with code and binds)', () => {
    const again = parseWorld(clean)
    expect(again.issues).toEqual([])
    expect(semanticWorld(again.world)).toEqual(semanticWorld(world))
  })

  it('zeroes stat pointers and unk fields (01 §4.7: Data/unk1/unk2 written as 0)', () => {
    const again = parseWorld(clean).world
    for (const board of again.boards) {
      for (const s of board.stats) {
        const raw = s.raw ?? new Uint8Array(33).fill(1)
        expect(Array.from(raw.subarray(17, 21))).toEqual([0, 0, 0, 0])
        expect(Array.from(raw.subarray(25, 33))).toEqual(Array(8).fill(0))
      }
      expect(board.raw?.info.subarray(70, 86).every((b) => b === 0)).toBe(true)
    }
  })

  it('boardByteSize(clean) equals the serialized block length for every board', () => {
    world.boards.forEach((board) => {
      expect(boardByteSize(board)).toBe(serializeBoard(board, 'clean').length)
    })
  })

  it('is stable: clean(parse(clean)) is identical', () => {
    expect(bytesEqual(serializeWorld(parseWorld(clean).world, { mode: 'clean' }), clean)).toBe(true)
    expect(bytesEqual(serializeWorld(parseWorld(clean).world, { mode: 'preserve' }), clean)).toBe(true)
  })
})
