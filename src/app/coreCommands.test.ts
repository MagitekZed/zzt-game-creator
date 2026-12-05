import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from '../state/commands'
import { EXIT_EAST } from '../core/model'
import { storeWith, worldWithBoards } from '../state/testUtils'
import { installEditorServices, rectSelection } from '../state/slices/editor'
import { createKeyDispatcher } from '../ui/input/dispatcher'
import type { DispatchEvent } from '../ui/input/dispatcher'
import { EMPTY_TARGET } from '../ui/input/scope'
import { coreCommands, overlayCommandId, registerCoreCommands } from './coreCommands'
import { registerAll } from './registerAll'
import { E } from '../core/elements'
import { withTile } from '../state/testUtils'

function key(k: string, init: Partial<DispatchEvent> = {}): DispatchEvent {
  const code = /^[a-z]$/i.test(k) ? `Key${k.toUpperCase()}` : k
  return { key: k, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...init, preventDefault() {}, stopPropagation() {} }
}

function setup(world = worldWithBoards(3)) {
  const store = storeWith(world)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCoreCommands(registry)
  const d = createKeyDispatcher({ registry, getState: store.getState, describe: () => EMPTY_TARGET, markKey: () => {} })
  const press = (k: string, init: Partial<DispatchEvent> = {}) => {
    const e = key(k, init)
    return d.handleCapture(e) || d.handleBubble(e)
  }
  return { store, registry, press }
}

let restore: (() => void) | null = null
afterEach(() => {
  restore?.()
  restore = null
})

