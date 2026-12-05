import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { createBoard } from '../../core/create'
import { storeWith, tileAt, withStat, withTile, worldWithBoards } from '../testUtils'
import { EMPTY_HISTORY, MAX_HISTORY, canRedo, canUndo, diffRect, historyTimeline, nextBoardRevs, recordChange } from './history'
import type { HistoryEntry } from './history'
import { installEditorServices, rectSelection } from './editor'
import type { Float } from '../types'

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
