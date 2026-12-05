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
  }
}

/**
 * For WP8 (Ctrl+S, Export as, Export clean copy): true when the world may be
 * written now. Otherwise opens the export gate (which can continue with
 * `req.proceed`) and returns false.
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
}

/**
 * For WP1/WP10 (Play button, Ctrl+Enter, Play world, Play from cursor):
 * returns true when the test can start now (no Blocker). Otherwise shows the
 * PreflightSheet under the Play button (or, when no sheet is mounted, a toast
 * with the same choices) and returns false; `onPlay` runs on "Play anyway".
 */
export function guardPlaytest(get: () => RootState, req: PlaytestGuardRequest): boolean {
  const check = checkStateBlockers(get())
  if (check.blockers.length === 0) return true
  preflightStore.getState().open({ kind: req.kind, blockers: check.blockers, onPlay: req.onPlay })
  if (!preflightStore.getState().mounted) {
    const req2 = preflightStore.getState().request
    preflightStore.getState().close()
    const first = check.blockers[0]
    const more = check.blockers.length - 1
    get().view.toast({
      kind: 'warning',
      message: `ZZT may crash during this test: ${first.title}${more > 0 ? ` (+${more} more)` : ''}`,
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
        { label: 'Play anyway', run: () => req2?.onPlay() },
      ],
    })
  }
  return false
}
