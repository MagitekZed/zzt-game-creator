import { afterEach, describe, expect, it, vi } from 'vitest'
import { E, EDITOR_COLORS, EDITOR_PATTERNS, editorPlacementColor, getElement } from '../../core/elements'
import { storeWith, tileAt, withStat, withTile, worldWithBoards } from '../testUtils'
import {
  DEFAULT_CHOICE,
  brushKey,
  choiceFromByte,
  choiceToByte,
  deriveBrushColour,
  floatClippedCells,
  floodMask,
  installEditorServices,
  isCoreClip,
  pickFromTile,
  promptFieldsFor,
  pushSlot,
  rectSelection,
  similarMask,
  textElementForFg,
} from './editor'
import type { FloatOps } from './editor'
import type { Brush, ChoiceColour } from '../types'

const choice = (fg: number, bg = 0, blink = false): ChoiceColour => ({ fg, bg, blink })

describe('deriveBrushColour (UI-SPEC §6.1)', () => {
  it('matches ZZT EditorLoop (editorPlacementColor) for every element and ZZT editor colour', () => {
    for (let id = 0; id <= 53; id++) {
      if (id === E.EMPTY || id === E.PLAYER || (id >= 47 && id <= 53) || !getElement(id).defined) continue
      for (const fg of EDITOR_COLORS) {
        expect(deriveBrushColour(id, choice(fg), true)).toBe(editorPlacementColor(id, fg))
      }
    }
  })

  it('$FF elements: choice fg on black, background and blink ignored', () => {
    expect(deriveBrushColour(E.SOLID, choice(12, 3, true), true)).toBe(0x0c)
    expect(deriveBrushColour(E.KEY, choice(1), true)).toBe(0x01)
  })

  it('$FE elements: white on (fg & 7)', () => {
    expect(deriveBrushColour(E.DOOR, choice(9), true)).toBe(0x1f)
    expect(deriveBrushColour(E.DOOR, choice(1), true)).toBe(0x1f)
    expect(deriveBrushColour(E.PASSAGE, choice(14), true)).toBe(0x6f)
    expect(deriveBrushColour(E.PASSAGE, choice(0), true)).toBe(0x0f)
  })

  it('fixed colours stay fixed with ZZT colours on, exact choice with it off', () => {
    expect(deriveBrushColour(E.LION, choice(9), true)).toBe(0x0c)
    expect(deriveBrushColour(E.WATER, choice(9), true)).toBe(0xf9)
    expect(deriveBrushColour(E.LION, choice(9, 2, true), false)).toBe(0xa9)
    expect(deriveBrushColour(E.SOLID, choice(9, 2), false)).toBe(0x29)
  })

  it('player is always $1F; empty takes the exact choice; text stores the character', () => {
    expect(deriveBrushColour(E.PLAYER, choice(3, 4), true)).toBe(0x1f)
    expect(deriveBrushColour(E.PLAYER, choice(3, 4), false)).toBe(0x1f)
    expect(deriveBrushColour(E.EMPTY, choice(14, 1), true)).toBe(0x1e)
    expect(deriveBrushColour(E.TEXT_BLUE, choice(9), true, 65)).toBe(65)
  })

  it('text element from fg (§6.5)', () => {
    expect(textElementForFg(9)).toBe(E.TEXT_BLUE)
    expect(textElementForFg(15)).toBe(E.TEXT_WHITE)
    expect(textElementForFg(1)).toBe(E.TEXT_BLUE)
    expect(textElementForFg(6)).toBe(E.TEXT_YELLOW)
    expect(textElementForFg(0)).toBe(E.TEXT_WHITE)
    expect(textElementForFg(8)).toBe(E.TEXT_WHITE)
  })

  it('choice byte round trip', () => {
    expect(choiceToByte({ fg: 14, bg: 4, blink: true })).toBe(0xce)
    expect(choiceFromByte(0xce)).toEqual({ fg: 14, bg: 4, blink: true })
    expect(choiceToByte(DEFAULT_CHOICE)).toBe(0x0e)
  })
})

