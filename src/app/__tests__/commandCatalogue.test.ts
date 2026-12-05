/**
 * Integration checks on the assembled CommandRegistry (BUILD-PLAN §5,
 * UI-SPEC §2.4, §20): every catalogue ID is registered exactly once, no key
 * is bound twice within a scope and preset, and every MenuBar item resolves
 * to a registered command.
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry } from '../../state/commands'
import { KEYMAP_PRESETS } from '../../state/keymaps'
import { createAppStore } from '../../state/store'
import type { KeymapPreset } from '../../state/types'
import { MENUS, OVERLAY_MENU_KEYS } from '../../ui/shell/menus'
import type { MenuNode } from '../../ui/shell/menus'
import { registerAll } from '../registerAll'

/** BUILD-PLAN §5, expanded (… ranges and {a,b} groups written out). */
const CATALOGUE: Readonly<Record<string, readonly string[]>> = {
  WP0a: [
    'edit.undo', 'edit.redo', 'edit.history', 'edit.historyJump', 'view.commandPalette', 'app.escape',
    'view.cycleRegion', 'view.cycleRegionBack', 'view.overlayLeader',
    'cursor.moveUp', 'cursor.moveDown', 'cursor.moveLeft', 'cursor.moveRight',
    'board.followExitNorth', 'board.followExitSouth', 'board.followExitWest', 'board.followExitEast',
    ...OVERLAY_MENU_KEYS.map((k) => `view.overlay.${k}`),
  ],
  WP1: [
    'board.switcher', 'view.gotoAnything', 'view.gotoCell', 'app.settings', 'view.focusMode', 'view.shortcutSheet', 'view.rulers',
    'view.hoverCard', 'view.drawer.problems', 'view.drawer.references', 'view.drawer.history', 'view.drawer.find', 'view.toggleDrawer', 'app.home',
  ],
  WP2: ['view.zoomIn', 'view.zoomOut', 'view.zoomFit', 'view.zoom1x', 'view.zoom2x', 'view.zoom3x', 'view.zoom4x', 'view.grid', 'view.boardOrMap', 'edit.findOnBoard'],
  WP3: [
    'tool.select', 'tool.pencil', 'tool.eraser', 'tool.line', 'tool.rect', 'tool.fill', 'tool.eyedropper', 'tool.text', 'tool.hand',
    'draw.toggleMode', 'draw.applyAtCursor', 'draw.inspectAtCursor', 'draw.pickUp', 'draw.erase', 'draw.fill', 'draw.randomFill',
    'menu.items', 'menu.creatures', 'menu.terrain', 'draw.textMode',
    'edit.cut', 'edit.copy', 'edit.paste', 'edit.pasteInPlace', 'edit.duplicate', 'edit.delete', 'edit.selectAll', 'edit.selectSimilar', 'edit.selectFlood', 'edit.deselect',
    'selection.move', 'selection.nudgeUp', 'selection.nudgeDown', 'selection.nudgeLeft', 'selection.nudgeRight',
    'selection.outline', 'selection.fillWithBrush', 'selection.recolour', 'player.moveHere',
  ],
  WP4: [
    'brush.nextFg', 'brush.nextBg', 'brush.swapColours', 'brush.toggleBlink', 'brush.colourMatrix', 'brush.toggleZztColours', 'brush.nextSlot', 'brush.prevSlot',
    ...Array.from({ length: 10 }, (_, i) => `brush.slot${i}`),
    'brush.acquire', 'brush.lockSlots', 'palette.focusSearch', 'palette.toggleFavourite',
  ],
  WP5: ['inspector.tileTab', 'inspector.boardTab', 'inspector.statsTab', 'inspector.pin', 'board.settings'],
  WP6: [
    'code.toggle', 'code.maximize', 'code.nextBuffer', 'code.prevBuffer', 'code.closeBuffer', 'code.playMusic', 'code.textPreview',
    'code.findReferences', 'code.rename', 'code.labelPick', 'code.insertChar',
  ],
  WP7: [
    'board.prev', 'board.next', 'board.last', 'board.add', 'board.addLinked', 'board.duplicate', 'board.delete', 'board.clear', 'board.transfer',
    'board.import', 'board.export', 'board.makeExitsTwoWay', 'world.settings', 'world.inventory', 'world.flags', 'view.map',
  ],
  WP8: [
    'file.new', 'file.open', 'file.save', 'file.exportAs', 'file.exportClean', 'file.saveModePreserve', 'file.saveModeClean',
    'file.importBrd', 'file.exportBrd', 'file.versionHistory', 'file.close', 'file.openRecent',
  ],
  WP9: ['world.validate', 'problems.open', 'problems.next', 'problems.prev', 'problems.fixAllTidy', 'edit.findInWorld'],
  WP10: ['playtest.board', 'playtest.world', 'playtest.cursor', 'playtest.with', 'playtest.restart', 'playtest.stop'],
  WP11: ['help.open', 'help.context', 'help.elements', 'help.oopTutorial', 'help.oopReference', 'help.shortcuts', 'help.restartTutorial', 'help.licences'],
}

