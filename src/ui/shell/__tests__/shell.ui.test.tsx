// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { CommandRegistry, CommandRegistryContext } from '../../../state/commands'
import { keys } from '../../../state/keymaps'
import { appStore } from '../../../state/store'
import { DEFAULT_LAYOUT, DEFAULT_OVERLAYS } from '../../../state/slices/view'
import { DEFAULT_PREFS } from '../../../state/slices/prefs'
import { withStat, withTile, worldWithBoards } from '../../../state/testUtils'
import { registerCoreCommands } from '../../../app/coreCommands'
import { InputDispatcher } from '../../input'
import { clearKeyLayers } from '../../input/layers'
import { E } from '../../../core/elements'
import { bstrToUnicode } from '../../../core/cp437'
import { registerCommands } from '../commands'
import { MenuBar } from '../MenuBar'
import { CommandPalette } from '../CommandPalette'
import { WorldChip } from '../WorldChip'
import { HistoryView } from '../HistoryView'
import { DialogHost } from '../DialogHost'
import { ToastHost } from '../AppShell'
import { CursorReadout, HudController, StatusHint, LimitMeters } from '../StatusBar'
import { BoardNav } from '../BoardNav'
import { ToolRail } from '../ToolRail'
import { CenterHeader } from '../CenterHeader'
import { WhichKey } from '../WhichKey'
import { Announcer } from '../Announcer'
import { shellStore } from '../shellStore'

let registry: CommandRegistry

function reset(world = worldWithBoards(3)): void {
  appStore.setState((s) => ({
    prefs: { ...s.prefs, ...DEFAULT_PREFS },
    view: { ...s.view, dialogs: [], toasts: [], hud: null, paletteOpen: false, paletteQuery: '', layout: DEFAULT_LAYOUT, overlays: DEFAULT_OVERLAYS, screen: 'editor', centerMode: 'board' },
  }))
  appStore.getState().doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
  shellStore.setState({ switcherOpen: false, paletteMode: 'commands', flyout: null })
  registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  registerCoreCommands(registry)
  registerCommands(registry)
  registry.setOverrides({})
}

function ui(node: ReactNode, opts: { dispatcher?: boolean } = {}) {
  return render(
    <CommandRegistryContext.Provider value={registry}>
      {opts.dispatcher && <InputDispatcher registry={registry} />}
      {node}
    </CommandRegistryContext.Provider>,
  )
}

beforeEach(() => reset())
afterEach(() => {
  cleanup()
  clearKeyLayers()
  vi.useRealTimers()
})

