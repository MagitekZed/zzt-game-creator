/**
 * Problems shown in the inspector (UI-SPEC §10.1 problem strip, field
 * captions, Stats flags). The source of truth is the validation feed
 * (validation.byBoard, WP9, C6). Until the feed has results for a board the
 * inspector reads core validateBoard directly (same rules, same text) so
 * problems are never hidden.
 */

import type { Diagnostic } from '../../../core/validate'
import type { FixRef, UiDiagnostic, UiLevel } from '../../../state/types'

export interface ShownProblem {
  /** Stable id (UiDiagnostic.id, or a synthetic one for core results). */
  readonly id: string
  readonly rule: string
  readonly level: UiLevel
  /** One plain sentence. */
  readonly title: string
  readonly explanation: string
  readonly fixes: readonly FixRef[]
  readonly location: { readonly board?: number; readonly stat?: number; readonly x?: number; readonly y?: number }
  /** Where it came from: the WP9 feed or core validateBoard (fixes then go through core applyFix). */
  readonly source: 'feed' | 'core'
  readonly core?: Diagnostic
}

export const LEVEL_RANK: Readonly<Record<UiLevel, number>> = Object.freeze({ blocker: 5, error: 4, warning: 3, tidy: 2, info: 1, style: 0 })

export const LEVEL_LABEL: Readonly<Record<UiLevel, string>> = Object.freeze({
  blocker: 'Blocker',
  error: 'Error',
  warning: 'Warning',
  tidy: 'Tidy-up',
  info: 'Info',
  style: 'Style',
})

/** Core severity → UI level (§14.1). */
export function levelOf(severity: Diagnostic['severity']): UiLevel {
  switch (severity) {
    case 'block':
      return 'blocker'
    case 'autofix':
      return 'tidy'
    case 'warn':
      return 'warning'
    default:
      return 'info'
  }
}

/** Button labels for core fix ids. */
const FIX_LABELS: Readonly<Record<string, string>> = {
  'stat-cycle-default': 'Use default speed',
  'player-cycle': 'Set speed to 1',
  'stat-under-empty': 'Make the floor empty',
  'object-unlock': 'Unlock',
  'bomb-unlit': 'Unlight',
  'stat-remove': 'Remove stat',
  'stat-remove-message-timer': 'Remove stat',
  'stat-add': 'Add default stat',
  'centipede-unlink': 'Unlink',
  'stat-links-clear': 'Unlink',
  'stat-step-zero': 'Clear direction',
  'stat-step-clamp': 'Use steps of 1',
  'stat-datapos-zero': 'Start at the top',
  'duplicator-rate-max': 'Use the fastest valid rate',
  'duplicator-phase-zero': 'Reset phase',
  'ruffian-rest-max': 'Use resting time 9',
  'bear-sensitivity-max': 'Use sensitivity 9',
  'star-lifetime': 'Set lifetime',
  'blink-wall-counter-zero': 'Reset counter',
  'stat-unbind': 'Unbind',
  'tile-erase': 'Erase tile',
  'player-tile': 'Put a Player tile here',
  'board-message-clear': 'Clear message',
  'board-title-truncate': 'Shorten title',
  'board-start-position': 'Use the player position',
}

export function fixLabel(fixId: string): string {
  return FIX_LABELS[fixId] ?? 'Fix'
}

/** Synthetic stable id for a core diagnostic. */
export function coreProblemId(d: Diagnostic): string {
  const l = d.location
  return `${d.rule}|${l.board ?? ''}|${l.stat ?? ''}|${l.x ?? ''},${l.y ?? ''}|${d.fixId ?? ''}|${d.message}`
}

export function fromCore(d: Diagnostic): ShownProblem {
  return {
    id: coreProblemId(d),
    rule: d.rule,
    level: levelOf(d.severity),
    title: d.message,
    explanation: d.explanation,
    fixes: d.fixId ? [{ id: d.fixId, label: fixLabel(d.fixId) }] : [],
    location: d.location,
    source: 'core',
    core: d,
  }
}

export function fromFeed(d: UiDiagnostic): ShownProblem {
  return {
    id: d.id,
    rule: d.rule,
    level: d.level,
    title: d.title || d.message,
    explanation: d.explanation,
    fixes: d.fixes,
    location: d.location,
    source: 'feed',
  }
}

/** Problems about stat `statIndex` (also those placed only by its cell when no stat is named). */
export function problemsForStat(list: readonly ShownProblem[], statIndex: number, x: number, y: number): ShownProblem[] {
  return list.filter((p) => {
    const l = p.location
    if (l.stat !== undefined) return l.stat === statIndex
    return l.x === x && l.y === y
  })
}

/** Problems about a statless cell. */
export function problemsForCell(list: readonly ShownProblem[], x: number, y: number): ShownProblem[] {
  return list.filter((p) => p.location.stat === undefined && p.location.x === x && p.location.y === y)
}

/** Board-level problems (no stat, no cell). */
export function boardLevelProblems(list: readonly ShownProblem[]): ShownProblem[] {
  return list.filter((p) => p.location.stat === undefined && p.location.x === undefined)
}

export function worstLevel(list: readonly ShownProblem[]): UiLevel | null {
  let best: UiLevel | null = null
  for (const p of list) if (best === null || LEVEL_RANK[p.level] > LEVEL_RANK[best]) best = p.level
  return best
}

/** Sort: most severe first, stable. */
export function bySeverity(list: readonly ShownProblem[]): ShownProblem[] {
  return list
    .map((p, i) => ({ p, i }))
    .sort((a, b) => LEVEL_RANK[b.p.level] - LEVEL_RANK[a.p.level] || a.i - b.i)
    .map((x) => x.p)
}

/** Inspector field a stat problem belongs to (for the caption under that field). */
export type ProblemField = 'cycle' | 'step' | 'p1' | 'p2' | 'p3' | 'under' | 'links' | 'dataPos' | 'position' | 'code' | 'bind'

const FIELD_BY_FIX: Readonly<Record<string, ProblemField>> = {
  'duplicator-rate-max': 'p2',
  'duplicator-phase-zero': 'p1',
  'bomb-unlit': 'p1',
  'object-unlock': 'p2',
  'ruffian-rest-max': 'p2',
  'bear-sensitivity-max': 'p1',
  'star-lifetime': 'p2',
  'blink-wall-counter-zero': 'p3',
  'stat-step-zero': 'step',
  'stat-step-clamp': 'step',
  'stat-cycle-default': 'cycle',
  'player-cycle': 'cycle',
  'stat-under-empty': 'under',
  'centipede-unlink': 'links',
  'stat-links-clear': 'links',
  'stat-datapos-zero': 'dataPos',
  'stat-unbind': 'bind',
}

export function fieldOfProblem(p: ShownProblem): ProblemField | null {
  for (const f of p.fixes) {
    const field = FIELD_BY_FIX[f.id]
    if (field) return field
  }
  const r = p.rule
  if (r.startsWith('S-CYC') || r === 'S-PLR-4' || r === 'S-PLR-5') return 'cycle'
  if (r.startsWith('S-STEP')) return 'step'
  if (r.startsWith('S-UNDER') || r === 'E-ID-2') return 'under'
  if (r.startsWith('S-CENT')) return 'links'
  if (r === 'S-CODE-4') return 'dataPos'
  if (r.startsWith('S-POS') || r === 'S-STACK-1') return 'position'
  if (r === 'S-CODE-2' || r === 'S-CODE-5') return 'bind'
  if (r.startsWith('S-CODE') || r.startsWith('O-')) return 'code'
  if (r.startsWith('P-PASS')) return 'p3'
  return null
}
