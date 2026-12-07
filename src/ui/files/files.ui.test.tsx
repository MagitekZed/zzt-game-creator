// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { CommandRegistry, CommandRegistryContext } from '../../state/commands'
import { appStore } from '../../state/store'
import { bstrToUnicode } from '../../core/cp437'
import { parseWorld } from '../../core/format'
import { stopPersistence } from '../../state/persistence/runtime'
import { demoBytes, settle, startTestPersistence } from '../../state/persistence/testUtils'
import type { DialogState } from '../../state/types'
import { registerCommands } from './commands'
import { EXAMPLE_GAME_TITLE, HomeScreen, ORIGINAL_WORLDS_URL, gridMove, playExampleFromHome, startTutorialFromHome } from './HomeScreen'
import { asTitleScreen } from './HeroAttract'
import { E } from '../../core/elements'
import { tileIndex } from '../../core/model'
import { NewWorldDialog } from './NewWorldDialog'
import { SaveAsDialog } from './SaveAsDialog'
import { SavDialog } from './SavDialog'
import { VersionHistoryDialog } from './VersionHistoryDialog'
import { OpenController } from './OpenController'
import { noticesBox } from './FileNotices'
import { DropOverlay } from './DropOverlay'
import { installDropListeners, resetDropState } from './dropState'
import { NOTICES_MD } from '../help/content/notices'

function resetStore(): void {
  appStore.setState((s) => ({
    files: { ...s.files, recent: [], currentKey: null, prompt: null, notices: [], recovery: null, ready: false, lastKey: null, snapshots: [], savedRev: null, savedWorld: null, savedAt: null, handle: null, lock: 'owner', unstoredKey: null },
    view: { ...s.view, dialogs: [], toasts: [], screen: 'home' },
  }))
}

function withRegistry(ui: ReactNode): { registry: CommandRegistry; node: ReactNode } {
  const registry = new CommandRegistry({ getState: appStore.getState, platform: 'other' })
  registerCommands(registry)
  return { registry, node: <CommandRegistryContext.Provider value={registry}>{ui}</CommandRegistryContext.Provider> }
}

const dialog = (kind: string, props?: Record<string, unknown>): DialogState => ({ id: `d-${kind}`, kind, modal: true, ...(props ? { props } : {}) })

beforeEach(() => {
  stopPersistence()
  resetStore()
})

afterEach(() => {
  cleanup()
  stopPersistence()
})

describe('Home tutorial and hero (ba-2, eng-4)', () => {
  it('"Start the 5-minute tutorial" makes a new MYFIRST world, never the world just closed', async () => {
    const { runtime } = startTestPersistence(appStore)
    await runtime.ready
    act(() => appStore.getState().files.newWorld({ name: 'MYREAL' }))
    const realKey = appStore.getState().files.currentKey
    await act(async () => {
      await settle(10)
      await appStore.getState().files.closeWorld()
    })
    const ran: string[] = []
    act(() => startTutorialFromHome((id) => ran.push(id)))
    const s = appStore.getState()
    expect(bstrToUnicode(s.doc.world.info.name)).toBe('MYFIRST')
    expect(s.files.currentKey).not.toBe(realKey)
    expect(s.view.screen).toBe('editor')
    expect(s.prefs.onboarding.welcomeDone).toBe(true)
    expect(ran).toEqual(['help.restartTutorial'])
  })

  it('"Play Inkwell" opens the bundled example game, then plays it from the start', async () => {
    const { runtime } = startTestPersistence(appStore)
    await runtime.ready
    const ran: string[] = []
    await act(() => playExampleFromHome((id) => ran.push(id)))
    const s = appStore.getState()
    expect(bstrToUnicode(s.doc.world.info.name)).toBe('INKWELL')
    expect(s.doc.world.boards).toHaveLength(14)
    expect(s.view.screen).toBe('editor')
    expect(ran).toEqual(['playtest.world'])
  })

  it('"Play Inkwell" does not start a playtest when the example game cannot be loaded', async () => {
    const { runtime } = startTestPersistence(appStore, {
      fetchSample: async () => {
        throw new Error('The sample world could not be loaded (HTTP 404).')
      },
    })
    await runtime.ready
    const ran: string[] = []
    await act(() => playExampleFromHome((id) => ran.push(id)))
    const s = appStore.getState()
    expect(ran).toEqual([])
    expect(s.view.screen).toBe('home')
    expect(s.files.prompt).toMatchObject({ kind: 'error', title: "Couldn't load the example game" })
  })

  it("the hero draws the title screen as ZZT does: the Monitor ($07 blank) on the player's cell", () => {
    const board = parseWorld(demoBytes()).world.boards[0]
    const p = board.stats[0]
    const i = tileIndex(p.x, p.y)
    const t = asTitleScreen(board)
    expect(t.elements[i]).toBe(E.MONITOR)
    expect(t.colors[i]).toBe(0x07)
    expect(board.elements[i]).toBe(E.PLAYER)
  })
})

