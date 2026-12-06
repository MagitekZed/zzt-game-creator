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
  moveBoardToTitle,
  renameBoard,
  setStartingBoard,
  unlinkExit,
  useAsTitleScreen,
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

describe('useAsTitleScreen (board 0 menu, §13.1)', () => {
  it('moves the chosen board to 0, the old title screen to 1, and every link follows its board', () => {
    // Boards: 0 title, 1, 2, 3. Board 1 east → 3 (exit to the chosen board), board 3 west → 2, board 2 passage → 0 (title).
    let w = worldWithBoards(4)
    w = link(w, 1, EXIT_EAST, 3)
    w = link(w, 3, EXIT_WEST, 2)
    w = withPassage(w, 2, 10, 10, 0)
    w = withPassage(w, 1, 12, 12, 3)
    w = { ...w, info: { ...w.info, currentBoard: 2 } }
    const r = moveBoardToTitle(w, 3)
    const after = r.world
    expect(after.boards.map((b) => boardTitleText(b))).toEqual(['Board 3', 'Title screen', 'Board 1', 'Board 2'])
    // Exits can't lead to board 0: the exit to the chosen board becomes "no exit".
    expect(after.boards[2].info.exits[EXIT_EAST]).toBe(0)
    expect(r.plan.exitsCleared).toHaveLength(1)
    // Other exits follow their boards.
    expect(after.boards[0].info.exits[EXIT_WEST]).toBe(3)
    // A passage to the old title screen now leads to it as board 1; one to the chosen board leads to 0.
    expect(after.boards[3].stats.at(-1)?.p3).toBe(1)
    expect(after.boards[2].stats.at(-1)?.p3).toBe(0)
    // The starting board follows its board.
    expect(after.info.currentBoard).toBe(3)
    expect(r.plan.startsOnTitle).toBe(false)
  })

  it('is one undoable change with metadata, editor and a toast; it says when play would start on the title screen', () => {
    let w = worldWithBoards(3)
    w = { ...w, info: { ...w.info, currentBoard: 2 } }
    const { store, get } = setup(w, 2)
    store.getState().doc.setMeta((m) => ({ ...m, atlasPositions: { 0: { x: 0, y: 0 }, 2: { x: 5, y: 5 } }, ignoredDiagnostics: ['v|S-POS-1|warn|2|4|10,5'] }))
    const before = get().doc.world
    const out = useAsTitleScreen(get, 2)
    expect(out.ok).toBe(true)
    expect(boardTitleText(get().doc.world.boards[0])).toBe('Board 2')
    expect(get().doc.world.info.currentBoard).toBe(0)
    expect(get().doc.meta.atlasPositions).toEqual({ 0: { x: 5, y: 5 }, 1: { x: 0, y: 0 } })
    expect(get().doc.meta.ignoredDiagnostics).toEqual(['v|S-POS-1|warn|0|4|10,5'])
    expect(get().editor.boardIndex).toBe(0)
    expect(get().view.toasts.at(-1)?.message).toMatch(/'Board 2' is now the title screen .* the world now starts on the title screen/)
    get().history.undo()
    expect(get().doc.world).toBe(before)
    expect(useAsTitleScreen(get, 0).ok).toBe(false)
  })
})

