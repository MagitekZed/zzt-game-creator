/**
 * Shared helpers and per-board memo caches for the validator. Boards are
 * immutable (model.ts), so derived facts can be cached by object identity.
 */

import { BOARD_TILES, BOARD_WIDTH, inBoard, resolveCode, tileIndex } from '../model'
import type { Board, Stat } from '../model'
import { E, getElement } from '../elements'
import { boardByteSize } from '../format'
import { analyzeCode } from '../oop/analyze'
import type { OopOp } from '../oop/analyze'
import type { Diagnostic, DiagnosticLocation, FixId, Severity } from './types'

/** Largest int16 (Turbo Pascal `integer`). */
export const INT16_MAX = 0x7fff

/** How the board checks report: the board index is added by checkBoard. */
export type AddDiagnostic = (
  rule: string,
  severity: Severity,
  message: string,
  explanation: string,
  location?: Omit<DiagnosticLocation, 'board'>,
  fixId?: FixId,
) => void

export function diag(
  rule: string,
  severity: Severity,
  message: string,
  explanation: string,
  location: DiagnosticLocation,
  fixId?: FixId,
): Diagnostic {
  const d: Diagnostic = { rule, severity, message, explanation, location }
  if (fixId !== undefined) d.fixId = fixId
  return d
}

/** "(x,y)" for messages. */
export function at(x: number, y: number): string {
  return `(${x},${y})`
}

/** Two-digit upper-case hex, for colour bytes in messages. */
export function hex2(n: number): string {
  return n.toString(16).toUpperCase().padStart(2, '0')
}

