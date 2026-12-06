/**
 * The validation service ("ValidatorWorker + validationBridge", UI-SPEC
 * §14.1, §24.3 WP9). One per store; attached by the validation slice.
 *
 * It runs on the main thread behind an async interface (BUILD-PLAN §3: move
 * it to a worker later without changing callers):
 *
 * - after every document change (coalesced in a microtask): the current
 *   board's meters and the "Checking…" state;
 * - 150 ms after the last edit: core `validateBoard` + `lintStat` for the
 *   boards that changed;
 * - 500 ms idle: core `validateWorld` (memoized per board, so only changed
 *   boards and their dependents are re-checked), lint for boards whose
 *   flag facts changed, flag and world-size meters; results are then
 *   complete for that revision.
 *
 * It never writes to the store from inside a store listener (only from
 * microtasks and timers), so other subscribers always see a consistent order.
 * Over-limit guard (§14.4): the first time an edit pushes a board past
 * 20,000 bytes, a one-time toast explains it.
 */

import type { Board, World } from '../../core/model'
import { MAX_BOARD_BYTES } from '../../core/model'
import type { AppStore, RootState } from '../store'
import type { Meters, UiDiagnostic } from '../types'
import { AnalysisCache, analyseBoard, analyseBoardLint, analyseWorldLevel, flagCount, flagsKeyOf, oopKeyBoard, worldBytesOf } from './analyse'
import { boardSuppressionKey } from './suppressions'
import { boardBytes, computeMeters, sameMeters } from './meters'
import { boardTitle } from './mapping'
import { optionsKey, validateOptionsFor } from './options'

export interface ValidationTimers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  queueMicrotask(fn: () => void): void
}

export interface ValidationServiceOptions {
  /** Delay after the last edit before changed boards are validated (default 150 ms). */
  readonly boardDelayMs?: number
  /** Idle delay before the whole world is validated (default 500 ms). */
  readonly worldDelayMs?: number
  readonly timers?: ValidationTimers
  /** Called when an analysis pass throws (default: console.error outside tests). */
  readonly onError?: (e: unknown) => void
}

export interface ValidationService {
  /** Runs every pending pass now; resolves when the results are in the store. */
  validateNow(): Promise<void>
  /** Synchronous variant of validateNow (fixes use it so rows disappear at once). */
  flush(): void
  /** Stops listening and cancels timers. */
  dispose(): void
}

const DEFAULT_TIMERS: ValidationTimers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof globalThis.setTimeout>),
  queueMicrotask: (fn) => globalThis.queueMicrotask(fn),
}

function defaultOnError(e: unknown): void {
  if (import.meta.env?.MODE !== 'test') console.error('Validation pass failed', e)
}

function sameRecordValues<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>): boolean {
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) if (a[k] !== b[k]) return false
  return true
}

