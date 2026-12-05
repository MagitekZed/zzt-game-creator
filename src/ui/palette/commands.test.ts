import { beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { CommandRegistry } from '../../state/commands'
import type { KeyEventLike } from '../../state/commands'
import type { AppStore } from '../../state/store'
import { storeWith } from '../../state/testUtils'
import type { KeymapPreset } from '../../state/types'
import { paletteCommands, slotIndexForDigit } from './commands'
import { paletteStore } from './paletteStore'

function ev(key: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  const code = /^[0-9]$/.test(key) ? `Digit${key}` : /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key === '/' ? 'Slash' : key
  return { key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods }
}

let store: AppStore
let registry: CommandRegistry

function setup(preset: KeymapPreset = 'modern'): void {
  store = storeWith()
  store.getState().prefs.set('keymap', preset)
  registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registry.registerAll(paletteCommands())
}

const matchId = (e: KeyEventLike, preset: KeymapPreset = 'modern') => registry.match(e, 'board', preset)?.id

describe('WP4 command catalogue (BUILD-PLAN §5)', () => {
  beforeEach(() => setup())

  it('registers every WP4 command id', () => {
    const ids = [
      'brush.nextFg',
      'brush.nextBg',
      'brush.swapColours',
      'brush.toggleBlink',
      'brush.colourMatrix',
      'brush.toggleZztColours',
      'brush.nextSlot',
      'brush.prevSlot',
      ...Array.from({ length: 10 }, (_, d) => `brush.slot${d}`),
      'brush.acquire',
      'brush.lockSlots',
      'palette.focusSearch',
      'palette.toggleFavourite',
    ]
    for (const id of ids) expect(registry.has(id), id).toBe(true)
  })

  it('binds the Modern keys (§20.2)', () => {
    expect(matchId(ev('c'))).toBe('brush.nextFg')
    expect(matchId(ev('C', { shiftKey: true }))).toBe('brush.nextBg')
    expect(matchId(ev('x'))).toBe('brush.swapColours')
    expect(matchId(ev('k'))).toBe('brush.toggleBlink')
    expect(matchId(ev('K', { shiftKey: true }))).toBe('brush.colourMatrix')
    expect(matchId(ev('d'))).toBe('brush.toggleZztColours')
    expect(matchId(ev('p'))).toBe('brush.nextSlot')
    expect(matchId(ev('P', { shiftKey: true }))).toBe('brush.prevSlot')
    expect(matchId(ev('1'))).toBe('brush.slot1')
    expect(matchId(ev('0'))).toBe('brush.slot0')
    expect(matchId(ev('a'))).toBe('brush.acquire')
    expect(matchId(ev('/'))).toBe('palette.focusSearch')
    // Shift+digits are the tool keys (WP3), not slots.
    expect(matchId(ev('!', { code: 'Digit1', shiftKey: true }))).toBeUndefined()
  })

  it('binds the ZZT 3.2 keys: C, D, P only', () => {
    expect(matchId(ev('c'), 'zzt')).toBe('brush.nextFg')
    expect(matchId(ev('d'), 'zzt')).toBe('brush.toggleZztColours')
    expect(matchId(ev('p'), 'zzt')).toBe('brush.nextSlot')
    expect(matchId(ev('x'), 'zzt')).toBeUndefined()
    expect(matchId(ev('k'), 'zzt')).toBeUndefined()
    expect(matchId(ev('1'), 'zzt')).toBeUndefined()
    expect(matchId(ev('a'), 'zzt')).toBeUndefined()
    expect(matchId(ev('/'), 'zzt')).toBeUndefined()
    expect(matchId(ev('C', { shiftKey: true }), 'zzt')).toBeUndefined()
  })

  it('binds the KevEdit keys: c C r v k d p P 0–9 a /', () => {
    expect(matchId(ev('c'), 'kevedit')).toBe('brush.nextFg')
    expect(matchId(ev('C', { shiftKey: true }), 'kevedit')).toBe('brush.nextBg')
    expect(matchId(ev('r'), 'kevedit')).toBe('brush.swapColours')
    expect(matchId(ev('v'), 'kevedit')).toBe('brush.toggleBlink')
    expect(matchId(ev('k'), 'kevedit')).toBe('brush.colourMatrix')
    expect(matchId(ev('d'), 'kevedit')).toBe('brush.toggleZztColours')
    expect(matchId(ev('P', { shiftKey: true }), 'kevedit')).toBe('brush.prevSlot')
    expect(matchId(ev('7'), 'kevedit')).toBe('brush.slot7')
    expect(matchId(ev('a'), 'kevedit')).toBe('brush.acquire')
    expect(matchId(ev('/'), 'kevedit')).toBe('brush.lockSlots')
    expect(matchId(ev('x'), 'kevedit')).toBeUndefined()
  })

  it('has no key conflicts among its own commands in any preset', () => {
    for (const p of ['modern', 'zzt', 'kevedit'] as const) expect(registry.conflicts(p)).toEqual([])
  })

  it('only fires in Board scope', () => {
    expect(registry.match(ev('c'), 'list', 'modern')).toBeUndefined()
    expect(registry.match(ev('c'), 'global', 'modern')).toBeUndefined()
  })
})

describe('running the commands', () => {
  beforeEach(() => setup())

  it('cycles, swaps and blinks the choice colour', () => {
    const e = () => store.getState().editor
    expect(e().choice).toEqual({ fg: 14, bg: 0, blink: false })
    registry.run('brush.nextFg')
    expect(e().choice.fg).toBe(15)
    registry.run('brush.nextBg')
    expect(e().choice.bg).toBe(1)
    registry.run('brush.toggleBlink')
    expect(e().choice.blink).toBe(true)
    expect(registry.isChecked('brush.toggleBlink')).toBe(true)
    registry.run('brush.swapColours')
    expect(e().choice).toEqual({ fg: 1, bg: 7, blink: true })
  })

  it('cycles 9–15 only in the ZZT preset', () => {
    setup('zzt')
    store.getState().editor.setChoice({ fg: 15, bg: 0, blink: false })
    registry.run('brush.nextFg', { preset: 'zzt' })
    expect(store.getState().editor.choice.fg).toBe(9)
  })

  it('toggles ZZT colours and re-derives the brush', () => {
    store.getState().editor.setElement(E.LION)
    store.getState().editor.setChoice({ fg: 14, bg: 1, blink: false })
    expect(store.getState().editor.brush.colour).toBe(0x0c)
    registry.run('brush.toggleZztColours')
    expect(store.getState().editor.zztColours).toBe(false)
    expect(store.getState().editor.brush.colour).toBe(0x1e)
  })

  it('selects patterns and slots by digit', () => {
    expect(slotIndexForDigit(1)).toBe(0)
    expect(slotIndexForDigit(5)).toBe(4)
    expect(slotIndexForDigit(6)).toBe(5)
    expect(slotIndexForDigit(0)).toBe(9)
    registry.run('brush.slot2')
    expect(store.getState().editor.brush.element).toBe(E.NORMAL)
    expect(store.getState().editor.slotIndex).toBe(1)
    expect(registry.isEnabled('brush.slot6')).toBe(false)
    store.getState().editor.setElement(E.GEM, 'palette')
    store.getState().editor.setElement(E.SOLID, 'palette')
    expect(registry.isEnabled('brush.slot6')).toBe(true)
    registry.run('brush.slot7')
    expect(store.getState().editor.brush.element).toBe(E.GEM)
    registry.run('brush.nextSlot')
    expect(store.getState().editor.slotIndex).toBe(0)
  })

  it('locks and acquires slots', () => {
    registry.run('brush.lockSlots')
    expect(store.getState().editor.slotsLocked).toBe(true)
    store.getState().editor.setElement(E.GEM, 'palette')
    expect(store.getState().editor.slots[0]).toBeNull()
    registry.run('brush.acquire')
    expect(store.getState().editor.slots[0]?.element).toBe(E.PLAYER)
  })

  it('opens the colour matrix and shows the dock when nothing hosts it', () => {
    store.getState().view.setLayout({ leftCollapsed: true })
    registry.run('brush.colourMatrix', { source: 'key' })
    expect(paletteStore.getState().matrix?.via).toBe('keyboard')
    expect(store.getState().view.layout.leftCollapsed).toBe(false)
    paletteStore.getState().closeMatrix()
  })

  it('focuses the element search (dock shown, Elements tab)', () => {
    store.getState().view.setLayout({ leftTab: 'boards', focusMode: true })
    const before = paletteStore.getState().searchFocus
    registry.run('palette.focusSearch')
    expect(store.getState().view.layout).toMatchObject({ leftTab: 'elements', focusMode: false, leftCollapsed: false })
    expect(paletteStore.getState().searchFocus).toBe(before + 1)
  })

  it('toggles the brush element as a favourite', () => {
    store.getState().editor.setElement(E.LION)
    registry.run('palette.toggleFavourite')
    expect(store.getState().doc.meta.favourites).toEqual([E.LION])
    expect(registry.isChecked('palette.toggleFavourite')).toBe(true)
    registry.run('palette.toggleFavourite')
    expect(store.getState().doc.meta.favourites).toEqual([])
  })

  it('toggles the left dock', () => {
    registry.run('palette.toggleDock')
    expect(store.getState().view.layout.leftCollapsed).toBe(true)
    expect(store.getState().prefs.layout.leftCollapsed).toBe(true)
    registry.run('palette.toggleDock')
    expect(store.getState().view.layout.leftCollapsed).toBe(false)
  })
})
