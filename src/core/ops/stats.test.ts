/**
 * Stat routines against hand-traced GAME.PAS behaviour: GetStatIdAt, AddStat,
 * RemoveStat (incl. centipede links and #bind groups), MoveStat; plus the
 * code/bind edits (04 S-CODE-2/6/7, S-CENT).
 */

import { describe, expect, it } from 'vitest'
import type { Stat } from '../model'
import { E } from '../elements'
import {
  addStat,
  bindGroupOf,
  bindStats,
  codeOwnerOf,
  freeStatSlots,
  moveStat,
  removeStat,
  reorderStat,
  setStatCode,
  statAt,
  statTemplate,
  unbindStat,
  updateStat,
} from './stats'
import { boardWithStats, loadDemo, openBoard, snapshotBoard, stat, tileAt, withStat, withTile } from './testUtils'

describe('statAt (GAME.PAS GetStatIdAt)', () => {
  it('returns the lowest index at a position, -1 when none, and finds off-board stats', () => {
    let b = openBoard(30, 12)
    b = withStat(b, 10, 5, E.OBJECT, 0x0e)
    b = { ...b, stats: [...b.stats, stat(10, 5), stat(0, 0)] }
    expect(statAt(b, 10, 5)).toBe(1)
    expect(statAt(b, 30, 12)).toBe(0)
    expect(statAt(b, 11, 5)).toBe(-1)
    expect(statAt(b, 0, 0)).toBe(3)
  })
})

describe('addStat (GAME.PAS AddStat)', () => {
  it('fills X/Y, Cycle, Under, DataPos 0 from the template defaults on a plain tile', () => {
    const b = withTile(openBoard(), 10, 5, E.EMPTY, 0x4c)
    const before = snapshotBoard(b)
    const r = addStat(b, 10, 5, E.OBJECT, 0x0e, 3)
    expect(snapshotBoard(b)).toEqual(before)
    expect(r.index).toBe(1)
    expect(r.board.stats[1]).toEqual({
      x: 10,
      y: 5,
      stepX: 0,
      stepY: 0,
      cycle: 3,
      p1: 0,
      p2: 0,
      p3: 0,
      follower: -1,
      leader: -1,
      underElement: E.EMPTY,
      underColor: 0x4c,
      dataPos: 0,
      code: '',
      bindIndex: 0,
    })
    expect(tileAt(r.board, 10, 5)).toEqual({ element: E.OBJECT, color: 0x0e })
  })

  it('merges the background of a PlaceableOnTop tile and drops its blink bit (Water $F9 -> $7E)', () => {
    const b = withTile(openBoard(), 10, 5, E.WATER, 0xf9)
    const r = addStat(b, 10, 5, E.OBJECT, 0x0e, 3)
    expect(tileAt(r.board, 10, 5)).toEqual({ element: E.OBJECT, color: 0x7e })
    expect(r.board.stats[1]).toMatchObject({ underElement: E.WATER, underColor: 0xf9 })
  })

  it('on Fake keeps the fake tile background ((color and $0F) + (bg and $70))', () => {
    const b = withTile(openBoard(), 10, 5, E.FAKE, 0x9a)
    const r = addStat(b, 10, 5, E.LION, 0xcc, 2)
    expect(tileAt(r.board, 10, 5)).toEqual({ element: E.LION, color: 0x1c })
  })

  it('does not clear a non-placeable tile: Under is the wall itself and the colour is written as given', () => {
    const b = withTile(openBoard(), 10, 5, E.NORMAL, 0x0e)
    const r = addStat(b, 10, 5, E.OBJECT, 0x4c, 3)
    expect(tileAt(r.board, 10, 5)).toEqual({ element: E.OBJECT, color: 0x4c })
    expect(r.board.stats[1]).toMatchObject({ underElement: E.NORMAL, underColor: 0x0e })
  })

  it('copies the whole template (Step, P1-P3, Follower, Leader, own code) but not DataPos or binds', () => {
    const template: Stat = stat(1, 1, {
      stepX: 1,
      stepY: -1,
      cycle: 9,
      p1: 7,
      p2: 8,
      p3: 9,
      follower: 4,
      leader: 5,
      dataPos: 12,
      code: '@x\r',
      bindIndex: 3,
    })
    const r = addStat(openBoard(), 10, 5, E.OBJECT, 0x0e, 2, template)
    expect(r.board.stats[1]).toMatchObject({
      stepX: 1,
      stepY: -1,
      cycle: 2,
      p1: 7,
      p2: 8,
      p3: 9,
      follower: 4,
      leader: 5,
      dataPos: 0,
      code: '@x\r',
      bindIndex: 0,
    })
    expect(r.board.stats[1]?.raw).toBeUndefined()
  })

  it('does nothing on a board that already has 151 stats (StatCount = MAX_STAT)', () => {
    const b = boardWithStats(151)
    const r = addStat(b, 40, 20, E.OBJECT, 0x0e, 3)
    expect(r.index).toBe(-1)
    expect(r.board).toBe(b)
    expect(freeStatSlots(b)).toBe(0)
    expect(freeStatSlots(boardWithStats(150))).toBe(1)
  })

  it('rejects malformed arguments', () => {
    expect(() => addStat(openBoard(), 0, 5, E.OBJECT, 0x0e, 3)).toThrow(RangeError)
    expect(() => addStat(openBoard(), 1, 1, 256, 0x0e, 3)).toThrow(RangeError)
    expect(() => addStat(openBoard(), 1, 1, E.OBJECT, 0x0e, 3.5)).toThrow(RangeError)
  })
})

