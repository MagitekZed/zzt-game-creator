/**
 * copyRegion / pasteClip / deleteRegion (DESIGN §3.8, UI-SPEC §8), and
 * DEMO.ZZT copy/paste round-trips.
 */

import { describe, expect, it } from 'vitest'
import { BOARD_TILES, tileIndex } from '../model'
import type { Board, Stat } from '../model'
import { E } from '../elements'
import { serializeBoard } from '../format'
import { semanticBoard } from '../format/testUtils'
import { checkInvariants } from './invariants'
import { clipWithoutStats, copyRegion, deleteRegion, pasteClip } from './region'
import { boardWithStats, loadDemo, openBoard, snapshotBoard, tileAt, withStat, withTile } from './testUtils'

/**
 * Source board. Player at (30,12) standing on water. Rect x 29..33, y 12..13:
 *  y12: Normal | player | obj1 '@one' | obj3 (bound to 2) | obj4 (bound to 3)
 *  y13: Empty  | Empty  | obj5 (bound to 1) | head6 -> seg7 | seg7 -> seg8 (outside)
 * Outside: obj2 '@two' at (40,1) and seg8 at (45,20).
 */
function source(): Board {
  let b = openBoard(30, 12)
  b = { ...b, stats: [{ ...(b.stats[0] as Stat), underElement: E.WATER, underColor: 0xf9 }] }
  b = withTile(b, 29, 12, E.NORMAL, 0x0e)
  b = withStat(b, 31, 12, E.OBJECT, 0x0e, { code: '@one\r', dataPos: 3 }) // 1
  b = withStat(b, 40, 1, E.OBJECT, 0x0e, { code: '@two\r' }) // 2
  b = withStat(b, 32, 12, E.OBJECT, 0x0a, { bindIndex: 2 }) // 3
  b = withStat(b, 33, 12, E.OBJECT, 0x0b, { bindIndex: 3 }) // 4
  b = withStat(b, 31, 13, E.OBJECT, 0x0c, { bindIndex: 1, underElement: E.FAKE, underColor: 0x20 }) // 5
  b = withStat(b, 32, 13, E.CENTIPEDE_HEAD, 0x0c, { follower: 7 }) // 6
  b = withStat(b, 33, 13, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 6, follower: 8 }) // 7
  b = withStat(b, 45, 20, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 7 }) // 8
  return b
}

const RECT = { x: 29, y: 12, w: 5, h: 2 }

describe('copyRegion', () => {
  it('copies tiles, replaces the player by its Under, and carries stats with resolved code, binds and links', () => {
    const b = source()
    const before = snapshotBoard(b)
    const clip = copyRegion(b, RECT)
    expect(snapshotBoard(b)).toEqual(before)
    expect({ w: clip.w, h: clip.h, x: clip.x, y: clip.y }).toEqual({ w: 5, h: 2, x: 29, y: 12 })
    expect(Array.from(clip.elements)).toEqual([22, 19, 36, 36, 36, 0, 0, 36, 44, 45])
    expect(Array.from(clip.colors).slice(0, 2)).toEqual([0x0e, 0xf9])
    expect(clip.stats.map((s) => [s.sourceIndex, s.dx, s.dy, s.bindTo, s.sharedOutside, s.code])).toEqual([
      [1, 2, 0, -1, false, '@one\r'],
      [3, 3, 0, -1, true, '@two\r'],
      [4, 4, 0, 1, true, '@two\r'],
      [5, 2, 1, 0, false, '@one\r'],
      [6, 3, 1, -1, false, ''],
      [7, 4, 1, -1, false, ''],
    ])
    expect(clip.stats.map((s) => [s.leader, s.follower])).toEqual([
      [-1, -1],
      [-1, -1],
      [-1, -1],
      [-1, -1],
      [-1, 5],
      [4, -1],
    ])
    expect(clip.stats[0]?.dataPos).toBe(3)
    expect(clip.stats[3]).toMatchObject({ underElement: E.FAKE, underColor: 0x20 })
  })

  it('clips the rectangle to the board and honours a selection mask', () => {
    const mask = new Uint8Array(BOARD_TILES)
    mask[tileIndex(31, 12)] = 1
    const clip = copyRegion(source(), RECT, { mask })
    expect(Array.from(clip.mask)).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 0])
    expect(clip.stats.map((s) => s.sourceIndex)).toEqual([1])
    expect(copyRegion(source(), { x: -5, y: -5, w: 7, h: 7 }).w).toBe(1)
    expect(() => copyRegion(source(), { x: 61, y: 1, w: 3, h: 3 })).toThrow(RangeError)
  })
})

