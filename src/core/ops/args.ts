/**
 * Argument checks shared by the editing operations.
 *
 * Convention for the whole ops package: a malformed argument (a non-integer
 * coordinate, a stat index that does not exist, a value that does not fit the
 * file field it is written to) is a programming error and throws a
 * RangeError. Something the engine itself refuses (overwriting the player, a
 * full stat table, a cell outside the board) is not an error: the operation
 * returns the board unchanged for that cell and lists the refusal in its
 * report.
 */

import type { Board } from '../model'
import { isByteString } from '../bytes'
import type { StatTemplate } from './draft'

/** Largest code a stat can hold: DataLen is an int16 (01 §4.7). */
export const MAX_CODE_LENGTH = 0x7fff

/**
 * Thrown when an operation would edit a board the parser could not decode
 * (`board.parseError` set). Such boards are written back byte for byte from
 * `raw.block`, so an edit would be silently lost (model.ts, DESIGN §3.5).
 */
export class ReadOnlyBoardError extends Error {
  override readonly name = 'ReadOnlyBoardError'
}

export function assertEditable(board: Board, what = 'This board'): void {
  if (board.parseError !== undefined) {
    throw new ReadOnlyBoardError(`${what} could not be decoded and is read-only: ${board.parseError}`)
  }
}

export function assertInteger(value: number, what: string): void {
  if (!Number.isInteger(value)) throw new RangeError(`${what} must be an integer, got ${value}`)
}

export function assertRange(value: number, lo: number, hi: number, what: string): void {
  assertInteger(value, what)
  if (value < lo || value > hi) throw new RangeError(`${what} must be ${lo}..${hi}, got ${value}`)
}

/** A `byte` field (element, colour, P1..P3, Under). */
export function assertByte(value: number, what: string): void {
  assertRange(value, 0, 255, what)
}

/** An `integer` field (Turbo Pascal int16: StepX/Y, Cycle, Follower, Leader, DataPos). */
export function assertInt16(value: number, what: string): void {
  assertRange(value, -0x8000, 0x7fff, what)
}

export function assertByteString(value: string, what: string, maxLength = Number.POSITIVE_INFINITY): void {
  if (!isByteString(value)) {
    throw new RangeError(`${what} must be a CP437 ByteString (code units 0..255); convert Unicode with cp437.ts`)
  }
  if (value.length > maxLength) throw new RangeError(`${what} is ${value.length} bytes; at most ${maxLength} fit`)
}

/** A stat index of `board`, at least `min` (1 excludes the player). */
export function assertStatIndex(board: Board, index: number, min = 0): void {
  assertInteger(index, 'stat index')
  if (index < min || index >= board.stats.length) {
    throw new RangeError(
      `stat index ${index} does not exist (the board has stats ${min}..${board.stats.length - 1})` +
        (index === 0 && min > 0 ? '; stat 0 is the player' : ''),
    )
  }
}

export function assertCoord(x: number, y: number): void {
  assertInteger(x, 'x')
  assertInteger(y, 'y')
}

/** Every template field must fit the TStat field it is copied into. */
export function assertTemplate(t: StatTemplate): void {
  assertInt16(t.stepX, 'template.stepX')
  assertInt16(t.stepY, 'template.stepY')
  assertByte(t.p1, 'template.p1')
  assertByte(t.p2, 'template.p2')
  assertByte(t.p3, 'template.p3')
  if (t.follower !== undefined) assertInt16(t.follower, 'template.follower')
  if (t.leader !== undefined) assertInt16(t.leader, 'template.leader')
  if (t.code !== undefined) assertByteString(t.code, 'template.code', MAX_CODE_LENGTH)
  if (t.cycle !== undefined) assertInt16(t.cycle, 'template.cycle')
}
