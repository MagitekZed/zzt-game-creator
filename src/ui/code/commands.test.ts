import { describe, expect, it } from 'vitest'
import { CommandRegistry } from '../../state/commands'
import type { KeyEventLike } from '../../state/commands'
import { E } from '../../core/elements'
import { storeWith, withStat, withTile, worldWithBoards } from '../../state/testUtils'
import { registerCommands } from './commands'

const REQUIRED = [
  'code.toggle',
  'code.maximize',
  'code.nextBuffer',
  'code.prevBuffer',
  'code.closeBuffer',
  'code.playMusic',
  'code.textPreview',
  'code.findReferences',
  'code.rename',
  'code.labelPick',
  'code.insertChar',
]

function setup() {
  let w = worldWithBoards(2)
  w = withTile(w, 1, 10, 5, E.OBJECT, 0x0f)
  w = withStat(w, 1, { x: 10, y: 5, code: '@guard\r#end\r' })
  const store = storeWith(w)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCommands(registry)
  return { store, registry }
}

const ev = (key: string, code: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({ key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods })

describe('WP6 commands', () => {
  it('registers every catalogue id (BUILD-PLAN §5)', () => {
    const { registry } = setup()
    for (const id of REQUIRED) expect(registry.has(id)).toBe(true)
  })

  it('binds the §20.3 keys in every preset', () => {
    const { registry } = setup()
    for (const preset of ['modern', 'zzt', 'kevedit'] as const) {
      expect(registry.match(ev('e', 'KeyE', { ctrlKey: true }), 'board', preset)?.id).toBe('code.toggle')
      expect(registry.match(ev('π', 'KeyP', { altKey: true }), 'code', preset)?.id).toBe('code.playMusic')
      expect(registry.match(ev('F12', 'F12', { shiftKey: true }), 'code', preset)?.id).toBe('code.findReferences')
      expect(registry.match(ev('F2', 'F2'), 'code', preset)?.id).toBe('code.rename')
      expect(registry.match(ev('PageDown', 'PageDown', { altKey: true }), 'code', preset)?.id).toBe('code.nextBuffer')
      expect(registry.match(ev('w', 'KeyW', { altKey: true }), 'code', preset)?.id).toBe('code.closeBuffer')
      expect(registry.match(ev('v', 'KeyV', { altKey: true }), 'code', preset)?.id).toBe('code.textPreview')
      expect(registry.match(ev('l', 'KeyL', { altKey: true }), 'code', preset)?.id).toBe('code.labelPick')
      expect(registry.match(ev('a', 'KeyA', { altKey: true }), 'code', preset)?.id).toBe('code.insertChar')
      expect(registry.match(ev('m', 'KeyM', { altKey: true }), 'code', preset)?.id).toBe('code.maximize')
    }
    // Code-scope keys never fire on the board.
    expect(registry.match(ev('F2', 'F2'), 'board', 'modern')).toBeUndefined()
    // Ctrl+E is not a text-editing chord, so it also works while typing in code.
    expect(registry.match(ev('e', 'KeyE', { ctrlKey: true }), 'code', 'modern', { editable: true })?.id).toBe('code.toggle')
  })

  it('Ctrl+E opens the inspected object, then closes the panel', () => {
    const { store, registry } = setup()
    store.getState().editor.inspect({ boardIndex: 1, x: 10, y: 5 })
    expect(registry.run('code.toggle')).toBe(true)
    expect(store.getState().code.panelOpen).toBe(true)
    expect(store.getState().code.buffers).toEqual([expect.objectContaining({ boardIndex: 1, statIndex: 1 })])
    registry.run('code.toggle')
    expect(store.getState().code.panelOpen).toBe(false)
    // Reopens the existing buffers when nothing programmable is inspected.
    store.getState().editor.inspect({ boardIndex: 1, x: 1, y: 1 })
    registry.run('code.toggle')
    expect(store.getState().code.panelOpen).toBe(true)
  })

  it('explains Ctrl+E when there is nothing to open', () => {
    const { store, registry } = setup()
    store.getState().editor.inspect(null)
    registry.run('code.toggle')
    expect(store.getState().code.panelOpen).toBe(false)
    expect(store.getState().view.hud?.text).toMatch(/Select an object or scroll/)
  })

  it('code.findReferences with stat args works with the Code panel closed (context menu, Inspector)', () => {
    const { store, registry } = setup()
    expect(store.getState().code.panelOpen).toBe(false)
    const init = { source: 'menu' as const, args: { boardIndex: 1, statIndex: 1, name: 'guard' } }
    expect(registry.isEnabled('code.findReferences', init)).toBe(true)
    expect(registry.run('code.findReferences', init)).toBe(true)
    expect(store.getState().code.references).toEqual({ kind: 'name', word: 'GUARD', boardIndex: 1, scope: 'board' })
    expect(store.getState().code.referencesBack).toBeNull()
    expect(store.getState().view.layout.drawer).toMatchObject({ open: true, tab: 'references' })
    // The Inspector passes no name: it comes from the stat's own @name.
    store.getState().code.showReferences({ kind: 'label', word: 'X', boardIndex: 1, scope: 'board' })
    expect(registry.run('code.findReferences', { args: { boardIndex: 1, statIndex: 1 } })).toBe(true)
    expect(store.getState().code.references?.word).toBe('GUARD')
  })

  it('code.findReferences with stat args explains an unnamed object, and is disabled for a missing stat', () => {
    let w = worldWithBoards(2)
    w = withTile(w, 1, 10, 5, E.OBJECT, 0x0f)
    w = withStat(w, 1, { x: 10, y: 5, code: '#end\r' })
    const store = storeWith(w)
    const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
    registerCommands(registry)
    expect(registry.isEnabled('code.findReferences', { args: { boardIndex: 1, statIndex: 9 } })).toBe(false)
    expect(registry.isEnabled('code.findReferences', { args: { boardIndex: 7, statIndex: 1 } })).toBe(false)
    expect(registry.run('code.findReferences', { args: { boardIndex: 1, statIndex: 1 } })).toBe(false)
    expect(store.getState().code.references).toBeNull()
    expect(store.getState().view.hud?.text).toMatch(/no @name/)
  })

  it('code-scope commands are disabled without a mounted editor', () => {
    const { registry } = setup()
    expect(registry.isEnabled('code.playMusic')).toBe(false)
    expect(registry.isEnabled('code.rename')).toBe(false)
  })
})
