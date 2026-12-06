/**
 * The Problems list model (UI-SPEC §14.3), pure: scope, level filters and
 * search; groups by board (world first), then severity, then position;
 * ignored findings in their own group; counts for the filter chips; the flat
 * visible order F8 / Shift+F8 walk.
 */

import type { World } from '../../core/model'
import type { UiDiagnostic, UiLevel } from '../types'
import { LEVEL_RANK } from './levels'
import { boardTitle, locationCaption } from './mapping'

export type ProblemsScope = 'board' | 'all'

export interface ProblemsFilter {
  readonly scope: ProblemsScope
  /** Levels shown (chips). */
  readonly levels: Readonly<Record<UiLevel, boolean>>
  readonly query: string
}

export const DEFAULT_PROBLEMS_FILTER: ProblemsFilter = Object.freeze({
  scope: 'all',
  levels: Object.freeze({ blocker: true, error: true, warning: true, tidy: true, info: true, style: false }),
  query: '',
})

export interface ValidationLists {
  readonly byBoard: Readonly<Record<number, readonly UiDiagnostic[]>>
  readonly world: readonly UiDiagnostic[]
  readonly oop: Readonly<Record<string, readonly UiDiagnostic[]>>
}

export interface ProblemGroup {
  /** 'world' or 'board:N'. */
  readonly key: string
  readonly boardIndex: number | null
  /** "3 · The Cave" / "World". */
  readonly label: string
  readonly items: readonly UiDiagnostic[]
}

export interface ProblemsModel {
  readonly groups: readonly ProblemGroup[]
  /** Ignored findings that pass scope + search (shown collapsed at the end). */
  readonly ignored: readonly UiDiagnostic[]
  /** Per level, in scope and matching the search, not ignored (chip counts). */
  readonly counts: Readonly<Record<UiLevel, number>>
  /** Visible rows in display order (F8 order). */
  readonly flat: readonly UiDiagnostic[]
  /** Findings in scope (any level, not ignored), before level filter and search. */
  readonly totalInScope: number
}

export interface ProblemsModelOptions {
  readonly boardIndex: number
  readonly expert: boolean
  readonly ignored: readonly string[]
  readonly world: World
  /**
   * Findings hidden by the Code panel's "Ignore on this line" (not in the
   * feed; analyse lineSuppressedDiagnostics) and ignores whose stat or
   * program is no longer in the world (parked.ts): listed under Ignored too,
   * so they can be unignored from Problems (xp-13: one store, both surfaces).
   */
  readonly hidden?: readonly UiDiagnostic[]
}

/** Every finding, world first, then each board's validator and lint findings. */
export function allDiagnostics(v: ValidationLists): UiDiagnostic[] {
  const out: UiDiagnostic[] = [...v.world]
  const boards = Object.keys(v.byBoard)
    .map(Number)
    .sort((a, b) => a - b)
  for (const b of boards) out.push(...(v.byBoard[b] ?? []))
  for (const k of Object.keys(v.oop)) out.push(...(v.oop[k] ?? []))
  return out
}