/** Player at (30,12); a centipede head 1 -> segments 2 -> 3 -> 4 along row 5 (each on Empty). */
function centipede() {
  let b = openBoard()
  b = withStat(b, 10, 5, E.CENTIPEDE_HEAD, 0x0c, { follower: 2, underColor: 0x01 })
  b = withStat(b, 11, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 1, follower: 3, underColor: 0x02 })
  b = withStat(b, 12, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 2, follower: 4, underColor: 0x03 })
  b = withStat(b, 13, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 3, follower: -1, underColor: 0x04 })
  return b
}

describe('removeStat (GAME.PAS RemoveStat)', () => {
  it('in the middle of a centipede: links to it become -1, higher links decrement, later stats shift (hand-traced)', () => {
    const b = centipede()
    const before = snapshotBoard(b)
    const { board, report } = removeStat(b, 2)
    expect(snapshotBoard(b)).toEqual(before)
    // RemoveStat(2): i=1: Follower 2 = statId -> -1. i=3: Follower 4 -> 3, Leader 2 = statId -> -1.
    // i=4: Leader 3 -> 2. Then Stats[2] := Stats[3]; Stats[3] := Stats[4]; StatCount := 3.
    expect(board.stats.map((s) => [s.x, s.leader, s.follower])).toEqual([
      [30, -1, -1],
      [10, -1, -1],
      [12, -1, 3],
      [13, 2, -1],
    ])
    expect(tileAt(board, 11, 5)).toEqual({ element: E.EMPTY, color: 0x02 }) // Tiles[X][Y] := Under
    expect(report.removedStats).toEqual([{ index: 2, stat: b.stats[2], element: E.CENTIPEDE_SEGMENT }])
    expect(report.linksCut).toEqual([1, 2])
  })

  it("leaves stat 0's Leader/Follower alone (the engine loop starts at 1)", () => {
    let b = centipede()
    b = { ...b, stats: [{ ...(b.stats[0] as Stat), follower: 3, leader: 1 }, ...b.stats.slice(1)] }
    const { board } = removeStat(b, 1)
    expect(board.stats[0]).toMatchObject({ follower: 3, leader: 1 })
  })

  it('removing a bind-group owner hands the code to the lowest remaining member (04 S-CODE-7)', () => {
    let b = openBoard()
    b = withStat(b, 2, 2, E.OBJECT, 0x0e, { code: '@a\r#end\r' }) // 1: owner
    b = withStat(b, 3, 2, E.OBJECT, 0x0e, { code: '@b\r' }) // 2: unrelated
    b = withStat(b, 4, 2, E.OBJECT, 0x0e, { bindIndex: 1 }) // 3 -> 1
    b = withStat(b, 5, 2, E.OBJECT, 0x0e, { bindIndex: 3 }) // 4 -> 3 (ZZT writes the highest earlier sharer)
    b = withStat(b, 6, 2, E.OBJECT, 0x0e, { bindIndex: 1 }) // 5 -> 1
    const { board, report } = removeStat(b, 1)
    expect(board.stats.map((s) => [s.x, s.bindIndex, s.code])).toEqual([
      [30, 0, ''],
      [3, 0, '@b\r'],
      [4, 0, '@a\r#end\r'],
      [5, 2, ''],
      [6, 2, ''],
    ])
    expect(report.codeMoves).toEqual([{ from: 1, to: 2 }])
    expect(bindGroupOf(board, 2)).toEqual([2, 3, 4])
  })

  it('removing a bound member re-points its binders to the group owner', () => {
    let b = openBoard()
    b = withStat(b, 2, 2, E.OBJECT, 0x0e, { code: 'X' }) // 1
    b = withStat(b, 3, 2, E.OBJECT, 0x0e, { bindIndex: 1 }) // 2 -> 1
    b = withStat(b, 4, 2, E.OBJECT, 0x0e, { code: 'Y' }) // 3
    b = withStat(b, 5, 2, E.OBJECT, 0x0e, { bindIndex: 2 }) // 4 -> 2 -> 1
    const { board, report } = removeStat(b, 2)
    expect(board.stats.map((s) => [s.x, s.bindIndex, s.code])).toEqual([
      [30, 0, ''],
      [2, 0, 'X'],
      [4, 0, 'Y'],
      [5, 1, ''],
    ])
    expect(report.codeMoves).toEqual([])
  })

  it('renumbers binds to later stats and clears a forward bind to the removed stat', () => {
    let b = openBoard()
    b = withStat(b, 2, 2, E.OBJECT, 0x0e, { bindIndex: 3 }) // 1: forward bind (invalid)
    b = withStat(b, 3, 2, E.OBJECT, 0x0e, { code: 'Z' }) // 2
    b = withStat(b, 4, 2, E.OBJECT, 0x0e, { code: 'W' }) // 3
    b = withStat(b, 5, 2, E.OBJECT, 0x0e, { bindIndex: 2 }) // 4 -> 2
    const { board } = removeStat(b, 3)
    expect(board.stats.map((s) => s.bindIndex)).toEqual([0, 0, 0, 2])
    const r2 = removeStat(b, 1)
    expect(r2.board.stats.map((s) => s.bindIndex)).toEqual([0, 0, 0, 1])
  })

  it('restores the Under tile (an object on water leaves water)', () => {
    const b = withStat(openBoard(), 9, 9, E.OBJECT, 0x7e, { underElement: E.WATER, underColor: 0xf9 })
    expect(tileAt(removeStat(b, 1).board, 9, 9)).toEqual({ element: E.WATER, color: 0xf9 })
  })

  it('refuses stat 0 and indices that do not exist', () => {
    const b = centipede()
    expect(() => removeStat(b, 0)).toThrow(/player/)
    expect(() => removeStat(b, 5)).toThrow(RangeError)
    expect(() => removeStat(b, 1.5)).toThrow(RangeError)
  })
})

