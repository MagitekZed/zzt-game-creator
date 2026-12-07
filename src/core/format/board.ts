/**
 * Board block reader and writer (the BoardLen bytes after a board's int16
 * length prefix): docs/research/01-file-format.md §4.
 *
 *   +0      string[50]  Name                (51 bytes)
 *   +51     TRleTile[R] Tiles               (3 bytes per run, 1500 tiles)
 *   +51+3R  TBoardInfo  Info                (86 bytes)
 *   +137+3R int16       StatCount           (records - 1)
 *   then StatCount+1 x [ TStat (33 bytes) + DataLen code bytes if DataLen > 0 ]
 *
 * The reader mirrors GAME.PAS › BoardOpen; the clean writer mirrors
 * GAME.PAS › BoardClose; the preserve writer implements 01 §10.1.
 */

import {
  BOARD_HEIGHT,
  BOARD_INFO_SIZE,
  BOARD_MESSAGE_CAPACITY,
  BOARD_TILES,
  BOARD_TITLE_CAPACITY,
  BOARD_TITLE_SIZE,
  BOARD_WIDTH,
  MAX_BOARD_BYTES,
  MAX_ELEMENT,
  MAX_STAT,
  STAT_SIZE,
} from '../model'
import type { Board, BoardInfo, BoardRaw, Stat } from '../model'
import { ByteWriter, bstrToBytes, bytesEqual, bytesToBStr, readI16, readU8, writeI16, writeU8 } from '../bytes'
import { FormatError, ISSUE } from './errors'
import type { FormatIssue, IssueSeverity } from './errors'
import { decodePString, patchPString } from './pstring'
import { canonicalRunCount, decodeRle, encodeRle } from './rle'

/** 'preserve' keeps untouched original bytes (01 §10.1); 'clean' is the canonical writer (01 §10). */
export type SaveMode = 'preserve' | 'clean'

/** The undefined element ID (01 §9). */
const ELEMENT_UNDEFINED_ID = 46

// TBoardInfo field offsets (01 §1.1).
const BI_MAX_SHOTS = 0
const BI_IS_DARK = 1
const BI_EXITS = 2
const BI_REENTER = 6
const BI_MESSAGE = 7
const BI_START_X = 66
const BI_START_Y = 67
const BI_TIME_LIMIT = 68

// TStat field offsets (01 §1.1). Data (17..20), unk1 (25..28) and unk2 (29..32)
// are pointers that no reader interprets: kept from raw in preserve mode, 0 in clean mode.
const ST_X = 0
const ST_Y = 1
const ST_STEP_X = 2
const ST_STEP_Y = 4
const ST_CYCLE = 6
const ST_P1 = 8
const ST_P2 = 9
const ST_P3 = 10
const ST_FOLLOWER = 11
const ST_LEADER = 13
const ST_UNDER_ELEMENT = 15
const ST_UNDER_COLOR = 16
const ST_DATA = 17
const ST_DATA_POS = 21
const ST_DATA_LEN = 23

const INT16_MAX = 0x7fff

// ---------------------------------------------------------------------------
// Field codecs
// ---------------------------------------------------------------------------

/** Copy of `src` resized to exactly `size` bytes (zero padded), or zeros when absent. */
function fixedCopy(src: Uint8Array | undefined, size: number): Uint8Array {
  const out = new Uint8Array(size)
  if (src) out.set(src.subarray(0, size))
  return out
}

function decodeBoardInfo(bytes: Uint8Array): BoardInfo {
  return {
    maxShots: readU8(bytes, BI_MAX_SHOTS),
    isDark: readU8(bytes, BI_IS_DARK),
    exits: [0, 1, 2, 3].map((k) => readU8(bytes, BI_EXITS + k)),
    reenterWhenZapped: readU8(bytes, BI_REENTER),
    message: decodePString(bytes, BI_MESSAGE, BOARD_MESSAGE_CAPACITY).value,
    startPlayerX: readU8(bytes, BI_START_X),
    startPlayerY: readU8(bytes, BI_START_Y),
    timeLimitSec: readI16(bytes, BI_TIME_LIMIT),
  }
}

