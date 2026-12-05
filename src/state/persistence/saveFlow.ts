/**
 * Producing the bytes of a .ZZT write (UI-SPEC §14.5, §15.4) with core
 * routines only: clean mode applies `autoFixAll` (tidy-ups) to the copy that
 * is written; the export gate is core `canSave` (BLOCK rules); serialization
 * is `serializeWorld` in the chosen mode. The document itself is never
 * changed by saving.
 */

import type { World } from '../../core/model'
import { FormatError, serializeWorld } from '../../core/format'
import type { SaveMode } from '../../core/format'
import { autoFixAll, canSave, validateWorld } from '../../core/validate'
import type { Diagnostic } from '../../core/validate'
import { unicodeToBstr } from '../../core/cp437'
import { boardsRewritten } from './openWorld'

export interface SaveRequest {
  readonly mode: SaveMode
  /** Stem of the file being written (ZZT loads worlds by name; W-NAME). */
  readonly stem: string
  /**
   * Expert "Export anyway" (§14.5): only expert-overridable blockers are
   * waived (core `expert` option); every other blocker still refuses.
   */
  readonly force?: boolean
  /** Write the stem into the copy's world name (exports under another name). */
  readonly renameCopy?: boolean
}

export type PreparedSave =
  | {
      readonly ok: true
      readonly bytes: Uint8Array
      readonly mode: SaveMode
      /** Tidy-ups applied to the written copy (clean mode). */
      readonly tidied: readonly Diagnostic[]
      /** Preserve mode: boards whose bytes differ from the original file. */
      readonly rewritten: number | null
    }
  | { readonly ok: false; readonly reason: 'blocked'; readonly blocking: readonly Diagnostic[] }
  | { readonly ok: false; readonly reason: 'unwritable'; readonly message: string }

export function prepareSave(world: World, req: SaveRequest): PreparedSave {
  const vopts = { fileStem: req.stem }
  let out = world
  if (req.renameCopy) {
    const name = unicodeToBstr(req.stem.toUpperCase()).value
    if (name !== out.info.name) out = { ...out, info: { ...out.info, name } }
  }
  let tidied: Diagnostic[] = []
  if (req.mode === 'clean') {
    tidied = validateWorld(out, vopts).filter((d) => d.severity === 'autofix')
    out = autoFixAll(out, vopts)
  }
  const gate = canSave(out, { ...vopts, expert: req.force === true })
  if (!gate.ok) return { ok: false, reason: 'blocked', blocking: gate.blocking }
  let bytes: Uint8Array
  try {
    bytes = serializeWorld(out, { mode: req.mode })
  } catch (e) {
    if (e instanceof FormatError) return { ok: false, reason: 'unwritable', message: e.message }
    throw e
  }
  return { ok: true, bytes, mode: req.mode, tidied, rewritten: req.mode === 'preserve' ? boardsRewritten(out) : null }
}

/** The export-gate check alone (the blockers that stop a write), as the gate dialog shows them. */
export function saveBlockers(world: World, mode: SaveMode, stem: string): readonly Diagnostic[] {
  const vopts = { fileStem: stem }
  const out = mode === 'clean' ? autoFixAll(world, vopts) : world
  return canSave(out, vopts).blocking
}

/** '84 KB' / '912 bytes' for toasts. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes.toLocaleString('en-US')} bytes`
  return `${Math.round(bytes / 1024).toLocaleString('en-US')} KB`
}
