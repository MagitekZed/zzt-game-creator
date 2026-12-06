import { describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from '../../../state/commands'
import type { Command } from '../../../state/commands'
import { keys } from '../../../state/keymaps'
import { storeWith, withStat, withTile, worldWithBoards } from '../../../state/testUtils'
import { registerCoreCommands } from '../../../app/coreCommands'
import { E } from '../../../core/elements'
import { unicodeToBstr } from '../../../core/cp437'
import type { MenuEntry, MenuItem } from '../../primitives'
import { buildMenu, buildMenus, tidySeparators } from '../menus'
import { bestScore, boardItems, cellItems, commandItems, elementItems, fuzzyScore, labelItems, objectItems, paletteItems, parseCellQuery, parseQuery } from '../palette'
import { announceCell, colourName, describeCell, readoutText, shortParamName } from '../readout'
import { boardBreakdown, fallbackMeters, meterDisplay, meterUiLevel, topCodeObjects, worstLevel } from '../meters'
import { bindingConflicts, reservedReason, specFromEvent } from '../keyCapture'
import { historyKind, historyRows, relativeTime } from '../historyRows'
import { balanceColumns, shortcutGroups } from '../shortcuts'
import { changesSinceSave, filterWorldName, worldChipStatus } from '../worldStatus'
import { shellCommands, registerCommands } from '../commands'
import { shellStore } from '../shellStore'
import { modeChips } from '../ModeChip'
import { rectSelection } from '../../../state/slices/editor'
import { meter } from '../../../state/slices/validation'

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

function items(entries: MenuEntry[]): MenuItem[] {
  return entries.filter((e): e is MenuItem => e.type === undefined || e.type === 'item')
}

describe('menus (§2.4)', () => {
  it('builds menus from registered, enabled commands only; separators are tidied', () => {
    const { store, registry } = setup()
    add(registry, { id: 'file.save', title: 'Save world', keys: { modern: keys('Ctrl+S'), zzt: keys('S') } })
    add(registry, { id: 'file.close', enabled: () => false })
    const run = vi.fn()
    const env = { registry, state: store.getState(), preset: 'modern' as const, run }
    const file = buildMenu(env, 'file')
    expect(items(file).map((i) => i.id)).toEqual(['file.save'])
    expect(file.every((e) => e.type !== 'separator')).toBe(true)
    expect(items(file)[0]).toMatchObject({ label: 'Save', shortcut: 'Ctrl+S' })
    items(file)[0].onSelect?.()
    expect(run).toHaveBeenCalledWith('file.save', undefined)
    // ZZT preset shows that preset's key.
    expect(items(buildMenu({ ...env, preset: 'zzt' }, 'file'))[0].shortcut).toBe('S')
    // Edit has undo/redo only when enabled.
    const edit = items(buildMenu(env, 'edit')).map((i) => i.id)
    expect(edit).not.toContain('edit.undo')
    expect(edit).toContain('edit.history')
    store.getState().doc.apply('x', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    expect(items(buildMenu({ ...env, state: store.getState() }, 'edit')).map((i) => i.id)).toContain('edit.undo')
  })

  it('View has overlays as checkable items with their O keys, and the shell toggles', () => {
    const { store, registry } = setup()
    const view = buildMenu({ registry, state: store.getState(), preset: 'modern', run: () => {} }, 'view')
    const overlays = view.find((e) => e.type !== 'separator' && e.type !== 'label' && e.label === 'Overlays') as MenuItem
    const sub = items([...(overlays.submenu ?? [])])
    expect(sub.find((i) => i.id === 'view.overlay.grid')).toMatchObject({ label: 'Grid', checked: false, shortcut: 'O G', keepOpen: true })
    expect(items(view).find((i) => i.id === 'view.focusMode')).toMatchObject({ checked: false, shortcut: 'Ctrl+\\' })
    const drawer = view.find((e) => e.type !== 'separator' && e.type !== 'label' && e.label === 'Bottom drawer') as MenuItem
    expect(items([...(drawer.submenu ?? [])]).map((i) => i.id)).toContain('view.drawer.history')
  })

  it('drops menus that end up empty and stray separators', () => {
    const { store, registry } = setup()
    const menus = buildMenus({ registry, state: store.getState(), preset: 'modern', run: () => {} })
    expect(menus.map((m) => m.id)).not.toContain('world')
    expect(tidySeparators([{ type: 'separator' }, { id: 'a', label: 'A' }, { type: 'separator' }, { type: 'separator' }, { id: 'b', label: 'B' }, { type: 'separator' }])).toHaveLength(3)
  })
})

describe('command palette (§16.2)', () => {
  it('parses prefixes and the go-to base mode', () => {
    expect(parseQuery('#cave')).toEqual({ mode: 'boards', term: 'cave' })
    expect(parseQuery('@guard')).toEqual({ mode: 'objects', term: 'guard' })
    expect(parseQuery('=12,7')).toEqual({ mode: 'cell', term: '12,7' })
    expect(parseQuery('cave', 'goto')).toEqual({ mode: 'goto', term: 'cave' })
    expect(parseQuery('>undo', 'goto')).toEqual({ mode: 'commands', term: 'undo' })
  })

  it('fuzzy scores prefixes above substrings above subsequences', () => {
    expect(fuzzyScore('und', 'Undo')).toBeGreaterThan(fuzzyScore('ndo', 'Undo'))
    expect(fuzzyScore('ndo', 'Undo')).toBeGreaterThan(fuzzyScore('uo', 'Undo'))
    expect(fuzzyScore('xyz', 'Undo')).toBe(-1)
    expect(bestScore('zoom', ['Fit', 'zoom fit'])).toBeGreaterThan(0)
  })

  it('validates go-to-cell coordinates', () => {
    expect(parseCellQuery('12,7')).toMatchObject({ ok: true, x: 12, y: 7 })
    expect(parseCellQuery('12 7')).toMatchObject({ ok: true, x: 12, y: 7 })
    expect(parseCellQuery('61,1')).toMatchObject({ ok: false, message: 'Columns go from 1 to 60' })
    expect(parseCellQuery('1,26')).toMatchObject({ ok: false, message: 'Rows go from 1 to 25' })
    expect(parseCellQuery('12').ok).toBe(false)
    const { store } = setup()
    expect(cellItems(store.getState(), '3,4')[0].action).toEqual({ type: 'locate', target: { boardIndex: 0, x: 3, y: 4 } })
    expect(cellItems(store.getState(), 'x')[0].disabled).toBe(true)
  })

  it('boards match numbers first, then titles', () => {
    const w = worldWithBoards(12)
    const world = { ...w, boards: w.boards.map((b, i) => (i === 3 ? { ...b, title: unicodeToBstr('Crystal cave').value } : b)) }
    expect(boardItems(world, '1', 0)[0].action).toEqual({ type: 'board', index: 1 })
    expect(boardItems(world, '11', 0)[0].action).toEqual({ type: 'board', index: 11 })
    expect(boardItems(world, 'cave', 0)[0].title).toBe('3 · Crystal cave')
    expect(boardItems(world, '', 0)).toHaveLength(12)
  })

  it('finds @objects across the world and :labels on the board', () => {
    let world = worldWithBoards(3)
    world = withTile(world, 2, 10, 5, E.OBJECT, 0x0e)
    world = withStat(world, 2, { x: 10, y: 5, code: '@Guard\r:touch\r#end\r:OPEN\r#end' })
    expect(objectItems(world, 'gua')[0]).toMatchObject({ title: '@guard', action: { type: 'locate', target: { boardIndex: 2, x: 10, y: 5, statIndex: 1 } } })
    const labels = labelItems(world, 2, '').map((i) => i.title)
    expect(labels).toEqual(expect.arrayContaining([':touch', ':open']))
    const open = labelItems(world, 2, 'open')[0]
    expect(open.action).toMatchObject({ type: 'locate', target: { boardIndex: 2, code: { statIndex: 1, line: 4, col: 1 } } })
    expect(labelItems(world, 0, '')).toEqual([])
  })

  it('lists recent commands for an empty query and searches all commands otherwise', () => {
    const { store, registry } = setup()
    const env = { registry, state: store.getState(), preset: 'modern' as const, recent: ['view.focusMode', 'edit.undo', 'nope'] }
    // edit.undo is disabled (nothing to undo) and 'nope' is unknown.
    expect(commandItems(env, '').map((i) => i.title)).toEqual(['Focus mode'])
    const r = commandItems(env, 'focus')
    expect(r[0]).toMatchObject({ title: 'Focus mode', checked: false })
    expect(commandItems(env, 'expert')[0].title).toBe('Expert mode')
    // '?' lists Help commands and help topics (xp-27); topic items open the Help drawer.
    expect(paletteItems(env, '?keyboard', 'commands').items.every((i) => i.detail === 'Help' || i.action.type === 'help')).toBe(true)
  })

  it('elements hide unsafe ones in Basic', () => {
    const { store } = setup()
    expect(elementItems(store.getState(), 'lion')[0]).toMatchObject({ title: 'Brush: Lion', action: { type: 'element', id: E.LION } })
    expect(elementItems(store.getState(), 'monitor')).toHaveLength(0)
    store.getState().prefs.set('experience', 'expert')
    expect(elementItems(store.getState(), 'monitor').length).toBeGreaterThan(0)
  })
})

describe('readout (§5.4)', () => {
  it('describes statless tiles, stats, objects, passages, text and empties', () => {
    let world = worldWithBoards(5)
    world = withTile(world, 1, 12, 7, E.LION, 0x0c)
    world = withStat(world, 1, { x: 12, y: 7, cycle: 2, p1: 5 })
    world = withTile(world, 1, 2, 2, E.SOLID, 0x0e)
    world = withTile(world, 1, 3, 3, E.TEXT_BLUE, 65)
    world = withTile(world, 1, 4, 4, E.EMPTY, 0x1e)
    world = withTile(world, 1, 5, 5, E.PASSAGE, 0x1f)
    world = withStat(world, 1, { x: 5, y: 5, p3: 4 })
    world = withTile(world, 1, 6, 6, E.OBJECT, 0x0f)
    world = withStat(world, 1, { x: 6, y: 6, code: '@guard\r#end' })
    const lion = readoutText(describeCell(world, 1, 12, 7, { expert: true }))
    expect(lion).toContain('12,7')
    expect(lion).toContain('Lion #41')
    expect(lion).toContain('$0C Red on black')
    expect(lion).toContain('Stat 1')
    expect(lion).toContain('· Cyc 2')
    expect(lion).toContain('· Int 5')
    expect(readoutText(describeCell(world, 1, 12, 7))).not.toContain('$0C')
    expect(readoutText(describeCell(world, 1, 2, 2))).toContain('Yellow on black')
    expect(readoutText(describeCell(world, 1, 3, 3))).toContain("Text  white on dark blue · 'A' (65)")
    expect(readoutText(describeCell(world, 1, 4, 4, { expert: true }))).toContain('Empty  hidden colour $1E')
    expect(readoutText(describeCell(world, 1, 5, 5))).toContain('→ 4 Board 4')
    expect(readoutText(describeCell(world, 1, 6, 6))).toContain('@guard · 11 B')
    expect(announceCell(world, 1, 12, 7)).toBe('12, 7. Lion, red on black. Active tile 1.')
  })

  it('names colours and short parameter names', () => {
    expect(colourName(0x8c)).toBe('Red on black blink')
    expect(colourName(0x1f)).toBe('White on dark blue')
    expect(shortParamName('Duplication rate?;SF')).toBe('Rate')
    expect(shortParamName('Intelligence?')).toBe('Int')
  })
})

describe('meters (§14.2)', () => {
  it('formats and levels the meters', () => {
    expect(meterDisplay('bytes', meter(14900, 20000, 19000))).toBe('14.9k / 20k')
    expect(meterDisplay('stats', meter(37, 150, 140))).toBe('37 / 150')
    expect(meterUiLevel('bytes', meter(20000, 20000, 19000))).toBe('warn')
    expect(meterUiLevel('bytes', meter(20001, 20000, 19000))).toBe('block')
    expect(meterUiLevel('stats', meter(150, 150, 140))).toBe('block')
    expect(meterUiLevel('flags', meter(11, 10, 9))).toBe('warn')
  })

  it('computes the fallback meters, the breakdown and the biggest programs with core', () => {
    let world = worldWithBoards(2)
    world = withTile(world, 1, 6, 6, E.OBJECT, 0x0f)
    world = withStat(world, 1, { x: 6, y: 6, code: '@big\r' + 'x'.repeat(300) })
    const m = fallbackMeters(world, 1, { bytes: 19000, stats: 140, boards: 96, flags: 9 })
    expect(m.boards.value).toBe(2)
    expect(m.stats.value).toBe(1)
    const b = boardBreakdown(world.boards[1])
    expect(b.total).toBe(m.bytes.value)
    expect(b.statBytes).toBe(2 * 33)
    expect(topCodeObjects(world.boards[1])[0]).toMatchObject({ name: '@big', statIndex: 1 })
    expect(worstLevel(m)).toBe('normal')
  })
})

describe('key capture (Settings › Keyboard)', () => {
  const ev = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}) => ({ key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods })
  it('turns key events into matcher-compatible specs', () => {
    expect(specFromEvent(ev('b', 'KeyB'))).toEqual({ key: 'b' })
    expect(specFromEvent(ev('B', 'KeyB', { shiftKey: true }))).toEqual({ key: 'b', shift: true })
    expect(specFromEvent(ev('!', 'Digit1', { shiftKey: true }))).toEqual({ code: 'Digit1', shift: true })
    expect(specFromEvent(ev('˚', 'KeyK', { altKey: true }))).toEqual({ key: 'k', alt: true })
    expect(specFromEvent(ev('?', 'Slash', { shiftKey: true }))).toEqual({ key: '?' })
    expect(specFromEvent(ev('F5', 'F5'))).toEqual({ key: 'F5' })
    expect(specFromEvent(ev('Shift', 'ShiftLeft', { shiftKey: true }))).toBeNull()
  })

  it('refuses browser-reserved chords and finds conflicts', () => {
    expect(reservedReason({ key: 'w', ctrl: true })).not.toBeNull()
    expect(reservedReason({ code: 'Digit3', ctrl: true })).not.toBeNull()
    expect(reservedReason({ key: 'f', alt: true })).not.toBeNull()
    expect(reservedReason({ key: 'b', ctrl: true })).toBeNull()
    const { registry } = setup()
    expect(bindingConflicts(registry, 'view.gotoCell', { key: 'p', ctrl: true }, 'modern')).toEqual(['view.gotoAnything'])
    expect(bindingConflicts(registry, 'view.gotoCell', { key: 'j', ctrl: true }, 'modern')).toEqual([])
  })
})

