import { afterEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { CommandRegistry } from '../../state/commands'
import { installEditorServices, rectSelection } from '../../state/slices/editor'
import { storeWith, tileAt, worldWithBoards } from '../../state/testUtils'
import { boardUiStore } from './boardUiStore'
import { buildContextMenuItems } from './BoardContextMenu'
import type { MenuEntry, MenuItem } from '../primitives'
import { boardCommands } from './commands'
import { eraseAt, movePlayerTo, placeBrushAt, plotBrushAtCursor } from './placement'

afterEach(() => {
  boardUiStore.setState({ elementMenu: null, findOpen: false, contextMenu: null, geometry: null, zoomAnchor: null })
})

function setup() {
  const store = storeWith(worldWithBoards(3))
  store.getState().editor.switchBoard(1)
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registry.registerAll(boardCommands())
  return { store, registry }
}

describe('WP2 commands (BUILD-PLAN §5)', () => {
  it('registers exactly the catalogue ids', () => {
    const ids = boardCommands().map((c) => c.id)
    for (const id of ['view.zoomIn', 'view.zoomOut', 'view.zoomFit', 'view.zoom1x', 'view.zoom2x', 'view.zoom3x', 'view.zoom4x', 'view.grid', 'view.boardOrMap', 'edit.findOnBoard']) {
      expect(ids).toContain(id)
    }
  })

  it('binds keys per UI-SPEC §20 in every preset without conflicts', () => {
    const { registry } = setup()
    expect(registry.keysFor('view.zoomIn', 'zzt').length).toBeGreaterThan(0)
    expect(registry.keysFor('view.boardOrMap', 'kevedit')).toEqual([{ key: 'm', shift: true }])
    expect(registry.keysFor('edit.findOnBoard', 'zzt')).toEqual([{ key: 'f', ctrl: true }])
    for (const p of ['modern', 'zzt', 'kevedit'] as const) expect(registry.conflicts(p)).toEqual([])
  })

  it('zooms in and out through the offered steps and back to Fit', () => {
    const { store, registry } = setup()
    store.getState().view.setZoom(2)
    registry.run('view.zoomIn')
    expect(store.getState().view.zoomStep).toBe(3)
    expect(store.getState().view.fit).toBe(false)
    registry.run('view.zoomOut')
    registry.run('view.zoomOut')
    expect(store.getState().view.zoomStep).toBe(1)
    registry.run('view.zoom4x')
    expect(store.getState().view.zoomStep).toBe(4)
    expect(registry.isChecked('view.zoom4x')).toBe(true)
    registry.run('view.zoomFit')
    expect(store.getState().view.fit).toBe(true)
  })

  it('Grid is disabled below 2× and toggles the overlay', () => {
    const { store, registry } = setup()
    store.getState().view.setZoom(1)
    expect(registry.isEnabled('view.grid')).toBe(false)
    store.getState().view.setZoom(2)
    expect(registry.isEnabled('view.grid')).toBe(true)
    registry.run('view.grid')
    expect(store.getState().view.overlays.grid).toBe(true)
  })

  it('Shift+M toggles board and map', () => {
    const { store, registry } = setup()
    registry.run('view.boardOrMap')
    expect(store.getState().view.centerMode).toBe('map')
    registry.run('view.boardFromMap')
    expect(store.getState().view.centerMode).toBe('board')
  })

  it('Ctrl+F opens Find on board', () => {
    const { registry } = setup()
    registry.run('edit.findOnBoard')
    expect(boardUiStore.getState().findOpen).toBe(true)
  })
})

describe('board actions (placement.ts) go through doc.apply with core ops', () => {
  it('places the brush, moves the player and erases, each undoable', () => {
    const { store } = setup()
    const get = store.getState
    get().editor.setElement(E.GEM)
    expect(placeBrushAt(get, 10, 10)).toBe(true)
    expect(tileAt(get().doc.world, 1, 10, 10).element).toBe(E.GEM)
    expect(movePlayerTo(get, 12, 12)).toBe(true)
    expect(get().doc.world.boards[1].stats[0]).toMatchObject({ x: 12, y: 12 })
    expect(eraseAt(get, 10, 10)).toBe(true)
    expect(tileAt(get().doc.world, 1, 10, 10).element).toBe(E.EMPTY)
    get().history.undo()
    expect(tileAt(get().doc.world, 1, 10, 10).element).toBe(E.GEM)
  })

  it('refuses the player cell with an explanation and no history', () => {
    const { store } = setup()
    const get = store.getState
    const p = get().doc.world.boards[1].stats[0]
    const before = get().history.past.length
    expect(placeBrushAt(get, p.x, p.y)).toBe(false)
    expect(get().view.hud?.kind).toBe('refusal')
    expect(get().view.hud?.text).toMatch(/player stays/)
    expect(get().history.past.length).toBe(before)
  })

  it('erase honours "Erase leaves: Empty $00"', () => {
    const { store } = setup()
    const get = store.getState
    get().editor.setElement(E.GEM)
    placeBrushAt(get, 3, 3)
    get().prefs.set('eraseLeaves', 'zero')
    eraseAt(get, 3, 3)
    expect(tileAt(get().doc.world, 1, 3, 3)).toEqual({ element: E.EMPTY, color: 0 })
  })

  it('plots at the cursor through WP3’s plotAtCursor when installed', () => {
    const { store } = setup()
    const calls: number[] = []
    const off = installEditorServices({ plotAtCursor: () => calls.push(1) })
    plotBrushAtCursor(store.getState)
    off()
    expect(calls).toEqual([1])
    store.getState().editor.setElement(E.AMMO)
    store.getState().editor.setCursor(4, 4)
    plotBrushAtCursor(store.getState)
    expect(tileAt(store.getState().doc.world, 1, 4, 4).element).toBe(E.AMMO)
  })
})

describe('canvas context menu (§4.7)', () => {
  const labels = (items: MenuEntry[]): string[] => items.filter((i): i is MenuItem => i.type === undefined || i.type === 'item').map((i) => String(i.label))

  it('offers cell actions and hides other packages’ items when unregistered', () => {
    const { store, registry } = setup()
    const items = labels(buildContextMenuItems(store.getState, registry, { x: 10, y: 10 }))
    expect(items).toEqual(['Inspect', 'Pick up as brush', 'Select similar', 'Move player here', 'Delete'])
  })

  it('adds selection commands first when the cell is selected, and edge exits', () => {
    const { store, registry } = setup()
    registry.register({ id: 'edit.copy', title: 'Copy', category: 'Edit', scope: 'global', keys: {}, run: () => true })
    store.getState().editor.setSelection(rectSelection({ x: 1, y: 1 }, { x: 3, y: 3 }))
    const r = store.getState().doc.world
    store.getState().doc.apply('exit', () => ({ ...r, boards: r.boards.map((b, i) => (i === 1 ? { ...b, info: { ...b.info, exits: [2, 0, 0, 0] } } : b)) }))
    const items = labels(buildContextMenuItems(store.getState, registry, { x: 1, y: 1 }))
    expect(items[0]).toBe('Copy')
    expect(items).toContain('Copy tile')
    expect(items.some((l) => l.startsWith('Follow exit north (2'))).toBe(true)
  })

  it('Inspect acts like Ctrl+click: cursor there, inspected, Tile tab of an open right dock (§4.6)', () => {
    const { store, registry } = setup()
    store.getState().view.setLayout({ rightTab: 'stats', rightCollapsed: true })
    const items = buildContextMenuItems(store.getState, registry, { x: 12, y: 7 })
    const inspect = items.find((i): i is MenuItem => (i.type === undefined || i.type === 'item') && i.id === 'inspect')
    inspect?.onSelect?.()
    const s = store.getState()
    expect(s.editor.cursor).toEqual({ x: 12, y: 7 })
    expect(s.editor.inspected).toMatchObject({ boardIndex: 1, x: 12, y: 7 })
    expect(s.view.layout.rightTab).toBe('tile')
    expect(s.view.layout.rightCollapsed).toBe(false)
  })

  it('never offers Delete or Move player on the player cell', () => {
    const { store, registry } = setup()
    const p = store.getState().doc.world.boards[1].stats[0]
    const items = labels(buildContextMenuItems(store.getState, registry, { x: p.x, y: p.y }))
    expect(items).not.toContain('Delete')
    expect(items).not.toContain('Move player here')
  })
})
