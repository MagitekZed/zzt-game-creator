/**
 * Stable diagnostic IDs (UI-SPEC §14.1), so the Problems list keeps scroll and
 * focus while the author edits and "Ignore" survives unrelated changes.
 *
 * - Lint findings: `o|RULE|p<pid>|lineHash`: the program's identity (Stat.pid
 *   of its code owner, state/identity.ts) and a hash of the bytes of the code
 *   line, so inserting lines above, moving the object, reordering stats or
 *   renumbering boards keeps the ID.
 * - Validator findings about a program (O-*) or a stat (S-*, P-PASS-*,
 *   E-SPEC / E-ID-2 / B-SIZE-2 at a stat) at a stat >= 1:
 *   `v|RULE|severity|p<pid>` / `v|RULE|severity|s<sid>`.
 * - Board findings (B-SIZE-1): `v|RULE|severity|board|-|-,-`.
 * - Other validator findings (tile, world, the player):
 *   `v|RULE|severity|board|stat|x,y` (+ `|shape` when the finding has no
 *   cell, e.g. the four exits of one board; the shape is a hash of the
 *   message with its numbers removed, so a count in it does not change the
 *   ID). The stat is kept only for the player (0): a stat index >= 1 is
 *   never part of a positional ID, since nothing renumbers it (vp0-2).
 * - A stat or program without identity (pure calls on id-less worlds) gets
 *   the positional form: `o|RULE|board|stat|x,y|lineHash`, and the
 *   validator's positional form.
 * - Repeats inside one batch get `#2`, `#3`, … in order.
 *
 * validation/identityKeys.ts documents the rule families and the stored forms.
 */

import type { World } from '../../core/model'
import { programIdAt, statIdAt } from '../identity'
import type { CoreDiagnostic } from '../types'
import { programField, ruleScope, statField } from './identityKeys'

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

/** Base ID of a validator finding (before batch de-duplication); `world` gives stat and program rules their identity form. */
export function coreDiagnosticBaseId(d: CoreDiagnostic, world?: World): string {
  const { board, stat, x, y } = d.location
  const scope = ruleScope(d.rule)
  if (scope === 'board' && board !== undefined) return `v|${d.rule}|${d.severity}|${board}|-|-,-`
  const identified = scope === 'stat' || scope === 'program'
  if (world && identified && board !== undefined && stat !== undefined && stat >= 1) {
    const b = world.boards[board]
    const token = scope === 'stat' ? statIdAt(b, stat) : programIdAt(b, stat)
    if (token !== undefined) return `v|${d.rule}|${d.severity}|${scope === 'stat' ? statField(token) : programField(token)}`
  }
  // Positional: a stat index >= 1 only in the id-less fallback of a stat or program rule.
  const statPart = stat !== undefined && stat >= 1 && !identified ? '-' : part(stat)
  const base = `v|${d.rule}|${d.severity}|${board === undefined ? 'w' : board}|${statPart}|${part(x)},${part(y)}`
  return x === undefined && y === undefined ? `${base}|${hashString(messageShape(d.message))}` : base
}

/**
 * The owner field of a lint ID: `p<pid>`, or the positional fallback
 * `board|stat|x,y` for a program without identity.
 */
export function lintOwnerField(world: World, boardIndex: number, ownerStat: number): string {
  const board = world.boards[boardIndex]
  const pid = programIdAt(board, ownerStat)
  if (pid !== undefined) return programField(pid)
  const s = board?.stats[ownerStat]
  return `${boardIndex}|${ownerStat}|${s ? `${s.x},${s.y}` : '-,-'}`
}

/** Base ID of a lint finding: `owner` is lintOwnerField's. */
export function oopDiagnosticBaseId(rule: string, owner: string, lineText: string): string {
  return `o|${rule}|${owner}|${hashString(lineText)}`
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
