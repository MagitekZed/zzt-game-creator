/**
 * Editor placement, erase, lines, rectangles and flood fill against
 * EDITOR.PAS EditorLoop / EditorPlaceTile / EditorFloodFill and 02 §13.
 */

import { describe, expect, it } from 'vitest'
import { tileIndex } from '../model'
import type { Board } from '../model'
import { E } from '../elements'
import { createBoard } from '../create'
import { statTemplate } from './stats'
import {
  clearBoard,
  drawLine,
  drawRect,
  eraseTile,
  fillRect,
  floodFill,
  linePoints,
  placeElement,
  setTileRaw,
} from './tiles'
import { boardWithStats, openBoard, snapshotBoard, stat, tileAt, withStat, withTile } from './testUtils'

describe('placeElement: colour written (02 §2.1, EDITOR.PAS F1/F2/F3)', () => {
  const cases: Array<[string, number, number, number]> = [
    ['Gem (choice on black)', E.GEM, 0x0c, 0x0c],
    ['Door (white on choice), blue', E.DOOR, 0x09, 0x1f],
    ['Door (white on choice), yellow', E.DOOR, 0x0e, 0x6f],
    ['Ammo (fixed $03)', E.AMMO, 0x0e, 0x03],
    ['Water (fixed $F9, kept although >= $F0)', E.WATER, 0x0a, 0xf9],
    ['Forest (fixed $20)', E.FOREST, 0x0a, 0x20],
    ['Lion (fixed $0C)', E.LION, 0x09, 0x0c],
    ['Passage (white on choice), cyan', E.PASSAGE, 0x0b, 0x3f],
  ]
  it.each(cases)('%s', (_name, element, chosen, expected) => {
    const { board } = placeElement(openBoard(), 10, 10, element, chosen)
    expect(tileAt(board, 10, 10)).toEqual({ element, color: expected })
  })

  it('exactColor writes the byte as given', () => {
    const { board } = placeElement(openBoard(), 10, 10, E.DOOR, 0x4c, { exactColor: true })
    expect(tileAt(board, 10, 10)).toEqual({ element: E.DOOR, color: 0x4c })
  })
})

describe('placeElement: stat seeding (02 §13.2, first placement in a session)', () => {
  // [element, cycle, P1, P2, P3, StepX, StepY]
  const table: Array<[string, number, number, number, number, number, number, number]> = [
    ['Scroll', E.SCROLL, 1, 0, 0, 0, 0, 0],
    ['Passage', E.PASSAGE, 0, 0, 0, 0, 0, 0],
    ['Duplicator', E.DUPLICATOR, 2, 0, 4, 0, 0, -1],
    ['Bomb', E.BOMB, 6, 0, 0, 0, 0, 0],
    ['Clockwise', E.CONVEYOR_CW, 3, 0, 0, 0, 0, 0],
    ['Counter', E.CONVEYOR_CCW, 2, 0, 0, 0, 0, 0],
    ['Bear', E.BEAR, 3, 8, 0, 0, 0, 0],
    ['Ruffian', E.RUFFIAN, 1, 4, 4, 0, 0, 0],
    ['Object', E.OBJECT, 3, 1, 0, 0, 0, 0],
    ['Slime', E.SLIME, 3, 0, 4, 0, 0, 0],
    ['Shark', E.SHARK, 3, 4, 0, 0, 0, 0],
    ['Spinning gun', E.SPINNING_GUN, 2, 4, 4, 0, 0, 0],
    ['Pusher', E.PUSHER, 4, 0, 0, 0, 0, -1],
    ['Lion', E.LION, 2, 4, 0, 0, 0, 0],
    ['Tiger', E.TIGER, 2, 4, 4, 0, 0, 0],
    ['Head', E.CENTIPEDE_HEAD, 2, 4, 4, 0, 0, 0],
    ['Segment', E.CENTIPEDE_SEGMENT, 2, 0, 0, 0, 0, 0],
    ['Blink wall', E.BLINK_WALL, 1, 4, 4, 0, 0, -1],
    ['Transporter', E.TRANSPORTER, 2, 0, 0, 0, 0, -1],
  ]
  it.each(table)('%s', (_name, element, cycle, p1, p2, p3, stepX, stepY) => {
    const { board, report } = placeElement(openBoard(), 10, 10, element, 0x0e)
    expect(report.addedStats).toEqual([1])
    expect(board.stats[1]).toEqual(
      stat(10, 10, { cycle, p1, p2, p3, stepX, stepY, underElement: E.EMPTY, underColor: 0 }),
    )
  })

  it('seeds only prompted fields from custom editor settings', () => {
    const settings = { p1: 7, p2: 6, p3: 5, stepX: 1, stepY: 0 }
    const lion = placeElement(openBoard(), 10, 10, E.LION, 0x0e, { statDefaults: settings }).board.stats[1]
    expect(lion).toMatchObject({ p1: 7, p2: 0, p3: 0, stepX: 0, stepY: 0 })
    const passage = placeElement(openBoard(), 10, 10, E.PASSAGE, 0x0e, { statDefaults: settings }).board.stats[1]
    expect(passage).toMatchObject({ p1: 0, p2: 0, p3: 5, stepX: 0, stepY: 0 })
    const pusher = placeElement(openBoard(), 10, 10, E.PUSHER, 0x0e, { statDefaults: settings }).board.stats[1]
    expect(pusher).toMatchObject({ p1: 0, p2: 0, stepX: 1, stepY: 0 })
  })
})