describe('HomeScreen (§15.1)', () => {
  it('shows the hero, the empty recent state, and opens New world through the command', async () => {
    const { runtime } = startTestPersistence(appStore)
    const { node } = withRegistry(<HomeScreen />)
    render(node)
    await act(() => runtime.ready)
    expect(screen.getByRole('heading', { name: 'ZZT Game Creator' })).toBeTruthy()
    expect(screen.getByText(/No worlds yet\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /New world/ }))
    expect(appStore.getState().view.dialogs.at(-1)?.kind).toBe('newWorld')
  })

  it('offers the example game: a card that names it and can play it or open it in the editor', async () => {
    const { runtime } = startTestPersistence(appStore)
    const { node } = withRegistry(<HomeScreen />)
    render(node)
    await act(() => runtime.ready)
    const card = screen.getByRole('region', { name: 'Example game' })
    expect(card.textContent).toContain(EXAMPLE_GAME_TITLE)
    expect(screen.getByRole('button', { name: 'Play Inkwell' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open Inkwell in the editor' }))
    await waitFor(() => expect(appStore.getState().view.screen).toBe('editor'))
    const s = appStore.getState()
    expect(bstrToUnicode(s.doc.world.info.name)).toBe('INKWELL')
    expect(s.playtest.status).toBe('idle')
  })

  it('links to the original ZZT worlds on the Museum of ZZT in a new tab, named as an external site (not bundled)', async () => {
    const { runtime } = startTestPersistence(appStore)
    const { node } = withRegistry(<HomeScreen />)
    render(node)
    await act(() => runtime.ready)
    expect(ORIGINAL_WORLDS_URL).toBe('https://museumofzzt.com/file/view/zzt/')
    const link = screen.getByRole('link', { name: 'Get the original ZZT worlds from the Museum of ZZT (external site, opens in a new tab)' })
    expect(link.getAttribute('href')).toBe('https://museumofzzt.com/file/view/zzt/')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')?.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer'])
    // A plain link, never a click handler that fetches or opens anything itself.
    expect(link.tagName).toBe('A')
    // Label in name (WCAG 2.5.3): the accessible name starts with the visible text; the icon is decoration.
    expect(link.textContent).toBe('Get the original ZZT worlds')
    expect(link.getAttribute('aria-label')?.startsWith(`${link.textContent} `)).toBe(true)
    const icon = link.querySelector('svg')
    expect(icon).not.toBeNull()
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
    // Next to "Open the demo world", in the hero's link stack.
    const demo = screen.getByRole('button', { name: 'Open the demo world' })
    expect(link.parentElement).toBe(demo.parentElement)
    expect(demo.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // "What is ZZT?" says what the archive holds and how to open it here.
    const what = screen.getByText('What is ZZT?').closest('details')
    const worlds = Array.from(what?.querySelectorAll('p') ?? []).find((p) => /original worlds/.test(p.textContent ?? ''))?.textContent ?? ''
    expect(worlds).toMatch(/Town, Caves, Dungeons and Underground City, plus a Tour/)
    expect(worlds).toMatch(/Museum of ZZT/)
    expect(worlds).toMatch(/Open a \.ZZT file/)
    // Epic's licence: neither public domain nor free software nor freeware, only distributed at no cost, and never to be described as freeware or the like.
    expect(worlds).toMatch(/at no cost/)
    expect(worlds).not.toMatch(/\bfree\b|freeware|public domain/i)
    // About & licences (THIRD_PARTY_NOTICES.md) names this button by its label.
    expect(screen.getByRole('button', { name: /^Open a \.ZZT file…/ })).toBeTruthy()
    expect(NOTICES_MD).toContain('**Open a .ZZT file…** on the Home screen')
  })

  it('lists stored worlds as cards that open, with a Continue card for the last world', async () => {
    const { runtime } = startTestPersistence(appStore)
    await runtime.ready
    act(() => appStore.getState().files.newWorld({ name: 'CARDS' }))
    await act(async () => {
      await settle(10)
      await appStore.getState().files.closeWorld()
    })
    const key = appStore.getState().files.recent[0].id
    act(() => appStore.setState((s) => ({ files: { ...s.files, lastKey: key } })))
    const { node } = withRegistry(<HomeScreen />)
    render(node)
    expect(screen.getByText('CARDS', { selector: 'span' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Continue where you left off' })).toBeTruthy()
    const card = screen.getByRole('button', { name: /^Open CARDS\./ })
    await act(async () => {
      fireEvent.click(card)
      await settle(5)
    })
    expect(appStore.getState().view.screen).toBe('editor')
    expect(appStore.getState().files.currentKey).toBe(key)
  })

  it('shows the recovery banner with Restore / Discard', async () => {
    const { runtime } = startTestPersistence(appStore)
    await runtime.ready
    const recover = vi.spyOn(appStore.getState().files, 'recover')
    act(() => appStore.setState((s) => ({ files: { ...s.files, recovery: { key: 'k', name: 'CASTLE', editedAt: Date.now(), hasLastSaved: false } } })))
    const { node } = withRegistry(<HomeScreen />)
    render(node)
    const banner = screen.getByTestId('RecoveryBanner')
    expect(banner.textContent).toMatch(/CASTLE has changes from \d\d:\d\d that were never saved to a file\./)
    expect(screen.queryByRole('button', { name: 'Open last saved file' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
    expect(recover).toHaveBeenCalled()
  })

  it('moves through the grid with arrow keys', () => {
    expect(gridMove(0, 'ArrowRight', 6, 4)).toBe(1)
    expect(gridMove(1, 'ArrowDown', 6, 4)).toBe(5)
    expect(gridMove(2, 'ArrowDown', 6, 4)).toBe(2)
    expect(gridMove(5, 'ArrowUp', 6, 4)).toBe(1)
    expect(gridMove(3, 'Home', 6, 4)).toBe(0)
    expect(gridMove(0, 'End', 6, 4)).toBe(5)
    expect(gridMove(0, 'ArrowLeft', 6, 4)).toBe(0)
  })
})

describe('NewWorldDialog (§15.2)', () => {
  it('forces an 8.3 name, flashes on illegal keys, and creates the world', async () => {
    startTestPersistence(appStore)
    const onClose = vi.fn()
    render(<NewWorldDialog dialog={dialog('newWorld')} onClose={onClose} />)
    const create = screen.getByRole('button', { name: 'Create world' })
    expect(create.getAttribute('aria-disabled')).toBe('true')
    const input = screen.getByLabelText('World name') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'my castle!' } })
    expect(input.value).toBe('MYCASTLE')
    expect(screen.getByText('Letters, digits and – only')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /Starter adventure/ }))
    fireEvent.click(create)
    expect(onClose).toHaveBeenCalled()
    expect(bstrToUnicode(appStore.getState().doc.world.info.name)).toBe('MYCASTLE')
    expect(appStore.getState().doc.world.boards).toHaveLength(4)
    expect(appStore.getState().view.screen).toBe('editor')
  })

  it('shows "Saves as NAME.ZZT" and hides Blank outside Expert mode', () => {
    render(<NewWorldDialog dialog={dialog('newWorld')} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('World name'), { target: { value: 'cave' } })
    expect(screen.getByText('CAVE.ZZT')).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /Blank/ })).toBeNull()
  })
})