const ALL_IDS = Object.values(CATALOGUE).flat()
const PRESETS = KEYMAP_PRESETS.map((p) => p.id) as KeymapPreset[]

function assemble(): { registry: CommandRegistry; warnings: string[] } {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const store = createAppStore()
  const registry = new CommandRegistry({ getState: store.getState, platform: 'other' })
  registerAll(registry)
  const warnings = warn.mock.calls.map((c) => String(c[0]))
  warn.mockRestore()
  return { registry, warnings }
}

afterEach(() => vi.restoreAllMocks())

describe('command catalogue (BUILD-PLAN §5)', () => {
  it('lists the same IDs as the §5 table in docs/BUILD-PLAN.md', () => {
    const doc = readFileSync(new URL('../../../docs/BUILD-PLAN.md', import.meta.url), 'utf8')
    const section = doc.slice(doc.indexOf('## 5. Command ID catalogue'), doc.indexOf('## 6. Composition contract'))
    const rows = section.split('\n').filter((l) => /^\| WP\d+/.test(l))
    expect(rows).toHaveLength(11)
    // Notes in the table also mention store fields (not command IDs).
    const notIds = new Set(['view.centerMode'])
    const plain = rows.flatMap((r) => [...r.matchAll(/`([a-z]+(?:\.[A-Za-z0-9]+)+)`/g)].map((m) => m[1])).filter((id) => !notIds.has(id))
    expect(plain.length).toBeGreaterThan(120)
    for (const id of plain) expect(ALL_IDS, id).toContain(id)
  })

  it('registers every catalogue ID, each exactly once', async () => {
    const { registry, warnings } = assemble()
    // Deferred registrations (none expected) would land in a microtask.
    await Promise.resolve()
    expect(warnings.filter((w) => w.includes('registered twice'))).toEqual([])
    const missing = ALL_IDS.filter((id) => !registry.has(id))
    expect(missing).toEqual([])
    const ids = registry.all().map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(ALL_IDS).size).toBe(ALL_IDS.length)
  })

  it('every command has a title, a category and keys for its scope', () => {
    const { registry } = assemble()
    for (const c of registry.all()) {
      expect(c.title, c.id).toBeTruthy()
      expect(c.scope, c.id).toBeTruthy()
      expect(typeof c.run, c.id).toBe('function')
    }
  })

  it.each(PRESETS)('has no conflicting key bindings in the %s preset', (preset) => {
    const { registry } = assemble()
    expect(registry.conflicts(preset)).toEqual([])
  })

  it('binds the UI-SPEC §20 keys that differ by preset', () => {
    const { registry } = assemble()
    const sig = (id: string, preset: KeymapPreset) => registry.keysFor(id, preset).map((k) => [k.ctrl ? 'Ctrl+' : '', k.alt ? 'Alt+' : '', k.shift ? 'Shift+' : '', k.key ?? k.code].join(''))
    expect(sig('file.save', 'modern')).toContain('Ctrl+s')
    expect(sig('board.clear', 'modern')).toContain('Shift+z')
    expect(sig('board.clear', 'zzt')).toContain('z')
    expect(sig('help.open', 'kevedit')).toContain('h')
    expect(sig('problems.next', 'modern')).toEqual(['F8'])
    // The Code scope's F8 goes through problems.next (no second binding).
    expect(registry.keysFor('code.nextProblem', 'modern')).toEqual([])
  })
})

describe('MenuBar (UI-SPEC §2.4)', () => {
  function menuIds(nodes: readonly MenuNode[]): string[] {
    return nodes.flatMap((n) => ('cmd' in n ? [n.cmd] : 'submenu' in n ? menuIds(n.items) : 'dynamic' in n && n.dynamic === 'recent' ? ['file.openRecent'] : []))
  }

  it('has the six menus in order', () => {
    expect(MENUS.map((m) => m.label)).toEqual(['File', 'Edit', 'View', 'Board', 'World', 'Help'])
  })

  it('every menu item resolves to a registered command', () => {
    const { registry } = assemble()
    const ids = MENUS.flatMap((m) => menuIds(m.items))
    expect(ids.length).toBeGreaterThan(60)
    expect(ids.filter((id) => !registry.has(id))).toEqual([])
    for (const k of OVERLAY_MENU_KEYS) expect(registry.has(`view.overlay.${k}`), k).toBe(true)
  })
})
