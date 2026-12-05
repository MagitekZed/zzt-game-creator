import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { statAt } from '../../core/ops'
import type { AppStore } from '../../state/store'
import { storeWith, tileAt } from '../../state/testUtils'
import { paletteStore } from './paletteStore'
import {
  ELEMENT_DRAG_TYPE,
  RECENT_ELEMENT_COUNT,
  armMovePlayer,
  boardGainedElement,
  cancelMovePlayer,
  chooseAndPlace,
  chooseElement,
  dropElementAt,
  installRecentTracker,
  isMovePlayerArmed,
  moveFavourite,
  movePlayerAt,
  placeBrushAt,
  pushRecent,
  readElementDrag,
  toggleFavourite,
} from './placement'

let store: AppStore
const get = () => store.getState()

beforeEach(() => {
  store = storeWith()
  store.getState().editor.setCursor(10, 5)
})

afterEach(() => {
  cancelMovePlayer()
})

describe('placing from the palette (§9.1 double-click / Shift+Enter)', () => {
  it('places the brush at the keyboard cursor as one undoable change', () => {
    chooseAndPlace(get, E.SOLID)
    expect(tileAt(get().doc.world, 0, 10, 5)).toEqual({ element: E.SOLID, color: 0x0e })
    expect(get().history.past).toHaveLength(1)
    expect(get().history.past[0].label).toBe('Place Solid')
    get().history.undo()
    expect(tileAt(get().doc.world, 0, 10, 5).element).toBe(E.EMPTY)
  })

  it('creates a stat for stat elements and inspects it', () => {
    chooseAndPlace(get, E.LION)
    const board = get().doc.world.boards[0]
    expect(tileAt(get().doc.world, 0, 10, 5)).toEqual({ element: E.LION, color: 0x0c })
    expect(board.stats).toHaveLength(2)
    expect(board.stats[1]).toMatchObject({ x: 10, y: 5, cycle: 2, p1: 4 })
    expect(get().editor.inspected).toEqual({ boardIndex: 0, x: 10, y: 5, statIndex: 1 })
  })

  it('Essentials: a Passage opens the destination prompt like an F-menu placement (§10.4)', () => {
    expect(get().prefs.placementPrompts).toBe('essentials')
    expect(chooseAndPlace(get, E.PASSAGE)).toBe(true)
    expect(get().editor.placementPrompt).toMatchObject({ element: E.PASSAGE })
    expect(get().doc.txn).not.toBeNull()
    get().editor.acceptPrompt()
    expect(tileAt(get().doc.world, 0, 10, 5).element).toBe(E.PASSAGE)
    expect(get().history.past).toHaveLength(1)
  })

  it('Essentials: an Object is inspected with the "Enter to write its program" hint and honours "Open code after placing"', () => {
    chooseAndPlace(get, E.OBJECT)
    expect(get().editor.placementPrompt).toBeNull()
    expect(get().view.hud?.text).toContain('Enter to write its program')
    expect(get().code.panelOpen).toBe(false)
    get().prefs.set('openCodeAfterPlacing', true)
    get().editor.setCursor(11, 5)
    chooseAndPlace(get, E.OBJECT)
    const si = statAt(get().doc.world.boards[0], 11, 5)
    expect(get().code.buffers.some((b) => b.boardIndex === 0 && b.statIndex === si)).toBe(true)
  })

  it('Always: elements without prompt fields are placed without a prompt (shared rule set)', () => {
    get().prefs.set('placementPrompts', 'always')
    chooseAndPlace(get, E.BOMB)
    expect(get().editor.placementPrompt).toBeNull()
    expect(tileAt(get().doc.world, 0, 10, 5).element).toBe(E.BOMB)
    expect(get().doc.txn).toBeNull()
  })

  it('repainting an identical tile is a no-op without history (§7.0.7)', () => {
    chooseAndPlace(get, E.LION)
    const board = get().doc.world.boards[0]
    expect(chooseAndPlace(get, E.LION)).toBe(false)
    expect(get().doc.world.boards[0]).toBe(board)
    expect(get().history.past).toHaveLength(1)
  })

  it('binds copies of a code brush with "Share code between copies (bind)"', () => {
    const code = '@guard\r:touch\r#say hi\r#end\r'
    get().editor.setBrush(
      { element: E.OBJECT, colour: 0x0e, stat: { cycle: 3, p1: 1, p2: 0, p3: 0, stepX: 0, stepY: 0, code, shareCode: true } },
      'default',
    )
    get().prefs.set('placementPrompts', 'never')
    expect(placeBrushAt(get, { x: 5, y: 20 })).toBe(true)
    expect(placeBrushAt(get, { x: 7, y: 20 })).toBe(true)
    const b = get().doc.world.boards[0]
    const first = statAt(b, 5, 20)
    const second = statAt(b, 7, 20)
    expect(b.stats[first].code).toBe(code)
    expect(b.stats[second].bindIndex).toBe(first)
    expect(b.stats[second].code).toBe('')
  })

  it('opens the placement prompt in the "Always" setting', () => {
    get().prefs.set('placementPrompts', 'always')
    chooseAndPlace(get, E.LION)
    expect(get().editor.placementPrompt?.element).toBe(E.LION)
    expect(get().doc.txn).not.toBeNull()
    get().editor.cancelPrompt()
    expect(tileAt(get().doc.world, 0, 10, 5).element).toBe(E.EMPTY)
    expect(get().history.past).toHaveLength(0)
  })

  it('refuses the player cell with a HUD message', () => {
    get().editor.setCursor(30, 12)
    expect(chooseAndPlace(get, E.SOLID)).toBe(false)
    expect(get().view.hud?.kind).toBe('refusal')
    expect(get().history.past).toHaveLength(0)
  })

  it('moves the player with a Player brush', () => {
    get().editor.setBrush({ element: E.PLAYER, colour: 0x1f }, 'default')
    expect(placeBrushAt(get)).toBe(true)
    expect(get().doc.world.boards[0].stats[0]).toMatchObject({ x: 10, y: 5 })
    expect(get().history.past[0].label).toBe('Move player')
  })

  it('the Player row (double-click / Shift+Enter) moves the player and keeps the brush', () => {
    get().editor.setElement(E.GEM)
    expect(chooseAndPlace(get, E.PLAYER)).toBe(true)
    expect(get().doc.world.boards[0].stats[0]).toMatchObject({ x: 10, y: 5 })
    expect(get().editor.brush.element).toBe(E.GEM)
    expect(movePlayerAt(get)).toBe(false) // already there: no-op
    expect(get().history.past).toHaveLength(1)
  })

  it('choosing a text style switches to the Text tool', () => {
    chooseElement(get, 50)
    expect(get().editor.brush.element).toBe(50)
    expect(get().editor.choice.fg).toBe(12)
    expect(get().editor.tool).toBe('text')
  })
})

