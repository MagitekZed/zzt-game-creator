// @vitest-environment jsdom
/**
 * xp-4 / rg-3: on Home only File › New / Open / Open recent, Help and
 * Settings apply. Editor commands are disabled however they are invoked
 * (command palette, keys, menus, the API), so the hidden world never changes.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CommandRegistry, commandAppliesOnScreen } from '../../state/commands'
import { storeWith, worldWithBoards } from '../../state/testUtils'
import { paletteItems, emptyMessage } from '../../ui/shell/palette'
import { registerAll } from '../registerAll'

function setup() {
  const store = storeWith(worldWithBoards(4))
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerAll(registry)
  return { store, registry }
}

const EDITOR_COMMANDS = ['board.add', 'board.addLinkedSouth', 'board.delete', 'board.makeExitsTwoWay', 'world.settings', 'world.flags', 'code.toggle', 'tool.fill', 'draw.erase', 'edit.history', 'view.map', 'problems.open']

describe('commands on Home (xp-4, rg-3)', () => {
  it('editor commands are disabled and do nothing on Home; File/Help/Settings stay enabled', () => {
    const { store, registry } = setup()
    for (const id of ['board.add', 'world.settings', 'tool.fill']) expect(registry.isEnabled(id, { source: 'palette' })).toBe(true)
    store.getState().view.setScreen('home')
    for (const id of EDITOR_COMMANDS) {
      if (registry.has(id)) expect([id, registry.isEnabled(id, { source: 'palette' })]).toEqual([id, false])
    }
    for (const id of ['file.new', 'file.open', 'help.open', 'help.licences', 'app.settings', 'settings.expertMode', 'view.commandPalette']) {
      expect([id, registry.isEnabled(id, { source: 'palette' })]).toEqual([id, true])
    }
    const boards = store.getState().doc.world.boards.length
    const past = store.getState().history.past.length
    expect(registry.run('board.add', { source: 'palette' })).toBe(false)
    expect(registry.run('world.settings', { source: 'palette' })).toBe(false)
    expect(store.getState().doc.world.boards.length).toBe(boards)
    expect(store.getState().history.past.length).toBe(past)
    expect(store.getState().view.dialogs).toEqual([])
  })

  it('the command palette on Home lists no editor commands and no world items', () => {
    const { store, registry } = setup()
    const env = () => ({ registry, state: store.getState(), preset: 'modern' as const, recent: ['board.add', 'help.open'] })
    expect(paletteItems(env(), 'add board', 'commands').items.some((i) => i.action.type === 'command' && i.action.id === 'board.add')).toBe(true)
    store.getState().view.setScreen('home')
    const ids = (q: string) => paletteItems(env(), q, 'commands').items.flatMap((i) => (i.action.type === 'command' ? [i.action.id] : []))
    expect(ids('add board')).toEqual([])
    expect(ids('world settings')).toEqual([])
    expect(ids('')).toEqual(['help.open'])
    expect(ids('new world')).toContain('file.new')
    expect(paletteItems(env(), '@', 'commands').items).toEqual([])
    expect(paletteItems(env(), '!', 'commands').items).toEqual([])
    expect(emptyMessage('boards', '', 'home')).toMatch(/Open a world/)
  })

  it('commandAppliesOnScreen: everything in the editor; only File New/Open, Help and Settings on Home', () => {
    expect(commandAppliesOnScreen('editor', 'board.add')).toBe(true)
    expect(commandAppliesOnScreen('home', 'board.add')).toBe(false)
    expect(commandAppliesOnScreen('home', 'file.save')).toBe(false)
    expect(commandAppliesOnScreen('home', 'file.openRecent')).toBe(true)
    expect(commandAppliesOnScreen('home', 'help.shortcuts')).toBe(true)
    expect(commandAppliesOnScreen('home', 'settings.keymap.zzt')).toBe(true)
  })

  it('BUILD-PLAN §4.7 lists exactly the Home whitelist (OFF_EDITOR_COMMANDS) the registry applies (r1-10)', () => {
    const doc = readFileSync(resolve(process.cwd(), 'docs/BUILD-PLAN.md'), 'utf8')
    const line = doc.split(/\r?\n/).find((l) => l.startsWith('- **Screen gate (rg-3):**'))
    expect(line).toBeDefined()
    const marker = 'OFF_EDITOR_COMMANDS` set ('
    const start = (line ?? '').indexOf(marker)
    expect(start).toBeGreaterThan(0)
    const list = (line ?? '').slice(start + marker.length, (line ?? '').indexOf(')', start + marker.length))
    const documented = [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort()
    const { registry } = setup()
    const live = registry
      .all()
      .map((c) => c.id)
      .filter((id) => commandAppliesOnScreen('home', id) && !id.startsWith('help.') && !id.startsWith('settings.'))
      .sort()
    expect(documented).toEqual(live)
  })
})
