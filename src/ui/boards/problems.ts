/**
 * Per-board problem summary for board rows and map nodes (UI-SPEC §13.1,
 * §13.4, §14.1 "board-row and map-node dots"): the worst level among
 * blockers, errors and warnings, and how many there are. Ignored diagnostics
 * (doc.meta.ignoredDiagnostics) don't count; neither do tidy-ups, info or
 * style findings (r3-2: as Home's "Opened with N problems"). Code lint
 * counts (xp-19): the findings come from the validation `boardDiagnostics`.
 */

import type { RootState } from '../../state/store'
import type { UiDiagnostic, UiLevel } from '../../state/types'
import { boardDiagnostics, selectBoardSummaries } from '../../state/validation/guards'

const PROBLEM_LEVELS: readonly UiLevel[] = ['blocker', 'error', 'warning']

/** Plain name per level (total over UiLevel, so a summary never reads "worst: undefined"). */
export const LEVEL_NAMES: Readonly<Record<UiLevel, string>> = {
  blocker: 'blocker',
  error: 'error',
  warning: 'warning',
  tidy: 'tidy-up',
  info: 'info',
  style: 'style',
}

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
  return `${p.count} problem${p.count === 1 ? '' : 's'} (worst: ${LEVEL_NAMES[p.level] ?? p.level})`
}

const BY_LIST = new WeakMap<readonly UiDiagnostic[], ProblemSummary | null>()

/**
 * The dot of board `index` (board row): blockers, errors and warnings of
 * every non-ignored finding on the board. Same object until the findings
 * change (safe as a store selector).
 */
export function selectBoardProblems(s: RootState, index: number): ProblemSummary | null {
  const list = boardDiagnostics(s, index)
  let p = BY_LIST.get(list)
  if (p === undefined) {
    p = problemSummary(list, [])
    BY_LIST.set(list, p)
  }
  return p
}

const MAPS = new WeakMap<object, Readonly<Record<number, ProblemSummary>>>()

/**
 * Every board's dot (world map), boards without problems absent. Memoised on
 * the validation summaries (one object per validation run, ignore list and
 * board count), so it is stable as a store selector.
 */
export function selectBoardProblemMap(s: RootState): Readonly<Record<number, ProblemSummary>> {
  const basis = selectBoardSummaries(s)
  let m = MAPS.get(basis)
  if (!m) {
    const out: Record<number, ProblemSummary> = {}
    for (let i = 0; i < s.doc.world.boards.length; i++) {
      const p = selectBoardProblems(s, i)
      if (p) out[i] = p
    }
    m = out
    MAPS.set(basis, m)
  }
  return m
}
