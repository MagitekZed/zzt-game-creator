/**
 * Property tests: random sequences of editing operations keep the ops
 * invariants (checkInvariants), never mutate their input, and always yield a
 * board that serializes and re-parses to the same semantic board.
 */

import { describe, expect, it } from 'vitest'
import { BOARD_HEIGHT, BOARD_WIDTH, tileIndex } from '../model'
import type { Board } from '../model'
import { E, elementUsesStat, isTextElement } from '../elements'
import { createBoard } from '../create'
import { parseBoardBlock, serializeBoard } from '../format'
import { makeRng, semanticBoard } from '../format/testUtils'
import type { Rng } from '../format/testUtils'
import { checkInvariants } from './invariants'
import { movePlayer } from './player'
import { copyRegion, deleteRegion, pasteClip } from './region'
import { bindStats, moveStat, removeStat, reorderStat, setStatCode, statAt, statTemplate, unbindStat, updateStat } from './stats'
import { typeText } from './text'
import { drawLine, eraseTile, fillRect, floodFill, placeElement } from './tiles'
import { loadDemo, snapshotBoard } from './testUtils'

/** Every element ID 0..53 plus two out-of-table bytes. */
const ELEMENTS = [...Array.from({ length: 54 }, (_, i) => i), 60, 200]
const STAT_ELEMENTS = ELEMENTS.filter((e) => elementUsesStat(e) && e !== E.PLAYER)
const PLAIN = ELEMENTS.filter((e) => !elementUsesStat(e))

const cell = (r: Rng): [number, number] => [r.int(1, BOARD_WIDTH), r.int(1, BOARD_HEIGHT)]
const statIndex = (b: Board, r: Rng): number => r.int(1, b.stats.length - 1)

type Op = (b: Board, r: Rng) => Board

const OPS: ReadonlyArray<readonly [string, Op, number]> = [
  ['place', (b, r) => placeElement(b, ...cell(r), r.pick(ELEMENTS), r.int(9, 15)).board, 6],
  ['place stat', (b, r) => placeElement(b, ...cell(r), r.pick(STAT_ELEMENTS), r.int(9, 15)).board, 6],
  ['place exact', (b, r) => placeElement(b, ...cell(r), r.pick(ELEMENTS), r.int(0, 255), { exactColor: true }).board, 2],
  [
    'place copy',
    (b, r) => {
      if (b.stats.length < 2) return b
      const i = statIndex(b, r)
      const s = b.stats[i]
      const element = s ? b.elements[tileIndex(s.x, s.y)] ?? 0 : 0
      return placeElement(b, ...cell(r), element, b.colors[tileIndex(s?.x ?? 1, s?.y ?? 1)] ?? 0, {
        template: statTemplate(b, i),
      }).board
    },
    2,
  ],
  ['erase', (b, r) => eraseTile(b, ...cell(r)).board, 3],
  ['move player', (b, r) => movePlayer(b, ...cell(r)).board, 2],
  [
    'flood',
    (b, r) => floodFill(b, ...cell(r), r.pick(r.chance(0.3) ? STAT_ELEMENTS : PLAIN), r.int(9, 15), r.pick(['zzt', 'sameElement'] as const)).board,
    2,
  ],
  ['line', (b, r) => drawLine(b, ...cell(r), ...cell(r), r.pick(PLAIN.concat(STAT_ELEMENTS)), r.int(9, 15)).board, 2],
  [
    'rect',
    (b, r) => {
      const [x, y] = cell(r)
      return fillRect(b, x, y, Math.min(60, x + r.int(0, 4)), Math.min(25, y + r.int(0, 3)), r.pick(ELEMENTS.filter((e) => e !== E.PLAYER)), r.int(9, 15)).board
    },
    2,
  ],
  ['text', (b, r) => typeText(b, ...cell(r), r.bytes(r.int(0, 8)), r.pick(ELEMENTS.filter(isTextElement))).board, 2],
  ['remove', (b, r) => (b.stats.length < 2 ? b : removeStat(b, statIndex(b, r)).board), 3],
  [
    'move stat',
    (b, r) => {
      if (b.stats.length < 2) return b
      const [x, y] = cell(r)
      if (statAt(b, x, y) >= 0 || elementUsesStat(b.elements[tileIndex(x, y)] ?? 0)) return b
      return moveStat(b, statIndex(b, r), x, y)
    },
    2,
  ],
  [
    'link',
    (b, r) => {
      if (b.stats.length < 3) return b
      const i = statIndex(b, r)
      let j = statIndex(b, r)
      if (j === i) j = -1
      return updateStat(b, i, r.chance(0.5) ? { leader: j } : { follower: j })
    },
    3,
  ],
  ['code', (b, r) => (b.stats.length < 2 ? b : setStatCode(b, statIndex(b, r), r.bytes(r.int(0, 12), 32, 126))), 2],
  [
    'bind',
    (b, r) => {
      if (b.stats.length < 3) return b
      const a = statIndex(b, r)
      const c = statIndex(b, r)
      return a === c ? b : bindStats(b, a, c)
    },
    3,
  ],
  ['unbind', (b, r) => (b.stats.length < 2 ? b : unbindStat(b, statIndex(b, r))), 1],
  ['reorder', (b, r) => (b.stats.length < 2 ? b : reorderStat(b, statIndex(b, r), statIndex(b, r)).board), 2],
  [
    'paste',
    (b, r) => {
      const [x, y] = cell(r)
      const clip = copyRegion(b, { x, y, w: r.int(1, 12), h: r.int(1, 6) })
      return pasteClip(b, clip, r.int(-5, 60), r.int(-3, 25), {
        skipEmpty: r.chance(0.3),
        under: r.chance(0.3) ? 'destination' : 'keep',
        outsideBinds: r.chance(0.3) ? 'share-identical' : 'copy',
      }).board
    },
    3,
  ],
  ['delete', (b, r) => deleteRegion(b, { x: r.int(1, 60), y: r.int(1, 25), w: r.int(1, 8), h: r.int(1, 4) }).board, 1],
]

const TOTAL_WEIGHT = OPS.reduce((n, [, , w]) => n + w, 0)

function pickOp(r: Rng): readonly [string, Op, number] {
  let k = r.int(0, TOTAL_WEIGHT - 1)
  for (const op of OPS) {
    k -= op[2]
    if (k < 0) return op
  }
  return OPS[0] as readonly [string, Op, number]
}

function run(start: Board, seed: number, steps: number): Board {
  const r = makeRng(seed)
  let board = start
  for (let step = 0; step < steps; step++) {
    const [name, op] = pickOp(r)
    const before = snapshotBoard(board)
    const next = op(board, r)
    const context = `seed ${seed}, step ${step}, op ${name}`
    expect(snapshotBoard(board), `${context}: input mutated`).toEqual(before)
    expect(checkInvariants(next), context).toEqual([])
    if (step % 10 === 9) {
      const reparsed = parseBoardBlock(serializeBoard(next, 'clean')).board
      expect(semanticBoard(reparsed), `${context}: clean round-trip`).toEqual(semanticBoard(next))
    }
    board = next
  }
  return board
}

describe('random operation sequences', () => {
  it.each(Array.from({ length: 16 }, (_, i) => i + 1))('keep the invariants from a new board (seed %i)', (seed) => {
    run(createBoard(`seed ${seed}`), seed, 80)
  })

  it('keep the invariants on DEMO.ZZT boards that start sound', () => {
    const boards = loadDemo().boards.filter((b) => checkInvariants(b).length === 0)
    expect(boards.length).toBeGreaterThan(10)
    boards.forEach((b, i) => run(b, 1000 + i, 25))
  })
})