describe('SaveAsDialog (§15.4)', () => {
  it('downloads when the browser has no File System Access and closes', async () => {
    startTestPersistence(appStore)
    act(() => appStore.getState().files.newWorld({ name: 'SAVEME' }))
    const onClose = vi.fn()
    render(<SaveAsDialog dialog={dialog('saveAs', { purpose: 'saveAs' })} onClose={onClose} />)
    expect((screen.getByLabelText('World name') as HTMLInputElement).value).toBe('SAVEME')
    fireEvent.change(screen.getByLabelText('World name'), { target: { value: 'other' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download .ZZT' }))
      await settle(5)
    })
    expect(onClose).toHaveBeenCalled()
    expect(bstrToUnicode(appStore.getState().doc.world.info.name)).toBe('OTHER')
    expect(appStore.getState().files.savedAt).not.toBeNull()
  })

  it('export clean copy keeps the document name', async () => {
    startTestPersistence(appStore)
    act(() => appStore.getState().files.newWorld({ name: 'KEEP' }))
    render(<SaveAsDialog dialog={dialog('saveAs', { purpose: 'exportClean' })} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('File name'), { target: { value: 'copy' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Download clean copy' }))
      await settle(5)
    })
    expect(bstrToUnicode(appStore.getState().doc.world.info.name)).toBe('KEEP')
    expect(appStore.getState().view.toasts.some((t) => t.message.startsWith('Downloaded a clean copy: COPY.ZZT'))).toBe(true)
  })
})

describe('SavDialog (§15.3)', () => {
  it('opens a copy of the saved game as a named world', () => {
    startTestPersistence(appStore)
    const { world } = parseWorld(demoBytes())
    const onClose = vi.fn()
    render(<SavDialog dialog={dialog('sav', { world: { ...world, info: { ...world.info, isSave: 1 } }, issues: [], fileName: 'SAVED1.SAV' })} onClose={onClose} />)
    expect((screen.getByLabelText('Name for the copy') as HTMLInputElement).value).toBe('SAVED1')
    fireEvent.click(screen.getByRole('button', { name: 'Open as world' }))
    expect(onClose).toHaveBeenCalled()
    expect(appStore.getState().doc.world.info.isSave).toBe(0)
    expect(bstrToUnicode(appStore.getState().doc.world.info.name)).toBe('SAVED1')
  })
})

describe('VersionHistoryDialog (§15.5)', () => {
  it('lists versions and restores one here', async () => {
    const { runtime } = startTestPersistence(appStore)
    await runtime.ready
    act(() => appStore.getState().files.newWorld({ name: 'VERS' }))
    await act(async () => {
      await settle(5)
      await appStore.getState().files.snapshotNow('Checkpoint')
    })
    act(() => {
      appStore.getState().doc.apply('Drop board', (w) => ({ ...w, boards: [w.boards[0]] }))
    })
    const onClose = vi.fn()
    render(<VersionHistoryDialog dialog={dialog('versionHistory')} onClose={onClose} />)
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    const checkpoint = screen.getAllByRole('option').find((o) => o.textContent?.includes('Checkpoint'))
    expect(checkpoint).toBeTruthy()
    fireEvent.click(checkpoint!)
    await waitFor(() => expect(screen.getByRole('list', { name: 'Boards in this version' })).toBeTruthy())
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Restore here' }))
      await settle(5)
    })
    expect(onClose).toHaveBeenCalled()
    expect(appStore.getState().doc.world.boards).toHaveLength(2)
  })
})

