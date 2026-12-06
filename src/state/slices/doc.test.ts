import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { createWorld } from '../../core/create'
import { storeWith, tileAt, withTile, worldWithBoards } from '../testUtils'
import { COALESCE_MS } from './history'
import { HUD_EDIT_LOCKED, isEditLocked } from './docLock'
import { selectIsBoardReadOnly, selectIsEditLocked } from '../selectors'
import type { EditorMeta } from '../types'
import { duplicateBoardAt } from '../../ui/boards/boardOps'

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('doc.apply', () => {
  it('replaces the world, records one history entry and bumps rev + the changed board rev only', () => {
    const store = storeWith(worldWithBoards(3))
    const s0 = store.getState()
    const rev0 = s0.doc.rev
    const revs0 = s0.doc.boardRevs
    const changed = s0.doc.apply('Paint 1 tile', (w) => withTile(w, 1, 5, 5, E.SOLID, 0x0e))
    const s1 = store.getState()
    expect(changed).toBe(true)
    expect(tileAt(s1.doc.world, 1, 5, 5)).toEqual({ element: E.SOLID, color: 0x0e })
    expect(s1.doc.rev).toBe(rev0 + 1)
    expect(s1.doc.boardRevs[1]).toBe(s1.doc.rev)
    expect(s1.doc.boardRevs[0]).toBe(revs0[0])
    expect(s1.doc.boardRevs[2]).toBe(revs0[2])
    expect(s1.history.past).toHaveLength(1)
    expect(s1.history.past[0].label).toBe('Paint 1 tile')
    expect(s1.history.past[0].world).toBe(s0.doc.world)
    expect(s1.history.past[0].boardIndex).toBe(1)
  })

  it('is a no-op (no history, no rev) when fn returns the same world', () => {
    const store = storeWith()
    const rev = store.getState().doc.rev
    expect(store.getState().doc.apply('Nothing', (w) => w)).toBe(false)
    expect(store.getState().doc.rev).toBe(rev)
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('keeps boardRevs aligned when boards are added', () => {
    const store = storeWith(worldWithBoards(2))
    store.getState().doc.apply('Add board', (w) => ({ ...w, boards: [...w.boards, worldWithBoards(2).boards[1]] }))
    const s = store.getState()
    expect(s.doc.boardRevs).toHaveLength(3)
    expect(s.doc.boardRevs[2]).toBe(s.doc.rev)
  })

  it('clears the redo stack on a new change', () => {
    const store = storeWith()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    store.getState().history.undo()
    expect(store.getState().history.future).toHaveLength(1)
    store.getState().doc.apply('B', (w) => withTile(w, 0, 4, 4, E.SOLID, 1))
    expect(store.getState().history.future).toHaveLength(0)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['B'])
  })

  it('records an undoable meta change with opts.meta', () => {
    const store = storeWith()
    store.getState().doc.apply('Favourite', (w) => w, { meta: (m) => ({ ...m, favourites: [E.LION] }) })
    expect(store.getState().doc.meta.favourites).toEqual([E.LION])
    store.getState().history.undo()
    expect(store.getState().doc.meta.favourites).toEqual([])
    store.getState().history.redo()
    expect(store.getState().doc.meta.favourites).toEqual([E.LION])
  })
})

describe('coalescing', () => {
  it('merges changes with the same key within the window', () => {
    const store = storeWith()
    store.getState().doc.apply('Edit title', (w) => withTile(w, 0, 2, 2, E.SOLID, 1), { coalesceKey: 'field:title' })
    vi.advanceTimersByTime(COALESCE_MS - 100)
    store.getState().doc.apply('Edit title', (w) => withTile(w, 0, 2, 2, E.SOLID, 2), { coalesceKey: 'field:title' })
    vi.advanceTimersByTime(COALESCE_MS - 100)
    store.getState().doc.apply('Edit title', (w) => withTile(w, 0, 2, 2, E.SOLID, 3), { coalesceKey: 'field:title' })
    expect(store.getState().history.past).toHaveLength(1)
    store.getState().history.undo()
    expect(tileAt(store.getState().doc.world, 0, 2, 2).element).toBe(E.EMPTY)
  })

  it('starts a new entry after the window, for another key, or without a key', () => {
    const store = storeWith()
    const doc = () => store.getState().doc
    doc().apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 1), { coalesceKey: 'k' })
    vi.advanceTimersByTime(COALESCE_MS + 1)
    doc().apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 2), { coalesceKey: 'k' })
    doc().apply('B', (w) => withTile(w, 0, 2, 2, E.SOLID, 3), { coalesceKey: 'other' })
    doc().apply('C', (w) => withTile(w, 0, 2, 2, E.SOLID, 4))
    doc().apply('C', (w) => withTile(w, 0, 2, 2, E.SOLID, 5))
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['A', 'A', 'B', 'C', 'C'])
  })

  it('honours a custom window (text session 2 s)', () => {
    const store = storeWith()
    store.getState().doc.apply('Type', (w) => withTile(w, 0, 2, 2, E.TEXT_BLUE, 65), { coalesceKey: 'text:1', coalesceWindowMs: 2000 })
    vi.advanceTimersByTime(1500)
    store.getState().doc.apply('Type', (w) => withTile(w, 0, 3, 2, E.TEXT_BLUE, 66), { coalesceKey: 'text:1', coalesceWindowMs: 2000 })
    expect(store.getState().history.past).toHaveLength(1)
  })

  it('does not merge into an entry that was undone and redone', () => {
    const store = storeWith()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 1), { coalesceKey: 'k' })
    store.getState().history.undo()
    store.getState().history.redo()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 2), { coalesceKey: 'k' })
    expect(store.getState().history.past).toHaveLength(2)
  })
})