describe('editor.setElement', () => {
  it('derives colour and seeds the ZZT stat template', () => {
    const store = storeWith()
    store.getState().editor.setChoice(choice(9))
    store.getState().editor.setElement(E.DOOR)
    expect(store.getState().editor.brush).toMatchObject({ element: E.DOOR, colour: 0x1f, source: 'palette' })
    store.getState().editor.setElement(E.BEAR)
    expect(store.getState().editor.brush.colour).toBe(0x06)
    expect(store.getState().editor.brush.stat).toEqual({ cycle: 3, p1: 8, p2: 0, p3: 0, stepX: 0, stepY: 0 })
    store.getState().editor.setElement(E.SOLID)
    expect(store.getState().editor.brush.stat).toBeUndefined()
  })

  it('uses the world-remembered template when present', () => {
    const store = storeWith()
    const tpl = { cycle: 1, p1: 2, p2: 3, p3: 0, stepX: 1, stepY: 0 }
    store.getState().doc.setMeta((m) => ({ ...m, elementTemplates: { [E.LION]: tpl } }))
    store.getState().editor.setElement(E.LION)
    expect(store.getState().editor.brush.stat).toEqual(tpl)
  })

  it('text elements set the choice fg and keep a character', () => {
    const store = storeWith()
    store.getState().editor.setElement(E.TEXT_RED)
    expect(store.getState().editor.choice.fg).toBe(12)
    expect(store.getState().editor.brush).toMatchObject({ element: E.TEXT_RED, colour: 0x20, char: 0x20 })
    store.getState().editor.setChoice(choice(9))
    expect(store.getState().editor.brush.element).toBe(E.TEXT_BLUE)
  })

  it('re-derives when the choice colour or ZZT colours toggle changes', () => {
    const store = storeWith()
    store.getState().editor.setElement(E.LION)
    store.getState().editor.setChoice(choice(9, 1))
    expect(store.getState().editor.brush.colour).toBe(0x0c)
    store.getState().editor.toggleZztColours()
    expect(store.getState().editor.zztColours).toBe(false)
    expect(store.getState().editor.brush.colour).toBe(0x19)
  })

  it('auto-pushes palette brushes into the slots unless locked', () => {
    const store = storeWith()
    store.getState().editor.setElement(E.GEM)
    store.getState().editor.setElement(E.LION)
    expect(store.getState().editor.slots.slice(0, 2).map((b) => b?.element)).toEqual([E.LION, E.GEM])
    store.getState().editor.toggleSlotLock()
    store.getState().editor.setElement(E.TIGER)
    expect(store.getState().editor.slots[0]?.element).toBe(E.LION)
  })
})

describe('colour actions', () => {
  it('cycleFg: all 16 colours in Modern, 9–15 in the ZZT preset', () => {
    const store = storeWith()
    store.getState().editor.setChoice(choice(15))
    store.getState().editor.cycleFg(1)
    expect(store.getState().editor.choice.fg).toBe(0)
    store.getState().prefs.set('keymap', 'zzt')
    store.getState().editor.setChoice(choice(15))
    store.getState().editor.cycleFg(1)
    expect(store.getState().editor.choice.fg).toBe(9)
    store.getState().editor.cycleFg(-1)
    expect(store.getState().editor.choice.fg).toBe(15)
    store.getState().editor.setChoice(choice(3))
    store.getState().editor.cycleFg(1)
    expect(store.getState().editor.choice.fg).toBe(9)
  })

  it('cycleBg wraps 0–7; toggleBlink', () => {
    const store = storeWith()
    store.getState().editor.setChoice(choice(1, 7))
    store.getState().editor.cycleBg(1)
    expect(store.getState().editor.choice.bg).toBe(0)
    store.getState().editor.toggleBlink()
    expect(store.getState().editor.choice.blink).toBe(true)
  })

  it('swapColours: fg = old bg, bg = old fg & 7, toast when fg was bright', () => {
    const store = storeWith()
    store.getState().editor.setChoice(choice(12, 1))
    store.getState().editor.swapColours()
    expect(store.getState().editor.choice).toEqual({ fg: 1, bg: 4, blink: false })
    expect(store.getState().view.toasts.at(-1)?.message).toBe('Backgrounds can only use the 8 dark colours.')
  })
})