describe('drag and drop', () => {
  it('reads the palette drag type', () => {
    const dt = { types: [ELEMENT_DRAG_TYPE, 'text/plain'], getData: (t: string) => (t === ELEMENT_DRAG_TYPE ? '41' : 'Lion') }
    expect(readElementDrag(dt)).toBe(41)
    expect(readElementDrag({ types: ['text/plain'], getData: () => 'x' })).toBeNull()
    expect(readElementDrag(null)).toBeNull()
  })

  it('drops an element on a cell: cursor, brush (pushed to the slots) and placement', () => {
    expect(dropElementAt(get, E.GEM, 20, 8)).toBe(true)
    expect(tileAt(get().doc.world, 0, 20, 8).element).toBe(E.GEM)
    expect(get().editor.cursor).toEqual({ x: 20, y: 8 })
    expect(get().editor.brush).toMatchObject({ element: E.GEM, source: 'drop' })
    expect(get().editor.slots[0]?.element).toBe(E.GEM)
  })

  it('a dropped Passage gets the Essentials destination prompt; a dropped Player row moves the player', () => {
    expect(dropElementAt(get, E.PASSAGE, 20, 8)).toBe(true)
    expect(get().editor.placementPrompt).toMatchObject({ element: E.PASSAGE })
    get().editor.acceptPrompt()
    expect(dropElementAt(get, E.PLAYER, 3, 3)).toBe(true)
    expect(get().doc.world.boards[0].stats[0]).toMatchObject({ x: 3, y: 3 })
    expect(get().editor.brush.element).toBe(E.PASSAGE)
  })

  it('refuses Unsafe elements outside Expert mode', () => {
    expect(dropElementAt(get, E.MONITOR, 20, 8)).toBe(false)
    expect(tileAt(get().doc.world, 0, 20, 8).element).toBe(E.EMPTY)
  })
})

