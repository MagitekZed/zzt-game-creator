/**
 * Find on board (UI-SPEC §8.2, Ctrl+F): element, colour, @name and code-text
 * filters → the matching cells (reading order), which the popover selects
 * and cycles through with Locate. Pure.
 */

import type { Board } from '../../core/model'
import { BOARD_TILES, BOARD_WIDTH, tileIndex } from '../../core/model'
import { bstrToUnicode } from '../../core/cp437'
import { statAt } from '../../core/ops'
import type { CellPos } from '../../state/types'
import { statName } from './readout'

export interface FindQuery {
  /** Element ID, or undefined for any. */
  readonly element?: number
  /** Exact colour byte, or undefined for any. */
  readonly colour?: number
  /** @name (the leading '@' is optional; case-insensitive substring). */
  readonly name?: string
  /** Text inside the program (case-insensitive substring). */
  readonly code?: string
}

export function hasFilter(q: FindQuery): boolean {
  return q.element !== undefined || q.colour !== undefined || (q.name ?? '').trim() !== '' || (q.code ?? '').trim() !== ''
}

function effectiveProgram(board: Board, index: number): string {
  let k = index
  const seen = new Set<number>()
  while (board.stats[k] && board.stats[k].bindIndex > 0 && board.stats[k].bindIndex < board.stats.length && !seen.has(k)) {
    seen.add(k)
    k = board.stats[k].bindIndex
  }
  return board.stats[k]?.code ?? ''
}

/** Cells matching every given filter, in reading order (rows top to bottom, left to right). Empty query → no cells. */
export function findOnBoard(board: Board, q: FindQuery): CellPos[] {
  if (!hasFilter(q)) return []
  const name = (q.name ?? '').trim().replace(/^@/, '').toLowerCase()
  const code = (q.code ?? '').trim().toLowerCase()
  const needStat = name !== '' || code !== ''
  const out: CellPos[] = []
  for (let i = 0; i < BOARD_TILES; i++) {
    if (q.element !== undefined && board.elements[i] !== q.element) continue
    if (q.colour !== undefined && board.colors[i] !== q.colour) continue
    const x = (i % BOARD_WIDTH) + 1
    const y = Math.floor(i / BOARD_WIDTH) + 1
    if (needStat) {
      const si = statAt(board, x, y)
      if (si < 0) continue
      if (name !== '' && !statName(board, si).toLowerCase().includes(name)) continue
      if (code !== '' && !bstrToUnicode(effectiveProgram(board, si), { crAsNewline: true }).toLowerCase().includes(code)) continue
    }
    out.push({ x, y })
  }
  return out
}

/** A selection mask (60×25) of the given cells. */
export function maskOf(cells: readonly CellPos[]): Uint8Array {
  const mask = new Uint8Array(BOARD_TILES)
  for (const c of cells) {
    const i = tileIndex(c.x, c.y)
    if (i >= 0) mask[i] = 1
  }
  return mask
}

/** Distinct elements on the board with their counts (element filter menu), by ID. */
export function elementCounts(board: Board): Array<{ element: number; count: number }> {
  const counts = new Map<number, number>()
  for (let i = 0; i < BOARD_TILES; i++) counts.set(board.elements[i], (counts.get(board.elements[i]) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([element, count]) => ({ element, count }))
}

/** Distinct colour bytes (optionally of one element) with counts (colour filter menu), by value. */
export function colourCounts(board: Board, element?: number): Array<{ colour: number; count: number }> {
  const counts = new Map<number, number>()
  for (let i = 0; i < BOARD_TILES; i++) {
    if (element !== undefined && board.elements[i] !== element) continue
    counts.set(board.colors[i], (counts.get(board.colors[i]) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([colour, count]) => ({ colour, count }))
}