describe('core commands', () => {
  it('have unique ids and no key conflicts in any preset', () => {
    const ids = coreCommands().map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    const { registry } = setup()
    for (const p of ['modern', 'zzt', 'kevedit'] as const) expect(registry.conflicts(p)).toEqual([])
  })

  it('registerAll registers the core commands and every WP stub without errors', () => {
    const store = storeWith()
    const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
    registerAll(registry)
    expect(registry.has('edit.undo')).toBe(true)
    expect(registry.has('view.commandPalette')).toBe(true)
  })

  it('Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo and redo', () => {
    const { store, press } = setup()
    store.getState().doc.apply('Paint', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    expect(press('z', { ctrlKey: true })).toBe(true)
    expect(store.getState().history.past).toHaveLength(0)
    expect(press('Z', { ctrlKey: true, shiftKey: true })).toBe(true)
    expect(store.getState().history.past).toHaveLength(1)
    store.getState().history.undo()
    expect(press('y', { ctrlKey: true })).toBe(true)
    expect(store.getState().history.past).toHaveLength(1)
  })

  it('on Home, Ctrl+Z / Ctrl+Y and history jumps are disabled: the detached world is not changed (review fix)', () => {
    const { store, registry, press } = setup()
    store.getState().doc.apply('Paint', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    store.getState().doc.apply('Paint 2', (w) => withTile(w, 0, 4, 3, E.SOLID, 1))
    store.getState().history.undo()
    store.getState().view.setScreen('home')
    const s0 = store.getState()
    expect(registry.isEnabled('edit.undo')).toBe(false)
    expect(registry.isEnabled('edit.redo')).toBe(false)
    expect(registry.isEnabled('edit.historyJump')).toBe(false)
    press('z', { ctrlKey: true })
    press('y', { ctrlKey: true })
    registry.run('edit.historyJump', { args: 0 })
    const s1 = store.getState()
    expect(s1.doc.world).toBe(s0.doc.world)
    expect(s1.history.past).toHaveLength(1)
    expect(s1.history.future).toHaveLength(1)
    store.getState().view.setScreen('editor')
    expect(registry.isEnabled('edit.undo')).toBe(true)
    expect(press('z', { ctrlKey: true })).toBe(true)
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('edit.historyJump takes the timeline index as args', () => {
    const { store, registry } = setup()
    store.getState().doc.apply('A', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    store.getState().doc.apply('B', (w) => withTile(w, 0, 4, 3, E.SOLID, 1))
    expect(registry.run('edit.historyJump', { args: 0 })).toBe(true)
    expect(store.getState().history.past).toHaveLength(0)
    expect(registry.run('edit.historyJump', { args: 'x' })).toBe(false)
  })

  it('Ctrl+K and Ctrl+Shift+P toggle the command palette', () => {
    const { store, press } = setup()
    press('k', { ctrlKey: true })
    expect(store.getState().view.paletteOpen).toBe(true)
    press('P', { ctrlKey: true, shiftKey: true })
    expect(store.getState().view.paletteOpen).toBe(false)
  })

  it('arrows and numpad move the cursor (clamped); Home/End and Ctrl+Home/End jump', () => {
    const { store, press } = setup()
    press('ArrowLeft')
    press('ArrowUp', { repeat: true })
    expect(store.getState().editor.cursor).toEqual({ x: 29, y: 11 })
    press('6', { code: 'Numpad6' })
    expect(store.getState().editor.cursor).toEqual({ x: 30, y: 11 })
    press('Home')
    expect(store.getState().editor.cursor.x).toBe(1)
    press('ArrowLeft')
    expect(store.getState().editor.cursor.x).toBe(1)
    press('End', { ctrlKey: true })
    expect(store.getState().editor.cursor).toEqual({ x: 60, y: 25 })
    press('Home', { ctrlKey: true })
    expect(store.getState().editor.cursor).toEqual({ x: 1, y: 1 })
  })

  it('Shift+arrows extend a selection from the anchor (Modern/KevEdit); ZZT uses Ctrl+Shift+arrows', () => {
    const { store, press } = setup()
    press('ArrowRight', { shiftKey: true })
    press('ArrowRight', { shiftKey: true })
    press('ArrowDown', { shiftKey: true })
    const sel = store.getState().editor.selection
    expect(sel?.bounds).toEqual({ x: 30, y: 12, w: 3, h: 2 })
    expect(sel?.anchor).toEqual({ x: 30, y: 12 })

    store.getState().editor.clearSelection()
    store.getState().prefs.set('keymap', 'zzt')
    press('ArrowRight', { ctrlKey: true, shiftKey: true })
    expect(store.getState().editor.selection?.bounds).toEqual({ x: 32, y: 13, w: 2, h: 1 })
  })

  it('ZZT preset Shift+arrows plot then move', () => {
    const { store, press } = setup()
    const plotted: { x: number; y: number }[] = []
    restore = installEditorServices({ plotAtCursor: (get) => plotted.push(get().editor.cursor) })
    store.getState().prefs.set('keymap', 'zzt')
    press('ArrowRight', { shiftKey: true })
    expect(plotted).toEqual([{ x: 30, y: 12 }])
    expect(store.getState().editor.cursor).toEqual({ x: 31, y: 12 })
    expect(store.getState().editor.selection).toBeNull()
  })

  it('Draw mode plots every cell entered', () => {
    const { store, press } = setup()
    const plot = vi.fn()
    restore = installEditorServices({ plotAtCursor: plot })
    store.getState().editor.setMode('draw')
    press('ArrowRight')
    press('ArrowRight')
    expect(plot).toHaveBeenCalledTimes(2)
  })

  it('arrows move a float ±1 and Shift+arrows ±5 instead of the cursor', () => {
    const { store, press } = setup()
    store.getState().editor.setFloat({ clip: { w: 2, h: 2 }, x: 10, y: 10, origin: 'paste', boardIndex: 0, skipEmpty: false, underMode: 'keep', clipped: 0 })
    press('ArrowRight')
    press('ArrowDown', { shiftKey: true })
    expect(store.getState().editor.float).toMatchObject({ x: 11, y: 15 })
    expect(store.getState().editor.cursor).toEqual({ x: 30, y: 12 })
  })

  it('Ctrl+arrows follow exits or explain why not', () => {
    const w = worldWithBoards(3)
    const b0 = w.boards[0]
    const exits = b0.info.exits.slice()
    exits[EXIT_EAST] = 2
    const world = { ...w, boards: [{ ...b0, info: { ...b0.info, exits } }, ...w.boards.slice(1)] }
    const { store, press } = setup(world)
    press('ArrowRight', { ctrlKey: true })
    expect(store.getState().editor.boardIndex).toBe(2)
    expect(store.getState().editor.lastSwitch?.via).toBe('exit')
    press('ArrowUp', { ctrlKey: true })
    expect(store.getState().editor.boardIndex).toBe(2)
    expect(store.getState().view.hud?.text).toBe('No exit north · set it in the Board tab')
  })

  it('O + key toggles overlays; checked() reflects state', () => {
    const { store, press, registry } = setup()
    expect(store.getState().view.overlays.grid).toBe(false)
    press('o')
    press('g')
    expect(store.getState().view.overlays.grid).toBe(true)
    expect(registry.isChecked(overlayCommandId('grid'))).toBe(true)
    press('o')
    press('g')
    expect(store.getState().view.overlays.grid).toBe(false)
    press('o')
    press('b')
    expect(store.getState().view.overlays.blink).toBe('still')
    press('o')
    press('h')
    expect(store.getState().view.overlays.statsUnder).toBe(true)
    expect(store.getState().view.overlays.colouredEmpties).toBe(true)
  })

  it('Esc runs the cascade in the bubble phase', () => {
    const { store, press } = setup()
    store.getState().editor.setSelection(rectSelection({ x: 2, y: 2 }, { x: 3, y: 3 }))
    expect(press('Escape')).toBe(true)
    expect(store.getState().editor.selection).toBeNull()
  })
})