describe('favourites', () => {
  it('toggles and reorders without history', () => {
    toggleFavourite(get, E.LION)
    toggleFavourite(get, E.GEM)
    toggleFavourite(get, E.SOLID)
    expect(get().doc.meta.favourites).toEqual([E.LION, E.GEM, E.SOLID])
    moveFavourite(get, E.SOLID, 0)
    expect(get().doc.meta.favourites).toEqual([E.SOLID, E.LION, E.GEM])
    moveFavourite(get, E.SOLID, 9)
    expect(get().doc.meta.favourites).toEqual([E.LION, E.GEM, E.SOLID])
    toggleFavourite(get, E.GEM)
    expect(get().doc.meta.favourites).toEqual([E.LION, E.SOLID])
    expect(get().history.past).toHaveLength(0)
  })
})

describe('recent elements (last 12 placed)', () => {
  it('keeps a de-duplicated most-recent-first list', () => {
    expect(pushRecent([1, 2, 3], 2)).toEqual([2, 1, 3])
    expect(pushRecent(Array.from({ length: 12 }, (_, i) => i + 10), 5)).toHaveLength(RECENT_ELEMENT_COUNT)
  })

  it('detects placements by diff', () => {
    const before = get().doc.world.boards[0]
    chooseAndPlace(get, E.GEM)
    const after = get().doc.world.boards[0]
    expect(boardGainedElement(before, after, E.GEM)).toBe(true)
    expect(boardGainedElement(before, after, E.SOLID)).toBe(false)
  })

  it('tracks new edits, not undo or redo', () => {
    const off = installRecentTracker(store)
    chooseAndPlace(get, E.GEM)
    expect(get().doc.meta.recentElements).toEqual([E.GEM])
    get().editor.setCursor(11, 5)
    chooseAndPlace(get, E.SOLID)
    expect(get().doc.meta.recentElements).toEqual([E.SOLID, E.GEM])
    // Undo of the Solid then a different brush: undo/redo never count as placing.
    get().editor.setElement(E.GEM)
    get().history.undo()
    get().history.redo()
    expect(get().doc.meta.recentElements).toEqual([E.SOLID, E.GEM])
    // A stroke inside a transaction counts while it runs.
    get().editor.setElement(E.WATER)
    get().doc.begin('Draw')
    get().doc.update((w) => {
      const b = w.boards[0]
      const elements = b.elements.slice()
      elements[0] = E.WATER
      return { ...w, boards: [{ ...b, elements }, ...w.boards.slice(1)] }
    })
    expect(get().doc.meta.recentElements[0]).toBe(E.WATER)
    get().doc.commit()
    off()
  })
})

describe('move-player pointer (Player row)', () => {
  it('arms a Player brush and restores the brush after the player moved', () => {
    get().editor.setElement(E.LION)
    get().editor.setTool('fill')
    armMovePlayer(store)
    expect(isMovePlayerArmed()).toBe(true)
    expect(paletteStore.getState().movePlayerArmed).toBe(true)
    expect(get().editor.brush.element).toBe(E.PLAYER)
    expect(get().editor.tool).toBe('pencil')
    // WP3's pencil moves the player with the Player brush:
    placeBrushAt(get, { x: 12, y: 6 })
    expect(get().doc.world.boards[0].stats[0]).toMatchObject({ x: 12, y: 6 })
    expect(isMovePlayerArmed()).toBe(false)
    expect(get().editor.brush.element).toBe(E.LION)
    expect(get().editor.tool).toBe('fill')
    expect(get().editor.slots.some((s) => s?.element === E.PLAYER)).toBe(false)
  })

  it('Esc (cancel) restores without moving; picking another brush disarms', () => {
    get().editor.selectSlot(2)
    let closed = false
    armMovePlayer(store, {
      pushLayer: () => () => {
        closed = true
      },
    })
    expect(cancelMovePlayer()).toBe(true)
    expect(closed).toBe(true)
    expect(get().editor.brush.element).toBe(E.BREAKABLE)
    expect(get().editor.slotIndex).toBe(2)
    expect(get().doc.world.boards[0].stats[0]).toMatchObject({ x: 30, y: 12 })

    armMovePlayer(store)
    get().editor.setElement(E.GEM)
    expect(isMovePlayerArmed()).toBe(false)
    expect(get().editor.brush.element).toBe(E.GEM)
  })
})
