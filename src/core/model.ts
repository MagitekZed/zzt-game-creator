/**
 * Core document model for ZZT 3.2 worlds.
 *
 * Source of truth for every constant and field: the Reconstruction of ZZT
 * (GAMEVARS.PAS, GAME.PAS) as documented in docs/research/01-file-format.md.
 *
 * Design rules (see docs/DESIGN.md):
 * - The model is IMMUTABLE by convention. Never mutate a World, Board, Stat or
 *   their arrays in place; operations return new objects (structural sharing).
 *   Uint8Arrays held by a model object must never be written after the object
 *   is published.
 * - Every value that can appear in a file must be representable, even when it
 *   is invalid for the engine (element 200, boolean byte 7, forward #bind…).
 *   The validator reports problems; the parser never normalizes.
 * - "raw" fields keep the original file bytes so that "preserve" saving can
 *   write untouched data back byte-for-byte (01-file-format.md §10.1). The
 *   writer starts from the raw bytes and overlays the semantic fields; a field
 *   whose value equals the value decoded from raw leaves the raw bytes alone.
 *   Code that creates new records simply omits raw (zeros are used).
 */

/**
 * A CP437 byte string: every UTF-16 code unit holds one byte value 0..255.
 * Use cp437.ts to convert to/from displayable Unicode. Never store Unicode
 * text in a ByteString.
 */
export type ByteString = string

// ---------------------------------------------------------------------------
// Engine constants (GAMEVARS.PAS)
// ---------------------------------------------------------------------------

export const BOARD_WIDTH = 60
export const BOARD_HEIGHT = 25
export const BOARD_TILES = BOARD_WIDTH * BOARD_HEIGHT // 1500

/** Highest stat index (StatCount <= 150), so at most 151 stats including the player. */
export const MAX_STAT = 150
export const MAX_STATS_INCLUDING_PLAYER = MAX_STAT + 1
/** Highest board index, so at most 101 boards (0 = title screen). */
export const MAX_BOARD = 100
export const MAX_BOARDS = MAX_BOARD + 1
export const MAX_FLAG = 10
export const MAX_ELEMENT = 53

/** Serialized board size limit (BoardLen, excluding its 2-byte prefix): IoTmpBuf is 20,000 bytes. */
export const MAX_BOARD_BYTES = 20000

export const WORLD_HEADER_SIZE = 512
export const WORLD_INFO_SIZE = 275
export const BOARD_INFO_SIZE = 86
export const STAT_SIZE = 33
export const BOARD_TITLE_SIZE = 51 // string[50]

export const WORLD_NAME_CAPACITY = 20
export const FLAG_CAPACITY = 20
export const BOARD_TITLE_CAPACITY = 50
export const BOARD_MESSAGE_CAPACITY = 58

/** Neighbour board order in BoardInfo.NeighborBoards. */
export const EXIT_NORTH = 0
export const EXIT_SOUTH = 1
export const EXIT_WEST = 2
export const EXIT_EAST = 3

/** Key order in WorldInfo.Keys[1..7]. */
export const KEY_NAMES = ['Blue', 'Green', 'Cyan', 'Red', 'Purple', 'Yellow', 'White'] as const

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------

export interface World {
  /**
   * 'zzt32': first int16 is -1, BoardCount at offset 2, WorldInfo at 4 (the only layout we create).
   * 'legacy': first int16 >= 0 is BoardCount, WorldInfo at offset 2 (read; preserved on preserve-save).
   */
  headerFormat: 'zzt32' | 'legacy'
  info: WorldInfo
  /** boards[0] is the title screen. Length 1..101 for a valid world. */
  boards: Board[]
  /** Original 512 header bytes (preserve mode). */
  rawHeader?: Uint8Array
  /** Bytes after the last board; ZZT ignores them (preserve mode keeps them). */
  trailing?: Uint8Array
}

