/**
 * Validator options derived from the editor state: the file stem (W-NAME),
 * the memory target (W-MEM-1, Settings › Validation › Memory target profile)
 * and the meter thresholds (B-SIZE-2, S-CNT-4).
 *
 * The analyser always validates with `expert: false`: Expert mode never turns
 * a Blocker into a warning in the lists. Which blockers an expert may export
 * anyway is decided only at the export gate (see gate.ts).
 */

import { MEMORY_PROFILES } from '../../core/validate'
import type { ValidateOptions } from '../../core/validate'
import type { RootState } from '../store'
import type { PrefsState } from '../slices/prefs'

const PROFILE_IDS: Readonly<Record<PrefsState['memoryProfile'], string>> = {
  dos622: 'msdos',
  himem: 'msdos-emm',
  dosbox: 'dosbox',
  zeta: 'zeta',
}

/** Free heap bytes of the Settings memory profile. */
export function memoryFreeBytesFor(profile: PrefsState['memoryProfile']): number | undefined {
  return MEMORY_PROFILES.find((p) => p.id === PROFILE_IDS[profile])?.freeBytes
}

/** 'CASTLE.ZZT' → 'CASTLE'; null/empty → undefined. */
export function fileStemOf(fileName: string | null | undefined): string | undefined {
  if (!fileName) return undefined
  const base = fileName.replace(/^.*[\\/]/, '')
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(0, dot) : base
}

export function validateOptionsFor(s: RootState): ValidateOptions {
  const t = s.prefs.meterThresholds
  const stem = fileStemOf(s.doc.meta.origin.fileName)
  const mem = memoryFreeBytesFor(s.prefs.memoryProfile)
  return {
    ...(stem !== undefined ? { fileStem: stem } : {}),
    ...(mem !== undefined ? { memoryFreeBytes: mem } : {}),
    boardSizeWarnBytes: t.bytes,
    statCountWarn: t.stats,
    expert: false,
  }
}

/** A cheap key: results computed with equal keys are interchangeable. */
export function optionsKey(o: ValidateOptions): string {
  return `${o.fileStem ?? ''}|${o.memoryFreeBytes ?? ''}|${o.boardSizeWarnBytes ?? ''}|${o.statCountWarn ?? ''}|${o.expert ? 1 : 0}`
}