describe('MenuBar', () => {
  it('opens menus built from the registry; arrows move between menus; Esc closes', async () => {
    registry.register({ id: 'file.save', title: 'Save', category: 'File', scope: 'global', keys: { modern: keys('Ctrl+S') }, run: () => {} })
    ui(<MenuBar />)
    const bar = screen.getByRole('menubar', { name: 'Main menu' })
    const file = within(bar).getByRole('menuitem', { name: 'File' })
    fireEvent.click(file)
    const menu = await screen.findByRole('menu', { name: 'File' })
    expect(within(menu).getByText('Save')).toBeTruthy()
    expect(within(menu).getByText('Ctrl+S')).toBeTruthy()
    // Unregistered File items are skipped.
    expect(within(menu).queryByText('Open…')).toBeNull()
    fireEvent.keyDown(menu, { key: 'ArrowRight' })
    expect(await screen.findByRole('menu', { name: 'Edit' })).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Edit' }), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  })

  it('collapses into one Menu button with a submenu per menu', async () => {
    ui(<MenuBar collapsed />)
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    const menu = await screen.findByRole('menu', { name: 'Menu' })
    expect(within(menu).getByText('View')).toBeTruthy()
  })
})

describe('CommandPalette', () => {
  it('runs commands, goes to boards (#), cells (=) and @objects', async () => {
    let world = worldWithBoards(4)
    world = withTile(world, 3, 9, 9, E.OBJECT, 0x0f)
    world = withStat(world, 3, { x: 9, y: 9, code: '@door\r#end' })
    reset(world)
    ui(<CommandPalette />)
    act(() => appStore.getState().view.openPalette(''))
    const input = await screen.findByRole('combobox')
    fireEvent.change(input, { target: { value: 'focus mode' } })
    expect(screen.getAllByRole('option')[0].textContent).toContain('Focus mode')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(appStore.getState().view.layout.focusMode).toBe(true)
    expect(appStore.getState().view.paletteOpen).toBe(false)

    act(() => appStore.getState().view.openPalette('#'))
    const boards = await screen.findByRole('combobox')
    fireEvent.change(boards, { target: { value: '#2' } })
    fireEvent.keyDown(boards, { key: 'Enter' })
    expect(appStore.getState().editor.boardIndex).toBe(2)

    act(() => appStore.getState().view.openPalette('='))
    const cell = await screen.findByRole('combobox')
    fireEvent.change(cell, { target: { value: '=70,3' } })
    expect(screen.getByText('Columns go from 1 to 60')).toBeTruthy()
    fireEvent.keyDown(cell, { key: 'Enter' })
    expect(appStore.getState().view.paletteOpen).toBe(true)
    fireEvent.change(cell, { target: { value: '=12,7' } })
    fireEvent.keyDown(cell, { key: 'Enter' })
    expect(appStore.getState().editor.cursor).toEqual({ x: 12, y: 7 })

    act(() => appStore.getState().view.openPalette('@'))
    const obj = await screen.findByRole('combobox')
    fireEvent.change(obj, { target: { value: '@door' } })
    fireEvent.keyDown(obj, { key: 'Enter' })
    expect(appStore.getState().editor.boardIndex).toBe(3)
    expect(appStore.getState().editor.cursor).toEqual({ x: 9, y: 9 })
  })

  it('shows "No commands match" and closes on Escape', async () => {
    ui(<CommandPalette />)
    act(() => appStore.getState().view.openPalette(''))
    const input = await screen.findByRole('combobox')
    fireEvent.change(input, { target: { value: 'zzzzqqq' } })
    expect(screen.getByText("No commands match 'zzzzqqq'.")).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(appStore.getState().view.paletteOpen).toBe(false)
    expect(screen.queryByTestId('CommandPalette')).toBeNull()
  })
})

describe('WorldChip + RenamePopover', () => {
  it('renames through core rules (upper-case, A–Z 0–9 -, ≤ 8) as one undoable change', async () => {
    ui(<WorldChip />)
    fireEvent.click(screen.getByRole('button', { name: /Rename/ }))
    const field = await screen.findByRole('textbox', { name: 'World name' })
    fireEvent.change(field, { target: { value: 'my cave!' } })
    expect((field as HTMLInputElement).value).toBe('MYCAVE')
    expect(screen.getByText('Letters, digits and – only (up to 8)')).toBeTruthy()
    fireEvent.submit(field.closest('form') as HTMLFormElement)
    expect(bstrToUnicode(appStore.getState().doc.world.info.name)).toBe('MYCAVE')
    expect(appStore.getState().history.past.at(-1)?.label).toBe('Rename world to MYCAVE')
    await waitFor(() => expect(screen.getByText('MYCAVE')).toBeTruthy())
    expect(screen.getByText('Not saved to file yet')).toBeTruthy()
  })
})

describe('BoardNav + BoardSwitcher', () => {
  it('steps boards with the arrows and switches through the popover (digits first)', async () => {
    ui(<BoardNav />)
    fireEvent.click(screen.getByRole('button', { name: 'Next board' }))
    expect(appStore.getState().editor.boardIndex).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /Switch board/ }))
    const search = await screen.findByRole('combobox', { name: 'Find a board' })
    fireEvent.change(search, { target: { value: '2' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(appStore.getState().editor.boardIndex).toBe(2)
    expect(appStore.getState().editor.lastSwitch?.via).toBe('switcher')
    await waitFor(() => expect(shellStore.getState().switcherOpen).toBe(false))
  })
})

describe('HistoryView', () => {
  it('lists changes newest first and jumps on click; empty state', () => {
    const { unmount } = ui(<HistoryView />)
    expect(screen.getByText('Nothing to undo yet.')).toBeTruthy()
    unmount()
    act(() => {
      appStore.getState().doc.apply('Paint A', (w) => withTile(w, 0, 3, 3, E.SOLID, 1))
      appStore.getState().doc.apply('Paint B', (w) => withTile(w, 0, 4, 3, E.SOLID, 1))
    })
    ui(<HistoryView />)
    const rows = screen.getAllByRole('option')
    expect(rows.map((r) => r.textContent?.split('B0')[0])).toEqual(['Paint B', 'Paint A', 'Start'])
    expect(rows[0].getAttribute('aria-selected')).toBe('true')
    fireEvent.click(rows[2])
    expect(appStore.getState().history.past).toHaveLength(0)
    expect(screen.getAllByRole('option')[0].getAttribute('data-redo')).not.toBeNull()
  })
})

describe('DialogHost', () => {
  it('maps kinds to components; the confirm adapter runs onConfirm and closes', async () => {
    const onConfirm = vi.fn()
    ui(<DialogHost />)
    act(() => {
      appStore.getState().view.openDialog({ kind: 'confirm', props: { title: 'Clear history?', message: 'Gone for good.', confirmLabel: 'Clear', tone: 'danger', onConfirm } })
    })
    const dialog = await screen.findByRole('alertdialog', { name: 'Clear history?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(appStore.getState().view.dialogs).toHaveLength(0)
  })

  it('opens the shortcut sheet and settings from their commands', async () => {
    ui(<DialogHost />)
    act(() => {
      registry.run('view.shortcutSheet')
    })
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })
    expect(within(sheet).getByText('Focus mode')).toBeTruthy()
    fireEvent.click(within(sheet).getByRole('radio', { name: 'KevEdit' }))
    expect(within(sheet).getByText('Go to board…')).toBeTruthy()
    act(() => appStore.getState().view.closeDialog('shortcutSheet'))
    act(() => {
      registry.run('app.settings')
    })
    const settings = await screen.findByRole('dialog', { name: 'Settings' })
    fireEvent.click(within(settings).getByRole('tab', { name: 'Editing' }))
    fireEvent.click(within(settings).getByRole('radio', { name: 'Always (ZZT)' }))
    expect(appStore.getState().prefs.placementPrompts).toBe('always')
  })
})

describe('Settings › Keyboard (KeymapEditor)', () => {
  it('captures a new key, refuses reserved chords, and resolves conflicts', async () => {
    const sync = appStore.subscribe((s) => s.prefs.keyOverrides, (o) => registry.setOverrides(o), { fireImmediately: true })
    ui(<DialogHost />, { dispatcher: true })
    act(() => {
      appStore.getState().view.openDialog({ id: 'settings', kind: 'settings', props: { section: 'keyboard' } })
    })
    const dialog = await screen.findByRole('dialog', { name: 'Settings' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search commands' }), { target: { value: 'Focus mode' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change the keys of Focus mode' }))
    expect(within(dialog).getByText('Press a key… (Esc cancels)')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'w', code: 'KeyW', ctrlKey: true })
    expect(within(dialog).getByText(/The browser keeps this shortcut/)).toBeTruthy()
    fireEvent.keyDown(window, { key: 'j', code: 'KeyJ', ctrlKey: true })
    expect(appStore.getState().prefs.keyOverrides.modern?.['view.focusMode']).toEqual([{ key: 'j', ctrl: true }])
    expect(registry.keysFor('view.focusMode', 'modern')).toEqual([{ key: 'j', ctrl: true }])
    // The dialog stayed open (Esc was not needed) and the key reached no command.
    expect(appStore.getState().view.layout.focusMode).toBe(false)

    // Conflict: give Go to cell Ctrl+P (used by Go to anything) and take it.
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Search commands' }), { target: { value: 'Go to cell' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change the keys of Go to cell…' }))
    fireEvent.keyDown(window, { key: 'p', code: 'KeyP', ctrlKey: true })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use it here' }))
    expect(registry.keysFor('view.gotoCell', 'modern')).toEqual([{ key: 'p', ctrl: true }])
    expect(registry.keysFor('view.gotoAnything', 'modern')).toEqual([])
    // Reset the whole preset.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reset all Modern keys' }))
    expect(appStore.getState().prefs.keyOverrides.modern).toBeUndefined()
    expect(registry.keysFor('view.gotoAnything', 'modern')).toEqual(keys('Ctrl+P'))
    sync()
  })
})