/**
 * Overlays the semantic fields on an 86-byte TBoardInfo buffer. Numeric fields
 * are always written (an unchanged value writes the same bytes); the message
 * keeps its original bytes when it decodes to the model value. unkPad
 * (70..85) is never touched: raw bytes in preserve mode, zeros in clean mode.
 */
function writeBoardInfo(target: Uint8Array, info: BoardInfo): void {
  writeU8(target, BI_MAX_SHOTS, info.maxShots)
  writeU8(target, BI_IS_DARK, info.isDark)
  for (let k = 0; k < 4; k++) writeU8(target, BI_EXITS + k, info.exits[k] ?? 0)
  writeU8(target, BI_REENTER, info.reenterWhenZapped)
  patchPString(target, BI_MESSAGE, BOARD_MESSAGE_CAPACITY, info.message)
  writeU8(target, BI_START_X, info.startPlayerX)
  writeU8(target, BI_START_Y, info.startPlayerY)
  writeI16(target, BI_TIME_LIMIT, info.timeLimitSec)
}

type StatFields = Omit<Stat, 'code' | 'bindIndex' | 'raw'>

function decodeStatRecord(rec: Uint8Array): { fields: StatFields; dataLen: number } {
  return {
    fields: {
      x: readU8(rec, ST_X),
      y: readU8(rec, ST_Y),
      stepX: readI16(rec, ST_STEP_X),
      stepY: readI16(rec, ST_STEP_Y),
      cycle: readI16(rec, ST_CYCLE),
      p1: readU8(rec, ST_P1),
      p2: readU8(rec, ST_P2),
      p3: readU8(rec, ST_P3),
      follower: readI16(rec, ST_FOLLOWER),
      leader: readI16(rec, ST_LEADER),
      underElement: readU8(rec, ST_UNDER_ELEMENT),
      underColor: readU8(rec, ST_UNDER_COLOR),
      dataPos: readI16(rec, ST_DATA_POS),
    },
    dataLen: readI16(rec, ST_DATA_LEN),
  }
}

function writeStatRecord(rec: Uint8Array, s: Stat, dataLen: number): void {
  writeU8(rec, ST_X, s.x)
  writeU8(rec, ST_Y, s.y)
  writeI16(rec, ST_STEP_X, s.stepX)
  writeI16(rec, ST_STEP_Y, s.stepY)
  writeI16(rec, ST_CYCLE, s.cycle)
  writeU8(rec, ST_P1, s.p1)
  writeU8(rec, ST_P2, s.p2)
  writeU8(rec, ST_P3, s.p3)
  writeI16(rec, ST_FOLLOWER, s.follower)
  writeI16(rec, ST_LEADER, s.leader)
  writeU8(rec, ST_UNDER_ELEMENT, s.underElement)
  writeU8(rec, ST_UNDER_COLOR, s.underColor)
  writeI16(rec, ST_DATA_POS, s.dataPos)
  writeI16(rec, ST_DATA_LEN, dataLen)
}

// ---------------------------------------------------------------------------
// Writer decisions shared by serializeBoard and boardByteSize
// ---------------------------------------------------------------------------

function isOpaque(board: Board): board is Board & { raw: BoardRaw } {
  return board.parseError !== undefined && board.raw !== undefined
}

/**
 * DataLen per stat.
 *
 * clean (01 §4.8 "Our writer", 04 S-CODE-2): a bind group's code is stored on
 * its lowest-index member (the root of the backward bind chain) and every
 * other member gets DataLen = -root. BoardClose itself writes the *highest*
 * earlier sharer (`for iy := 1 to ix - 1 ... DataLen := -iy`, no break);
 * both load identically because BoardOpen resolves records in order.
 * An invalid bind (self, forward, or a chain through one) is written as read,
 * DataLen = -bindIndex: the validator blocks it (04 S-CODE-2), the writer
 * does not guess.
 *
 * preserve (01 §10.1): DataLen = -bindIndex exactly as read (bindIndex = k from
 * the file), or the own code length.
 *
 * In both modes bindIndex > 0 takes precedence over `code` (a bound stat's
 * own code is not written, as in BoardOpen).
 */
