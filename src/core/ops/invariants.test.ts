/**
 * checkInvariants detects each structural rule the ops keep.
 */

import { describe, expect, it } from 'vitest'
import type { Board, Stat } from '../model'
import { E } from '../elements'
import { createBoard } from '../create'
import { checkInvariants } from './invariants'
import type { InvariantRule } from './invariants'
import { boardWithStats, openBoard, stat, withStat, withTile } from './testUtils'

const rules = (b: Board): InvariantRule[] => [...new Set(checkInvariants(b).map((v) => v.rule))]

describe('checkInvariants', () => {
  it('accepts a new board and a board full of objects', () => {
    expect(checkInvariants(createBoard())).toEqual([])
    expect(checkInvariants(boardWithStats(151))).toEqual([])
  })

  it('flags each broken rule', () => {
    const b = openBoard(30, 12)
    const setStats = (stats: Stat[]): Board => ({ ...b, stats })
    const p = b.stats[0] as Stat
    expect(rules({ ...b, elements: new Uint8Array(3) })).toEqual(['tiles-size'])
    expect(rules(boardWithStats(152))).toContain('stat-count')
    expect(rules(setStats([p, stat(0, 0)]))).toContain('stat-position')
    expect(rules(withTile(b, 30, 12, E.EMPTY, 0))).toEqual(['player-tile'])
    expect(rules(setStats([p, stat(5, 5)]))).toEqual(['stat-on-statless-tile'])
    expect(rules(withTile(b, 5, 5, E.LION, 0x0c))).toEqual(['statted-tile-without-stat'])
    expect(rules(withStat(withStat(b, 5, 5, E.LION, 0x0c), 5, 5, E.LION, 0x0c))).toEqual(['stat-stack'])
    expect(rules(withStat(b, 5, 5, E.OBJECT, 0x0c, { bindIndex: 1 }))).toEqual(['bind-range'])
    expect(rules(withStat(withStat(b, 5, 5, E.OBJECT, 0x0c), 6, 5, E.OBJECT, 0x0c, { bindIndex: 1, code: 'x' }))).toEqual([
      'bound-with-code',
    ])
    expect(rules(withStat(b, 5, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: 0 }))).toEqual(['link-range'])
    expect(rules(withStat(b, 5, 5, E.CENTIPEDE_SEGMENT, 0x0c, { follower: 2 }))).toEqual(['link-range'])
    expect(rules(withStat(b, 5, 5, E.CENTIPEDE_SEGMENT, 0x0c, { leader: -2 }))).toEqual([])
    expect(rules(withStat(b, 5, 5, E.OBJECT, 0x0c, { underElement: E.BOMB }))).toEqual(['under-statted'])
  })

  it("tolerates stat 0's stale Leader/Follower (BoardCreate leaves junk; DEMO.ZZT has Follower 315)", () => {
    const b = openBoard(30, 12)
    expect(checkInvariants({ ...b, stats: [{ ...(b.stats[0] as Stat), follower: 315, leader: 7 }] })).toEqual([])
  })
})
