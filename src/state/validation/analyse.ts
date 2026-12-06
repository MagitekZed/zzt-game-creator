/**
 * The analysis behind the diagnostics feed (UI-SPEC §14.1), pure and cached:
 *
 * - validator findings per board (core `validateBoard`, memoized by core per
 *   board object and its cross-board dependencies) and world-level findings
 *   (core `validateWorld`);
 * - lint findings (core `lintStat`) for every object and scroll that owns
 *   code, cached per board object + the world's settable-flag set (the only
 *   world facts lint reads: L47, L48) + the "Ignore on this line" keys of the
 *   board's programs (doc.meta.suppressions, by program identity, shared with
 *   the Code panel);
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
import { boardSuppressionKey, codeSuppressions, programOwner, suppressedPrograms } from './suppressions'

/** Key of a lint result in `validation.oop`. */
export function oopKey(boardIndex: number, statIndex: number): string {
  return `${boardIndex}:${statIndex}`
}

/** Board index of an `oop` key. */
export function oopKeyBoard(key: string): number {
  return Number(key.slice(0, key.indexOf(':')))
}

/**
 * A content signature: equal signatures render identically. It includes the
 * location: the ID of a finding about a stat or a program names its identity,
 * so a finding that moved (Move, reorder, another board) keeps its ID.
 */
export function signature(list: readonly UiDiagnostic[]): string {
  return list
    .map((d) => {
      const { board, stat, x, y } = d.location
      const at = `${board ?? ''},${stat ?? ''},${x ?? ''},${y ?? ''}`
      const code = d.codeRef ? `${d.codeRef.board}:${d.codeRef.stat}:${d.codeRef.line}:${d.codeRef.col}` : ''
      return `${d.id}\u0000${d.title}\u0000${d.message}\u0000${d.explanation}\u0000${d.fixes.map((f) => f.id).join(',')}\u0000${code}\u0000${at}`
    })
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

/**
 * Validator rules that lint reports line by line for the programs it covers
 * (lintTargets): one finding per issue, which "Ignore on this line" can hide
 * in both surfaces. O-NAME-1 ("@name line after the first line") is L10.
 */
const LINT_OWNED_VALIDATOR = new Set(['O-NAME-1'])

/** The board's validator findings minus those lint reports for the programs it lints (the inspector's fallback uses it too). */
export function withoutLintOwned(board: Board | undefined, input: readonly Diagnostic[]): readonly Diagnostic[] {
  if (!board || board.parseError !== undefined || !input.some((d) => LINT_OWNED_VALIDATOR.has(d.rule))) return input
  const linted = new Set(lintTargets(board))
  return input.filter((d) => !(LINT_OWNED_VALIDATOR.has(d.rule) && d.location.stat !== undefined && linted.has(d.location.stat)))
}

/** Validator findings of one board as UiDiagnostics. */
export function analyseBoard(world: World, index: number, opts: ValidateOptions, cache: AnalysisCache): readonly UiDiagnostic[] {
  const input = withoutLintOwned(world.boards[index], validateBoard(world, index, opts))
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
  const supKey = boardSuppressionKey(suppressions, board, index)
  const prev = cache.lint.get(index)
  if (prev && prev.board === board && prev.flagsKey === flagsKey && prev.supKey === supKey) return prev.result
  const mine = supKey === '' ? [] : suppressions
  const result: Record<string, readonly UiDiagnostic[]> = {}
  for (const s of lintTargets(board)) {
    let diags
    try {
      const sup = mine.length > 0 ? codeSuppressions(board.stats[s].code, mine, programOwner(world, index, s).key) : []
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

/**
 * The lint findings "Ignore on this line" (doc.meta.suppressions) hides from
 * the feed, with the IDs they would have there: Problems lists them under
 * "Ignored", where Unignore removes the suppression (validation.unignore).
 * Errors are never hidden. Only the programs the keys name are linted.
 */
export function lineSuppressedDiagnostics(world: World, suppressions: readonly string[]): readonly UiDiagnostic[] {
  if (suppressions.length === 0) return []
  const out: UiDiagnostic[] = []
  for (const [index, owners] of suppressedPrograms(world, suppressions)) {
    const board = world.boards[index]
    if (!board || board.parseError !== undefined) continue
    const targets = new Set(lintTargets(board))
    for (const s of owners) {
      if (!targets.has(s)) continue
      const code = board.stats[s].code
      const hidden = new Set(codeSuppressions(code, suppressions, programOwner(world, index, s).key).map((x) => `${x.rule}:${x.line ?? -1}`))
      if (hidden.size === 0) continue
      let diags
      try {
        diags = lintStat(world, index, s)
      } catch {
        continue
      }
      for (const d of mapOopDiagnostics(diags, world, index, s, code)) {
        if (d.level !== 'error' && d.codeRef && hidden.has(`${d.rule}:${d.codeRef.line - 1}`)) out.push(d)
      }
    }
  }
  return out
}

/** Clean-export file size: 512 + Σ(2 + BoardLen). */
export function worldBytesOf(world: World): number {
  return worldFileBytes(world)
}
