/**
 * Export gate (UI-SPEC §14.5) and playtest pre-flight (§17.1) checks.
 *
 * Only writing the .ZZT file is gated (§1 principle 3): `passExportGate`
 * returns true when no Blocker exists; otherwise it opens the export gate
 * dialog and returns false. Playtest is a soft gate: `guardPlaytest` returns
 * true when the test may start now; otherwise it shows the PreflightSheet
 * ("Fix first" / "Play anyway") and calls `onPlay` only on "Play anyway".
 *
 * Both check the CURRENT document synchronously (never the possibly stale
 * analyser results), using the same IDs as the Problems list.
 */

import type { World } from '../../core/model'
import { validateWorld } from '../../core/validate'
import type { ValidateOptions } from '../../core/validate'
import type { RootState } from '../store'
import type { UiDiagnostic } from '../types'
import { AnalysisCache, analyseBoard, analyseWorldLevel } from './analyse'
import { isDirectFix } from './fixes'
import { validateOptionsFor } from './options'
import { preflightStore } from './preflight'
import type { PreflightKind } from './preflight'

export interface GateCheck {
  readonly blockers: readonly UiDiagnostic[]
  /** Every blocker is a rule Expert mode may override (S-CNT-3, S-CYC-2, S-ORPHAN-2, S-PAIR creatures, duplicator rate, message timer). */
  readonly overridable: boolean
  /** Every blocker has a fix that applies without a dialog. */
  readonly fixable: boolean
}

/** Every Blocker of the world, world-level first, then by board; the given board's first when `firstBoard` is set. */
export function worldBlockers(world: World, opts: ValidateOptions, firstBoard?: number): UiDiagnostic[] {
  const o: ValidateOptions = { ...opts, expert: false }
  const cache = new AnalysisCache()
  const out: UiDiagnostic[] = analyseWorldLevel(world, o, cache).filter((d) => d.level === 'blocker')
  const order = world.boards.map((_, i) => i)
  if (firstBoard !== undefined && firstBoard >= 0 && firstBoard < order.length) {
    order.splice(firstBoard, 1)
    order.unshift(firstBoard)
  }
  for (const i of order) out.push(...analyseBoard(world, i, o, cache).filter((d) => d.level === 'blocker'))
  return out
}

export function checkBlockers(world: World, opts: ValidateOptions, firstBoard?: number): GateCheck {
  const blockers = worldBlockers(world, opts, firstBoard)
  if (blockers.length === 0) return { blockers, overridable: false, fixable: false }
  const expertBlocks = validateWorld(world, { ...opts, expert: true }).some((d) => d.severity === 'block')
  return {
    blockers,
    overridable: !expertBlocks,
    fixable: blockers.every((d) => d.fixes.some((f) => isDirectFix(f.id))),
  }
}

export function checkStateBlockers(s: RootState): GateCheck {
  return checkBlockers(s.doc.world, validateOptionsFor(s), s.editor.boardIndex)
}

// ---------------------------------------------------------------------------
// Export gate
// ---------------------------------------------------------------------------

export type ExportAction = 'save' | 'saveAs' | 'export' | 'exportClean'

/** `dialog.props` of the 'exportGate' dialog. */
export interface ExportGateProps {
  readonly action?: ExportAction
  /** File name in the title ("Can't save CASTLE.ZZT yet"); default: world name + .ZZT. */
  readonly fileName?: string
  /** Continue the save without the gate ("Export anyway", or after every blocker was fixed). */
  readonly proceed?: () => void
  /** …or a command to run to continue (receives `proceedArgs`). */
  readonly proceedCommand?: string
  readonly proceedArgs?: unknown
  /**
   * WP8 files slice: run the same write again, gated (after "Fix
   * automatically" cleared every blocker, or the n = 0 "Save" button).
   * Preferred over `proceed` for continuing.
   */
  readonly retry?: () => void
  /**
   * WP8 files slice: Expert "Export anyway" — write with the
   * expert-overridable blockers waived (core still refuses the rest).
   * Preferred over `proceed` for the override.
   */
  readonly exportAnyway?: () => void
}

/** How the gate continues once nothing blocks (retry, else proceed, else proceedCommand); null when it can't. */
export function gateContinuation(p: ExportGateProps): 'retry' | 'proceed' | 'command' | null {
  if (p.retry) return 'retry'
  if (p.proceed) return 'proceed'
  if (p.proceedCommand !== undefined) return 'command'
  return null
}

/** How "Export anyway" writes (exportAnyway, else proceed, else proceedCommand); null when it can't. */
export function gateOverride(p: ExportGateProps): 'exportAnyway' | 'proceed' | 'command' | null {
  if (p.exportAnyway) return 'exportAnyway'
  if (p.proceed) return 'proceed'
  if (p.proceedCommand !== undefined) return 'command'
  return null
}

