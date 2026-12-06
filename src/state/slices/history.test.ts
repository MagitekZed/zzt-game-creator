import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { createBoard } from '../../core/create'
import { storeWith, tileAt, withStat, withTile, worldWithBoards } from '../testUtils'
import { EMPTY_HISTORY, MAX_HISTORY, canRedo, canUndo, diffRect, historyTimeline, nextBoardRevs, recordChange, restoreMeta } from './history'
import type { HistoryEntry } from './history'
import { installEditorServices, rectSelection } from './editor'
import type { EditorMeta, Float } from '../types'
import { createDefaultMeta } from './doc'
import { EXIT_EAST } from '../../core/model'
import { addLinkedBoard, addNewBoard, deleteBoardAt, duplicateBoardAt, moveBoardTo } from '../../ui/boards/boardOps'
import { boardTitleText } from '../../ui/boards/names'
import type { AppStore } from '../store'

beforeEach(() => {
  vi.useFakeTimers({ now: 5_000_000 })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('undo / redo', () => {
  it('undo restores the previous world and redo re-applies it', () => {
    const store = storeWith()
    const w0 = store.getState().doc.world
    store.getState().doc.apply('Paint', (w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))
    const w1 = store.getState().doc.world
    expect(canUndo(store.getState())).toBe(true)
    expect(store.getState().history.undo()).toBe(true)
    expect(store.getState().doc.world).toBe(w0)
    expect(canRedo(store.getState())).toBe(true)
    expect(store.getState().history.redo()).toBe(true)
    expect(store.getState().doc.world).toBe(w1)
    expect(store.getState().history.redo()).toBe(false)
  })

  it('returns false with nothing to undo', () => {
    const store = storeWith()
    expect(store.getState().history.undo()).toBe(false)
    expect(canUndo(store.getState())).toBe(false)
  })

  it('undo on another board switches to it, restores cursor + selection, flashes the bounds and says what happened', () => {
    const store = storeWith(worldWithBoards(3))
    store.getState().editor.switchBoard(1)
    store.getState().editor.setCursor(10, 7)
    const sel = rectSelection({ x: 10, y: 7 }, { x: 12, y: 8 })
    store.getState().editor.setSelection(sel)
    store.getState().doc.apply('Paint 14 tiles', (w) => withTile(withTile(w, 1, 10, 7, E.SOLID, 0x0e), 1, 12, 8, E.SOLID, 0x0e))
    // Navigate away.
    store.getState().editor.switchBoard(2)
    store.getState().editor.setCursor(40, 20)
    expect(store.getState().editor.selection).toBeNull()

    store.getState().history.undo()
    const s = store.getState()
    expect(s.editor.boardIndex).toBe(1)
    expect(s.editor.cursor).toEqual({ x: 10, y: 7 })
    expect(s.editor.selection).toBe(sel)
    expect(s.view.flash).toMatchObject({ boardIndex: 1, rect: { x: 10, y: 7, w: 3, h: 2 }, kind: 'undo' })
    expect(s.view.hud?.text).toBe('Undid: Paint 14 tiles')
    expect(tileAt(s.doc.world, 1, 10, 7).element).toBe(E.EMPTY)
  })

  it('redo navigates to the view the user had when undoing', () => {
    const store = storeWith(worldWithBoards(3))
    store.getState().editor.switchBoard(1)
    store.getState().doc.apply('Paint', (w) => withTile(w, 1, 3, 3, E.SOLID, 0x0e))
    store.getState().editor.setCursor(20, 20)
    store.getState().history.undo()
    store.getState().editor.switchBoard(0)
    store.getState().history.redo()
    const s = store.getState()
    expect(s.editor.boardIndex).toBe(1)
    expect(s.editor.cursor).toEqual({ x: 20, y: 20 })
    expect(s.view.hud?.text).toBe('Redid: Paint')
    expect(s.view.flash?.kind).toBe('redo')
  })

  it('keeps the editor board index valid when undo removes a board', () => {
    const store = storeWith(worldWithBoards(2))
    store.getState().doc.apply('Add board', (w) => ({ ...w, boards: [...w.boards, createBoard('New')] }), { boardIndex: 2 })
    store.getState().editor.switchBoard(2)
    store.getState().history.undo()
    const s = store.getState()
    expect(s.doc.world.boards).toHaveLength(2)
    expect(s.editor.boardIndex).toBeLessThan(2)
    expect(s.doc.boardRevs).toHaveLength(2)
  })

  it('undo commits an open transaction first and then undoes it', () => {
    const store = storeWith()
    const w0 = store.getState().doc.world
    store.getState().doc.begin('Code session')
    store.getState().doc.update((w) => withTile(w, 0, 5, 5, E.SOLID, 1))
    expect(canUndo(store.getState())).toBe(true)
    store.getState().history.undo()
    expect(store.getState().doc.txn).toBeNull()
    expect(store.getState().doc.world).toBe(w0)
    expect(store.getState().history.future).toHaveLength(1)
  })

  it('undo cancels an open placement prompt instead (no history)', () => {
    const store = storeWith()
    const w0 = store.getState().doc.world
    store.getState().doc.begin('Place Lion')
    store.getState().doc.update((w) => withStat(withTile(w, 0, 5, 5, E.LION, 0x0c), 0, { x: 5, y: 5, cycle: 2 }))
    store.getState().editor.startPrompt({ boardIndex: 0, x: 5, y: 5 })
    expect(store.getState().editor.placementPrompt).not.toBeNull()
    store.getState().history.undo()
    expect(store.getState().editor.placementPrompt).toBeNull()
    expect(store.getState().doc.world).toBe(w0)
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('undo cancels an open float (restoring the lifted cells)', () => {
    const restore = installEditorServices({
      floatOps: {
        copy: (_b, sel) => ({ w: sel.bounds?.w ?? 1, h: sel.bounds?.h ?? 1 }),
        lift: (b) => ({ ...b, elements: new Uint8Array(b.elements.length) }),
        stamp: (b) => ({ board: b }),
      },
    })
    try {
      const store = storeWith()
      const w0 = store.getState().doc.world
      store.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 4, y: 4 }))
      expect(store.getState().editor.liftFloat()).toBe(true)
      expect(store.getState().doc.world).not.toBe(w0)
      store.getState().history.undo()
      expect(store.getState().editor.float).toBeNull()
      expect(store.getState().doc.world).toBe(w0)
      expect(store.getState().history.past).toHaveLength(0)
    } finally {
      restore()
    }
  })
})

describe('jumpTo', () => {
  it('moves along the timeline in either direction and navigates once', () => {
    const store = storeWith(worldWithBoards(3))
    const worlds = [store.getState().doc.world]
    for (let i = 1; i <= 4; i++) {
      store.getState().doc.apply(`Change ${i}`, (w) => withTile(w, i % 3, i, 1 + i, E.SOLID, i))
      worlds.push(store.getState().doc.world)
    }
    expect(historyTimeline(store.getState).position).toBe(4)
    expect(store.getState().history.jumpTo(1)).toBe(true)
    expect(store.getState().doc.world).toBe(worlds[1])
    expect(store.getState().history.past).toHaveLength(1)
    expect(store.getState().history.future).toHaveLength(3)
    expect(store.getState().view.hud?.text).toBe('Undid 3 changes · Change 2')
    expect(store.getState().editor.boardIndex).toBe(2)
    expect(store.getState().history.jumpTo(3)).toBe(true)
    expect(store.getState().doc.world).toBe(worlds[3])
    expect(store.getState().history.jumpTo(3)).toBe(false)
    expect(store.getState().history.jumpTo(99)).toBe(true)
    expect(store.getState().doc.world).toBe(worlds[4])
    expect(store.getState().history.jumpTo(-5)).toBe(true)
    expect(store.getState().doc.world).toBe(worlds[0])
    expect(historyTimeline(store.getState)).toEqual({ labels: ['Change 1', 'Change 2', 'Change 3', 'Change 4'], position: 0 })
  })

  it('clear drops everything', () => {
    const store = storeWith()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 1))
    store.getState().history.clear()
    expect(store.getState().history.past).toHaveLength(0)
    expect(store.getState().history.future).toHaveLength(0)
  })
})