export function fmtBytes(n: number): string {
  return n.toLocaleString('en-US')
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** Element name for messages: the engine name, or the descriptive label for unnamed IDs. */
export function elementLabel(id: number): string {
  if (!Number.isInteger(id) || id < 0 || id > 255) return `element ${id}`
  return getElement(id).displayName
}

/** True when the byte is a valid ZZT 3.2 element (0..53; 46 included, E-ID-2 is separate). */
export function isValidElementId(id: number): boolean {
  return id >= 0 && id <= 53
}

export function elementUsesStatSafe(id: number): boolean {
  return isValidElementId(id) && getElement(id).cycle >= 0
}

// ---------------------------------------------------------------------------
// Statted elements without a stat (04 §5.4)
// ---------------------------------------------------------------------------

/** Stat-less tiles that reach Board.Stats[-1] destructively or uselessly: BLOCK (04 §5.4). Passage: P-PASS-1. */
export const NO_STAT_BLOCK: ReadonlySet<number> = new Set([E.SCROLL, E.PASSAGE, E.DUPLICATOR, E.BOMB, E.TRANSPORTER, E.OBJECT, E.SLIME])
/** Pushable creatures: a conveyor moving a stat-less one calls MoveStat(-1). BLOCK, expert → WARN (04 §5.4). */
export const NO_STAT_EXPERT: ReadonlySet<number> = new Set([E.BEAR, E.RUFFIAN, E.LION, E.TIGER])

/**
 * Severity of a statted element appearing without a stat (04 §5.4 table):
 * block for the Stats[-1] hazards, expert-overridable for pushable creatures,
 * warn for the inert ones (and the fake player / stat-less Monitor).
 */
export function statlessSeverity(e: number, expertSeverity: Severity): Severity {
  if (NO_STAT_BLOCK.has(e)) return 'block'
  if (NO_STAT_EXPERT.has(e)) return expertSeverity
  return 'warn'
}

export const STATS_MINUS_ONE =
  'In ZZT only tiles with a stat act. Element procedures look up the stat at their own position; with none there, GetStatIdAt returns -1 and they use Board.Stats[-1], the 33 bytes of memory just before the player\'s stat (04 §1, §5.4).'

/** Per-element explanation of a statted tile without a stat (04 §5.4 table, derived from ELEMENTS.PAS). */
export function missingStatEffect(e: number): string {
  switch (e) {
    case E.PLAYER:
      return 'It looks like the player but does nothing. Creatures attack it as if it were the player (the tile becomes empty and the attacker dies). Dangerous: a blink-wall ray hitting it loops DamageStat(-1) forever (memory corruption and a hang), and a conveyor turning next to it calls MoveStat(-1).'
    case E.MONITOR:
      return 'It is an invisible solid wall that ZZT-OOP cannot name.'
    case E.PASSAGE:
      return 'Touching it sends the player to the board number found in that garbage record, normally 0: the title screen (BoardPassageTeleport).'
    case E.SCROLL:
      return 'Touching it executes one byte of random memory as a program, punches a hole into the board\'s invisible edge and then removes "stat -1", which shifts every stat down one slot: catastrophic memory corruption (ElementScrollTouch, RemoveStat).'
    case E.DUPLICATOR:
      return 'It never ticks, so it never duplicates, and its glyph comes from garbage memory (ElementDuplicatorDraw).'
    case E.BOMB:
      return 'Touching it writes into the memory before the stat table and shows "Bomb activated!", but no fuse ever ticks; afterwards every stat-less bomb draws as "9" (ElementBombTouch).'
    case E.TRANSPORTER:
      return 'Its glyph is computed from garbage values, and touching it does nothing: it acts as a wall (ElementTransporterDraw/Move).'
    case E.OBJECT:
      return 'It draws a blank glyph, never runs a program, and touching or shooting it sends TOUCH or SHOT to stat 1 instead, even when stat 1 is locked (ElementObjectTouch, OopSend).'
    case E.SLIME:
      return 'Touching it calls DamageStat(-1), which removes "stat -1" and shifts every stat down one slot: catastrophic memory corruption (ElementSlimeTouch, RemoveStat).'
    case E.BEAR:
    case E.RUFFIAN:
    case E.LION:
    case E.TIGER:
      return 'It is an inert statue that still hurts the player on contact. It is pushable, so a conveyor turning it calls MoveStat(-1) and corrupts memory (ElementConveyorTick; pushers move stat-less tiles safely).'
    case E.STAR:
      return 'It never moves; it still changes colour and hurts the player on contact.'
    case E.CONVEYOR_CW:
    case E.CONVEYOR_CCW:
      return 'It is drawn animated but never moves anything: only stats tick.'
    case E.BULLET:
      return 'It never moves; touching it hurts the player.'
    case E.BLINK_WALL:
      return 'It never fires its ray: only stats tick.'
    case E.PUSHER:
      return 'It never pushes; its arrow is drawn from garbage values.'
    case E.CENTIPEDE_HEAD:
    case E.CENTIPEDE_SEGMENT:
      return 'It never moves; touching it hurts the player and erases the tile.'
    default:
      return 'It never acts: only stats tick.'
  }
}

// ---------------------------------------------------------------------------
// Stat grid: GetStatIdAt for every cell at once
// ---------------------------------------------------------------------------

export interface StatGrid {
  /** GAME.PAS GetStatIdAt per cell: the lowest stat index there, -1 when none. */
  readonly lowest: Int16Array
  /** Number of stats per cell. */
  readonly count: Uint8Array
}

const gridCache = new WeakMap<Board, StatGrid>()

export function statGrid(board: Board): StatGrid {
  let g = gridCache.get(board)
  if (g !== undefined) return g
  const lowest = new Int16Array(BOARD_TILES).fill(-1)
  const count = new Uint8Array(BOARD_TILES)
  board.stats.forEach((s, i) => {
    const ti = tileIndex(s.x, s.y)
    if (ti < 0) return
    if ((lowest[ti] as number) < 0) lowest[ti] = i
    count[ti] = Math.min(255, (count[ti] as number) + 1)
  })
  g = { lowest, count }
  gridCache.set(board, g)
  return g
}

/**
 * The element whose behaviour a stat has. Normally its tile's element
 * (GAME.PAS GamePlayLoop ticks `ElementDefs[Board.Tiles[X][Y].Element]`).
 * Exception: a stat sharing the player's cell while stat 0's Under is a
 * statted element (the passage a player arrived on, BoardPassageTeleport
 * L1341–1345 + MoveStat) is that element again as soon as the player steps off.
 * Returns -1 for stats outside the playfield.
 */
export function statElement(board: Board, i: number): number {
  const s = board.stats[i]
  if (s === undefined || !inBoard(s.x, s.y)) return -1
  const tile = board.elements[tileIndex(s.x, s.y)] as number
  if (i > 0 && tile === E.PLAYER) {
    const p = board.stats[0]
    if (p !== undefined && p.x === s.x && p.y === s.y && elementUsesStatSafe(p.underElement)) return p.underElement
  }
  return tile
}

/** True for a stat that the engine itself parks under the player: stat k > 0 in stat 0's cell with stat 0's Under = that stat's element. */
export function isHiddenUnderPlayer(board: Board, i: number): boolean {
  if (i === 0) return false
  const s = board.stats[i]
  const p = board.stats[0]
  if (s === undefined || p === undefined || !inBoard(s.x, s.y)) return false
  return p.x === s.x && p.y === s.y && elementUsesStatSafe(p.underElement)
}

// ---------------------------------------------------------------------------
// Cached per-board facts
// ---------------------------------------------------------------------------

const sizeCache = new WeakMap<Board, number>()

/** boardByteSize(board, 'clean'), memoized: the BoardLen ZZT's next BoardClose writes (04 §4.2). */
export function cleanBoardSize(board: Board): number {
  let n = sizeCache.get(board)
  if (n === undefined) {
    n = boardByteSize(board, 'clean')
    sizeCache.set(board, n)
  }
  return n
}

export interface PassageTile {
  readonly x: number
  readonly y: number
  readonly color: number
}

const passageCache = new WeakMap<Board, readonly PassageTile[]>()

/**
 * Passage tiles of a board in the order GAME.PAS BoardPassageTeleport
 * (L1333–1339) scans them: `for ix := 1 to BOARD_WIDTH do for iy := 1 to
 * BOARD_HEIGHT` (column-major). The last match wins.
 */
export function passageTiles(board: Board): readonly PassageTile[] {
  let list = passageCache.get(board)
  if (list !== undefined) return list
  const found: PassageTile[] = []
  for (let ti = 0; ti < BOARD_TILES; ti++) {
    if (board.elements[ti] === E.PASSAGE) {
      found.push({ x: (ti % BOARD_WIDTH) + 1, y: Math.floor(ti / BOARD_WIDTH) + 1, color: board.colors[ti] as number })
    }
  }
  found.sort((a, b) => a.x - b.x || a.y - b.y)
  list = Object.freeze(found)
  passageCache.set(board, list)
  return list
}

const torchCache = new WeakMap<Board, boolean>()

/**
 * Heuristic for R-DARK-2: the board holds a Torch tile, or some program on it
 * mentions TORCH (#give torches, #put … torch, …).
 */
export function boardHasTorchSource(board: Board): boolean {
  let v = torchCache.get(board)
  if (v !== undefined) return v
  v = board.elements.includes(E.TORCH) || board.stats.some((s) => /torch/i.test(s.code))
  torchCache.set(board, v)
  return v
}

/**
 * Whether one ZZT-OOP instruction (as the engine tokenises it, core/oop/analyze) creates a lasting passage: #put,
 * #become or the second kind of #change placing PASSAGE. OopPlaceTile gives the new stat StatTemplateDefault, so
 * P3 = 0 and the passage leads to the title screen (OOP.PAS L407–436; GAME.PAS L102–106). Words after the command
 * do not matter: ZZT skips the rest of the line (OOP.PAS L812–813). Not counted: a #change whose first kind is a
 * passage too, which only recolours the passages it matches (OopPlaceTile sets just the colour when the element is
 * unchanged and adds no stat, OOP.PAS L426–431; lint L54 agrees); a #put whose direction is always (0,0) (Bad #PUT,
 * OOP.PAS L742–744); and #become in a scroll, whose new stat is removed straight away (ELEMENTS.PAS
 * ElementScrollTouch L1036–1039; 03 §13.5, lint L95).
 */
function createsPassage(op: OopOp, inScroll: boolean): boolean {
  if (op.type !== 'command' || op.failed) return false
  const [k1, k2] = op.kinds ?? []
  switch (op.command) {
    case 'PUT':
      return k1?.elementId === E.PASSAGE && op.direction?.valid === true && op.direction.zero !== 'always'
    case 'BECOME':
      return k1?.elementId === E.PASSAGE && !inScroll
    case 'CHANGE':
      return k2?.elementId === E.PASSAGE && k1 !== undefined && k1.elementId !== null && k1.elementId !== E.PASSAGE
    default:
      return false
  }
}

const titleEntryCache = new WeakMap<Board, boolean>()

/**
 * True when this board can send the player to board 0: a passage stat with destination 0 (GAME.PAS
 * BoardPassageTeleport L1321–1352 → BoardChange(P3)), or a program that can create a passage (which leads to 0, see
 * createsPassage). Every stat counts with the code it runs (its own or the bound code), so a #become shared by a
 * scroll and an object counts for the object. Exits cannot: a NeighborBoards value of 0 means "no exit"
 * (ELEMENTS.PAS ElementBoardEdgeTouch).
 */
export function boardEntersTitle(board: Board): boolean {
  let v = titleEntryCache.get(board)
  if (v !== undefined) return v
  const player = board.stats[0]
  const ops = new Map<string, readonly OopOp[]>()
  v = board.stats.some((s, i) => {
    if (i === 0) return false
    const t = inBoard(s.x, s.y) ? tileIndex(s.x, s.y) : -1
    const tile = t < 0 ? undefined : board.elements[t]
    if (s.p3 === 0 && t >= 0) {
      const underPlayer = tile === E.PLAYER && player !== undefined && player.x === s.x && player.y === s.y && player.underElement === E.PASSAGE
      if (tile === E.PASSAGE || underPlayer) return true
    }
    const code = resolveCode(board, i)
    if (!/passage/i.test(code)) return false
    let list = ops.get(code)
    if (!list) ops.set(code, (list = analyzeCode(code).ops))
    return list.some((op) => createsPassage(op, tile === E.SCROLL))
  })
  titleEntryCache.set(board, v)
  return v
}

/** The 33-byte record's pointer fields (01 §1.1): Data 17..20, unk1 25..28, unk2 29..32. */
export const STAT_DATA_PTR = 17
export const STAT_UNK_PTRS = 25
export const STAT_DATA_LEN = 23

function rawI16(raw: Uint8Array, at: number): number {
  const v = (raw[at] ?? 0) | ((raw[at + 1] ?? 0) << 8)
  return v >= 0x8000 ? v - 0x10000 : v
}

/**
 * True when the preserve writer would emit non-zero pointer bytes for this
 * stat (04 S-CODE-5). Mirrors format/board.ts serializeBoard: the Data pointer
 * is zeroed when the stat no longer has code but the original record did.
 */
export function statHasPointerJunk(s: Stat): boolean {
  const raw = s.raw
  if (raw === undefined) return false
  for (let k = STAT_UNK_PTRS; k < STAT_UNK_PTRS + 8; k++) if ((raw[k] ?? 0) !== 0) return true
  const dataLen = s.bindIndex > 0 ? -s.bindIndex : s.code.length
  if (dataLen === 0 && rawI16(raw, STAT_DATA_LEN) !== 0) return false
  for (let k = STAT_DATA_PTR; k < STAT_DATA_PTR + 4; k++) if ((raw[k] ?? 0) !== 0) return true
  return false
}

/** A copy of `s` whose preserve-mode record has zeroed pointer fields (Data, unk1, unk2); the semantic fields are untouched. */
export function withZeroPointers(s: Stat): Stat {
  if (s.raw === undefined) return s
  const raw = s.raw.slice()
  raw.fill(0, STAT_DATA_PTR, STAT_DATA_PTR + 4)
  raw.fill(0, STAT_UNK_PTRS, STAT_UNK_PTRS + 8)
  return { ...s, raw }
}

/** "a"/"an" + word, for element names in messages ("an Object", "a Lion"). */
export function article(word: string): string {
  return `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`
}
