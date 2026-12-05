/**
 * Limit meters (UI-SPEC §14.2), pure: display strings, levels, the board
 * size breakdown and a core-computed fallback used until the validator
 * (WP9) has posted its first results.
 */

import type { Board, World } from '../../core/model'
import { MAX_BOARD_BYTES, MAX_STAT, MAX_BOARDS, MAX_FLAG } from '../../core/model'
import { canonicalRunCount } from '../../core/format'
import { boardBudget, worldBudget } from '../../core/validate'
import { bstrToUnicode } from '../../core/cp437'
import { programName } from '../../core/oop'
import { meter } from '../../state/slices/validation'
import type { Meter, Meters } from '../../state/types'
import type { MeterThresholds } from '../../state/slices/prefs'
import type { MeterLevel } from '../primitives'

export type MeterKey = 'bytes' | 'stats' | 'boards' | 'flags'

export const METER_KEYS: readonly MeterKey[] = ['bytes', 'stats', 'boards', 'flags']

export const METER_LABELS: Readonly<Record<MeterKey, string>> = { bytes: 'Bytes', stats: 'Stats', boards: 'Boards', flags: 'Flags' }

/** Plain-language popover copy (§14.2). */
export const METER_COPY: Readonly<Record<MeterKey | 'world', string>> = {
  bytes: 'ZZT keeps each board in a 20,000-byte buffer. Object code uses most of it. Over the limit ZZT corrupts memory, so saving is blocked.',
  stats: 'Things that move, shoot or have settings each use a slot. Keep about 10 free: bullets and messages need slots during play.',
  boards: 'Including the title screen.',
  flags: "Flags are the world's yes/no memory. ZZT holds 10 at once.",
  world: 'Worlds under ~300 KB run on almost any DOS setup.',
}

function kilo(n: number): string {
  if (n < 1000) return String(n)
  const k = n / 1000
  return `${k >= 100 ? Math.round(k) : Math.round(k * 10) / 10}k`
}

/** "14.9k / 20k", "37 / 150", "14 / 101", "7 / 10". */
export function meterDisplay(key: MeterKey, m: Meter): string {
  if (key === 'bytes') return `${kilo(m.value)} / ${kilo(m.max)}`
  return `${m.value} / ${m.max}`
}

/** Screen-reader text: "14,900 of 20,000 bytes". */
export function meterValueText(key: MeterKey, m: Meter): string {
  const unit = key === 'bytes' ? 'bytes' : key === 'stats' ? 'stats (plus the player)' : key
  return `${m.value.toLocaleString('en-US')} of ${m.max.toLocaleString('en-US')} ${unit}`
}

/**
 * Bar colour level: bytes block only over the limit (20,000 is still
 * allowed); stats and boards are full at the limit (tools refuse more);
 * flags only warn (an 11th flag replaces the 10th, O-FLAG-1).
 */
export function meterUiLevel(key: MeterKey, m: Meter): MeterLevel {
  switch (m.level) {
    case 'over':
      return key === 'flags' ? 'warn' : 'block'
    case 'full':
      return key === 'bytes' || key === 'flags' ? 'warn' : 'block'
    case 'warn':
      return 'warn'
    default:
      return 'normal'
  }
}

const LEVEL_RANK: Readonly<Record<MeterLevel, number>> = { normal: 0, warn: 1, block: 2 }

/** The worst level across the meters (the collapsed "Limits" chip). */
export function worstLevel(meters: Meters): MeterLevel {
  let worst: MeterLevel = 'normal'
  for (const k of METER_KEYS) {
    const l = meterUiLevel(k, meters[k])
    if (LEVEL_RANK[l] > LEVEL_RANK[worst]) worst = l
  }
  return worst
}

/** Meters computed with core (current board + world header) — used before the validator reports. */
export function fallbackMeters(world: World, boardIndex: number, t: MeterThresholds): Meters {
  const board = world.boards[boardIndex] ?? world.boards[0]
  const b = boardBudget(board)
  const w = worldBudget(world)
  return {
    bytes: meter(b.bytes, MAX_BOARD_BYTES, t.bytes),
    stats: meter(Math.max(0, board.stats.length - 1), MAX_STAT, t.stats),
    boards: meter(world.boards.length, MAX_BOARDS, t.boards),
    flags: meter(w.flags, MAX_FLAG, t.flags),
    worldBytes: w.fileBytes,
  }
}

export interface ByteBreakdown {
  readonly base: number
  readonly runs: number
  readonly runBytes: number
  readonly stats: number
  readonly statBytes: number
  readonly code: number
  readonly total: number
}

/** Board size breakdown (§14.2): 139 base + 3 × runs + 33 × stats + owned code (04 §4.2). */
export function boardBreakdown(board: Board): ByteBreakdown {
  const runs = canonicalRunCount(board.elements, board.colors)
  const stats = board.stats.length
  let code = 0
  for (const s of board.stats) if (s.bindIndex <= 0) code += s.code.length
  const base = 139
  return { base, runs, runBytes: runs * 3, stats, statBytes: stats * 33, code, total: base + runs * 3 + stats * 33 + code }
}

export interface CodeHeavyObject {
  readonly statIndex: number
  readonly x: number
  readonly y: number
  readonly name: string
  readonly bytes: number
}

/** The top objects/scrolls by owned code size (§14.2 "top 5 objects by code size"). */
export function topCodeObjects(board: Board, n = 5): CodeHeavyObject[] {
  const out: CodeHeavyObject[] = []
  board.stats.forEach((s, i) => {
    if (i === 0 || s.bindIndex > 0 || s.code.length === 0) return
    const nm = programName(s.code)
    out.push({ statIndex: i, x: s.x, y: s.y, name: nm ? `@${nm.toLowerCase()}` : `Stat ${i}`, bytes: s.code.length })
  })
  return out.sort((a, b) => b.bytes - a.bytes).slice(0, n)
}

export function formatBytes(n: number): string {
  if (n >= 10_000) return `${Math.round(n / 1000)} KB`
  return `${n.toLocaleString('en-US')} B`
}

/** Board title for links ("3 · Cave"). */
export function boardLabel(world: World, i: number): string {
  const b = world.boards[i]
  const t = b ? bstrToUnicode(b.title) : ''
  return `${i} · ${t || (i === 0 ? 'Title screen' : 'Untitled')}`
}
