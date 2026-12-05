/**
 * Validation slice (UI-SPEC §14, §24.2, C6).
 *
 * INITIAL STUB by WP0a — owned and completed by WP9 (validator bridge,
 * FixRegistry, meters). `receive`, `ignore` and `unignore` already work;
 * `applyFix`, `applyAllTidyUps` and `validateNow` are placeholders.
 */

import type { SliceCreator } from '../store'
import type { Meter, Meters, UiDiagnostic } from '../types'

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
}

export interface ValidationActions {
  receive(results: ValidationResults): void
  ignore(id: string): void
  unignore(id: string): void
  applyFix(id: string, fixId?: string): void
  applyAllTidyUps(): void
  validateNow(): void
}

export type ValidationSlice = ValidationState & ValidationActions

export function meter(value: number, max: number, warnAt: number): Meter {
  const level: Meter['level'] = value > max ? 'over' : value === max ? 'full' : value >= warnAt ? 'warn' : 'ok'
  return { value, max, warnAt, level }
}

export const EMPTY_METERS: Meters = Object.freeze({
  bytes: meter(0, 20000, 19000),
  stats: meter(0, 150, 140),
  boards: meter(1, 101, 96),
  flags: meter(0, 10, 9),
  worldBytes: 0,
})

export const createValidationSlice: SliceCreator<ValidationSlice> = (set, get) => {
  const setValidation = (fn: (v: ValidationState) => Partial<ValidationState>): void =>
    set((s) => ({ validation: { ...s.validation, ...fn(s.validation) } }))

  return {
    byBoard: {},
    world: [],
    oop: {},
    meters: EMPTY_METERS,
    stale: true,
    rev: -1,

    receive(r) {
      setValidation((v) => ({
        byBoard: r.boards ? { ...v.byBoard, ...r.boards } : v.byBoard,
        world: r.world ?? v.world,
        oop: r.oop ? { ...v.oop, ...r.oop } : v.oop,
        meters: r.meters ?? v.meters,
        rev: r.rev,
        stale: r.complete === true ? r.rev < get().doc.rev : true,
      }))
    },

    ignore(id) {
      get().doc.setMeta((m) => (m.ignoredDiagnostics.includes(id) ? m : { ...m, ignoredDiagnostics: [...m.ignoredDiagnostics, id] }))
    },

    unignore(id) {
      get().doc.setMeta((m) => ({ ...m, ignoredDiagnostics: m.ignoredDiagnostics.filter((x) => x !== id) }))
    },

    applyFix(id) {
      console.warn(`validation.applyFix(${id}): not implemented yet (WP9)`)
    },

    applyAllTidyUps() {
      console.warn('validation.applyAllTidyUps: not implemented yet (WP9)')
    },

    validateNow() {
      console.warn('validation.validateNow: not implemented yet (WP9)')
    },
  }
}
