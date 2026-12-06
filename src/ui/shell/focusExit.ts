/**
 * Focus mode (UI-SPEC §2.3) hides the rail and both docks. Anything that
 * asks to show a dock, the Code panel or a placement prompt's fields must
 * make it visible, so Focus mode ends when (while it is on):
 *
 * - the Code panel opens (code.toggle, Enter on an object, …);
 * - a placement prompt starts whose fields live in the inspector (the
 *   Essentials passage popover floats over the board, so it stays);
 * - a dock is asked for: an inspector or palette tab is selected, a dock is
 *   un-collapsed, or a layout request changes nothing (re-selecting the tab
 *   that is already chosen, e.g. Board settings while the Board tab is up).
 *
 * The palette's own commands already leave Focus mode for the left dock.
 *
 * Below 1280 px the RightDock is an overlay flyout (bb-6), so the same
 * requests open it (installRightDockReveal): the Code panel opens or is
 * asked to show a program, an inspector tab is chosen or the dock is
 * un-collapsed, or an inspector prompt starts. A request that changes
 * nothing (re-selecting the shown tab, Enter-to-inspector) can't be told
 * from a left-dock no-op here, so those callers use revealRightDock.
 */

import { E } from '../../core/elements'
import type { AppStore, RootState } from '../../state/store'
import type { LayoutState } from '../../state/types'
import { revealRightDock, rightDockNeedsFlyout } from './dockAccess'

const LAYOUT_KEYS: readonly (keyof LayoutState)[] = [
  'leftWidth',
  'leftTab',
  'leftCollapsed',
  'brushCollapsed',
  'rightWidth',
  'rightTab',
  'rightCollapsed',
  'codeWidth',
  'drawer',
  'focusMode',
  'helpOpen',
  'helpTopic',
]

/** A layout change made while Focus mode stayed on that asks for a dock to be shown. */
export function layoutAsksForDock(prev: LayoutState, next: LayoutState): boolean {
  if (prev === next || !prev.focusMode || !next.focusMode) return false
  if (next.rightTab !== prev.rightTab || next.leftTab !== prev.leftTab) return true
  if ((prev.rightCollapsed && !next.rightCollapsed) || (prev.leftCollapsed && !next.leftCollapsed)) return true
  // A request that changed nothing (setLayout({ rightTab: 'board', rightCollapsed: false }) with both already set).
  return LAYOUT_KEYS.every((k) => prev[k] === next[k])
}

/** The open prompt is answered in the floating passage popover, which works in Focus mode. */
export function promptFloats(s: RootState): boolean {
  const p = s.editor.placementPrompt
  return p !== null && s.prefs.placementPrompts === 'essentials' && p.element === E.PASSAGE
}

/** Leave Focus mode when something asks to show a dock (see module comment). Returns the uninstall function. */
export function installFocusModeExit(store: AppStore): () => void {
  const leave = (): void => {
    const v = store.getState().view
    if (v.layout.focusMode) v.setLayout({ focusMode: false })
  }
  const offs = [
    store.subscribe(
      (s) => s.code.panelOpen,
      (open, was) => {
        if (open && !was) leave()
      },
    ),
    store.subscribe(
      (s) => s.editor.placementPrompt,
      (p, was) => {
        if (p && !was && !promptFloats(store.getState())) leave()
      },
    ),
    store.subscribe(
      (s) => s.view.layout,
      (next, prev) => {
        if (!layoutAsksForDock(prev, next)) return
        // Placing a passage asks for the Tile tab just before its prompt starts; the
        // Essentials popover floats, so check once the placement has finished.
        queueMicrotask(() => {
          if (!promptFloats(store.getState())) leave()
        })
      },
    ),
  ]
  return () => offs.forEach((off) => off())
}

/** A layout change that asks for the RightDock: another inspector tab, or the dock un-collapsed. */
export function layoutAsksForRightDock(prev: LayoutState, next: LayoutState): boolean {
  if (prev === next) return false
  return next.rightTab !== prev.rightTab || (prev.rightCollapsed && !next.rightCollapsed)
}

/**
 * Below 1280 px, open the right flyout when something asks for the RightDock
 * (see module comment). `size` is for tests (default: the window). Returns
 * the uninstall function.
 */
export function installRightDockReveal(store: AppStore, opts: { size?: () => { width: number; height: number } } = {}): () => void {
  const reveal = (): void => {
    const size = opts.size?.()
    if (rightDockNeedsFlyout(store.getState(), size)) revealRightDock(store.getState, size ? { size } : {})
  }
  const offs = [
    store.subscribe(
      (s) => s.code.panelOpen,
      (open, was) => {
        if (open && !was) reveal()
      },
    ),
    // openCode / setActive: show (and focus) a program, also while the panel is already open.
    store.subscribe(
      (s) => s.code.focusSeq,
      (n, was) => {
        if (n !== was && store.getState().code.panelOpen) reveal()
      },
    ),
    store.subscribe(
      (s) => s.editor.placementPrompt,
      (p, was) => {
        if (p && !was && !promptFloats(store.getState())) reveal()
      },
    ),
    store.subscribe(
      (s) => s.view.layout,
      (next, prev) => {
        if (!layoutAsksForRightDock(prev, next)) return
        // Placing a passage asks for the Tile tab just before its prompt starts; the
        // Essentials popover floats over the board, so check once the placement has finished.
        queueMicrotask(() => {
          if (!promptFloats(store.getState())) reveal()
        })
      },
    ),
  ]
  return () => offs.forEach((off) => off())
}