describe('transactions', () => {
  it('begin/update/commit makes one entry with the base world; updates are live', () => {
    const store = storeWith()
    const base = store.getState().doc.world
    const rev0 = store.getState().doc.rev
    store.getState().doc.begin('Draw 3 Solid walls')
    for (const x of [10, 11, 12]) store.getState().doc.update((w) => withTile(w, 0, x, 5, E.SOLID, 0x0e))
    expect(store.getState().doc.rev).toBe(rev0 + 3)
    expect(store.getState().history.past).toHaveLength(0)
    expect(store.getState().doc.commit()).toBe(true)
    const s = store.getState()
    expect(s.doc.txn).toBeNull()
    expect(s.history.past).toHaveLength(1)
    expect(s.history.past[0].world).toBe(base)
    expect(s.history.past[0].label).toBe('Draw 3 Solid walls')
    s.history.undo()
    expect(store.getState().doc.world).toBe(base)
  })

  it('commit without changes adds no history', () => {
    const store = storeWith()
    store.getState().doc.begin('Nothing')
    expect(store.getState().doc.commit()).toBe(false)
    expect(store.getState().history.past).toHaveLength(0)
    expect(store.getState().doc.txn).toBeNull()
  })

  it('cancel restores the base world exactly and bumps rev', () => {
    const store = storeWith()
    const base = store.getState().doc.world
    store.getState().doc.begin('Stroke')
    store.getState().doc.update((w) => withTile(w, 0, 10, 5, E.SOLID, 0x0e))
    const rev = store.getState().doc.rev
    store.getState().doc.cancel()
    const s = store.getState()
    expect(s.doc.world).toBe(base)
    expect(s.doc.rev).toBe(rev + 1)
    expect(s.doc.boardRevs[0]).toBe(s.doc.rev)
    expect(s.history.past).toHaveLength(0)
  })

  it('apply and begin seal an open transaction first', () => {
    const store = storeWith()
    store.getState().doc.begin('Stroke')
    store.getState().doc.update((w) => withTile(w, 0, 10, 5, E.SOLID, 0x0e))
    store.getState().doc.apply('Other', (w) => withTile(w, 0, 11, 5, E.SOLID, 0x0e))
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Stroke', 'Other'])
    store.getState().doc.begin('T2')
    store.getState().doc.update((w) => withTile(w, 0, 12, 5, E.SOLID, 0x0e))
    store.getState().doc.begin('T3')
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Stroke', 'Other', 'T2'])
  })

  it('transactions coalesce by key (Tab-draw run)', () => {
    const store = storeWith()
    for (let i = 0; i < 3; i++) {
      store.getState().doc.begin('Draw', 'tabdraw:1')
      store.getState().doc.update((w) => withTile(w, 0, 10 + i, 5, E.SOLID, 0x0e))
      store.getState().doc.commit()
      vi.advanceTimersByTime(300)
    }
    expect(store.getState().history.past).toHaveLength(1)
  })

  it('update without a transaction records a single change', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = storeWith()
    store.getState().doc.update((w) => withTile(w, 0, 10, 5, E.SOLID, 0x0e))
    expect(store.getState().history.past).toHaveLength(1)
    warn.mockRestore()
  })

  it('relabel renames the open transaction', () => {
    const store = storeWith()
    store.getState().doc.begin('Paste')
    store.getState().doc.update((w) => withTile(w, 0, 10, 5, E.SOLID, 0x0e))
    store.getState().doc.relabel('Paste 12×5 (4 stats)')
    store.getState().doc.commit()
    expect(store.getState().history.past[0].label).toBe('Paste 12×5 (4 stats)')
  })
})

