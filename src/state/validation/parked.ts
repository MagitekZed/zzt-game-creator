/**
 * Ignores whose stat or program is not in the world (UI-SPEC §14.3, fc1-3):
 * identity entries of doc.meta.ignoredDiagnostics (`o|RULE|p<pid>|hash`,
 * `v|RULE|sev|s<sid>` / `p<pid>`) and doc.meta.suppressions
 * (`oop:p<pid>:RULE:hash`) that name a stat or program that was erased, cut,
 * cleared or replaced. Nothing is stored for this: an entry is "parked"
 * exactly while its identity is absent (identityKeys.isParkedEntry), and it
 * attaches again when undo, redo, a paste of the Cut or a version restore
 * brings that same stat or program back; never to another one.
 *
 * Problems › Ignored lists them as rows of their own ("no longer in the
 * world"), so an ignore is never kept out of sight: Unignore forgets one
 * (validation.unignore), "Forget all" every one (validation.forgetParked).
 * A Problems ID makes one row for all its `#n` siblings. A program's rows
 * name the line each entry is about, in the program as history last had it,
 * and an "Ignore on this line" key says so, so two entries of one program can
 * be told apart (br-6). Entries of stats a
 * float is carrying (a Move, or the paste of a Cut, before it is placed) are
 * not listed: they come back when it is placed. Pure.
 */

import type { World } from '../../core/model'
import { OOP_RULES } from '../../core/oop/rules'
import type { CoreDiagnostic, UiDiagnostic } from '../types'
import type { LastSeen } from '../identity'
import { coreSeverityOfOop, levelOfCore, levelOfOop } from './levels'
import { entryIdentity, identityPresent } from './identityKeys'
import { codeSuppressions, entryBaseId, ignoredLintSuppressions } from './suppressions'

/** Why a parked ignore has no finding to hide (the row's message). */
export const PARKED_IGNORE_NOTE =
  'What it was about is no longer in the world (erased, cut, cleared or replaced). The ignore comes back with it (Undo or Redo, or Paste of what you cut); Unignore forgets it.'

const CORE_SEVERITIES = new Set<CoreDiagnostic['severity']>(['block', 'autofix', 'warn', 'info'])

export interface ParkedOptions {
  /** Where this session's history last had an identity, in the live board numbering (state/identity.lastSeen). */
  readonly lastSeen?: (field: string) => LastSeen | null
  /** Identity fields (`s…`, `p…`) carried by the open float: not listed. */
  readonly floating?: ReadonlySet<string>
}

/** The identity entries of `ignored` and `suppressions` whose stat or program is not in `world` (and not floating). */
export function parkedEntries(world: World, ignored: readonly string[], suppressions: readonly string[], floating?: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const k of [...ignored, ...suppressions]) {
    const f = entryIdentity(k)
    if (f !== null && !floating?.has(f) && !identityPresent(world, f)) out.push(k)
  }
  return out
}

/** The 1-based line of a program entry (`o|…` Problems ID, `oop:…` line key) in the program's last-seen bytes, or undefined. */
function entryLine(entry: string, field: string, code: string | undefined): number | undefined {
  if (code === undefined) return undefined
  const lines = entry.startsWith('oop:') ? codeSuppressions(code, [entry], field) : ignoredLintSuppressions(code, [entry], field)
  let first: number | undefined
  for (const l of lines) if (l.line !== undefined && (first === undefined || l.line < first)) first = l.line
  return first === undefined ? undefined : first + 1
}

function row(id: string, entry: string, field: string, rule: string, base: Pick<UiDiagnostic, 'severity' | 'level' | 'explanation'>, title: string, o: ParkedOptions): UiDiagnostic {
  const seen = o.lastSeen?.(field) ?? null
  const line = entry.startsWith('o|') || entry.startsWith('oop:') ? entryLine(entry, field, seen?.code) : undefined
  return {
    id,
    rule,
    ...base,
    title: `${title} (no longer in the world)`,
    message: PARKED_IGNORE_NOTE,
    // A board deleted since, or one whose live number is unknown (a version restore since), has no location:
    // nothing to Locate; its old number may name another board now (c1-3, c2-1).
    location: seen && typeof seen.board === 'number' ? { board: seen.board, x: seen.x, y: seen.y } : {},
    fixes: [],
    parked: true,
    // "Last on a deleted board" only when a board operation deleted it, never across a restore (which may have brought it back).
    ...(seen && seen.board === 'deleted' ? { parkedDeletedBoard: seen.boardTitle } : {}),
    ...(seen && field.startsWith('p') && seen.label !== 'Object' ? { parkedName: seen.label } : {}),
    ...(line !== undefined ? { parkedLine: line } : {}),
    ...(entry.startsWith('oop:') ? { parkedLineIgnore: true as const } : {}),
  }
}

/**
 * The parked entries as rows for Problems › Ignored. A row's ID is the entry
 * itself (a Problems ID without its `#n`), so validation.unignore(id) removes
 * exactly what it lists.
 */
export function parkedIgnoreDiagnostics(world: World, ignored: readonly string[], suppressions: readonly string[], o: ParkedOptions = {}): UiDiagnostic[] {
  const parked = parkedEntries(world, ignored, suppressions, o.floating)
  if (parked.length === 0) return []
  const out: UiDiagnostic[] = []
  const seen = new Set<string>()
  for (const k of parked) {
    const field = entryIdentity(k) as string
    const id = entryBaseId(k)
    if (seen.has(id)) continue
    seen.add(id)
    if (k.startsWith('o|') || k.startsWith('oop:')) {
      const rule = k.startsWith('o|') ? (k.split('|')[1] ?? '') : (k.split(':')[2] ?? '')
      const r = OOP_RULES.get(rule)
      const severity = r?.severity ?? 'warning'
      out.push(row(id, k, field, rule, { severity: coreSeverityOfOop(severity), level: levelOfOop(severity), explanation: r?.explanation ?? PARKED_IGNORE_NOTE }, r?.title ?? rule, o))
      continue
    }
    const parts = k.split('|')
    const rule = parts[1] ?? ''
    const sev = parts[2] as CoreDiagnostic['severity']
    const severity = CORE_SEVERITIES.has(sev) ? sev : 'warn'
    out.push(row(id, k, field, rule, { severity, level: levelOfCore(severity), explanation: PARKED_IGNORE_NOTE }, `Ignored ${rule} finding`, o))
  }
  return out
}