describe('pure helpers', () => {
  const entry = (label: string, bytes = 100, extra: Partial<HistoryEntry> = {}): HistoryEntry => ({
    label,
    world: worldWithBoards(1),
    boardIndex: 0,
    view: { boardIndex: 0, cursor: { x: 1, y: 1 }, selection: null, zoomStep: 1, fit: true, scroll: { x: 0, y: 0 } },
    ts: 0,
    updatedAt: 0,
    bytes,
    ...extra,
  })

  it('recordChange caps depth at MAX_HISTORY, dropping the oldest', () => {
    let h = EMPTY_HISTORY
    for (let i = 0; i < MAX_HISTORY + 5; i++) h = recordChange(h, entry(`e${i}`))
    expect(h.past).toHaveLength(MAX_HISTORY)
    expect(h.past[0].label).toBe('e5')
    expect(h.bytes).toBe(MAX_HISTORY * 100)
  })

  it('recordChange drops oldest entries beyond the byte budget', () => {
    let h = EMPTY_HISTORY
    for (let i = 0; i < 5; i++) h = recordChange(h, entry(`e${i}`, 20 * 1024 * 1024))
    expect(h.past.map((e) => e.label)).toEqual(['e2', 'e3', 'e4'])
  })

  it('recordChange coalesces only with the same key within the window', () => {
    let h = recordChange(EMPTY_HISTORY, entry('a', 1, { coalesceKey: 'k', updatedAt: 0 }))
    h = recordChange(h, entry('a', 1, { coalesceKey: 'k', updatedAt: 500 }))
    expect(h.past).toHaveLength(1)
    expect(h.past[0].updatedAt).toBe(500)
    h = recordChange(h, entry('a', 1, { coalesceKey: 'k', updatedAt: 2000 }))
    expect(h.past).toHaveLength(2)
  })

  it('nextBoardRevs keeps unchanged boards and stamps changed ones', () => {
    const w = worldWithBoards(3)
    const w2 = withTile(w, 1, 2, 2, E.SOLID, 1)
    expect(nextBoardRevs(w, w2, [4, 5, 6], 9)).toEqual([4, 9, 6])
  })

  it('diffRect covers changed tiles and moved stats', () => {
    const w = worldWithBoards(1)
    const a = w.boards[0]
    const b = withTile(withTile(w, 0, 10, 3, E.SOLID, 1), 0, 20, 9, E.SOLID, 1).boards[0]
    expect(diffRect(a, b)).toEqual({ x: 10, y: 3, w: 11, h: 7 })
    expect(diffRect(a, a)).toBeNull()
    const moved = { ...a, stats: [{ ...a.stats[0], x: 31, y: 12 }] }
    expect(diffRect(a, moved)).toEqual({ x: 30, y: 12, w: 2, h: 1 })
  })

  it('canUndo also reports an open float', () => {
    const store = storeWith()
    const f: Float = { clip: { w: 1, h: 1 }, x: 1, y: 1, origin: 'paste', boardIndex: 0, skipEmpty: false, underMode: 'keep', clipped: 0 }
    store.getState().editor.setFloat(f)
    expect(canUndo(store.getState())).toBe(true)
  })
})

