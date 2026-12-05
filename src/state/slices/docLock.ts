/**
 * Multi-tab read-only gate (UI-SPEC §15.3 "Multi-tab"): a second tab that
 * opens a stored world another tab is editing opens read-only
 * (files.lock === 'readonly') until "Edit here instead" (files.takeLock)
 * takes the lock. While it is read-only the document refuses changes
 * (doc.apply / doc.begin, history undo / redo / jump) with a HUD, so nothing
 * is edited here that the autosave would silently drop.
 *
 * The lock only means something while the tab is attached to a stored world
 * (files.currentKey): Home and unstored documents are never locked.
 *
 * Pure helpers shared by the doc and history slices and the selectors; this
 * module imports the store types only.
 */

import type { RootState } from '../store'

/** HUD text for a refused change in a read-only tab (the banner holds the "Edit here instead" button). */
export const HUD_EDIT_LOCKED = 'Read-only: this world is open in another tab · choose "Edit here instead" to edit it here'

/** True while another tab holds the lock of the world this tab shows (edits are refused). */
export function isEditLocked(s: RootState): boolean {
  const f = s.files as RootState['files'] | undefined
  return f !== undefined && f.lock === 'readonly' && f.currentKey !== null
}

/** True (and a refusal HUD) when the tab is read-only because the world is open in another tab. */
export function refuseIfEditLocked(get: () => RootState): boolean {
  const s = get()
  if (!isEditLocked(s)) return false
  s.view.showHud({ text: HUD_EDIT_LOCKED, kind: 'refusal' })
  return true
}