describe('slots and patterns', () => {
  it('pushSlot de-duplicates by content and caps at 10', () => {
    let slots: (Brush | null)[] = Array.from({ length: 10 }, () => null)
    const b = (element: number): Brush => ({ element, colour: 1, source: 'palette' })
    for (let i = 0; i < 12; i++) slots = pushSlot(slots, b(20 + i))
    expect(slots).toHaveLength(10)
    expect(slots[0]?.element).toBe(31)
    slots = pushSlot(slots, b(25))
    expect(slots[0]?.element).toBe(25)
    expect(slots.filter((s) => s?.element === 25)).toHaveLength(1)
    expect(brushKey({ element: 1, colour: 2, source: 'slot' })).toBe(brushKey({ element: 1, colour: 2, source: 'palette' }))
  })

  it('selectSlot picks patterns 1–5 in the derived colour and slots 6–0', () => {
    const store = storeWith()
    store.getState().editor.setChoice(choice(10))
    store.getState().editor.selectSlot(1)
    expect(store.getState().editor.brush).toMatchObject({ element: EDITOR_PATTERNS[1], colour: 0x0a, source: 'pattern' })
    expect(store.getState().editor.slotIndex).toBe(1)
    store.getState().editor.setElement(E.GEM)
    expect(store.getState().editor.slotIndex).toBe(-1)
    store.getState().editor.selectSlot(5)
    expect(store.getState().editor.brush).toMatchObject({ element: E.GEM, source: 'slot' })
    expect(store.getState().editor.slotIndex).toBe(5)
  })

  it('cycleSlot steps through patterns and filled slots (ZZT: 5 patterns + copied tile)', () => {
    const store = storeWith()
    store.getState().editor.setElement(E.GEM)
    store.getState().editor.setElement(E.KEY)
    store.getState().editor.selectSlot(4)
    store.getState().editor.cycleSlot(1)
    expect(store.getState().editor.slotIndex).toBe(5)
    store.getState().editor.cycleSlot(1)
    expect(store.getState().editor.slotIndex).toBe(6)
    store.getState().editor.cycleSlot(1)
    expect(store.getState().editor.slotIndex).toBe(0)
    store.getState().prefs.set('keymap', 'zzt')
    store.getState().editor.selectSlot(5)
    store.getState().editor.cycleSlot(1)
    expect(store.getState().editor.slotIndex).toBe(0)
  })

  it('acquire pushes the tile under the cursor even when locked', () => {
    const store = storeWith(withTile(worldWithBoards(1), 0, 30, 13, E.FOREST, 0x20))
    store.getState().editor.toggleSlotLock()
    store.getState().editor.setCursor(30, 13)
    store.getState().editor.acquire()
    expect(store.getState().editor.slots[0]).toMatchObject({ element: E.FOREST, colour: 0x20 })
  })
})

describe('pickTile (eyedropper)', () => {
  it('copies the tile, its stat template and code by value, and the colour', () => {
    let w = withTile(worldWithBoards(1), 0, 5, 5, E.OBJECT, 0x4e)
    w = withStat(w, 0, { x: 5, y: 5, cycle: 3, p1: 2, code: '@guard\r#end\r' })
    const store = storeWith(w)
    store.getState().editor.pickTile(5, 5)
    const e = store.getState().editor
    expect(e.brush).toMatchObject({ element: E.OBJECT, colour: 0x4e, source: 'eyedropper' })
    expect(e.brush.stat).toMatchObject({ cycle: 3, p1: 2, code: '@guard\r#end\r', codeSource: '#1 @guard' })
    expect(e.choice).toEqual({ fg: 14, bg: 4, blink: false })
    expect(e.slots[0]?.element).toBe(E.OBJECT)
  })

  it('reverses $FE colours: a blue door sets fg = bg | 8', () => {
    const store = storeWith(withTile(worldWithBoards(1), 0, 5, 5, E.DOOR, 0x1f))
    store.getState().editor.setChoice(choice(14, 2))
    store.getState().editor.pickTile(5, 5)
    expect(store.getState().editor.choice).toEqual({ fg: 9, bg: 2, blink: false })
    store.getState().editor.setElement(E.KEY)
    expect(store.getState().editor.brush.colour).toBe(0x09)
  })

  it('colourOnly keeps the brush element and re-derives', () => {
    const store = storeWith(withTile(worldWithBoards(1), 0, 5, 5, E.SOLID, 0x0b))
    store.getState().editor.setElement(E.NORMAL)
    store.getState().editor.pickTile(5, 5, { colourOnly: true })
    expect(store.getState().editor.brush).toMatchObject({ element: E.NORMAL, colour: 0x0b })
  })

  it('text tiles pick the character and text colour', () => {
    const picked = pickFromTile(withTile(worldWithBoards(1), 0, 5, 5, E.TEXT_GREEN, 65).boards[0], 5, 5, DEFAULT_CHOICE)
    expect(picked).toEqual({ brush: { element: E.TEXT_GREEN, colour: 65, char: 65 }, choice: { fg: 10, bg: 0, blink: false } })
  })
})