describe('placeElement onto existing tiles (BoardPrepareTileForPlacement + AddStat, 02 §13.5)', () => {
  it('a stat on a wall: the wall becomes Empty keeping its colour, and that is the Under', () => {
    const b = withTile(openBoard(), 10, 10, E.NORMAL, 0x0e)
    const { board } = placeElement(b, 10, 10, E.OBJECT, 0x0c)
    expect(tileAt(board, 10, 10)).toEqual({ element: E.OBJECT, color: 0x0c })
    expect(board.stats[1]).toMatchObject({ underElement: E.EMPTY, underColor: 0x0e })
  })

  it('a stat on Water sits on top: Under water, background merged without blink', () => {
    const b = withTile(openBoard(), 10, 10, E.WATER, 0xf9)
    const { board } = placeElement(b, 10, 10, E.OBJECT, 0x0e)
    expect(tileAt(board, 10, 10)).toEqual({ element: E.OBJECT, color: 0x7e })
    expect(board.stats[1]).toMatchObject({ underElement: E.WATER, underColor: 0xf9 })
  })

  it('a statless element replaces Water completely (EditorSetAndCopyTile)', () => {
    const b = withTile(openBoard(), 10, 10, E.WATER, 0xf9)
    expect(tileAt(placeElement(b, 10, 10, E.GEM, 0x0e).board, 10, 10)).toEqual({ element: E.GEM, color: 0x0e })
  })

  it('replacing a stat removes it first (RemoveStat), so the new stat sits on the old Under and is appended', () => {
    let b = withStat(openBoard(), 10, 10, E.OBJECT, 0x7e, { underElement: E.WATER, underColor: 0xf9, code: 'X' })
    b = withStat(b, 11, 10, E.LION, 0x0c)
    const { board, report } = placeElement(b, 10, 10, E.TIGER, 0x0e)
    expect(report.removedStats.map((r) => r.index)).toEqual([1])
    expect(report.addedStats).toEqual([2])
    expect(board.stats.map((s) => [s.x, s.y])).toEqual([
      [30, 12],
      [11, 10],
      [10, 10],
    ])
    expect(tileAt(board, 10, 10)).toEqual({ element: E.TIGER, color: 0x7b })
    expect(board.stats[2]).toMatchObject({ underElement: E.WATER, underColor: 0xf9 })
  })

  it('never touches the player cell', () => {
    const b = openBoard(30, 12)
    for (const element of [E.SOLID, E.OBJECT, E.EMPTY]) {
      const { board, report } = placeElement(b, 30, 12, element, 0x0e)
      expect(board).toBe(b)
      expect(report.refused).toEqual([expect.objectContaining({ x: 30, y: 12, reason: 'player' })])
    }
  })

  it('at 151 stats a stat element is refused before the cell is touched; statless elements still work', () => {
    const b = boardWithStats(151)
    const before = snapshotBoard(b)
    const lion = placeElement(b, 1, 1, E.LION, 0x0e) // (1,1) holds stat 1
    expect(lion.board).toBe(b)
    expect(lion.report.refused).toEqual([expect.objectContaining({ reason: 'stat-limit' })])
    expect(snapshotBoard(b)).toEqual(before)
    const wall = placeElement(b, 1, 1, E.SOLID, 0x0e)
    expect(tileAt(wall.board, 1, 1)).toEqual({ element: E.SOLID, color: 0x0e })
    expect(wall.board.stats).toHaveLength(150)
  })

  it('the Player element moves stat 0 (F1 Z)', () => {
    const { board } = placeElement(openBoard(30, 12), 5, 5, E.PLAYER, 0x0e)
    expect(board.stats[0]).toMatchObject({ x: 5, y: 5 })
    expect(tileAt(board, 5, 5)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(tileAt(board, 30, 12)).toEqual({ element: E.EMPTY, color: 0 })
  })

  it('copied-stat placement uses the template: its cycle, fields, links and code, colour exact, no seeding', () => {
    let src = withStat(openBoard(), 2, 2, E.OBJECT, 0x0e, { code: '@guard\r' })
    src = withStat(src, 3, 2, E.OBJECT, 0x1d, { bindIndex: 1, cycle: 1, p1: 65, leader: 7, dataPos: 9 })
    const exact = statTemplate(src, 2, { keepLinks: true })
    const { board } = placeElement(openBoard(), 10, 10, E.OBJECT, 0x1d, { template: exact })
    expect(tileAt(board, 10, 10)).toEqual({ element: E.OBJECT, color: 0x1d })
    expect(board.stats[1]).toEqual(stat(10, 10, { cycle: 1, p1: 65, leader: 7, code: '@guard\r' }))
    // By default statTemplate drops the links (ZZT would copy a dangling leader).
    const fresh = placeElement(openBoard(), 10, 10, E.OBJECT, 0x1d, { template: statTemplate(src, 2) }).board
    expect(fresh.stats[1]).toMatchObject({ leader: -1, follower: -1 })
  })

  it('accepts a brush-style template without links or code (they default to StatTemplateDefault)', () => {
    const brush = { cycle: 1, p1: 8, p2: 0, p3: 0, stepX: 0, stepY: 0 }
    const { board } = placeElement(openBoard(), 10, 10, E.BEAR, 0x06, { template: brush })
    expect(board.stats[1]).toEqual(stat(10, 10, { cycle: 1, p1: 8 }))
    expect(() => placeElement(openBoard(), 10, 10, E.BEAR, 0x06, { template: { ...brush, p1: 300 } })).toThrow(RangeError)
  })

  it('refuses cells outside the board', () => {
    const b = openBoard()
    const { board, report } = placeElement(b, 61, 1, E.SOLID, 0x0e)
    expect(board).toBe(b)
    expect(report.refused[0]?.reason).toBe('out-of-board')
  })
})

describe('eraseTile (Space on a non-empty tile)', () => {
  it('leaves Empty with the colour byte kept', () => {
    const b = withTile(openBoard(), 5, 5, E.NORMAL, 0x0e)
    expect(tileAt(eraseTile(b, 5, 5).board, 5, 5)).toEqual({ element: E.EMPTY, color: 0x0e })
    expect(tileAt(eraseTile(b, 5, 5, { color: 0 }).board, 5, 5)).toEqual({ element: E.EMPTY, color: 0 })
  })

  it('removes a stat; an object on water leaves Empty with the water colour', () => {
    const b = withStat(openBoard(), 5, 5, E.OBJECT, 0x7e, { underElement: E.WATER, underColor: 0xf9 })
    const { board, report } = eraseTile(b, 5, 5)
    expect(tileAt(board, 5, 5)).toEqual({ element: E.EMPTY, color: 0xf9 })
    expect(board.stats).toHaveLength(1)
    expect(report.removedStats).toHaveLength(1)
  })

  it('refuses the player', () => {
    const b = openBoard(30, 12)
    expect(eraseTile(b, 30, 12).board).toBe(b)
  })
})

describe('setTileRaw (unsafe)', () => {
  it('writes the two bytes only', () => {
    const b = openBoard(30, 12)
    const out = setTileRaw(b, 30, 12, E.SOLID, 0x0f)
    expect(tileAt(out, 30, 12)).toEqual({ element: E.SOLID, color: 0x0f })
    expect(out.stats).toBe(b.stats)
    expect(setTileRaw(out, 30, 12, E.SOLID, 0x0f)).toBe(out)
    expect(() => setTileRaw(b, 0, 1, 0, 0)).toThrow(RangeError)
  })
})

describe('lines and rectangles', () => {
  it('linePoints is Bresenham, both ends included, in drawing order', () => {
    expect(linePoints(1, 1, 5, 3)).toEqual([
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 3],
      [5, 3],
    ])
    expect(linePoints(5, 3, 5, 1)).toEqual([
      [5, 3],
      [5, 2],
      [5, 1],
    ])
    expect(linePoints(4, 4, 4, 4)).toEqual([[4, 4]])
  })

  it('4-connected lines never step diagonally', () => {
    const pts = linePoints(1, 1, 7, 4, 4)
    expect(pts[0]).toEqual([1, 1])
    expect(pts[pts.length - 1]).toEqual([7, 4])
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1] as [number, number]
      const [bx, by] = pts[i] as [number, number]
      expect(Math.abs(ax - bx) + Math.abs(ay - by)).toBe(1)
    }
  })

  it('drawLine places in order with stats appended in drawing order; off-board cells are refused', () => {
    const { board, report } = drawLine(openBoard(), 58, 5, 62, 5, E.LION, 0x0e)
    expect(board.stats.slice(1).map((s) => s.x)).toEqual([58, 59, 60])
    expect(report.refused.map((r) => [r.x, r.reason])).toEqual([
      [61, 'out-of-board'],
      [62, 'out-of-board'],
    ])
    expect(() => drawLine(openBoard(), 1, 1, 2, 2, E.PLAYER, 0)).toThrow(/movePlayer/)
  })

  it('drawRect draws the outline, fillRect every cell, row by row', () => {
    const outline = drawRect(openBoard(), 5, 5, 9, 7, E.SOLID, 0x0e).board
    const filled = fillRect(openBoard(), 9, 7, 5, 5, E.LION, 0x0e).board
    let walls = 0
    for (let y = 5; y <= 7; y++) for (let x = 5; x <= 9; x++) if (tileAt(outline, x, y).element === E.SOLID) walls++
    expect(walls).toBe(12)
    expect(tileAt(outline, 7, 6).element).toBe(E.EMPTY)
    expect(filled.stats.slice(1).map((s) => [s.x, s.y])).toEqual(
      [5, 6, 7].flatMap((y) => [5, 6, 7, 8, 9].map((x) => [x, y])),
    )
  })
})