describe('StatusBar pieces', () => {
  it('the readout follows the keyboard cursor without React renders; HUD echoes and expires', async () => {
    let world = worldWithBoards(2)
    world = withTile(world, 0, 5, 5, E.LION, 0x0c)
    world = withStat(world, 0, { x: 5, y: 5, cycle: 2, p1: 4 })
    reset(world)
    ui(
      <>
        <CursorReadout />
        <StatusHint />
        <HudController />
      </>,
    )
    act(() => appStore.getState().editor.setCursor(5, 5))
    await waitFor(() => expect(screen.getByTestId('CursorReadout').textContent).toContain('Lion'))
    expect(screen.getByTestId('CursorReadout').textContent).toContain('5,5')
    expect(screen.getByTestId('StatusHint').textContent).toContain('Click to paint')
    act(() => appStore.getState().view.showHud({ text: 'Stat limit: 150 + player', kind: 'refusal', durationMs: 30 }))
    expect(screen.getByTestId('StatusHint').textContent).toBe('Stat limit: 150 + player')
    await waitFor(() => expect(appStore.getState().view.hud).toBeNull())
  })

  it('meters fall back to core numbers before the validator reports, and open the popover', async () => {
    ui(<LimitMeters />)
    const boards = screen.getByRole('meter', { name: 'Boards' })
    expect(boards.getAttribute('aria-valuenow')).toBe('3')
    fireEvent.click(screen.getAllByRole('button', { name: /Show details/ })[0])
    expect(await screen.findByRole('dialog', { name: 'Limits' })).toBeTruthy()
    expect(screen.getByText(/ZZT keeps each board in a 20,000-byte buffer/)).toBeTruthy()
  })
})

