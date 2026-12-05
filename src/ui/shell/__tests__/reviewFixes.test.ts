/**
 * Review fixes (shell group): Home menus, Board › Add board, palette prefix
 * modes and help topics, Focus-mode exits, prefs cross-tab sync, ZZT preset,
 * Stats under tiles in Expert, the TEXT chip colour.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from '../../../state/commands'
import type { Command } from '../../../state/commands'
import { storeWith, withStat, withTile, worldWithBoards } from '../../../state/testUtils'
import { createAppStore } from '../../../state/store'
import { DEFAULT_PREFS, PREFS_STORAGE_KEY, installPrefsPersistence } from '../../../state/slices/prefs'
import type { PrefsStorage } from '../../../state/slices/prefs'
import type { UiDiagnostic } from '../../../state/types'
import { registerCoreCommands } from '../../../app/coreCommands'
import { E, textElementAttr } from '../../../core/elements'
import { textElementForFg } from '../../../state/slices/editor'
import type { MenuEntry, MenuItem } from '../../primitives'
import { MENUS, buildMenu, buildMenus } from '../menus'
import type { MenuNode } from '../menus'
import { elementItems, emptyMessage, helpItems, objectItems, paletteItems, problemItems } from '../palette'
import { helpSearchApi, loadHelpSearch } from '../helpSearch'
import { registerCommands } from '../commands'
import { installFocusModeExit, layoutAsksForDock } from '../focusExit'
import { installShellPersistence, overlaysFromPrefs } from '../persistence'
import { modeChips } from '../ModeChip'

function setup(world = worldWithBoards(3)) {
  const store = storeWith(world)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerCoreCommands(registry)
  registerCommands(registry)
  return { store, registry }
}

function add(registry: CommandRegistry, c: Partial<Command> & Pick<Command, 'id'>): void {
  registry.register({ title: c.id, category: 'Test', scope: 'global', keys: {}, run: () => {}, ...c })
}

function items(entries: readonly MenuEntry[]): MenuItem[] {
  return entries.filter((e): e is MenuItem => e.type === undefined || e.type === 'item')
}

function memoryStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

function stored(st: { data: Map<string, string> }): Record<string, unknown> {
  return (JSON.parse(st.data.get(PREFS_STORAGE_KEY) ?? '{}') as { prefs?: Record<string, unknown> }).prefs ?? {}
}

afterEach(() => vi.useRealTimers())

describe('menus on Home (xp-4) and Board › Add board (xp-26)', () => {
  it('Home shows only File (New / Open / Open recent) and Help', () => {
    const { store, registry } = setup()
    for (const id of ['file.new', 'file.open', 'file.save', 'file.close', 'board.add', 'world.settings', 'help.open', 'help.licences']) add(registry, { id })
    const env = () => ({ registry, state: store.getState(), preset: 'modern' as const, run: () => {} })
    expect(buildMenus(env()).map((m) => m.id)).toEqual(expect.arrayContaining(['file', 'edit', 'view', 'board', 'world', 'help']))
    store.getState().view.setScreen('home')
    const menus = buildMenus(env())
    expect(menus.map((m) => m.id)).toEqual(['file', 'help'])
    expect(items(menus[0].items).map((i) => i.id)).toEqual(['file.new', 'file.open'])
    expect(items(menus[1].items).map((i) => i.id)).toEqual(['help.open', 'help.licences'])
    expect(buildMenu(env(), 'board')).toEqual([])
    expect(buildMenu(env(), 'edit')).toEqual([])
  })

  it('Add board offers walls, empty and a Linked board submenu per direction', () => {
    const board = MENUS.find((m) => m.id === 'board')
    const addBoard = board?.items.find((n): n is Extract<MenuNode, { submenu: string }> => 'submenu' in n && n.submenu === 'Add board')
    expect(addBoard).toBeDefined()
    const ids = (nodes: readonly MenuNode[]): string[] => nodes.flatMap((n) => ('cmd' in n ? [n.cmd] : 'submenu' in n ? ids(n.items) : []))
    expect(ids(addBoard?.items ?? [])).toEqual(['board.add', 'board.addEmpty', 'board.addLinkedNorth', 'board.addLinkedSouth', 'board.addLinkedWest', 'board.addLinkedEast'])
    const linked = addBoard?.items.find((n) => 'submenu' in n)
    expect(linked && 'submenu' in linked ? linked.submenu : '').toBe('Linked board')
  })
})

describe('command palette prefixes (ba-4) and help topics (xp-27)', () => {
  const diag = (id: string, level: UiDiagnostic['level'], board?: number): UiDiagnostic =>
    ({ id, rule: 'R-DARK-2', severity: 'warn', message: id, explanation: '', location: board === undefined ? {} : { board }, level, title: `Problem ${id}`, fixes: [] }) as unknown as UiDiagnostic

  it("a bare '!' lists every problem, most severe first", () => {
    const { store } = setup()
    store.setState((s) => ({ validation: { ...s.validation, byBoard: { 1: [diag('w1', 'warning', 1), diag('i1', 'info', 1)], 2: [diag('w2', 'warning', 2)] }, world: [diag('b0', 'blocker'), diag('t0', 'tidy')] } }))
    const list = problemItems(store.getState(), '')
    expect(list.map((i) => i.key)).toEqual(['problem:b0', 'problem:w1', 'problem:w2', 'problem:t0', 'problem:i1'])
    expect(problemItems(store.getState(), 'w2').map((i) => i.key)).toEqual(['problem:w2'])
  })

  it("a bare '/' lists every element and a bare '@' every named object on every board", () => {
    const { store } = setup()
    const all = elementItems(store.getState(), '')
    expect(all.length).toBeGreaterThan(40)
    expect(all.map((i) => i.element)).toContain(E.LION)
    let world = worldWithBoards(3)
    world = withTile(world, 1, 4, 4, E.OBJECT, 0x0e)
    world = withStat(world, 1, { x: 4, y: 4, code: '@first\r#end' })
    world = withTile(world, 2, 9, 9, E.OBJECT, 0x0e)
    world = withStat(world, 2, { x: 9, y: 9, code: '@second\r#end' })
    expect(objectItems(world, '').map((i) => i.title)).toEqual(['@first', '@second'])
  })

  // The help search is its own chunk (q-2): load it the way the palette does when it opens.
  beforeAll(async () => {
    await loadHelpSearch()
  })

  it("'?' searches help topics (run opens the Help drawer there) and keeps the Help commands", () => {
    expect(helpSearchApi()).not.toBeNull()
    const { store, registry } = setup()
    add(registry, { id: 'help.shortcuts', title: 'Keyboard shortcuts', category: 'Help' })
    const env = { registry, state: store.getState(), preset: 'modern' as const, recent: [] }
    const { mode, items: hits } = paletteItems(env, '?duplicator', 'commands')
    expect(mode).toBe('help')
    const topic = hits.find((i) => i.action.type === 'help')
    expect(topic).toBeDefined()
    expect(hits.some((i) => i.action.type === 'help' && i.action.topic === `element:${E.DUPLICATOR}`)).toBe(true)
    expect(new Set(hits.map((i) => i.key)).size).toBe(hits.length)
    // Help commands still match.
    expect(paletteItems(env, '?keyboard', 'commands').items.some((i) => i.action.type === 'command' && i.action.id === 'help.shortcuts')).toBe(true)
    // A bare '?' lists the Help commands and the main pages.
    const bare = helpItems(env, '')
    expect(bare.some((i) => i.action.type === 'command')).toBe(true)
    expect(bare.filter((i) => i.action.type === 'help').map((i) => i.title)).toEqual(expect.arrayContaining(['Getting started', 'Engine rules', 'Glossary']))
    expect(emptyMessage('help', 'zzzq')).toBe("No help topics match 'zzzq'.")
  })
})

describe('Focus mode exits when a hidden panel is asked for (xp-8)', () => {
  it('layoutAsksForDock: tab changes, un-collapsing and no-op requests while focus stays on', () => {
    const { store } = setup()
    const v = () => store.getState().view
    v().setLayout({ focusMode: true })
    const a = v().layout
    v().setLayout({ rightTab: 'board', rightCollapsed: false })
    expect(layoutAsksForDock(a, v().layout)).toBe(true)
    const b = v().layout
    v().setLayout({ rightTab: 'board', rightCollapsed: false }) // already the Board tab
    expect(layoutAsksForDock(b, v().layout)).toBe(true)
    const c = v().layout
    v().setLayout({ drawer: { height: 300 } })
    expect(layoutAsksForDock(c, v().layout)).toBe(false)
    const d = v().layout
    v().setLayout({ focusMode: false })
    expect(layoutAsksForDock(d, v().layout)).toBe(false)
  })

  it('code.toggle, Board settings and inspector prompts leave Focus mode; the Essentials passage popover does not', async () => {
    const { store } = setup()
    const stop = installFocusModeExit(store)
    const focus = () => store.getState().view.layout.focusMode
    store.getState().view.setLayout({ focusMode: true })
    store.getState().code.openCode({ boardIndex: 0, statIndex: 0 })
    expect(store.getState().code.panelOpen).toBe(true)
    expect(focus()).toBe(false)
    store.getState().code.closePanel()

    // Board settings / an inspector tab command while that tab is already chosen.
    store.getState().view.setLayout({ focusMode: true })
    store.getState().view.setLayout({ rightTab: store.getState().view.layout.rightTab, rightCollapsed: false })
    await Promise.resolve()
    expect(focus()).toBe(false)

    // A passage placed in Essentials mode: the layout request is followed by the popover prompt.
    store.getState().view.setLayout({ focusMode: true })
    store.getState().doc.apply('Passage', (w) => withStat(withTile(w, 1, 20, 5, E.PASSAGE, 0x1f), 1, { x: 20, y: 5 }))
    store.getState().editor.switchBoard(1, { via: 'api' })
    store.getState().view.setLayout({ rightTab: 'tile', rightCollapsed: false })
    store.getState().editor.startPrompt({ boardIndex: 1, x: 20, y: 5 })
    expect(store.getState().editor.placementPrompt?.element).toBe(E.PASSAGE)
    await Promise.resolve()
    expect(focus()).toBe(true)
    store.getState().editor.acceptPrompt()

    // In Always mode the prompt's fields live in the inspector: Focus mode ends.
    store.getState().prefs.set('placementPrompts', 'always')
    store.getState().editor.startPrompt({ boardIndex: 1, x: 20, y: 5 })
    expect(focus()).toBe(false)
    stop()
  })
})

describe('prefs: cross-tab sync (st-14), ZZT preset (ux-11), Expert overlays (ux-14)', () => {
  it('an older tab never writes back settings another tab changed', () => {
    vi.useFakeTimers()
    const st = memoryStorage()
    const eventsA = new EventTarget()
    const tabA = createAppStore()
    const stopA = installPrefsPersistence(tabA, { storage: st, debounceMs: 10, events: eventsA })
    const tabB = createAppStore()
    const stopB = installPrefsPersistence(tabB, { storage: st, debounceMs: 10, events: null })
    // Tab B switches to Expert.
    tabB.getState().prefs.set('experience', 'expert')
    vi.advanceTimersByTime(20)
    expect(stored(st).experience).toBe('expert')
    // Tab A (no storage event delivered) resizes a dock: its write keeps B's Expert mode and adopts it.
    tabA.getState().prefs.setLayoutPrefs({ leftWidth: 300 })
    vi.advanceTimersByTime(20)
    expect(stored(st)).toMatchObject({ experience: 'expert', layout: expect.objectContaining({ leftWidth: 300 }) })
    expect(tabA.getState().prefs.experience).toBe('expert')

    // A storage event applies the other tab's values at once, without a write-back.
    const writes = vi.spyOn(st, 'setItem')
    tabB.getState().prefs.set('showTips', false)
    vi.advanceTimersByTime(20)
    writes.mockClear()
    eventsA.dispatchEvent(Object.assign(new Event('storage'), { key: PREFS_STORAGE_KEY, newValue: st.data.get(PREFS_STORAGE_KEY) }))
    expect(tabA.getState().prefs.showTips).toBe(false)
    vi.advanceTimersByTime(20)
    expect(writes).not.toHaveBeenCalled()

    // A change made here and not yet written wins over an older stored value.
    tabA.getState().prefs.set('keymap', 'kevedit')
    eventsA.dispatchEvent(Object.assign(new Event('storage'), { key: PREFS_STORAGE_KEY, newValue: JSON.stringify({ version: 1, prefs: { ...DEFAULT_PREFS, experience: 'expert', showTips: false, keymap: 'modern' } }) }))
    expect(tabA.getState().prefs.keymap).toBe('kevedit')
    stopA()
    stopB()
    expect(stored(st).keymap).toBe('kevedit')
  })

  it('the ZZT 3.2 preset also turns on "Open code after placing an object or scroll"', () => {
    const store = createAppStore()
    store.getState().prefs.set('keymap', 'zzt')
    expect(store.getState().prefs).toMatchObject({ placementPrompts: 'always', openCodeAfterPlacing: true })
    store.getState().prefs.set('openCodeAfterPlacing', false)
    expect(store.getState().prefs.openCodeAfterPlacing).toBe(false)
  })

  it('Stats under tiles is on in Expert unless the user chose a default, also when the level changes', () => {
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS }).statsUnder).toBe(false)
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, experience: 'expert' }).statsUnder).toBe(true)
    expect(overlaysFromPrefs({ ...DEFAULT_PREFS, experience: 'expert', defaultOverlays: { statsUnder: false } }).statsUnder).toBe(false)
    const store = createAppStore()
    const stop = installShellPersistence(store, { storage: null, events: null })
    expect(store.getState().view.overlays.statsUnder).toBe(false)
    store.getState().prefs.set('experience', 'expert')
    expect(store.getState().view.overlays.statsUnder).toBe(true)
    store.getState().prefs.set('experience', 'basic')
    expect(store.getState().view.overlays.statsUnder).toBe(false)
    store.getState().prefs.set('defaultOverlays', { statsUnder: false })
    store.getState().prefs.set('experience', 'expert')
    expect(store.getState().view.overlays.statsUnder).toBe(false)
    stop()
  })
})

describe('TEXT chip colour (ux-5)', () => {
  it('shows the colour typing uses (from the choice fg), whatever the brush is', () => {
    const { store } = setup()
    store.getState().editor.setElement(E.SOLID, 'palette')
    store.getState().editor.setChoice({ fg: 14, bg: 0, blink: false })
    store.getState().editor.setMode('text')
    const chip = modeChips(store.getState()).find((c) => c.kind === 'text')
    expect(chip?.attr).toBe(textElementAttr(textElementForFg(14)))
    expect(chip?.attr).not.toBe(0x1f)
  })
})
