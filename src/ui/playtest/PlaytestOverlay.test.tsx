// @vitest-environment jsdom
/**
 * Playtest UI components (jsdom): overlay lifecycle, bar, focus veil, error
 * panel, Press P pill, cheat sheet Type it, Play with… and the pre-flight
 * sheet, and the return of focus to the board.
 */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommandRegistry, CommandRegistryContext } from '../../state/commands'
import { DEFAULT_PLAYTEST_OPTIONS, PLAY_WITH_DIALOG_KIND } from '../../state/slices/playtest'
import { buildPlaytest } from '../../core/playtest'
import type { PreflightDialogProps } from '../../state/slices/playtest'
import { appStore } from '../../state/store'
import { PreflightSheet } from '../validation'
import { withTile, worldWithBoards } from '../../state/testUtils'
import type { DialogState } from '../../state/types'
import { floatingZIndex } from '../primitives'
import { registerCommands } from './commands'
import { PlaytestHost } from './host'
import { PlaytestHostContext } from './hostContext'
import { PlaytestController, PlaytestOverlay, PlayWithDialog } from './index'
import { FakeSession } from './testing'

let sessions: FakeSession[] = []
let host: PlaytestHost
let registry: CommandRegistry

function session(): FakeSession {
  return sessions[sessions.length - 1]
}

function Providers({ children }: { children: ReactNode }) {
  return (
    <CommandRegistryContext.Provider value={registry}>
      <PlaytestHostContext.Provider value={host}>{children}</PlaytestHostContext.Provider>
    </CommandRegistryContext.Provider>
  )
}

function renderUi(ui: ReactNode) {
  return render(<Providers>{ui}</Providers>)
}

beforeEach(() => {
  sessions = []
  host = new PlaytestHost({
    store: appStore,
    baseUrl: '/zzt-game-creator/',
    createSession: () => {
      const s = new FakeSession()
      sessions.push(s)
      return s
    },
    download: () => {},
  })
  registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  registerCommands(registry)
  act(() => {
    appStore.getState().playtest.stop()
    appStore.getState().doc.loadWorld(worldWithBoards(3), undefined, { fileName: 'CASTLE.ZZT', mode: 'preserve' })
    appStore.getState().editor.switchBoard(1)
    appStore.setState((s) => ({ view: { ...s.view, dialogs: [], toasts: [], screen: 'editor' } }))
  })
})

afterEach(() => {
  act(() => appStore.getState().playtest.stop())
  cleanup()
  host.detach()
})

function startBoard(): void {
  act(() => {
    appStore.getState().playtest.start('board')
  })
}

function ready(canInjectKeys = true): void {
  act(() => session().emit('ready', { canInjectKeys, canReadScreen: true }))
}

