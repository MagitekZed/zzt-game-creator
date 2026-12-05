import { describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { placeElement } from '../../core/ops'
import { CommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { createAppStore } from '../../state/store'
import { installPromptFollower, inspectorCommands } from './commands'
import { makeWorld } from './testUtils'

function setup() {
  const store = createAppStore()
  store.getState().doc.loadWorld(makeWorld(2), undefined, { fileName: null, mode: 'clean' })
  const registry = new CommandRegistry({ getState: () => store.getState(), platform: 'other' })
  registry.registerAll(inspectorCommands())
  return { store, registry }
}

describe('WP5 commands (BUILD-PLAN §5)', () => {
  it('registers exactly the catalogue ids', () => {
    const { registry } = setup()
    expect(registry.all().map((c) => c.id).sort()).toEqual(['board.settings', 'inspector.boardTab', 'inspector.pin', 'inspector.statsTab', 'inspector.tileTab'])
  })

  it('binds the Board and Stats tabs per preset (UI-SPEC §20.2)', () => {
    const { registry } = setup()
    expect(formatKeys(registry.keysFor('inspector.boardTab', 'modern'))).toBe('Shift+I')
    expect(formatKeys(registry.keysFor('inspector.boardTab', 'zzt'))).toBe('I')
    expect(formatKeys(registry.keysFor('inspector.boardTab', 'kevedit'))).toBe('I')
    expect(formatKeys(registry.keysFor('inspector.statsTab', 'modern'))).toBe('Shift+S')
    expect(formatKeys(registry.keysFor('inspector.statsTab', 'zzt'))).toBe('')
    expect(formatKeys(registry.keysFor('inspector.statsTab', 'kevedit'))).toBe('Shift+S')
    expect(registry.get('inspector.boardTab')?.scope).toBe('board')
  })

  it('shows tabs, closing the Code panel and expanding the dock', () => {
    const { store, registry } = setup()
    store.getState().code.openCode({ boardIndex: 0, statIndex: 0 })
    store.getState().view.setLayout({ rightCollapsed: true })
    expect(registry.run('inspector.statsTab')).toBe(true)
    expect(store.getState().view.layout.rightTab).toBe('stats')
    expect(store.getState().view.layout.rightCollapsed).toBe(false)
    expect(store.getState().code.panelOpen).toBe(false)
    expect(registry.isChecked('inspector.statsTab')).toBe(true)
    registry.run('board.settings')
    expect(store.getState().view.layout.rightTab).toBe('board')
    expect(registry.isChecked('inspector.boardTab')).toBe(true)
    registry.run('inspector.tileTab')
    expect(store.getState().view.layout.rightTab).toBe('tile')
  })

  it('pins the inspector', () => {
    const { store, registry } = setup()
    expect(registry.isEnabled('inspector.pin')).toBe(false)
    store.getState().editor.inspect({ boardIndex: 0, x: 30, y: 12 })
    registry.run('inspector.pin')
    expect(store.getState().editor.inspectorPinned).toBe(true)
    expect(registry.isChecked('inspector.pin')).toBe(true)
    registry.run('inspector.pin')
    expect(store.getState().editor.inspectorPinned).toBe(false)
  })

  it('shows the Tile tab when a placement prompt starts', () => {
    const { store } = setup()
    const dispose = installPromptFollower(store)
    store.getState().view.setLayout({ rightTab: 'stats' })
    store.getState().prefs.set('placementPrompts', 'always')
    store.getState().editor.switchBoard(1)
    const s = store.getState()
    s.doc.begin('Place Lion')
    s.doc.update((w) => {
      const boards = w.boards.slice()
      boards[1] = placeElement(boards[1], 5, 5, E.LION, 0x0c, { exactColor: true }).board
      return { ...w, boards }
    })
    s.editor.startPrompt({ boardIndex: 1, x: 5, y: 5 })
    expect(store.getState().editor.placementPrompt).not.toBeNull()
    expect(store.getState().view.layout.rightTab).toBe('tile')
    dispose()
  })
})
