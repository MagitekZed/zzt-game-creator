/**
 * World file (.ZZT, and .SAV, which is the same format) reader and writer:
 * docs/research/01-file-format.md §2-§3, §6, §7, §10.
 *
 *   0x000  512-byte header: int16 -1, int16 BoardCount, TWorldInfo (275), zeros
 *   0x200  for each board 0..BoardCount: int16 BoardLen + BoardLen bytes
 *
 * The reader follows GAME.PAS › WorldLoad; the clean writer follows
 * GAME.PAS › WorldSave; the preserve writer implements 01 §10.1.
 */

import {
  FLAG_CAPACITY,
  MAX_BOARD,
  MAX_FLAG,
  WORLD_HEADER_SIZE,
  WORLD_NAME_CAPACITY,
} from '../model'
import type { Board, World, WorldInfo } from '../model'
import { ByteWriter, readI16, readU16, readU8, writeI16, writeU8 } from '../bytes'
import { FormatError, ISSUE } from './errors'
import type { FormatIssue } from './errors'
import { decodePString, patchPString } from './pstring'
import { parseBoardBlock, serializeBoard } from './board'
import type { SaveMode } from './board'

/** Format marker written by ZZT 3.2 (WorldSave: `version := -1`). */
export const WORLD_TYPE_ZZT = -1
/** Super ZZT's marker; ZZT 3.2 rejects it ("You need a newer version of ZZT!"). */
export const WORLD_TYPE_SUPER_ZZT = -2

// TWorldInfo field offsets (01 §1.1); file offset = info offset + 4 (or + 2 in a legacy header).
const WI_AMMO = 0
const WI_GEMS = 2
const WI_KEYS = 4
const WI_HEALTH = 11
const WI_CURRENT_BOARD = 13
const WI_TORCHES = 15
const WI_TORCH_TICKS = 17
const WI_ENERGIZER_TICKS = 19
const WI_UNK1 = 21
const WI_SCORE = 23
const WI_NAME = 25
const WI_FLAGS = 46
const WI_BOARD_TIME_SEC = 256
const WI_BOARD_TIME_HSEC = 258
const WI_IS_SAVE = 260
const KEY_COUNT = 7

/** Largest block the int16/word BoardLen prefix can describe (04 §2: consumers take a Word size). */
const MAX_BLOCK_LENGTH = 0xffff

function infoOffset(format: World['headerFormat']): number {
  return format === 'legacy' ? 2 : 4
}

function decodeWorldInfo(bytes: Uint8Array, at: number): { info: WorldInfo; overLong: string[] } {
  const overLong: string[] = []
  const name = decodePString(bytes, at + WI_NAME, WORLD_NAME_CAPACITY)
  if (name.overCapacity) overLong.push(`world name (length byte ${name.length})`)
  const flags: string[] = []
  for (let i = 0; i < MAX_FLAG; i++) {
    const flag = decodePString(bytes, at + WI_FLAGS + i * (FLAG_CAPACITY + 1), FLAG_CAPACITY)
    if (flag.overCapacity) overLong.push(`flag ${i + 1} (length byte ${flag.length})`)
    flags.push(flag.value)
  }
  const keys: number[] = []
  for (let k = 0; k < KEY_COUNT; k++) keys.push(readU8(bytes, at + WI_KEYS + k))
  return {
    info: {
      ammo: readI16(bytes, at + WI_AMMO),
      gems: readI16(bytes, at + WI_GEMS),
      keys,
      health: readI16(bytes, at + WI_HEALTH),
      currentBoard: readI16(bytes, at + WI_CURRENT_BOARD),
      torches: readI16(bytes, at + WI_TORCHES),
      torchTicks: readI16(bytes, at + WI_TORCH_TICKS),
      energizerTicks: readI16(bytes, at + WI_ENERGIZER_TICKS),
      unk1: readI16(bytes, at + WI_UNK1),
      score: readI16(bytes, at + WI_SCORE),
      name: name.value,
      flags,
      boardTimeSec: readI16(bytes, at + WI_BOARD_TIME_SEC),
      boardTimeHsec: readI16(bytes, at + WI_BOARD_TIME_HSEC),
      isSave: readU8(bytes, at + WI_IS_SAVE),
    },
    overLong,
  }
}

/**
 * Overlays the semantic WorldInfo fields at `at`. Numeric fields are always
 * written (unchanged values write unchanged bytes); strings keep their
 * original bytes when they decode to the model value. unkPad is never touched.
 */