describe('moveStat (GAME.PAS MoveStat colour rules)', () => {
  it('the player tile keeps its full colour; Under becomes the target tile; the old cell gets the old Under', () => {
    let b = withTile(openBoard(30, 12), 31, 12, E.EMPTY, 0x0e)
    b = { ...b, stats: [{ ...(b.stats[0] as Stat), underElement: E.FAKE, underColor: 0x2a }] }
    const out = moveStat(b, 0, 31, 12)
    expect(tileAt(out, 31, 12)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(tileAt(out, 30, 12)).toEqual({ element: E.FAKE, color: 0x2a })
    expect(out.stats[0]).toMatchObject({ x: 31, y: 12, underElement: E.EMPTY, underColor: 0x0e })
  })

  it('onto Empty only the foreground is kept', () => {
    let b = withStat(openBoard(), 5, 5, E.OBJECT, 0x1e)
    b = withTile(b, 6, 5, E.EMPTY, 0x4c)
    expect(tileAt(moveStat(b, 1, 6, 5), 6, 5)).toEqual({ element: E.OBJECT, color: 0x0e })
  })

  it('onto anything else the target background (no blink) is merged: water $F9 -> $7E, fake $2A -> $2E', () => {
    let b = withStat(openBoard(), 5, 5, E.OBJECT, 0x1e)
    b = withTile(b, 6, 5, E.WATER, 0xf9)
    b = withTile(b, 4, 5, E.FAKE, 0x2a)
    expect(tileAt(moveStat(b, 1, 6, 5), 6, 5)).toEqual({ element: E.OBJECT, color: 0x7e })
    expect(tileAt(moveStat(b, 1, 4, 5), 4, 5)).toEqual({ element: E.OBJECT, color: 0x2e })
    expect(moveStat(b, 1, 4, 5).stats[1]).toMatchObject({ underElement: E.FAKE, underColor: 0x2a })
  })

  it('moving onto its own cell is a no-op; targets must be on the board', () => {
    const b = withStat(openBoard(), 5, 5, E.OBJECT, 0x1e)
    expect(moveStat(b, 1, 5, 5)).toBe(b)
    expect(() => moveStat(b, 1, 61, 5)).toThrow(RangeError)
  })
})

describe('updateStat', () => {
  it('patches fields, checks their file ranges and returns the same board for a no-op', () => {
    const b = withStat(openBoard(), 5, 5, E.LION, 0x0c, { p1: 4 })
    const out = updateStat(b, 1, { p1: 8, stepX: -1, cycle: 1 })
    expect(out.stats[1]).toMatchObject({ p1: 8, stepX: -1, cycle: 1 })
    expect(b.stats[1]?.p1).toBe(4)
    expect(updateStat(b, 1, { p1: 4 })).toBe(b)
    expect(() => updateStat(b, 1, { p1: 256 })).toThrow(RangeError)
    expect(() => updateStat(b, 1, { cycle: 40000 })).toThrow(RangeError)
    expect(() => updateStat(b, 1, { x: 3 } as unknown as { p1: number })).toThrow(/cannot change 'x'/)
  })
})

/** Owner 1 ('A'), 2 bound to 1, 3 bound to 2, 4 with its own code 'B'. */
function bound() {
  let b = openBoard()
  b = withStat(b, 2, 2, E.OBJECT, 0x0e, { code: 'A' })
  b = withStat(b, 3, 2, E.OBJECT, 0x0e, { bindIndex: 1, dataPos: 5 })
  b = withStat(b, 4, 2, E.OBJECT, 0x0e, { bindIndex: 2 })
  b = withStat(b, 5, 2, E.OBJECT, 0x0e, { code: 'B', dataPos: 7 })
  return b
}

describe('code and #bind edits', () => {
  it('codeOwnerOf / bindGroupOf follow chains; statTemplate resolves the shared code', () => {
    const b = bound()
    expect(codeOwnerOf(b, 3)).toBe(1)
    expect(bindGroupOf(b, 3)).toEqual([1, 2, 3])
    expect(bindGroupOf(b, 4)).toEqual([4])
    expect(statTemplate(b, 3).code).toBe('A')
  })

  it('setStatCode writes the group owner (every member runs it)', () => {
    const out = setStatCode(bound(), 3, 'C')
    expect(out.stats.map((s) => s.code)).toEqual(['', 'C', '', '', 'B'])
    expect(() => setStatCode(bound(), 1, 'Ā')).toThrow(RangeError)
    const invalid = withStat(openBoard(), 2, 2, E.OBJECT, 0x0e, { bindIndex: 1 })
    expect(setStatCode(invalid, 1, 'D').stats[1]).toMatchObject({ code: 'D', bindIndex: 0 })
  })

  it('unbindStat gives a bound member its own copy; the rest of the chain stays with the owner', () => {
    const out = unbindStat(bound(), 2)
    expect(out.stats.map((s) => [s.bindIndex, s.code])).toEqual([
      [0, ''],
      [0, 'A'],
      [0, 'A'],
      [1, ''],
      [0, 'B'],
    ])
  })

  it('unbindStat on an owner passes the shared code to the next member', () => {
    const out = unbindStat(bound(), 1)
    expect(out.stats.map((s) => [s.bindIndex, s.code])).toEqual([
      [0, ''],
      [0, 'A'],
      [0, 'A'],
      [2, ''],
      [0, 'B'],
    ])
    const lone = bound()
    expect(unbindStat(lone, 4)).toBe(lone)
  })

  it('bindStats(a, b): a runs b\'s code from DataPos 0, owner = lowest index (normalized)', () => {
    const out = bindStats(bound(), 4, 3)
    expect(out.stats.map((s) => [s.bindIndex, s.code, s.dataPos])).toEqual([
      [0, '', 0],
      [0, 'A', 0],
      [1, '', 5],
      [1, '', 0],
      [1, '', 0],
    ])
  })

  it('bindStats with a lower binder makes the binder the owner of the target\'s code; its old group keeps its code', () => {
    const out = bindStats(bound(), 1, 4)
    expect(out.stats.map((s) => [s.bindIndex, s.code])).toEqual([
      [0, ''],
      [0, 'B'],
      [0, 'A'],
      [2, ''],
      [1, ''],
    ])
    const b = bound()
    expect(bindStats(b, 3, 1)).toBe(b)
    expect(() => bindStats(b, 0, 1)).toThrow(RangeError)
  })
})

describe('reorderStat (Expert "Move up/down in stat order")', () => {
  const view = (b: ReturnType<typeof bound>): Array<[number, number, string, number]> =>
    b.stats.map((s) => [s.x, s.bindIndex, s.code, s.dataPos])

  it('moves a stat and shifts the ones in between; binds that stay backward are just renumbered', () => {
    const b = bound()
    const before = snapshotBoard(b)
    const r = reorderStat(b, 4, 1)
    expect(snapshotBoard(b)).toEqual(before)
    expect(r.report.indexMap).toEqual([0, 2, 3, 4, 1])
    expect(view(r.board)).toEqual([
      [30, 0, '', 0],
      [5, 0, 'B', 7],
      [2, 0, 'A', 0],
      [3, 2, '', 5],
      [4, 3, '', 0],
    ])
    expect(r.report.bindsRenumbered).toEqual([3, 4])
    expect(r.report.codeMoves).toEqual([])
    // Tiles do not move: only the stat order changes.
    expect(r.board.elements).toBe(b.elements)
    expect(r.board.colors).toBe(b.colors)
    expect(bindGroupOf(r.board, 4)).toEqual([2, 3, 4])
  })

  it('moving a bind owner below its members hands the code to the lowest member; every stat keeps its code and DataPos', () => {
    const r = reorderStat(bound(), 1, 3)
    expect(r.report.indexMap).toEqual([0, 3, 1, 2, 4])
    expect(view(r.board)).toEqual([
      [30, 0, '', 0],
      [3, 0, 'A', 5],
      [4, 1, '', 0],
      [2, 1, '', 0],
      [5, 0, 'B', 7],
    ])
    expect(r.report.codeMoves).toEqual([{ from: 1, to: 1 }])
    expect(r.report.bindsRenumbered).toEqual([1, 2, 3])
    for (const i of [1, 2, 3]) expect(codeOwnerOf(r.board, i)).toBe(1)
  })

  it('renumbers Leader/Follower so a centipede chain stays linked; -1 and out-of-range values are kept', () => {
    let b = openBoard()
    b = withStat(b, 10, 5, E.CENTIPEDE_HEAD, 0x0c, { follower: 2 })
    b = withStat(b, 11, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 1, follower: 3 })
    b = withStat(b, 12, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 2 })
    b = withStat(b, 20, 5, E.LION, 0x0c, { follower: 99 })
    const r = reorderStat(b, 3, 1)
    const at = (x: number): number => r.board.stats.findIndex((s) => s.x === x)
    const [head, mid, tail] = [at(10), at(11), at(12)]
    expect([head, mid, tail]).toEqual([2, 3, 1])
    expect(r.board.stats[head]).toMatchObject({ follower: mid, leader: -1 })
    expect(r.board.stats[mid]).toMatchObject({ follower: tail, leader: head })
    expect(r.board.stats[tail]).toMatchObject({ follower: -1, leader: mid })
    expect(r.board.stats[4]).toMatchObject({ follower: 99, leader: -1 })
    expect(r.report.linksRenumbered).toEqual([1, 2, 3])
  })

  it('keeps the player at 0, refuses read-only boards, and from === to changes nothing', () => {
    const b = bound()
    expect(() => reorderStat(b, 0, 2)).toThrow(RangeError)
    expect(() => reorderStat(b, 2, 0)).toThrow(RangeError)
    expect(() => reorderStat(b, 1, 5)).toThrow(RangeError)
    expect(() => reorderStat({ ...b, parseError: 'truncated' }, 1, 2)).toThrow()
    const same = reorderStat(b, 2, 2)
    expect(same.board).toBe(b)
    expect(same.report.indexMap).toEqual([0, 1, 2, 3, 4])
  })

  it('on every DEMO.ZZT board, each stat keeps its code, DataPos and link targets wherever it moves', () => {
    const remapLink = (v: number, map: readonly number[]): number => (v >= 0 && v < map.length ? (map[v] as number) : v)
    for (const b of loadDemo().boards) {
      const n = b.stats.length
      if (n < 3 || b.parseError !== undefined) continue
      for (const [from, to] of [[1, n - 1], [n - 1, 1], [Math.floor(n / 2), 1], [1, Math.floor(n / 2)]] as const) {
        if (from === to) continue
        const r = reorderStat(b, from, to)
        for (let i = 0; i < n; i++) {
          const j = r.report.indexMap[i] as number
          const was = b.stats[i] as Stat
          const now = r.board.stats[j] as Stat
          expect([now.x, now.y, now.dataPos]).toEqual([was.x, was.y, was.dataPos])
          expect(statTemplate(r.board, j).code).toBe(statTemplate(b, i).code)
          expect([now.follower, now.leader]).toEqual([remapLink(was.follower, r.report.indexMap), remapLink(was.leader, r.report.indexMap)])
        }
      }
    }
  })

  it('Move up then Move down restores the order', () => {
    const b = bound()
    const back = reorderStat(reorderStat(b, 4, 3).board, 3, 4).board
    expect(view(back)).toEqual(view(b))
  })
})
