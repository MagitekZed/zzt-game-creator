import { describe, expect, it } from 'vitest'
import { EXIT_EAST, EXIT_NORTH, EXIT_WEST } from '../../core/model'
import { setExit } from '../../core/ops'
import { CommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { storeWith, worldWithBoards } from '../../state/testUtils'
import type { World } from '../../core/model'
import { registerCommands } from './commands'

/** BUILD-PLAN §5, row WP7. */
const CATALOGUE = [
  'board.prev',
  'board.next',
  'board.last',
  'board.add',
  'board.addLinked',
  'board.duplicate',
  'board.delete',
  'board.clear',
  'board.transfer',
  'board.import',
  'board.export',
  'board.makeExitsTwoWay',
  'world.settings',
  'world.inventory',
  'world.flags',
  'view.map',
]

function setup(world: World = worldWithBoards(3)) {
  const store = storeWith(world)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCommands(registry)
  return { store, registry, get: store.getState }
}

describe('WP7 commands', () => {
  it('registers every catalogue ID', () => {
    const { registry } = setup()
    for (const id of CATALOGUE) expect(registry.has(id), id).toBe(true)
  })

  it('binds keys per preset (UI-SPEC §20.2)', () => {
    const { registry } = setup()
    const k = (id: string, p: 'modern' | 'zzt' | 'kevedit') => formatKeys(registry.keysFor(id, p))
    expect(k('board.prev', 'modern')).toBe('PgUp')
    expect(k('board.next', 'zzt')).toBe('PgDn')
    expect(k('board.last', 'kevedit')).toBe('`')
    expect([k('board.clear', 'modern'), k('board.clear', 'zzt'), k('board.clear', 'kevedit')]).toEqual(['Shift+Z', 'Z', 'Z'])
    expect([k('board.transfer', 'modern'), k('board.transfer', 'zzt'), k('board.transfer', 'kevedit')]).toEqual(['Shift+T', 'T', 'T'])
    expect([k('world.settings', 'modern'), k('world.settings', 'zzt'), k('world.settings', 'kevedit')]).toEqual(['Shift+W', '', 'W'])
    expect(registry.conflicts('modern').filter((c) => c.ids.some((id) => CATALOGUE.includes(id)))).toEqual([])
  })

  it('PgUp / PgDn / backquote switch boards', () => {
    const { registry, get } = setup()
    expect(registry.isEnabled('board.prev')).toBe(false)
    registry.run('board.next')
    registry.run('board.next')
    expect(get().editor.boardIndex).toBe(2)
    expect(registry.isEnabled('board.next')).toBe(false)
    registry.run('board.prev')
    expect(get().editor.boardIndex).toBe(1)
    registry.run('board.last')
    expect(get().editor.boardIndex).toBe(2)
  })

  it('adds, links and duplicates boards', () => {
    const { registry, get } = setup()
    get().editor.switchBoard(1)
    registry.run('board.add')
    expect(get().doc.world.boards).toHaveLength(4)
    expect(get().editor.boardIndex).toBe(2)
    registry.run('board.addLinked', { args: { dir: 'north' } })
    expect(get().doc.world.boards[2].info.exits[EXIT_NORTH]).toBe(3)
    registry.run('board.addLinkedEast')
    expect(get().doc.world.boards[3].info.exits[EXIT_EAST]).toBe(4)
    registry.run('board.duplicate')
    expect(get().doc.world.boards).toHaveLength(7)
  })

  it('opens the WP7 dialogs with the right props', () => {
    const { registry, get } = setup()
    get().editor.switchBoard(2)
    registry.run('board.delete')
    registry.run('board.clear')
    registry.run('board.transfer')
    registry.run('board.export')
    registry.run('world.settings')
    registry.run('world.flags')
    expect(get().view.dialogs.map((d) => [d.kind, d.props])).toEqual([
      ['deleteBoard', { boardIndex: 2 }],
      ['clearBoard', { boardIndex: 2 }],
      ['transfer', { tab: 'import', boardIndex: 2 }],
      ['transfer', { tab: 'export', boardIndex: 2 }],
      ['worldSettings', { section: 'general' }],
      ['worldSettings', { section: 'flags' }],
    ])
  })

  it('never offers to delete the title screen', () => {
    const { registry } = setup()
    expect(registry.isEnabled('board.delete')).toBe(false)
  })

  it('makes exits two-way and toggles the map', () => {
    let w = worldWithBoards(3)
    const r = setExit(w, 1, EXIT_EAST, 2)
    if (r.ok) w = r.world
    const { registry, get } = setup(w)
    get().editor.switchBoard(1)
    expect(registry.isEnabled('board.makeExitsTwoWay')).toBe(true)
    registry.run('board.makeExitsTwoWay')
    expect(get().doc.world.boards[2].info.exits[EXIT_WEST]).toBe(1)
    registry.run('view.map')
    expect(get().view.centerMode).toBe('map')
    expect(registry.isChecked('view.map')).toBe(true)
  })
})
