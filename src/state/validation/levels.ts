/**
 * UI levels (UI-SPEC §14.1): how core severities and lint severities map to
 * what authors see, in which order, and with which words.
 */

import type { OopSeverity } from '../../core/oop'
import type { CoreDiagnostic, UiLevel } from '../types'

/** Most severe first (Problems sorting, worst-level dots, filter chips). */
export const LEVEL_ORDER: readonly UiLevel[] = Object.freeze(['blocker', 'error', 'warning', 'tidy', 'info', 'style'])

export const LEVEL_RANK: Readonly<Record<UiLevel, number>> = Object.freeze({
  blocker: 0,
  error: 1,
  warning: 2,
  tidy: 3,
  info: 4,
  style: 5,
})

export interface LevelWords {
  /** "Blocker" */
  readonly one: string
  /** "Blockers" (filter chips, counts) */
  readonly many: string
  /** One plain sentence: what this level means for the world. */
  readonly meaning: string
}

export const LEVEL_WORDS: Readonly<Record<UiLevel, LevelWords>> = Object.freeze({
  blocker: { one: 'Blocker', many: 'Blockers', meaning: 'Saving the .ZZT file is blocked: ZZT would crash or fail to load it.' },
  error: { one: 'Error', many: 'Errors', meaning: 'The world saves, but ZZT shows ERR: here or this line can never work.' },
  warning: { one: 'Warning', many: 'Warnings', meaning: 'Legal for ZZT, but almost always a mistake.' },
  tidy: { one: 'Tidy-up', many: 'Tidy-ups', meaning: 'A value with exactly one correct form. Clean exports and playtests fix it automatically.' },
  info: { one: 'Info', many: 'Info', meaning: 'How ZZT will behave here. Nothing to fix.' },
  style: { one: 'Style', many: 'Style', meaning: 'Works as intended; a suggestion for clearer code.' },
})

/** Core validator severity (04 §0.1) → UI level. */
export function levelOfCore(severity: CoreDiagnostic['severity']): UiLevel {
  switch (severity) {
    case 'block':
      return 'blocker'
    case 'autofix':
      return 'tidy'
    case 'warn':
      return 'warning'
    case 'info':
      return 'info'
  }
}

/** Lint severity (03 §16.1) → UI level. */
export function levelOfOop(severity: OopSeverity): UiLevel {
  switch (severity) {
    case 'error':
      return 'error'
    case 'warning':
      return 'warning'
    case 'style':
      return 'style'
  }
}

/**
 * The CoreDiagnostic severity a lint finding carries in the C6 feed (the
 * `level` field holds the real UI level). Errors still export fine (§14.1),
 * so they are never 'block'.
 */
export function coreSeverityOfOop(severity: OopSeverity): CoreDiagnostic['severity'] {
  return severity === 'style' ? 'info' : 'warn'
}

/** The most severe level of a list; null when empty. */
export function worstLevel(levels: Iterable<UiLevel>): UiLevel | null {
  let best: UiLevel | null = null
  for (const l of levels) if (best === null || LEVEL_RANK[l] < LEVEL_RANK[best]) best = l
  return best
}

/** Problems › Ignore is offered for warnings, info and style only (§14.3). */
export function isIgnorableLevel(level: UiLevel): boolean {
  return level === 'warning' || level === 'info' || level === 'style'
}