describe('selection', () => {
  it('rectSelection clamps and counts', () => {
    const sel = rectSelection({ x: 58, y: 24 }, { x: 70, y: 30 })
    expect(sel.bounds).toEqual({ x: 58, y: 24, w: 3, h: 2 })
    expect(sel.count).toBe(6)
  })

  it('flood-select uses ZZT matching (Empty matches any colour)', () => {
    let w = worldWithBoards(1)
    w = withTile(w, 0, 10, 10, E.EMPTY, 0x1e)
    const board = w.boards[0]
    const zzt = floodMask(board, 10, 11)
    let count = 0
    for (const v of zzt) count += v
    // Interior 58 × 23 minus the player tile.
    expect(count).toBe(58 * 23 - 1)
    const w2 = withTile(withTile(w, 0, 5, 5, E.SOLID, 1), 0, 6, 5, E.SOLID, 2)
    const solid = floodMask(w2.boards[0], 5, 5, 'zzt')
    expect(solid.reduce((a, b) => a + b, 0)).toBe(1)
    const element = floodMask(w2.boards[0], 5, 5, 'sameElement')
    expect(element.reduce((a, b) => a + b, 0)).toBe(2)
  })

  it('selectSimilar selects same element + colour across the board; selectFlood stores a selection', () => {
    const w = withTile(withTile(worldWithBoards(1), 0, 5, 5, E.GEM, 9), 0, 40, 20, E.GEM, 9)
    expect(similarMask(w.boards[0], 5, 5).reduce((a, b) => a + b, 0)).toBe(2)
    const store = storeWith(w)
    store.getState().editor.selectSimilar(5, 5)
    expect(store.getState().editor.selection?.count).toBe(2)
    expect(store.getState().editor.selection?.bounds).toEqual({ x: 5, y: 5, w: 36, h: 16 })
    store.getState().editor.clearSelection()
    expect(store.getState().editor.selection).toBeNull()
  })
})

describe('navigation', () => {
  it('switchBoard remembers the cursor per board and tracks the last board', () => {
    const store = storeWith(worldWithBoards(3))
    store.getState().editor.setCursor(5, 6)
    store.getState().editor.switchBoard(2, { via: 'nav' })
    expect(store.getState().editor.cursor).toEqual({ x: 30, y: 12 })
    expect(store.getState().editor.lastSwitch?.via).toBe('nav')
    store.getState().editor.setCursor(7, 8)
    store.getState().editor.goLastBoard()
    expect(store.getState().editor.boardIndex).toBe(0)
    expect(store.getState().editor.cursor).toEqual({ x: 5, y: 6 })
    expect(store.getState().editor.lastBoardIndex).toBe(2)
    expect(store.getState().doc.meta.cursorByBoard[2]).toEqual({ x: 7, y: 8 })
    expect(store.getState().editor.switchBoard(9)).toBe(false)
  })

  it('moveCursor clamps to the board and the inspector follows (unless pinned)', () => {
    const store = storeWith()
    store.getState().editor.setCursor(59, 1)
    store.getState().editor.moveCursor(5, -3)
    expect(store.getState().editor.cursor).toEqual({ x: 60, y: 1 })
    expect(store.getState().editor.inspected).toEqual({ boardIndex: 0, x: 60, y: 1 })
    store.getState().editor.pinInspector(true)
    store.getState().editor.moveCursor(-1, 0)
    expect(store.getState().editor.inspected).toEqual({ boardIndex: 0, x: 60, y: 1 })
  })

  it('text mode: the caret follows the cursor and keeps its start column', () => {
    const store = storeWith()
    store.getState().editor.setCursor(10, 4)
    store.getState().editor.setMode('text')
    store.getState().editor.moveCursor(3, 0)
    expect(store.getState().editor.textCaret).toEqual({ x: 13, y: 4, startX: 10 })
    store.getState().editor.setTool('pencil')
    store.getState().editor.setTool('text')
    store.getState().editor.setTool('fill')
    expect(store.getState().editor.mode).toBe('normal')
    expect(store.getState().editor.textCaret).toBeNull()
  })
})

