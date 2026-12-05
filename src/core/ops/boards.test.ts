/**
 * Board add / duplicate / delete / move / import and exits: every board
 * reference (exits, passage P3, starting board) follows its board
 * (04 §7, B-INFO-4, P-PASS, P-EXIT; EDITOR.PAS EditorAppendBoard, EditorTransferBoard).
 */

import { describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, MAX_BOARDS } from '../model'
import type { Board, Stat, World } from '../model'
import { E } from '../elements'
import { createBoard, createWorld } from '../create'
import {
  addBoard,
  deleteBoard,
  duplicateBoard,
  findBoardReferences,
  importBoard,
  makeReciprocalExit,
  moveBoard,
  passageStats,
  setExit,
  swapTitleBoard,
} from './boards'
import { placeElement } from './tiles'
import { updateStat } from './stats'
import { withStat } from './testUtils'

function withPassage(board: Board, x: number, y: number, dest: number): Board {
  const placed = placeElement(board, x, y, E.PASSAGE, 0x0e).board
  return updateStat(placed, placed.stats.length - 1, { p3: dest })
}

function withExits(board: Board, exits: number[]): Board {
  return { ...board, info: { ...board.info, exits } }
}

/**
 * Board 0: title, passage -> 2.  Board 1 "A": east -> 2, passage -> 3.
 * Board 2 "B": west -> 1, south -> 3, passage -> 0.  Board 3 "C": north -> 2, east -> 9 (dangling), passage -> 1.
 * Starting board 2.
 */
function world(): World {
  const w = createWorld()
  const b0 = withPassage(w.boards[0] as Board, 5, 5, 2)
  const b1 = withExits(withPassage(createBoard('A'), 5, 5, 3), [0, 0, 0, 2])
  const b2 = withExits(withPassage(createBoard('B'), 6, 6, 0), [0, 3, 1, 0])
  const b3 = withExits(withPassage(createBoard('C'), 7, 7, 1), [2, 0, 0, 9])
  return { ...w, info: { ...w.info, currentBoard: 2 }, boards: [b0, b1, b2, b3] }
}

const titles = (w: World): string[] => w.boards.map((b) => b.title)
const exits = (w: World): number[][] => w.boards.map((b) => b.info.exits)
const passages = (w: World): number[][] => w.boards.map((b) => passageStats(b).map((i) => (b.stats[i] as Stat).p3))

function ok<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error(`expected ok: ${JSON.stringify(r)}`)
  return r as Extract<T, { ok: true }>
}

describe('addBoard', () => {
  it('appends a BoardCreate board by default without renumbering in-range links', () => {
    const r = ok(addBoard(world()))
    expect(r.index).toBe(4)
    expect(r.world.boards[4]?.title).toBe('')
    expect(r.world.boards[4]?.stats).toHaveLength(1)
    // The dangling east exit 9 (>= 4) stays out of range: 10.
    expect(exits(r.world)[3]).toEqual([2, 0, 0, 10])
    expect(passages(r.world)).toEqual([[2], [3], [0], [1], []])
  })

  it('inserting renumbers every reference at or after the insertion point', () => {
    const before = world()
    const r = ok(addBoard(before, createBoard('New'), 2))
    expect(titles(r.world)).toEqual(['Title screen', 'A', 'New', 'B', 'C'])
    expect(exits(r.world)).toEqual([
      [0, 0, 0, 0],
      [0, 0, 0, 3],
      [0, 0, 0, 0],
      [0, 4, 1, 0],
      [3, 0, 0, 10],
    ])
    expect(passages(r.world)).toEqual([[3], [4], [], [0], [1]])
    expect(r.world.info.currentBoard).toBe(3)
    expect(r.report.changed.length).toBe(7)
    expect(before.info.currentBoard).toBe(2)
    expect(exits(before)[1]).toEqual([0, 0, 0, 2])
  })

  it('refuses a 102nd board and an insertion before the title screen', () => {
    const full: World = { ...world(), boards: Array.from({ length: MAX_BOARDS }, () => createBoard()) }
    expect(addBoard(full).ok).toBe(false)
    expect(() => addBoard(world(), createBoard(), 0)).toThrow(RangeError)
  })
})

describe('duplicateBoard', () => {
  it('inserts the copy after the source with exits cleared and passages kept (UI-SPEC §13.2)', () => {
    const r = ok(duplicateBoard(world(), 1))
    expect(r.index).toBe(2)
    expect(titles(r.world)).toEqual(['Title screen', 'A', 'A', 'B', 'C'])
    expect(exits(r.world)[2]).toEqual([0, 0, 0, 0])
    expect(passages(r.world)[2]).toEqual([4])
    expect(exits(ok(duplicateBoard(world(), 1, { keepExits: true })).world)[2]).toEqual([0, 0, 0, 3])
  })
})