describe('undo / redo stay in the editor (review fix)', () => {
  it('on Home, undo / redo / jumpTo do nothing to the detached world', () => {
    const store = storeWith()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 1))
    store.getState().doc.apply('B', (w) => withTile(w, 0, 3, 2, E.SOLID, 1))
    store.getState().history.undo()
    store.getState().view.setScreen('home')
    const s0 = store.getState()
    expect(s0.history.undo()).toBe(false)
    expect(s0.history.redo()).toBe(false)
    expect(s0.history.jumpTo(0)).toBe(false)
    const s1 = store.getState()
    expect(s1.doc.world).toBe(s0.doc.world)
    expect(s1.doc.rev).toBe(s0.doc.rev)
    expect(s1.history.past).toHaveLength(1)
    expect(s1.history.future).toHaveLength(1)
    store.getState().view.setScreen('editor')
    expect(store.getState().history.undo()).toBe(true)
  })
})

describe('coalesced labels (review fix)', () => {
  it('a merged entry takes the newest label: it undoes to before the first change', () => {
    const store = storeWith()
    store.getState().doc.apply('Object colour $0C', (w) => withTile(w, 0, 2, 2, E.OBJECT, 0x0c), { coalesceKey: 'colour' })
    vi.advanceTimersByTime(100)
    store.getState().doc.apply('Object colour $1C', (w) => withTile(w, 0, 2, 2, E.OBJECT, 0x1c), { coalesceKey: 'colour' })
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Object colour $1C'])
    store.getState().history.undo()
    expect(store.getState().view.hud?.text).toBe('Undid: Object colour $1C')
    expect(tileAt(store.getState().doc.world, 0, 2, 2).element).toBe(E.EMPTY)
  })

  it('recordChange keeps the first timestamp and the oldest meta', () => {
    const base = { world: worldWithBoards(1), boardIndex: 0, view: { boardIndex: 0, cursor: { x: 1, y: 1 }, selection: null, zoomStep: 1, fit: true, scroll: { x: 0, y: 0 } }, bytes: 1, coalesceKey: 'k' }
    let h = recordChange(EMPTY_HISTORY, { ...base, label: 'first', ts: 10, updatedAt: 10 })
    h = recordChange(h, { ...base, label: 'second', ts: 300, updatedAt: 300 })
    expect(h.past).toHaveLength(1)
    expect(h.past[0]).toMatchObject({ label: 'second', ts: 10, updatedAt: 300 })
  })
})

