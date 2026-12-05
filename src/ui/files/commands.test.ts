import { afterEach, describe, expect, it } from 'vitest'
import { CommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { createAppStore } from '../../state/store'
import { stopPersistence } from '../../state/persistence/runtime'
import { registerCommands } from './commands'

afterEach(() => stopPersistence())

const IDS = [
  'file.new',
  'file.open',
  'file.save',
  'file.exportAs',
  'file.exportClean',
  'file.saveModePreserve',
  'file.saveModeClean',
  'file.importBrd',
  'file.exportBrd',
  'file.versionHistory',
  'file.close',
  'file.openRecent',
]

function setup() {
  const store = createAppStore()
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCommands(registry)
  return { store, registry }
}

describe('WP8 commands (BUILD-PLAN §5)', () => {
  it('registers every catalogue id', () => {
    const { registry } = setup()
    for (const id of IDS) expect(registry.has(id)).toBe(true)
  })

  it('binds the UI-SPEC §20 keys per preset', () => {
    const { registry } = setup()
    const k = (id: string, p: 'modern' | 'zzt' | 'kevedit') => formatKeys(registry.keysFor(id, p))
    expect(k('file.new', 'modern')).toBe('Ctrl+Alt+N')
    expect(k('file.new', 'zzt')).toBe('Ctrl+Alt+N, N')
    expect(k('file.new', 'kevedit')).toBe('Ctrl+Alt+N, N')
    expect(k('file.open', 'modern')).toBe('Ctrl+O')
    expect(k('file.open', 'zzt')).toBe('Ctrl+O, L')
    expect(k('file.save', 'modern')).toBe('Ctrl+S')
    expect(k('file.save', 'kevedit')).toBe('Ctrl+S, S')
    expect(k('file.exportAs', 'zzt')).toBe('Ctrl+Shift+S')
    expect(k('file.close', 'modern')).toBe('')
    expect(k('file.close', 'zzt')).toBe('Q')
    expect(k('file.close', 'kevedit')).toBe('')
  })

  it('ZZT letters fire in Board scope only; Ctrl chords everywhere but dialogs', () => {
    const { registry } = setup()
    const ev = (key: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
      key,
      code: `Key${key.toUpperCase()}`,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      metaKey: false,
      ...mods,
    })
    expect(registry.match(ev('s'), 'board', 'zzt', {})?.id).toBe('file.save')
    expect(registry.match(ev('s'), 'list', 'zzt', {})).toBeUndefined()
    expect(registry.match(ev('s'), 'board', 'modern', {})).toBeUndefined()
    expect(registry.match(ev('s', { ctrlKey: true }), 'list', 'modern', {})?.id).toBe('file.save')
    expect(registry.match(ev('s', { ctrlKey: true }), 'dialog', 'modern', {})).toBeUndefined()
  })

  it('opens dialogs and gates editor-only commands', () => {
    const { store, registry } = setup()
    store.getState().view.setScreen('home')
    expect(registry.isEnabled('file.save')).toBe(false)
    expect(registry.isEnabled('file.close')).toBe(false)
    registry.run('file.new')
    expect(store.getState().view.dialogs.at(-1)?.kind).toBe('newWorld')
    store.getState().files.newWorld({ name: 'CMD' })
    expect(registry.isEnabled('file.save')).toBe(true)
    expect(registry.isChecked('file.saveModeClean')).toBe(true)
    registry.run('file.saveModePreserve')
    expect(store.getState().files.saveMode).toBe('preserve')
    expect(registry.isChecked('file.saveModePreserve')).toBe(true)
    registry.run('file.close')
    expect(store.getState().files.prompt?.kind).toBe('close')
  })

  it('a read-only tab (world edited in another tab) cannot export; Save stays on to explain why (st-4)', () => {
    const { store, registry } = setup()
    store.getState().view.setScreen('editor')
    expect(registry.isEnabled('file.exportAs')).toBe(true)
    store.setState((s) => ({ files: { ...s.files, lock: 'readonly' } }))
    expect(registry.isEnabled('file.exportAs')).toBe(false)
    expect(registry.isEnabled('file.exportClean')).toBe(false)
    expect(registry.isEnabled('file.save')).toBe(true)
  })
})
