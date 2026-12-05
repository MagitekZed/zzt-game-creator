/**
 * What an editing operation did: the result type shared by the tile, stat,
 * region, player and text operations.
 */

import { BOARD_HEIGHT, BOARD_WIDTH, MAX_STAT } from '../model'
import type { Board, Stat } from '../model'

/**
 * Why a cell was left alone:
 * - 'player': stat 0 stands there; ZZT never overwrites the player
 *   (GAME.PAS BoardPrepareTileForPlacement returns false for stat 0).
 * - 'stat-limit': the element needs a stat and the board already has 151
 *   (StatCount = MAX_STAT; EDITOR.PAS EditorPrepareModifyStatAtCursor, GAME.PAS AddStat).
 * - 'out-of-board': the cell is outside 1..60 x 1..25.
 * - 'no-player': the board has no stat 0 to move.
 */
export type RefusalReason = 'player' | 'stat-limit' | 'out-of-board' | 'no-player'

export interface Refusal {
  readonly x: number
  readonly y: number
  readonly reason: RefusalReason
  /** Plain-language explanation for the UI. */
  readonly message: string
}

export interface RemovedStat {
  /** The index the stat had in the input board. */
  readonly index: number
  /** The stat record as it was when removed. */
  readonly stat: Stat
  /** The element of its tile just before it was removed. */
  readonly element: number
}

/** A bind group's code passed to another member because its owner was removed (04 S-CODE-7). */
export interface CodeMove {
  /** Input-board index of the removed owner. */
  readonly from: number
  /** Output-board index of the new owner, or -1 if that stat was removed later in the same operation. */
  readonly to: number
}

export interface EditReport {
  /** Stats of the input board that the operation removed, in removal order. */
  readonly removedStats: readonly RemovedStat[]
  /** Output-board indices of the stats the operation created, in creation order. */
  readonly addedStats: readonly number[]
  readonly codeMoves: readonly CodeMove[]
  /**
   * Output-board indices of stats whose Leader or Follower was set to -1
   * because the linked stat was removed (GAME.PAS RemoveStat), e.g. a
   * centipede chain that was cut.
   */
  readonly linksCut: readonly number[]
  readonly refused: readonly Refusal[]
}

export interface EditResult {
  /** The new board (the input board itself when nothing changed). */
  readonly board: Board
  readonly report: EditReport
}

export function refusalMessage(reason: RefusalReason, x: number, y: number): string {
  switch (reason) {
    case 'player':
      return `The player is at (${x},${y}). ZZT never overwrites or erases the player; move it first.`
    case 'stat-limit':
      return (
        `No room for another stat at (${x},${y}): the board already has ${MAX_STAT + 1} ` +
        `(the player + ${MAX_STAT}), ZZT's limit.`
      )
    case 'out-of-board':
      return `(${x},${y}) is outside the ${BOARD_WIDTH}x${BOARD_HEIGHT} board.`
    case 'no-player':
      return 'This board has no player stat (stat 0) to move.'
  }
}

export function refusal(x: number, y: number, reason: RefusalReason): Refusal {
  return { x, y, reason, message: refusalMessage(reason, x, y) }
}

export const EMPTY_REPORT: EditReport = Object.freeze({
  removedStats: Object.freeze([]),
  addedStats: Object.freeze([]),
  codeMoves: Object.freeze([]),
  linksCut: Object.freeze([]),
  refused: Object.freeze([]),
})