describe('board renumbering and per-board cursors (review fix)', () => {
  /** A board op like WP4's delete: drops board `i` and renumbers the board-indexed meta. */
  const deleteBoardAt = (i: number) => ({
    world: (w: ReturnType<typeof worldWithBoards>) => ({ ...w, boards: w.boards.filter((_, k) => k !== i) }),
    meta: (m: EditorMeta): EditorMeta => {
      const remap = <T,>(rec: Readonly<Record<number, T>>): Record<number, T> => {
        const out: Record<number, T> = {}
        for (const [k, v] of Object.entries(rec)) {
          const n = Number(k)
          if (n !== i) out[n > i ? n - 1 : n] = v
        }
        return out
      }
      return { ...m, atlasPositions: remap(m.atlasPositions), cursorByBoard: remap(m.cursorByBoard) }
    },
  })

  it('undo of a board delete restores the cursors in the old numbering; redo brings back the renumbered ones', () => {
    const store = storeWith(worldWithBoards(4))
    for (const [b, x] of [[1, 11], [2, 22], [3, 33]] as const) {
      store.getState().editor.switchBoard(b)
      store.getState().editor.setCursor(x, 5)
    }
    store.getState().editor.switchBoard(0)
    const before = store.getState().doc.meta.cursorByBoard
    expect(before).toMatchObject({ 1: { x: 11, y: 5 }, 2: { x: 22, y: 5 }, 3: { x: 33, y: 5 } })
    const op = deleteBoardAt(2)
    store.getState().doc.apply('Delete board 2', op.world, { meta: op.meta })
    expect(store.getState().doc.meta.cursorByBoard).toMatchObject({ 1: { x: 11, y: 5 }, 2: { x: 33, y: 5 } })
    expect(store.getState().history.past[0].meta?.cursorByBoard).toBe(before)
    store.getState().history.undo()
    expect(store.getState().doc.world.boards).toHaveLength(4)
    expect(store.getState().doc.meta.cursorByBoard).toMatchObject(before)
    store.getState().editor.switchBoard(3)
    expect(store.getState().editor.cursor).toEqual({ x: 33, y: 5 })
    store.getState().editor.switchBoard(0)
    store.getState().history.redo()
    expect(store.getState().doc.world.boards).toHaveLength(3)
    expect(store.getState().doc.meta.cursorByBoard).toMatchObject({ 1: { x: 11, y: 5 }, 2: { x: 33, y: 5 } })
    expect(store.getState().doc.meta.cursorByBoard[3]).toBeUndefined()
  })

  it('a meta change that keeps the board numbering keeps the live cursors', () => {
    const store = storeWith(worldWithBoards(2))
    store.getState().doc.apply('Favourite', (w) => w, { meta: (m) => ({ ...m, favourites: [E.LION] }) })
    store.getState().editor.switchBoard(1)
    store.getState().editor.setCursor(40, 9)
    store.getState().editor.switchBoard(0)
    store.getState().history.undo()
    expect(store.getState().doc.meta.favourites).toEqual([])
    expect(store.getState().doc.meta.cursorByBoard[1]).toEqual({ x: 40, y: 9 })
  })

  it('restoreMeta keeps the origin from the live meta either way', () => {
    const live = { ...createDefaultMeta({ fileName: 'NEW.ZZT', mode: 'preserve' }), cursorByBoard: { 1: { x: 2, y: 2 } } }
    const snap = { ...createDefaultMeta({ fileName: 'OLD.ZZT', mode: 'clean' }), cursorByBoard: { 2: { x: 3, y: 3 } } }
    // Nothing changed since the entry: its snapshot comes back (cursors included), with the live origin.
    expect(restoreMeta({ meta: snap, metaOther: live }, live).cursorByBoard).toBe(snap.cursorByBoard)
    expect(restoreMeta({ meta: snap, metaOther: live }, live).origin).toBe(live.origin)
    expect(restoreMeta({ meta: snap }, live).origin).toBe(live.origin)
    expect(restoreMeta({}, live)).toBe(live)
  })
})

