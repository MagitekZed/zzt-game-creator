import { describe, expect, it } from 'vitest'
import type { World } from '../../core/model'
import { E } from '../../core/elements'
import { addBoard, deleteBoard, eraseTile, moveStat, placeElement, removeStat, reorderStat, setStatCode } from '../../core/ops'
import { EXIT_EAST, EXIT_WEST } from '../../core/model'
import { setExit } from '../../core/ops'
import { storeWith, withStat, withTile, worldWithBoards } from '../testUtils'
import { deleteBoardAt, duplicateBoardAt, moveBoardTo, useAsTitleScreen } from '../../ui/boards/boardOps'
import type { AppStore } from '../store'
import { MAX_CODE_BUFFERS, programRefAt, remapBufferRef } from './code'

/** Board 1 gets objects at (10,5), (12,5), (14,5) = stats 1..3 (stat 0 is the player). */
function worldWithObjects(): World {
  let w = worldWithBoards(3)
  for (const x of [10, 12, 14]) {
    w = withTile(w, 1, x, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x, y: 5, code: `@obj${x}\r#end\r` })
  }
  w = withTile(w, 1, 20, 5, E.SCROLL, 0x0f)
  w = withStat(w, 1, { x: 20, y: 5, code: 'Hello\r' })
  return w
}

const okWorld = (r: ReturnType<typeof addBoard>): World => {
  if (!r.ok) throw new Error(r.error)
  return r.world
}

const mapBoard = (w: World, i: number, f: (b: World['boards'][number]) => World['boards'][number]): World => {
  const boards = w.boards.slice()
  boards[i] = f(boards[i])
  return { ...w, boards }
}

describe('code slice: buffers (§11.1)', () => {
  it('opens a buffer and the panel, reusing an open one', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 1 })
    expect(c().panelOpen).toBe(true)
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 1 }])
    c().openCode({ boardIndex: 1, statIndex: 2 }, { line: 3 })
    expect(c().active).toBe(1)
    expect(c().reveal).toEqual({ line: 3 })
    c().openCode({ boardIndex: 1, statIndex: 1 })
    expect(c().buffers).toHaveLength(2)
    expect(c().active).toBe(0)
    expect(c().reveal).toBeNull()
  })

  it('keeps at most 8 buffers, closing the least recently used', () => {
    let w = worldWithBoards(2)
    for (let x = 1; x <= 10; x++) {
      w = withTile(w, 1, x, 3, E.OBJECT, 0x0f)
      w = withStat(w, 1, { x, y: 3, code: '#end\r' })
    }
    const store = storeWith(w)
    const c = () => store.getState().code
    for (let i = 1; i <= MAX_CODE_BUFFERS; i++) c().openCode({ boardIndex: 1, statIndex: i })
    c().setActive(0) // stat 1 is now recently used; stat 2 is the least recently used
    c().openCode({ boardIndex: 1, statIndex: 9 })
    expect(c().buffers).toHaveLength(MAX_CODE_BUFFERS)
    expect(c().buffers.some((b) => b.statIndex === 2)).toBe(false)
    expect(c().buffers.some((b) => b.statIndex === 1)).toBe(true)
    expect(c().buffers[c().active]).toEqual({ boardIndex: 1, statIndex: 9 })
  })

  it('closing buffers activates the most recently used one and closes the panel at the end', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 1 })
    c().openCode({ boardIndex: 1, statIndex: 2 })
    c().openCode({ boardIndex: 1, statIndex: 3 })
    c().setActive(0)
    c().setActive(2)
    c().closeBuffer(2)
    expect(c().buffers[c().active]).toEqual({ boardIndex: 1, statIndex: 1 })
    c().closeBuffer(0)
    c().closeBuffer(0)
    expect(c().buffers).toEqual([])
    expect(c().panelOpen).toBe(false)
    expect(c().active).toBe(-1)
  })

  it('cycles buffers and toggles flags; maximise needs an open panel', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().toggle('maximized')
    expect(c().maximized).toBe(false)
    c().openCode({ boardIndex: 1, statIndex: 1 })
    c().openCode({ boardIndex: 1, statIndex: 2 })
    c().cycleBuffer(1)
    expect(c().active).toBe(0)
    c().cycleBuffer(-1)
    expect(c().active).toBe(1)
    c().toggle('maximized')
    expect(c().maximized).toBe(true)
    c().closePanel()
    expect(c().panelOpen).toBe(false)
    expect(c().maximized).toBe(false)
    expect(c().buffers).toHaveLength(2)
  })

  it('loadWorld closes buffers and forgets references', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 1 })
    c().showReferences({ kind: 'label', word: 'TOUCH', boardIndex: 1, scope: 'board' })
    expect(store.getState().view.layout.drawer).toMatchObject({ open: true, tab: 'references' })
    store.getState().doc.loadWorld(worldWithObjects())
    expect(c().buffers).toEqual([])
    expect(c().references).toBeNull()
    c().openCode({ boardIndex: 1, statIndex: 2 })
    expect(c().touched).toHaveLength(1)
  })
})