/** Reads ExportGateProps from untyped dialog props. */
export function readExportGateProps(p: Readonly<Record<string, unknown>> | undefined): ExportGateProps {
  if (!p) return {}
  const action = p.action
  return {
    ...(action === 'save' || action === 'saveAs' || action === 'export' || action === 'exportClean' ? { action } : {}),
    ...(typeof p.fileName === 'string' ? { fileName: p.fileName } : {}),
    ...(typeof p.proceed === 'function' ? { proceed: p.proceed as () => void } : {}),
    ...(typeof p.proceedCommand === 'string' ? { proceedCommand: p.proceedCommand } : {}),
    ...('proceedArgs' in p ? { proceedArgs: p.proceedArgs } : {}),
    ...(typeof p.retry === 'function' ? { retry: p.retry as () => void } : {}),
    ...(typeof p.exportAnyway === 'function' ? { exportAnyway: p.exportAnyway as () => void } : {}),
  }
}

/**
 * For WP8 (Ctrl+S, Export as, Export clean copy): true when the world may be
 * written now. Otherwise opens the export gate (which can continue with
 * `req.retry` / `req.proceed` and override with `req.exportAnyway`) and
 * returns false. (The files slice opens the gate itself from its own
 * write path with `{ action, fileName, retry, exportAnyway }`.)
 */
export function passExportGate(get: () => RootState, req: ExportGateProps = {}): boolean {
  const check = checkStateBlockers(get())
  if (check.blockers.length === 0) return true
  get().view.openDialog({ kind: 'exportGate', props: { ...req } })
  return false
}

// ---------------------------------------------------------------------------
// Playtest pre-flight
// ---------------------------------------------------------------------------

export interface PlaytestGuardRequest {
  readonly kind: PreflightKind
  /** Starts the test (called now when nothing blocks, or on "Play anyway"). */
  readonly onPlay: () => void
  /**
   * Whether "Play anyway" can start this test: true when a forced core
   * `buildPlaytest(world, { …, allowBlocked: true })` succeeds (WP10 knows
   * the origin and options). Evaluated only when something blocks. Without
   * it, `playableAnyway` decides by rule.
   */
  readonly canPlayAnyway?: boolean | (() => boolean)
}

/**
 * Blockers ZZT cannot start a test with at all, whatever "Play anyway" says
 * (core buildPlaytest refuses them even with allowBlocked): W-BC-1 (board
 * count) always; W-HDR-2 (start board) only when the whole world plays from
 * its own start board ('board' / 'cursor' tests set the copy's start board).
 * 'with' tests may start either way, so W-HDR-2 alone does not hide the
 * button there (the Play with dialog explains a refusal).
 */
export function playableAnyway(blockers: readonly UiDiagnostic[], kind: PreflightKind): boolean {
  return !blockers.some((d) => d.rule === 'W-BC-1' || (d.rule === 'W-HDR-2' && kind === 'world'))
}

function resolvePlayable(req: PlaytestGuardRequest, blockers: readonly UiDiagnostic[]): boolean {
  const c = req.canPlayAnyway
  if (typeof c === 'boolean') return c
  if (typeof c === 'function') {
    try {
      return c()
    } catch {
      return false
    }
  }
  return playableAnyway(blockers, req.kind)
}

/**
 * For WP1/WP10 (Play button, Ctrl+Enter, Play world, Play from cursor):
 * returns true when the test can start now (no Blocker). Otherwise shows the
 * PreflightSheet under the Play button (or, when no sheet is mounted, a toast
 * with the same choices) and returns false; `onPlay` runs on "Play anyway",
 * which is offered only when ZZT can start the test (`canPlayAnyway`).
 */
export function guardPlaytest(get: () => RootState, req: PlaytestGuardRequest): boolean {
  const check = checkStateBlockers(get())
  if (check.blockers.length === 0) return true
  const canPlayAnyway = resolvePlayable(req, check.blockers)
  preflightStore.getState().open({ kind: req.kind, blockers: check.blockers, onPlay: req.onPlay, canPlayAnyway })
  if (!preflightStore.getState().mounted) {
    const req2 = preflightStore.getState().request
    preflightStore.getState().close()
    const first = check.blockers[0]
    const more = check.blockers.length - 1
    get().view.toast({
      kind: 'warning',
      message: canPlayAnyway
        ? `ZZT may crash during this test: ${first.title}${more > 0 ? ` (+${more} more)` : ''}`
        : `ZZT can't start this test until it's fixed: ${first.title}${more > 0 ? ` (+${more} more)` : ''}`,
      durationMs: null,
      actions: [
        {
          label: 'Fix first',
          run: () => {
            const s = get()
            s.view.openDrawer('problems')
            s.validation.setFilter({ levels: { blocker: true, error: true, warning: true, tidy: true, info: true, style: s.validation.filter.levels.style } })
            s.validation.focusProblem(first.id, { expand: true })
          },
        },
        ...(canPlayAnyway ? [{ label: 'Play anyway', run: () => req2?.onPlay() }] : []),
      ],
    })
  }
  return false
}
