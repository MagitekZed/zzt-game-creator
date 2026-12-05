/**
 * Stable diagnostic IDs (UI-SPEC §14.1): rule + board + stat index + x,y +
 * code-line hash, so the Problems list keeps scroll and focus while the
 * author edits and "Ignore" survives unrelated changes.
 *
 * - Validator findings: `v|RULE|severity|board|stat|x,y` (+ `|shape` when the
 *   finding has no cell, e.g. the four exits of one board; the shape is a
 *   hash of the message with its numbers removed, so B-SIZE-1 keeps its ID
 *   while the byte count changes).
 * - Lint findings: `o|RULE|board|stat|x,y|lineHash` where lineHash hashes the
 *   bytes of the code line, so inserting lines above keeps the ID.
 * - Repeats inside one batch get `#2`, `#3`, … in order.
 */

import type { CoreDiagnostic } from '../types'

/** 32-bit FNV-1a of the UTF-16 code units (CP437 ByteStrings are one unit per byte), base 36. */
export function hashString(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** The message with every number replaced, so counts and sizes do not change the ID. */
export function messageShape(message: string): string {
  return message.replace(/\$[0-9A-Fa-f]+|\d[\d,.]*/g, '#')
}

function part(v: number | undefined): string {
  return v === undefined ? '-' : String(v)
}

/** Base ID of a validator finding (before batch de-duplication). */
export function coreDiagnosticBaseId(d: CoreDiagnostic): string {
  const { board, stat, x, y } = d.location
  const base = `v|${d.rule}|${d.severity}|${board === undefined ? 'w' : board}|${part(stat)}|${part(x)},${part(y)}`
  return x === undefined && y === undefined ? `${base}|${hashString(messageShape(d.message))}` : base
}

/** Base ID of a lint finding. */
export function oopDiagnosticBaseId(rule: string, board: number, stat: number, x: number, y: number, lineText: string): string {
  return `o|${rule}|${board}|${stat}|${x},${y}|${hashString(lineText)}`
}

/** Makes IDs unique within one batch: the second `a` becomes `a#2`. */
export function dedupeIds(baseIds: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return baseIds.map((id) => {
    const n = (seen.get(id) ?? 0) + 1
    seen.set(id, n)
    return n === 1 ? id : `${id}#${n}`
  })
}
