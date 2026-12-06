// @vitest-environment jsdom
/**
 * The whole app after bootstrap (BUILD-PLAN §6): every region is a real
 * package component (no app/Placeholder is left), the InputDispatcher routes
 * keys, and the Code panel takes the RightDock's place.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { App } from './App'
import { bootstrap } from './bootstrap'
import { CommandRegistry } from '../state/commands'
import { appStore } from '../state/store'
import { describeTarget, focusRegion, currentRegion, cycleRegion } from '../ui/input'
import { E } from '../core/elements'
import { placeElement } from '../core/ops'

function setWindow(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
  window.dispatchEvent(new Event('resize'))
}

function mountApp() {
  const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  const stop = bootstrap({ registry, store: appStore })
  // The Welcome sheet (WP11) would open after 900 ms on a first run and take the keyboard.
  appStore.getState().prefs.set('onboarding', { ...appStore.getState().prefs.onboarding, welcomeDone: true })
  const utils = render(<App registry={registry} />)
  // WP8 starts on Home (§15.1); these tests look at the editor.
  act(() => appStore.getState().view.setScreen('editor'))
  return { registry, stop, ...utils }
}

beforeEach(() => {
  act(() => setWindow(1920, 960))
})
afterEach(() => cleanup())

describe('App (jsdom)', () => {
  it('renders every region from the real packages, with no placeholder left', async () => {
    const { container, stop } = mountApp()
    expect(screen.getByTestId('AppShell').getAttribute('data-bp')).toBe('xl')
    for (const id of ['TopBar', 'ToolRail', 'LeftDock', 'CenterHeader', 'BoardViewport', 'RightDock', 'StatusBar', 'ElementPalette', 'BrushPanel']) {
      expect(screen.getByTestId(id)).toBeTruthy()
    }
    for (const region of ['topBar', 'toolRail', 'leftDock', 'centerHeader', 'board', 'rightDock', 'statusBar']) {
      expect(container.querySelector(`[data-region="${region}"]`), region).not.toBeNull()
    }
    expect(container.querySelector('[data-placeholder]')).toBeNull()
    expect(document.querySelector('[data-placeholder]')).toBeNull()
    // No region fell back to its error boundary.
    expect(screen.queryByText(/hit a problem/i)).toBeNull()

    // Home and the world map render too.
    act(() => appStore.getState().view.setCenterMode('map'))
    // The world map is its own chunk (React.lazy, q-2).
    expect(await screen.findByTestId('WorldMap', undefined, { timeout: 15_000 })).toBeTruthy()
    act(() => appStore.getState().view.setCenterMode('board'))
    act(() => appStore.getState().view.setScreen('home'))
    expect(screen.getByTestId('HomeScreen')).toBeTruthy()
    expect(document.querySelector('[data-placeholder]')).toBeNull()
    act(() => appStore.getState().view.setScreen('editor'))

    // Every bottom-drawer tab renders its package's view (each is a lazy chunk, r4-2).
    for (const [tab, id] of [['problems', 'ProblemsView'], ['find', 'FindView'], ['references', 'ReferencesView']] as const) {
      act(() => appStore.getState().view.openDrawer(tab))
      expect(await screen.findByTestId(id, undefined, { timeout: 15_000 })).toBeTruthy()
    }
    act(() => appStore.getState().view.closeDrawer())
    stop()
  })

  it('routes keys through the InputDispatcher; the Code panel replaces the inspector', async () => {
    const { stop } = mountApp()
    const board = screen.getByTestId('BoardViewport')
    act(() => board.focus())
    expect(currentRegion()).toBe('board')
    const before = appStore.getState().editor.cursor
    fireEvent.keyDown(board, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(appStore.getState().editor.cursor).toEqual({ x: before.x + 1, y: before.y })

    // Ctrl+K opens the palette layer; Esc closes it.
    act(() => {
      fireEvent.keyDown(board, { key: 'k', code: 'KeyK', ctrlKey: true })
    })
    expect(screen.getByTestId('CommandPalette')).toBeTruthy()
    act(() => {
      fireEvent.keyDown(within(screen.getByTestId('CommandPalette')).getByRole('combobox'), { key: 'Escape', code: 'Escape' })
    })
    expect(screen.queryByTestId('CommandPalette')).toBeNull()

    // An object's program opens in the Code panel, in place of the inspector tabs.
    act(() => {
      appStore.getState().doc.apply('Object', (w) => ({ ...w, boards: w.boards.map((b, i) => (i === 0 ? placeElement(b, 5, 5, E.OBJECT, 0x0f).board : b)) }))
    })
    const stats = appStore.getState().doc.world.boards[0].stats
    act(() => appStore.getState().code.openCode({ boardIndex: 0, statIndex: stats.length - 1 }))
    // The Code panel (and CodeMirror) is its own chunk (React.lazy, q-2).
    expect(await screen.findByTestId('CodePanel', undefined, { timeout: 15_000 })).toBeTruthy()
    act(() => appStore.getState().code.closePanel())
    expect(screen.queryByTestId('CodePanel')).toBeNull()
    expect(screen.getByTestId('RightDock')).toBeTruthy()
    stop()
  })

  it('typing in an input never triggers board commands', () => {
    const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
    bootstrap({ registry, store: appStore })
    render(
      <>
        <App registry={registry} />
        <input data-testid="field" />
      </>,
    )
    const input = screen.getByTestId('field')
    act(() => input.focus())
    const before = appStore.getState().editor.cursor
    fireEvent.keyDown(input, { key: 'ArrowLeft', code: 'ArrowLeft' })
    expect(appStore.getState().editor.cursor).toEqual(before)
    expect(describeTarget(input)).toMatchObject({ editable: true })
  })

  it('describeTarget reads scopes, regions and controls; F6 cycles regions', () => {
    const { stop } = mountApp()
    const div = document.createElement('div')
    div.innerHTML = '<section data-region="leftDock" data-scope="list"><button id="b">x</button><div contenteditable="true" id="ce">t</div></section>'
    document.body.appendChild(div)
    const btn = document.getElementById('b')
    expect(describeTarget(btn)).toEqual({ domScopes: ['list'], editable: false, control: true, composite: false, region: 'leftDock' })
    expect(describeTarget(document.getElementById('ce'))).toMatchObject({ editable: true })
    expect(focusRegion('board')).toBe(true)
    act(() => {
      cycleRegion(1)
    })
    expect(currentRegion()).not.toBe('board')
    div.remove()
    stop()
  })
})