function dataLens(stats: readonly Stat[], mode: SaveMode): number[] {
  if (mode === 'preserve') return stats.map((s) => (s.bindIndex > 0 ? -s.bindIndex : s.code.length))
  const lens: number[] = []
  /** Owner (lowest index of the bind group) per stat; -1 when the stat's bind chain is invalid. */
  const root: number[] = []
  stats.forEach((s, i) => {
    const k = s.bindIndex
    if (k > 0) {
      const r = k < i ? (root[k] ?? -1) : -1
      root[i] = r
      lens[i] = r >= 0 ? -r : -k
    } else {
      root[i] = i
      lens[i] = s.code.length
    }
  })
  return lens
}

/** The StatCount to write: the model's, except a negative original count on a stat-less board is kept. */
function statCountToWrite(board: Board, raw: BoardRaw | undefined): number {
  if (board.stats.length === 0 && raw) {
    const at = raw.title.length + raw.rle.length + raw.info.length
    if (raw.block.length >= at + 2) {
      const original = readI16(raw.block, at)
      if (original < 0) return original
    }
  }
  return board.stats.length - 1
}

/** Preserve mode reuses the original RLE bytes when they decode to the current tiles (01 §10.1). */
function originalRleIfUnchanged(board: Board, raw: BoardRaw | undefined): Uint8Array | undefined {
  if (!raw) return undefined
  const decoded = decodeRle(raw.rle, 0)
  if (decoded.truncated) return undefined
  if (!bytesEqual(decoded.elements, board.elements) || !bytesEqual(decoded.colors, board.colors)) return undefined
  return raw.rle
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Serializes a board block (without the int16 length prefix).
 *
 * - Opaque boards (parseError set) are written verbatim from raw.block in
 *   both modes (model.ts).
 * - clean: BoardClose's layout with every byte ZZT ignores zeroed (string
 *   tails, Data/unk1/unk2 pointers, unkPad), canonical RLE (encodeRle),
 *   binds pointing at the group owner, no surplus (01 §10).
 * - preserve: starts from the raw title/info/stat bytes and overlays the
 *   model; keeps the original RLE bytes when the tiles are unchanged, the
 *   original bind -k values, and the surplus bytes (01 §10.1). A string the
 *   model changed is rewritten with a zeroed tail; a stat that loses its code
 *   gets a zero Data pointer (see below).
 *
 * Throws FormatError('unwritable') only for values the format cannot hold
 * (code longer than 32,767 bytes, a bind index above 32,768, a block longer
 * than 65,535 bytes is checked by the world/.BRD writer).
 */
export function serializeBoard(board: Board, mode: SaveMode): Uint8Array {
  if (isOpaque(board)) return board.raw.block.slice()
  const raw = mode === 'preserve' ? board.raw : undefined
  const w = new ByteWriter(BOARD_TITLE_SIZE + BOARD_INFO_SIZE + 2 + BOARD_TILES + STAT_SIZE * board.stats.length)

  const title = fixedCopy(raw?.title, BOARD_TITLE_SIZE)
  patchPString(title, 0, BOARD_TITLE_CAPACITY, board.title)
  w.bytes(title)

  w.bytes(originalRleIfUnchanged(board, raw) ?? encodeRle(board.elements, board.colors))

  const info = fixedCopy(raw?.info, BOARD_INFO_SIZE)
  writeBoardInfo(info, board.info)
  w.bytes(info)

  w.i16(statCountToWrite(board, raw))

  const lens = dataLens(board.stats, mode)
  board.stats.forEach((s, i) => {
    const dataLen = lens[i] ?? 0
    if (dataLen > INT16_MAX) {
      throw new FormatError(
        'unwritable',
        `Stat ${i} has ${dataLen} bytes of code; a stat's DataLen is a 16-bit integer (at most 32,767).`,
      )
    }
    if (dataLen < -0x8000) {
      throw new FormatError('unwritable', `Stat ${i} is bound to stat ${-dataLen}, which cannot be stored in DataLen.`)
    }
    const rec = fixedCopy(mode === 'preserve' ? s.raw : undefined, STAT_SIZE)
    // BoardOpen keeps the file's Data pointer only when DataLen = 0 (otherwise it is
    // overwritten), and BoardClose detects binds by comparing Data pointers, so a junk
    // pointer on a code-less stat could capture a later stat's code (01 §4.7). Junk that
    // was harmless in the original (DataLen <> 0) is therefore zeroed when the stat
    // loses its code; junk already on a code-less stat is ZZT's own and is kept.
    if (dataLen === 0 && readI16(rec, ST_DATA_LEN) !== 0) rec.fill(0, ST_DATA, ST_DATA + 4)
    writeStatRecord(rec, s, dataLen)
    w.bytes(rec)
    if (dataLen > 0) w.bytes(bstrToBytes(s.code))
  })

  if (raw) w.bytes(raw.surplus)
  return w.toUint8Array()
}

