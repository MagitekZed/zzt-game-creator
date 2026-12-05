/**
 * Shared selectors (UI-SPEC §24.2). Pure functions of RootState; use with
 * `useStore(selectX)` or `getState()`. Selectors that build new objects must
 * be used with `useStoreShallow` or memoised by the caller.
 */

import type { Board, Stat } from '../core/model'
import { tileIndex } from '../core/model'
import { getElement } from '../core/elements'
import type { RootState } from './store'
import type { Meters, UiDiagnostic } from './types'
import { statIndexAt } from './slices/editor'
import { canRedo, canUndo } from './slices/history'
import { HUD_EDIT_LOCKED, isEditLocked } from './slices/docLock'

export { canRedo, canUndo, HUD_EDIT_LOCKED }

export function selectWorld(s: RootState) {
  return s.doc.world
}

/** The board being edited (always defined: editor.boardIndex is kept in range). */
export function selectCurrentBoard(s: RootState): Board {
  return s.doc.world.boards[s.editor.boardIndex]
}

export function selectBoard(s: RootState, i: number): Board | undefined {
  return s.doc.world.boards[i]
}

export function selectBoardCount(s: RootState): number {
  return s.doc.world.boards.length
}

/** Revision of the current board (changes whenever it changes). */
export function selectCurrentBoardRev(s: RootState): number {
  return s.doc.boardRevs[s.editor.boardIndex] ?? 0
}

/**
 * The tab is read-only because another tab holds this world's lock (§15.3
 * Multi-tab): doc.apply / doc.begin refuse every change until "Edit here
 * instead" (files.takeLock). UI should disable editing affordances.
 */
export function selectIsEditLocked(s: RootState): boolean {
  return isEditLocked(s)
}

/** The current board can't be edited: opaque (parse error, §19) or the whole tab is read-only (§15.3 Multi-tab). */
export function selectIsBoardReadOnly(s: RootState): boolean {
  return selectCurrentBoard(s)?.parseError !== undefined || isEditLocked(s)
}

/** The stat at the inspected cell (explicit statIndex first, else the lowest index there). */
export function selectInspectedStat(s: RootState): { index: number; stat: Stat } | null {
  const ref = s.editor.inspected
  if (!ref) return null
  const board = s.doc.world.boards[ref.boardIndex]
  if (!board) return null
  if (ref.statIndex !== undefined) {
    const st = board.stats[ref.statIndex]
    return st && st.x === ref.x && st.y === ref.y ? { index: ref.statIndex, stat: st } : null
  }
  const i = statIndexAt(board, ref.x, ref.y)
  return i >= 0 ? { index: i, stat: board.stats[i] } : null
}

/** Element and colour at the inspected cell. */
export function selectInspectedTile(s: RootState): { element: number; colour: number } | null {
  const ref = s.editor.inspected
  if (!ref) return null
  const board = s.doc.world.boards[ref.boardIndex]
  const i = tileIndex(ref.x, ref.y)
  if (!board || i < 0) return null
  return { element: board.elements[i], colour: board.colors[i] }
}

/** Element and colour under the keyboard cursor. */
export function selectTileAtCursor(s: RootState): { element: number; colour: number } {
  const b = selectCurrentBoard(s)
  const i = tileIndex(s.editor.cursor.x, s.editor.cursor.y)
  return { element: b.elements[i], colour: b.colors[i] }
}

export function selectBrushColour(s: RootState): number {
  return s.editor.brush.colour
}

export function selectBrushElementName(s: RootState): string {
  return getElement(s.editor.brush.element).displayName
}

export function selectMeters(s: RootState): Meters {
  return s.validation.meters
}

function notIgnored(s: RootState): (d: UiDiagnostic) => boolean {
  const ignored = s.doc.meta.ignoredDiagnostics
  return (d) => !ignored.includes(d.id)
}

/** Every diagnostic (boards, world, code), ignored ones excluded. Builds a new array: memoise or use shallow. */
export function selectAllDiagnostics(s: RootState): UiDiagnostic[] {
  const keep = notIgnored(s)
  const out: UiDiagnostic[] = []
  for (const list of Object.values(s.validation.byBoard)) out.push(...list.filter(keep))
  out.push(...s.validation.world.filter(keep))
  for (const list of Object.values(s.validation.oop)) out.push(...list.filter(keep))
  return out
}

/** Blockers (export gate, playtest pre-flight). Builds a new array. */
export function selectBlockers(s: RootState): UiDiagnostic[] {
  return selectAllDiagnostics(s).filter((d) => d.level === 'blocker')
}

export function selectBlockerCount(s: RootState): number {
  return selectBlockers(s).length
}

export function selectIsExpert(s: RootState): boolean {
  return s.prefs.experience === 'expert'
}

/** Hover card default: on in Basic, off in Expert (§5.5). */
export function selectHoverCardOn(s: RootState): boolean {
  return s.prefs.hoverCard === 'auto' ? s.prefs.experience === 'basic' : s.prefs.hoverCard === 'on'
}

/** Changes since the last file write (world chip, §2.4). */
export function selectUnsavedChanges(s: RootState): boolean {
  return s.files.savedRev === null || s.files.savedRev !== s.doc.rev
}

/** A modal dialog is open (dispatcher scope 'dialog'). */
export function selectModalOpen(s: RootState): boolean {
  return s.view.dialogs.some((d) => d.modal)
}

/** Playtest overlay is up (dispatcher scope 'playtest'). */
export function selectPlaytestActive(s: RootState): boolean {
  return s.playtest.status !== 'idle'
}