describe('code slice: buffers follow document changes', () => {
  it('re-maps a buffer when a lower stat is removed, and closes it when its stat is removed', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 3 })
    c().openCode({ boardIndex: 1, statIndex: 2 })
    store.getState().doc.apply('Erase', (w) => mapBoard(w, 1, (b) => removeStat(b, 1).board))
    expect(c().buffers).toEqual([
      { boardIndex: 1, statIndex: 2 },
      { boardIndex: 1, statIndex: 1 },
    ])
    store.getState().doc.apply('Erase', (w) => mapBoard(w, 1, (b) => eraseTile(b, 12, 5).board))
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 1 }])
    expect(c().active).toBe(0)
    // Undo brings the object back at its old index; the closed buffer stays closed.
    store.getState().history.undo()
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 2 }])
  })

  it('follows its stat through an Expert stat reorder, and back on undo, also when the reorder rewrote both stats (xp-23)', () => {
    let w = worldWithObjects()
    // Link stats 1 and 2 so reorderStat renumbers (and so rewrites) both of them.
    w = mapBoard(w, 1, (b) => ({ ...b, stats: b.stats.map((st, i) => (i === 1 ? { ...st, follower: 2 } : i === 2 ? { ...st, leader: 1 } : st)) }))
    const store = storeWith(w)
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 1 })
    c().openCode({ boardIndex: 1, statIndex: 3 })
    c().openCode({ boardIndex: 1, statIndex: 2 })
    store.getState().doc.apply('Move stat #2 up', (wd) => mapBoard(wd, 1, (b) => reorderStat(b, 2, 1).board))
    const board = () => store.getState().doc.world.boards[1]
    expect(board().stats[1].x).toBe(12)
    expect(board().stats[2].x).toBe(10)
    // Each buffer still shows the same object (obj10, obj14, obj12); the active one is obj12.
    expect(c().buffers.map((r) => board().stats[r.statIndex].x)).toEqual([10, 14, 12])
    expect(c().buffers[c().active]).toEqual({ boardIndex: 1, statIndex: 1 })
    store.getState().history.undo()
    expect(c().buffers).toEqual([
      { boardIndex: 1, statIndex: 1 },
      { boardIndex: 1, statIndex: 3 },
      { boardIndex: 1, statIndex: 2 },
    ])
  })

  it('keeps a buffer through code edits and moves', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 2 })
    store.getState().doc.apply('Code', (w) => mapBoard(w, 1, (b) => setStatCode(b, 2, '@x\r')))
    store.getState().doc.apply('Move', (w) => mapBoard(w, 1, (b) => moveStat(b, 2, 30, 10)))
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 2 }])
  })

  it('follows board index shifts (board deleted before it, board added)', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 1 })
    store.getState().doc.apply('Add board', (w) => okWorld(addBoard(w)), { boardIndex: 3 })
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 1 }])
    c().openCode({ boardIndex: 2, statIndex: 0 })
    store.getState().doc.apply('Delete board', (w) => okWorld(deleteBoard(w, 2)))
    // Board 2 had no program buffer (stat 0 is the player); board 1 stays.
    expect(c().buffers.some((b) => b.boardIndex === 1 && b.statIndex === 1)).toBe(true)
  })

  it('remapBufferRef: board deleted before the buffer board shifts its index', () => {
    let w = worldWithBoards(4)
    w = withTile(w, 3, 5, 5, E.OBJECT, 0x0f)
    w = withStat(w, 3, { x: 5, y: 5, code: '@a\r' })
    const next = okWorld(deleteBoard(w, 1))
    expect(remapBufferRef({ boardIndex: 3, statIndex: 1 }, w, next)).toEqual({ boardIndex: 2, statIndex: 1 })
  })

  it('remapBufferRef: replaced by another element at the same place closes the buffer', () => {
    const w = worldWithObjects()
    const placed = placeElement(w.boards[1], 10, 5, E.LION, 0x0c)
    const next = mapBoard(w, 1, () => placed.board)
    expect(remapBufferRef({ boardIndex: 1, statIndex: 1 }, w, next)).toBeNull()
  })

  it('programRefAt finds objects and scrolls only', () => {
    const w = worldWithObjects()
    expect(programRefAt(w, 1, 12, 5)).toEqual({ boardIndex: 1, statIndex: 2 })
    expect(programRefAt(w, 1, 20, 5)).toEqual({ boardIndex: 1, statIndex: 4 })
    expect(programRefAt(w, 1, 30, 12)).toBeNull() // the player
    expect(programRefAt(w, 1, 1, 1)).toBeNull()
  })

  it('follow selection retargets the active buffer to the inspected object', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().openCode({ boardIndex: 1, statIndex: 1 })
    store.getState().editor.inspect({ boardIndex: 1, x: 12, y: 5 })
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 1 }])
    c().toggle('followSelection')
    store.getState().editor.inspect({ boardIndex: 1, x: 14, y: 5 })
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 3 }])
    store.getState().editor.inspect({ boardIndex: 1, x: 1, y: 1 })
    expect(c().buffers).toEqual([{ boardIndex: 1, statIndex: 3 }])
  })

  it('reference scope can switch between board and world', () => {
    const store = storeWith(worldWithObjects())
    const c = () => store.getState().code
    c().showReferences({ kind: 'name', word: 'OBJ10', boardIndex: 1, scope: 'board' }, { ref: { boardIndex: 1, statIndex: 1 }, at: { line: 1 } })
    c().setReferenceScope('world')
    expect(c().references?.scope).toBe('world')
    expect(c().referencesBack?.ref).toEqual({ boardIndex: 1, statIndex: 1 })
  })
})