/** A board whose row 5, x 2..8 reads: Normal $0E x3, Normal $0C, Normal $0E, Empty $0E, Empty $4C. */
function strip(): Board {
  let b = withTile(openBoard(30, 12), 2, 5, E.NORMAL, 0x0e)
  b = withTile(b, 3, 5, E.NORMAL, 0x0e)
  b = withTile(b, 4, 5, E.NORMAL, 0x0e)
  b = withTile(b, 5, 5, E.NORMAL, 0x0c)
  b = withTile(b, 6, 5, E.NORMAL, 0x0e)
  b = withTile(b, 7, 5, E.EMPTY, 0x0e)
  return withTile(b, 8, 5, E.EMPTY, 0x4c)
}

function boxed(): Board {
  // A 5x3 area x 10..14, y 10..12 walled with Solid; the inside is Empty with mixed colours.
  let b = drawRect(openBoard(30, 20), 9, 9, 15, 13, E.SOLID, 0x0f).board
  b = withTile(b, 11, 11, E.EMPTY, 0x0e)
  return withTile(b, 13, 10, E.EMPTY, 0x4c)
}

describe('floodFill (EDITOR.PAS EditorFloodFill)', () => {
  it("'zzt': a non-empty start matches element and colour exactly", () => {
    const { board } = floodFill(strip(), 2, 5, E.SOLID, 0x0a)
    expect([2, 3, 4, 5, 6].map((x) => tileAt(board, x, 5))).toEqual([
      { element: E.SOLID, color: 0x0a },
      { element: E.SOLID, color: 0x0a },
      { element: E.SOLID, color: 0x0a },
      { element: E.NORMAL, color: 0x0c },
      { element: E.NORMAL, color: 0x0e },
    ])
  })

  it("'sameElement' ignores colour", () => {
    const { board } = floodFill(strip(), 2, 5, E.SOLID, 0x0a, 'sameElement')
    expect([2, 3, 4, 5, 6, 7].map((x) => tileAt(board, x, 5).element)).toEqual([21, 21, 21, 21, 21, 0])
  })

  it("'zzt': an Empty start matches Empty of any colour, bounded by walls (4-way)", () => {
    const { board } = floodFill(boxed(), 10, 10, E.WATER, 0x09)
    for (let y = 10; y <= 12; y++) for (let x = 10; x <= 14; x++) expect(tileAt(board, x, y).element).toBe(E.WATER)
    expect(tileAt(board, 9, 9).element).toBe(E.SOLID)
    expect(tileAt(board, 20, 20).element).toBe(E.EMPTY)
  })

  it('spreads only from cells whose tile changed: refilling with the same tile is a no-op', () => {
    const b = strip()
    const { board } = floodFill(b, 2, 5, E.NORMAL, 0x0e)
    expect(board).toBe(b)
  })

  it('places stats in first-in-first-out order from the start: start, north, south, west, east', () => {
    let b = drawRect(openBoard(30, 20), 9, 9, 11, 13, E.SOLID, 0x0f).board // a 1x3 column x 10, y 10..12
    b = withTile(b, 10, 11, E.EMPTY, 0)
    const { board, report } = floodFill(b, 10, 11, E.LION, 0x0e)
    expect(board.stats.slice(1).map((s) => s.y)).toEqual([11, 10, 12])
    expect(report.addedStats).toEqual([1, 2, 3])
  })

  it('never replaces or crosses the player and stops at the stat limit', () => {
    const full = boardWithStats(149) // 2 free slots
    const { board, report } = floodFill(drawRect(full, 9, 9, 15, 13, E.SOLID, 0x0f).board, 10, 10, E.LION, 0x0e)
    expect(board.stats).toHaveLength(151)
    expect(report.refused.filter((r) => r.reason === 'stat-limit').length).toBeGreaterThan(0)
    const p = openBoard(10, 10)
    expect(tileAt(floodFill(p, 11, 10, E.SOLID, 0x0e).board, 10, 10).element).toBe(E.PLAYER)
  })

  it('global fills every matching cell, connected or not', () => {
    const { board } = floodFill(strip(), 2, 5, E.SOLID, 0x0a, 'zzt', { global: true })
    expect(tileAt(board, 6, 5)).toEqual({ element: E.SOLID, color: 0x0a })
    expect(tileAt(board, 5, 5)).toEqual({ element: E.NORMAL, color: 0x0c })
  })

  it('rejects the Player element', () => {
    expect(() => floodFill(openBoard(), 1, 1, E.PLAYER, 0)).toThrow(RangeError)
  })
})

describe('clearBoard (editor Z)', () => {
  it('returns BoardCreate tiles and only the player, keeping title and settings unless asked', () => {
    let b = withStat(createBoard('Cave'), 5, 5, E.OBJECT, 0x0e)
    b = { ...b, info: { ...b.info, isDark: 1, exits: [2, 0, 0, 0] } }
    const kept = clearBoard(b)
    expect(kept.board.title).toBe('Cave')
    expect(kept.board.info.isDark).toBe(1)
    expect(kept.board.stats).toHaveLength(1)
    expect(Array.from(kept.board.elements)).toEqual(Array.from(createBoard().elements))
    expect(kept.report.removedStats.map((r) => r.index)).toEqual([1])
    const reset = clearBoard(b, { resetSettings: true }).board
    expect(reset.title).toBe('')
    expect(reset.info.exits).toEqual([0, 0, 0, 0])
    expect(reset.elements[tileIndex(30, 12)]).toBe(E.PLAYER)
  })
})
