/**
 * Validation slice (UI-SPEC §14, §24.2, C6). Owned by WP9.
 *
 * Holds the diagnostics feed every view consumes (Problems, code squiggles,
 * canvas markers, board dots, Stats icons, Inspector strips, meters,
 * ProblemsPill, export gate, playtest pre-flight) and the Problems view's
 * filter and focus.
 *
 * The analyser (src/state/validation/service.ts) is attached to the store
 * this slice belongs to: it watches `doc.world`, `editor.boardIndex` and the
 * validation settings, and posts results through `receive`.
 */

import { autoFixAll } from '../../core/validate'
import type { SliceCreator } from '../store'
import type { Meters, UiDiagnostic } from '../types'
import { AnalysisCache, analyseBoard, analyseWorldLevel, oopKeyBoard } from '../validation/analyse'
import { runFix } from '../validation/fixes'
import { findDiagnostic } from '../validation/guards'
import { locateDiagnostic } from '../validation/locate'
import { EMPTY_METERS, meter } from '../validation/meters'
import { validateOptionsFor } from '../validation/options'
import { DEFAULT_PROBLEMS_FILTER, buildProblemsModel, stepProblem } from '../validation/problems'
import type { ProblemsFilter } from '../validation/problems'
import { createValidationService } from '../validation/service'

export { EMPTY_METERS, meter }

/** The row the Problems view should focus / reveal (F8, toasts, gate "Show in Problems"). */
export interface ProblemFocus {
  readonly id: string
  /** Increments on every request, so the same row can be revealed twice. */
  readonly seq: number
  /** Open its explanation. */
  readonly expand: boolean
}

export interface ValidationState {
  readonly byBoard: Readonly<Record<number, readonly UiDiagnostic[]>>
  readonly world: readonly UiDiagnostic[]
  /** Lint results keyed `${boardIndex}:${statIndex}`. */
  readonly oop: Readonly<Record<string, readonly UiDiagnostic[]>>
  readonly meters: Meters
  /** Results are older than doc.rev ("Checking…"). */
  readonly stale: boolean
  /** doc.rev the results were computed for (-1 = never). */
  readonly rev: number
  /** Problems view: scope, level chips, search (F8 walks what it shows). */
  readonly filter: ProblemsFilter
  readonly focus: ProblemFocus | null
}

/** What the validator posts back (partial: only what it recomputed). */
export interface ValidationResults {
  readonly rev: number
  readonly boards?: Readonly<Record<number, readonly UiDiagnostic[]>>
  readonly world?: readonly UiDiagnostic[]
  readonly oop?: Readonly<Record<string, readonly UiDiagnostic[]>>
  readonly meters?: Meters
  /** True when every board and the world are up to date for `rev`. */
  readonly complete?: boolean
  // --- WP9 extensions (optional) ---
  /** The world's board count: entries of boards >= it are dropped (deleted boards). */
  readonly boardCount?: number
  /** Boards whose `oop` entries are replaced wholesale by the ones in `oop` (removed programs disappear). */
  readonly oopBoards?: readonly number[]
  /** Start from empty results (a different world was loaded). */
  readonly reset?: boolean
  /** Explicit "Checking…" state (default: !complete, or rev < doc.rev). */
  readonly stale?: boolean
}

export interface ValidationActions {
  receive(results: ValidationResults): void
  /** Hide a finding (stored per world in doc.meta.ignoredDiagnostics, not undoable). */
  ignore(id: string): void
  unignore(id: string): void
  /** Applies a fix of a finding (default: its first). Returns true when something changed. */
  applyFix(id: string, fixId?: string): boolean
  /** Applies every tidy-up (04 AUTO-FIX) as one undoable change; returns how many findings it fixed. */
  applyAllTidyUps(): number
  /** Validates everything now (World › Validate now). */
  validateNow(): Promise<void>
  setFilter(patch: Partial<ProblemsFilter>): void
  /** Focus (and optionally expand) a row in Problems; null clears. */
  focusProblem(id: string | null, opts?: { readonly expand?: boolean }): void
  /** F8 / Shift+F8: focus and locate the next/previous visible problem. */
  step(dir: 1 | -1): UiDiagnostic | null
  /** A finding anywhere, by ID. */
  find(id: string): UiDiagnostic | undefined
}

export type ValidationSlice = ValidationState & ValidationActions

function sameRecord<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || a[k] !== b[k]) return false
  return true
}

let focusSeq = 0