function writeWorldInfo(target: Uint8Array, at: number, info: WorldInfo, unk1: number): void {
  writeI16(target, at + WI_AMMO, info.ammo)
  writeI16(target, at + WI_GEMS, info.gems)
  for (let k = 0; k < KEY_COUNT; k++) writeU8(target, at + WI_KEYS + k, info.keys[k] ?? 0)
  writeI16(target, at + WI_HEALTH, info.health)
  writeI16(target, at + WI_CURRENT_BOARD, info.currentBoard)
  writeI16(target, at + WI_TORCHES, info.torches)
  writeI16(target, at + WI_TORCH_TICKS, info.torchTicks)
  writeI16(target, at + WI_ENERGIZER_TICKS, info.energizerTicks)
  writeI16(target, at + WI_UNK1, unk1)
  writeI16(target, at + WI_SCORE, info.score)
  patchPString(target, at + WI_NAME, WORLD_NAME_CAPACITY, info.name)
  for (let i = 0; i < MAX_FLAG; i++) {
    patchPString(target, at + WI_FLAGS + i * (FLAG_CAPACITY + 1), FLAG_CAPACITY, info.flags[i] ?? '')
  }
  writeI16(target, at + WI_BOARD_TIME_SEC, info.boardTimeSec)
  writeI16(target, at + WI_BOARD_TIME_HSEC, info.boardTimeHsec)
  writeU8(target, at + WI_IS_SAVE, info.isSave)
}

export interface ParsedWorld {
  world: World
  issues: FormatIssue[]
}

/**
 * Parses a .ZZT or .SAV file, following GAME.PAS › WorldLoad.
 *
 * Throws FormatError only when the bytes cannot be a ZZT 3.2 world: fewer
 * than 512 bytes (WorldLoad's header BlockRead fails, 01 §3.7) or a first
 * int16 below -1 (WorldLoad: "You need a newer version of ZZT!", 01 §3.2),
 * including Super ZZT's -2. Everything else is reported as a FormatIssue.
 */
export function parseWorld(bytes: Uint8Array): ParsedWorld {
  if (bytes.length < WORLD_HEADER_SIZE) {
    throw new FormatError(
      'too-short',
      `This file is ${bytes.length} bytes long; a ZZT world starts with a ${WORLD_HEADER_SIZE}-byte header, ` +
        `so it cannot be a ZZT world (ZZT itself fails to load it).`,
    )
  }
  const marker = readI16(bytes, 0)
  if (marker === WORLD_TYPE_SUPER_ZZT) {
    throw new FormatError(
      'super-zzt',
      'This is a Super ZZT world (format marker -2). ZZT 3.2 cannot load it ("You need a newer version of ZZT!"); ' +
        'open it with a Super ZZT editor instead.',
    )
  }
  if (marker < WORLD_TYPE_ZZT) {
    throw new FormatError(
      'newer-version',
      `Unknown world format marker ${marker}. ZZT 3.2 rejects it ("You need a newer version of ZZT!"); ` +
        `this is not a ZZT 3.2 world.`,
    )
  }

  const issues: FormatIssue[] = []
  const headerFormat: World['headerFormat'] = marker === WORLD_TYPE_ZZT ? 'zzt32' : 'legacy'
  const boardCount = headerFormat === 'legacy' ? marker : readI16(bytes, 2)
  if (headerFormat === 'legacy') {
    issues.push({
      severity: 'info',
      code: ISSUE.LEGACY_HEADER,
      message:
        `The header has no -1 format marker (first value ${marker}), the layout of ZZT versions before 3.2. ` +
        `ZZT 3.2 still loads it. Preserve mode keeps this layout; clean export writes the ZZT 3.2 layout.`,
    })
  }
  const { info, overLong } = decodeWorldInfo(bytes, infoOffset(headerFormat))
  for (const what of overLong) {
    issues.push({
      severity: 'error',
      code: ISSUE.STRING_TOO_LONG,
      message: `The ${what} exceeds its ${WORLD_NAME_CAPACITY}-character field; ZZT would read past it. The first ${WORLD_NAME_CAPACITY} characters are used.`,
    })
  }
  if (boardCount < 0) {
    issues.push({
      severity: 'error',
      code: ISSUE.BOARD_COUNT_NEGATIVE,
      message: `The header says the world has ${boardCount + 1} boards (BoardCount ${boardCount}); ZZT reads no boards and then uses stale memory.`,
    })
  } else if (boardCount > MAX_BOARD) {
    issues.push({
      severity: 'error',
      code: ISSUE.BOARD_COUNT_OVER_LIMIT,
      message: `The header says the world has ${boardCount + 1} boards; ZZT holds at most ${MAX_BOARD + 1} and corrupts memory loading more.`,
    })
  }

  // WorldLoad: `for boardId := 0 to World.BoardCount do` BlockRead BoardLen, then BoardLen bytes.
  const boards: Board[] = []
  let pos = WORLD_HEADER_SIZE
  for (let id = 0; id <= boardCount; id++) {
    if (bytes.length - pos < 2) {
      issues.push({
        severity: 'error',
        code: ISSUE.BOARDS_MISSING,
        message:
          `The file ends after ${id} of ${boardCount + 1} boards. ZZT would load garbage for the missing boards; ` +
          `saving writes only the boards that exist.`,
      })
      break
    }
    const declared = readU16(bytes, pos)
    pos += 2
    const avail = Math.min(declared, bytes.length - pos)
    const parsed = parseBoardBlock(bytes.subarray(pos, pos + avail), { boardIndex: id })
    pos += avail
    let board = parsed.board
    issues.push(...parsed.issues)
    if (avail < declared) {
      const parseError =
        `Board data is truncated: its length prefix says ${declared} bytes but the file ends after ${avail}. ` +
        `The board is kept unchanged (read-only); saving writes the ${avail} bytes that exist with a matching length.`
      if (board.parseError === undefined) {
        board = { ...board, parseError }
        issues.push({ severity: 'error', code: ISSUE.BOARD_TRUNCATED, message: parseError, board: id })
      }
    }
    boards.push(board)
  }

  const world: World = { headerFormat, info, boards, rawHeader: bytes.slice(0, WORLD_HEADER_SIZE) }
  if (pos < bytes.length) {
    world.trailing = bytes.slice(pos)
    issues.push({
      severity: 'info',
      code: ISSUE.TRAILING_BYTES,
      message:
        `${bytes.length - pos} byte(s) follow the last board. ZZT never reads them; preserve mode keeps them, ` +
        `clean export drops them.`,
    })
  }
  return { world, issues }
}