describe('undo / redo of board operations (stage 5 review)', () => {
  /** `n` boards titled 'Board i', a remembered cursor on each (x = 10 + i). */
  const setupBoards = (n: number) => {
    const store = storeWith(worldWithBoards(n))
    const get = store.getState
    for (let b = 1; b < n; b++) {
      get().editor.switchBoard(b)
      get().editor.setCursor(10 + b, 8)
    }
    return { store, get }
  }
  const title = (get: AppStore['getState']) => boardTitleText(get().doc.world.boards[get().editor.boardIndex])

  it('every undo of deleting the current board shows the restored board with its cursor; every redo the board before it (r1-1)', () => {
    const { get } = setupBoards(6)
    get().editor.switchBoard(1)
    get().editor.switchBoard(3)
    get().editor.setSelection(rectSelection({ x: 4, y: 4 }, { x: 6, y: 6 }))
    expect(deleteBoardAt(get, 3).ok).toBe(true)
    expect(title(get)).toBe('Board 2')
    for (let round = 0; round < 3; round++) {
      get().history.undo()
      expect(get().doc.world.boards).toHaveLength(6)
      expect(get().editor.boardIndex).toBe(3)
      expect(title(get)).toBe('Board 3')
      expect(get().editor.cursor).toEqual({ x: 13, y: 8 })
      expect(get().editor.selection).toEqual(rectSelection({ x: 4, y: 4 }, { x: 6, y: 6 }))
      get().history.redo()
      expect(get().doc.world.boards).toHaveLength(5)
      expect(title(get)).toBe('Board 2')
    }
  })

  it('a history jump across a board delete and back also lands on the restored board', () => {
    const { get } = setupBoards(5)
    get().editor.switchBoard(3)
    deleteBoardAt(get, 3)
    get().doc.apply('Paint', (w) => withTile(w, 1, 5, 5, E.SOLID, 0x0e))
    get().history.jumpTo(0)
    expect(title(get)).toBe('Board 3')
    get().history.jumpTo(2)
    get().history.jumpTo(0)
    expect(title(get)).toBe('Board 3')
    expect(get().editor.cursor).toEqual({ x: 13, y: 8 })
  })

  it('undo of an inserted board never leaves the stand-in board as the last board (r1-2)', () => {
    const { get } = setupBoards(7)
    get().editor.switchBoard(4)
    get().editor.switchBoard(5)
    expect(addLinkedBoard(get, 1, EXIT_EAST).ok).toBe(true)
    expect(get().editor.boardIndex).toBe(2)
    get().history.undo()
    expect(title(get)).toBe('Board 5')
    expect(get().editor.lastBoardIndex).toBe(4)
    expect(get().editor.goLastBoard()).toBe(true)
    expect(title(get)).toBe('Board 4')
  })

  it('undo of Add board / Duplicate board brings back the last board the user had before it (r1-2)', () => {
    // Plain Add board (inserted after the current board, then shown).
    let { get } = setupBoards(5)
    get().editor.switchBoard(1)
    get().editor.switchBoard(3)
    expect(addNewBoard(get).ok).toBe(true)
    get().history.undo()
    expect(title(get)).toBe('Board 3')
    expect(get().editor.lastBoardIndex).toBe(1)
    // Add board after board 1 while on board 3 (last board 4): never the stand-in board 1.
    ;({ get } = setupBoards(5))
    get().editor.switchBoard(4)
    get().editor.switchBoard(3)
    expect(addNewBoard(get, { after: 1 }).ok).toBe(true)
    get().history.undo()
    expect(title(get)).toBe('Board 3')
    expect(get().editor.lastBoardIndex).toBe(4)
    // Duplicate board.
    ;({ get } = setupBoards(5))
    get().editor.switchBoard(1)
    get().editor.switchBoard(3)
    expect(duplicateBoardAt(get, 3).ok).toBe(true)
    get().history.undo()
    expect(title(get)).toBe('Board 3')
    expect(get().editor.lastBoardIndex).toBe(1)
  })

  it('undo / redo of a board delete or move flashes nothing when the same board is unchanged (r1-8)', () => {
    let w = worldWithBoards(5)
    for (let y = 3; y <= 19; y++) for (let x = 5; x <= 39; x++) w = withTile(w, 3, x, y, E.WATER, 0x1f)
    const store = storeWith(w)
    const get = store.getState
    get().editor.switchBoard(3)
    deleteBoardAt(get, 3)
    get().history.undo()
    expect(title(get)).toBe('Board 3')
    expect(get().view.flash).toBeNull()
    get().history.redo()
    expect(get().view.flash).toBeNull()
    get().history.undo()
    get().editor.switchBoard(1)
    expect(moveBoardTo(get, 3, 1).ok).toBe(true)
    get().history.undo()
    expect(title(get)).toBe('Board 1')
    expect(get().view.flash).toBeNull()
    get().history.redo()
    expect(get().view.flash).toBeNull()
  })

  it('a board operation that also edits a board flashes only that board’s changed cells', () => {
    const store = storeWith(worldWithBoards(4))
    const get = store.getState
    get().editor.switchBoard(1)
    // East of board 1 with doorways: board 1's east wall opens (rows 12-14 at x 60).
    expect(addLinkedBoard(get, 1, EXIT_EAST, { doorway: true }).ok).toBe(true)
    get().history.undo()
    expect(get().editor.boardIndex).toBe(1)
    expect(get().view.flash).toMatchObject({ boardIndex: 1, rect: { x: 60, y: 12, w: 1, h: 3 } })
  })
})

