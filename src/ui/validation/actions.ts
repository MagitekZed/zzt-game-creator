/**
 * UI-level actions shared by Problems, the export gate and the pre-flight
 * sheet: fix with feedback, show in Problems, plain "how to fix" copy and the
 * help topic of a rule.
 */

import type { RootState } from '../../state/store'
import type { UiDiagnostic } from '../../state/types'
import { DEFAULT_PROBLEMS_FILTER, isIgnorableLevel, locateDiagnostic } from '../../state/validation'
import { isEditLocked } from '../../state/slices/docLock'

/** Help › Engine rules › <rule> (WP11 topic grammar: 'rule:<ID>'). */
export function ruleHelpTopic(rule: string): string {
  return `rule:${rule}`
}

/** Applies a fix and confirms it in a toast with Undo. */
export function fixWithFeedback(get: () => RootState, d: UiDiagnostic, fixId?: string): boolean {
  const fix = fixId ? d.fixes.find((f) => f.id === fixId) : d.fixes[0]
  if (!fix) return false
  const changedBefore = get().doc.rev
  const toastsBefore = get().view.toasts.length
  const ok = get().validation.applyFix(d.id, fix.id)
  // Dialog-opening fixes (e.g. "Choose starting board…") report true without changing the world;
  // fixes that already confirmed themselves (e.g. "Add matching passage" → [Show]) get no second toast.
  if (ok && get().doc.rev !== changedBefore && get().view.toasts.length === toastsBefore) {
    get().view.toast({ kind: 'success', message: `Fixed: ${fix.label}.`, actions: [{ label: 'Undo', commandId: 'edit.undo' }] })
  }
  return ok
}

/** Opens Problems on all boards with every level visible and reveals a finding. */
export function showInProblems(get: () => RootState, d: UiDiagnostic | null, opts: { expand?: boolean } = {}): void {
  const s = get()
  s.view.openDrawer('problems')
  const levels = { ...DEFAULT_PROBLEMS_FILTER.levels, style: s.validation.filter.levels.style }
  if (d && !levels[d.level]) levels[d.level] = true
  s.validation.setFilter({ scope: 'all', levels, query: '' })
  if (d) {
    // Showing an ignored finding un-ignores it (not in a read-only tab, which can't change the ignore list).
    if (s.doc.meta.ignoredDiagnostics.includes(d.id) && isIgnorableLevel(d.level) && !isEditLocked(s)) s.validation.unignore(d.id)
    get().validation.focusProblem(d.id, { expand: opts.expand === true })
  }
}

export function locate(get: () => RootState, d: UiDiagnostic): void {
  locateDiagnostic(get, d)
}

/** One sentence: where to change it when there is no button for it. */
export function howToFix(d: UiDiagnostic): string {
  if (d.parked) {
    // A "no longer in the world" row (validation/parked.ts): nothing to change; it may be gone with its board (c1-3).
    if (d.location.board !== undefined) return 'Locate shows where it was last. Undo or Redo brings it back, or Unignore forgets the ignore.'
    return d.parkedDeletedBoard !== undefined ? 'Its board was deleted. Undo or Redo brings it back, or Unignore forgets the ignore.' : 'Undo or Redo brings it back, or Unignore forgets the ignore.'
  }
  if (d.fixes.length > 0) return d.fixes.length === 1 ? `Use “${d.fixes[0].label}” below, or change it yourself.` : 'Use one of the fixes below, or change it yourself.'
  if (d.codeRef) return 'Locate opens the program at this line; edit it there.'
  if (d.location.board === undefined) return 'Locate opens World settings at the right field.'
  if (d.location.x !== undefined) return 'Locate moves the cursor there and opens it in the Inspector.'
  return "Locate opens the board; change it in the Board tab's settings."
}
