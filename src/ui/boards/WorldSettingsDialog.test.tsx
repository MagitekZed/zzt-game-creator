// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { World } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { appStore } from '../../state/store'
import { worldWithBoards } from '../../state/testUtils'
import type { DialogState } from '../../state/types'
import { WorldSettingsDialog, sectionFor } from './WorldSettingsDialog'
import { applyDraft, checkDraft, draftFromWorld } from './worldSettings'

function load(world: World): void {
  const s = appStore.getState()
  for (const d of s.view.dialogs) s.view.closeDialog(d.id)
  s.doc.loadWorld(world, undefined, { fileName: null, mode: 'clean' })
  s.prefs.set('experience', 'basic')
}

const get = () => appStore.getState()
const dialog = (section?: string): DialogState => ({ id: 'w1', kind: 'worldSettings', modal: true, props: section ? { section } : {} })

function named(): World {
  const w = worldWithBoards(3)
  return { ...w, info: { ...w.info, name: 'CASTLE', currentBoard: 1 } }
}

beforeEach(() => load(named()))
afterEach(cleanup)

describe('WorldSettingsDialog', () => {
  it('edits name, start board, inventory, keys and flags in one undo step', () => {
    const onClose = vi.fn()
    render(<WorldSettingsDialog dialog={dialog()} onClose={onClose} />)
    const name = screen.getByRole('textbox', { name: /World name/ }) as HTMLInputElement
    expect(name.value).toBe('CASTLE')
    fireEvent.change(name, { target: { value: 'dungeon 2' } })
    expect((screen.getByRole('textbox', { name: /World name/ }) as HTMLInputElement).value).toBe('DUNGEON2')
    expect(screen.getByText('Letters, digits and – only')).toBeTruthy()
    expect(screen.getByText(/Saves as/).textContent).toBe('Saves as DUNGEON2.ZZT')

    fireEvent.click(screen.getByRole('tab', { name: 'Starting inventory' }))
    const health = screen.getByRole('spinbutton', { name: 'Health' })
    fireEvent.change(health, { target: { value: '50' } })
    fireEvent.keyDown(health, { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: 'Red key' }))
    expect(screen.getByRole('button', { name: 'Red key' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('tab', { name: 'Flags' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Flag 1' }), { target: { value: 'door_open' } })
    expect(screen.getByText('1 / 10 set at start')).toBeTruthy()

    const undoBefore = get().history.past.length
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(onClose).toHaveBeenCalled()
    const info = get().doc.world.info
    expect(bstrToUnicode(info.name)).toBe('DUNGEON2')
    expect(info.health).toBe(50)
    expect(info.keys[3]).toBe(1)
    expect(info.flags[0]).toBe('DOOR_OPEN')
    expect(get().history.past.length).toBe(undoBefore + 1)
    expect(get().history.past.at(-1)?.label).toBe('Edit world settings')
  })

  it('opens on the requested section and blocks saving invalid flags', () => {
    render(<WorldSettingsDialog dialog={dialog('flags')} onClose={() => {}} />)
    expect(screen.getByRole('tab', { name: 'Flags' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.change(screen.getByRole('textbox', { name: 'Flag 1' }), { target: { value: '1abc' } })
    expect((screen.getByRole('textbox', { name: 'Flag 1' }) as HTMLInputElement).value).toBe('ABC')
    expect(screen.getByText("Flags can't start with a digit")).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: 'Flag 2' }), { target: { value: 'abc' } })
    expect(screen.getByText(/already set in an earlier slot/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save settings' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('warns about the title screen as the starting board and confirms before discarding edits', () => {
    const onClose = vi.fn()
    render(<WorldSettingsDialog dialog={dialog()} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /Starting board/ }))
    fireEvent.click(screen.getByRole('menuitemradio', { name: /0 · Title screen/ }))
    expect(screen.getByText(/The world starts on the title screen/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    const confirm = screen.getByRole('alertdialog', { name: 'Discard changes?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Discard' }))
    expect(onClose).toHaveBeenCalled()
    expect(get().doc.world.info.currentBoard).toBe(1)
  })

  it('honours props.focus: flags / inventory open their section, name and startBoard get focus (xp-12)', async () => {
    expect(sectionFor({ focus: 'flags' })).toBe('flags')
    expect(sectionFor({ focus: 'inventory' })).toBe('inventory')
    expect(sectionFor({ focus: 'name' })).toBe('general')
    expect(sectionFor({ focus: 'startBoard' })).toBe('general')
    expect(sectionFor({ section: 'inventory', focus: 'flags' })).toBe('inventory')
    expect(sectionFor(undefined)).toBe('general')
    const focusDialog = (focus: string): DialogState => ({ id: 'w1', kind: 'worldSettings', modal: true, props: { focus } })
    const a = render(<WorldSettingsDialog dialog={focusDialog('flags')} onClose={() => {}} />)
    expect(screen.getByRole('tab', { name: 'Flags' }).getAttribute('aria-selected')).toBe('true')
    a.unmount()
    const b = render(<WorldSettingsDialog dialog={focusDialog('startBoard')} onClose={() => {}} />)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /Starting board/ })))
    b.unmount()
    render(<WorldSettingsDialog dialog={focusDialog('name')} onClose={() => {}} />)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: /World name/ })))
  })

  it('a pasted flag keeps 20 valid characters: stripped characters do not count (ba-15)', () => {
    render(<WorldSettingsDialog dialog={dialog('flags')} onClose={() => {}} />)
    const input = screen.getByRole('textbox', { name: 'Flag 1' }) as HTMLInputElement
    expect(input.maxLength).toBe(-1)
    fireEvent.change(input, { target: { value: 'door open! very long flag name here' } })
    expect((screen.getByRole('textbox', { name: 'Flag 1' }) as HTMLInputElement).value).toBe('DOOROPENVERYLONGFLAG')
  })

  it('shows Advanced only in Expert mode', () => {
    const { unmount } = render(<WorldSettingsDialog dialog={dialog()} onClose={() => {}} />)
    expect(screen.queryByRole('tab', { name: 'Advanced' })).toBeNull()
    unmount()
    get().prefs.set('experience', 'expert')
    render(<WorldSettingsDialog dialog={dialog('advanced')} onClose={() => {}} />)
    expect(screen.getByRole('tab', { name: 'Advanced' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('switch', { name: /SECRET flag/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
    expect(get().doc.world.info.flags).toContain('SECRET')
  })
})

describe('world settings draft', () => {
  it('round-trips a world without changes', () => {
    const w = named()
    expect(applyDraft(w, draftFromWorld(w))).toBe(w)
  })

  it('reports name, health and torch warnings', () => {
    const w = named()
    const c = checkDraft(w, { ...draftFromWorld(w), name: 'TOWN', health: 0, torchTicks: 5 })
    expect(c.ok).toBe(true)
    expect(c.nameWarning).toMatch(/official ZZT world/)
    expect(c.inventoryWarnings.health).toMatch(/game is over/)
    expect(c.torchWarning).toBeDefined()
    expect(checkDraft(w, { ...draftFromWorld(w), name: '' }).nameError).toBeDefined()
  })
})