describe('loadWorld', () => {
  it('closes code buffers that point into the previous world (review fix)', () => {
    const store = storeWith(worldWithBoards(2))
    store.getState().code.openCode({ boardIndex: 1, statIndex: 1 }, { line: 3 })
    expect(store.getState().code.panelOpen).toBe(true)
    store.getState().doc.loadWorld(createWorld())
    const c = store.getState().code
    expect(c.buffers).toEqual([])
    expect(c.active).toBe(-1)
    expect(c.panelOpen).toBe(false)
    expect(c.reveal).toBeNull()
  })

  it('resets history, navigation and gives a new world id', () => {
    const store = storeWith(worldWithBoards(3))
    const id = store.getState().doc.worldId
    store.getState().editor.switchBoard(2)
    store.getState().doc.apply('A', (w) => withTile(w, 2, 3, 3, E.SOLID, 1))
    const w2 = { ...createWorld(), info: { ...createWorld().info, currentBoard: 0 } }
    const rev = store.getState().doc.rev
    store.getState().doc.loadWorld(w2, undefined, { fileName: 'X.ZZT', mode: 'preserve' })
    const s = store.getState()
    expect(s.doc.world).toBe(w2)
    expect(s.doc.worldId).not.toBe(id)
    expect(s.doc.rev).toBe(rev + 1)
    expect(s.doc.boardRevs).toEqual([s.doc.rev])
    expect(s.doc.meta.origin).toEqual({ fileName: 'X.ZZT', mode: 'preserve' })
    expect(s.history.past).toHaveLength(0)
    expect(s.editor.boardIndex).toBe(0)
    expect(s.editor.cursor).toEqual({ x: 30, y: 12 })
    expect(s.view.fit).toBe(true)
  })

  it('opens the starting board (info.currentBoard)', () => {
    const w = worldWithBoards(3)
    const store = storeWith({ ...w, info: { ...w.info, currentBoard: 2 } })
    expect(store.getState().editor.boardIndex).toBe(2)
  })
})