export interface WorldInfo {
  ammo: number // int16
  gems: number // int16 (its high byte aliases Keys[0], the black-key quirk)
  /** Keys[1..7] raw boolean bytes, order KEY_NAMES. Non-zero = held. Length 7. */
  keys: number[]
  health: number // int16
  /** Starting board for a .ZZT (play begins here when P is pressed). */
  currentBoard: number // int16
  torches: number // int16
  torchTicks: number // int16
  energizerTicks: number // int16
  unk1: number // int16, unused by the engine
  score: number // int16
  /** Must equal the file stem (<= 8 chars, [A-Z0-9-]) because ZZT reloads the world by this name. */
  name: ByteString
  /** Exactly MAX_FLAG entries; '' = empty slot. */
  flags: ByteString[]
  boardTimeSec: number // int16
  boardTimeHsec: number // int16
  /** Raw boolean byte. 0 for a .ZZT, non-zero for a .SAV. */
  isSave: number
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

export interface Board {
  title: ByteString
  /**
   * Tile element IDs, row-major: index = (y - 1) * BOARD_WIDTH + (x - 1) for
   * 1-based x 1..60, y 1..25. Length BOARD_TILES. Never mutate.
   */
  elements: Uint8Array
  /** Tile colours (for text elements 47..53 this byte is the CP437 character). Same indexing. */
  colors: Uint8Array
  info: BoardInfo
  /** stats[0] is the player. Length 1..151 for a valid board. */
  stats: Stat[]
  /** Original bytes for preserve-mode saving; absent for boards created in the editor. */
  raw?: BoardRaw
  /**
   * Set when the board block could not be decoded (e.g. truncated). The board
   * is then opaque: the editor must not edit it, and every writer outputs
   * raw.block verbatim. elements/colors/stats hold a best-effort decode.
   */
  parseError?: string
}

export interface BoardRaw {
  /** The whole board block exactly as read (excluding the int16 length prefix). */
  block: Uint8Array
  /** Original 51 title bytes (string[50] including junk tail). */
  title: Uint8Array
  /** Original RLE bytes (may be non-canonical: Count 0, short runs, overshoot). */
  rle: Uint8Array
  /** Original 86 board-info bytes. */
  info: Uint8Array
  /** Bytes inside the block after the last stat/code; ignored by ZZT. */
  surplus: Uint8Array
}

export interface BoardInfo {
  /** 0 = player cannot shoot; default 255. */
  maxShots: number // byte
  isDark: number // raw boolean byte
  /** NeighborBoards[0..3] in order N, S, W, E (EXIT_* constants). 0 = no exit. Length 4. */
  exits: number[]
  reenterWhenZapped: number // raw boolean byte
  /** Transient in-game message; editors write ''. */
  message: ByteString
  startPlayerX: number // byte
  startPlayerY: number // byte
  /** 0 = no time limit. */
  timeLimitSec: number // int16
}

// ---------------------------------------------------------------------------
// Stat
// ---------------------------------------------------------------------------

export interface Stat {
  /** 1-based column 1..60 (0 only for the in-game message timer). */
  x: number // byte
  /** 1-based row 1..25. */
  y: number // byte
  stepX: number // int16
  stepY: number // int16
  /** Tick period; 0 = never ticks. */
  cycle: number // int16
  p1: number // byte
  p2: number // byte
  p3: number // byte
  /** Centipede follower stat index, -1 = none. */
  follower: number // int16
  /** Centipede leader stat index, -1 = none. */
  leader: number // int16
  underElement: number // byte
  underColor: number // byte
  /** ZZT-OOP instruction pointer; -1 = halted. */
  dataPos: number // int16
  /**
   * Code owned by this stat: CP437 bytes, lines separated by CR (0x0D).
   * '' when the stat has no code of its own (DataLen = 0) or is bound.
   */
  code: ByteString
  /**
   * 0 = not bound. k >= 1: shares the code of stat k, written as DataLen = -k.
   * Valid only when 1 <= k < own index (the validator checks).
   */
  bindIndex: number
  /** Original 33 bytes (pointer junk, unk1/unk2) for preserve mode. */
  raw?: Uint8Array
  /**
   * Editor identity of this stat (src/state/identity.ts): an opaque token,
   * unique in the live document, that stays with the stat through every edit
   * so editor metadata (ignored findings, line suppressions, code tabs, the
   * inspected stat) can name the stat instead of its index. Never serialized
   * (the format writers read named fields only) and never read by format,
   * validate, oop or render. Object spreads keep it; core never invents one.
   */
  readonly id?: string
  /**
   * Editor identity of the program this stat owns (code owners only:
   * `bindIndex` 0). Core moves it with the code when a bind group's code
   * passes to another member (binds.takeProgram) and drops it when the stat
   * starts a new program or becomes a bound member (binds.dropProgram).
   */
  readonly pid?: string
}

// ---------------------------------------------------------------------------
// Small helpers that every module may use
// ---------------------------------------------------------------------------

/** Tile array index for 1-based coordinates, or -1 when outside the 60x25 playfield. */
export function tileIndex(x: number, y: number): number {
  if (x < 1 || x > BOARD_WIDTH || y < 1 || y > BOARD_HEIGHT) return -1
  return (y - 1) * BOARD_WIDTH + (x - 1)
}

export function inBoard(x: number, y: number): boolean {
  return x >= 1 && x <= BOARD_WIDTH && y >= 1 && y <= BOARD_HEIGHT
}

/** The code a stat actually runs: its own, or the code of the stat it is bound to (following earlier binds). */
export function resolveCode(board: Board, statIndex: number): ByteString {
  let i = statIndex
  for (let guard = 0; guard <= MAX_STAT + 1; guard++) {
    const s = board.stats[i]
    if (!s) return ''
    if (s.bindIndex <= 0) return s.code
    if (s.bindIndex >= i) return '' // forward or self bind: the engine reads garbage; treat as no code
    i = s.bindIndex
  }
  return ''
}
