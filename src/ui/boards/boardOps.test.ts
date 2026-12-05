import { describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, MAX_BOARDS, tileIndex } from '../../core/model'
import type { World } from '../../core/model'
import { E } from '../../core/elements'
import { createBoard } from '../../core/create'
import { setExit } from '../../core/ops'
import { serializeBrd } from '../../core/format'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import type { AppStore } from '../../state/store'
import {
  addLinkedBoard,
  addNewBoard,
  clearBoardAt,
  deleteBoardAt,
  doorwayCells,
  duplicateBoardAt,
  exportBrdBytes,
  firstFreeSide,
  importBrdBytes,
  linkBoards,
  makeExitsTwoWay,
  makeNewBoard,
  moveBoardTo,
  renameBoard,
  setStartingBoard,
  unlinkExit,
} from './boardOps'
import { boardTitleText } from './names'

function link(w: World, from: number, dir: number, to: number, reciprocal = false): World {
  const r = setExit(w, from, dir, to, { reciprocal })
  if (!r.ok) throw new Error(r.error)
  return r.world
}

/** A passage on `board` at (x, y) leading to `dest`. */
function withPassage(w: World, board: number, x: number, y: number, dest: number): World {
  return withStat(withTile(w, board, x, y, E.PASSAGE, 0x1f), board, { x, y, p3: dest, cycle: 0 })
}

function setup(world: World, current = 0): { store: AppStore; get: AppStore['getState'] } {
  const store = storeWith(world)
  if (current !== 0) store.getState().editor.switchBoard(current)
  return { store, get: store.getState }
}

describe('addNewBoard', () => {
  it('inserts a ZZT default board after the current one, titled Untitled N, shows it and is undoable', () => {
    const { get } = setup(worldWithBoards(3), 1)
    const out = addNewBoard(get)
    expect(out).toEqual({ ok: true, value: 2 })
    const w = get().doc.world
    expect(w.boards).toHaveLength(4)
    expect(boardTitleText(w.boards[2])).toBe('Untitled 1')
    expect(w.boards[2].elements[tileIndex(1, 1)]).toBe(E.NORMAL)
    expect(get().editor.boardIndex).toBe(2)
    get().history.undo()
    expect(get().doc.world.boards).toHaveLength(3)
    expect(get().editor.boardIndex).toBe(1)
  })

  it('renumbers references and board-indexed metadata', () => {
    let w = worldWithBoards(3)
    w = link(w, 1, EXIT_EAST, 2, true)
    w = withPassage(w, 1, 10, 10, 2)
    const { get } = setup(w, 1)
    get().doc.setMeta((m) => ({ ...m, atlasPositions: { 2: { x: 5, y: 6 } }, cursorByBoard: { 2: { x: 3, y: 3 } } }))
    addNewBoard(get)
    const after = get().doc.world
    expect(after.boards[1].info.exits[EXIT_EAST]).toBe(3)
    expect(after.boards[3].info.exits[EXIT_WEST]).toBe(1)
    expect(after.boards[1].stats.at(-1)?.p3).toBe(3)
    expect(get().doc.meta.atlasPositions).toEqual({ 3: { x: 5, y: 6 } })
    expect(get().doc.meta.cursorByBoard[3]).toEqual({ x: 3, y: 3 })
  })

  it('makes an empty board without walls', () => {
    const b = makeNewBoard('Open field', 'empty')
    expect(b.elements[tileIndex(1, 1)]).toBe(E.EMPTY)
    expect(b.colors[tileIndex(1, 1)]).toBe(0)
    expect(b.elements[tileIndex(30, 12)]).toBe(E.PLAYER)
  })

  it(`refuses at ${MAX_BOARDS} boards`, () => {
    const { get } = setup(worldWithBoards(MAX_BOARDS))
    const out = addNewBoard(get)
    expect(out.ok).toBe(false)
    expect(get().doc.world.boards).toHaveLength(MAX_BOARDS)
    expect(get().view.hud?.kind).toBe('refusal')
  })
})