describe('multi-tab read-only lock (UI-SPEC §15.3)', () => {
  const lockAs = (store: ReturnType<typeof storeWith>, lock: 'owner' | 'readonly', currentKey: string | null = 'k') =>
    store.setState((s) => ({ files: { ...s.files, lock, currentKey } }))

  it('apply refuses with a HUD and changes nothing while another tab holds the lock', () => {
    const store = storeWith()
    lockAs(store, 'readonly')
    const s0 = store.getState()
    expect(isEditLocked(s0)).toBe(true)
    expect(s0.doc.apply('Paint', (w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))).toBe(false)
    const s1 = store.getState()
    expect(s1.doc.world).toBe(s0.doc.world)
    expect(s1.doc.rev).toBe(s0.doc.rev)
    expect(s1.history.past).toHaveLength(0)
    expect(s1.view.hud).toMatchObject({ text: HUD_EDIT_LOCKED, kind: 'refusal' })
  })

  it('begin refuses (returns false, no transaction); update without one is ignored quietly', () => {
    const store = storeWith()
    lockAs(store, 'readonly')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const w0 = store.getState().doc.world
      expect(store.getState().doc.begin('Draw')).toBe(false)
      expect(store.getState().doc.txn).toBeNull()
      store.getState().doc.update((w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))
      expect(store.getState().doc.world).toBe(w0)
      expect(store.getState().history.past).toHaveLength(0)
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  it('a transaction opened before the lock was lost may finish (no half-done stroke or float)', () => {
    const store = storeWith()
    expect(store.getState().doc.begin('Draw')).toBe(true)
    store.getState().doc.update((w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))
    lockAs(store, 'readonly')
    store.getState().doc.update((w) => withTile(w, 0, 6, 5, E.SOLID, 0x0e))
    expect(store.getState().doc.commit()).toBe(true)
    expect(tileAt(store.getState().doc.world, 0, 6, 5).element).toBe(E.SOLID)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Draw'])
  })

  it('undo, redo and history jumps are refused too', () => {
    const store = storeWith()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 2, 2, E.SOLID, 1))
    store.getState().doc.apply('B', (w) => withTile(w, 0, 3, 2, E.SOLID, 1))
    store.getState().history.undo()
    lockAs(store, 'readonly')
    const w = store.getState().doc.world
    expect(store.getState().history.undo()).toBe(false)
    expect(store.getState().history.redo()).toBe(false)
    expect(store.getState().history.jumpTo(0)).toBe(false)
    expect(store.getState().doc.world).toBe(w)
    expect(store.getState().history.past).toHaveLength(1)
    expect(store.getState().history.future).toHaveLength(1)
    expect(store.getState().view.hud?.text).toBe(HUD_EDIT_LOCKED)
  })

  it('the board read-only selector includes the lock; taking the lock (or no stored world) allows edits', () => {
    const store = storeWith()
    lockAs(store, 'readonly')
    expect(selectIsEditLocked(store.getState())).toBe(true)
    expect(selectIsBoardReadOnly(store.getState())).toBe(true)
    // Home / an unstored document is never locked (a stale 'readonly' must not block the lazy adopt).
    lockAs(store, 'readonly', null)
    expect(selectIsEditLocked(store.getState())).toBe(false)
    expect(selectIsBoardReadOnly(store.getState())).toBe(false)
    expect(store.getState().doc.apply('Paint', (w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))).toBe(true)
    lockAs(store, 'owner')
    expect(store.getState().doc.apply('Paint 2', (w) => withTile(w, 0, 6, 5, E.SOLID, 0x0e))).toBe(true)
    expect(store.getState().history.past).toHaveLength(2)
  })
})

