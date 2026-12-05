// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appStore } from '../../state/store'
import { describeTarget, resolveScope } from '../input'
import { resetPaletteTestState } from './testSetup'

// WP7's BoardsTab is built in parallel; the dock only needs to mount it.
vi.mock('../boards/BoardsTab', () => ({ BoardsTab: () => <div data-testid="BoardsTab">boards</div> }))

const { LeftDock, MiniToolbelt } = await import('./LeftDock')

const s = () => appStore.getState()

beforeEach(() => resetPaletteTestState())
afterEach(() => cleanup())

describe('LeftDock (UI-SPEC §2.1, BUILD-PLAN §6)', () => {
  it('hosts Elements and Boards tabs plus the pinned brush', () => {
    render(<LeftDock />)
    expect(screen.getByTestId('LeftDock').getAttribute('data-region')).toBe('leftDock')
    expect(screen.getByTestId('ElementPalette')).toBeTruthy()
    expect(screen.getByTestId('BrushPanel')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Boards' }))
    expect(s().view.layout.leftTab).toBe('boards')
    expect(screen.getByTestId('BoardsTab')).toBeTruthy()
    expect(screen.queryByTestId('ElementPalette')).toBeNull()
    expect(screen.getByTestId('BrushPanel')).toBeTruthy()
  })

  it('resizes within 220–360 and persists the width', () => {
    render(<LeftDock />)
    const handle = screen.getByRole('separator', { name: 'Resize left dock' })
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    expect(s().view.layout.leftWidth).toBe(272)
    expect(s().prefs.layout.leftWidth).toBe(272)
    fireEvent.keyDown(handle, { key: 'End' })
    expect(s().view.layout.leftWidth).toBe(360)
    fireEvent.doubleClick(handle)
    expect(s().view.layout.leftWidth).toBe(264)
  })

  it('collapses; the MiniToolbelt brings it back', () => {
    render(<LeftDock />)
    fireEvent.click(screen.getByRole('button', { name: 'Hide left dock' }))
    expect(s().view.layout.leftCollapsed).toBe(true)
    cleanup()
    render(<MiniToolbelt />)
    fireEvent.click(screen.getByRole('button', { name: /^Brush Solid/ }))
    expect(s().view.layout.leftCollapsed).toBe(false)
  })

  it('keeps board letter keys out of the dock (scope)', () => {
    render(<LeftDock />)
    const toggle = screen.getByRole('button', { name: 'ZZT colours' })
    act(() => toggle.focus())
    const info = describeTarget(toggle)
    expect(resolveScope({ modalOpen: false, playtestActive: false, domScopes: info.domScopes, editable: info.editable })).toBe('global')
    const list = screen.getByRole('listbox', { name: 'Items elements' })
    const li = describeTarget(list)
    expect(resolveScope({ modalOpen: false, playtestActive: false, domScopes: li.domScopes, editable: li.editable })).toBe('list')
  })

  it('MiniToolbelt opens the element flyout', () => {
    render(<MiniToolbelt />)
    fireEvent.click(screen.getByRole('button', { name: 'Elements' }))
    expect(screen.getByTestId('ElementPalette')).toBeTruthy()
  })
})