/**
 * Exactly the BoardLen serializeBoard(board, mode) produces, computed without
 * serializing: 51 + 3R + 86 + 2 + sum(33 + owned code bytes) [+ surplus]
 * (01 §4.10, 04 §4.2). Never throws.
 */
export function boardByteSize(board: Board, mode: SaveMode = 'clean'): number {
  if (isOpaque(board)) return board.raw.block.length
  const raw = mode === 'preserve' ? board.raw : undefined
  const rle = originalRleIfUnchanged(board, raw)
  let size =
    BOARD_TITLE_SIZE + (rle ? rle.length : 3 * canonicalRunCount(board.elements, board.colors)) + BOARD_INFO_SIZE + 2
  for (const dataLen of dataLens(board.stats, mode)) size += STAT_SIZE + (dataLen > 0 ? dataLen : 0)
  if (raw) size += raw.surplus.length
  return size
}

export interface ParseBoardOptions {
  /** Board index, copied into every issue. */
  boardIndex?: number
}

export interface ParsedBoard {
  board: Board
  issues: FormatIssue[]
}

/**
 * Parses one board block (without its length prefix), exactly as
 * GAME.PAS › BoardOpen reads it, but bounded by the block: where BoardOpen
 * would read past its heap block, the board becomes opaque (`parseError`,
 * raw.block kept) with a best-effort decode. Never throws, never normalizes:
 * StatCount < 0 gives zero stats, binds keep k as read (bindIndex = -DataLen),
 * stats at (0,0) and element IDs > 53 are kept and reported.
 */
