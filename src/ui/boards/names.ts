/**
 * Names and labels for boards, worlds, flags and .BRD files (UI-SPEC §12,
 * §13.1, §13.2). Pure helpers: display text, "Untitled N", the .BRD file
 * stem, and keystroke filters for the world-name and flag fields. The rules
 * themselves (what ZZT accepts) are core's: ops.setWorldName / ops.setFlags
 * validate on save; these filters only stop impossible characters early.
 */

import { BOARD_TITLE_CAPACITY, FLAG_CAPACITY } from '../../core/model'
import type { Board, ByteString, World } from '../../core/model'
import { bstrToUnicode, unicodeToBstr } from '../../core/cp437'
import { WORLD_NAME_MAX } from '../../core/ops'

/** The board title as Unicode text ('' when empty). */
export function boardTitleText(board: Board | undefined): string {
  return board ? bstrToUnicode(board.title) : ''
}

/** A label for lists and menus: the title, or a plain fallback for untitled boards. */
export function boardLabel(board: Board | undefined, index: number): string {
  const t = boardTitleText(board).trim()
  if (t !== '') return t
  return index === 0 ? 'Title screen' : 'Untitled'
}

/** "3 · Dungeon entrance". */
export function boardNumberLabel(world: World, index: number): string {
  return `${index} · ${boardLabel(world.boards[index], index)}`
}

/** Unicode text → board title bytes (CP437, unmappable characters become '?', at most 50 bytes). */
export function titleToBstr(text: string): ByteString {
  return unicodeToBstr(text).value.slice(0, BOARD_TITLE_CAPACITY)
}

/** "Untitled N" with the smallest N not already used by a board title. */
export function nextUntitledTitle(world: World): string {
  const used = new Set<number>()
  for (const b of world.boards) {
    const m = /^Untitled (\d+)$/.exec(bstrToUnicode(b.title).trim())
    if (m) used.add(Number(m[1]))
  }
  let n = 1
  while (used.has(n)) n++
  return `Untitled ${n}`
}

/**
 * The .BRD file stem for a board (UI-SPEC §13.2 "title sanitised to 8
 * [A-Z0-9-]"): upper-cased letters and digits, spaces and separators become
 * '-', everything else is dropped; empty → BOARD<n>.
 */
export function brdStem(title: string, index: number): string {
  const upper = title.toUpperCase().replace(/[\s_./\\]+/g, '-')
  const kept = upper.replace(/[^A-Z0-9-]/g, '').replace(/-+/g, '-').replace(/^-+|-+$/g, '')
  const stem = kept.slice(0, 8).replace(/-+$/g, '')
  return stem !== '' ? stem : `BOARD${index}`.slice(0, 8)
}

export interface FilterResult {
  /** The accepted text. */
  readonly value: string
  /** Characters were dropped (flash the field's caption). */
  readonly rejected: boolean
}

/**
 * World-name keystroke filter (§12): forced upper case, only A–Z 0–9 '-'
 * (what ZZT's file prompt accepts, core setWorldName), at most 8 characters.
 */
export function filterWorldName(raw: string): FilterResult {
  const upper = raw.toUpperCase()
  const kept = upper.replace(/[^A-Z0-9-]/g, '')
  const value = kept.slice(0, WORLD_NAME_MAX)
  return { value, rejected: value !== upper }
}

/** .BRD stem keystroke filter: the same characters as a world name. */
export const filterBrdStem = filterWorldName

/**
 * Flag keystroke filter (§12, O-FLAG-2): upper-cased, only A–Z 0–9 '_' ':',
 * at most 20 characters, and no leading digit (ZZT-OOP could never name it).
 */
export function filterFlag(raw: string): FilterResult & { readonly reason?: 'chars' | 'digit' | 'length' } {
  const upper = raw.toUpperCase()
  let value = upper.replace(/[^A-Z0-9_:]/g, '')
  let reason: 'chars' | 'digit' | 'length' | undefined = value !== upper ? 'chars' : undefined
  if (/^[0-9]/.test(value)) {
    value = value.replace(/^[0-9]+/, '')
    reason = 'digit'
  }
  if (value.length > FLAG_CAPACITY) {
    value = value.slice(0, FLAG_CAPACITY)
    reason ??= 'length'
  }
  return { value, rejected: reason !== undefined, reason }
}

/** "14.3 KB" / "812 B" for board sizes. */
export function formatBytes(n: number): string {
  if (n < 1000) return `${n} B`
  return `${(n / 1000).toFixed(1)} KB`
}