describe('pasteClip', () => {
  it('onto another board: stats appended in clip order, binds inside re-pointed, outside ones become owned copies, links remapped', () => {
    const target = openBoard(30, 20)
    const { board, report } = pasteClip(target, copyRegion(source(), RECT), 10, 5)
    expect(report.refused).toEqual([])
    expect(report.addedStats).toEqual([1, 2, 3, 4, 5, 6])
    expect(board.stats.slice(1).map((s) => [s.x, s.y, s.bindIndex, s.code, s.leader, s.follower])).toEqual([
      [12, 5, 0, '@one\r', -1, -1],
      [13, 5, 0, '@two\r', -1, -1],
      [14, 5, 2, '', -1, -1],
      [12, 6, 1, '', -1, -1],
      [13, 6, 0, '', -1, 6],
      [14, 6, 0, '', 5, -1],
    ])
    expect(tileAt(board, 11, 5)).toEqual({ element: E.WATER, color: 0xf9 })
    expect(board.stats[4]).toMatchObject({ underElement: E.FAKE, underColor: 0x20 })
    expect(checkInvariants(board)).toEqual([])
  })

  it('in place: never overwrites the player, removes the target stats with RemoveStat, cuts links leaving the area', () => {
    const b = source()
    const { board, report } = pasteClip(b, copyRegion(b, RECT), 29, 12)
    expect(report.refused).toEqual([expect.objectContaining({ x: 30, y: 12, reason: 'player' })])
    expect(report.removedStats.map((r) => r.index)).toEqual([7, 6, 5, 4, 3, 1])
    expect(tileAt(board, 30, 12)).toEqual({ element: E.PLAYER, color: 0x1f })
    // Kept: player, obj2 (owner of the outside group), seg8 (its leader was removed -> -1).
    expect(board.stats.slice(0, 3).map((s) => [s.x, s.y, s.leader])).toEqual([
      [30, 12, -1],
      [40, 1, -1],
      [45, 20, -1],
    ])
    expect(board.stats).toHaveLength(9)
    expect(checkInvariants(board)).toEqual([])
  })

  it('drops cells outside the board and counts them', () => {
    const { board, report } = pasteClip(openBoard(1, 1), copyRegion(source(), RECT), 58, 25)
    expect(report.offBoard).toBe(7)
    expect(tileAt(board, 58, 25).element).toBe(E.NORMAL)
    expect(board.stats.map((s) => [s.x, s.y])).toEqual([
      [1, 1],
      [60, 25],
    ])
  })

  it('at the stat limit statted cells are accepted in clip order while they fit; the rest are left untouched', () => {
    const target = withTile(boardWithStats(149), 20, 20, E.FOREST, 0x20) // 2 free slots
    const clip = copyRegion(source(), { x: 31, y: 12, w: 3, h: 1 }) // obj1, obj3, obj4
    const { board, report } = pasteClip(target, clip, 19, 20)
    expect(board.stats).toHaveLength(151)
    expect(report.refused).toEqual([expect.objectContaining({ x: 21, y: 20, reason: 'stat-limit' })])
    expect(report.statsShort).toBe(1)
    expect(tileAt(board, 21, 20)).toEqual({ element: E.EMPTY, color: 0 })
    expect(checkInvariants(board)).toEqual([])
  })

  it('counts the slots freed by the stats it replaces', () => {
    const target = boardWithStats(151) // objects at (1..60,1), (1..60,2), (1..30,3)
    const clip = copyRegion(source(), { x: 31, y: 12, w: 3, h: 1 })
    const { board, report } = pasteClip(target, clip, 1, 1)
    expect(report.refused).toEqual([])
    expect(board.stats).toHaveLength(151)
    expect(board.stats.slice(-3).map((s) => s.code)).toEqual(['@one\r', '@two\r', ''])
  })

  it('skipEmpty leaves the target under Empty clip cells', () => {
    const target = withTile(openBoard(1, 1), 10, 6, E.SOLID, 0x0f)
    const clip = copyRegion(source(), RECT)
    expect(tileAt(pasteClip(target, clip, 10, 5, { skipEmpty: true }).board, 10, 6).element).toBe(E.SOLID)
    expect(tileAt(pasteClip(target, clip, 10, 5).board, 10, 6).element).toBe(E.EMPTY)
  })

  it("under: 'destination' puts stats on the target like AddStat after BoardPrepareTileForPlacement", () => {
    let target = withTile(openBoard(1, 1), 10, 5, E.WATER, 0xf9)
    target = withTile(target, 11, 5, E.NORMAL, 0x4e)
    const clip = copyRegion(source(), { x: 31, y: 12, w: 2, h: 1 })
    const { board } = pasteClip(target, clip, 10, 5, { under: 'destination' })
    expect(tileAt(board, 10, 5)).toEqual({ element: E.OBJECT, color: 0x7e })
    expect(board.stats[1]).toMatchObject({ underElement: E.WATER, underColor: 0xf9 })
    expect(tileAt(board, 11, 5)).toEqual({ element: E.OBJECT, color: 0x0a })
    expect(board.stats[2]).toMatchObject({ underElement: E.EMPTY, underColor: 0x4e })
  })

  it("outsideBinds: 'share-identical' binds to an existing owner with the same code", () => {
    const target = withStat(openBoard(1, 1), 50, 20, E.OBJECT, 0x0e, { code: '@two\r' })
    const clip = copyRegion(source(), RECT)
    const { board } = pasteClip(target, clip, 10, 5, { outsideBinds: 'share-identical' })
    expect(board.stats.slice(2).map((s) => [s.bindIndex, s.code])).toEqual([
      [0, '@one\r'],
      [1, ''],
      [1, ''],
      [2, ''],
      [0, ''],
      [0, ''],
    ])
  })

  it('respects the clip mask and clipWithoutStats', () => {
    const target = withTile(openBoard(1, 1), 12, 5, E.SOLID, 0x0f)
    const clip = clipWithoutStats(copyRegion(source(), RECT))
    const { board } = pasteClip(target, clip, 10, 5)
    expect(board.stats).toHaveLength(1)
    expect(tileAt(board, 12, 5).element).toBe(E.SOLID)
    expect(tileAt(board, 10, 5).element).toBe(E.NORMAL)
  })

  it('rejects malformed clips', () => {
    const clip = copyRegion(source(), RECT)
    expect(() => pasteClip(openBoard(), { ...clip, w: 4 }, 1, 1)).toThrow(RangeError)
  })
})