export function parseBoardBlock(block: Uint8Array, opts: ParseBoardOptions = {}): ParsedBoard {
  const issues: FormatIssue[] = []
  const add = (severity: IssueSeverity, code: string, message: string, stat?: number): void => {
    const issue: FormatIssue = { severity, code, message }
    if (opts.boardIndex !== undefined) issue.board = opts.boardIndex
    if (stat !== undefined) issue.stat = stat
    issues.push(issue)
  }

  const data = block.slice()
  let parseError: string | undefined
  const truncated = (detail: string): void => {
    parseError = `Board data is truncated: ${detail}. The board is kept unchanged (read-only) and written back byte for byte.`
    add('error', ISSUE.BOARD_TRUNCATED, parseError)
  }

  // Name: string[50].
  const rawTitle = data.slice(0, BOARD_TITLE_SIZE)
  const titleDecoded = decodePString(rawTitle, 0, BOARD_TITLE_CAPACITY)
  if (titleDecoded.overCapacity) {
    add(
      'error',
      ISSUE.STRING_TOO_LONG,
      `The board title's length byte is ${titleDecoded.length}, but the field holds ${BOARD_TITLE_CAPACITY} characters; ` +
        `ZZT would read past it. The first ${BOARD_TITLE_CAPACITY} characters are used.`,
    )
  }

  let elements: Uint8Array = new Uint8Array(BOARD_TILES)
  let colors: Uint8Array = new Uint8Array(BOARD_TILES)
  let rawRle: Uint8Array = new Uint8Array(0)
  let rawInfo: Uint8Array = new Uint8Array(0)
  let info = decodeBoardInfo(new Uint8Array(BOARD_INFO_SIZE))
  const stats: Stat[] = []
  let surplus: Uint8Array = new Uint8Array(0)
  let tilesDecoded = false

  parse: {
    if (data.length < BOARD_TITLE_SIZE) {
      truncated(`the board title needs ${BOARD_TITLE_SIZE} bytes but the block has ${data.length}`)
      break parse
    }
    let pos = BOARD_TITLE_SIZE

    // Tiles (BoardOpen's RLE loop).
    const rle = decodeRle(data, pos)
    elements = rle.elements
    colors = rle.colors
    rawRle = data.slice(pos, rle.end)
    pos = rle.end
    for (const issue of rle.issues) {
      if (issue.code !== ISSUE.RLE_TRUNCATED) add(issue.severity, issue.code, issue.message)
    }
    if (rle.truncated) {
      truncated(`the tile data ends after ${rle.tiles} of ${BOARD_TILES} tiles`)
      break parse
    }
    tilesDecoded = true

    // TBoardInfo.
    if (data.length - pos < BOARD_INFO_SIZE) {
      rawInfo = data.slice(pos)
      info = decodeBoardInfo(fixedCopy(rawInfo, BOARD_INFO_SIZE))
      truncated(`the board settings need ${BOARD_INFO_SIZE} bytes but only ${data.length - pos} are left`)
      break parse
    }
    rawInfo = data.slice(pos, pos + BOARD_INFO_SIZE)
    info = decodeBoardInfo(rawInfo)
    const message = decodePString(rawInfo, BI_MESSAGE, BOARD_MESSAGE_CAPACITY)
    if (message.overCapacity) {
      add(
        'error',
        ISSUE.STRING_TOO_LONG,
        `The board message's length byte is ${message.length}, but the field holds ${BOARD_MESSAGE_CAPACITY} characters; ` +
          `ZZT would read past it.`,
      )
    }
    pos += BOARD_INFO_SIZE

    // StatCount.
    if (data.length - pos < 2) {
      truncated('the stat count is missing')
      break parse
    }
    const statCount = readI16(data, pos)
    pos += 2
    if (statCount < 0) {
      add(
        'error',
        ISSUE.STAT_COUNT_NEGATIVE,
        `StatCount is ${statCount}, so ZZT loads no stats, not even the player; stat 0 keeps stale data from the previous board.`,
      )
    } else if (statCount > MAX_STAT) {
      add(
        'error',
        ISSUE.STAT_COUNT_OVER_LIMIT,
        `The board has ${statCount + 1} stats; ZZT allows at most ${MAX_STAT + 1} (StatCount <= ${MAX_STAT}). ` +
          (statCount > MAX_STAT + 1
            ? 'Loading it overwrites memory after Board.Stats.'
            : 'Every AddStat on this board fails.'),
      )
    }

    // Stats (BoardOpen: `for ix := 0 to Board.StatCount`).
    for (let i = 0; i <= statCount; i++) {
      if (data.length - pos < STAT_SIZE) {
        truncated(
          `stat ${i} of ${statCount + 1} needs ${STAT_SIZE} bytes but only ${data.length - pos} are left`,
        )
        break parse
      }
      const rec = data.slice(pos, pos + STAT_SIZE)
      pos += STAT_SIZE
      const { fields, dataLen } = decodeStatRecord(rec)
      let code = ''
      let bindIndex = 0
      let codeCut = 0
      if (dataLen > 0) {
        const avail = Math.min(dataLen, data.length - pos)
        code = bytesToBStr(data.subarray(pos, pos + avail))
        pos += avail
        codeCut = dataLen - avail
      } else if (dataLen < 0) {
        bindIndex = -dataLen
      }
      stats.push({ ...fields, code, bindIndex, raw: rec })
      checkStat(stats[i] as Stat, i, add)
      if (codeCut > 0) {
        truncated(
          `stat ${i}'s code length (DataLen) is ${dataLen} but only ${dataLen - codeCut} bytes are left in the block`,
        )
        break parse
      }
    }

    surplus = data.slice(pos)
    if (surplus.length > 0) {
      add(
        'info',
        ISSUE.BOARD_SURPLUS,
        `${surplus.length} byte(s) follow the last stat inside the board block. ZZT ignores them and drops them the next ` +
          `time it saves the board; preserve mode keeps them, clean export drops them.`,
      )
    }
  }

  if (tilesDecoded) checkTiles(elements, add)
  if (data.length > MAX_BOARD_BYTES) {
    add(
      'error',
      ISSUE.BOARD_TOO_LARGE,
      `The board is ${data.length} bytes; ZZT's save buffer (IoTmpBuf) holds ${MAX_BOARD_BYTES}. The board loads, but the ` +
        `next time ZZT saves or leaves it, memory is corrupted.`,
    )
  }

  const board: Board = {
    title: titleDecoded.value,
    elements,
    colors,
    info,
    stats,
    raw: { block: data, title: rawTitle, rle: rawRle, info: rawInfo, surplus },
  }
  if (parseError !== undefined) board.parseError = parseError
  return { board, issues }
}

