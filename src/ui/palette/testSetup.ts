/**
 * Shared setup for the palette component tests (jsdom): the app store holds
 * a fresh world and default brush state; WP4 commands are registered on the
 * app registry once. Not used by app code.
 */

import { E } from '../../core/elements'
import { commandRegistry } from '../../state/commands'
import { appStore } from '../../state/store'
import { DEFAULT_CHOICE, brushForElement } from '../../state/slices/editor'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import { SLOT_COUNT } from '../../state/types'
import { worldWithBoards } from '../../state/testUtils'
import { registerCommands } from './commands'
import { cancelMovePlayer } from './placement'
import { paletteStore } from './paletteStore'

let registered = false

export function resetPaletteTestState(): void {
  if (!registered) {
    registered = true
    registerCommands(commandRegistry)
  }
  cancelMovePlayer()
  const s = appStore.getState()
  s.doc.loadWorld(worldWithBoards(3), undefined, { fileName: null, mode: 'clean' })
  s.prefs.set('experience', 'basic')
  s.prefs.set('keymap', 'modern')
  s.prefs.set('placementPrompts', 'essentials')
  appStore.setState((st) => ({
    editor: {
      ...st.editor,
      tool: 'pencil',
      choice: DEFAULT_CHOICE,
      zztColours: true,
      brush: brushForElement(E.SOLID, DEFAULT_CHOICE, true, 'default'),
      slots: Array.from({ length: SLOT_COUNT }, () => null),
      slotIndex: 0,
      slotsLocked: false,
    },
    view: { ...st.view, layout: DEFAULT_LAYOUT, hud: null, toasts: [] },
  }))
  // No search-focus request left pending by an earlier test (a palette that mounts takes one).
  paletteStore.setState({ category: 'items', query: '', view: 'list', colourView: null, recentColours: [], matrix: null, searchFocus: 0, searchFocusHandled: 0 })
}
