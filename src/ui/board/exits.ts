/**
 * Exit chip models (UI-SPEC §5.2) and blocked edge entries (§5.2 `O X`,
 * 04 P-EXIT-1/2/3). Pure: reads the world, never changes it. The rules are
 * the same ones core/validate checks (links.ts) so chips and Problems agree.
 */

import type { World } from '../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH, EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, tileIndex } from '../../core/model'
import { E, getElement } from '../../core/elements'
import { bstrToUnicode } from '../../core/cp437'
import type { CellPos } from '../../state/types'

export type ExitDir = typeof EXIT_NORTH | typeof EXIT_SOUTH | typeof EXIT_WEST | typeof EXIT_EAST

export const EXIT_DIRS: readonly ExitDir[] = Object.freeze([EXIT_NORTH, EXIT_SOUTH, EXIT_WEST, EXIT_EAST])
export const EXIT_NAMES: Readonly<Record<ExitDir, string>> = Object.freeze({ 0: 'north', 1: 'south', 2: 'west', 3: 'east' })
export const EXIT_ARROWS: Readonly<Record<ExitDir, string>> = Object.freeze({ 0: '↑', 1: '↓', 2: '←', 3: '→' })

/**
 * - none: no exit (chip hidden; a ghost "+ Exit" appears on hover);
 * - twoWay: the destination leads back (or the link cannot be two-way: a
 *   self-link wrap, or an exit from the title screen, P-EXIT-4);
 * - oneWay: P-EXIT-2;
 * - missing: P-EXIT-1 (destination past the last board).
 */
export type ExitState = 'none' | 'twoWay' | 'oneWay' | 'missing'

export interface ExitChipModel {
  readonly dir: ExitDir
  readonly target: number
  readonly state: ExitState
  /** Destination title (Unicode, trimmed); '' when none or missing. */
  readonly title: string
  /** For oneWay: the destination's opposite exit value (0 = not set). */
  readonly back: number
  /** The destination's opposite exit can be set back here with one click (oneWay and not read-only). */
  readonly canMakeTwoWay: boolean
}

export function oppositeDir(dir: ExitDir): ExitDir {
  return (dir ^ 1) as ExitDir
}

export function boardTitleText(world: World, i: number): string {
  const b = world.boards[i]
  return b ? bstrToUnicode(b.title).trim() : ''
}

export function exitChip(world: World, boardIndex: number, dir: ExitDir): ExitChipModel {
  const board = world.boards[boardIndex]
  const target = board?.info.exits[dir] ?? 0
  const base = { dir, target, title: '', back: 0, canMakeTwoWay: false }
  if (!board || target === 0) return { ...base, state: 'none' }
  if (target >= world.boards.length) return { ...base, state: 'missing' }
  const title = boardTitleText(world, target)
  if (target === boardIndex || boardIndex === 0) return { ...base, title, state: 'twoWay' }
  const dest = world.boards[target]
  if (!dest || dest.parseError !== undefined) return { ...base, title, state: 'twoWay' }
  const back = dest.info.exits[oppositeDir(dir)] ?? 0
  if (back === boardIndex) return { ...base, title, state: 'twoWay' }
  return { ...base, title, state: 'oneWay', back, canMakeTwoWay: back === 0 }
}

export function exitChips(world: World, boardIndex: number): ExitChipModel[] {
  return EXIT_DIRS.map((d) => exitChip(world, boardIndex, d))
}

/**
 * Elements whose touch can clear the entry cell, so a player arriving from
 * another board is not necessarily bounced (ElementBoardEdgeTouch runs the
 * destination tile's TouchProc first): items that are picked up, doors that
 * open, forest that is cleared, pushables, creatures the player attacks, and
 * passages (which move the player on).
 */
const TOUCH_CAN_CLEAR: ReadonlySet<number> = new Set<number>([
  E.AMMO,
  E.TORCH,
  E.GEM,
  E.KEY,
  E.DOOR,
  E.SCROLL,
  E.PASSAGE,
  E.ENERGIZER,
  E.STAR,
  E.BULLET,
  E.FOREST,
  E.BOULDER,
  E.SLIDER_NS,
  E.SLIDER_EW,
  E.BEAR,
  E.RUFFIAN,
  E.SLIME,
  E.LION,
  E.TIGER,
  E.CENTIPEDE_HEAD,
  E.CENTIPEDE_SEGMENT,
])

/** Would a player entering this tile from a board edge bounce back (P-EXIT-3)? */
export function entryBlocked(element: number): boolean {
  if (element === E.PLAYER) return false
  const def = getElement(element)
  if (def.walkable) return false
  return !TOUCH_CAN_CLEAR.has(element)
}

export interface BlockedEntries {
  /** Edges that some board's exit enters through (N: row 1, S: row 25, W: column 1, E: column 60). */
  readonly entered: readonly ExitDir[]
  /** Cells on those edges a player would bounce back from. */
  readonly cells: ReadonlyArray<CellPos & { readonly edge: ExitDir }>
}

/**
 * Blocked edge entries of board `boardIndex` (P-EXIT-3). A player leaving
 * board B through its south exit arrives on this board's top row (north
 * edge), keeping its column; through its north exit, the bottom row; through
 * its east exit, column 1 (west edge); through its west exit, column 60.
 */
export function blockedEntries(world: World, boardIndex: number): BlockedEntries {
  const board = world.boards[boardIndex]
  if (!board) return { entered: [], cells: [] }
  const entered = new Set<ExitDir>()
  world.boards.forEach((b, i) => {
    if (b.parseError !== undefined) return
    const ex = b.info.exits
    if (ex[EXIT_SOUTH] === boardIndex && i !== boardIndex) entered.add(EXIT_NORTH)
    if (ex[EXIT_NORTH] === boardIndex && i !== boardIndex) entered.add(EXIT_SOUTH)
    if (ex[EXIT_EAST] === boardIndex && i !== boardIndex) entered.add(EXIT_WEST)
    if (ex[EXIT_WEST] === boardIndex && i !== boardIndex) entered.add(EXIT_EAST)
  })
  const cells: Array<CellPos & { edge: ExitDir }> = []
  const check = (x: number, y: number, edge: ExitDir): void => {
    if (entryBlocked(board.elements[tileIndex(x, y)])) cells.push({ x, y, edge })
  }
  for (const edge of EXIT_DIRS) {
    if (!entered.has(edge)) continue
    if (edge === EXIT_NORTH || edge === EXIT_SOUTH) {
      const y = edge === EXIT_NORTH ? 1 : BOARD_HEIGHT
      for (let x = 1; x <= BOARD_WIDTH; x++) check(x, y, edge)
    } else {
      const x = edge === EXIT_WEST ? 1 : BOARD_WIDTH
      for (let y = 1; y <= BOARD_HEIGHT; y++) check(x, y, edge)
    }
  }
  return { entered: EXIT_DIRS.filter((d) => entered.has(d)), cells }
}