describe('later non-undoable meta edits survive undo / redo of a board operation (ba-2)', () => {
  const B1 = 'v|P-PASS-3|warn|1|1|20,10'
  const B2 = 'v|S-X|warn|2|1|5,5'

  it('ignored findings, suppressions and map positions made after the operation stay, renumbered', () => {
    const store = storeWith(worldWithBoards(4))
    const get = store.getState
    get().editor.switchBoard(1)
    expect(addLinkedBoard(get, 1, EXIT_EAST).ok).toBe(true)
    // After the insert at 2, the old board 2 is board 3.
    const B2after = 'v|S-X|warn|3|1|5,5'
    get().validation.ignore(B1)
    get().validation.ignore(B2after)
    get().doc.setMeta((m) => ({ ...m, suppressions: ['oop:3:1:L65:abc'], atlasPositions: { 2: { x: 999, y: 999 }, 3: { x: 5, y: 6 } }, favourites: [E.LION] }))
    get().history.undo()
    expect(get().doc.world.boards).toHaveLength(4)
    const m = get().doc.meta
    expect([...m.ignoredDiagnostics].sort()).toEqual([B1, B2].sort())
    expect(m.suppressions).toEqual(['oop:2:1:L65:abc'])
    expect(m.atlasPositions).toEqual({ 2: { x: 5, y: 6 } })
    expect(m.favourites).toEqual([E.LION])
    get().history.redo()
    const r = get().doc.meta
    expect([...r.ignoredDiagnostics].sort()).toEqual([B1, B2after].sort())
    expect(r.suppressions).toEqual(['oop:3:1:L65:abc'])
    expect(r.atlasPositions).toEqual({ 2: { x: 999, y: 999 }, 3: { x: 5, y: 6 } })
  })

  it('an unignore made after the operation stays; the deleted board’s own entries come back with it', () => {
    const store = storeWith(worldWithBoards(4))
    const get = store.getState
    get().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: [B1, 'v|S-Y|warn|3|1|7,7'], atlasPositions: { 2: { x: 1, y: 1 }, 3: { x: 2, y: 2 } } }))
    expect(deleteBoardAt(get, 2).ok).toBe(true)
    expect(get().doc.meta.atlasPositions).toEqual({ 2: { x: 2, y: 2 } })
    get().validation.unignore(B1)
    get().validation.unignore('v|S-Y|warn|2|1|7,7')
    get().validation.ignore('v|S-Z|warn|2|1|8,8')
    get().history.undo()
    const m = get().doc.meta
    expect(m.ignoredDiagnostics).toEqual(['v|S-Z|warn|3|1|8,8'])
    expect(m.atlasPositions).toEqual({ 2: { x: 1, y: 1 }, 3: { x: 2, y: 2 } })
    get().history.redo()
    expect(get().doc.meta.ignoredDiagnostics).toEqual(['v|S-Z|warn|2|1|8,8'])
  })

  it('with no later edit, undo and redo restore the snapshots exactly', () => {
    const store = storeWith(worldWithBoards(4))
    const get = store.getState
    get().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: [B2, B1], atlasPositions: { 3: { x: 4, y: 4 } } }))
    const before = get().doc.meta
    deleteBoardAt(get, 2)
    const after = get().doc.meta
    get().history.undo()
    expect(get().doc.meta.ignoredDiagnostics).toBe(before.ignoredDiagnostics)
    expect(get().doc.meta.atlasPositions).toBe(before.atlasPositions)
    get().history.redo()
    expect(get().doc.meta.ignoredDiagnostics).toBe(after.ignoredDiagnostics)
    expect(get().doc.meta.atlasPositions).toBe(after.atlasPositions)
  })
})

