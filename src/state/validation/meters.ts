/**
 * Limit meters (UI-SPEC §14.2) from core budgets, and the Board-bytes
 * breakdown the MeterPopover and the B-SIZE rows show
 * ("139 base · 3 runs × … · 33 stats × 33 = 1,089 · code 10,238").
 */

import type { Board, World } from '../../core/model'
import { MAX_BOARD_BYTES, MAX_BOARDS, MAX_FLAG, MAX_STAT, STAT_SIZE } from '../../core/model'
import { canonicalRunCount } from '../../core/format'
import { boardBudget } from '../../core/validate'
import { getElement } from '../../core/elements'
import type { Meter, Meters } from '../types'
import type { MeterThresholds } from '../slices/prefs'

export function meter(value: number, max: number, warnAt: number): Meter {
  const level: Meter['level'] = value > max ? 'over' : value === max ? 'full' : value >= warnAt ? 'warn' : 'ok'
  return { value, max, warnAt, level }
}

export const DEFAULT_THRESHOLDS: MeterThresholds = Object.freeze({ bytes: 19000, stats: 140, boards: 96, flags: 9 })

export const EMPTY_METERS: Meters = Object.freeze({
  bytes: meter(0, MAX_BOARD_BYTES, DEFAULT_THRESHOLDS.bytes),
  stats: meter(0, MAX_STAT, DEFAULT_THRESHOLDS.stats),
  boards: meter(1, MAX_BOARDS, DEFAULT_THRESHOLDS.boards),
  flags: meter(0, MAX_FLAG, DEFAULT_THRESHOLDS.flags),
  worldBytes: 0,
})

/** Bytes of one board as ZZT's next BoardClose writes it (bind-aware). */
export function boardBytes(board: Board): number {
  return boardBudget(board).bytes
}

/** The four StatusBar meters for the current board plus the world size. */
export function computeMeters(world: World, boardIndex: number, t: MeterThresholds, flags: number, worldBytes: number): Meters {
  const board = world.boards[boardIndex] ?? world.boards[0]
  return {
    bytes: meter(board ? boardBytes(board) : 0, MAX_BOARD_BYTES, t.bytes),
    stats: meter(board ? Math.max(0, board.stats.length - 1) : 0, MAX_STAT, t.stats),
    boards: meter(world.boards.length, MAX_BOARDS, t.boards),
    flags: meter(flags, MAX_FLAG, t.flags),
    worldBytes,
  }
}

export function sameMeter(a: Meter, b: Meter): boolean {
  return a.value === b.value && a.max === b.max && a.warnAt === b.warnAt && a.level === b.level
}

export function sameMeters(a: Meters, b: Meters): boolean {
  return sameMeter(a.bytes, b.bytes) && sameMeter(a.stats, b.stats) && sameMeter(a.boards, b.boards) && sameMeter(a.flags, b.flags) && a.worldBytes === b.worldBytes
}

/** One program's share of a board (MeterPopover "top 5 objects by code size"). */
export interface ProgramSize {
  readonly statIndex: number
  readonly x: number
  readonly y: number
  readonly element: string
  readonly bytes: number
}

export interface BoardBytesBreakdown {
  /** Title 51 + board info 86 + stat count 2. */
  readonly base: number
  readonly runs: number
  /** 3 bytes per run. */
  readonly runBytes: number
  readonly stats: number
  /** 33 bytes per stat (player included). */
  readonly statBytes: number
  /** Owned program bytes (bound copies cost nothing). */
  readonly codeBytes: number
  readonly total: number
  readonly max: number
  readonly topPrograms: readonly ProgramSize[]
}

const BOARD_BASE_BYTES = 51 + 86 + 2

export function boardBytesBreakdown(board: Board): BoardBytesBreakdown {
  const total = boardBytes(board)
  const runs = canonicalRunCount(board.elements, board.colors)
  const runBytes = runs * 3
  const statBytes = board.stats.length * STAT_SIZE
  const owned: ProgramSize[] = []
  board.stats.forEach((s, i) => {
    if (s.bindIndex > 0 || s.code.length === 0) return
    const ti = (s.y - 1) * 60 + (s.x - 1)
    const el = ti >= 0 && ti < 1500 ? board.elements[ti] : 0
    owned.push({ statIndex: i, x: s.x, y: s.y, element: getElement(el).displayName, bytes: s.code.length })
  })
  owned.sort((a, b) => b.bytes - a.bytes || a.statIndex - b.statIndex)
  return {
    base: BOARD_BASE_BYTES,
    runs,
    runBytes,
    stats: board.stats.length,
    statBytes,
    // The writer is the source of truth; whatever is not base, runs or stats is code.
    codeBytes: Math.max(0, total - BOARD_BASE_BYTES - runBytes - statBytes),
    total,
    max: MAX_BOARD_BYTES,
    topPrograms: owned.slice(0, 5),
  }
}

function fmt(n: number): string {
  return n.toLocaleString('en-US')
}

/** "139 base · 212 runs × 3 = 636 · 33 stats × 33 = 1,089 · code 10,238" */
export function formatBreakdown(b: BoardBytesBreakdown): string {
  return `${fmt(b.base)} base · ${fmt(b.runs)} runs × 3 = ${fmt(b.runBytes)} · ${fmt(b.stats)} stats × 33 = ${fmt(b.statBytes)} · code ${fmt(b.codeBytes)}`
}
