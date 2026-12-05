// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../core/elements'
import { appStore } from '../../state/store'
import { BrushPanel } from './BrushPanel'
import { paletteStore } from './paletteStore'
import { resetPaletteTestState } from './testSetup'

const s = () => appStore.getState()

beforeEach(() => resetPaletteTestState())
afterEach(() => cleanup())

describe('BrushPanel (UI-SPEC §6.2)', () => {
  it('shows the brush name and colour', () => {
    render(<BrushPanel />)
    expect(screen.getByTestId('brush-name').textContent).toBe('Solid')
    expect(screen.getAllByText('$0E').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Yellow on black').length).toBeGreaterThan(0)
  })

  it('toggles ZZT colours', () => {
    render(<BrushPanel />)
    const toggle = screen.getByRole('button', { name: 'ZZT colours' })
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(toggle)
    expect(s().editor.zztColours).toBe(false)
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
  })

  it('locks fixed ZZT colours and explains them', () => {
    act(() => s().editor.setElement(E.LION))
    render(<BrushPanel />)
    expect(screen.getByRole('img', { name: 'ZZT colour (fixed)' })).toBeTruthy()
    expect(screen.getByTestId('colour-hint').textContent).toBe('Lion always uses $0C in ZZT · D to override')
    fireEvent.click(screen.getByRole('button', { name: 'ZZT colours' }))
    expect(screen.getByText('custom colour')).toBeTruthy()
  })

  it('Simple view: seven swatches set the choice colour', () => {
    act(() => s().editor.setElement(E.DOOR))
    render(<BrushPanel />)
    const group = screen.getByRole('radiogroup', { name: 'Colour' })
    expect(within(group).getAllByRole('radio')).toHaveLength(7)
    fireEvent.click(within(group).getByRole('radio', { name: 'Blue door' }))
    expect(s().editor.choice).toEqual({ fg: 9, bg: 0, blink: false })
    expect(s().editor.brush.colour).toBe(0x1f)
    // Arrow keys move and select.
    const blue = within(group).getByRole('radio', { name: 'Blue door' })
    fireEvent.keyDown(blue, { key: 'ArrowRight' })
    expect(s().editor.choice.fg).toBe(10)
  })

  it('Full view: FG, BG, blink and recent colours', () => {
    render(<BrushPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'More colours ▸' }))
    const fg = screen.getByRole('radiogroup', { name: 'Foreground' })
    expect(within(fg).getAllByRole('radio')).toHaveLength(16)
    fireEvent.click(within(fg).getByRole('radio', { name: 'Foreground 12, Red (OOP: RED)' }))
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Background' })).getByRole('radio', { name: 'Background 1, Dark blue' }))
    expect(s().editor.choice).toEqual({ fg: 12, bg: 1, blink: false })
    // Solid with ZZT colours: background ignored (choice fg on black).
    expect(s().editor.brush.colour).toBe(0x0c)
    fireEvent.click(screen.getByRole('button', { name: 'Blink' }))
    expect(s().editor.choice.blink).toBe(true)
    expect(screen.getByRole('group', { name: 'Recent colours' })).toBeTruthy()
    expect(paletteStore.getState().recentColours[0]).toBe(0x9c)
  })

  it('patterns and slots select brushes', () => {
    render(<BrushPanel />)
    fireEvent.click(screen.getByRole('radio', { name: 'Pattern 3: Breakable' }))
    expect(s().editor.brush.element).toBe(E.BREAKABLE)
    expect(s().editor.slotIndex).toBe(2)
    const empty = screen.getByRole('radio', { name: 'Slot 6: empty' })
    expect(empty.getAttribute('aria-disabled')).toBe('true')
    act(() => s().editor.setElement(E.GEM, 'palette'))
    fireEvent.click(screen.getByRole('radio', { name: /^Slot 6: Gem/ }))
    expect(s().editor.slotIndex).toBe(5)
    fireEvent.click(screen.getByRole('button', { name: 'Lock brush slots' }))
    expect(s().editor.slotsLocked).toBe(true)
    expect(screen.getByText('locked')).toBeTruthy()
  })

  it('edits the brush template and remembers it for the element', () => {
    act(() => s().editor.setElement(E.LION))
    render(<BrushPanel />)
    const line = screen.getByRole('button', { name: /Intelligence 5\/9 · Speed 2/ })
    fireEvent.click(line)
    const dialog = screen.getByRole('dialog', { name: 'New Lions use…' })
    const slider = within(dialog).getByRole('slider', { name: 'Intelligence' })
    fireEvent.keyDown(slider, { key: '9' })
    expect(s().editor.brush.stat?.p1).toBe(8)
    expect(s().doc.meta.elementTemplates[E.LION]?.p1).toBe(8)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset to ZZT defaults' }))
    expect(s().editor.brush.stat?.p1).toBe(4)
    expect(s().doc.meta.elementTemplates[E.LION]).toBeUndefined()
  })

  it('collapses to a strip', () => {
    render(<BrushPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse brush' }))
    expect(s().view.layout.brushCollapsed).toBe(true)
    expect(screen.queryByRole('radiogroup', { name: 'Colour' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Expand brush' })).toBeTruthy()
  })

  it('opens the colour matrix: arrows move, Enter applies', () => {
    render(<BrushPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'Colour matrix' }))
    const grid = screen.getByRole('grid', { name: 'Foreground and background colours' })
    expect(grid.getAttribute('aria-activedescendant')).toMatch(/-0-14$/)
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    fireEvent.keyDown(grid, { key: 'ArrowLeft' })
    fireEvent.keyDown(grid, { key: 'Enter' })
    expect(s().editor.choice).toEqual({ fg: 13, bg: 1, blink: false })
    expect(screen.queryByRole('grid', { name: 'Foreground and background colours' })).toBeNull()
  })

  it('opens the matrix for Shift+K requests', () => {
    render(<BrushPanel />)
    act(() => paletteStore.getState().requestMatrix('keyboard'))
    expect(screen.getByRole('grid', { name: 'Foreground and background colours' })).toBeTruthy()
    act(() => paletteStore.getState().closeMatrix())
  })

  it('shows a code-bearing brush and clears its code', () => {
    act(() =>
      s().editor.setBrush(
        { element: E.OBJECT, colour: 0x0f, stat: { cycle: 3, p1: 2, p2: 0, p3: 0, stepX: 0, stepY: 0, code: '@guard\r#end\r', codeSource: '#1 @guard' } },
        'eyedropper',
      ),
    )
    render(<BrushPanel />)
    expect(screen.getByRole('button', { name: /Object with code \(2 lines\) · from #1 @guard/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear code' }))
    expect(s().editor.brush.stat?.code).toBeUndefined()
    expect(screen.getByRole('button', { name: /Char 2 · Speed 3/ })).toBeTruthy()
  })

  it('shows a Character field for text brushes', () => {
    act(() => s().editor.setElement(49))
    render(<BrushPanel />)
    fireEvent.click(screen.getByRole('button', { name: /Character/ }))
    const grid = screen.getByRole('grid', { name: 'Characters' })
    fireEvent.keyDown(grid, { key: 'A' })
    fireEvent.keyDown(grid, { key: 'Enter' })
    expect(s().editor.brush).toMatchObject({ element: 49, char: 65, colour: 65 })
  })
})
