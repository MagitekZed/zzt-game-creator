// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App } from '../../../app/App'
import { bootstrap } from '../../../app/bootstrap'
import { CommandRegistry } from '../../../state/commands'
import { appStore } from '../../../state/store'
import { withTile } from '../../../state/testUtils'
import { E } from '../../../core/elements'
import { placeSingle } from '../../tools'

function resize(width: number, height: number) {
  act(() => {
    Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
    window.dispatchEvent(new Event('resize'))
  })
}

afterEach(() => cleanup())

function mountApp() {
  const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  const stop = bootstrap({ registry, store: appStore })
  // The first-run Welcome sheet (WP11) opens after 900 ms and would take the keyboard under a slow run.
  appStore.getState().prefs.set('onboarding', { ...appStore.getState().prefs.onboarding, welcomeDone: true })
  const utils = render(<App registry={registry} />)
  // WP8 starts on Home; the shell tests look at the editor.
  act(() => appStore.getState().view.setScreen('editor'))
  return { registry, stop, ...utils }
}

describe('AppShell (full app)', () => {
  it('composes the editor regions, toggles Focus mode and opens the History drawer', async () => {
    const { stop } = mountApp()
    expect(screen.getByTestId('AppShell')).toBeTruthy()
    for (const id of ['TopBar', 'ToolRail', 'CenterHeader', 'StatusBar']) expect(screen.getByTestId(id)).toBeTruthy()
    expect(document.querySelector('[data-region="board"]')).not.toBeNull()
    // jsdom is 1024 px wide: below 1280 the banner shows and the menus fold into "Menu" (§2.2).
    expect(screen.getByText('ZZT Game Creator is designed for windows 1280 px or wider.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Menu' })).toBeTruthy()
    act(() => {
      Object.defineProperty(window, 'innerWidth', { value: 1920, configurable: true })
      Object.defineProperty(window, 'innerHeight', { value: 960, configurable: true })
      window.dispatchEvent(new Event('resize'))
    })
    expect(screen.getByRole('menubar', { name: 'Main menu' })).toBeTruthy()
    expect(screen.queryByText('ZZT Game Creator is designed for windows 1280 px or wider.')).toBeNull()
    expect(screen.getByTestId('AppShell').getAttribute('data-bp')).toBe('xl')

    // Ctrl+\ — Focus mode hides the rail (after its slide-out) and both docks.
    act(() => {
      fireEvent.keyDown(document.body, { key: '\\', code: 'Backslash', ctrlKey: true })
    })
    expect(appStore.getState().view.layout.focusMode).toBe(true)
    await waitFor(() => expect(screen.queryByTestId('ToolRail')).toBeNull())
    act(() => {
      fireEvent.keyDown(document.body, { key: '\\', code: 'Backslash', ctrlKey: true })
    })
    expect(screen.getByTestId('ToolRail')).toBeTruthy()

    // History drawer through View › Bottom drawer.
    act(() => appStore.getState().doc.apply('Paint 1 tile', (w) => withTile(w, 0, 3, 3, E.SOLID, 0x0e)))
    act(() => appStore.getState().view.openDrawer('history'))
    const drawer = await screen.findByTestId('BottomDrawer')
    // The History view is a lazy chunk (r4-2).
    expect(await within(drawer).findByText('Paint 1 tile', undefined, { timeout: 15_000 })).toBeTruthy()
    act(() => appStore.getState().view.closeDrawer())

    // Ctrl+K opens the palette; Esc closes it.
    act(() => {
      fireEvent.keyDown(document.body, { key: 'k', code: 'KeyK', ctrlKey: true })
    })
    expect(screen.getByTestId('CommandPalette')).toBeTruthy()
    act(() => {
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape', code: 'Escape' })
    })
    expect(screen.queryByTestId('CommandPalette')).toBeNull()

    // The app mark goes Home (the world is autosaved).
    fireEvent.click(screen.getByRole('button', { name: /Home/ }))
    expect(appStore.getState().view.screen).toBe('home')
    expect(screen.queryByTestId('ToolRail')).toBeNull()
    stop()
  })

  it('short windows keep the tool options: a slim row below XL, the merged TopBar at XL (review ux-1)', () => {
    const { stop } = mountApp()
    resize(1366, 700)
    expect(screen.queryByTestId('CenterHeader')).not.toBeNull() // the merged view controls
    const row = screen.getByTestId('ToolOptionsRow')
    expect(within(row).getByRole('group', { name: 'Tool options' })).toBeTruthy()
    resize(1920, 700)
    expect(screen.queryByTestId('ToolOptionsRow')).toBeNull()
    expect(within(screen.getByTestId('TopBar')).getByRole('group', { name: 'Tool options' })).toBeTruthy()
    resize(1920, 960)
    expect(screen.queryByTestId('ToolOptionsRow')).toBeNull()
    stop()
  })

  it('the Help drawer opens on Home too (review xp-25)', async () => {
    const { stop } = mountApp()
    act(() => appStore.getState().view.setScreen('home'))
    expect(document.querySelector('[data-region="help"]')).toBeNull()
    act(() => appStore.getState().view.openHelp('about'))
    await waitFor(() => expect(document.querySelector('[data-region="help"]')).not.toBeNull())
    act(() => appStore.getState().view.closeHelp())
    stop()
  })

  it('in Focus mode an Essentials passage still gets its destination popover (review xp-7)', async () => {
    const { stop } = mountApp()
    resize(1920, 960)
    act(() => {
      appStore.getState().prefs.set('placementPrompts', 'essentials')
      appStore.getState().editor.switchBoard(1, { via: 'api' })
      appStore.getState().view.setLayout({ focusMode: true })
    })
    await waitFor(() => expect(screen.queryByTestId('ToolRail')).toBeNull())
    act(() => {
      placeSingle(appStore.getState, { x: 20, y: 5 }, 'palette', { ...appStore.getState().editor.brush, element: E.PASSAGE })
    })
    expect(appStore.getState().editor.placementPrompt?.element).toBe(E.PASSAGE)
    expect(await screen.findByRole('dialog', { name: 'Where does this passage lead?' })).toBeTruthy()
    // Focus mode stays on: the popover floats over the board.
    expect(appStore.getState().view.layout.focusMode).toBe(true)
    act(() => appStore.getState().editor.acceptPrompt())
    act(() => appStore.getState().view.setLayout({ focusMode: false }))
    stop()
  })
})