/** Header layout stored in a raw 512-byte header (first int16 -1 or >= 0). */
function rawHeaderFormat(raw: Uint8Array): World['headerFormat'] {
  return readI16(raw, 0) === WORLD_TYPE_ZZT ? 'zzt32' : 'legacy'
}

function serializeHeader(world: World, mode: SaveMode): Uint8Array {
  const format: World['headerFormat'] = mode === 'clean' ? 'zzt32' : world.headerFormat
  const raw =
    mode === 'preserve' && world.rawHeader && world.rawHeader.length >= WORLD_HEADER_SIZE && rawHeaderFormat(world.rawHeader) === format
      ? world.rawHeader
      : undefined
  // WorldSave: FillChar(IoTmpBuf^, 512, 0), then -1, BoardCount, Info.
  const header = new Uint8Array(WORLD_HEADER_SIZE)
  if (raw) header.set(raw.subarray(0, WORLD_HEADER_SIZE))

  let boardCount = world.boards.length - 1
  if (raw && world.boards.length === 0) {
    // Keep a negative original BoardCount (the file had no readable boards).
    const original = format === 'legacy' ? readI16(raw, 0) : readI16(raw, 2)
    if (original < 0) boardCount = original
  }
  if (format === 'legacy') {
    writeI16(header, 0, boardCount)
  } else {
    writeI16(header, 0, WORLD_TYPE_ZZT)
    writeI16(header, 2, boardCount)
  }
  // Clean export zeroes Info.unk1 like every other unused byte (01 §10 item 1; 04 W-HDR-9).
  writeWorldInfo(header, infoOffset(format), world.info, mode === 'clean' ? 0 : world.info.unk1)
  return header
}

export interface SerializeWorldOptions {
  mode: SaveMode
}

/**
 * Serializes a world.
 *
 * - clean (01 §10): -1 header zero-filled to 512 bytes (WorldSave), every
 *   board through the canonical board writer, no trailing bytes.
 * - preserve (01 §10.1): the original 512 header bytes with the model
 *   overlaid (legacy layout kept for legacy worlds), every board through the
 *   preserve board writer (opaque boards verbatim), trailing bytes kept.
 *
 * Throws FormatError('unwritable') if a board block exceeds the 65,535 bytes
 * its length prefix can describe, or a stat value cannot be stored.
 */
export function serializeWorld(world: World, opts: SerializeWorldOptions): Uint8Array {
  const { mode } = opts
  const w = new ByteWriter(WORLD_HEADER_SIZE + world.boards.length * 4096)
  w.bytes(serializeHeader(world, mode))
  world.boards.forEach((board, i) => {
    const block = serializeBoard(board, mode)
    if (block.length > MAX_BLOCK_LENGTH) {
      throw new FormatError(
        'unwritable',
        `Board ${i} would be ${block.length} bytes; a board's length prefix holds at most ${MAX_BLOCK_LENGTH} ` +
          `(and ZZT itself handles at most 20,000).`,
      )
    }
    w.u16(block.length)
    w.bytes(block)
  })
  if (mode === 'preserve' && world.trailing) w.bytes(world.trailing)
  return w.toUint8Array()
}
