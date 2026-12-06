import { beforeEach, describe, expect, it } from 'vitest'
import { E } from '../../../core/elements'
import { storeWith, withStat, withTile } from '../../../state/testUtils'
import type { AppStore } from '../../../state/store'
import { currentShellLayout, leftDockNeedsFlyout, revealLeftDock, revealRightDock, rightDockNeedsFlyout } from '../dockAccess'
import { installRightDockReveal } from '../focusExit'
import { shellStore } from '../shellStore'

/** 1366 px: with default widths the Code panel leaves the canvas under 536 px, so the LeftDock is squeezed (§2.1). */
const SQUEEZE = { width: 1366, height: 800 }
const WIDE = { width: 1920, height: 1080 }

function editorStore(codeOpen: boolean): AppStore {
  const store = storeWith()
  store.setState((s) => ({ view: { ...s.view, screen: 'editor' }, code: { ...s.code, panelOpen: codeOpen, maximized: false } }))
  return store
}

describe('revealLeftDock (ux-3: the dock is reachable while the Code panel squeezes it)', () => {
  beforeEach(() => shellStore.getState().setFlyout(null))

  it('opens the left flyout when the Code panel squeezes the dock into the MiniToolbelt', () => {
    const store = editorStore(true)
    expect(currentShellLayout(store.getState(), SQUEEZE).squeezed).toBe(true)
    expect(leftDockNeedsFlyout(store.getState(), SQUEEZE)).toBe(true)
    expect(revealLeftDock(store.getState, { size: SQUEEZE })).toBe('flyout')
    expect(shellStore.getState().flyout).toBe('left')
    // The brush chip toggles it closed again.
    revealLeftDock(store.getState, { size: SQUEEZE, toggle: true })
    expect(shellStore.getState().flyout).toBeNull()
  })

  it('only un-collapses the dock (and leaves Focus mode) when it fits in the grid', () => {
    const store = editorStore(false)
    store.getState().view.setLayout({ leftCollapsed: true, focusMode: true })
    expect(revealLeftDock(store.getState, { size: WIDE })).toBe('docked')
    expect(store.getState().view.layout.leftCollapsed).toBe(false)
    expect(store.getState().view.layout.focusMode).toBe(false)
    expect(shellStore.getState().flyout).toBeNull()
  })

  it('uses the flyout below 1280 px', () => {
    const store = editorStore(false)
    expect(revealLeftDock(store.getState, { size: { width: 1100, height: 800 } })).toBe('flyout')
    expect(shellStore.getState().flyout).toBe('left')
  })
})

const NARROW = { width: 1180, height: 760 }

describe('revealRightDock / installRightDockReveal (bb-6: below 1280 px the RightDock is a flyout)', () => {
  beforeEach(() => shellStore.getState().setFlyout(null))
  const flyout = () => shellStore.getState().flyout

  it('opens the right flyout below 1280 px (un-collapsing the inspector) and only leaves Focus mode when docked', () => {
    const store = editorStore(false)
    store.getState().view.setLayout({ rightCollapsed: true, focusMode: true })
    expect(rightDockNeedsFlyout(store.getState(), NARROW)).toBe(true)
    expect(revealRightDock(store.getState, { size: NARROW })).toBe('flyout')
    expect(flyout()).toBe('right')
    expect(store.getState().view.layout).toMatchObject({ rightCollapsed: false, focusMode: false })
    shellStore.getState().setFlyout(null)
    store.getState().view.setLayout({ focusMode: true })
    expect(revealRightDock(store.getState, { size: WIDE })).toBe('docked')
    expect(flyout()).toBeNull()
    expect(store.getState().view.layout.focusMode).toBe(false)
    // Home: nothing to show.
    store.setState((s) => ({ view: { ...s.view, screen: 'home' } }))
    expect(revealRightDock(store.getState, { size: NARROW })).toBe('none')
    expect(flyout()).toBeNull()
  })

  it('Ctrl+E / openCode, a new inspector tab and inspector prompts open the right flyout below 1280 px', async () => {
    const store = editorStore(false)
    const stop = installRightDockReveal(store, { size: () => NARROW })
    // The Code panel opens (code.toggle, Enter on an object, double-click).
    store.getState().code.openCode({ boardIndex: 0, statIndex: 0 })
    expect(flyout()).toBe('right')
    // Asked to show another program while the panel is already open (Problems, references).
    shellStore.getState().setFlyout(null)
    store.getState().code.openCode({ boardIndex: 0, statIndex: 0 })
    expect(flyout()).toBe('right')
    store.getState().code.closePanel()
    shellStore.getState().setFlyout(null)
    // Inspector: Board tab / Board settings / Select in Stats.
    store.getState().view.setLayout({ rightTab: 'board', rightCollapsed: false })
    await Promise.resolve()
    expect(flyout()).toBe('right')
    shellStore.getState().setFlyout(null)
    // Other layout changes don't.
    store.getState().view.setLayout({ leftTab: 'boards' })
    store.getState().view.setLayout({ drawer: { height: 300 } })
    await Promise.resolve()
    expect(flyout()).toBeNull()
    // A placement prompt whose fields live in the inspector.
    store.getState().prefs.set('placementPrompts', 'always')
    store.getState().doc.apply('Passage', (w) => withStat(withTile(w, 1, 20, 5, E.PASSAGE, 0x1f), 1, { x: 20, y: 5 }))
    store.getState().editor.switchBoard(1, { via: 'api' })
    store.getState().editor.startPrompt({ boardIndex: 1, x: 20, y: 5 })
    expect(flyout()).toBe('right')
    store.getState().editor.acceptPrompt()
    shellStore.getState().setFlyout(null)
    // The Essentials passage prompt floats over the board: no flyout.
    store.getState().prefs.set('placementPrompts', 'essentials')
    store.getState().view.setLayout({ rightTab: 'tile', rightCollapsed: false })
    store.getState().editor.startPrompt({ boardIndex: 1, x: 20, y: 5 })
    await Promise.resolve()
    expect(flyout()).toBeNull()
    store.getState().editor.acceptPrompt()
    stop()
  })

  it('does nothing when the docks fit in the grid', async () => {
    const store = editorStore(false)
    const stop = installRightDockReveal(store, { size: () => WIDE })
    store.getState().code.openCode({ boardIndex: 0, statIndex: 0 })
    store.getState().code.closePanel()
    store.getState().view.setLayout({ rightTab: 'stats' })
    await Promise.resolve()
    expect(flyout()).toBeNull()
    stop()
  })
})
