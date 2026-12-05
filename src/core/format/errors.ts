/**
 * Errors and issues reported by the .ZZT / .BRD reader and writer.
 *
 * Policy (docs/DESIGN.md §3.5, docs/research/01-file-format.md §6, §10):
 * - A `FormatError` is thrown only when the bytes cannot be a ZZT 3.2 world or
 *   board at all (too short for the 512-byte header, a format marker below -1,
 *   such as Super ZZT's -2), or when the writer is asked to emit a value the
 *   format cannot hold.
 * - Every other anomaly becomes a `FormatIssue`. The parser never normalizes
 *   and never crashes on bad data.
 */

export type IssueSeverity = 'error' | 'warning' | 'info'

export interface FormatIssue {
  /**
   * 'error': ZZT would misparse, read out of bounds or corrupt memory.
   * 'warning': ZZT tolerates it, but the result is probably not what the author wants.
   * 'info': harmless, non-canonical bytes (preserve mode keeps them, clean export rewrites them).
   */
  severity: IssueSeverity
  /** Stable identifier, one of the ISSUE values. */
  code: string
  message: string
  /** Board index in the world (absent for header issues and stand-alone boards). */
  board?: number
  /** Stat index on the board. */
  stat?: number
}

/** Stable issue codes. The comment names the engine routine / research section. */
export const ISSUE = {
  /** First int16 >= 0: pre-3.2 header without the -1 marker (GAME.PAS › WorldLoad; 01 §3.2). */
  LEGACY_HEADER: 'legacy-header',
  /** BoardCount < 0 after the -1 marker: WorldLoad reads no boards (01 §6.1; 04 W-BC-1). */
  BOARD_COUNT_NEGATIVE: 'board-count-negative',
  /** BoardCount > 100: WorldLoad writes past BoardData/BoardLen (01 §6.1; 04 W-BC-1). */
  BOARD_COUNT_OVER_LIMIT: 'board-count-over-limit',
  /** The file ends before BoardCount + 1 boards were read (01 §3.7 step 6; 04 W-BC-2). */
  BOARDS_MISSING: 'boards-missing',
  /** Bytes after the last board; WorldLoad never reads them (01 §2). */
  TRAILING_BYTES: 'trailing-bytes',
  /** The board block ends before its content does (BoardOpen reads past its heap block; 01 §6.1). */
  BOARD_TRUNCATED: 'board-truncated',
  /** Bytes inside a board block after the last stat/code; BoardOpen ignores them (01 §6.1, §10.1). */
  BOARD_SURPLUS: 'board-surplus',
  /** BoardLen > 20,000: the next BoardClose overflows IoTmpBuf (01 §4.10; 04 B-SIZE-1). */
  BOARD_TOO_LARGE: 'board-too-large',
  /** A string length byte exceeds the field capacity (01 §0.3, §6.1). */
  STRING_TOO_LONG: 'string-too-long',
  /** RLE Count 0, which BoardOpen reads as 256 tiles (01 §4.4; 04 B-RLE-2). */
  RLE_COUNT_ZERO: 'rle-count-zero',
  /** The last RLE run extends past tile 1500; BoardOpen ignores the excess (01 §4.4). */
  RLE_OVERSHOOT: 'rle-overshoot',
  /** Valid RLE that differs from ZZT's own greedy encoding, e.g. split runs (01 §4.3, §10.1). */
  RLE_NONCANONICAL: 'rle-noncanonical',
  /** Tile data ends before 1500 tiles are covered (01 §4.4; 04 B-RLE-1). */
  RLE_TRUNCATED: 'rle-truncated',
  /** A tile or Under element above 53 indexes past ElementDefs (01 §9; 04 E-ID-1). */
  ELEMENT_OUT_OF_RANGE: 'element-out-of-range',
  /** Element 46 has no definition (01 §9; 04 E-ID-2). */
  ELEMENT_UNDEFINED: 'element-undefined',
  /** StatCount < 0: BoardOpen loads no stat, not even the player (01 §4.6; 04 S-CNT-1). */
  STAT_COUNT_NEGATIVE: 'stat-count-negative',
  /** StatCount > 150 (01 §4.6; 04 S-CNT-2/3). */
  STAT_COUNT_OVER_LIMIT: 'stat-count-over-limit',
  /** A stat at (0,0): the message-timer stat saved while a message was showing (01 §4.7; 04 S-POS-2). */
  STAT_MESSAGE_TIMER: 'stat-message-timer',
  /** A stat outside 1..60 x 1..25 other than (0,0) (04 S-POS-1). */
  STAT_OUT_OF_BOARD: 'stat-out-of-board',
  /** DataLen = -k with k > own index: BoardOpen copies a stale slot (01 §4.8; 04 S-CODE-2). */
  BIND_FORWARD: 'bind-forward',
  /** DataLen = -k with k = own index (01 §4.8 and its correction #12). */
  BIND_SELF: 'bind-self',
  /** .BRD file: bytes after BoardLen, ignored by EditorTransferBoard (01 §8.1). */
  BRD_TRAILING: 'brd-trailing',
  /** .BRD import zeroed the four board exits, as EditorTransferBoard does (01 §8.1). */
  BRD_EXITS_RESET: 'brd-exits-reset',
} as const

export type IssueCode = (typeof ISSUE)[keyof typeof ISSUE]

export type FormatErrorCode =
  | 'too-short'
  | 'super-zzt'
  | 'newer-version'
  | 'truncated'
  | 'brd-too-short'
  | 'unwritable'

/** Thrown only for data that cannot be a ZZT world/board, or values the format cannot store. */
export class FormatError extends Error {
  readonly code: FormatErrorCode

  constructor(code: FormatErrorCode, message: string) {
    super(message)
    this.name = 'FormatError'
    this.code = code
  }
}
