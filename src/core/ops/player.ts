/**
 * Moving the player in the editor (EDITOR.PAS EditorLoop, F1 then Z;
 * 02 §13.1 item 1, 05 A.1.6).
 */

import type { Board } from '../model'
import { assertCoord } from './args'
import { BoardDraft } from './draft'
import type { EditResult } from './report'

/**
 * Moves stat 0 to (x, y) exactly like ZZT's editor:
 * `if EditorPrepareModifyTile(x, y) then MoveStat(0, x, y)`.
 * - A non-player stat at (x, y) is removed first (RemoveStat: its Under comes
 *   back, later stats shift down). A tile that is not PlaceableOnTop becomes
 *   Empty with its colour kept; Water and Fake stay.
 * - MoveStat then makes that tile the player's new Under; the player's tile
 *   keeps its colour; the old cell gets the old Under back.
 * - Refused (board unchanged, reported) when (x, y) is outside the board, is
 *   the player's own cell, or the board has no stat 0.
 * Board.info.startPlayerX/Y are not touched (ZZT's editor does not;
 * BoardEnter rewrites them, 04 B-INFO-7).
 */
export function movePlayer(board: Board, x: number, y: number): EditResult {
  assertCoord(x, y)
  const d = new BoardDraft(board)
  d.movePlayer(x, y)
  return d.finish()
}
