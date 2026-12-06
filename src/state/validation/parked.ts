/**
 * Ignores whose program is no longer on its board (fc1-3): Problems IDs and
 * "Ignore on this line" keys that statRemap parked when their object was
 * erased, cut or lifted (`o|RULE|board|@x,y~hash[~stat]|…`,
 * `oop:board:@x,y~hash[~stat]:rule:lineHash`). They come back when the
 * program does (Undo, Paste, also on another board), and until then
 * Problems › Ignored lists them as rows of their own, so an ignore is never
 * kept out of sight: Unignore forgets it (validation.unignore). A parked
 * Problems ID makes one row for all its `#n` siblings. Pure.
 */

import { OOP_RULES } from '../../core/oop/rules'
import type { UiDiagnostic } from '../types'
import { coreSeverityOfOop, levelOfOop } from './levels'
import { parkedField } from './statRemap'
import { lintBaseId } from './suppressions'

/** Why a parked ignore has no finding to hide (the row's message). */
export const PARKED_IGNORE_NOTE =
  "Its program is no longer on this board (erased, cut or moved away). The ignore comes back with the program (Undo, or Paste of it); Unignore forgets it."

function parkedRow(id: string, rule: string, board: number, x: number, y: number): UiDiagnostic {
  const r = OOP_RULES.get(rule)
  const severity = r?.severity ?? 'warning'
  return {
    id,
    rule,
    severity: coreSeverityOfOop(severity),
    level: levelOfOop(severity),
    title: `${r?.title ?? rule} (program no longer on the board)`,
    message: PARKED_IGNORE_NOTE,
    explanation: r?.explanation ?? PARKED_IGNORE_NOTE,
    location: { board, x, y },
    fixes: [],
  }
}

/**
 * The parked entries of `ignored` (doc.meta.ignoredDiagnostics) and
 * `suppressions` (doc.meta.suppressions) as rows for Problems › Ignored. A
 * row's ID is the parked entry itself (a Problems ID without its `#n`), so
 * validation.unignore(id) removes exactly what it lists.
 */
export function parkedIgnoreDiagnostics(ignored: readonly string[], suppressions: readonly string[]): UiDiagnostic[] {
  const out: UiDiagnostic[] = []
  const seen = new Set<string>()
  for (const id of ignored) {
    if (!id.startsWith('o|')) continue
    const parts = id.split('|')
    const at = parkedField(parts[3])
    const board = Number(parts[2])
    const base = lintBaseId(id) ?? id
    if (!at || !parts[1] || !Number.isInteger(board) || seen.has(base)) continue
    seen.add(base)
    out.push(parkedRow(base, parts[1], board, at.x, at.y))
  }
  for (const key of suppressions) {
    if (!key.startsWith('oop:')) continue
    const parts = key.split(':')
    const at = parkedField(parts[2])
    const board = Number(parts[1])
    if (!at || !parts[3] || !Number.isInteger(board) || seen.has(key)) continue
    seen.add(key)
    out.push(parkedRow(key, parts[3], board, at.x, at.y))
  }
  return out
}