describe('editor board references follow board operations (xp-6, st-3)', () => {
  it('delete below the current board: current, inspected and last board keep their boards, also through undo and redo', () => {
    const { get } = setup(worldWithBoards(5), 1)
    get().editor.switchBoard(3)
    get().editor.inspect({ boardIndex: 3, x: 10, y: 10 })
    const b3 = get().doc.world.boards[3]
    const b1 = get().doc.world.boards[1]
    expect(get().editor.lastBoardIndex).toBe(1)
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    const w = get().doc.world
    expect(w.boards[get().editor.boardIndex].title).toBe(b3.title)
    expect(get().editor.boardIndex).toBe(2)
    expect(get().editor.inspected).toEqual({ boardIndex: 2, x: 10, y: 10 })
    expect(get().editor.lastBoardIndex).toBe(1)
    expect(w.boards[1]).toBe(b1)
    get().history.undo()
    expect(get().editor.boardIndex).toBe(3)
    expect(get().doc.world.boards[3]).toBe(b3)
    expect(get().editor.inspected?.boardIndex).toBe(3)
    get().history.redo()
    expect(get().editor.boardIndex).toBe(2)
    expect(get().doc.world.boards[2].title).toBe(b3.title)
    expect(get().editor.inspected?.boardIndex).toBe(2)
  })

  it('deleting the inspected (and current) board clears the inspection and shows the board before it', () => {
    const { get } = setup(worldWithBoards(4), 1)
    get().editor.switchBoard(2)
    get().editor.inspect({ boardIndex: 2, x: 5, y: 5 })
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    expect(get().editor.boardIndex).toBe(1)
    expect(get().editor.inspected).toBeNull()
    // The last board (1) is now the current board: nothing to go back to.
    expect(get().editor.lastBoardIndex).toBeNull()
  })

  it('insert and move renumber the inspected cell and the last board', () => {
    const { get } = setup(worldWithBoards(4), 3)
    get().editor.switchBoard(2)
    get().editor.inspect({ boardIndex: 3, x: 7, y: 8, statIndex: 0 })
    const b2 = get().doc.world.boards[2]
    const b3 = get().doc.world.boards[3]
    expect(addNewBoard(get, { after: 0 }).ok).toBe(true)
    // The new board (1) is shown; the board we came from (old 2, now 3) is the last board.
    expect(get().editor.boardIndex).toBe(1)
    expect(get().doc.world.boards[get().editor.lastBoardIndex ?? -1]).toBe(b2)
    expect(get().doc.world.boards[get().editor.inspected?.boardIndex ?? -1]).toBe(b3)
    get().editor.switchBoard(4)
    expect(moveBoardTo(get, 4, 1).ok).toBe(true)
    expect(get().doc.world.boards[get().editor.boardIndex]).toBe(b3)
    expect(get().doc.world.boards[get().editor.inspected?.boardIndex ?? -1]).toBe(b3)
    get().history.undo()
    expect(get().doc.world.boards[get().editor.inspected?.boardIndex ?? -1]).toBe(b3)
    expect(get().editor.inspected?.boardIndex).toBe(4)
  })
})

describe('read-only tab (UI-SPEC §15.3 Multi-tab; r1-3, r3-7, bb-3)', () => {
  const LOCKED = 'Read-only: this world is open in another tab · choose "Edit here instead" to edit it here'

  it('every board operation is refused with the read-only explanation, never "Nothing to change."', () => {
    const { store, get } = setup(worldWithBoards(4), 1)
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly', currentKey: 'k1' } }))
    const world = get().doc.world
    const huds: string[] = []
    const unsub = store.subscribe((s, p) => {
      if (s.view.hud !== p.view.hud && s.view.hud) huds.push(s.view.hud.text)
    })
    const brd = serializeBrd(createBoard(), 'clean')
    const outcomes = [
      addNewBoard(get),
      addLinkedBoard(get, 1, EXIT_EAST),
      duplicateBoardAt(get, 1),
      deleteBoardAt(get, 2),
      clearBoardAt(get, 1),
      moveBoardTo(get, 1, 2),
      useAsTitleScreen(get, 2),
      renameBoard(get, 1, 'New name'),
      setStartingBoard(get, 2),
      makeExitsTwoWay(get, 1),
      linkBoards(get, 1, EXIT_NORTH, 2, true),
      unlinkExit(get, 1, EXIT_NORTH, false),
      importBrdBytes(get, brd, 'add'),
    ]
    unsub()
    for (const out of outcomes) expect(out).toEqual({ ok: false, error: LOCKED })
    expect(get().doc.world).toBe(world)
    expect(get().view.hud?.text).toBe(LOCKED)
    expect(huds.length).toBeGreaterThan(0)
    expect(huds.every((t) => t === LOCKED)).toBe(true)
  })
})