type AddIssue = (severity: IssueSeverity, code: string, message: string, stat?: number) => void

function checkStat(s: Stat, i: number, add: AddIssue): void {
  if (s.x === 0 && s.y === 0 && i > 0) {
    // 'info', not 'warning': ZZT writes this stat itself and never trips on it. DisplayMessage removes any stat at
    // (0,0) before adding its own (GAME.PAS L1149–1161); BoardOpen never writes tile (0,0) (L216–268), so the stat
    // ticks only when that tile still holds a message timer (ELEMENTS.PAS ElementMessageTimerTick L62–78).
    // Stat 0 is never the timer: DisplayMessage only ever adds it as a new stat (AddStat, L1157), so a player at
    // (0,0) falls through to the out-of-board error below.
    add(
      'info',
      ISSUE.STAT_MESSAGE_TIMER,
      `Stat ${i} is at (0,0): the message-timer stat ZZT adds while a message flashes, saved with the board. ` +
        `It is harmless and does nothing useful in a world file; clean export removes it.`,
      i,
    )
  } else if (s.x < 1 || s.x > BOARD_WIDTH || s.y < 1 || s.y > BOARD_HEIGHT) {
    add(
      'error',
      ISSUE.STAT_OUT_OF_BOARD,
      `Stat ${i} is at (${s.x},${s.y}), outside the 60x25 board; ZZT would touch memory outside the tile grid.`,
      i,
    )
  }
  if (s.underElement > MAX_ELEMENT) {
    add(
      'error',
      ISSUE.ELEMENT_OUT_OF_RANGE,
      `Stat ${i} has Under element ${s.underElement}; only 0..${MAX_ELEMENT} exist, so the tile it leaves behind would crash ZZT.`,
      i,
    )
  } else if (s.underElement === ELEMENT_UNDEFINED_ID) {
    add('warning', ISSUE.ELEMENT_UNDEFINED, `Stat ${i} has Under element 46, which ZZT never defines.`, i)
  }
  if (s.bindIndex <= 0) return
  if (s.bindIndex === i) {
    add(
      'error',
      ISSUE.BIND_SELF,
      `Stat ${i} is bound to itself (DataLen = -${i}); it has no runnable code and ZZT may free a junk pointer later.`,
      i,
    )
  } else if (s.bindIndex > i) {
    add(
      'error',
      ISSUE.BIND_FORWARD,
      `Stat ${i} is bound to stat ${s.bindIndex}, which comes later; ZZT copies stale code from the previously loaded board.`,
      i,
    )
  }
}

function checkTiles(elements: Uint8Array, add: AddIssue): void {
  let bad = 0
  let firstBad = -1
  let undefinedCount = 0
  let firstUndefined = -1
  for (let i = 0; i < elements.length; i++) {
    const e = elements[i] ?? 0
    if (e > MAX_ELEMENT) {
      bad++
      if (firstBad < 0) firstBad = i
    } else if (e === ELEMENT_UNDEFINED_ID) {
      undefinedCount++
      if (firstUndefined < 0) firstUndefined = i
    }
  }
  const at = (i: number): string => `(${(i % BOARD_WIDTH) + 1},${Math.floor(i / BOARD_WIDTH) + 1})`
  if (bad > 0) {
    add(
      'error',
      ISSUE.ELEMENT_OUT_OF_RANGE,
      `${bad} tile(s) use an element ID above ${MAX_ELEMENT} (first at ${at(firstBad)}); ZZT indexes past its element ` +
        `table and is likely to crash.`,
    )
  }
  if (undefinedCount > 0) {
    add(
      'warning',
      ISSUE.ELEMENT_UNDEFINED,
      `${undefinedCount} tile(s) use element 46, which ZZT never defines (first at ${at(firstUndefined)}).`,
    )
  }
}
