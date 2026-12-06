// @vitest-environment jsdom
/**
 * Review fixes (shell group), in the DOM: Settings (UI scale, preset
 * description, stored worlds), the storage-full pulse, StatusHint DOM writes,
 * the Text options swatches.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { CommandRegistry, CommandRegistryContext } from '../../../state/commands'
import { KEYMAP_PRESETS } from '../../../state/keymaps'
import { appStore, createAppStore } from '../../../state/store'
import { DEFAULT_LAYOUT, DEFAULT_OVERLAYS } from '../../../state/slices/view'
import { DEFAULT_PREFS } from '../../../state/slices/prefs'
import type { RecentEntry } from '../../../state/slices/files'
import { worldWithBoards } from '../../../state/testUtils'
import { registerCoreCommands } from '../../../app/coreCommands'
import { E } from '../../../core/elements'
import { clearKeyLayers } from '../../input/layers'
import { registerCommands } from '../commands'
import { shellStore } from '../shellStore'
import { DialogHost } from '../DialogHost'
import { WorldChip } from '../WorldChip'
import { StatusHint } from '../StatusBar'
import { CenterHeader } from '../CenterHeader'
import { applyUiScale, installShellPersistence } from '../persistence'
import { toolPreviewStore } from '../../tools'

let registry: CommandRegistry

function recent(id: string, name: string, sizeBytes: number): RecentEntry {
  return { id, name, fileName: `${name}.ZZT`, editedAt: 1, savedAt: null, boardCount: 2, source: 'browser', unsaved: true, saveMode: 'clean', thumb: null, sizeBytes }
}

beforeEach(() => {
  appStore.setState((s) => ({
    prefs: { ...s.prefs, ...DEFAULT_PREFS },
    view: { ...s.view, dialogs: [], toasts: [], hud: null, paletteOpen: false, paletteQuery: '', layout: DEFAULT_LAYOUT, overlays: DEFAULT_OVERLAYS, screen: 'editor', centerMode: 'board' },
    files: { ...s.files, recent: [], notices: [], prompt: null, currentKey: null },
  }))
  appStore.getState().doc.loadWorld(worldWithBoards(2), undefined, { fileName: null, mode: 'clean' })
  registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  registerCoreCommands(registry)
  registerCommands(registry)
})

afterEach(() => {
  cleanup()
  clearKeyLayers()
  document.documentElement.style.removeProperty('--ui-scale')
})

function ui(node: ReactNode) {
  return render(<CommandRegistryContext.Provider value={registry}>{node}</CommandRegistryContext.Provider>)
}

async function openSettings(section: string) {
  ui(<DialogHost />)
  act(() => appStore.getState().view.openDialog({ id: 'settings', kind: 'settings', props: { section } }))
  return screen.findByRole('dialog', { name: 'Settings' })
}

describe('Settings (review xp-28, xp-29/ux-10, ba-8)', () => {
  it('General › UI scale sets prefs.uiScale, and the shell applies it to <html>', async () => {
    const dialog = await openSettings('general')
    fireEvent.click(within(dialog).getByRole('radio', { name: '125%' }))
    expect(appStore.getState().prefs.uiScale).toBe(1.25)
    applyUiScale({ uiScale: 1.25 })
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.25')
    applyUiScale({ uiScale: 1 })
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('')

    // Wired at start-up and on change.
    const store = createAppStore()
    store.getState().prefs.set('uiScale', 1.125)
    const stop = installShellPersistence(store, { storage: null, events: null })
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.125')
    act(() => store.getState().prefs.set('uiScale', 1.25))
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.25')
    stop()
  })

  it('Keyboard › the preset description follows the chosen preset', async () => {
    const dialog = await openSettings('keyboard')
    const text = (id: string) => KEYMAP_PRESETS.find((p) => p.id === id)?.description ?? ''
    expect(within(dialog).getByText(text('modern'))).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('radio', { name: 'ZZT 3.2' }))
    expect(appStore.getState().prefs.keymap).toBe('zzt')
    expect(within(dialog).getByText(text('zzt'))).toBeTruthy()
    expect(within(dialog).queryByText(text('modern'))).toBeNull()
  })

  it('Storage lists the stored worlds with their sizes; Delete asks first; the open world cannot be deleted', async () => {
    appStore.setState((s) => ({ files: { ...s.files, recent: [recent('a', 'CASTLE', 84_000), recent('b', 'CAVES', 900)], currentKey: 'b' } }))
    const dialog = await openSettings('storage')
    const list = within(dialog).getByRole('list', { name: 'Stored worlds' })
    expect(within(list).getByText('CASTLE.ZZT')).toBeTruthy()
    expect(within(list).getByText('82 KB')).toBeTruthy()
    expect(within(list).getByText('900 bytes')).toBeTruthy()
    const open = within(list).getByRole('button', { name: /CAVES\.ZZT is open/ })
    expect(open.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(open)
    expect(appStore.getState().files.prompt).toBeNull()
    fireEvent.click(within(list).getByRole('button', { name: 'Delete CASTLE.ZZT from this browser' }))
    expect(appStore.getState().files.prompt).toEqual({ kind: 'delete', id: 'a', name: 'CASTLE' })
  })
})

describe('World chip (review xp-28)', () => {
  it('pulses while browser storage is full', () => {
    ui(<WorldChip />)
    const chip = screen.getByRole('button', { name: /World/ })
    expect(chip.hasAttribute('data-pulse')).toBe(false)
    act(() => appStore.setState((s) => ({ files: { ...s.files, notices: [{ id: 'storageFull', kind: 'storageFull', tone: 'block', message: '', action: 'save' }] } })))
    expect(chip.hasAttribute('data-pulse')).toBe(true)
    act(() => appStore.setState((s) => ({ files: { ...s.files, notices: [] } })))
    expect(chip.hasAttribute('data-pulse')).toBe(false)
  })
})

describe('StatusHint (review q-12)', () => {
  it('does not touch the DOM when a tool preview change leaves the hint as it was', async () => {
    ui(<StatusHint />)
    const el = screen.getByTestId('StatusHint')
    const records: MutationRecord[] = []
    const obs = new MutationObserver((r) => records.push(...r))
    obs.observe(el, { attributes: true, childList: true, characterData: true, subtree: true })
    for (let i = 0; i < 10; i++) act(() => toolPreviewStore.getState().setPreview(null))
    act(() => toolPreviewStore.getState().setCursor('crosshair'))
    await Promise.resolve()
    expect(obs.takeRecords().length + records.length).toBe(0)
    act(() => toolPreviewStore.getState().setHint('Release to place'))
    await Promise.resolve()
    expect(el.textContent).toBe('Release to place')
    obs.disconnect()
    act(() => toolPreviewStore.getState().setHint(''))
  })
})

describe('Text tool options (review ux-5)', () => {
  it('check the swatch of the colour typing uses (choice fg), not the brush element', () => {
    act(() => {
      appStore.getState().editor.setTool('text')
      appStore.getState().editor.setElement(E.SOLID, 'palette')
      appStore.getState().editor.setChoice({ fg: 14, bg: 0, blink: false })
    })
    ui(<CenterHeader />)
    const group = screen.getByRole('radiogroup', { name: 'Text colour' })
    expect(within(group).getByRole('radio', { name: 'White on brown' }).getAttribute('aria-checked')).toBe('true')
    act(() => appStore.getState().editor.setChoice({ fg: 9, bg: 0, blink: false }))
    expect(within(group).getByRole('radio', { name: 'White on blue' }).getAttribute('aria-checked')).toBe('true')
    expect(within(group).getByRole('radio', { name: 'White on brown' }).getAttribute('aria-checked')).toBe('false')
  })
})

describe('Settings › Storage keeps focus in the dialog after a delete (ba-10)', () => {
  it('focuses the next row’s Delete… button once the deleted row is gone, or the empty note', async () => {
    appStore.setState((s) => ({ files: { ...s.files, recent: [recent('a', 'CASTLE', 84_000), recent('b', 'CAVES', 900), recent('c', 'TOWN', 900)], currentKey: 'c' } }))
    const dialog = await openSettings('storage')
    const list = within(dialog).getByRole('list', { name: 'Stored worlds' })
    const del = within(list).getByRole('button', { name: 'Delete CASTLE.ZZT from this browser' })
    del.focus()
    fireEvent.click(del)
    expect(appStore.getState().files.prompt).toMatchObject({ kind: 'delete', id: 'a' })
    // The confirm closes and the delete finishes: the row (and its focused button) is removed.
    act(() => appStore.setState((s) => ({ files: { ...s.files, prompt: null, recent: s.files.recent.filter((r) => r.id !== 'a') } })))
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Delete CAVES.ZZT from this browser' }))
    // Next comes the open world's row: its button is aria-disabled but still focusable.
    fireEvent.click(document.activeElement as HTMLElement)
    act(() => appStore.setState((s) => ({ files: { ...s.files, prompt: null, recent: s.files.recent.filter((r) => r.id !== 'b') } })))
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: /TOWN\.ZZT is open/ }))
    // Nothing left: the empty note takes focus.
    act(() => appStore.setState((s) => ({ files: { ...s.files, currentKey: null } })))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete TOWN.ZZT from this browser' }))
    act(() => appStore.setState((s) => ({ files: { ...s.files, prompt: null, recent: [] } })))
    expect(document.activeElement?.textContent).toMatch(/No worlds are stored/)
  })
})

describe('Shift+B focuses the Boards tab in the left flyout too (bb-12)', () => {
  it('lands on the selected dock tab, not the flyout Drawer’s Close button', () => {
    vi.useFakeTimers()
    try {
      // The flyout: a Drawer (data-region leftDock, Close first) holding the LeftDock (its own region and tablist).
      document.body.innerHTML = `
        <section data-region="leftDock" role="region" aria-label="Elements and boards"><button type="button">Close</button>
          <div data-region="leftDock"><div role="tablist" aria-label="Left dock">
            <button type="button" role="tab" aria-selected="false" tabindex="-1">Elements</button>
            <button type="button" role="tab" aria-selected="true" tabindex="0">Boards</button>
          </div><div role="tabpanel" tabindex="0"><button type="button">Add board</button></div></div>
        </section>`
      registry.run('board.switcher', { source: 'key', preset: 'modern' })
      vi.runAllTimers()
      expect(document.activeElement?.textContent).toBe('Boards')
    } finally {
      vi.useRealTimers()
      document.body.innerHTML = ''
      shellStore.getState().setFlyout(null)
    }
  })
})
