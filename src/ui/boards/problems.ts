/**
 * Per-board problem summary for board rows and map nodes (UI-SPEC §13.1,
 * §13.4, §14.1 "board-row and map-node dots"): the worst level among
 * blockers, errors and warnings, and how many there are. Ignored diagnostics
 * (doc.meta.ignoredDiagnostics) don't count.
 */

import type { UiDiagnostic, UiLevel } from '../../state/types'

const PROBLEM_LEVELS: readonly UiLevel[] = ['blocker', 'error', 'warning']

export const LEVEL_NAMES: Readonly<Record<string, string>> = { blocker: 'blocker', error: 'error', warning: 'warning' }

export interface ProblemSummary {
  readonly level: UiLevel
  readonly count: number
}

export function problemSummary(diags: readonly UiDiagnostic[] | undefined, ignored: readonly string[]): ProblemSummary | null {
  if (!diags || diags.length === 0) return null
  let count = 0
  let worst = -1
  for (const d of diags) {
    const rank = PROBLEM_LEVELS.indexOf(d.level)
    if (rank < 0 || ignored.includes(d.id)) continue
    count++
    if (worst < 0 || rank < worst) worst = rank
  }
  return count > 0 ? { level: PROBLEM_LEVELS[worst], count } : null
}

/** "2 problems (worst: blocker)". */
export function problemText(p: ProblemSummary): string {
  return `${p.count} problem${p.count === 1 ? '' : 's'} (worst: ${LEVEL_NAMES[p.level]})`
}