describe('PlaytestOverlay', () => {
  it('renders nothing while idle', () => {
    renderUi(<PlaytestOverlay />)
    expect(screen.queryByTestId('PlaytestOverlay')).toBeNull()
  })

  it('opens over everything, attaches the emulator and walks the boot steps', () => {
    renderUi(<PlaytestOverlay />)
    startBoard()
    const overlay = screen.getByRole('dialog', { name: 'Playtest' })
    expect(overlay.getAttribute('data-scope')).toBe('playtest')
    expect(screen.getByText('CASTLE')).toBeTruthy()
    expect(screen.getByText(/from 1 Board 1/)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Starting ZZT…')
    // The iframe host is mounted with the app base URL and the run was started.
    expect(session().mounted?.baseUrl).toBe('/zzt-game-creator/')
    expect(session().starts).toHaveLength(1)
    // Menus/tooltips opened on the overlay stack above z 70.
    expect(floatingZIndex('tooltip')).toBe(72)
    ready()
    expect(screen.getByRole('status').textContent).toContain('Pressing P in 1.0 s')
    act(() => session().emit('started', { confirmed: true }))
    expect(screen.getByRole('status').textContent).toContain('Playing · from board 1')
  })

  it('Back to editor returns to idle, removes the overlay and the z floor', async () => {
    renderUi(<PlaytestOverlay />)
    startBoard()
    fireEvent.click(screen.getByRole('button', { name: /Back to editor/ }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(appStore.getState().playtest.status).toBe('idle')
    expect(screen.queryByTestId('PlaytestOverlay')).toBeNull()
    expect(floatingZIndex('tooltip')).toBeUndefined()
  })

  it('Restart starts a fresh run', () => {
    renderUi(<PlaytestOverlay />)
    startBoard()
    fireEvent.click(screen.getByRole('button', { name: /Restart/ }))
    expect(session().starts).toHaveLength(2)
  })

  it('shows the focus veil when the game loses focus; clicking it gives the game the keyboard', () => {
    renderUi(<PlaytestOverlay />)
    startBoard()
    ready()
    expect(screen.queryByText('Click the game to play')).toBeNull()
    act(() => session().emit('focusLost', {}))
    fireEvent.click(screen.getByText('Click the game to play'))
    expect(session().focusCalls).toBe(1)
    act(() => session().emit('focusGained', {}))
    expect(screen.queryByText('Click the game to play')).toBeNull()
  })

  it('a failed start shows Retry, Download test copy and Back to editor', () => {
    renderUi(<PlaytestOverlay />)
    startBoard()
    act(() => session().emit('error', { message: 'The ZZT engine did not finish loading within 30 s.' }))
    const alert = screen.getByRole('alert')
    expect(within(alert).getByText("ZZT couldn't start")).toBeTruthy()
    expect(within(alert).getByText(/within 30 s/)).toBeTruthy()
    expect(within(alert).getByRole('button', { name: /Download test copy/ })).toBeTruthy()
    fireEvent.click(within(alert).getByRole('button', { name: /Retry/ }))
    expect(session().starts).toHaveLength(2)
    expect(appStore.getState().playtest.status).toBe('booting')
  })

  it('without auto-P the title screen asks to press P; the pill presses it', () => {
    renderUi(<PlaytestOverlay />)
    act(() => {
      appStore.getState().playtest.start('board', { options: { ...DEFAULT_PLAYTEST_OPTIONS, autoP: false } })
    })
    ready(true)
    fireEvent.click(screen.getByRole('button', { name: 'Press P to play' }))
    expect(session().pressed).toHaveLength(1)
    expect(appStore.getState().playtest.step).toBe('playing')
  })

  it('cheat sheet: Type it waits until the game is unpaused, then types the command', () => {
    act(() => {
      window.innerWidth = 1920
    })
    renderUi(<PlaytestOverlay />)
    startBoard()
    ready()
    act(() => session().emit('started', { confirmed: true }))
    const sheet = screen.getByTestId('CheatSheet')
    const health = within(sheet).getByRole('button', { name: 'Type it: HEALTH' })
    expect(health.getAttribute('aria-disabled')).toBe('true')
    act(() => appStore.getState().playtest.markGameKey(appStore.getState().playtest.run!.id, 'ArrowUp'))
    expect(health.getAttribute('aria-disabled')).not.toBe('true')
    fireEvent.click(health)
    expect(session().typed).toHaveLength(1)
    expect(session().typed[0]).toHaveLength(8)
  })

  it('cheat sheet: Type it is disabled while ZZT asks a question and after the game ends; the Press P pill returns (r3-4)', () => {
    act(() => {
      window.innerWidth = 1920
    })
    renderUi(<PlaytestOverlay />)
    startBoard()
    ready()
    act(() => session().emit('started', { confirmed: true }))
    act(() => session().emit('paused', { paused: false, state: 'playing' }))
    const sheet = screen.getByTestId('CheatSheet')
    const health = within(sheet).getByRole('button', { name: 'Type it: HEALTH' })
    expect(health.getAttribute('aria-disabled')).not.toBe('true')
    // "End this game?" on the sidebar.
    act(() => session().emit('paused', { paused: true, state: 'busy' }))
    expect(health.getAttribute('aria-disabled')).toBe('true')
    // Y: back on ZZT's title screen.
    act(() => session().emit('paused', { paused: true, state: 'title' }))
    expect(appStore.getState().playtest.step).toBe('title')
    expect(within(screen.getByTestId('CheatSheet')).getByRole('button', { name: 'Type it: HEALTH' }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByRole('button', { name: /Press P/ })).toBeTruthy()
  })

  it('the cheat sheet can be hidden and shown', () => {
    act(() => {
      window.innerWidth = 1920
    })
    renderUi(<PlaytestOverlay />)
    startBoard()
    expect(screen.queryByTestId('CheatSheet')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Hide cheat sheet' }))
    expect(screen.queryByTestId('CheatSheet')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show cheat sheet' }))
    expect(screen.queryByTestId('CheatSheet')).toBeTruthy()
  })
})

describe('PlaytestController', () => {
  it('returns focus to the board when a test ends', async () => {
    vi.useFakeTimers()
    try {
      render(
        <Providers>
          <div data-region="board" tabIndex={0} data-testid="board" />
          <PlaytestController />
          <PlaytestOverlay />
        </Providers>,
      )
      startBoard()
      expect(document.activeElement).not.toBe(screen.getByTestId('board'))
      act(() => appStore.getState().playtest.stop())
      await act(async () => {
        await vi.runAllTimersAsync()
      })
      expect(document.activeElement).toBe(screen.getByTestId('board'))
    } finally {
      vi.useRealTimers()
    }
  })
})

function dialogState(props: Record<string, unknown>): DialogState {
  return { id: 'd1', kind: PLAY_WITH_DIALOG_KIND, modal: true, props }
}

describe('PlayWithDialog', () => {
  it('starts a test with the chosen start, inventory and keys, and remembers them', () => {
    const onClose = vi.fn()
    renderUi(<PlayWithDialog dialog={dialogState({ mode: 'setup', kind: 'board' })} onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: 'Play with…' })).toBeTruthy()
    expect(screen.getByText("Only for this test. Your world isn't changed.")).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'World start' }))
    fireEvent.change(screen.getByLabelText('Health'), { target: { value: '200' } })
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(onClose).toHaveBeenCalled()
    const pt = appStore.getState().playtest
    expect(pt.status).toBe('booting')
    expect(pt.origin?.kind).toBe('world')
    expect(pt.options.overrides).toEqual({ health: 200, keys: [true, false, false, false, false, false, false] })
    expect(appStore.getState().doc.meta.playtestOptions?.overrides.health).toBe(200)
  })

  it('refuses a counter that is not a whole number', () => {
    const onClose = vi.fn()
    renderUi(<PlayWithDialog dialog={dialogState({ mode: 'setup' })} onClose={onClose} />)
    fireEvent.change(screen.getByLabelText('Ammo'), { target: { value: '1.5' } })
    expect(screen.getByText(/whole number/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(onClose).not.toHaveBeenCalled()
    expect(appStore.getState().playtest.status).toBe('idle')
  })

  it('adds a flag by name with core flag rules', () => {
    renderUi(<PlayWithDialog dialog={dialogState({ mode: 'setup' })} onClose={() => {}} />)
    const field = screen.getByLabelText('Add a flag')
    fireEvent.change(field, { target: { value: '1bad' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByText(/starts with a digit/)).toBeTruthy()
    fireEvent.change(field, { target: { value: 'gate' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('button', { name: 'GATE' }).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('pre-flight sheet', () => {
  /** WP10's own sheet for a world whose board 1 has an invalid element (E-ID-1). */
  function preflightDialog(canPlayAnyway: boolean): DialogState {
    const world = withTile(worldWithBoards(2), 1, 5, 6, 200, 0x0f)
    act(() => {
      appStore.getState().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
      appStore.getState().editor.switchBoard(1)
      appStore.getState().view.setLayout({ drawer: { open: false } })
    })
    const blocked = buildPlaytest(world, { startBoard: 1 }).blocked ?? []
    const props: PreflightDialogProps = { mode: 'preflight', kind: 'board', blockers: blocked, canPlayAnyway, options: DEFAULT_PLAYTEST_OPTIONS }
    return dialogState(props as unknown as Record<string, unknown>)
  }

  it('offers Fix first (default) and Play anyway', () => {
    const onClose = vi.fn()
    renderUi(<PlayWithDialog dialog={preflightDialog(true)} onClose={onClose} />)
    expect(screen.getByRole('alertdialog', { name: 'ZZT may crash during this test' })).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Fix first' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play anyway' }))
    expect(onClose).toHaveBeenCalled()
    expect(appStore.getState().playtest.status).toBe('booting')
    expect(appStore.getState().playtest.run?.playAnyway).toBe(true)
  })

  it('without Play anyway it explains that ZZT cannot start the test', () => {
    renderUi(<PlayWithDialog dialog={preflightDialog(false)} onClose={() => {}} />)
    expect(screen.getByRole('alertdialog', { name: "ZZT can't start this test" })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Play anyway' })).toBeNull()
  })

  it('Fix first opens Problems at the first blocker', () => {
    const onClose = vi.fn()
    const d = preflightDialog(true)
    act(() => appStore.getState().editor.switchBoard(0))
    renderUi(<PlayWithDialog dialog={d} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Fix first' }))
    expect(onClose).toHaveBeenCalled()
    expect(appStore.getState().playtest.status).toBe('idle')
    expect(appStore.getState().view.layout.drawer.open).toBe(true)
    expect(appStore.getState().view.layout.drawer.tab).toBe('problems')
    expect(appStore.getState().editor.boardIndex).toBe(1)
    expect(appStore.getState().editor.cursor).toEqual({ x: 5, y: 6 })
  })

  it("Ctrl+Enter with Blockers shows WP9's PreflightSheet; Play anyway opens the playtest", () => {
    act(() => {
      appStore.getState().doc.loadWorld(withTile(worldWithBoards(2), 1, 5, 6, 200, 0x0f), undefined, { fileName: null, mode: 'clean' })
      appStore.getState().editor.switchBoard(1)
    })
    renderUi(
      <>
        <PreflightSheet />
        <PlaytestOverlay />
      </>,
    )
    act(() => {
      registry.run('playtest.board', { source: 'key' })
    })
    expect(appStore.getState().playtest.status).toBe('idle')
    expect(screen.getByText('ZZT may crash during this test')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Play anyway/ }))
    expect(appStore.getState().playtest.status).toBe('booting')
    expect(screen.getByTestId('PlaytestOverlay')).toBeTruthy()
    expect(screen.getByText('Blockers ignored')).toBeTruthy()
  })
})
