import { afterEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { CommandRegistry } from '../../state/commands'
import { formatKeys } from '../../state/keymaps'
import { pointerStore } from '../../state/slices/pointer'
import { storeWith, withTile, worldWithBoards } from '../../state/testUtils'
import { bstrToUnicode } from '../../core/cp437'
import { contextTopic, registerCommands } from './commands'
import { TUTORIAL_WORLD_NAME } from './onboarding/tutorialStore'

const IDS = ['help.open', 'help.context', 'help.elements', 'help.oopTutorial', 'help.oopReference', 'help.shortcuts', 'help.restartTutorial', 'help.licences']

function setup() {
  const store = storeWith(withTile(worldWithBoards(2), 1, 31, 12, E.LION, 0x0c))
  store.getState().editor.switchBoard(1, { via: 'api' })
  store.getState().editor.setCursor(31, 12)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCommands(registry)
  return { store, registry }
}

afterEach(() => {
  pointerStore.setState({ hover: null, lastPointerTs: 0, lastKeyTs: 0 })
})

describe('WP11 commands (BUILD-PLAN §5)', () => {
  it('registers every catalogued id in the Help category', () => {
    const { registry } = setup()
    for (const id of IDS) {
      expect(registry.has(id), id).toBe(true)
      expect(registry.get(id)?.category).toBe('Help')
    }
  })

  it('binds help per preset (UI-SPEC §20.2) and Shift+F1 everywhere', () => {
    const { registry } = setup()
    expect(formatKeys(registry.keysFor('help.open', 'modern'))).toBe('Shift+H')
    expect(formatKeys(registry.keysFor('help.open', 'zzt'))).toBe('H, Shift+H')
    expect(formatKeys(registry.keysFor('help.open', 'kevedit'))).toBe('H')
    for (const p of ['modern', 'zzt', 'kevedit'] as const) expect(formatKeys(registry.keysFor('help.context', p))).toBe('Shift+F1')
    expect(registry.keysFor('help.licences', 'modern')).toEqual([])
  })

  it('matches the keys in board scope', () => {
    const { registry } = setup()
    const ev = (key: string, shiftKey = false) => ({ key, code: `Key${key.toUpperCase()}`, ctrlKey: false, shiftKey, altKey: false, metaKey: false })
    expect(registry.match(ev('H', true), 'board', 'modern')?.id).toBe('help.open')
    expect(registry.match(ev('h'), 'board', 'kevedit')?.id).toBe('help.open')
    expect(registry.match(ev('h'), 'board', 'modern')).toBeUndefined()
    expect(registry.match({ key: 'F1', code: 'F1', ctrlKey: false, shiftKey: true, altKey: false, metaKey: false }, 'board', 'zzt')?.id).toBe('help.context')
  })

  it('help.open toggles the drawer', () => {
    const { store, registry } = setup()
    registry.run('help.open')
    expect(store.getState().view.layout.helpOpen).toBe(true)
    expect(registry.isChecked('help.open')).toBe(true)
    registry.run('help.open')
    expect(store.getState().view.layout.helpOpen).toBe(false)
  })

  it('topic commands open the drawer at their page', () => {
    const { store, registry } = setup()
    const cases: Record<string, string> = {
      'help.elements': 'elements',
      'help.oopTutorial': 'oop:tutorial',
      'help.oopReference': 'oop:reference',
      'help.shortcuts': 'keys',
      'help.licences': 'about',
    }
    for (const [id, topic] of Object.entries(cases)) {
      registry.run(id)
      expect(store.getState().view.layout).toMatchObject({ helpOpen: true, helpTopic: topic })
    }
  })

  it('context help explains the element at the keyboard cursor, or the hovered cell if the mouse moved last', () => {
    const { store, registry } = setup()
    registry.run('help.context')
    expect(store.getState().view.layout.helpTopic).toBe(`element:${E.LION}`)
    pointerStore.setState({ hover: { x: 1, y: 1 }, lastPointerTs: 10, lastKeyTs: 5 })
    expect(contextTopic(store.getState())).toBe(`element:${E.NORMAL}`) // the default board border
    pointerStore.setState({ hover: { x: 1, y: 1 }, lastPointerTs: 10, lastKeyTs: 20 })
    expect(contextTopic(store.getState())).toBe(`element:${E.LION}`)
  })

  it('restart tutorial starts the tour at step 1 and clears tour progress', () => {
    const { store, registry } = setup()
    store.getState().prefs.set('onboarding', { ...store.getState().prefs.onboarding, tourStep: null, completed: ['tour', 'tour:walls'], welcomeDone: true })
    registry.run('help.restartTutorial')
    expect(store.getState().prefs.onboarding).toMatchObject({ tourStep: 0, completed: [], welcomeDone: true })
  })

  it('from Home it creates the MYFIRST world and tours that, not the last world (UI-SPEC §18.3)', () => {
    const { store, registry } = setup()
    const last = store.getState().doc.world
    store.getState().view.setScreen('home')
    registry.run('help.restartTutorial')
    const s = store.getState()
    expect(s.view.screen).toBe('editor')
    expect(s.doc.world).not.toBe(last)
    expect(bstrToUnicode(s.doc.world.info.name)).toBe(TUTORIAL_WORLD_NAME)
    expect(s.prefs.onboarding.tourStep).toBe(0)
    // In the editor it restarts on the open world.
    const open = s.doc.world
    registry.run('help.restartTutorial')
    expect(store.getState().doc.world).toBe(open)
  })
})
