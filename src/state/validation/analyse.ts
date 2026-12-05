/**
 * The analysis behind the diagnostics feed (UI-SPEC §14.1), pure and cached:
 *
 * - validator findings per board (core `validateBoard`, memoized by core per
 *   board object and its cross-board dependencies) and world-level findings
 *   (core `validateWorld`);
 * - lint findings (core `lintStat`) for every object and scroll that owns
 *   code, cached per board object + the world's settable-flag set (the only
 *   world facts lint reads: L47, L48) + the board's "Ignore on this line"
 *   suppressions (doc.meta.suppressions, shared with the Code panel);
 * - meters from core budgets.
 *
 * Results keep their array identity when nothing changed, so React rows and
 * selectors do not re-render.
 */

import type { Board, World } from '../../core/model'
import { E } from '../../core/elements'
import { validateBoard, validateWorld, worldFileBytes } from '../../core/validate'
import type { Diagnostic, ValidateOptions } from '../../core/validate'
import { boardPrograms, lintStat, settableFlags, worldFlagIndex } from '../../core/oop'
import type { UiDiagnostic } from '../types'
import { mapCoreDiagnostics, mapOopDiagnostics } from './mapping'
import { optionsKey } from './options'
import { boardSuppressionKey, codeSuppressions } from './suppressions'

/** Key of a lint result in `validation.oop`. */
export function oopKey(boardIndex: number, statIndex: number): string {
  return `${boardIndex}:${statIndex}`
}

/** Board index of an `oop` key. */
export function oopKeyBoard(key: string): number {
  return Number(key.slice(0, key.indexOf(':')))
}

/** A content signature: equal signatures render identically. */
export function signature(list: readonly UiDiagnostic[]): string {
  return list
    .map(
      (d) =>
        `${d.id}\u0000${d.title}\u0000${d.message}\u0000${d.explanation}\u0000${d.fixes.map((f) => f.id).join(',')}\u0000${d.codeRef ? `${d.codeRef.line}:${d.codeRef.col}` : ''}`,
    )
    .join('\u0001')
}

/** `next` unless it equals `prev` (then `prev`, keeping identity). */
export function reuseIfSame(prev: readonly UiDiagnostic[] | undefined, next: readonly UiDiagnostic[]): readonly UiDiagnostic[] {
  if (prev === undefined) return next
  if (prev === next) return prev
  if (prev.length !== next.length) return next
  return signature(prev) === signature(next) ? prev : next
}

function sameElements<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

interface BoardEntry {
  readonly optsKey: string
  readonly input: readonly Diagnostic[]
  readonly output: readonly UiDiagnostic[]
}

interface LintEntry {
  readonly board: Board
  readonly flagsKey: string
  /** The board's suppression keys (boardSuppressionKey). */
  readonly supKey: string
  readonly result: Readonly<Record<string, readonly UiDiagnostic[]>>
}

/** Caches of one analyser (one per store). */
export class AnalysisCache {
  readonly boards = new Map<number, BoardEntry>()
  readonly lint = new Map<number, LintEntry>()
  world: readonly UiDiagnostic[] | undefined = undefined

  clear(): void {
    this.boards.clear()
    this.lint.clear()
    this.world = undefined
  }
}

/** Validator findings of one board as UiDiagnostics. */
export function analyseBoard(world: World, index: number, opts: ValidateOptions, cache: AnalysisCache): readonly UiDiagnostic[] {
  const input = validateBoard(world, index, opts)
  const key = optionsKey(opts)
  const prev = cache.boards.get(index)
  if (prev && prev.optsKey === key && sameElements(prev.input, input)) return prev.output
  const output = reuseIfSame(prev?.output, mapCoreDiagnostics(input, world))
  cache.boards.set(index, { optsKey: key, input, output })
  return output
}

/** World-level findings (validateWorld minus the per-board parts, which it lists after them). */
export function analyseWorldLevel(world: World, opts: ValidateOptions, cache: AnalysisCache): readonly UiDiagnostic[] {
  const all = validateWorld(world, opts)
  let boardTotal = 0
  for (let i = 0; i < world.boards.length; i++) boardTotal += validateBoard(world, i, opts).length
  const own = all.slice(0, Math.max(0, all.length - boardTotal))
  const output = reuseIfSame(cache.world, mapCoreDiagnostics(own, world))
  cache.world = output
  return output
}

/** Settable flags of the world (the world facts lint depends on), as a key. */
export function flagsKeyOf(world: World): string {
  return settableFlags(worldFlagIndex(world)).join('\u0000')
}

/** Number of distinct flags set anywhere + header presets (FLAGS meter). */
export function flagCount(world: World): number {
  return settableFlags(worldFlagIndex(world)).length
}

/** Stats whose code is linted: objects and scrolls that own a non-empty program. */
export function lintTargets(board: Board): number[] {
  const out: number[] = []
  for (const p of boardPrograms(board)) {
    if (p.owner !== p.statIndex || p.code.length === 0) continue
    if (p.element === E.OBJECT || p.element === E.SCROLL) out.push(p.statIndex)
  }
  return out
}

/**
 * Lint findings of one board, keyed `board:stat` (empty programs and clean
 * ones have no key). `suppressions` = doc.meta.suppressions: findings the
 * author ignored on a line in the Code panel are left out (never errors).
 */
export function analyseBoardLint(
  world: World,
  index: number,
  flagsKey: string,
  cache: AnalysisCache,
  suppressions: readonly string[] = [],
): Readonly<Record<string, readonly UiDiagnostic[]>> {
  const board = world.boards[index]
  if (!board || board.parseError !== undefined) {
    cache.lint.delete(index)
    return {}
  }
  const supKey = boardSuppressionKey(suppressions, index)
  const prev = cache.lint.get(index)
  if (prev && prev.board === board && prev.flagsKey === flagsKey && prev.supKey === supKey) return prev.result
  const mine = supKey === '' ? [] : suppressions
  const result: Record<string, readonly UiDiagnostic[]> = {}
  for (const s of lintTargets(board)) {
    let diags
    try {
      const sup = mine.length > 0 ? codeSuppressions(board.stats[s].code, mine, index, s) : []
      diags = lintStat(world, index, s, sup.length > 0 ? { suppressions: sup } : {})
    } catch {
      continue
    }
    if (diags.length === 0) continue
    const key = oopKey(index, s)
    result[key] = reuseIfSame(prev?.result[key], mapOopDiagnostics(diags, world, index, s, board.stats[s].code))
  }
  cache.lint.set(index, { board, flagsKey, supKey, result })
  return result
}

/** Clean-export file size: 512 + Σ(2 + BoardLen). */
export function worldBytesOf(world: World): number {
  return worldFileBytes(world)
}
