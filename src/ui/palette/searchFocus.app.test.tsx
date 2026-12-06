// @vitest-environment jsdom
/**
 * '/' (palette.focusSearch, UI-SPEC §9.1) in the full app: whatever layout
 * the left dock is in — docked, the < 1280 px flyout, the Code-panel
 * squeeze, Focus mode, collapsed, or showing the Boards tab — the key ends
 * with keyboard focus in the element search field (r4-11, bb-5). The
 * ElementPalette that '/' brings up mounts in the same tick as the request.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from '../../app/App'
import { bootstrap } from '../../app/bootstrap'
import { CommandRegistry } from '../../state/commands'
import { appStore } from '../../state/store'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import { shellStore } from '../shell/shellStore'

function resize(width: number, height: number): void {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
    window.dispatchEvent(new Event('resize'))
  })
}

let stopApp: (() => void) | null = null

afterEach(() => {
  cleanup()
  stopApp?.()
  stopApp = null
  act(() => {
    appStore.getState().view.setLayout({ ...DEFAULT_LAYOUT })
    if (appStore.getState().code.panelOpen) appStore.getState().code.closePanel()
    shellStore.getState().setFlyout(null)
  })
})

function mountApp(width: number, height = 900): void {
  // The window size first: a resize after mounting would animate the docked LeftDock out (still mounted).
  resize(width, height)
  const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  stopApp = bootstrap({ registry, store: appStore })
  // The first-run Welcome sheet (WP11) would take the keyboard.
  appStore.getState().prefs.set('onboarding', { ...appStore.getState().prefs.onboarding, welcomeDone: true })
  appStore.getState().prefs.set('keymap', 'modern')
  render(<App registry={registry} />)
  act(() => appStore.getState().view.setScreen('editor'))
}

/** Wait until no element search is mounted (a hidden dock slides out before it unmounts). */
async function paletteGone(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole('searchbox', { name: 'Search elements' })).toBeNull())
}

/** Focus the board (the canvas region) and press '/' there. */
function pressSlashOnBoard(): void {
  const board = document.querySelector<HTMLElement>('[data-region="board"] [tabindex="0"]') ?? document.querySelector<HTMLElement>('[data-region="board"]')
  act(() => {
    if (board) board.focus()
    else (document.activeElement as HTMLElement | null)?.blur()
  })
  const target = (document.activeElement as HTMLElement | null) ?? document.body
  act(() => {
    fireEvent.keyDown(target, { key: '/', code: 'Slash' })
  })
}

function search(): HTMLElement {
  return screen.getByRole('searchbox', { name: 'Search elements' })
}

describe("'/' focuses the element search in every left-dock layout (r4-11, bb-5)", () => {
  it('docked (control)', () => {
    mountApp(1920, 960)
    pressSlashOnBoard()
    expect(document.activeElement).toBe(search())
  })

  it('coming out of Focus mode', async () => {
    mountApp(1920, 960)
    act(() => appStore.getState().view.setLayout({ focusMode: true }))
    await paletteGone()
    pressSlashOnBoard()
    expect(appStore.getState().view.layout.focusMode).toBe(false)
    expect(document.activeElement).toBe(search())
  })

  it('from a collapsed dock', async () => {
    mountApp(1920, 960)
    act(() => appStore.getState().view.setLayout({ leftCollapsed: true }))
    await paletteGone()
    pressSlashOnBoard()
    expect(appStore.getState().view.layout.leftCollapsed).toBe(false)
    expect(document.activeElement).toBe(search())
  })

  it('with the Boards tab showing', async () => {
    mountApp(1920, 960)
    act(() => appStore.getState().view.setLayout({ leftTab: 'boards' }))
    await paletteGone()
    pressSlashOnBoard()
    expect(appStore.getState().view.layout.leftTab).toBe('elements')
    expect(document.activeElement).toBe(search())
  })

  it('below 1280 px: opens the left flyout with the search focused', () => {
    mountApp(1100, 760)
    expect(shellStore.getState().flyout).toBeNull()
    expect(screen.queryByRole('searchbox', { name: 'Search elements' })).toBeNull()
    pressSlashOnBoard()
    expect(shellStore.getState().flyout).toBe('left')
    expect(document.activeElement).toBe(search())
  })

  it('an answered request is not taken again by a palette that mounts later', () => {
    mountApp(1100, 760)
    pressSlashOnBoard()
    const field = search()
    expect(document.activeElement).toBe(field)
    // The flyout closed and opened again (rail toggle): its new palette leaves focus alone.
    act(() => shellStore.getState().setFlyout(null))
    act(() => shellStore.getState().setFlyout('left'))
    expect(document.activeElement).not.toBe(search())
  })
})
