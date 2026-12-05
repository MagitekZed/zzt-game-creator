/**
 * Bringing the LeftDock up from anywhere (ux-3): the dock is laid out in the
 * grid, or, when it can't be (below 1280 px, or folded into the MiniToolbelt
 * while the Code panel squeezes the canvas, §2.1), shown as the shell's left
 * overlay flyout. The brush chip, Shift+B (§13.3) and '/' (§9.1) all go
 * through `revealLeftDock`, so each of them reaches the Boards tab and the
 * full Brush panel in every layout.
 *
 * A leaf module (no barrels): the palette package imports it.
 */

import type { RootState } from '../../state/store'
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
