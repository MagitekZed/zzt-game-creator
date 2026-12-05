// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { App } from './App'
import { bootstrap } from './bootstrap'
import { CommandRegistry } from '../state/commands'
import { appStore } from '../state/store'
import { describeTarget, focusRegion, currentRegion, cycleRegion } from '../ui/input'

afterEach(() => cleanup())

describe('App (jsdom)', () => {
  it('renders the shell regions with every placeholder and routes keys through the InputDispatcher', () => {
    const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
    const stop = bootstrap({ registry, store: appStore })
    render(<App registry={registry} />)

    expect(screen.getByTestId('AppShell')).toBeTruthy()
    for (const id of ['TopBar', 'ToolRail', 'LeftDock', 'CenterHeader', 'BoardViewport', 'RightDock', 'StatusBar']) {
      expect(screen.getByTestId(id)).toBeTruthy()
    }
    expect(appStore.getState().doc.world.boards).toHaveLength(1)

    const board = screen.getByTestId('BoardViewport')
    act(() => board.focus())
    expect(currentRegion()).toBe('board')
    fireEvent.keyDown(board, { key: 'ArrowRight', code: 'ArrowRight' })
    expect(appStore.getState().editor.cursor).toEqual({ x: 31, y: 12 })

    // Ctrl+K opens the palette layer.
    act(() => {
      fireEvent.keyDown(board, { key: 'k', code: 'KeyK', ctrlKey: true })
    })
    expect(screen.getByTestId('CommandPalette')).toBeTruthy()
    act(() => {
      fireEvent.keyDown(board, { key: 'Escape', code: 'Escape' })
    })
    expect(screen.queryByTestId('CommandPalette')).toBeNull()

    // Code panel replaces the RightDock.
    act(() => appStore.getState().code.openCode({ boardIndex: 0, statIndex: 0 }))
    expect(screen.getByTestId('CodePanel')).toBeTruthy()
    expect(screen.queryByTestId('RightDock')).toBeNull()
    act(() => appStore.getState().code.closePanel())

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
    const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
    bootstrap({ registry, store: appStore })
    render(<App registry={registry} />)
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
  })
})