describe('addLinkedBoard', () => {
  it('links both ways and opens doorways on both edges', () => {
    const { get } = setup(worldWithBoards(2), 1)
    const out = addLinkedBoard(get, 1, EXIT_EAST, { doorway: true })
    expect(out).toEqual({ ok: true, value: 2 })
    const w = get().doc.world
    expect(w.boards[1].info.exits[EXIT_EAST]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_WEST]).toBe(1)
    for (const [x, y] of doorwayCells(EXIT_EAST)) expect(w.boards[1].elements[tileIndex(x, y)]).toBe(E.EMPTY)
    for (const [x, y] of doorwayCells(EXIT_WEST)) expect(w.boards[2].elements[tileIndex(x, y)]).toBe(E.EMPTY)
    expect(w.boards[1].elements[tileIndex(60, 11)]).toBe(E.NORMAL)
    expect(get().editor.boardIndex).toBe(2)
    // One undo step removes everything.
    get().history.undo()
    expect(get().doc.world.boards).toHaveLength(2)
    expect(get().doc.world.boards[1].info.exits[EXIT_EAST]).toBe(0)
  })

  it('keeps the walls without a doorway and stores a map position', () => {
    const { get } = setup(worldWithBoards(2), 1)
    addLinkedBoard(get, 1, EXIT_NORTH, { doorway: false, position: { x: 100, y: 40 } })
    const w = get().doc.world
    expect(w.boards[1].info.exits[EXIT_NORTH]).toBe(2)
    expect(w.boards[2].info.exits[EXIT_SOUTH]).toBe(1)
    expect(w.boards[1].elements[tileIndex(30, 1)]).toBe(E.NORMAL)
    expect(get().doc.meta.atlasPositions[2]).toEqual({ x: 100, y: 40 })
  })

  it('refuses an occupied side and the title screen', () => {
    let w = worldWithBoards(3)
    w = link(w, 1, EXIT_EAST, 2)
    const { get } = setup(w, 1)
    expect(addLinkedBoard(get, 1, EXIT_EAST).ok).toBe(false)
    expect(addLinkedBoard(get, 0, EXIT_EAST).ok).toBe(false)
    expect(get().doc.world.boards).toHaveLength(3)
    expect(firstFreeSide(get().doc.world.boards[1])).toBe(EXIT_SOUTH)
  })
})

describe('duplicate, delete, clear, move', () => {
  it('duplicates after the source with exits cleared and offers to keep them', () => {
    let w = worldWithBoards(3)
    w = link(w, 1, EXIT_EAST, 2, true)
    const { get } = setup(w, 1)
    const out = duplicateBoardAt(get, 1)
    expect(out).toEqual({ ok: true, value: 2 })
    const after = get().doc.world
    expect(after.boards).toHaveLength(4)
    expect(after.boards[2].info.exits).toEqual([0, 0, 0, 0])
    expect(boardTitleText(after.boards[2])).toBe('Board 1 (copy)')
    // The original's east exit now points at the renumbered board 3.
    expect(after.boards[1].info.exits[EXIT_EAST]).toBe(3)
    const toast = get().view.toasts.at(-1)
    expect(toast?.message).toMatch(/Exits on the copy were cleared/)
    toast?.actions?.[0].run?.()
    expect(get().doc.world.boards[2].info.exits[EXIT_EAST]).toBe(2)
  })

  it('deletes a board, clears exits to it, redirects passages and shows the previous board', () => {
    let w = worldWithBoards(4)
    w = link(w, 1, EXIT_EAST, 2, true)
    w = link(w, 3, EXIT_WEST, 2)
    w = withPassage(w, 3, 5, 5, 2)
    w = { ...w, info: { ...w.info, currentBoard: 2 } }
    const { get } = setup(w, 2)
    const out = deleteBoardAt(get, 2, 1)
    expect(out.ok).toBe(true)
    const after = get().doc.world
    expect(after.boards).toHaveLength(3)
    expect(after.boards[1].info.exits[EXIT_EAST]).toBe(0)
    expect(after.boards[2].info.exits[EXIT_WEST]).toBe(0)
    expect(after.boards[2].stats.at(-1)?.p3).toBe(1)
    expect(after.info.currentBoard).toBe(0)
    expect(get().editor.boardIndex).toBe(1)
    expect(get().view.toasts.at(-1)?.message).toMatch(/Deleted board 2/)
    get().history.undo()
    expect(get().doc.world.boards).toHaveLength(4)
  })

  it('keeps showing the same board when an earlier board is deleted', () => {
    const { get } = setup(worldWithBoards(4), 3)
    deleteBoardAt(get, 1)
    expect(get().editor.boardIndex).toBe(2)
    expect(boardTitleText(get().doc.world.boards[2])).toBe('Board 3')
  })

  it('never deletes the title screen', () => {
    const { get } = setup(worldWithBoards(2))
    expect(deleteBoardAt(get, 0).ok).toBe(false)
  })

  it('clears a board keeping its title and settings unless asked', () => {
    let w = worldWithBoards(2)
    w = withPassage(w, 1, 5, 5, 0)
    w = { ...w, boards: [w.boards[0], { ...w.boards[1], info: { ...w.boards[1].info, isDark: 1 } }] }
    const { get } = setup(w, 1)
    clearBoardAt(get, 1)
    let b = get().doc.world.boards[1]
    expect(b.stats).toHaveLength(1)
    expect(b.info.isDark).toBe(1)
    expect(boardTitleText(b)).toBe('Board 1')
    clearBoardAt(get, 1, true)
    b = get().doc.world.boards[1]
    expect(b.info.isDark).toBe(0)
    expect(boardTitleText(b)).toBe('')
  })

  it('moves a board and renumbers links, metadata and the shown board', () => {
    let w = worldWithBoards(4)
    w = link(w, 1, EXIT_EAST, 3, true)
    const { get } = setup(w, 3)
    get().doc.setMeta((m) => ({ ...m, atlasPositions: { 3: { x: 1, y: 2 } } }))
    const out = moveBoardTo(get, 3, 1)
    expect(out.ok).toBe(true)
    const after = get().doc.world
    expect(boardTitleText(after.boards[1])).toBe('Board 3')
    expect(after.boards[2].info.exits[EXIT_EAST]).toBe(1)
    expect(after.boards[1].info.exits[EXIT_WEST]).toBe(2)
    expect(get().doc.meta.atlasPositions).toEqual({ 1: { x: 1, y: 2 } })
    expect(get().editor.boardIndex).toBe(1)
    expect(get().view.toasts.at(-1)?.message).toMatch(/Moved 'Board 3' to 1 · updated 2 exits/)
    expect(moveBoardTo(get, 1, 0).ok).toBe(false)
  })

  it('renames and sets the starting board', () => {
    const { get } = setup(worldWithBoards(3))
    renameBoard(get, 2, 'Crystal cave')
    expect(boardTitleText(get().doc.world.boards[2])).toBe('Crystal cave')
    setStartingBoard(get, 2)
    expect(get().doc.world.info.currentBoard).toBe(2)
  })
})