describe('OpenController, banners, prompts and drop (§15.3, §19)', () => {
  it('renders file banners with their actions and the error prompt', async () => {
    startTestPersistence(appStore)
    act(() => appStore.getState().files.newWorld({ name: 'BANNER' }))
    act(() =>
      appStore.setState((s) => ({
        files: { ...s.files, notices: [{ id: 'problems', kind: 'problems', tone: 'warning', message: 'x', count: 3, action: 'review' }] },
      })),
    )
    const { node } = withRegistry(<OpenController />)
    render(node)
    expect(screen.getByText('Opened with 3 problems ZZT may trip on.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(appStore.getState().view.layout.drawer).toMatchObject({ open: true, tab: 'problems' })
    await act(() => appStore.getState().files.open({ name: 'X.ZZT', data: new Uint8Array([1, 2, 3]) }))
    expect(screen.getByRole('alertdialog', { name: "This doesn't look like a ZZT world" })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Choose another file' })).toBeTruthy()
  })

  it('says to unzip a zip archive first (the original worlds download as zzt.zip), on the veil and on open', async () => {
    startTestPersistence(appStore)
    const { node } = withRegistry(
      <>
        <OpenController />
        <DropOverlay />
      </>,
    )
    render(node)
    const off = installDropListeners(window, { onDrop: () => {} })
    const ev = new Event('dragenter', { bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: [new File([new Uint8Array(4)], 'zzt.zip')], dropEffect: 'none' } })
    act(() => {
      window.dispatchEvent(ev)
    })
    expect(screen.getByTestId('DropOverlay').textContent).toBe('A zip archive: unzip it first, then open a .ZZT file from itzzt.zip')
    off()
    act(() => resetDropState())
    // A synthetic archive with no readable directory: just the "PK\x03\x04" signature.
    await act(() => appStore.getState().files.open({ name: 'zzt.zip', data: new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]) }))
    const prompt = screen.getByRole('alertdialog', { name: 'This is a zip archive' })
    expect(prompt.textContent).toMatch(/zzt\.zip is a zip archive\. Unzip it first, then open a \.ZZT file from it\./)
    expect(prompt.textContent).not.toMatch(/isn't a ZZT file/)
    expect(screen.getByRole('button', { name: 'Choose another file' })).toBeTruthy()
  })

  it('shows the drop veil for file drags and hands the dropped file over', () => {
    render(<DropOverlay />)
    const onDrop = vi.fn()
    const off = installDropListeners(window, { onDrop })
    const file = new File([new Uint8Array(4)], 'CASTLE.ZZT')
    const drag = (type: string, files: File[] = []) => {
      const ev = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'none' } })
      Object.defineProperty(ev, 'relatedTarget', { value: document.body })
      act(() => {
        window.dispatchEvent(ev)
      })
    }
    drag('dragenter')
    expect(screen.getByTestId('DropOverlay').textContent).toMatch(/Drop a ZZT world/)
    drag('drop', [file])
    expect(screen.queryByTestId('DropOverlay')).toBeNull()
    expect(onDrop).toHaveBeenCalledWith(file)
    off()
  })
})