describe('deleteRegion', () => {
  it('erases every cell with the editor rule and skips the player', () => {
    const { board, report } = deleteRegion(source(), RECT)
    expect(tileAt(board, 29, 12)).toEqual({ element: E.EMPTY, color: 0x0e })
    expect(tileAt(board, 31, 13)).toEqual({ element: E.EMPTY, color: 0x20 })
    expect(tileAt(board, 30, 12).element).toBe(E.PLAYER)
    expect(report.refused.map((r) => r.reason)).toEqual(['player'])
    expect(board.stats.map((s) => [s.x, s.y])).toEqual([
      [30, 12],
      [40, 1],
      [45, 20],
    ])
  })
})

describe('DEMO.ZZT copy/paste round-trips', () => {
  const demo = loadDemo()

  it('every board: copying the whole board and pasting it in place changes nothing the engine sees', () => {
    demo.boards.forEach((board) => {
      const clip = copyRegion(board, { x: 1, y: 1, w: 60, h: 25 })
      const { board: out, report } = pasteClip(board, clip, 1, 1)
      expect(report.refused.map((r) => r.reason)).toEqual(['player'])
      expect(semanticBoard(out)).toEqual(semanticBoard(board))
      expect(Array.from(serializeBoard(out, 'clean'))).toEqual(Array.from(serializeBoard(board, 'clean')))
    })
  })

  it('every board: a pasted copy on a blank board and a partial in-place paste keep the invariants the source had', () => {
    demo.boards.forEach((board) => {
      const sourceRules = new Set(checkInvariants(board).map((v) => v.rule))
      const clip = copyRegion(board, { x: 1, y: 1, w: 60, h: 25 })
      const onBlank = pasteClip(openBoard(1, 1), clip, 1, 1).board
      for (const v of checkInvariants(onBlank)) expect(sourceRules.has(v.rule)).toBe(true)
      const part = copyRegion(board, { x: 10, y: 5, w: 20, h: 10 })
      const inPlace = pasteClip(board, part, 10, 5).board
      expect(Array.from(inPlace.elements)).toEqual(Array.from(board.elements))
      expect(Array.from(inPlace.colors)).toEqual(Array.from(board.colors))
      expect(inPlace.stats).toHaveLength(board.stats.length)
      for (const v of checkInvariants(inPlace)) expect(sourceRules.has(v.rule)).toBe(true)
    })
  })
})