export const createValidationSlice: SliceCreator<ValidationSlice> = (set, get, api) => {
  const setValidation = (fn: (v: ValidationState) => Partial<ValidationState>): void =>
    set((s) => ({ validation: { ...s.validation, ...fn(s.validation) } }))

  // One analyser per store. It subscribes with a plain listener (the store is
  // still being built here) and only writes from microtasks and timers.
  const service = createValidationService(api)

  return {
    byBoard: {},
    world: [],
    oop: {},
    meters: EMPTY_METERS,
    stale: true,
    rev: -1,
    filter: DEFAULT_PROBLEMS_FILTER,
    focus: null,

    receive(r) {
      const v = get().validation
      const baseBoards = r.reset ? {} : v.byBoard
      const baseOop = r.reset ? {} : v.oop

      let byBoard = baseBoards
      if (r.boards || r.boardCount !== undefined) {
        const next: Record<number, readonly UiDiagnostic[]> = {}
        for (const k of Object.keys(baseBoards)) {
          const i = Number(k)
          if (r.boardCount === undefined || i < r.boardCount) next[i] = baseBoards[i]
        }
        if (r.boards) for (const k of Object.keys(r.boards)) next[Number(k)] = r.boards[Number(k)]
        if (!sameRecord(next, baseBoards)) byBoard = next
      }

      let oop = baseOop
      if (r.oop || r.oopBoards || r.boardCount !== undefined) {
        const replace = new Set(r.oopBoards ?? [])
        const next: Record<string, readonly UiDiagnostic[]> = {}
        for (const k of Object.keys(baseOop)) {
          const b = oopKeyBoard(k)
          if (replace.has(b) || (r.boardCount !== undefined && b >= r.boardCount)) continue
          next[k] = baseOop[k]
        }
        if (r.oop) for (const k of Object.keys(r.oop)) next[k] = r.oop[k]
        if (!sameRecord(next, baseOop)) oop = next
      }

      const world = r.world ?? (r.reset ? [] : v.world)
      const meters = r.meters ?? v.meters
      const stale = r.stale ?? (r.complete === true ? r.rev < get().doc.rev : true)
      const focus = r.reset ? null : v.focus
      if (
        byBoard === v.byBoard &&
        oop === v.oop &&
        world === v.world &&
        meters === v.meters &&
        stale === v.stale &&
        r.rev === v.rev &&
        focus === v.focus
      ) {
        return
      }
      setValidation(() => ({ byBoard, oop, world, meters, stale, rev: r.rev, focus }))
    },

    ignore(id) {
      get().doc.setMeta((m) => (m.ignoredDiagnostics.includes(id) ? m : { ...m, ignoredDiagnostics: [...m.ignoredDiagnostics, id] }))
    },

    unignore(id) {
      get().doc.setMeta((m) => (m.ignoredDiagnostics.includes(id) ? { ...m, ignoredDiagnostics: m.ignoredDiagnostics.filter((x) => x !== id) } : m))
    },

    applyFix(id, fixId) {
      const d = findDiagnostic(get().validation, id)
      if (!d) return false
      const ok = runFix({ get }, d, fixId)
      if (ok) service.flush()
      return ok
    },

    applyAllTidyUps() {
      const s = get()
      const opts = validateOptionsFor(s)
      const cache = new AnalysisCache()
      const w0 = s.doc.world
      const tidy = [...analyseWorldLevel(w0, opts, cache), ...w0.boards.flatMap((_, i) => analyseBoard(w0, i, opts, cache))].filter(
        (d) => d.level === 'tidy' && d.fixId !== undefined,
      )
      if (tidy.length === 0) return 0
      const ok = s.doc.apply(`Apply ${tidy.length} tidy-up${tidy.length === 1 ? '' : 's'}`, (w) => autoFixAll(w, opts))
      if (!ok) return 0
      service.flush()
      const left = new Set(
        [...analyseWorldLevel(get().doc.world, opts, cache), ...get().doc.world.boards.flatMap((_, i) => analyseBoard(get().doc.world, i, opts, cache))]
          .filter((d) => d.level === 'tidy')
          .map((d) => d.id),
      )
      const fixed = tidy.filter((d) => !left.has(d.id)).length
      get().view.toast({ kind: 'success', message: `Applied ${fixed} tidy-up${fixed === 1 ? '' : 's'} for ZZT.` })
      return fixed
    },

    validateNow() {
      return service.validateNow()
    },

    setFilter(patch) {
      setValidation((v) => ({ filter: { ...v.filter, ...patch, levels: patch.levels ? { ...v.filter.levels, ...patch.levels } : v.filter.levels } }))
    },

    focusProblem(id, opts = {}) {
      focusSeq++
      setValidation(() => ({ focus: id === null ? null : { id, seq: focusSeq, expand: opts.expand === true } }))
    },

    step(dir) {
      const s = get()
      const v = s.validation
      const o = {
        boardIndex: s.editor.boardIndex,
        expert: s.prefs.experience === 'expert',
        ignored: s.doc.meta.ignoredDiagnostics,
        world: s.doc.world,
      }
      let flat = buildProblemsModel(v, v.filter, o).flat
      if (flat.length === 0) flat = buildProblemsModel(v, { ...DEFAULT_PROBLEMS_FILTER, scope: 'all' }, o).flat
      const next = stepProblem(flat, v.focus?.id ?? null, dir)
      if (!next) return null
      get().validation.focusProblem(next.id)
      // World-level findings have no place on a board: reveal them in Problems instead of opening a dialog.
      if (next.location.board === undefined) get().view.openDrawer('problems')
      else locateDiagnostic(get, next)
      return next
    },

    find(id) {
      return findDiagnostic(get().validation, id)
    },
  }
}