describe('ToolRail, CenterHeader, WhichKey, Toasts, Announcer', () => {
  it('rail selects tools (fallback without tool.* commands) and shows the preset key', () => {
    registry.register({ id: 'tool.fill', title: 'Fill', category: 'Tools', scope: 'board', keys: { modern: keys('G'), zzt: keys('Shift+5') }, run: (ctx) => ctx.get().editor.setTool('fill') })
    ui(<ToolRail />)
    const toolbar = screen.getByRole('toolbar', { name: 'Tools' })
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Fill' }))
    expect(appStore.getState().editor.tool).toBe('fill')
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Eraser' }))
    expect(appStore.getState().editor.tool).toBe('eraser')
    expect(within(toolbar).getByRole('button', { name: 'Fill' }).textContent).toContain('G')
  })

  it('tool options follow the tool; overlays popover toggles overlays; zoom menu sets the zoom', async () => {
    ui(<CenterHeader />)
    act(() => appStore.getState().editor.setTool('rect'))
    fireEvent.click(screen.getByRole('radio', { name: 'Filled' }))
    expect(appStore.getState().editor.toolOptions.rectFilled).toBe(true)
    act(() => appStore.getState().editor.setTool('eraser'))
    fireEvent.click(screen.getByRole('radio', { name: 'Empty $00' }))
    expect(appStore.getState().prefs.eraseLeaves).toBe('zero')
    fireEvent.click(screen.getByRole('button', { name: 'Overlays' }))
    const pop = await screen.findByRole('dialog', { name: 'Overlays' })
    fireEvent.click(within(pop).getByRole('switch', { name: /Crosshair/ }))
    expect(appStore.getState().view.overlays.crosshair).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Choose a zoom/ }))
    fireEvent.click(await screen.findByRole('menuitemradio', { name: '3×' }))
    expect(appStore.getState().view).toMatchObject({ zoomStep: 3, fit: false })
    fireEvent.click(screen.getByRole('radio', { name: 'Map' }))
    expect(appStore.getState().view.centerMode).toBe('map')
  })

  it('which-key lists O bindings after the delay; toasts auto-dismiss; announcer reads modes', async () => {
    ui(
      <>
        <WhichKey />
        <ToastHost />
        <Announcer />
      </>,
    )
    act(() => appStore.getState().editor.setLeader('O'))
    const panel = await screen.findByRole('dialog', { name: 'Overlay keys' })
    expect(within(panel).getByText('Grid')).toBeTruthy()
    act(() => appStore.getState().editor.setLeader(null))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Overlay keys' })).toBeNull())

    act(() => {
      appStore.getState().view.toast({ message: 'Saved CASTLE.ZZT', durationMs: 40 })
    })
    expect(screen.getByText('Saved CASTLE.ZZT')).toBeTruthy()
    await waitFor(() => expect(appStore.getState().view.toasts).toHaveLength(0))

    act(() => appStore.getState().editor.setMode('draw'))
    expect(screen.getByTestId('Announcer').textContent).toContain('Draw mode on')
  })
})
