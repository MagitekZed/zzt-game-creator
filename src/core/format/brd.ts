/**
 * Board export/import files (.BRD): EDITOR.PAS › EditorTransferBoard,
 * docs/research/01-file-format.md §8.1.
 *
 *   int16 BoardLen, then BoardLen bytes of board data (a board block exactly as
 *   inside a world). No header, no world info. Bytes after BoardLen are ignored.
 *
 * Import: ZZT reads the block into the current board slot, runs BoardOpen,
 * then sets Board.Info.NeighborBoards[0..3] := 0 (persisted by the next
 * BoardClose). Passage destinations and every other field are kept.
 */

import { readU16 } from '../bytes'
import type { Board } from '../model'
import { FormatError, ISSUE } from './errors'
import type { FormatIssue } from './errors'
import { parseBoardBlock, serializeBoard } from './board'
import type { SaveMode } from './board'

export interface ParsedBrd {
  board: Board
  issues: FormatIssue[]
}

/**
 * Parses a .BRD file and applies ZZT's import rule (the four exits become 0).
 * Throws FormatError only if the file is shorter than its 2-byte length prefix.
 */
export function parseBrd(bytes: Uint8Array): ParsedBrd {
  if (bytes.length < 2) {
    throw new FormatError(
      'brd-too-short',
      `This file is ${bytes.length} byte(s) long; a ZZT board file starts with a 2-byte length, so it cannot be a board.`,
    )
  }
  const declared = readU16(bytes, 0)
  const avail = Math.min(declared, bytes.length - 2)
  const parsed = parseBoardBlock(bytes.subarray(2, 2 + avail))
  let board = parsed.board
  const issues = [...parsed.issues]

  if (avail < declared) {
    // EditorTransferBoard: a short BlockRead sets an I/O error, and ZZT then replaces the
    // board with a blank BoardCreate board instead of importing it.
    const message =
      `The file is shorter than its length prefix (${avail} of ${declared} bytes). ZZT's own import would fail ` +
      `and create a blank board instead; here the board is kept unchanged (read-only).`
    if (board.parseError === undefined) board = { ...board, parseError: `Board data is truncated: ${message}` }
    issues.push({ severity: 'error', code: ISSUE.BOARD_TRUNCATED, message })
  }
  if (bytes.length > 2 + declared) {
    issues.push({
      severity: 'info',
      code: ISSUE.BRD_TRAILING,
      message: `${bytes.length - 2 - declared} byte(s) follow the board data; ZZT ignores them when importing.`,
    })
  }

  // EditorTransferBoard: `for i := 0 to 3 do Board.Info.NeighborBoards[i] := 0` after BoardOpen.
  if (board.parseError === undefined && board.info.exits.some((e) => e !== 0)) {
    const [n, s, w, e] = board.info.exits
    issues.push({
      severity: 'info',
      code: ISSUE.BRD_EXITS_RESET,
      message:
        `The board's exits (north ${n}, south ${s}, west ${w}, east ${e}) were cleared, as ZZT does when ` +
        `importing a board. Passage destinations are kept.`,
    })
    board = { ...board, info: { ...board.info, exits: [0, 0, 0, 0] } }
  }
  return { board, issues }
}

/**
 * Serializes a board as a .BRD file: int16 BoardLen + the board block
 * (EditorTransferBoard export writes the board as it is, exits included).
 */
export function serializeBrd(board: Board, mode: SaveMode): Uint8Array {
  const block = serializeBoard(board, mode)
  if (block.length > 0xffff) {
    throw new FormatError(
      'unwritable',
      `The board would be ${block.length} bytes; a board's length prefix holds at most 65,535 (ZZT handles at most 20,000).`,
    )
  }
  const out = new Uint8Array(2 + block.length)
  out[0] = block.length & 0xff
  out[1] = block.length >>> 8
  out.set(block, 2)
  return out
}