describe('deleteBoard', () => {
  it('clears references to the deleted board, renumbers later ones and lists what was cleared', () => {
    const r = ok(deleteBoard(world(), 2))
    expect(titles(r.world)).toEqual(['Title screen', 'A', 'C'])
    expect(exits(r.world)).toEqual([
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 8],
    ])
    expect(passages(r.world)).toEqual([[0], [2], [1]])
    expect(r.world.info.currentBoard).toBe(0)
    expect(r.report.cleared.map((c) => [c.kind, c.board, c.dir ?? null])).toEqual([
      ['passage', 0, null],
      ['exit', 1, EXIT_EAST],
      ['exit', 2, EXIT_NORTH],
      ['startBoard', -1, null],
    ])
  })

  it('can redirect passages to another board and never deletes the title screen', () => {
    const r = ok(deleteBoard(world(), 2, { redirectPassagesTo: 3 }))
    expect(passages(r.world)[0]).toEqual([2])
    expect(deleteBoard(world(), 0).ok).toBe(false)
    expect(() => deleteBoard(world(), 2, { redirectPassagesTo: 2 })).toThrow(RangeError)
  })

  it('reports references inside read-only boards instead of editing them', () => {
    const w = world()
    const opaque: Board = { ...(w.boards[3] as Board), parseError: 'truncated' }
    const r = ok(deleteBoard({ ...w, boards: [w.boards[0] as Board, w.boards[1] as Board, w.boards[2] as Board, opaque] }, 2))
    expect(r.world.boards[2]).toBe(opaque)
    // C's north exit (2 -> 0) and east exit (9 -> 8) would change; its passage to 1 would not.
    expect(r.report.unfixable.map((u) => [u.kind, u.from, u.to])).toEqual([
      ['exit', 2, 2],
      ['exit', 9, 9],
    ])
  })
})

describe('moveBoard', () => {
  it('reorders and renumbers every reference to follow its board', () => {
    const r = ok(moveBoard(world(), 1, 3))
    expect(titles(r.world)).toEqual(['Title screen', 'B', 'C', 'A'])
    expect(exits(r.world)).toEqual([
      [0, 0, 0, 0],
      [0, 2, 3, 0],
      [1, 0, 0, 9],
      [0, 0, 0, 1],
    ])
    expect(passages(r.world)).toEqual([[1], [0], [3], [2]])
    expect(r.world.info.currentBoard).toBe(1)
  })

  it('keeps the title screen first; moving onto itself is a no-op', () => {
    expect(moveBoard(world(), 0, 2).ok).toBe(false)
    expect(moveBoard(world(), 2, 0).ok).toBe(false)
    const w = world()
    expect(ok(moveBoard(w, 2, 2)).world).toBe(w)
  })
})

describe('swapTitleBoard (Use another board as title screen…)', () => {
  it('swaps board 0 with board n; passages and the starting board follow their boards', () => {
    const r = ok(swapTitleBoard(world(), 2))
    expect(r.index).toBe(0)
    expect(titles(r.world)).toEqual(['B', 'A', 'Title screen', 'C'])
    // B's passage to the old title (0) now leads to the old title at 2; the old title's passage to B (2) leads to 0.
    expect(passages(r.world)).toEqual([[2], [3], [0], [1]])
    expect(r.world.info.currentBoard).toBe(0)
  })

  it('clears exits that led to the new title screen (exit 0 means "no exit") and reports them', () => {
    const r = ok(swapTitleBoard(world(), 2))
    expect(exits(r.world)).toEqual([
      [0, 3, 1, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 9],
    ])
    expect(r.report.cleared.map((c) => [c.kind, c.board, c.dir, c.from, c.to])).toEqual([
      ['exit', 1, EXIT_EAST, 2, 0],
      ['exit', 3, EXIT_NORTH, 2, 0],
    ])
    expect(r.report.changed.map((c) => [c.kind, c.from, c.to])).toEqual([
      ['passage', 0, 2],
      ['exit', 2, 0],
      ['passage', 2, 0],
      ['exit', 2, 0],
      ['startBoard', 2, 0],
    ])
    expect(r.report.unfixable).toEqual([])
  })

  it('an exit of the old title screen that led to the new one is cleared; exits to other boards stay', () => {
    const w = world()
    const titled = { ...w, boards: [withExits(w.boards[0] as Board, [3, 1, 0, 0]), ...w.boards.slice(1)] }
    const r = ok(swapTitleBoard(titled, 1))
    expect(titles(r.world)).toEqual(['A', 'Title screen', 'B', 'C'])
    expect(exits(r.world)[1]).toEqual([3, 0, 0, 0])
    expect(exits(r.world)[0]).toEqual([0, 0, 0, 2])
  })

  it('swapping is its own inverse apart from cleared exits, and board 0 is a no-op', () => {
    const w = world()
    expect(ok(swapTitleBoard(w, 0)).world).toBe(w)
    const back = ok(swapTitleBoard(ok(swapTitleBoard(w, 3)).world, 3)).world
    expect(titles(back)).toEqual(titles(w))
    expect(passages(back)).toEqual(passages(w))
    expect(back.info.currentBoard).toBe(w.info.currentBoard)
    expect(() => swapTitleBoard(w, 4)).toThrow(RangeError)
  })

  it('reports references inside read-only boards instead of editing them', () => {
    const w = world()
    const opaque: Board = { ...(w.boards[1] as Board), parseError: 'truncated' }
    const r = ok(swapTitleBoard({ ...w, boards: [w.boards[0] as Board, opaque, w.boards[2] as Board, w.boards[3] as Board] }, 2))
    expect(r.world.boards[1]).toBe(opaque)
    expect(r.report.unfixable.map((u) => [u.kind, u.board, u.from, u.to])).toEqual([['exit', 1, 2, 2]])
  })
})