describe('exits', () => {
  it('makes one-way exits two-way and reports conflicts', () => {
    let w = worldWithBoards(4)
    w = link(w, 1, EXIT_EAST, 2)
    w = link(w, 1, EXIT_SOUTH, 3)
    w = link(w, 3, EXIT_NORTH, 2)
    const { get } = setup(w, 1)
    const out = makeExitsTwoWay(get, 1)
    expect(out.ok && out.value.made).toBe(1)
    expect(out.ok && out.value.conflicts).toEqual([{ dir: EXIT_SOUTH, target: 3, leadsTo: 2 }])
    expect(get().doc.world.boards[2].info.exits[EXIT_WEST]).toBe(1)
    expect(get().doc.world.boards[3].info.exits[EXIT_NORTH]).toBe(2)
    expect(get().view.hud?.text).toMatch(/Made 1 exit two-way/)
  })

  it('links and unlinks boards', () => {
    const { get } = setup(worldWithBoards(3), 1)
    expect(linkBoards(get, 1, EXIT_SOUTH, 2, true).ok).toBe(true)
    expect(get().doc.world.boards[2].info.exits[EXIT_NORTH]).toBe(1)
    expect(linkBoards(get, 1, EXIT_SOUTH, 0, true).ok).toBe(false)
    unlinkExit(get, 1, EXIT_SOUTH, true)
    expect(get().doc.world.boards[1].info.exits[EXIT_SOUTH]).toBe(0)
    expect(get().doc.world.boards[2].info.exits[EXIT_NORTH]).toBe(0)
  })
})

describe('.BRD transfer', () => {
  it('round-trips a board through export and import (add / replace)', () => {
    let w = worldWithBoards(3)
    w = link(w, 1, EXIT_EAST, 2, true)
    w = withPassage(w, 1, 4, 4, 9)
    const { get } = setup(w, 1)
    const bytes = exportBrdBytes(get().doc.world, 1, 'clean')
    expect(bytes).toEqual(serializeBrd(get().doc.world.boards[1], 'clean'))
    const added = importBrdBytes(get, bytes, 'add')
    expect(added.ok && added.value).toMatchObject({ index: 3, title: 'Board 1', passagesOutOfRange: 1, exitsCleared: true })
    expect(get().doc.world.boards[3].info.exits).toEqual([0, 0, 0, 0])
    expect(get().editor.boardIndex).toBe(3)
    expect(get().view.toasts.at(-1)?.message).toMatch(/1 passage points to boards that don't exist here/)
    const replaced = importBrdBytes(get, serializeBrd(createBoard('Lake'), 'clean'), 'replace', 2)
    expect(replaced.ok).toBe(true)
    expect(boardTitleText(get().doc.world.boards[2])).toBe('Lake')
    expect(get().doc.world.boards).toHaveLength(4)
  })

  it('reports unreadable files without changing the world', () => {
    const { get } = setup(worldWithBoards(2))
    const out = importBrdBytes(get, new Uint8Array([1]), 'add')
    expect(out.ok).toBe(false)
    expect(get().doc.world.boards).toHaveLength(2)
  })
})
