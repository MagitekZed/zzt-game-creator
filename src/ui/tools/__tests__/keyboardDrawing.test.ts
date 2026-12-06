import { afterEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../../core/elements'
import { statAt } from '../../../core/ops'
import { withTile } from '../../../state/testUtils'
import { toolPreviewStore } from '../types'
import { applyAtCursor, plotAtCursor } from '../keyboardDrawing'
import { chooseMenuElement, menuEntries } from '../elementMenu'
import { boardUiStore } from '../../board/boardUiStore'
import { shellStore } from '../../shell/shellStore'
import { inspectCell } from '../tools/common'
import { showInspectorTab } from '../../inspector/actions'
import type { TestEnv } from './helpers'
import { board, historyLabels, key, layerKey, setup, syntheticSetup, tile } from './helpers'

let env: TestEnv | null = null
afterEach(() => {
  env?.dispose()
  env = null
})

function at(e: TestEnv, x: number, y: number): void {
  e.get().editor.setCursor(x, y)
}

describe('Space (UI-SPEC §20.2)', () => {
  it('Modern Pencil: places the brush at the cursor', () => {
    env = syntheticSetup()
    at(env, 5, 5)
    expect(env.registry.run('draw.applyAtCursor', { source: 'key' })).toBe(true)
    expect(tile(env, 5, 5).element).toBe(E.SOLID)
    expect(historyLabels(env)).toEqual(['Place Solid'])
  })

  it('ZZT preset: plot if Empty, else erase (EditorLoop Space rule)', () => {
    env = syntheticSetup()
    env.get().prefs.set('keymap', 'zzt')
    at(env, 5, 5)
    applyAtCursor(env.get, 'zzt')
    expect(tile(env, 5, 5).element).toBe(E.SOLID)
    applyAtCursor(env.get, 'zzt')
    expect(tile(env, 5, 5)).toEqual({ element: E.EMPTY, colour: 0x0e })
  })

  it('ZZT preset: a stat brush is plotted on Water (PlaceableOnTop), not erased — DEMO.ZZT Terrains', () => {
    env = setup({ boardIndex: 6 })
    env.get().prefs.set('placementPrompts', 'never')
    env.get().editor.setElement(E.LION, 'palette')
    at(env, 7, 4)
    applyAtCursor(env.get, 'zzt')
    expect(tile(env, 7, 4).element).toBe(E.LION)
    expect(board(env).stats[statAt(board(env), 7, 4)].underElement).toBe(E.WATER)
    expect(env.get().view.hud?.text).toBe('Lion on Water')
  })

  it('in mouse modality Space is not consumed (Space+drag pans)', () => {
    env = syntheticSetup()
    env.get().editor.setModality('mouse')
    expect(env.registry.run('draw.applyAtCursor', { source: 'key' })).toBe(false)
  })

  it('Line: Space sets the anchor, arrows preview, Space draws (one step); Esc cancels', () => {
    env = syntheticSetup()
    env.registry.run('tool.line')
    at(env, 5, 5)
    applyAtCursor(env.get)
    expect(env.get().editor.shapeAnchor).toMatchObject({ x: 5, y: 5, tool: 'line' })
    for (let k = 0; k < 4; k++) expect(layerKey(key('ArrowRight'))).toBe(true)
    expect(toolPreviewStore.getState().preview?.label).toBe('5 tiles')
    expect(layerKey(key(' '))).toBe(true)
    expect(env.get().editor.shapeAnchor).toBeNull()
    for (let x = 5; x <= 9; x++) expect(tile(env, x, 5).element).toBe(E.SOLID)
    expect(historyLabels(env)).toEqual(['Line 5 tiles (Solid)'])

    applyAtCursor(env.get)
    layerKey(key('ArrowDown'))
    env.registry.run('app.escape', { scope: 'board' })
    expect(env.get().editor.shapeAnchor).toBeNull()
    expect(toolPreviewStore.getState().preview).toBeNull()
    expect(env.get().history.past.length).toBe(1)
  })

  it('Rectangle and Select use the same two-step', () => {
    env = syntheticSetup()
    env.registry.run('tool.rect')
    at(env, 10, 10)
    applyAtCursor(env.get)
    layerKey(key('ArrowRight'))
    layerKey(key('ArrowDown', { code: 'Numpad2' }))
    expect(toolPreviewStore.getState().preview?.label).toBe('2 × 2 · 4 tiles')
    layerKey(key('Enter'))
    expect(tile(env, 11, 11).element).toBe(E.SOLID)

    env.registry.run('tool.select')
    at(env, 20, 20)
    applyAtCursor(env.get)
    layerKey(key('ArrowLeft'))
    layerKey(key(' '))
    expect(env.get().editor.selection?.bounds).toEqual({ x: 19, y: 20, w: 2, h: 1 })
  })
})

describe('Tab draw mode and plotting', () => {
  it('Tab plots at once and every cursor move plots; the run is ONE undo step', () => {
    env = syntheticSetup()
    at(env, 5, 5)
    env.registry.run('draw.toggleMode', { source: 'key' })
    expect(env.get().editor.mode).toBe('draw')
    expect(tile(env, 5, 5).element).toBe(E.SOLID)
    env.registry.run('cursor.moveRight', { scope: 'board' })
    env.registry.run('cursor.moveRight', { scope: 'board' })
    env.registry.run('cursor.moveDown', { scope: 'board' })
    expect(tile(env, 7, 6).element).toBe(E.SOLID)
    expect(env.get().history.past.length).toBe(1)
    env.registry.run('draw.toggleMode', { source: 'key' })
    expect(env.get().editor.mode).toBe('normal')
  })

  it('ZZT Shift+arrows plot, then move', () => {
    env = syntheticSetup()
    env.get().prefs.set('keymap', 'zzt')
    at(env, 5, 5)
    env.registry.run('cursor.plotMoveRight', { scope: 'board', preset: 'zzt' })
    env.registry.run('cursor.plotMoveRight', { scope: 'board', preset: 'zzt' })
    expect(tile(env, 5, 5).element).toBe(E.SOLID)
    expect(tile(env, 6, 5).element).toBe(E.SOLID)
    expect(tile(env, 7, 5).element).toBe(0)
    expect(env.get().editor.cursor).toEqual({ x: 7, y: 5 })
  })

  it('draw mode with the Eraser erases', () => {
    env = syntheticSetup()
    at(env, 5, 5)
    applyAtCursor(env.get)
    env.registry.run('tool.eraser')
    env.registry.run('draw.toggleMode', { source: 'key' })
    expect(tile(env, 5, 5).element).toBe(E.EMPTY)
  })

  it('the stat limit refuses draw-mode cells with the HUD', () => {
    env = syntheticSetup()
    env.get().prefs.set('placementPrompts', 'never')
    env.get().editor.setElement(E.LION, 'palette')
    // Fill the table to 150 non-player stats, then plot once more.
    for (let k = 0; k < 150; k++) {
      at(env, 2 + (k % 50), 2 + Math.floor(k / 50))
      plotAtCursor(env.get)
    }
    expect(board(env).stats.length).toBe(151)
    at(env, 10, 20)
    plotAtCursor(env.get)
    expect(tile(env, 10, 20).element).toBe(0)
    expect(env.get().view.hud?.text).toMatch(/Stat limit/)
  })

  it('the first plot of a fresh F-menu brush is a single placement with the prompt (WP2 popover path)', () => {
    env = syntheticSetup()
    env.get().prefs.set('placementPrompts', 'always')
    at(env, 8, 8)
    env.get().editor.setElement(E.LION, 'menu')
    plotAtCursor(env.get)
    expect(env.get().editor.placementPrompt).toMatchObject({ element: E.LION, fields: ['p1'] })
    env.get().editor.advancePrompt()
    expect(env.get().editor.placementPrompt).toBeNull()
    expect(historyLabels(env)).toEqual(['Place Lion'])
    // Later plots of the same brush are plain (no prompt).
    at(env, 9, 8)
    plotAtCursor(env.get)
    expect(env.get().editor.placementPrompt).toBeNull()
    expect(tile(env, 9, 8).element).toBe(E.LION)
  })
})

describe('Enter, Insert, Del, F', () => {
  it('Enter inspects (Tile tab) and opens an Object’s code; ZZT/KevEdit also pick it up — DEMO.ZZT Objects', () => {
    env = setup({ boardIndex: 11 })
    const obj = board(env).stats[2]
    at(env, obj.x, obj.y)
    env.get().view.setLayout({ rightTab: 'stats' })
    env.registry.run('draw.inspectAtCursor', { source: 'key', preset: 'modern' })
    expect(env.get().editor.inspected).toMatchObject({ x: obj.x, y: obj.y, statIndex: 2 })
    expect(env.get().view.layout.rightTab).toBe('tile')
    expect(env.get().code.panelOpen).toBe(true)
    expect(env.get().editor.brush.element).toBe(E.SOLID)
    env.registry.run('draw.inspectAtCursor', { source: 'key', preset: 'zzt' })
    expect(env.get().editor.brush.element).toBe(E.OBJECT)
    expect(env.get().editor.brush.source).toBe('pickup')
  })

  it('Insert picks up the cursor tile in every preset', () => {
    env = setup({ boardIndex: 6 })
    at(env, 7, 4)
    env.registry.run('draw.pickUp', { source: 'key' })
    expect(env.get().editor.brush.element).toBe(E.WATER)
  })

  it('Del erases at the cursor, or deletes the selection', () => {
    env = setup({ boardIndex: 6 })
    at(env, 7, 4)
    env.registry.run('draw.erase', { source: 'key' })
    expect(tile(env, 7, 4).element).toBe(E.EMPTY)
    env.registry.run('edit.selectAll', { source: 'key' })
    env.registry.run('draw.erase', { source: 'key' })
    const b = board(env)
    expect(b.stats.length).toBe(1)
    expect(b.elements.filter((e) => e !== E.EMPTY && e !== E.PLAYER).length).toBe(0)
    expect(historyLabels(env)).toEqual(['Erase', 'Delete 60×25'])
  })

  it('F fills the selection with the brush, else flood-fills at the cursor', () => {
    env = syntheticSetup()
    env.get().editor.setSelection(null)
    at(env, 10, 10)
    env.registry.run('draw.fill', { source: 'key' })
    // The whole empty interior is filled (the border and the player are not).
    expect(tile(env, 2, 2).element).toBe(E.SOLID)
    expect(tile(env, 1, 1).element).toBe(E.NORMAL)
    env.get().history.undo()
    env.registry.run('tool.select')
    at(env, 3, 3)
    applyAtCursor(env.get)
    layerKey(key('ArrowRight'))
    layerKey(key(' '))
    env.registry.run('draw.fill', { source: 'key' })
    expect(historyLabels(env).at(-1)).toBe('Fill 2 tiles (Solid)')
  })

  it('Shift+F random-fills from slots 6–0', () => {
    env = syntheticSetup()
    env.get().editor.setElement(E.WATER, 'palette')
    env.get().editor.setElement(E.FOREST, 'palette')
    env.get().editor.setSelection(null)
    env.registry.run('tool.select')
    at(env, 3, 3)
    applyAtCursor(env.get)
    layerKey(key('ArrowRight'))
    layerKey(key('ArrowRight'))
    layerKey(key(' '))
    env.registry.run('draw.randomFill', { source: 'key' })
    for (const x of [3, 4, 5]) expect([E.WATER, E.FOREST]).toContain(tile(env, x, 3).element)
  })
})

describe('Enter and Ctrl+click show the inspector in every layout (r5-9)', () => {
  const narrow = () => vi.stubGlobal('window', { innerWidth: 1100, innerHeight: 800 })
  afterEach(() => {
    vi.unstubAllGlobals()
    shellStore.getState().setFlyout(null)
  })

  it('Enter on a non-program tile closes the Code panel (as Shift+I does) and opens the right flyout below 1280 px', () => {
    env = syntheticSetup()
    env.get().code.openCode({ boardIndex: 1, statIndex: 0 })
    expect(env.get().code.panelOpen).toBe(true)
    at(env, 5, 5)
    narrow()
    env.registry.run('draw.inspectAtCursor', { source: 'key', preset: 'modern' })
    expect(env.get().editor.inspected).toMatchObject({ x: 5, y: 5 })
    expect(env.get().code.panelOpen).toBe(false)
    expect(env.get().view.layout.rightTab).toBe('tile')
    expect(shellStore.getState().flyout).toBe('right')
  })

  it('Enter with the Tile tab already chosen still opens the flyout and leaves Focus mode', () => {
    env = syntheticSetup()
    env.get().view.setLayout({ rightTab: 'tile', focusMode: true })
    at(env, 5, 5)
    narrow()
    env.registry.run('draw.inspectAtCursor', { source: 'key', preset: 'modern' })
    expect(env.get().view.layout.focusMode).toBe(false)
    expect(shellStore.getState().flyout).toBe('right')
  })

  it('Ctrl+click / Inspect reveal the inspector; Select-tool clicks and an open Code panel do not', () => {
    env = syntheticSetup()
    narrow()
    inspectCell(env.get, 4, 4)
    expect(shellStore.getState().flyout).toBeNull()
    inspectCell(env.get, 4, 4, { reveal: true })
    expect(env.get().editor.inspected).toMatchObject({ x: 4, y: 4 })
    expect(shellStore.getState().flyout).toBe('right')
    shellStore.getState().setFlyout(null)
    // Ctrl+click is the Code panel's Follow selection gesture: the panel stays.
    env.get().code.openCode({ boardIndex: 1, statIndex: 0 })
    shellStore.getState().setFlyout(null)
    inspectCell(env.get, 6, 6, { reveal: true })
    expect(env.get().code.panelOpen).toBe(true)
    expect(shellStore.getState().flyout).toBeNull()
  })

  it('Shift+I / Shift+S on the tab already chosen open the flyout (bb-6: the layout does not change)', () => {
    env = syntheticSetup()
    env.get().view.setLayout({ rightTab: 'stats' })
    narrow()
    showInspectorTab('stats', env.get)
    expect(shellStore.getState().flyout).toBe('right')
  })
})

describe('F-menus (§7.10, §9.2)', () => {
  it('F1/F2/F3 open WP2’s ElementMenuPopover', () => {
    env = syntheticSetup()
    env.registry.run('menu.creatures', { source: 'key' })
    expect(boardUiStore.getState().elementMenu?.category).toBe(2)
    boardUiStore.getState().closeElementMenu()
  })

  it('menus are ZZT’s: Items start with the Player (Z) and include the conveyors', () => {
    const items = menuEntries(1)
    expect(items[0]).toMatchObject({ element: E.PLAYER, key: 'Z' })
    expect(items.map((e) => e.key)).toEqual(['Z', 'A', 'T', 'G', 'K', 'D', 'S', 'P', 'U', 'B', 'E', '1', '2'])
    expect(items.find((e) => e.key === '1')?.header).toBe('Conveyors:')
  })

  it('choosing places at the cursor in keyboard modality (prompt per setting); Z moves the player', () => {
    env = syntheticSetup()
    at(env, 12, 12)
    chooseMenuElement(env.get, E.GEM)
    expect(tile(env, 12, 12).element).toBe(E.GEM)
    expect(env.get().editor.brush.element).toBe(E.GEM)
    at(env, 14, 14)
    chooseMenuElement(env.get, E.PLAYER)
    expect(board(env).stats[0]).toMatchObject({ x: 14, y: 14 })
    env.get().editor.setModality('mouse')
    at(env, 16, 16)
    chooseMenuElement(env.get, E.TORCH)
    expect(tile(env, 16, 16).element).toBe(0)
    expect(env.get().editor.brush.element).toBe(E.TORCH)
  })

  it('read-only boards refuse placement with an explanation', () => {
    env = syntheticSetup()
    const w = env.get().doc.world
    const boards = w.boards.slice()
    boards[1] = { ...boards[1], parseError: 'truncated' }
    env.get().doc.loadWorld({ ...withTile(w, 1, 2, 2, 0, 0), boards })
    env.get().editor.switchBoard(1)
    at(env, 5, 5)
    applyAtCursor(env.get)
    expect(env.get().view.hud?.text).toMatch(/read-only/)
  })
})