export function createValidationService(api: AppStore, opts: ValidationServiceOptions = {}): ValidationService {
  const timers = opts.timers ?? DEFAULT_TIMERS
  const boardDelay = opts.boardDelayMs ?? 150
  const worldDelay = opts.worldDelayMs ?? 500
  const onError = opts.onError ?? defaultOnError
  const cache = new AnalysisCache()

  let disposed = false
  let boardTimer: unknown = null
  let worldTimer: unknown = null
  let quickQueued = false
  let resetPending = false
  /** Board objects as of the last board pass, by index. */
  let validated: readonly Board[] = []
  /** doc.meta.suppressions as of the last board pass (lint leaves suppressed findings out). */
  let validatedSuppressions: readonly string[] | null = null
  let lastOptsKey = ''
  /** Board bytes seen by the over-limit guard, by index (undefined after a load: no toast). */
  let guardBytes: (number | undefined)[] = []
  let guardWorld: World | null = null
  let lastFlags = 0
  let lastWorldBytes = 0

  const state = (): RootState => api.getState()

  const safely = (fn: () => void): void => {
    if (disposed) return
    try {
      fn()
    } catch (e) {
      onError(e)
    }
  }

  // ---------------------------------------------------------------- quick
  const quick = (): void => {
    quickQueued = false
    safely(() => {
      const s = state()
      const reset = resetPending
      resetPending = false
      if (reset) {
        cache.clear()
        validated = []
        validatedSuppressions = null
        lastFlags = flagCount(s.doc.world)
        lastWorldBytes = worldBytesOf(s.doc.world)
      }
      const meters = computeMeters(s.doc.world, s.editor.boardIndex, s.prefs.meterThresholds, lastFlags, lastWorldBytes)
      const v = s.validation
      const stale = v.rev !== s.doc.rev
      if (!reset && sameMeters(meters, v.meters) && v.stale === stale) return
      s.validation.receive({ rev: reset ? -1 : v.rev, meters, stale, ...(reset ? { reset: true } : {}) })
    })
  }

  const queueQuick = (): void => {
    if (quickQueued) return
    quickQueued = true
    timers.queueMicrotask(quick)
  }

  // ---------------------------------------------------------------- guard
  const overLimitGuard = (s: RootState, world: World): void => {
    if (guardWorld === world) return
    // After a load, or when boards were added/removed (indices shift), record silently.
    const fresh = guardWorld === null || guardBytes.length !== world.boards.length
    guardWorld = world
    const next: (number | undefined)[] = []
    world.boards.forEach((b, i) => {
      const bytes = boardBytes(b)
      next[i] = bytes
      const before = guardBytes[i]
      if (fresh || before === undefined) return
      if (before <= MAX_BOARD_BYTES && bytes > MAX_BOARD_BYTES) {
        s.view.toast({
          kind: 'warning',
          message: `Board ${i} ('${boardTitle(world, i)}') is over ZZT's 20,000-byte limit — saving is blocked until it shrinks.`,
          actions: [
            {
              label: 'Breakdown',
              run: () => {
                const st = api.getState()
                const d = (st.validation.byBoard[i] ?? []).find((x) => x.rule === 'B-SIZE-1')
                st.view.openDrawer('problems')
                st.validation.setFilter({ scope: 'all', query: '', levels: { ...st.validation.filter.levels, blocker: true } })
                if (d) api.getState().validation.focusProblem(d.id, { expand: true })
              },
            },
          ],
        })
      }
    })
    guardBytes = next
  }

  // ---------------------------------------------------------------- passes
  const boardPass = (): void => {
    boardTimer = null
    safely(() => {
      const s = state()
      const world = s.doc.world
      const vopts = validateOptionsFor(s)
      const key = optionsKey(vopts)
      const optsChanged = key !== lastOptsKey
      const flagsKey = flagsKeyOf(world)
      const suppressions = s.doc.meta.suppressions
      const prevSuppressions = validatedSuppressions
      const boards: Record<number, readonly UiDiagnostic[]> = {}
      const oop: Record<string, readonly UiDiagnostic[]> = {}
      const oopBoards: number[] = []
      let changed = false
      for (let i = 0; i < world.boards.length; i++) {
        const board = world.boards[i]
        const suppressionsChanged =
          prevSuppressions !== suppressions && (prevSuppressions === null || boardSuppressionKey(prevSuppressions, board, i) !== boardSuppressionKey(suppressions, board, i))
        if (!optsChanged && validated[i] === world.boards[i] && !suppressionsChanged) continue
        const list = analyseBoard(world, i, vopts, cache)
        boards[i] = list
        if (list !== s.validation.byBoard[i]) changed = true
        const lint = analyseBoardLint(world, i, flagsKey, cache, suppressions)
        Object.assign(oop, lint)
        oopBoards.push(i)
        if (!sameRecordValues(lint, oopEntriesOf(s.validation.oop, i))) changed = true
      }
      const n = world.boards.length
      if (Object.keys(s.validation.byBoard).some((k) => Number(k) >= n)) changed = true
      validated = world.boards.slice()
      validatedSuppressions = suppressions
      lastOptsKey = key
      overLimitGuard(s, world)
      if (!changed) return
      s.validation.receive({ rev: s.doc.rev, boards, oop, oopBoards, boardCount: n, stale: true })
    })
  }

  const worldPass = (): void => {
    worldTimer = null
    safely(() => {
      if (boardTimer !== null) {
        timers.clearTimeout(boardTimer)
        boardPass()
      }
      const s = state()
      const world = s.doc.world
      const vopts = validateOptionsFor(s)
      const flagsKey = flagsKeyOf(world)
      const worldList = analyseWorldLevel(world, vopts, cache)
      const boards: Record<number, readonly UiDiagnostic[]> = {}
      const oop: Record<string, readonly UiDiagnostic[]> = {}
      const all: number[] = []
      for (let i = 0; i < world.boards.length; i++) {
        boards[i] = analyseBoard(world, i, vopts, cache)
        Object.assign(oop, analyseBoardLint(world, i, flagsKey, cache, s.doc.meta.suppressions))
        all.push(i)
      }
      validated = world.boards.slice()
      validatedSuppressions = s.doc.meta.suppressions
      lastOptsKey = optionsKey(vopts)
      lastFlags = flagCount(world)
      lastWorldBytes = worldBytesOf(world)
      const meters: Meters = computeMeters(world, s.editor.boardIndex, s.prefs.meterThresholds, lastFlags, lastWorldBytes)
      overLimitGuard(s, world)
      s.validation.receive({
        rev: s.doc.rev,
        boards,
        world: worldList,
        oop,
        oopBoards: all,
        boardCount: world.boards.length,
        meters: sameMeters(meters, s.validation.meters) ? s.validation.meters : meters,
        complete: true,
      })
    })
  }

  const schedule = (board: number, world: number): void => {
    if (boardTimer !== null) timers.clearTimeout(boardTimer)
    if (worldTimer !== null) timers.clearTimeout(worldTimer)
    boardTimer = timers.setTimeout(boardPass, board)
    worldTimer = timers.setTimeout(worldPass, world)
  }

  // ---------------------------------------------------------------- listener
  const unsubscribe = api.subscribe((s: RootState, prev: RootState) => {
    if (disposed) return
    const loaded = s.doc.worldId !== prev.doc.worldId
    const worldChanged = s.doc.world !== prev.doc.world
    const boardSwitched = s.editor.boardIndex !== prev.editor.boardIndex
    const optsChanged =
      s.prefs.meterThresholds !== prev.prefs.meterThresholds ||
      s.prefs.memoryProfile !== prev.prefs.memoryProfile ||
      s.doc.meta.origin !== prev.doc.meta.origin
    // "Ignore on this line" in the Code panel: the lint of that board drops (or brings back) the finding.
    const suppressionsChanged = s.doc.meta.suppressions !== prev.doc.meta.suppressions
    if (!loaded && !worldChanged && !boardSwitched && !optsChanged && !suppressionsChanged) return
    if (loaded) {
      resetPending = true
      // A loaded world records its sizes silently; only later edits that cross the limit toast.
      guardWorld = null
      guardBytes = []
    }
    queueQuick()
    if (loaded) schedule(0, 0)
    else if (worldChanged || optsChanged || suppressionsChanged) schedule(boardDelay, worldDelay)
  })

  return {
    validateNow() {
      this.flush()
      return Promise.resolve()
    },
    flush() {
      if (disposed) return
      if (quickQueued) quick()
      if (boardTimer !== null) {
        timers.clearTimeout(boardTimer)
        boardTimer = null
      }
      if (worldTimer !== null) {
        timers.clearTimeout(worldTimer)
        worldTimer = null
      }
      boardPass()
      worldPass()
    },
    dispose() {
      disposed = true
      unsubscribe()
      if (boardTimer !== null) timers.clearTimeout(boardTimer)
      if (worldTimer !== null) timers.clearTimeout(worldTimer)
      boardTimer = null
      worldTimer = null
    },
  }
}

/** The `oop` entries of one board. */
function oopEntriesOf(oop: Readonly<Record<string, readonly UiDiagnostic[]>>, boardIndex: number): Record<string, readonly UiDiagnostic[]> {
  const out: Record<string, readonly UiDiagnostic[]> = {}
  for (const k of Object.keys(oop)) if (oopKeyBoard(k) === boardIndex) out[k] = oop[k]
  return out
}
