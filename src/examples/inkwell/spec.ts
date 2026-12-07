/**
 * The Inkwell board table (spec common.md §5) and world header (§3) as data.
 *
 * kit.ts reads it to apply every board's settings (title, exits, dark,
 * time limit, re-enter, MaxShots, stat 0 park position) and to colour and
 * aim each passage, so board files never restate these values.
 * inkwell.test.ts checks the built world against it.
 *
 * Owner: the kit agent. Builders: report a needed change, do not edit.
 */

/** A passage: position, full colour byte (white on a colour) and destination board (P3). */
export interface PassageSpec {
  readonly x: number
  readonly y: number
  readonly color: number
  readonly to: number
}

export interface BoardSpec {
  readonly index: number
  /** Stored board title (never shown in play). */
  readonly title: string
  /** Neighbour boards in BoardInfo order N, S, W, E; 0 = no exit. */
  readonly exits: readonly [n: number, s: number, w: number, e: number]
  readonly passages: readonly PassageSpec[]
  readonly dark: boolean
  /** BoardInfo.TimeLimitSec; 0 = no limit. */
  readonly timeLimitSec: number
  readonly reenter: boolean
  readonly maxShots: number
  /** Where stat 0 (the player; the Monitor on board 0) is stored; also StartPlayerX/Y. */
  readonly park: { readonly x: number; readonly y: number }
}

const p = (x: number, y: number, color: number, to: number): PassageSpec => ({ x, y, color, to })

/** Spec §5, one entry per board, index = board number. */
export const BOARD_SPECS: readonly BoardSpec[] = [
  { index: 0, title: 'INKWELL - Title', exits: [0, 0, 0, 0], passages: [], dark: false, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 59, y: 24 } },
  { index: 1, title: "Odile's Study", exits: [0, 0, 0, 0], passages: [p(50, 8, 0x1f, 2)], dark: false, timeLimitSec: 0, reenter: false, maxShots: 0, park: { x: 30, y: 20 } },
  {
    index: 2,
    title: 'The Margin of the Map',
    exits: [0, 0, 0, 0],
    passages: [p(4, 13, 0x1f, 1), p(57, 13, 0x2f, 3)],
    dark: false,
    timeLimitSec: 0,
    reenter: false,
    maxShots: 255,
    park: { x: 6, y: 13 },
  },
  {
    index: 3,
    title: 'Rosehaven, Town of the Compass',
    exits: [4, 8, 10, 6],
    passages: [p(4, 23, 0x2f, 2), p(27, 3, 0x7f, 4), p(57, 16, 0x6f, 6), p(27, 23, 0x3f, 8), p(44, 19, 0x5f, 11)],
    dark: false,
    timeLimitSec: 0,
    reenter: false,
    maxShots: 255,
    park: { x: 30, y: 24 },
  },
  { index: 4, title: 'The Frosted Reach - the Ice Lock', exits: [5, 3, 0, 0], passages: [p(36, 22, 0x7f, 3)], dark: false, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 30, y: 24 } },
  { index: 5, title: 'The Lodestone Mine', exits: [0, 4, 0, 0], passages: [p(57, 5, 0x7f, 3)], dark: true, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 30, y: 24 } },
  { index: 6, title: 'The Printing Works of Eastmoor', exits: [0, 0, 3, 7], passages: [p(4, 4, 0x6f, 3)], dark: false, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 2, y: 13 } },
  { index: 7, title: 'The Lamp of Eastmoor', exits: [0, 0, 6, 0], passages: [p(42, 3, 0x6f, 3)], dark: false, timeLimitSec: 0, reenter: true, maxShots: 1, park: { x: 2, y: 13 } },
  {
    index: 8,
    title: 'The Inksea Shallows',
    exits: [3, 0, 0, 0],
    passages: [p(34, 3, 0x3f, 3), p(45, 22, 0x1f, 9)],
    dark: false,
    timeLimitSec: 0,
    reenter: false,
    maxShots: 255,
    park: { x: 30, y: 2 },
  },
  {
    index: 9,
    title: 'The Drowned Library',
    exits: [0, 0, 0, 0],
    passages: [p(4, 3, 0x1f, 8), p(58, 16, 0x3f, 3)],
    dark: false,
    timeLimitSec: 120,
    reenter: true,
    maxShots: 0,
    park: { x: 5, y: 4 },
  },
  { index: 10, title: 'Hatchwood and the Sundial Garden', exits: [0, 0, 0, 3], passages: [], dark: false, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 59, y: 13 } },
  { index: 11, title: 'The Spill', exits: [12, 0, 0, 0], passages: [p(6, 22, 0x5f, 3)], dark: false, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 5, y: 22 } },
  { index: 12, title: 'The Unwritten Corner', exits: [0, 11, 0, 0], passages: [p(5, 21, 0x1f, 13)], dark: false, timeLimitSec: 0, reenter: false, maxShots: 255, park: { x: 30, y: 24 } },
  { index: 13, title: 'Home Again - the Finished Map', exits: [0, 0, 0, 0], passages: [p(50, 9, 0x1f, 12)], dark: false, timeLimitSec: 0, reenter: false, maxShots: 0, park: { x: 55, y: 20 } },
]

export type EdgeDir = 'n' | 's' | 'w' | 'e'

/**
 * Spec §5 edge spans: leaving board `from` through edge `dir` enters board
 * `to` on the opposite edge, keeping x (n/s) or y (w/e). Every tile of the
 * span (first..last) is floor on both boards (ELEMENTS.PAS 1214-1258).
 */
export interface EdgeSpanSpec {
  readonly from: number
  readonly dir: EdgeDir
  readonly to: number
  readonly first: number
  readonly last: number
}

export const EDGE_SPANS: readonly EdgeSpanSpec[] = [
  { from: 3, dir: 'n', to: 4, first: 29, last: 31 },
  { from: 4, dir: 'n', to: 5, first: 30, last: 30 },
  { from: 3, dir: 'e', to: 6, first: 12, last: 14 },
  { from: 6, dir: 'e', to: 7, first: 12, last: 14 },
  { from: 3, dir: 's', to: 8, first: 29, last: 31 },
  { from: 3, dir: 'w', to: 10, first: 12, last: 14 },
  { from: 11, dir: 'n', to: 12, first: 29, last: 31 },
]

/** Spec §3: the world header. Everything not listed is the WorldCreate default (0, false, empty). */
export const HEADER = {
  /** World Name = file stem; play reloads the world by it (GAME.PAS 1635-1645). */
  name: 'INKWELL',
  /** CurrentBoard: play starts on board 1. */
  startBoard: 1,
  health: 100,
  /** Boards 0..13 (header BoardCount = 13). */
  boards: 14,
} as const