describe('code slice: buffers follow board renumbering (r3-1, bb-1)', () => {
  /** `n` boards, each with one object at (10,10) named @<name> (stat 1); board 1's east exit leads to 2 and back. */
  function namedWorld(names: readonly string[]): World {
    let w = worldWithBoards(names.length)
    names.forEach((name, b) => {
      w = withTile(w, b, 10, 10, E.OBJECT, 0x0f)
      w = withStat(w, b, { x: 10, y: 10, code: `@${name}\r` })
    })
    const r = setExit(w, 1, EXIT_EAST, 2, { reciprocal: true })
    if (!r.ok) throw new Error(r.error)
    expect(r.world.boards[2].info.exits[EXIT_WEST]).toBe(1)
    return r.world
  }
  /** The program text each open buffer shows. */
  const shown = (store: AppStore): string[] => {
    const s = store.getState()
    return s.code.buffers.map((r) => s.doc.world.boards[r.boardIndex]?.stats[r.statIndex]?.code ?? '?')
  }

  it("follows its program through 'Use another board as title screen', undo and redo", () => {
    const store = storeWith(namedWorld(['TitleObj', 'Board1Obj', 'Board2Obj']))
    const get = store.getState
    get().code.openCode({ boardIndex: 1, statIndex: 1 })
    expect(shown(store)).toEqual(['@Board1Obj\r'])
    expect(useAsTitleScreen(get, 2).ok).toBe(true)
    // Board 2 is now the title screen, the old title is board 1, board 1 is board 2.
    expect(get().code.buffers).toEqual([{ boardIndex: 2, statIndex: 1 }])
    expect(shown(store)).toEqual(['@Board1Obj\r'])
    get().history.undo()
    expect(get().code.buffers).toEqual([{ boardIndex: 1, statIndex: 1 }])
    expect(shown(store)).toEqual(['@Board1Obj\r'])
    get().history.redo()
    expect(get().code.buffers).toEqual([{ boardIndex: 2, statIndex: 1 }])
    expect(shown(store)).toEqual(['@Board1Obj\r'])
    expect(get().code.panelOpen).toBe(true)
  })

  it('follows its program through a Boards-tab move (exits rewritten) and its undo; other buffers too', () => {
    const store = storeWith(namedWorld(['T', 'B1', 'B2', 'B3']))
    const get = store.getState
    get().code.openCode({ boardIndex: 3, statIndex: 1 })
    get().code.openCode({ boardIndex: 1, statIndex: 1 })
    expect(moveBoardTo(get, 1, 3).ok).toBe(true)
    expect(shown(store)).toEqual(['@B3\r', '@B1\r'])
    expect(get().code.buffers).toEqual([
      { boardIndex: 2, statIndex: 1 },
      { boardIndex: 3, statIndex: 1 },
    ])
    expect(get().code.buffers[get().code.active]).toEqual({ boardIndex: 3, statIndex: 1 })
    get().history.undo()
    expect(get().code.buffers).toEqual([
      { boardIndex: 3, statIndex: 1 },
      { boardIndex: 1, statIndex: 1 },
    ])
    expect(get().code.panelOpen).toBe(true)
  })

  it('a buffer on a duplicated board stays on the copy when the title screen changes (stats shared with the original)', () => {
    const store = storeWith(namedWorld(['T', 'B1', 'B2', 'B3']))
    const get = store.getState
    expect(duplicateBoardAt(get, 1).ok).toBe(true) // board 2 = copy of 1; old 2, 3 are now 3, 4
    get().code.openCode({ boardIndex: 2, statIndex: 1 })
    const copy = get().doc.world.boards[2]
    expect(useAsTitleScreen(get, 4).ok).toBe(true)
    expect(get().code.buffers).toEqual([{ boardIndex: 3, statIndex: 1 }])
    // The buffer is on the copy, not on the original (now board 2), even though both hold the same stat objects.
    const now = get().doc.world.boards
    expect(now[3].title).toBe(copy.title)
    expect(now[2].title).not.toBe(copy.title)
  })

  it('closes the buffer of a deleted board and keeps the others on their boards', () => {
    const store = storeWith(namedWorld(['T', 'B1', 'B2', 'B3']))
    const get = store.getState
    get().code.openCode({ boardIndex: 2, statIndex: 1 })
    get().code.openCode({ boardIndex: 3, statIndex: 1 })
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    expect(get().code.buffers).toEqual([{ boardIndex: 2, statIndex: 1 }])
    expect(shown(store)).toEqual(['@B3\r'])
  })

  it('the References query and its Back location follow a renumbered board', () => {
    const store = storeWith(namedWorld(['T', 'B1', 'B2', 'B3']))
    const get = store.getState
    get().code.showReferences({ kind: 'name', word: 'B1', boardIndex: 1, scope: 'board' }, { ref: { boardIndex: 1, statIndex: 1 }, at: { line: 1 } })
    expect(moveBoardTo(get, 1, 3).ok).toBe(true)
    expect(get().code.references?.boardIndex).toBe(3)
    expect(get().code.referencesBack?.ref).toEqual({ boardIndex: 3, statIndex: 1 })
  })
})
