// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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

  it('searches the current tab and offers all elements when nothing matches', () => {
    render(<ElementPalette />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search elements' }), { target: { value: 'lion' } })
    expect(screen.getByText('No “lion” in Items.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Search all elements (1)' }))
    expect(paletteStore.getState().category).toBe('all')
    expect(option(/^Lion/)).toBeTruthy()
    // Enter in the search field chooses the first match.
    fireEvent.keyDown(screen.getByRole('searchbox', { name: 'Search elements' }), { key: 'Enter' })
    expect(s().editor.brush.element).toBe(E.LION)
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
})