describe('storage full (ba-1) and read-only tabs (r3-8)', () => {
  it("the editor banner's Manage storage opens Settings › Storage and never leaves the world", async () => {
    startTestPersistence(appStore)
    act(() => appStore.getState().files.newWorld({ name: 'BAQUOTA' }))
    act(() =>
      appStore.setState((s) => ({
        files: { ...s.files, notices: [{ id: 'storageFull', kind: 'storageFull', tone: 'block', message: '', action: 'save' }] },
      })),
    )
    const { node } = withRegistry(<OpenController />)
    render(node)
    expect(screen.getByText('Browser storage is full — autosave paused. Save a .ZZT now.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Manage storage' }))
    const s = appStore.getState()
    expect(s.view.screen).toBe('editor')
    expect(s.files.currentKey).not.toBeNull()
    expect(s.view.dialogs.at(-1)).toMatchObject({ kind: 'settings', props: { section: 'storage' } })
  })

  it('Home says where the unstored changes are, and its Continue brings the document in memory back', async () => {
    const { runtime, kv } = startTestPersistence(appStore)
    await runtime.ready
    act(() => appStore.getState().files.newWorld({ name: 'BAQUOTA' }))
    await act(async () => {
      await settle(10)
      kv.failWritesWith = new DOMException('full', 'QuotaExceededError')
      appStore.getState().doc.apply('Unstored', (w) => ({ ...w, boards: [...w.boards, w.boards[1]] }))
      await runtime.autosave.flush()
      await settle(5)
      appStore.getState().view.setScreen('home')
      await settle(10)
    })
    const edited = appStore.getState().doc.world
    const { node } = withRegistry(<HomeScreen />)
    render(node)
    const banner = screen.getByTestId('StorageFullBanner')
    expect(banner.textContent).toMatch(/Browser storage is full\. The latest changes to BAQUOTA are only in this tab/)
    const card = screen.getByRole('region', { name: 'Continue where you left off' })
    expect(card.textContent).toMatch(/latest changes only in this tab \(browser storage is full\)/)
    expect(card.textContent).not.toMatch(/changes kept in this browser/)
    fireEvent.click(screen.getByRole('button', { name: 'Manage storage' }))
    expect(appStore.getState().view.dialogs.at(-1)).toMatchObject({ kind: 'settings', props: { section: 'storage' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue BAQUOTA' }))
      await settle(10)
    })
    expect(appStore.getState().view.screen).toBe('editor')
    expect(appStore.getState().doc.world).toBe(edited)
    kv.failWritesWith = null
  })

  it('Version history disables Restore here in a read-only tab', async () => {
    const { runtime } = startTestPersistence(appStore)
    await runtime.ready
    act(() => appStore.getState().files.newWorld({ name: 'VERS' }))
    await act(async () => {
      await settle(5)
      await appStore.getState().files.snapshotNow('Checkpoint')
    })
    act(() => appStore.setState((s) => ({ files: { ...s.files, lock: 'readonly' } })))
    render(<VersionHistoryDialog dialog={dialog('versionHistory')} onClose={() => {}} />)
    await waitFor(() => expect(screen.getAllByRole('option').length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restore as new world' }).getAttribute('aria-disabled')).not.toBe('true'))
    const here = screen.getByRole('button', { name: 'Restore here' })
    expect(here.getAttribute('aria-disabled') === 'true' || (here as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('banner placement (bb-10)', () => {
  it('centres the banners in the canvas column, clear of the docks and the Code panel', () => {
    // 1600 px window, left dock 0–392, Code panel from 1041: the well spans 392–1041.
    expect(noticesBox({ left: 392, top: 88, width: 649, bottom: 868 }, 900, false)).toEqual({ centre: 717, room: 617, top: 96, bottom: 40 })
    // Maximised Code panel: its tabs are at the top, so the banners sit at the bottom.
    expect(noticesBox({ left: 48, top: 88, width: 1500, bottom: 868 }, 900, true)?.top).toBeNull()
    expect(noticesBox({ left: 0, top: 0, width: 0, bottom: 0 }, 900, false)).toBeNull()
  })

  it('sets the measured box on the banner container', () => {
    startTestPersistence(appStore)
    act(() => appStore.getState().files.newWorld({ name: 'PLACE' }))
    const well = document.createElement('div')
    well.setAttribute('data-region', 'board')
    well.getBoundingClientRect = () => ({ left: 392, top: 88, width: 649, height: 780, right: 1041, bottom: 868, x: 392, y: 88, toJSON: () => ({}) }) as DOMRect
    document.body.appendChild(well)
    try {
      act(() =>
        appStore.setState((s) => ({
          files: { ...s.files, notices: [{ id: 'readonly', kind: 'readonly', tone: 'warning', message: '', action: 'takeLock' }] },
        })),
      )
      const { node } = withRegistry(<OpenController />)
      render(node)
      const box = screen.getByTestId('FileNotices')
      expect(box.style.getPropertyValue('--notices-centre')).toBe('717px')
      expect(box.style.getPropertyValue('--notices-room')).toBe('617px')
      expect(box.style.getPropertyValue('--notices-top')).toBe('96px')
    } finally {
      well.remove()
    }
  })
})
