/**
 * Bringing the LeftDock up from anywhere (ux-3): the dock is laid out in the
 * grid, or, when it can't be (below 1280 px, or folded into the MiniToolbelt
 * while the Code panel squeezes the canvas, §2.1), shown as the shell's left
 * overlay flyout. The brush chip, Shift+B (§13.3) and '/' (§9.1) all go
 * through `revealLeftDock`, so each of them reaches the Boards tab and the
 * full Brush panel in every layout.
 *
 * The RightDock (inspector, or the Code panel while code is open) has the
 * same rule (bb-6): below 1280 px it is the right overlay flyout, and
 * `revealRightDock` opens it. The shell opens it by itself when the Code
 * panel opens, an inspector tab is chosen or an inspector prompt starts
 * (focusExit.ts installRightDockReveal); a request that changes nothing in
 * the layout (the tab already chosen, Enter-to-inspector) calls it directly.
 *
 * A leaf module (no barrels): the palette and inspector packages import it.
 */

import type { RootState } from '../../state/store'
import { focusRegion } from '../input/focus'
import { computeShellLayout } from './layout'
import type { ShellLayout } from './layout'
import { shellStore } from './shellStore'

function windowSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1920, height: 960 }
  return { width: window.innerWidth, height: window.innerHeight }
}

/** The shell layout for the current store state and window size. */
export function currentShellLayout(s: RootState, size: { width: number; height: number } = windowSize()): ShellLayout {
  return computeShellLayout({
    windowWidth: size.width,
    windowHeight: size.height,
    layout: s.view.layout,
    codeOpen: s.code.panelOpen,
    codeMaximized: s.code.maximized,
    screen: s.view.screen,
  })
}

/** True when the LeftDock can't be laid out in the grid and needs the overlay flyout. */
export function leftDockNeedsFlyout(s: RootState, size?: { width: number; height: number }): boolean {
  const shell = currentShellLayout(s, size)
  return shell.flyouts || shell.squeezed
}

/**
 * Show the LeftDock: un-collapse it and leave Focus mode, then open it as
 * the left flyout when it can't be laid out (`toggle`: close an open left
 * flyout instead, for the brush chip). Returns 'docked' or 'flyout'.
 */
export function revealLeftDock(get: () => RootState, opts: { toggle?: boolean; size?: { width: number; height: number } } = {}): 'docked' | 'flyout' {
  const l = get().view.layout
  if (l.leftCollapsed || l.focusMode) get().view.setLayout({ leftCollapsed: false, focusMode: false })
  if (!leftDockNeedsFlyout(get(), opts.size)) return 'docked'
  const shell = shellStore.getState()
  shell.setFlyout(opts.toggle === true && shell.flyout === 'left' ? null : 'left')
  return 'flyout'
}

/** True when the RightDock (inspector or Code panel) can only be shown as the right overlay flyout (below 1280 px; not while the Code panel is maximised into the canvas). */
export function rightDockNeedsFlyout(s: RootState, size?: { width: number; height: number }): boolean {
  if (s.view.screen !== 'editor') return false
  if (s.code.panelOpen && s.code.maximized) return false
  return currentShellLayout(s, size).flyouts
}

/**
 * Show the RightDock (bb-6): leave Focus mode, then, below 1280 px, open it
 * as the right flyout (un-collapsing the inspector, as the flyout tab does).
 * Returns 'docked', 'flyout', or 'none' off the editor screen.
 */
export function revealRightDock(get: () => RootState, opts: { size?: { width: number; height: number } } = {}): 'docked' | 'flyout' | 'none' {
  if (get().view.screen !== 'editor') return 'none'
  if (get().view.layout.focusMode) get().view.setLayout({ focusMode: false })
  if (!rightDockNeedsFlyout(get(), opts.size)) return 'docked'
  if (get().view.layout.rightCollapsed && !get().code.panelOpen) get().view.setLayout({ rightCollapsed: false })
  if (shellStore.getState().flyout !== 'right') shellStore.getState().setFlyout('right')
  return 'flyout'
}

/**
 * Focus the LeftDock's selected tab (Shift+B → the Boards tab, §13.3), in the
 * dock or in its flyout, where the region's first control is the Drawer's
 * own Close button (bb-12). Falls back to the region's entry.
 */
export function focusLeftDockTab(): boolean {
  if (typeof document === 'undefined') return false
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('[data-region="leftDock"] [role="tablist"] > [role="tab"][aria-selected="true"]'))
  // The flyout comes after the docked column in the DOM; while the dock slides out both may exist.
  const tab = tabs[tabs.length - 1]
  if (tab) {
    tab.focus({ preventScroll: true })
    if (document.activeElement === tab) return true
  }
  return focusRegion('leftDock')
}
