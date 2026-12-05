import { afterEach, describe, expect, it } from 'vitest'
import { CommandRegistry } from '../../state/commands'
import type { KeyEventLike } from '../../state/commands'
import { PLAY_WITH_DIALOG_KIND } from '../../state/slices/playtest'
import type { AppStore } from '../../state/store'
import { storeWith, worldWithBoards } from '../../state/testUtils'
import type { KeymapPreset } from '../../state/types'
import { registerCommands } from './commands'

const IDS = ['playtest.board', 'playtest.world', 'playtest.cursor', 'playtest.with', 'playtest.restart', 'playtest.stop']

function setup(): { store: AppStore; registry: CommandRegistry } {
  const store = storeWith(worldWithBoards(3))
  store.getState().editor.switchBoard(1)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCommands(registry)
  return { store, registry }
}

function ev(key: string, code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike {
  return { key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods }
}

const CTRL_ENTER = ev('Enter', 'Enter', { ctrlKey: true })
const CTRL_SHIFT_ENTER = ev('Enter', 'Enter', { ctrlKey: true, shiftKey: true })
const ALT_ENTER = ev('Enter', 'Enter', { altKey: true })
const ALT_T = ev('t', 'KeyT', { altKey: true })
const F5 = ev('F5', 'F5')

let stores: AppStore[] = []
afterEach(() => {
  for (const s of stores.splice(0)) s.getState().playtest.stop()
})

describe('playtest commands (BUILD-PLAN §5 WP10, UI-SPEC §20.1)', () => {
  it('registers exactly the catalogue IDs', () => {
    const { registry } = setup()
    for (const id of IDS) expect(registry.has(id)).toBe(true)
  })

  it('binds the same keys in every preset', () => {
    const { registry } = setup()
    for (const preset of ['modern', 'zzt', 'kevedit'] as KeymapPreset[]) {
      expect(registry.match(CTRL_ENTER, 'board', preset)?.id).toBe('playtest.board')
      expect(registry.match(F5, 'board', preset)?.id).toBe('playtest.board')
      expect(registry.match(ALT_T, 'board', preset)?.id).toBe('playtest.board')
      expect(registry.match(CTRL_SHIFT_ENTER, 'board', preset)?.id).toBe('playtest.world')
      expect(registry.match(ALT_ENTER, 'board', preset)?.id).toBe('playtest.cursor')
      // Also from text fields and code (non-editing chords).
      expect(registry.match(CTRL_ENTER, 'code', preset, { editable: true })?.id).toBe('playtest.board')
      expect(registry.match(F5, 'text', preset, { editable: true })?.id).toBe('playtest.board')
    }
  })

  it('while playing: Ctrl+Enter / Alt+T go back and F5 restarts (bubble phase of the playtest scope)', () => {
    const { registry } = setup()
    for (const preset of ['modern', 'zzt', 'kevedit'] as KeymapPreset[]) {
      expect(registry.match(CTRL_ENTER, 'playtest', preset)).toBeUndefined()
      expect(registry.match(CTRL_ENTER, 'playtest', preset, { phase: 'bubble' })?.id).toBe('playtest.stop')
      expect(registry.match(ALT_T, 'playtest', preset, { phase: 'bubble' })?.id).toBe('playtest.stop')
      expect(registry.match(F5, 'playtest', preset, { phase: 'bubble' })?.id).toBe('playtest.restart')
    }
  })

  it('reports no key conflicts for the playtest commands', () => {
    const { registry } = setup()
    for (const preset of ['modern', 'zzt', 'kevedit'] as KeymapPreset[]) {
      const ids = registry.conflicts(preset).flatMap((c) => c.ids)
      for (const id of IDS) expect(ids).not.toContain(id)
    }
  })

  it('playtest.board starts this board and toggles back', () => {
    const { store, registry } = setup()
    stores.push(store)
    expect(registry.run('playtest.board', { source: 'key' })).toBe(true)
    expect(store.getState().playtest.status).toBe('booting')
    expect(store.getState().playtest.origin).toEqual({ kind: 'board', boardIndex: 1 })
    expect(registry.isEnabled('playtest.world')).toBe(false)
    expect(registry.isEnabled('playtest.stop')).toBe(true)
    expect(registry.isEnabled('playtest.restart')).toBe(true)
    expect(registry.run('playtest.board')).toBe(true)
    expect(store.getState().playtest.status).toBe('idle')
    expect(registry.isEnabled('playtest.stop')).toBe(false)
  })

  it('playtest.world and playtest.cursor start from their origins', () => {
    const { store, registry } = setup()
    stores.push(store)
    registry.run('playtest.world')
    expect(store.getState().playtest.origin?.kind).toBe('world')
    registry.run('playtest.stop')
    store.getState().editor.setCursor(7, 8)
    registry.run('playtest.cursor')
    expect(store.getState().playtest.origin).toEqual({ kind: 'cursor', boardIndex: 1, x: 7, y: 8 })
  })

  it('Play from cursor is disabled on the player cell', () => {
    const { store, registry } = setup()
    const p = store.getState().doc.world.boards[1].stats[0]
    store.getState().editor.setCursor(p.x, p.y)
    expect(registry.isEnabled('playtest.cursor')).toBe(false)
    store.getState().editor.setCursor(p.x + 1, p.y)
    expect(registry.isEnabled('playtest.cursor')).toBe(true)
  })

  it('playtest.with opens the Play with… dialog', () => {
    const { store, registry } = setup()
    registry.run('playtest.with')
    const d = store.getState().view.dialogs.at(-1)
    expect(d?.kind).toBe(PLAY_WITH_DIALOG_KIND)
    expect(d?.props).toMatchObject({ mode: 'setup', kind: 'board' })
  })

  it('nothing starts from the Home screen', () => {
    const { store, registry } = setup()
    store.getState().view.setScreen('home')
    for (const id of ['playtest.board', 'playtest.world', 'playtest.cursor', 'playtest.with']) expect(registry.isEnabled(id)).toBe(false)
  })
})
