/**
 * World name / file name rules (UI-SPEC §12, §15.2, §15.4). ZZT reloads a
 * world by its name, so the world name IS the file stem: 1–8 characters of
 * A–Z 0–9 '-'. The authority is core `setWorldName` (ZZT's file prompt);
 * these helpers only shape input and wording around it.
 */

import { setWorldName, WORLD_NAME_MAX } from '../../core/ops'
import { OFFICIAL_WORLD_NAMES } from '../../core/validate'
import { createWorld } from '../../core/create'

export { WORLD_NAME_MAX }

/** 'zip' is an archive to unzip first: it is never opened, only explained (UI-SPEC §15.3, §19). */
export type FileKind = 'zzt' | 'sav' | 'brd' | 'zip'

/** Upper-cases ASCII letters (ZZT's UpCase). */
export function upcase(s: string): string {
  return s.replace(/[a-z]/g, (c) => c.toUpperCase())
}

export interface NameInputResult {
  /** The accepted value (upper-case, only allowed characters, at most 8). */
  readonly value: string
  /**
   * Why something typed was dropped: 'char' (show "Letters, digits and – only"),
   * 'length' (more than 8), or false.
   */
  readonly rejected: false | 'char' | 'length'
}

/**
 * Filters typed text for a world-name field: upper-cases, drops every
 * character ZZT's file prompt would not accept and cuts at 8 characters.
 */
export function filterNameInput(text: string): NameInputResult {
  const up = upcase(text)
  let value = ''
  let rejected: NameInputResult['rejected'] = false
  for (const ch of up) {
    if (!/[A-Z0-9-]/.test(ch)) rejected = 'char'
    else if (value.length >= WORLD_NAME_MAX) rejected = rejected || 'length'
    else value += ch
  }
  return { value, rejected }
}

export interface NameCheck {
  readonly ok: boolean
  /** Plain-language error when not ok. */
  readonly error?: string
  /** e.g. the official-name warning (W-NAME-3). */
  readonly warning?: string
}

/** Validates a world name with core's rules (setWorldName), adding the official-name warning. */
export function checkWorldName(name: string): NameCheck {
  if (name.length === 0) return { ok: false, error: 'Type a name: ZZT finds worlds by file name.' }
  const r = setWorldName(createWorld(), name)
  if (!r.ok) return { ok: false, error: r.errors[0] }
  const up = upcase(name)
  if (OFFICIAL_WORLD_NAMES.includes(up)) {
    return {
      ok: true,
      warning: `${up} is the name of one of ZZT's own worlds: ZZT shows its description in the world list and shares its high scores.`,
    }
  }
  return { ok: true }
}

/** 'castle.zzt' → 'CASTLE' (upper-cased, extension dropped). */
export function stemOf(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, '')
  const dot = base.lastIndexOf('.')
  return upcase(dot > 0 ? base.slice(0, dot) : base)
}

/** File kind by extension (case-insensitive); null for anything else. */
export function fileKind(fileName: string): FileKind | null {
  const m = /\.([a-z0-9]+)$/i.exec(fileName)
  if (!m) return null
  const ext = m[1].toLowerCase()
  return ext === 'zzt' ? 'zzt' : ext === 'sav' ? 'sav' : ext === 'brd' ? 'brd' : ext === 'zip' ? 'zip' : null
}

/** True when a file stem is a name ZZT can load (1–8 of A–Z 0–9 '-'). */
export function isValidStem(stem: string): boolean {
  return checkWorldName(stem).ok
}

/** A world file name for a name: 'CASTLE' → 'CASTLE.ZZT'. */
export function worldFileName(name: string): string {
  return `${upcase(name)}.ZZT`
}

/** A best-effort valid stem from any text (board titles, odd file names): 'My Cave #2' → 'MYCAVE2'. */
export function sanitizeStem(text: string, fallback = 'BOARD'): string {
  const v = filterNameInput(text.replace(/\s+/g, '')).value
  return v.length > 0 ? v : fallback
}

/** "FE FF" for the disclosure on "This doesn't look like a ZZT world" (UI-SPEC §19). */
export function firstBytesHex(bytes: Uint8Array, count = 2): string {
  return Array.from(bytes.subarray(0, count), (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')
}

/** Message shown on the drop veil for the dragged file names (UI-SPEC §15.3). */
export function dropMessage(names: readonly string[] | null, worldOpen: boolean): { readonly text: string; readonly name?: string; readonly ok: boolean } {
  if (!names || names.length === 0) {
    return { text: 'Drop a ZZT world (.zzt), board (.brd) or saved game (.sav)', ok: true }
  }
  const name = names[0]
  const kind = fileKind(name)
  if (kind === 'zzt') return { text: 'Drop to open', name, ok: true }
  if (kind === 'sav') return { text: 'Drop to open a copy of the saved game', name, ok: true }
  if (kind === 'brd') {
    return worldOpen ? { text: 'Drop to add as a new board', name, ok: true } : { text: 'Open a world first to add the board', name, ok: false }
  }
  // Only the name is known during a drag; a misnamed zip is caught by its bytes once dropped (analyzeOpen).
  if (kind === 'zip') return { text: 'A zip archive: unzip it first, then open a .ZZT file from it', name, ok: false }
  return { text: 'Not a ZZT file (.zzt, .brd, .sav)', name, ok: false }
}
