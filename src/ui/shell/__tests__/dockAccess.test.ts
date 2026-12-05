import { beforeEach, describe, expect, it } from 'vitest'
import { storeWith } from '../../../state/testUtils'
import type { AppStore } from '../../../state/store'
import { currentShellLayout, leftDockNeedsFlyout, revealLeftDock } from '../dockAccess'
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
