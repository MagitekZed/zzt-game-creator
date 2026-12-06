// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { E } from '../../core/elements'
import { appStore } from '../../state/store'
import { tileAt } from '../../state/testUtils'
import { ElementPalette } from './ElementPalette'
import { paletteStore } from './paletteStore'
import { ELEMENT_DRAG_TYPE, cancelMovePlayer, isMovePlayerArmed } from './placement'
import { resetPaletteTestState } from './testSetup'

const s = () => appStore.getState()

beforeEach(() => resetPaletteTestState())
afterEach(() => {
  cancelMovePlayer()
  cleanup()
})

function list(name: string): HTMLElement {
  return screen.getByRole('listbox', { name })
}

function option(name: RegExp | string, within_?: HTMLElement): HTMLElement {
  return (within_ ? within(within_) : screen).getByRole('option', { name })
}

describe('ElementPalette (UI-SPEC §9.1)', () => {
  it('lists the F1 items with shortcut letters and sets the brush on click', () => {
    render(<ElementPalette />)
    const items = list('Items elements')
    expect(within(items).getAllByRole('option').map((o) => o.getAttribute('data-element'))).toEqual(['4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '16', '17'])
    expect(within(items).getByText('Items:')).toBeTruthy()
    expect(within(items).getByText('Conveyors:')).toBeTruthy()
    fireEvent.click(option(/^Gem, shortcut G/, items))
    expect(s().editor.brush).toMatchObject({ element: E.GEM, colour: 0x0e, source: 'palette' })
    expect(option(/^Gem/, items).getAttribute('aria-selected')).toBe('true')
    expect(s().editor.slots[0]?.element).toBe(E.GEM)
  })

  it('switches category tabs and marks stat elements', () => {
    render(<ElementPalette />)
    fireEvent.click(screen.getByRole('radio', { name: 'Creatures' }))
    expect(paletteStore.getState().category).toBe('creatures')
    const lion = option(/^Lion, uses a stat, shortcut L/, list('Creatures elements'))
    fireEvent.click(lion)
    expect(s().editor.brush).toMatchObject({ element: E.LION, colour: 0x0c })
    expect(s().editor.brush.stat).toMatchObject({ cycle: 2, p1: 4 })
  })

  it('searches every category from any tab; the empty state suggests words (§9.1, §19)', () => {
    render(<ElementPalette />)
    const search = screen.getByRole('searchbox', { name: 'Search elements' })
    fireEvent.change(search, { target: { value: 'teleport' } })
    const results = list('Matching elements')
    expect(within(results).getAllByRole('option').map((o) => o.getAttribute('data-element'))).toEqual([String(E.DOOR), String(E.PASSAGE), String(E.TRANSPORTER)])
    expect(within(results).getByText('Items')).toBeTruthy()
    expect(within(results).getByText('Terrain')).toBeTruthy()
    expect(paletteStore.getState().category).toBe('items')
    // Enter in the search field chooses the first match.
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(s().editor.brush.element).toBe(E.DOOR)

    fireEvent.change(search, { target: { value: 'xyzzy' } })
    expect(screen.getByText("No element matches 'xyzzy'.")).toBeTruthy()
    expect(screen.getByText('Try:')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Search for creature' }))
    expect(paletteStore.getState().query).toBe('creature')
    expect(document.activeElement).toBe(search)
    expect(option(/^Lion/, list('Matching elements'))).toBeTruthy()
  })

  it('marks the category tabs as the F-menu anchor (data-palette-tabs)', () => {
    render(<ElementPalette />)
    const anchor = document.querySelector('[data-palette-tabs]')
    expect(anchor).not.toBeNull()
    expect(anchor?.contains(screen.getByRole('radiogroup', { name: 'Element categories' }))).toBe(true)
  })

  it('the Grid view toggle sits in the search row: the six tabs have their row to themselves (r4-5, bb-9)', () => {
    render(<ElementPalette />)
    const tabs = document.querySelector('[data-palette-tabs]') as HTMLElement
    const toggle = screen.getByRole('button', { name: 'Grid view' })
    // Nothing in the tab row but the tabs, so nothing can sit on top of 'All' in a narrow dock.
    expect(tabs.contains(toggle)).toBe(false)
    expect(Array.from(tabs.children)).toEqual([screen.getByRole('radiogroup', { name: 'Element categories' })])
    expect(within(tabs).getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Favourites and recent', 'Items', 'Creatures', 'Terrain', 'Text', 'All'])
    expect(toggle.parentElement?.contains(screen.getByRole('searchbox', { name: 'Search elements' }))).toBe(true)
  })

  it('the category tabs wrap instead of scrolling under a hidden scrollbar (CSS contract, r4-5, bb-9)', () => {
    // jsdom has no layout: check the stylesheet. At 125 % UI scale the six labels need ~242 px of a 196–336 px row.
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ElementPalette.module.css'), 'utf8')
    const rule = (selector: string): string => {
      const at = css.indexOf(`${selector} {`)
      expect(at, selector).toBeGreaterThanOrEqual(0)
      return css.slice(at, css.indexOf('}', at))
    }
    const categories = rule('.tabsRow .categories')
    expect(categories).toMatch(/flex-wrap:\s*wrap/)
    expect(categories).toMatch(/height:\s*auto/)
    expect(css).not.toMatch(/scrollbar-width:\s*none/)
    expect(css).not.toMatch(/\.categories::-webkit-scrollbar/)
    expect(rule('.tabsRow .categories button')).toMatch(/flex:\s*1 0 auto/)
  })

  it('grid view: 6-column tiles with the same options and 2-D arrow keys (§9.1)', () => {
    render(<ElementPalette />)
    const toggle = screen.getByRole('button', { name: 'Grid view' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toggle)
    expect(paletteStore.getState().view).toBe('grid')
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    const lb = list('Items elements')
    expect(lb.getAttribute('data-view')).toBe('grid')
    expect(within(lb).getAllByRole('option')).toHaveLength(13)
    act(() => lb.focus())
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Player/, lb).id)
    fireEvent.keyDown(lb, { key: 'ArrowDown' })
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Scroll/, lb).id)
    fireEvent.keyDown(lb, { key: 'ArrowDown' })
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Clockwise/, lb).id)
    fireEvent.keyDown(lb, { key: 'ArrowUp' })
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Scroll/, lb).id)
    fireEvent.keyDown(lb, { key: 'ArrowRight' })
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Passage/, lb).id)
    expect(paletteStore.getState().category).toBe('items')
    fireEvent.keyDown(lb, { key: 'Enter' })
    expect(s().editor.brush.element).toBe(E.PASSAGE)
    fireEvent.click(toggle)
    expect(list('Items elements').getAttribute('data-view')).toBe('list')
  })

  it('is keyboard operable: arrows, shortcut letters, Enter, Shift+Enter, * and ←/→', () => {
    s().editor.setCursor(10, 5)
    render(<ElementPalette />)
    const lb = list('Items elements')
    act(() => lb.focus())
    fireEvent.keyDown(lb, { key: 'g' })
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Gem/, lb).id)
    fireEvent.keyDown(lb, { key: 'Enter' })
    expect(s().editor.brush.element).toBe(E.GEM)
    fireEvent.keyDown(lb, { key: 'ArrowDown' })
    expect(lb.getAttribute('aria-activedescendant')).toBe(option(/^Key/, lb).id)
    fireEvent.keyDown(lb, { key: 'Enter', shiftKey: true })
    expect(tileAt(s().doc.world, 0, 10, 5).element).toBe(E.KEY)
    fireEvent.keyDown(lb, { key: '*' })
    expect(s().doc.meta.favourites).toEqual([E.KEY])
    fireEvent.keyDown(lb, { key: 'ArrowRight' })
    expect(paletteStore.getState().category).toBe('creatures')
  })

  it('double-click places at the keyboard cursor', () => {
    s().editor.setCursor(12, 7)
    render(<ElementPalette />)
    fireEvent.doubleClick(option(/^Torch/))
    expect(tileAt(s().doc.world, 0, 12, 7)).toEqual({ element: E.TORCH, color: 0x06 })
    expect(s().history.past[0].label).toBe('Place Torch')
  })

  it('double-clicking Passage opens the Essentials destination prompt, like the F-menu (§10.4)', () => {
    s().editor.setCursor(12, 7)
    render(<ElementPalette />)
    fireEvent.doubleClick(option(/^Passage/))
    expect(s().editor.placementPrompt).toMatchObject({ element: E.PASSAGE, ref: { x: 12, y: 7 } })
    act(() => s().editor.acceptPrompt())
    expect(tileAt(s().doc.world, 0, 12, 7).element).toBe(E.PASSAGE)
  })

  it("discloses elements ZZT's editor can't place; Unsafe ones need Expert and a confirmation", () => {
    render(<ElementPalette />)
    fireEvent.click(screen.getByRole('radio', { name: 'Terrain' }))
    const disclosure = screen.getByRole('button', { name: /Not in ZZT's editor \(6\)/ })
    expect(disclosure.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(disclosure)
    const ns = list("Not in ZZT's editor")
    expect(within(ns).getAllByRole('option')).toHaveLength(6)
    expect(option(/^Board edge, trick/, ns)).toBeTruthy()

    act(() => s().prefs.set('experience', 'expert'))
    const monitor = option(/^Monitor, uses a stat, unsafe/, list("Not in ZZT's editor"))
    fireEvent.click(monitor)
    expect(s().editor.brush.element).toBe(E.SOLID)
    const dialog = screen.getByRole('dialog', { name: 'Use Monitor?' })
    expect(within(dialog).getByText(/can end the game when keys such as P, S or Esc are pressed\. Place anyway\?/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Place anyway' }))
    expect(s().editor.brush.element).toBe(E.MONITOR)
  })

  it('drags a row as application/x-zgc-element', () => {
    render(<ElementPalette />)
    const data: Record<string, string> = {}
    const dataTransfer = { setData: vi.fn((t: string, v: string) => (data[t] = v)), effectAllowed: 'none', types: [] as string[] }
    fireEvent.dragStart(option(/^Ammo/), { dataTransfer })
    expect(data[ELEMENT_DRAG_TYPE]).toBe('5')
    expect(data['text/plain']).toBe('Ammo')
  })

  it('the Player row arms the move-player pointer', () => {
    render(<ElementPalette />)
    fireEvent.click(option(/^Player/))
    expect(isMovePlayerArmed()).toBe(true)
    expect(s().editor.brush.element).toBe(E.PLAYER)
    expect(s().view.hud?.text).toContain('Esc cancels')
    cancelMovePlayer()
    expect(s().editor.brush.element).toBe(E.SOLID)
  })

  it('★ shows favourites and recently placed elements', () => {
    render(<ElementPalette />)
    fireEvent.click(screen.getByRole('radio', { name: 'Favourites and recent' }))
    expect(screen.getByText('No favourites yet.')).toBeTruthy()
    act(() => {
      s().doc.setMeta((m) => ({ ...m, favourites: [E.LION, E.GEM], recentElements: [E.WATER] }))
    })
    const lb = list('Favourite and recent elements')
    expect(within(lb).getByText('Favourites')).toBeTruthy()
    expect(within(lb).getByText('Recent')).toBeTruthy()
    act(() => lb.focus())
    fireEvent.keyDown(lb, { key: 'Home' })
    fireEvent.keyDown(lb, { key: 'ArrowDown', altKey: true })
    expect(s().doc.meta.favourites).toEqual([E.GEM, E.LION])
    fireEvent.keyDown(lb, { key: 'Delete' })
    expect(s().doc.meta.favourites).toEqual([E.GEM])
  })

  it('text styles activate the Text tool', () => {
    render(<ElementPalette />)
    fireEvent.click(screen.getByRole('radio', { name: 'Text' }))
    fireEvent.click(option(/^White on red/))
    expect(s().editor.brush.element).toBe(50)
    expect(s().editor.tool).toBe('text')
    expect(screen.getByRole('button', { name: /Insert character/ })).toBeTruthy()
  })

  it('focuses the search field on request (/)', () => {
    render(<ElementPalette />)
    act(() => paletteStore.getState().requestSearchFocus())
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search elements' }))
  })

  it('a palette that mounts with a pending / request takes it; an answered one is not taken again (r4-11, bb-5)', () => {
    // '/' asks before the palette exists (it brings the flyout / dock / Elements tab up in the same tick).
    paletteStore.getState().requestSearchFocus()
    const first = render(<ElementPalette />)
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search elements' }))
    first.unmount()
    act(() => document.body.focus())
    render(<ElementPalette />)
    expect(document.activeElement).not.toBe(screen.getByRole('searchbox', { name: 'Search elements' }))
  })
})