describe('read-only tab: metadata edits (r1-5)', () => {
  const lockAs = (store: ReturnType<typeof storeWith>, lock: 'owner' | 'readonly', currentKey: string | null = 'k') =>
    store.setState((s) => ({ files: { ...s.files, lock, currentKey } }))

  it('refuses the author metadata edits (Ignore, line suppressions, map layout, favourites, templates) with the lock HUD', () => {
    const store = storeWith()
    lockAs(store, 'readonly')
    const m0 = store.getState().doc.meta
    store.getState().validation.ignore('v|S-X|warn|1|2|3,4')
    expect(store.getState().doc.meta).toBe(m0)
    expect(store.getState().view.hud).toMatchObject({ text: HUD_EDIT_LOCKED, kind: 'refusal' })
    store.getState().view.clearHud()
    const edits: Array<(m: EditorMeta) => EditorMeta> = [
      (m) => ({ ...m, suppressions: ['oop:1:2:L65:abc'] }),
      (m) => ({ ...m, atlasPositions: { 1: { x: 999, y: 999 } } }),
      (m) => ({ ...m, atlasPositions: {} }),
      (m) => ({ ...m, favourites: [E.LION] }),
      (m) => ({ ...m, elementTemplates: { [E.LION]: { cycle: 2, p1: 1, p2: 0, p3: 0, stepX: 0, stepY: 0 } } }),
    ]
    for (const fn of edits) {
      expect(store.getState().doc.setMeta(fn)).toBe(false)
      expect(store.getState().doc.meta).toBe(m0)
      expect(store.getState().view.hud?.text).toBe(HUD_EDIT_LOCKED)
      store.getState().view.clearHud()
    }
  })

  it('lets volatile metadata through quietly, and allows everything once the tab owns the world', () => {
    const store = storeWith()
    lockAs(store, 'readonly')
    expect(store.getState().doc.setMeta((m) => ({ ...m, recentElements: [E.GEM] }))).toBe(true)
    expect(store.getState().doc.meta.recentElements).toEqual([E.GEM])
    expect(store.getState().doc.setMeta((m) => ({ ...m, playtestOptions: null, origin: { fileName: 'A.ZZT', mode: 'clean' } }))).toBe(true)
    expect(store.getState().doc.meta.origin.fileName).toBe('A.ZZT')
    expect(store.getState().view.hud).toBeNull()
    lockAs(store, 'owner')
    store.getState().validation.ignore('v|S-X|warn|1|2|3,4')
    expect(store.getState().doc.meta.ignoredDiagnostics).toEqual(['v|S-X|warn|1|2|3,4'])
    expect(store.getState().doc.setMeta((m) => ({ ...m, atlasPositions: { 1: { x: 5, y: 6 } } }))).toBe(true)
    expect(store.getState().doc.meta.atlasPositions).toEqual({ 1: { x: 5, y: 6 } })
  })
})

describe('Home: the detached world does not change (r1-9)', () => {
  it('apply and begin refuse quietly on Home and work again in the editor', () => {
    const store = storeWith()
    store.getState().view.setScreen('home')
    const s0 = store.getState()
    expect(s0.doc.apply('Paint', (w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))).toBe(false)
    expect(store.getState().doc.begin('Draw')).toBe(false)
    expect(store.getState().doc.txn).toBeNull()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      store.getState().doc.update((w) => withTile(w, 0, 6, 5, E.SOLID, 0x0e))
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
    const s1 = store.getState()
    expect(s1.doc.world).toBe(s0.doc.world)
    expect(s1.doc.rev).toBe(s0.doc.rev)
    expect(s1.history.past).toHaveLength(0)
    expect(s1.view.hud).toBeNull()
    store.getState().view.setScreen('editor')
    expect(store.getState().doc.apply('Paint', (w) => withTile(w, 0, 5, 5, E.SOLID, 0x0e))).toBe(true)
  })

  it("a toast action clicked after going Home (Duplicate board's 'Keep them') changes nothing; leaving the editor dismisses such toasts", () => {
    let w = worldWithBoards(3)
    const exits = w.boards[1].info.exits.slice()
    exits[3] = 2
    w = { ...w, boards: w.boards.map((b, i) => (i === 1 ? { ...b, info: { ...b.info, exits } } : b)) }
    const store = storeWith(w)
    store.getState().editor.switchBoard(1)
    expect(duplicateBoardAt(store.getState, 1).ok).toBe(true)
    const toast = store.getState().view.toasts.find((t) => t.actions?.some((a) => a.label === 'Keep them'))
    const keep = toast?.actions?.find((a) => a.label === 'Keep them')?.run
    expect(keep).toBeDefined()
    store.getState().view.toast({ message: 'Deleted', actions: [{ label: 'Undo', commandId: 'edit.undo' }] })
    store.getState().view.setScreen('home')
    expect(store.getState().view.toasts.map((t) => t.message)).toEqual(['Deleted'])
    const s0 = store.getState()
    keep?.()
    expect(store.getState().doc.world).toBe(s0.doc.world)
    expect(store.getState().history.past).toHaveLength(s0.history.past.length)
  })
})
