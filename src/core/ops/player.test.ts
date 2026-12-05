/**
 * movePlayer against EDITOR.PAS F1-Z: BoardPrepareTileForPlacement + MoveStat(0, x, y).
 */

import { describe, expect, it } from 'vitest'
import type { Board } from '../model'
import { E } from '../elements'
import { movePlayer } from './player'
import { openBoard, snapshotBoard, tileAt, withStat, withTile } from './testUtils'

describe('movePlayer (F1 Z)', () => {
  it('onto Empty: the stale colour survives as the new Under; the old cell gets the old Under', () => {
    const b = withTile(openBoard(30, 12), 5, 5, E.EMPTY, 0x0e)
    const before = snapshotBoard(b)
    const { board, report } = movePlayer(b, 5, 5)
    expect(snapshotBoard(b)).toEqual(before)
    expect(report.refused).toEqual([])
    expect(board.stats[0]).toMatchObject({ x: 5, y: 5, underElement: E.EMPTY, underColor: 0x0e })
    expect(tileAt(board, 5, 5)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(tileAt(board, 30, 12)).toEqual({ element: E.EMPTY, color: 0 })
  })

  it('onto a wall: BoardPrepareTileForPlacement makes it Empty keeping the colour, which becomes Under', () => {
    const b = withTile(openBoard(), 5, 5, E.NORMAL, 0x0e)
    expect(movePlayer(b, 5, 5).board.stats[0]).toMatchObject({ underElement: E.EMPTY, underColor: 0x0e })
  })

  it('onto Water: the water stays as Under and the player tile keeps its own colour (no merge)', () => {
    const b = withTile(openBoard(), 5, 5, E.WATER, 0xf9)
    const { board } = movePlayer(b, 5, 5)
    expect(tileAt(board, 5, 5)).toEqual({ element: E.PLAYER, color: 0x1f })
    expect(board.stats[0]).toMatchObject({ underElement: E.WATER, underColor: 0xf9 })
  })

  it('onto a stat: it is removed (RemoveStat), later stats shift, and its Under becomes the player\'s', () => {
    let b: Board = withStat(openBoard(), 5, 5, E.LION, 0x0c, { underElement: E.FAKE, underColor: 0x2a })
    b = withStat(b, 6, 5, E.OBJECT, 0x0e)
    const { board, report } = movePlayer(b, 5, 5)
    expect(report.removedStats.map((r) => [r.index, r.element])).toEqual([[1, E.LION]])
    expect(board.stats.map((s) => [s.x, s.y])).toEqual([
      [5, 5],
      [6, 5],
    ])
    expect(board.stats[0]).toMatchObject({ underElement: E.FAKE, underColor: 0x2a })
  })

  it('is refused on its own cell, outside the board, and without a player stat', () => {
    const b = openBoard(30, 12)
    expect(movePlayer(b, 30, 12).report.refused[0]?.reason).toBe('player')
    expect(movePlayer(b, 30, 12).board).toBe(b)
    expect(movePlayer(b, 0, 12).report.refused[0]?.reason).toBe('out-of-board')
    expect(movePlayer(b, 30, 26).board).toBe(b)
    const none: Board = { ...b, stats: [] }
    expect(movePlayer(none, 5, 5).report.refused[0]?.reason).toBe('no-player')
  })

  it('does not touch StartPlayerX/Y (BoardEnter rewrites them)', () => {
    const b = openBoard(30, 12)
    expect(movePlayer(b, 5, 5).board.info).toBe(b.info)
  })
})