describe('exits', () => {
  it('setExit sets one exit, or both directions with reciprocal', () => {
    const r = ok(setExit(world(), 1, EXIT_SOUTH, 3, { reciprocal: true }))
    expect(r.previous).toBe(0)
    expect(r.previousReverse).toBe(2)
    expect(exits(r.world)[1]).toEqual([0, 3, 0, 2])
    expect(exits(r.world)[3]).toEqual([1, 0, 0, 9])
    expect(setExit(world(), 0, EXIT_WEST, 1, { reciprocal: true }).ok).toBe(false)
    expect(() => setExit(world(), 1, 4, 1)).toThrow(RangeError)
    expect(() => setExit(world(), 1, EXIT_EAST, 4)).toThrow(RangeError)
  })

  it('makeReciprocalExit links the destination back', () => {
    const oneWay = ok(setExit(world(), 1, EXIT_NORTH, 3)).world
    const r = ok(makeReciprocalExit(oneWay, 1, EXIT_NORTH))
    expect(exits(r.world)[3]).toEqual([2, 1, 0, 9])
    expect(makeReciprocalExit(world(), 1, EXIT_NORTH).ok).toBe(false)
    expect(makeReciprocalExit(world(), 3, EXIT_EAST).ok).toBe(false)
  })
})

describe('importBoard (EditorTransferBoard import)', () => {
  it('replaces a board, clears its exits, keeps passages and reports dangling ones', () => {
    const brd = withExits(withPassage(withPassage(createBoard('Imported'), 2, 2, 3), 3, 3, 40), [1, 2, 3, 4])
    const r = ok(importBoard(world(), 2, brd))
    expect(r.world.boards[2]?.title).toBe('Imported')
    expect(exits(r.world)[2]).toEqual([0, 0, 0, 0])
    expect(passages(r.world)[2]).toEqual([3, 40])
    expect(r.report.exitsCleared).toEqual([1, 2, 3, 4])
    expect(r.report.passagesOutOfRange).toEqual([{ stat: 2, x: 3, y: 3, p3: 40 }])
    expect(exits(r.world)[1]).toEqual([0, 0, 0, 2])
  })

  it('appends when the index is the board count', () => {
    const r = ok(importBoard(world(), 4, createBoard('New')))
    expect(titles(r.world)).toEqual(['Title screen', 'A', 'B', 'C', 'New'])
  })
})

describe('references', () => {
  it('findBoardReferences lists every exit, passage and the starting board pointing at a board', () => {
    expect(findBoardReferences(world(), 2).map((r) => [r.kind, r.board])).toEqual([
      ['passage', 0],
      ['exit', 1],
      ['exit', 3],
      ['startBoard', -1],
    ])
  })

  it('passageStats includes a passage stat under the player', () => {
    let b = createBoard()
    b = withStat(b, 30, 12, E.PLAYER, 0x1f, { p3: 4 })
    b = { ...b, stats: [{ ...(b.stats[0] as Stat), underElement: E.PASSAGE, underColor: 0x1f }, ...b.stats.slice(1)] }
    expect(passageStats(b)).toEqual([1])
  })
})
