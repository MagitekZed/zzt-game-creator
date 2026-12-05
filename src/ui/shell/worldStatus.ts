/**
 * World chip status (UI-SPEC §2.4 item 3) and world-name editing rules
 * (§12, §15.4), pure. The name rules are core's (ops.setWorldName); this
 * module only filters keystrokes for the field.
 */

import type { RootState } from '../../state/store'

export type ChipStatus = 'saving' | 'notSaved' | 'saved' | 'changed'

export interface WorldChipStatus {
  readonly status: ChipStatus
  readonly text: string
  /** Dot colour token. */
  readonly tone: 'warn' | 'muted' | 'ok' | 'accent'
}

/** "12:04" in the user's locale (24 h when the locale uses it). */
export function clockTime(ts: number): string {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** "12:04:31". */
export function clockTimeSeconds(ts: number): string {
  const d = new Date(ts)
  return `${clockTime(ts)}:${String(d.getSeconds()).padStart(2, '0')}`
}

/**
 * Changes made since the last file write: history entries newer than
 * savedAt. 0 when the document differs but no such entry is known (e.g.
 * restored from an autosave after a reload, which starts a new history).
 */
export function changesSinceSave(s: RootState): number {
  const f = s.files
  if (f.savedRev === s.doc.rev) return 0
  if (f.savedAt === null) return s.history.past.length
  const savedAt = f.savedAt
  return s.history.past.filter((e) => e.updatedAt > savedAt).length
}

/**
 * - autosave write pending for more than 2 s → Saving… (warn)
 * - never written to a file → Not saved to file yet (muted)
 * - no changes since the last write → Saved 12:04 (ok)
 * - otherwise → 3 changes since save (accent)
 */
export function worldChipStatus(s: RootState, pendingForMs: number): WorldChipStatus {
  const a = s.files.autosave.state
  if ((a === 'pending' || a === 'writing') && pendingForMs > 2000) return { status: 'saving', text: 'Saving…', tone: 'warn' }
  if (s.files.savedRev === null) return { status: 'notSaved', text: 'Not saved to file yet', tone: 'muted' }
  if (s.files.savedRev === s.doc.rev) {
    const at = s.files.savedAt
    return { status: 'saved', text: at !== null ? `Saved ${clockTime(at)}` : 'Saved', tone: 'ok' }
  }
  const n = changesSinceSave(s)
  return { status: 'changed', text: n > 0 ? `${n} change${n === 1 ? '' : 's'} since save` : 'Changed since save', tone: 'accent' }
}

/** Characters a world name may contain (ZZT's file prompt: A–Z 0–9 '-'). */
export const WORLD_NAME_CHARS = /^[A-Z0-9-]$/

/**
 * Filter typed text for the world-name field: upper-cases a–z, keeps only
 * A–Z 0–9 '-', caps at 8. `rejected` is true when something was dropped
 * (the field flashes "Letters, digits and – only").
 */
export function filterWorldName(input: string, max = 8): { value: string; rejected: boolean } {
  const up = input.replace(/[a-z]/g, (c) => c.toUpperCase())
  let value = ''
  let rejected = false
  for (const ch of up) {
    if (WORLD_NAME_CHARS.test(ch)) value += ch
    else rejected = true
  }
  if (value.length > max) {
    value = value.slice(0, max)
    rejected = true
  }
  return { value, rejected }
}
