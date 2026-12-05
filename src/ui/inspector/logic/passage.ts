/**
 * Passage helpers for the Passage editor and the destination popover
 * (UI-SPEC §10.2, §10.4): where the player arrives, and "Add a matching
 * passage there". The arrival scan is core's (validate passageTiles, the
 * column-major order of GAME.PAS BoardPassageTeleport); placement goes
 * through core ops.
 */

import type { Board, World } from '../../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH, inBoard, tileIndex } from '../../../core/model'
import { E } from '../../../core/elements'
import { placeElement, updateStat } from '../../../core/ops'
import { passageTiles } from '../../../core/validate/util'
import { replaceBoard } from './worldEdit'

/** The colour ZZT matches on the destination: the passage tile's colour (or stat 0's Under colour when the player stands on it). */
export function passageColour(board: Board, statIndex: number): number {
  const s = board.stats[statIndex]
  if (!s || !inBoard(s.x, s.y)) return 0
  const i = tileIndex(s.x, s.y)
  if (board.elements[i] === E.PASSAGE) return board.colors[i]
  return board.stats[0]?.underColor ?? 0
}

export type PassageArrival =
  | { readonly kind: 'match'; readonly dest: number; readonly x: number; readonly y: number; readonly colour: number; readonly count: number; readonly reopens: boolean }
  | { readonly kind: 'noMatch'; readonly dest: number; readonly x: number; readonly y: number; readonly colour: number; readonly reopens: boolean }
  | { readonly kind: 'unreadable'; readonly dest: number }

/**
 * Where the player arrives after using passage `statIndex` of board
 * `boardIndex`: the last same-colour passage of the destination in ZZT's
 * column-major scan, else the destination's stored player position (04
 * P-PASS-4). A destination past the last board re-opens this board (P-PASS-2).
 */
export function passageArrival(world: World, boardIndex: number, statIndex: number): PassageArrival | null {
  const board = world.boards[boardIndex]
  const s = board?.stats[statIndex]
  if (!board || !s) return null
  const reopens = s.p3 >= world.boards.length
  const dest = reopens ? boardIndex : s.p3
  const target = world.boards[dest]
  if (!target || target.parseError !== undefined) return { kind: 'unreadable', dest }
  const colour = passageColour(board, statIndex)
  const matches = passageTiles(target).filter((p) => p.color === colour)
  const player = target.stats[0]
  if (matches.length > 0) {
    const last = matches[matches.length - 1]
    return { kind: 'match', dest, x: last.x, y: last.y, colour, count: matches.length, reopens }
  }
  // A matching passage hidden under the destination's player: the fallback position is that same cell.
  if (player && player.underElement === E.PASSAGE && player.underColor === colour) {
    return { kind: 'match', dest, x: player.x, y: player.y, colour, count: 1, reopens }
  }
  return { kind: 'noMatch', dest, x: player?.x ?? 0, y: player?.y ?? 0, colour, reopens }
}

/** The Empty cell nearest to (x, y) (the cell itself first, then growing square rings, row by row), or null. */
export function nearestEmptyCell(board: Board, x: number, y: number): { x: number; y: number } | null {
  const maxR = Math.max(BOARD_WIDTH, BOARD_HEIGHT)
  for (let r = 0; r <= maxR; r++) {
    let best: { x: number; y: number; d: number } | null = null
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const cx = x + dx
        const cy = y + dy
        if (!inBoard(cx, cy)) continue
        if (board.elements[tileIndex(cx, cy)] !== E.EMPTY) continue
        const d = dx * dx + dy * dy
        if (!best || d < best.d) best = { x: cx, y: cy, d }
      }
    }
    if (best) return { x: best.x, y: best.y }
  }
  return null
}

export type MatchingPassageResult =
  | { readonly ok: true; readonly world: World; readonly dest: number; readonly x: number; readonly y: number }
  | { readonly ok: false; readonly error: string }

/**
 * "Add a matching passage there" (§10.4): places a passage of the same
 * colour on the destination board at the same coordinates, or the nearest
 * Empty cell, leading back to `boardIndex`.
 */
export function addMatchingPassage(world: World, boardIndex: number, statIndex: number): MatchingPassageResult {
  const board = world.boards[boardIndex]
  const s = board?.stats[statIndex]
  if (!board || !s) return { ok: false, error: 'That passage no longer exists.' }
  const dest = s.p3
  if (dest >= world.boards.length) return { ok: false, error: `Board ${dest} does not exist.` }
  if (dest === boardIndex) return { ok: false, error: 'This passage leads to its own board.' }
  const target = world.boards[dest]
  if (target.parseError !== undefined) return { ok: false, error: `Board ${dest} could not be decoded and is read-only.` }
  const cell = nearestEmptyCell(target, s.x, s.y)
  if (!cell) return { ok: false, error: `Board ${dest} has no empty tile for a passage.` }
  const colour = passageColour(board, statIndex)
  const placed = placeElement(target, cell.x, cell.y, E.PASSAGE, colour, { exactColor: true })
  if (placed.report.refused.length > 0) return { ok: false, error: placed.report.refused[0].message }
  const added = placed.report.addedStats[0]
  if (added === undefined) return { ok: false, error: 'The passage could not be placed.' }
  const linked = updateStat(placed.board, added, { p3: boardIndex })
  return { ok: true, world: replaceBoard(world, dest, linked), dest, x: cell.x, y: cell.y }
}
