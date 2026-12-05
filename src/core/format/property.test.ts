/**
 * Property tests with a seeded PRNG (reproducible):
 * - random worlds round-trip through clean serialize / parse (01 §10);
 * - random edits of DEMO.ZZT round-trip through preserve serialize / parse,
 *   leaving untouched boards byte-identical (01 §10.1).
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOARD_TILES, MAX_FLAG } from '../model'
import type { Board, Stat, World } from '../model'
import { bytesEqual, readU16 } from '../bytes'
import { boardByteSize, serializeBoard } from './board'
import { parseWorld, serializeWorld } from './world'
import { makeRng, makeStat, makeWorldInfo, semanticWorld } from './testUtils'
import type { Rng } from './testUtils'

const DEMO = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))

function randomElement(rng: Rng): number {
  const e = rng.int(0, 53)
  return e === 46 ? 0 : e
}

function randomTiles(rng: Rng): { elements: Uint8Array; colors: Uint8Array } {
  const elements = new Uint8Array(BOARD_TILES)
  const colors = new Uint8Array(BOARD_TILES)
  const palette = Array.from({ length: rng.int(1, 8) }, () => [randomElement(rng), rng.int(0, 255)] as const)
  let i = 0
  while (i < BOARD_TILES) {
    const [e, c] = rng.pick(palette)
    const len = rng.chance(0.15) ? rng.int(100, 900) : rng.int(1, 40)
    for (let k = 0; k < len && i < BOARD_TILES; k++, i++) {
      elements[i] = e
      colors[i] = c
    }
  }
  return { elements, colors }
}

function randomStat(rng: Rng, index: number): Stat {
  const bound = index >= 2 && rng.chance(0.25)
  return makeStat({
    x: rng.int(1, 60),
    y: rng.int(1, 25),
    stepX: rng.chance(0.8) ? rng.int(-1, 1) : rng.int(-32768, 32767),
    stepY: rng.chance(0.8) ? rng.int(-1, 1) : rng.int(-32768, 32767),
    cycle: rng.int(-5, 300),
    p1: rng.int(0, 255),
    p2: rng.int(0, 255),
    p3: rng.int(0, 255),
    follower: rng.int(-1, 40),
    leader: rng.int(-3, 40),
    underElement: randomElement(rng),
    underColor: rng.int(0, 255),
    dataPos: rng.int(-1, 300),
    code: bound || rng.chance(0.4) ? '' : rng.bytes(rng.int(1, 300)),
    bindIndex: bound ? rng.int(1, index - 1) : 0,
  })
}

function randomBoard(rng: Rng): Board {
  const { elements, colors } = randomTiles(rng)
  const statCount = rng.chance(0.05) ? 151 : rng.int(1, 40)
  return {
    title: rng.bytes(rng.int(0, 50)),
    elements,
    colors,
    info: {
      maxShots: rng.int(0, 255),
      isDark: rng.int(0, 1),
      exits: [rng.int(0, 100), rng.int(0, 100), rng.int(0, 100), rng.int(0, 100)],
      reenterWhenZapped: rng.int(0, 1),
      message: rng.chance(0.2) ? rng.bytes(rng.int(0, 58)) : '',
      startPlayerX: rng.int(0, 60),
      startPlayerY: rng.int(0, 25),
      timeLimitSec: rng.int(-32768, 32767),
    },
    stats: Array.from({ length: statCount }, (_, i) => (rng.chance(0.03) ? makeStat({ x: 1, y: 1 }) : randomStat(rng, i))),
  }
}

function randomWorld(rng: Rng): World {
  const boards = Array.from({ length: rng.int(1, 6) }, () => randomBoard(rng))
  return {
    headerFormat: 'zzt32',
    info: makeWorldInfo({
      ammo: rng.int(-32768, 32767),
      gems: rng.int(-32768, 32767),
      keys: Array.from({ length: 7 }, () => rng.int(0, 1)),
      health: rng.int(-100, 32767),
      currentBoard: rng.int(0, boards.length - 1),
      torches: rng.int(0, 1000),
      torchTicks: rng.int(0, 200),
      energizerTicks: rng.int(0, 75),
      score: rng.int(-32768, 32767),
      name: rng.bytes(rng.int(0, 20), 0x41, 0x5a),
      flags: Array.from({ length: MAX_FLAG }, () => (rng.chance(0.3) ? rng.bytes(rng.int(1, 20), 0x41, 0x5a) : '')),
      boardTimeSec: rng.int(0, 100),
      boardTimeHsec: rng.int(0, 5999),
      isSave: rng.int(0, 1),
    }),
    boards,
  }
}

function blocksOf(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  let pos = 512
  while (pos + 2 <= bytes.length) {
    const len = readU16(bytes, pos)
    out.push(bytes.subarray(pos + 2, pos + 2 + len))
    pos += 2 + len
  }
  return out
}

describe('property: clean serialize -> parse preserves the semantic model', () => {
  it('holds for 150 random worlds (tiles, stats, code, binds, info)', () => {
    const rng = makeRng(0x2a2a)
    for (let round = 0; round < 150; round++) {
      const world = randomWorld(rng)
      const clean = serializeWorld(world, { mode: 'clean' })
      const { world: again, issues } = parseWorld(clean)
      expect(issues).toEqual([])
      expect(semanticWorld(again)).toEqual(semanticWorld(world))

      const blocks = blocksOf(clean)
      expect(blocks).toHaveLength(world.boards.length)
      world.boards.forEach((board, i) => {
        expect(boardByteSize(board, 'clean')).toBe(blocks[i]?.length)
        expect(boardByteSize(board, 'preserve')).toBe(blocks[i]?.length)
        // Clean binds point at the lowest index of the group, which owns the code (01 §4.8).
        const parsed = again.boards[i] as Board
        parsed.stats.forEach((s, j) => {
          if (s.bindIndex > 0) {
            expect(s.bindIndex).toBeLessThan(j)
            expect(parsed.stats[s.bindIndex]?.bindIndex).toBe(0)
          }
        })
      })

      // Clean output is a fixed point of both writers.
      expect(bytesEqual(serializeWorld(again, { mode: 'clean' }), clean)).toBe(true)
      expect(bytesEqual(serializeWorld(again, { mode: 'preserve' }), clean)).toBe(true)
    }
  })
})

describe('property: preserve mode after random edits of DEMO.ZZT', () => {
  it('re-parses to the edited model and leaves untouched boards byte-identical', () => {
    const rng = makeRng(1991)
    const original = parseWorld(DEMO).world
    const originalBlocks = blocksOf(DEMO)
    for (let round = 0; round < 60; round++) {
      const touched = new Set<number>()
      const boards = original.boards.map((board, bi) => {
        if (!rng.chance(0.25)) return board
        touched.add(bi)
        let b: Board = board
        if (rng.chance(0.6)) {
          const elements = b.elements.slice()
          const colors = b.colors.slice()
          for (let k = rng.int(1, 30); k > 0; k--) {
            const t = rng.int(0, BOARD_TILES - 1)
            elements[t] = randomElement(rng)
            colors[t] = rng.int(0, 255)
          }
          b = { ...b, elements, colors }
        }
        if (rng.chance(0.4)) b = { ...b, title: rng.bytes(rng.int(0, 50), 0x20, 0x7e) }
        if (rng.chance(0.3)) b = { ...b, info: { ...b.info, maxShots: rng.int(0, 255), exits: [1, 2, 3, 4] } }
        if (rng.chance(0.5) && b.stats.length > 1) {
          const j = rng.int(1, b.stats.length - 1)
          const stats = b.stats.slice()
          stats[j] = { ...(stats[j] as Stat), x: rng.int(1, 60), cycle: rng.int(0, 9), code: rng.bytes(rng.int(0, 80)) }
          b = { ...b, stats }
        }
        if (rng.chance(0.3)) b = { ...b, stats: [...b.stats, randomStat(rng, 0)] }
        if (rng.chance(0.2) && b.stats.length > 1) b = { ...b, stats: b.stats.slice(0, -1) }
        return b
      })
      const edited: World = {
        ...original,
        info: rng.chance(0.5) ? { ...original.info, score: rng.int(0, 9999), name: 'EDITED' } : original.info,
        boards,
      }
      const out = serializeWorld(edited, { mode: 'preserve' })
      const reparsed = parseWorld(out)
      expect(reparsed.issues).toEqual([])
      expect(semanticWorld(reparsed.world)).toEqual(semanticWorld(edited))
      const outBlocks = blocksOf(out)
      edited.boards.forEach((board, i) => {
        expect(boardByteSize(board, 'preserve')).toBe(outBlocks[i]?.length)
        expect(bytesEqual(serializeBoard(board, 'preserve'), outBlocks[i] as Uint8Array)).toBe(true)
        if (!touched.has(i)) expect(bytesEqual(outBlocks[i] as Uint8Array, originalBlocks[i] as Uint8Array)).toBe(true)
      })
      // Saving the re-parsed file again changes nothing.
      expect(bytesEqual(serializeWorld(reparsed.world, { mode: 'preserve' }), out)).toBe(true)
    }
  })
})