describe('placement prompt protocol', () => {
  const placeLion = (store: ReturnType<typeof storeWith>) => {
    store.getState().doc.begin('Place Lion')
    store.getState().doc.update((w) => withStat(withTile(w, 0, 5, 5, E.LION, 0x0c), 0, { x: 5, y: 5, cycle: 2, p1: 4 }))
    store.getState().editor.startPrompt({ boardIndex: 0, x: 5, y: 5 })
  }

  it('fields follow ZZT order from the prompt names', () => {
    expect(promptFieldsFor(E.LION)).toEqual(['p1'])
    expect(promptFieldsFor(E.TIGER)).toEqual(['p1', 'p2', 'bulletType'])
    expect(promptFieldsFor(E.OBJECT)).toEqual(['p1', 'code'])
    expect(promptFieldsFor(E.PASSAGE)).toEqual(['board'])
    expect(promptFieldsFor(E.SOLID)).toEqual([])
  })

  it('advancing through every field commits one history entry', () => {
    const store = storeWith()
    placeLion(store)
    expect(store.getState().editor.placementPrompt).toMatchObject({ element: E.LION, step: 0 })
    // An inspector edit during the prompt folds into the placement.
    store.getState().doc.apply('Set intelligence', (w) => {
      const b = w.boards[0]
      const stats = b.stats.map((s, i) => (i === 1 ? { ...s, p1: 7 } : s))
      return { ...w, boards: [{ ...b, stats }] }
    })
    expect(store.getState().doc.txn).not.toBeNull()
    store.getState().editor.advancePrompt()
    expect(store.getState().editor.placementPrompt).toBeNull()
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Place Lion'])
    expect(store.getState().doc.world.boards[0].stats[1].p1).toBe(7)
  })

  it('cancelPrompt removes the placed stat and adds no history', () => {
    const store = storeWith()
    const w0 = store.getState().doc.world
    placeLion(store)
    store.getState().editor.cancelPrompt()
    expect(store.getState().doc.world).toBe(w0)
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('an element without prompt fields commits at once', () => {
    const store = storeWith()
    store.getState().doc.begin('Place Ammo')
    store.getState().doc.update((w) => withTile(w, 0, 5, 5, E.AMMO, 3))
    store.getState().editor.startPrompt({ boardIndex: 0, x: 5, y: 5 })
    expect(store.getState().editor.placementPrompt).toBeNull()
    expect(store.getState().history.past).toHaveLength(1)
  })

  it('a refused placement in a read-only tab opens no prompt (§15.3)', () => {
    const store = storeWith(withStat(withTile(worldWithBoards(1), 0, 5, 5, E.LION, 0x0c), 0, { x: 5, y: 5, cycle: 2, p1: 4 }))
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly', currentKey: 'k' } }))
    const w0 = store.getState().doc.world
    placeLion(store)
    expect(store.getState().editor.placementPrompt).toBeNull()
    expect(store.getState().doc.txn).toBeNull()
    expect(store.getState().doc.world).toBe(w0)
  })
})

describe('float protocol (with WP3-style floatOps)', () => {
  let restore: (() => void) | null = null
  afterEach(() => {
    restore?.()
    restore = null
  })

  const ops: FloatOps = {
    copy: (_board, sel) => ({ w: sel.bounds?.w ?? 0, h: sel.bounds?.h ?? 0 }),
    lift: (board, sel) => {
      const elements = board.elements.slice()
      for (let i = 0; i < elements.length; i++) if (sel.mask[i]) elements[i] = E.EMPTY
      return { ...board, elements }
    },
    stamp: (board, f) => {
      const elements = board.elements.slice()
      for (let y = 0; y < f.clip.h; y++) for (let x = 0; x < f.clip.w; x++) elements[(f.y + y - 1) * 60 + (f.x + x - 1)] = E.GEM
      return { board: { ...board, elements }, label: `Move ${f.clip.w}×${f.clip.h}`, messages: ['moved'] }
    },
  }

  it('lift → move → commit makes one undoable entry', () => {
    restore = installEditorServices({ floatOps: ops })
    const store = storeWith(withTile(worldWithBoards(1), 0, 10, 10, E.SOLID, 1))
    const w0 = store.getState().doc.world
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 11, y: 10 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    expect(store.getState().editor.float).toMatchObject({ x: 10, y: 10, origin: 'move' })
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.EMPTY)
    store.getState().editor.moveFloat(2, 1)
    expect(store.getState().editor.float).toMatchObject({ x: 12, y: 11 })
    expect(store.getState().editor.commitFloat()).toBe(true)
    expect(store.getState().editor.float).toBeNull()
    expect(tileAt(store.getState().doc.world, 0, 12, 11).element).toBe(E.GEM)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Move 2×1'])
    expect(store.getState().view.toasts.at(-1)?.message).toBe('moved')
    store.getState().history.undo()
    expect(store.getState().doc.world).toBe(w0)
  })

  it('a refused stamp keeps the float and shows the HUD', () => {
    restore = installEditorServices({ floatOps: { ...ops, stamp: () => ({ refused: 'Needs 12 stats · 4 free' }) } })
    const store = storeWith()
    expect(store.getState().editor.pasteFloat({ w: 3, h: 2 }, { at: { x: 59, y: 25 } })).toBe(true)
    // 3×2 at (59,25): only (59,25) and (60,25) are on the board.
    expect(store.getState().editor.float).toMatchObject({ x: 59, y: 25, clipped: 4 })
    expect(store.getState().editor.commitFloat()).toBe(false)
    expect(store.getState().editor.float).not.toBeNull()
    expect(store.getState().view.hud).toMatchObject({ text: 'Needs 12 stats · 4 free', kind: 'refusal' })
    expect(store.getState().editor.cancelFloat()).toBe(true)
    expect(store.getState().doc.txn).toBeNull()
  })

  it('implicit seals never orphan a refused move float: the lift is cancelled byte-exactly (review fix)', () => {
    restore = installEditorServices({ floatOps: { ...ops, stamp: () => ({ refused: 'Needs 12 stats · 4 free' }) } })
    const store = storeWith(withTile(worldWithBoards(2), 0, 10, 10, E.SOLID, 1))
    const w0 = store.getState().doc.world
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 11, y: 10 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.EMPTY)
    // A new document change seals the float: the refused stamp must not commit the lift alone.
    store.getState().doc.apply('Paint', (w) => withTile(w, 0, 1, 1, E.WATER, 0x9f))
    let s = store.getState()
    expect(s.editor.float).toBeNull()
    expect(s.doc.txn).toBeNull()
    expect(tileAt(s.doc.world, 0, 10, 10).element).toBe(E.SOLID)
    expect(s.history.past.map((e) => e.label)).toEqual(['Paint'])
    expect(s.history.past[0].world).toBe(w0)
    // Same for a board switch and a tool switch.
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 10, y: 10 }))
    store.getState().editor.liftFloat()
    store.getState().editor.switchBoard(1)
    s = store.getState()
    expect(s.editor.float).toBeNull()
    expect(s.doc.txn).toBeNull()
    expect(tileAt(s.doc.world, 0, 10, 10).element).toBe(E.SOLID)
    store.getState().editor.switchBoard(0)
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 10, y: 10 }))
    store.getState().editor.liftFloat()
    store.getState().editor.setTool('fill')
    expect(store.getState().editor.float).toBeNull()
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.SOLID)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Paint'])
  })

  it('lifting while a float is open lifts from the board with the float stamped (review fix)', () => {
    restore = installEditorServices({ floatOps: ops })
    const store = storeWith(withTile(worldWithBoards(1), 0, 10, 10, E.SOLID, 1))
    expect(store.getState().editor.pasteFloat({ w: 1, h: 1 }, { at: { x: 5, y: 5 } })).toBe(true)
    // WP3 may set a selection while floating (e.g. Select tool); a new lift must keep the stamped tile.
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 10, y: 10 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    expect(tileAt(store.getState().doc.world, 0, 5, 5).element).toBe(E.GEM)
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.EMPTY)
    expect(store.getState().editor.float).toMatchObject({ origin: 'move', x: 10, y: 10 })
  })

  it('without floatOps lift/paste do nothing', () => {
    restore = installEditorServices({ floatOps: undefined })
    const store = storeWith()
    store.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 3, y: 3 }))
    expect(store.getState().editor.liftFloat()).toBe(false)
    expect(store.getState().editor.pasteFloat({ w: 1, h: 1 })).toBe(false)
  })

  it('default CORE_FLOAT_OPS: move a lion with core copyRegion / deleteRegion / pasteClip', () => {
    let w = withTile(worldWithBoards(1), 0, 10, 10, E.LION, 0x0c)
    w = withStat(w, 0, { x: 10, y: 10, cycle: 2, p1: 5 })
    const store = storeWith(w)
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 10, y: 10 }))
    expect(store.getState().editor.liftFloat()).toBe(true)
    expect(isCoreClip(store.getState().editor.float?.clip ?? { w: 0, h: 0 })).toBe(true)
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.EMPTY)
    expect(store.getState().doc.world.boards[0].stats).toHaveLength(1)
    store.getState().editor.moveFloat(3, 0)
    expect(store.getState().editor.commitFloat()).toBe(true)
    const b = store.getState().doc.world.boards[0]
    expect(tileAt(store.getState().doc.world, 0, 13, 10)).toEqual({ element: E.LION, color: 0x0c })
    expect(b.stats).toHaveLength(2)
    expect(b.stats[1]).toMatchObject({ x: 13, y: 10, p1: 5, cycle: 2 })
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Move 1×1 (1 stat)'])
    store.getState().history.undo()
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.LION)
  })

  it('default CORE_FLOAT_OPS: duplicate offsets +1,+1 and pastes a copy', () => {
    const store = storeWith(withTile(worldWithBoards(1), 0, 10, 10, E.GEM, 0x09))
    store.getState().editor.setSelection(rectSelection({ x: 10, y: 10 }, { x: 10, y: 10 }))
    store.getState().editor.liftFloat({ copy: true })
    expect(store.getState().editor.float).toMatchObject({ x: 11, y: 11, origin: 'duplicate' })
    store.getState().editor.commitFloat()
    expect(tileAt(store.getState().doc.world, 0, 10, 10).element).toBe(E.GEM)
    expect(tileAt(store.getState().doc.world, 0, 11, 11).element).toBe(E.GEM)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Duplicate 1×1'])
  })

  it('floats stay at least one cell on the board', () => {
    expect(floatClippedCells(-1, 1, 3, 1)).toBe(2)
    restore = installEditorServices({ floatOps: ops })
    const store = storeWith()
    store.getState().editor.pasteFloat({ w: 4, h: 4 }, { at: { x: 2, y: 2 } })
    store.getState().editor.moveFloat(-50, -50)
    expect(store.getState().editor.float).toMatchObject({ x: -2, y: -2, clipped: 15 })
  })

  it('cancelling a move, duplicate or paste brings the selection back; committing does not (review fix, §4.3)', () => {
    restore = installEditorServices({ floatOps: ops })
    const store = storeWith(withTile(worldWithBoards(1), 0, 20, 15, E.SOLID, 1))
    const w0 = store.getState().doc.world
    const sel = rectSelection({ x: 20, y: 15 }, { x: 26, y: 19 })
    for (const copy of [false, true]) {
      store.getState().editor.setSelection(sel)
      expect(store.getState().editor.liftFloat({ copy })).toBe(true)
      expect(store.getState().editor.selection).toBeNull()
      store.getState().editor.moveFloat(6, 1)
      expect(store.getState().editor.cancelFloat()).toBe(true)
      expect(store.getState().doc.world).toBe(w0)
      expect(store.getState().editor.selection).toBe(sel)
    }
    // Paste: the selection held before pasting comes back; none before → none after.
    expect(store.getState().editor.pasteFloat({ w: 1, h: 1 }, { at: { x: 4, y: 4 } })).toBe(true)
    store.getState().editor.cancelFloat()
    expect(store.getState().editor.selection).toBe(sel)
    store.getState().editor.clearSelection()
    store.getState().editor.pasteFloat({ w: 1, h: 1 }, { at: { x: 4, y: 4 } })
    store.getState().editor.cancelFloat()
    expect(store.getState().editor.selection).toBeNull()
    // Undo cancels a float the same way (Ctrl+Z on a float).
    store.getState().editor.setSelection(sel)
    store.getState().editor.liftFloat()
    store.getState().history.undo()
    expect(store.getState().editor.selection).toBe(sel)
    // A selection made while floating wins; a committed float leaves no selection.
    store.getState().editor.liftFloat()
    const other = rectSelection({ x: 40, y: 3 }, { x: 41, y: 3 })
    store.getState().editor.setSelection(other)
    store.getState().editor.cancelFloat()
    expect(store.getState().editor.selection).toBe(other)
    store.getState().editor.setSelection(sel)
    store.getState().editor.liftFloat()
    expect(store.getState().editor.commitFloat()).toBe(true)
    expect(store.getState().editor.selection).toBeNull()
  })

  it('a read-only tab (world open in another tab) refuses lift and paste: no float, selection kept (§15.3)', () => {
    restore = installEditorServices({ floatOps: ops })
    const store = storeWith(withTile(worldWithBoards(1), 0, 10, 10, E.SOLID, 1))
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly', currentKey: 'k' } }))
    const w0 = store.getState().doc.world
    const sel = rectSelection({ x: 10, y: 10 }, { x: 11, y: 10 })
    store.getState().editor.setSelection(sel)
    expect(store.getState().editor.liftFloat()).toBe(false)
    expect(store.getState().editor.liftFloat({ copy: true })).toBe(false)
    expect(store.getState().editor.pasteFloat({ w: 1, h: 1 }, { at: { x: 4, y: 4 } })).toBe(false)
    const s = store.getState()
    expect(s.editor.float).toBeNull()
    expect(s.editor.selection).toBe(sel)
    expect(s.doc.txn).toBeNull()
    expect(s.doc.world).toBe(w0)
    expect(s.view.hud?.kind).toBe('refusal')
  })

  it('switching tools commits a float', () => {
    restore = installEditorServices({ floatOps: ops })
    const store = storeWith()
    store.getState().editor.pasteFloat({ w: 1, h: 1 }, { at: { x: 4, y: 4 } })
    store.getState().editor.setTool('fill')
    expect(store.getState().editor.float).toBeNull()
    expect(tileAt(store.getState().doc.world, 0, 4, 4).element).toBe(E.GEM)
  })
})

describe('misc', () => {
  it('setSelection ignores empty selections; leader and inspect pin', () => {
    const store = storeWith()
    store.getState().editor.setSelection({ mask: new Uint8Array(1500), bounds: null, count: 0 })
    expect(store.getState().editor.selection).toBeNull()
    store.getState().editor.setLeader('O')
    expect(store.getState().editor.leader).toBe('O')
    store.getState().editor.inspect({ boardIndex: 0, x: 1, y: 1 })
    store.getState().editor.pinInspector(true)
    store.getState().editor.inspect({ boardIndex: 0, x: 2, y: 2 }, { auto: true })
    expect(store.getState().editor.inspected).toEqual({ boardIndex: 0, x: 1, y: 1 })
  })

  it('setToolOption / setModality', () => {
    const store = storeWith()
    store.getState().editor.setToolOption('fillMode', 'sameElement')
    expect(store.getState().editor.toolOptions.fillMode).toBe('sameElement')
    store.getState().editor.setModality('mouse')
    expect(store.getState().editor.modality).toBe('mouse')
    vi.restoreAllMocks()
  })
})