/** Sort inside a group: severity, then row, column, stat, code line. */
export function compareDiagnostics(a: UiDiagnostic, b: UiDiagnostic): number {
  return (
    LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
    (a.location.y ?? 0) - (b.location.y ?? 0) ||
    (a.location.x ?? 0) - (b.location.x ?? 0) ||
    (a.location.stat ?? -1) - (b.location.stat ?? -1) ||
    (a.codeRef?.line ?? 0) - (b.codeRef?.line ?? 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

export function matchesQuery(d: UiDiagnostic, q: string, world: World): boolean {
  if (q === '') return true
  const needle = q.toLowerCase()
  return (
    d.title.toLowerCase().includes(needle) ||
    d.message.toLowerCase().includes(needle) ||
    d.rule.toLowerCase().includes(needle) ||
    locationCaption(d, world).toLowerCase().includes(needle)
  )
}

function groupKey(d: UiDiagnostic): string {
  return d.location.board === undefined ? 'world' : `board:${d.location.board}`
}

export function groupLabel(world: World, boardIndex: number | null): string {
  return boardIndex === null ? 'World' : `${boardIndex} · ${boardTitle(world, boardIndex)}`
}

export function emptyCounts(): Record<UiLevel, number> {
  return { blocker: 0, error: 0, warning: 0, tidy: 0, info: 0, style: 0 }
}

export function buildProblemsModel(v: ValidationLists, filter: ProblemsFilter, o: ProblemsModelOptions): ProblemsModel {
  const ignored = new Set(o.ignored)
  const q = filter.query.trim()
  const counts = emptyCounts()
  const visible: UiDiagnostic[] = []
  const ignoredRows: UiDiagnostic[] = []
  let totalInScope = 0
  // Each ID is listed once (vb0-2; rows are keyed by it). IDs are unique in a world, but the lists are computed at
  // different times: the feed per board from the world each board last validated, the hidden rows from the live
  // world. While the feed catches up an ignore can be in two of them (right after a Cut it is still a finding in the
  // feed and already "no longer in the world"; after Cut + Paste onto another board both boards' results may hold
  // the program's finding): the first one wins, the feed's before the hidden rows.
  const listed = new Set<string>()
  for (const d of allDiagnostics(v)) {
    if (listed.has(d.id)) continue
    listed.add(d.id)
    if (filter.scope === 'board' && d.location.board !== o.boardIndex) continue
    if (d.level === 'style' && !o.expert) continue
    const isIgnored = ignored.has(d.id)
    if (!isIgnored) totalInScope++
    if (!matchesQuery(d, q, o.world)) continue
    if (isIgnored) {
      ignoredRows.push(d)
      continue
    }
    counts[d.level]++
    if (filter.levels[d.level]) visible.push(d)
  }
  for (const d of o.hidden ?? []) {
    if (listed.has(d.id)) continue
    listed.add(d.id)
    // A parked ignore whose last board is unknown (it left the world before this session) shows in both scopes.
    if (filter.scope === 'board' && d.location.board !== o.boardIndex && !(d.parked && d.location.board === undefined)) continue
    if (d.level === 'style' && !o.expert) continue
    if (matchesQuery(d, q, o.world)) ignoredRows.push(d)
  }
  const byGroup = new Map<string, UiDiagnostic[]>()
  for (const d of visible) {
    const k = groupKey(d)
    let list = byGroup.get(k)
    if (!list) byGroup.set(k, (list = []))
    list.push(d)
  }
  const groups: ProblemGroup[] = [...byGroup.entries()]
    .map(([key, items]) => {
      const boardIndex = key === 'world' ? null : Number(key.slice(6))
      return { key, boardIndex, label: groupLabel(o.world, boardIndex), items: items.sort(compareDiagnostics) }
    })
    .sort((a, b) => (a.boardIndex ?? -1) - (b.boardIndex ?? -1))
  ignoredRows.sort((a, b) => (a.location.board ?? -1) - (b.location.board ?? -1) || compareDiagnostics(a, b))
  return { groups, ignored: ignoredRows, counts, flat: groups.flatMap((g) => g.items), totalInScope }
}

/** The next (dir 1) or previous (dir -1) row after `currentId`, wrapping; the first/last when unknown. */
export function stepProblem(flat: readonly UiDiagnostic[], currentId: string | null, dir: 1 | -1): UiDiagnostic | null {
  if (flat.length === 0) return null
  const i = currentId === null ? -1 : flat.findIndex((d) => d.id === currentId)
  if (i < 0) return dir === 1 ? flat[0] : flat[flat.length - 1]
  return flat[(i + dir + flat.length) % flat.length]
}

/** Counts of the most important levels (ProblemsPill): blockers, errors, warnings. */
export function headlineCounts(list: readonly UiDiagnostic[]): { blocker: number; error: number; warning: number } {
  const c = { blocker: 0, error: 0, warning: 0 }
  for (const d of list) if (d.level === 'blocker' || d.level === 'error' || d.level === 'warning') c[d.level]++
  return c
}
