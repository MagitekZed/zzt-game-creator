/**
 * The Esc cascade (UI-SPEC §4.3). Each Esc does the first applicable thing:
 *
 *   1. close the topmost transient (key layer, leader/which-key, palette);
 *   2. cancel the gesture in progress (placement prompt in any scope; on the
 *      board also pointer gestures, shape anchor, float);
 *   3. clear the selection (board);
 *   4. leave Text mode, then Draw mode (board);
 *   5. close the BottomDrawer / Help drawer if it has focus;
 *   6. return focus to the board if it is elsewhere (any region but 'board');
 *   7. otherwise show "Esc never quits · File ▸ Close world".
 *
 * It runs from the `app.escape` command in the bubble phase, so components
 * that handle Esc themselves (dialogs, popovers with focus, CodeMirror
 * widgets, inline renames) preventDefault and the cascade never sees it.
 */

import { E } from '../../core/elements'
import type { RootState } from '../../state/store'
import type { Scope } from '../../state/types'
import { getEditorServices } from '../../state/slices/editor'
import { closeTopTransient } from './layers'
import { currentRegion, focusBoard } from './focus'

export type EscapeStep = 'transient' | 'gesture' | 'selection' | 'mode' | 'drawer' | 'focus' | 'hint'

export interface EscapeEnv {
  readonly get: () => RootState
  readonly scope: Scope
  readonly closeTransient: () => boolean
  readonly cancelGesture: () => boolean
  readonly region: () => string | null
  readonly focusBoard: () => boolean
}

export const ESC_HINT = 'Esc never quits · File ▸ Close world'

export function defaultEscapeEnv(get: () => RootState, scope: Scope): EscapeEnv {
  return {
    get,
    scope,
    closeTransient: closeTopTransient,
    cancelGesture: () => getEditorServices().cancelGesture?.() ?? false,
    region: currentRegion,
    focusBoard,
  }
}

/**
 * Esc on an open placement prompt keeps the placed tile: the Essentials
 * passage popover (same rule as tools' promptStyle(state) === 'passagePopover').
 */
export function keepsOnEscape(s: RootState, element: number): boolean {
  return s.prefs.placementPrompts === 'essentials' && element === E.PASSAGE
}

/** Run the cascade; returns the step that acted. */
export function runEscapeCascade(env: EscapeEnv): EscapeStep {
  const { get } = env
  // 1. Transients
  if (env.closeTransient()) return 'transient'
  if (get().editor.leader) {
    get().editor.setLeader(null)
    return 'transient'
  }
  if (get().view.paletteOpen) {
    get().view.closePalette()
    return 'transient'
  }
  // 2. Gesture in progress. In Essentials mode a passage's destination prompt is
  // the "Where does this passage lead?" popover, and Esc keeps the passage with
  // its current destination (UI-SPEC §10.4); every other prompt is cancelled.
  const prompt = get().editor.placementPrompt
  if (prompt) {
    if (keepsOnEscape(get(), prompt.element)) get().editor.acceptPrompt()
    else get().editor.cancelPrompt()
    return 'gesture'
  }
  const onBoard = env.scope === 'board' || env.scope === 'global'
  if (onBoard) {
    if (env.cancelGesture()) return 'gesture'
    if (get().editor.shapeAnchor) {
      get().editor.setShapeAnchor(null)
      return 'gesture'
    }
    if (get().editor.float && get().editor.cancelFloat()) return 'gesture'
    // 3. Selection
    if (get().editor.selection) {
      get().editor.clearSelection()
      return 'selection'
    }
    // 4. Text mode, then Draw mode
    if (get().editor.mode !== 'normal') {
      get().editor.setMode('normal')
      return 'mode'
    }
  }
  // 5. Drawers with focus
  const region = env.region()
  if (region === 'drawer' && get().view.layout.drawer.open) {
    get().view.closeDrawer()
    env.focusBoard()
    return 'drawer'
  }
  if (region === 'help' && get().view.layout.helpOpen) {
    get().view.closeHelp()
    env.focusBoard()
    return 'drawer'
  }
  // 6. Focus back to the board (also from unscoped chrome such as a toolbar button, whose scope resolves to 'board')
  if (region !== 'board' && env.focusBoard()) return 'focus'
  // 7. Hint
  get().view.showHud({ text: ESC_HINT, kind: 'info' })
  return 'hint'
}
