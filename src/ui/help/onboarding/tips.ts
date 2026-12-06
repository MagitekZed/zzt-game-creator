/**
 * TipService (UI-SPEC §18.5): contextual tips, each shown once (tracked in
 * prefs.onboarding.tipsSeen), only while Settings › "Show tips" is on.
 * Triggers: first stat element placed · first passage · first dark board ·
 * first meter ≥ 75% · first code error · first existing .ZZT opened ·
 * first one-way exit. Detection is pure: compare two snapshots.
 */

import { E } from '../../../core/elements'
import type { World } from '../../../core/model'
import type { RootState } from '../../../state/store'
import type { Meters, UiDiagnostic } from '../../../state/types'
import { countElements, exitLinks } from './steps'
import type { TargetId } from './targets'

export type TipId = 'firstStat' | 'firstPassage' | 'firstDark' | 'meter75' | 'codeError' | 'existingFile' | 'oneWayExit'

export interface TipDef {
  readonly id: TipId
  readonly title: string
  readonly body: string
  /** What the card points at. */
  readonly target: TargetId
  /** "Learn more" help topic. */
  readonly topic?: string
}

export const TIPS: Readonly<Record<TipId, TipDef>> = {
  firstStat: {
    id: 'firstStat',
    title: 'That tile is an active tile',
    body: 'Creatures, objects and anything that moves or remembers settings use a stat. A board holds 150 of them plus the player; the STATS meter (in the Limits chip on narrower windows) counts them.',
    target: 'meter:stats',
    topic: 'limits#stats',
  },
  firstPassage: {
    id: 'firstPassage',
    title: 'Passages travel by colour',
    body: 'Choose the destination board in the inspector. The player arrives at the passage of the same colour on that board.',
    target: 'inspector',
    topic: 'element:11',
  },
  firstDark: {
    id: 'firstDark',
    title: 'Dark boards need torches',
    body: 'Players only see near a lit torch here. Make sure they can find torches before they arrive; O then D previews the darkness.',
    target: 'inspector',
    topic: 'element:6',
  },
  meter75: {
    id: 'meter75',
    title: 'A limit is getting close',
    body: 'One of the meters passed 75%. ZZT cannot go over these limits, so the editor stops you at 100%. Hover the meter to see what uses the space.',
    target: 'meters',
    topic: 'limits',
  },
  codeError: {
    id: 'codeError',
    title: 'ZZT would stop here',
    body: 'A program has a line that shows an error in ZZT (ERR: …). It is marked in the code; Problems lists every one.',
    target: 'code',
    topic: 'oop:commands',
  },
  existingFile: {
    id: 'existingFile',
    title: 'Your file stays as it was',
    body: 'This world is saved in preserve mode: every byte you do not change is written back exactly as the file had it.',
    target: 'world-chip',
    topic: 'glossary#preserve',
  },
  oneWayExit: {
    id: 'oneWayExit',
    title: 'Exits are one-way in ZZT',
    body: 'This board leads to a board that does not lead back. Link the other side too, or use Make exits two-way.',
    target: 'exits',
    topic: 'quirks#exits-one-way',
  },
}

export const TIP_ORDER: readonly TipId[] = ['existingFile', 'firstStat', 'firstPassage', 'firstDark', 'oneWayExit', 'codeError', 'meter75']

export interface TipSnapshot {
  readonly worldId: string
  readonly stats: number
  readonly passages: number
  readonly darkBoards: number
  readonly oneWayExits: number
  /** Highest meter value / max (0..). */
  readonly meterRatio: number
  readonly codeErrors: number
  readonly fileName: string | null
  readonly preserve: boolean
}

const PASSAGES: ReadonlySet<number> = new Set([E.PASSAGE])

export function worldCounts(world: World): Pick<TipSnapshot, 'stats' | 'passages' | 'darkBoards' | 'oneWayExits'> {
  let stats = 0
  let darkBoards = 0
  for (const b of world.boards) {
    stats += Math.max(0, b.stats.length - 1)
    if (b.info.isDark !== 0) darkBoards++
  }
  return { stats, passages: countElements(world, PASSAGES), darkBoards, oneWayExits: exitLinks(world).oneWay }
}

export function meterRatio(m: Meters): number {
  const r = (x: { value: number; max: number }): number => (x.max > 0 ? x.value / x.max : 0)
  return Math.max(r(m.bytes), r(m.stats), r(m.boards), r(m.flags))
}

/** Lint errors in the world's programs, without the ones the author ignored in Problems. */
export function codeErrorCount(oop: Readonly<Record<string, readonly UiDiagnostic[]>>, ignored: readonly string[] = []): number {
  let n = 0
  for (const list of Object.values(oop)) for (const d of list) if (d.level === 'error' && !ignored.includes(d.id)) n++
  return n
}

export function tipSnapshot(s: RootState): TipSnapshot {
  return {
    worldId: s.doc.worldId,
    ...worldCounts(s.doc.world),
    meterRatio: meterRatio(s.validation.meters),
    codeErrors: codeErrorCount(s.validation.oop, s.doc.meta.ignoredDiagnostics),
    fileName: s.doc.meta.origin.fileName,
    preserve: s.doc.meta.origin.mode === 'preserve',
  }
}

/** Tips whose trigger fired between two snapshots (seen/disabled filtering is the caller's). */
export function detectTips(prev: TipSnapshot | null, next: TipSnapshot): TipId[] {
  const out: TipId[] = []
  const sameWorld = prev !== null && prev.worldId === next.worldId
  if (prev !== null && !sameWorld && next.fileName !== null && next.preserve) out.push('existingFile')
  if (sameWorld && prev) {
    if (next.stats > prev.stats) out.push('firstStat')
    if (next.passages > prev.passages) out.push('firstPassage')
    if (next.darkBoards > prev.darkBoards) out.push('firstDark')
    if (next.oneWayExits > prev.oneWayExits) out.push('oneWayExit')
  }
  if (next.codeErrors > 0 && (prev === null || prev.codeErrors === 0 || !sameWorld)) out.push('codeError')
  if (next.meterRatio >= 0.75 && (prev === null || prev.meterRatio < 0.75 || !sameWorld)) out.push('meter75')
  return out
}