describe('a change that replaces the world (Version history › Restore here, c2-1)', () => {
  const version = (): ReturnType<typeof worldWithBoards> => structuredClone(worldWithBoards(2))

  it('its entry, and the entries made when it is crossed (undo, redo, jumps), say so', () => {
    const store = storeWith(worldWithBoards(3))
    const get = store.getState
    get().doc.apply('Paint', (w) => withTile(w, 1, 5, 5, E.SOLID, 0x0e))
    expect(get().doc.apply('Restore version', () => version(), { replacesWorld: true })).toBe(true)
    expect(get().history.past.map((e) => e.replacesWorld)).toEqual([undefined, true])
    get().history.undo()
    expect(get().history.future.map((e) => e.replacesWorld)).toEqual([true])
    get().history.redo()
    expect(get().history.past.map((e) => e.replacesWorld)).toEqual([undefined, true])
    get().history.jumpTo(0)
    expect(get().history.future.map((e) => e.replacesWorld)).toEqual([true, undefined])
    get().history.jumpTo(2)
    expect(get().history.past.map((e) => e.replacesWorld)).toEqual([undefined, true])
    // A plain change never says so; a restore that changes nothing makes no entry.
    get().doc.apply('Paint', (w) => withTile(w, 1, 6, 5, E.SOLID, 0x0e))
    expect(get().history.past.at(-1)?.replacesWorld).toBeUndefined()
    expect(get().doc.apply('Restore version', (w) => w, { replacesWorld: true })).toBe(false)
  })

  it('it never coalesces and is never folded into an open placement prompt', () => {
    const store = storeWith(worldWithBoards(3))
    const get = store.getState
    get().doc.apply('Paint', (w) => withTile(w, 1, 5, 5, E.SOLID, 0x0e), { coalesceKey: 'k' })
    get().doc.apply('Restore version', () => version(), { replacesWorld: true, coalesceKey: 'k' })
    get().doc.apply('Paint', (w) => withTile(w, 1, 6, 5, E.SOLID, 0x0e), { coalesceKey: 'k' })
    expect(get().history.past.map((e) => [e.label, e.replacesWorld])).toEqual([
      ['Paint', undefined],
      ['Restore version', true],
      ['Paint', undefined],
    ])
    // A placement prompt is open: the restore seals it (its own entry) and is an entry of its own.
    get().doc.begin('Place Lion')
    get().doc.update((w) => withStat(withTile(w, 1, 9, 9, E.LION, 0x0c), 1, { x: 9, y: 9, cycle: 2 }))
    get().editor.startPrompt({ boardIndex: 1, x: 9, y: 9 })
    expect(get().editor.placementPrompt).not.toBeNull()
    expect(get().doc.apply('Restore version', () => version(), { replacesWorld: true })).toBe(true)
    expect(get().editor.placementPrompt).toBeNull()
    expect(get().doc.txn).toBeNull()
    expect(get().history.past.slice(-2).map((e) => [e.label, e.replacesWorld])).toEqual([
      ['Place Lion', undefined],
      ['Restore version', true],
    ])
  })
})