describe('history rows (§16.1)', () => {
  it('lists redo-able changes on top, then applied ones, then Start; indices are jumpTo positions', () => {
    const store = storeWith()
    const doc = () => store.getState().doc
    doc().apply('Paint 1', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    doc().apply('Fill 2', (w) => withTile(w, 0, 4, 3, E.SOLID, 1))
    doc().apply('Delete board 3', (w) => withTile(w, 0, 5, 3, E.SOLID, 1))
    store.getState().history.undo()
    const rows = historyRows(store.getState().history)
    expect(rows.map((r) => [r.index, r.label, r.current, r.redoable])).toEqual([
      [3, 'Delete board 3', false, true],
      [2, 'Fill 2', true, false],
      [1, 'Paint 1', false, false],
      [0, 'Start', false, false],
    ])
    store.getState().history.jumpTo(rows[2].index)
    expect(store.getState().history.past).toHaveLength(1)
    expect(historyRows({ past: [], future: [] })).toEqual([])
    expect(historyKind('Fill 312 tiles (Water)')).toBe('fill')
    expect(historyKind('Draw 34 Solid walls')).toBe('draw')
    expect(relativeTime(0, 5_000)).toBe('just now')
    expect(relativeTime(0, 180_000)).toBe('3 min ago')
  })
})

describe('shortcut sheet (§18.1)', () => {
  it('groups commands with keys per preset and balances columns', () => {
    const { registry } = setup()
    const groups = shortcutGroups(registry, 'modern')
    expect(groups.map((g) => g.category)).toContain('Edit')
    const help = groups.find((g) => g.category === 'Help')
    expect(help?.rows.map((r) => r.id)).toContain('view.shortcutSheet')
    // KevEdit: board.switcher on plain B.
    const kev = shortcutGroups(registry, 'kevedit').flatMap((g) => g.rows).find((r) => r.id === 'board.switcher')
    expect(kev?.keys).toEqual([{ key: 'b' }])
    expect(shortcutGroups(registry, 'modern', 'focus').flatMap((g) => g.rows).map((r) => r.id)).toEqual(['view.focusMode'])
    const cols = balanceColumns(groups, 3)
    expect(cols).toHaveLength(3)
    expect(cols.flat()).toHaveLength(groups.length)
  })
})

describe('world chip (§2.4) and world names (§12)', () => {
  it('reports the file status', () => {
    const store = storeWith()
    expect(worldChipStatus(store.getState(), 0)).toMatchObject({ status: 'notSaved', text: 'Not saved to file yet', tone: 'muted' })
    store.setState((s) => ({ files: { ...s.files, savedRev: s.doc.rev, savedAt: new Date(2026, 0, 1, 12, 4).getTime() } }))
    expect(worldChipStatus(store.getState(), 0)).toMatchObject({ status: 'saved', text: 'Saved 12:04', tone: 'ok' })
    store.getState().doc.apply('a', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
    store.getState().doc.apply('b', (w) => withTile(w, 0, 4, 3, E.SOLID, 1))
    expect(changesSinceSave(store.getState())).toBe(2)
    expect(worldChipStatus(store.getState(), 0)).toMatchObject({ status: 'changed', text: '2 changes since save', tone: 'accent' })
    store.setState((s) => ({ files: { ...s.files, autosave: { state: 'pending', at: null } } }))
    expect(worldChipStatus(store.getState(), 2500).status).toBe('saving')
    expect(worldChipStatus(store.getState(), 500).status).toBe('changed')
  })

  it('filters typed names to ZZT rules', () => {
    expect(filterWorldName('castle')).toEqual({ value: 'CASTLE', rejected: false })
    expect(filterWorldName('my castle!')).toEqual({ value: 'MYCASTLE', rejected: true })
    expect(filterWorldName('ABCDEFGHIJ')).toEqual({ value: 'ABCDEFGH', rejected: true })
    expect(filterWorldName('cave-2')).toEqual({ value: 'CAVE-2', rejected: false })
  })
})

describe('shell commands (§5 WP1)', () => {
  it('registers the catalogue ids without key conflicts in any preset', () => {
    const { registry } = setup()
    for (const id of ['board.switcher', 'view.gotoAnything', 'view.gotoCell', 'app.settings', 'view.focusMode', 'view.shortcutSheet', 'view.rulers', 'view.hoverCard', 'view.drawer.problems', 'view.drawer.references', 'view.drawer.history', 'view.drawer.find', 'view.toggleDrawer', 'app.home']) {
      expect(registry.has(id)).toBe(true)
    }
    const ids = shellCommands().map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const p of ['modern', 'zzt', 'kevedit'] as const) expect(registry.conflicts(p)).toEqual([])
  })

  it('run: settings, shortcut sheet, focus mode, drawers, rulers, hover card, home, palette modes', () => {
    const { store, registry } = setup()
    const s = () => store.getState()
    registry.run('app.settings')
    expect(s().view.dialogs.map((d) => d.kind)).toEqual(['settings'])
    registry.run('app.settings')
    expect(s().view.dialogs).toHaveLength(1)
    registry.run('view.shortcutSheet')
    expect(s().view.dialogs.map((d) => d.kind)).toContain('shortcutSheet')
    registry.run('view.focusMode')
    expect(s().view.layout.focusMode).toBe(true)
    expect(registry.isChecked('view.focusMode')).toBe(true)
    registry.run('view.drawer.history')
    expect(s().view.layout.drawer).toMatchObject({ open: true, tab: 'history' })
    registry.run('view.drawer.history')
    expect(s().view.layout.drawer.open).toBe(false)
    registry.run('view.toggleDrawer')
    expect(s().view.layout.drawer.open).toBe(true)
    registry.run('view.rulers')
    expect(s().view.overlays.rulers).toBe(false)
    expect(registry.isChecked('view.hoverCard')).toBe(true)
    registry.run('view.hoverCard')
    expect(s().prefs.hoverCard).toBe('off')
    registry.run('view.gotoCell')
    expect(s().view.paletteOpen).toBe(true)
    expect(s().view.paletteQuery).toBe('=')
    registry.run('view.gotoAnything')
    expect(shellStore.getState().paletteMode).toBe('goto')
    expect(s().view.paletteQuery).toBe('')
    registry.run('view.gotoAnything')
    expect(s().view.paletteOpen).toBe(false)
    registry.run('app.home')
    expect(s().view.screen).toBe('home')
    expect(registry.isEnabled('app.home')).toBe(false)
    registry.run('settings.keymap.kevedit')
    expect(s().prefs.keymap).toBe('kevedit')
    registry.run('settings.expertMode')
    expect(s().prefs.experience).toBe('expert')
  })

  it('board.switcher opens the switcher (ZZT/KevEdit, menus) or focuses the Boards tab (Modern key)', () => {
    vi.useFakeTimers()
    const { store, registry } = setup()
    shellStore.getState().closeSwitcher()
    registry.run('board.switcher', { source: 'menu' })
    expect(shellStore.getState().switcherOpen).toBe(true)
    shellStore.getState().closeSwitcher()
    store.getState().view.setLayout({ leftCollapsed: true })
    registry.run('board.switcher', { source: 'key', preset: 'modern' })
    expect(shellStore.getState().switcherOpen).toBe(false)
    expect(store.getState().view.layout).toMatchObject({ leftTab: 'boards', leftCollapsed: false })
    registry.run('board.switcher', { source: 'key', preset: 'zzt' })
    expect(shellStore.getState().switcherOpen).toBe(true)
    shellStore.getState().closeSwitcher()
    vi.runAllTimers()
    vi.useRealTimers()
  })
})

describe('mode chips (§4.4)', () => {
  it('reports draw, text, selection, float and the leader', () => {
    const store = storeWith()
    const e = () => store.getState().editor
    expect(modeChips(store.getState())).toEqual([])
    e().setMode('draw')
    expect(modeChips(store.getState()).map((c) => c.label)).toEqual(['Draw'])
    e().setSelection(rectSelection({ x: 2, y: 2 }, { x: 13, y: 7 }))
    e().setLeader('O')
    expect(modeChips(store.getState()).map((c) => c.label)).toEqual(['O…', 'Draw', 'Sel 12×6'])
    e().setMode('text')
    expect(modeChips(store.getState()).find((c) => c.kind === 'text')?.spoken).toBe('Text mode on')
  })
})
