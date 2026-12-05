// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CP437Picker, describeChar, navigateChar, recentCharacters } from './CP437Picker'

afterEach(() => cleanup())

const activeCode = (grid: HTMLElement): number => Number(document.getElementById(grid.getAttribute('aria-activedescendant') ?? '')?.getAttribute('data-code'))

describe('CP437Picker (UI-SPEC §10.2 CharPicker)', () => {
  it('navigates a 16×16 grid', () => {
    expect(navigateChar(65, 'ArrowDown')).toBe(81)
    expect(navigateChar(65, 'ArrowUp')).toBe(49)
    expect(navigateChar(5, 'ArrowUp')).toBe(5)
    expect(navigateChar(65, 'Home')).toBe(64)
    expect(navigateChar(65, 'End')).toBe(79)
    expect(navigateChar(65, 'End', true)).toBe(255)
    expect(navigateChar(0, 'ArrowLeft')).toBe(0)
    expect(navigateChar(65, 'x')).toBeNull()
    expect(describeChar(65)).toBe('Char 65 · A · $41')
    expect(describeChar(32)).toBe('Char 32 · $20')
  })

  it('renders 256 cells with the value selected; arrows and Enter pick', () => {
    const onPick = vi.fn()
    render(<CP437Picker value={65} onPick={onPick} />)
    const grid = screen.getByRole('grid', { name: 'Characters' })
    expect(within(grid).getAllByRole('gridcell')).toHaveLength(256)
    expect(within(grid).getByRole('gridcell', { name: 'Char 65 · A · $41' }).getAttribute('aria-selected')).toBe('true')
    expect(activeCode(grid)).toBe(65)
    fireEvent.keyDown(grid, { key: 'ArrowDown' })
    fireEvent.keyDown(grid, { key: 'ArrowRight' })
    expect(activeCode(grid)).toBe(82)
    fireEvent.keyDown(grid, { key: 'Enter' })
    expect(onPick).toHaveBeenCalledWith(82)
    expect(recentCharacters()[0]).toBe(82)
  })

  it('typing a character jumps to it; three digits jump by code', () => {
    render(<CP437Picker value={null} onPick={() => undefined} />)
    const grid = screen.getByRole('grid', { name: 'Characters' })
    fireEvent.keyDown(grid, { key: 'z' })
    expect(activeCode(grid)).toBe(122)
    fireEvent.keyDown(grid, { key: '░' })
    expect(activeCode(grid)).toBe(176)
    fireEvent.keyDown(grid, { key: '2' })
    fireEvent.keyDown(grid, { key: '0' })
    fireEvent.keyDown(grid, { key: '1' })
    expect(activeCode(grid)).toBe(201)
  })

  it('disabled codes cannot be picked; Esc cancels', () => {
    const onPick = vi.fn()
    const onCancel = vi.fn()
    render(<CP437Picker value={10} onPick={onPick} onCancel={onCancel} disabled={[0, 10, 13]} disabledReason="Not allowed in code" />)
    const grid = screen.getByRole('grid', { name: 'Characters' })
    const lf = within(grid).getByRole('gridcell', { name: 'Char 10 · ◙ · $0A' })
    expect(lf.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(lf)
    fireEvent.keyDown(grid, { key: 'Enter' })
    expect(onPick).not.toHaveBeenCalled()
    fireEvent.click(within(grid).getByRole('gridcell', { name: 'Char 11 · ♂ · $0B' }))
    expect(onPick).toHaveBeenCalledWith(11)
    fireEvent.keyDown(grid, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalled()
  })
})
