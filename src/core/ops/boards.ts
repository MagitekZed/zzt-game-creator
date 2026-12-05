/**
 * World-level board operations: add, duplicate, delete, reorder, import,
 * and board exits (DESIGN §3.8; 04 §7; UI-SPEC §13.2).
 *
 * Board references in a world (04 §7, 02 §8):
 * - `info.exits[0..3]` (NeighborBoards, order N S W E): 0 = no exit, so board
 *   0 can never be an exit destination (ELEMENTS.PAS ElementBoardEdgeTouch);
 * - a passage stat's P3 (GAME.PAS BoardPassageTeleport:
 *   `BoardChange(Board.Stats[GetStatIdAt(x, y)].P3)`): 0 = the title screen,
 *   a real destination;
 * - `World.info.currentBoard`, the starting board of a .ZZT (04 W-HDR-2).
 * A reference past the last board makes BoardOpen reopen the current board
 * (04 B-INFO-4, P-PASS-2); the operations here keep such values out of range.
 */

import { MAX_BOARD, MAX_BOARDS, tileIndex } from '../model'
import type { Board, Stat, World } from '../model'
import { E } from '../elements'
import { createBoard } from '../create'
import { assertRange } from './args'

export type BoardRefKind = 'exit' | 'passage' | 'startBoard'

export interface BoardRef {
  readonly kind: BoardRefKind
  /** Board holding the reference (index in the resulting world); -1 for the world's starting board. */
  readonly board: number
  /** 'exit': EXIT_NORTH (0), EXIT_SOUTH (1), EXIT_WEST (2) or EXIT_EAST (3). */
  readonly dir?: number
  /** 'passage': the passage's stat index and position. */
  readonly stat?: number
  readonly x?: number
  readonly y?: number
  /** Value before the operation. */
  readonly from: number
  /** Value after the operation (equal to `from` for an unfixable reference). */
  readonly to: number
}

export interface BoardOpReport {
  /** Every reference whose value changed (renumbered or cleared). */
  readonly changed: readonly BoardRef[]
  /** References that pointed at a deleted board (subset of `changed`): exits and the start board become 0, passages 0 or the chosen board. */
  readonly cleared: readonly BoardRef[]
  /**
   * References inside read-only (undecodable) boards that should have changed
   * but cannot be edited: such boards are written back byte for byte.
   */
  readonly unfixable: readonly BoardRef[]
}

export type BoardOpResult =
  | { readonly ok: true; readonly world: World; readonly index: number; readonly report: BoardOpReport }
  | { readonly ok: false; readonly error: string }

const EMPTY_BOARD_REPORT: BoardOpReport = Object.freeze({ changed: [], cleared: [], unfixable: [] })

/**
 * Indices of the passage stats of a board, whose P3 is a board reference:
 * every stat (index >= 1) on a Passage tile, plus a stat sharing stat 0's
 * cell when the player stands on a passage (stat 0's Under is Passage; this
 * happens after a passage teleport, BoardPassageTeleport).
 */
export function passageStats(board: Board): number[] {
  const result: number[] = []
  const player = board.stats[0]
  board.stats.forEach((s, i) => {
    if (i === 0) return
    const element = board.elements[tileIndex(s.x, s.y)]
    if (element === E.PASSAGE) result.push(i)
    else if (
      element === E.PLAYER &&
      player !== undefined &&
      player.x === s.x &&
      player.y === s.y &&
      player.underElement === E.PASSAGE
    ) {
      result.push(i)
    }
  })
  return result
}

interface Site {
  readonly kind: BoardRefKind
  readonly board: number
  readonly dir?: number
  readonly stat?: number
  readonly x?: number
  readonly y?: number
  readonly value: number
}

function sitesOf(board: Board, bi: number): Site[] {
  const sites: Site[] = []
  board.info.exits.forEach((value, dir) => sites.push({ kind: 'exit', board: bi, dir, value }))
  for (const i of passageStats(board)) {
    const s = board.stats[i] as Stat
    sites.push({ kind: 'passage', board: bi, stat: i, x: s.x, y: s.y, value: s.p3 })
  }
  return sites
}

/**
 * Every board reference in the world whose value is `target` (all of them
 * when `target` is omitted): exits, passages and the starting board. Exits
 * with value 0 ("no exit") are not listed.
 */
export function findBoardReferences(world: World, target?: number): BoardRef[] {
  const refs: BoardRef[] = []
  const add = (s: Site): void => {
    if (s.kind === 'exit' && s.value === 0) return
    if (target !== undefined && s.value !== target) return
    const { value, ...rest } = s
    refs.push({ ...rest, from: value, to: value })
  }
  world.boards.forEach((b, bi) => sitesOf(b, bi).forEach(add))
  add({ kind: 'startBoard', board: -1, value: world.info.currentBoard })
  return refs
}

type RefMap = (value: number, kind: BoardRefKind) => { readonly to: number; readonly cleared?: boolean }

/** Applies `map` to every board reference of `boards` (already in their new order) and to the starting board. */
function remapReferences(world: World, boards: Board[], map: RefMap): { world: World; report: BoardOpReport } {
  const changed: BoardRef[] = []
  const cleared: BoardRef[] = []
  const unfixable: BoardRef[] = []
  const record = (s: Site, to: number, wasCleared: boolean, fixable: boolean): void => {
    const { value, ...rest } = s
    const ref: BoardRef = { ...rest, from: value, to: fixable ? to : value }
    if (!fixable) {
      unfixable.push(ref)
      return
    }
    changed.push(ref)
    if (wasCleared) cleared.push(ref)
  }
  const out = boards.map((board, bi) => {
    const opaque = board.parseError !== undefined
    let exits: number[] | undefined
    let stats: Stat[] | undefined
    for (const site of sitesOf(board, bi)) {
      const r = map(site.value, site.kind)
      const to = Math.min(Math.max(r.to, 0), 255) // exits and P3 are bytes
      if (to === site.value) continue
      record(site, to, r.cleared === true, !opaque)
      if (opaque) continue
      if (site.kind === 'exit') {
        exits ??= board.info.exits.slice()
        exits[site.dir as number] = to
      } else {
        stats ??= board.stats.slice()
        const i = site.stat as number
        stats[i] = { ...(stats[i] as Stat), p3: to }
      }
    }
    if (exits === undefined && stats === undefined) return board
    return {
      ...board,
      info: exits === undefined ? board.info : { ...board.info, exits },
      stats: stats ?? board.stats,
    }
  })
  let info = world.info
  const start = map(world.info.currentBoard, 'startBoard')
  if (start.to !== world.info.currentBoard) {
    record({ kind: 'startBoard', board: -1, value: world.info.currentBoard }, start.to, start.cleared === true, true)
    info = { ...world.info, currentBoard: start.to }
  }
  return { world: { ...world, info, boards: out }, report: { changed, cleared, unfixable } }
}

function tooManyBoards(): { ok: false; error: string } {
  return {
    ok: false,
    // EDITOR.PAS EditorAppendBoard: `if World.BoardCount < MAX_BOARD`.
    error: `A world can hold at most ${MAX_BOARDS} boards: the title screen and ${MAX_BOARD} more. More would corrupt ZZT's memory when the world loads.`,
  }
}

/**
 * Inserts a board at `atIndex` (default: append, like EditorAppendBoard;
 * 1..length, never before the title screen). Every reference >= atIndex,
 * including those in the inserted board, is incremented, so all links keep
 * pointing at the same boards (out-of-range values stay out of range).
 * The default board is BoardCreate's (createBoard) with an empty title.
 * Refused at MAX_BOARDS (101).
 */
export function addBoard(world: World, board: Board = createBoard(), atIndex: number = world.boards.length): BoardOpResult {
  const len = world.boards.length
  assertRange(atIndex, 1, len, 'atIndex')
  if (len >= MAX_BOARDS) return tooManyBoards()
  const boards = [...world.boards.slice(0, atIndex), board, ...world.boards.slice(atIndex)]
  const { world: out, report } = remapReferences(world, boards, (v) => ({ to: v >= atIndex ? v + 1 : v }))
  return { ok: true, world: out, index: atIndex, report }
}

/**
 * Inserts a copy of board `index` (default right after it). Per UI-SPEC
 * §13.2 the copy's exits are cleared (avoiding one-way links) unless
 * `keepExits`; passages are kept. The copy keeps the original's raw bytes
 * for preserve-mode saving.
 */
export function duplicateBoard(
  world: World,
  index: number,
  opts: { readonly atIndex?: number; readonly keepExits?: boolean } = {},
): BoardOpResult {
  assertRange(index, 0, world.boards.length - 1, 'board index')
  const src = world.boards[index] as Board
  const clearExits = opts.keepExits !== true && src.info.exits.some((e) => e !== 0)
  const opaque = src.parseError !== undefined
  const copy = clearExits && !opaque ? { ...src, info: { ...src.info, exits: [0, 0, 0, 0] } } : src
  const result = addBoard(world, copy, opts.atIndex ?? index + 1)
  if (!result.ok || !clearExits || !opaque) return result
  const at = result.index
  const stuck: BoardRef[] = src.info.exits.flatMap((value, dir) =>
    value === 0 ? [] : [{ kind: 'exit' as const, board: at, dir, from: value, to: value }],
  )
  return { ...result, report: { ...result.report, unfixable: [...result.report.unfixable, ...stuck] } }
}

/**
 * Deletes board `index` (board 0, the title screen, cannot be deleted).
 * References to it are cleared and listed in `report.cleared`: exits become
 * 0 (no exit), the starting board becomes 0, passages become
 * `opts.redirectPassagesTo` (a board index of the world before deletion;
 * default 0 = the title screen). References to later boards are decremented.
 */
export function deleteBoard(world: World, index: number, opts: { readonly redirectPassagesTo?: number } = {}): BoardOpResult {
  const len = world.boards.length
  assertRange(index, 0, len - 1, 'board index')
  if (index === 0) return { ok: false, error: 'Board 0 is the title screen; a world always has one, so it cannot be deleted.' }
  const redirect = opts.redirectPassagesTo ?? 0
  assertRange(redirect, 0, len - 1, 'redirectPassagesTo')
  if (redirect === index) throw new RangeError('redirectPassagesTo cannot be the board being deleted')
  const shift = (v: number): number => (v > index ? v - 1 : v)
  const boards = world.boards.filter((_, i) => i !== index)
  const { world: out, report } = remapReferences(world, boards, (v, kind) =>
    v === index ? { to: kind === 'passage' ? shift(redirect) : 0, cleared: true } : { to: shift(v) },
  )
  return { ok: true, world: out, index, report }
}

/**
 * Moves board `from` to position `to` (both >= 1: the title screen stays
 * board 0); the boards in between shift by one. Every reference is
 * renumbered to follow its board.
 */
export function moveBoard(world: World, from: number, to: number): BoardOpResult {
  const len = world.boards.length
  assertRange(from, 0, len - 1, 'from')
  assertRange(to, 0, len - 1, 'to')
  if (from === 0 || to === 0) return { ok: false, error: 'Board 0 is the title screen and must stay first.' }
  if (from === to) return { ok: true, world, index: to, report: EMPTY_BOARD_REPORT }
  const boards = world.boards.slice()
  const [moved] = boards.splice(from, 1)
  boards.splice(to, 0, moved as Board)
  const map = (v: number): number => {
    if (v === from) return to
    if (from < to && v > from && v <= to) return v - 1
    if (from > to && v >= to && v < from) return v + 1
    return v
  }
  const { world: out, report } = remapReferences(world, boards, (v) => ({ to: map(v) }))
  return { ok: true, world: out, index: to, report }
}

/**
 * Makes board `index` the title screen by swapping it with board 0 (UI-SPEC
 * §13.2 "Use another board as title screen…"). ZZT has no other notion of a
 * title screen: it is simply board 0 of the file (GAME.PAS GameTitleLoop:
 * `BoardChange(0)`, with the Monitor as stat 0's element). Every reference
 * follows its board: passages (P3) and the starting board that pointed at 0
 * now point at `index` and vice versa.
 *
 * Exits are the exception: exit value 0 means "no exit"
 * (ELEMENTS.PAS ElementBoardEdgeTouch), so no exit can lead to the new board
 * 0. Exits that led to board `index` become 0 and are listed in
 * `report.cleared` (and `report.changed`) so the UI can tell the user which
 * edges lost their destination; exits that were 0 stay "no exit". The
 * result's `index` is 0, where the chosen board now is; the old title screen
 * is at `index`. References inside read-only boards are listed in
 * `report.unfixable`, as for moveBoard.
 */
export function swapTitleBoard(world: World, index: number): BoardOpResult {
  const len = world.boards.length
  assertRange(index, 0, len - 1, 'board index')
  if (index === 0) return { ok: true, world, index: 0, report: EMPTY_BOARD_REPORT }
  const boards = world.boards.slice()
  boards[0] = world.boards[index] as Board
  boards[index] = world.boards[0] as Board
  const { world: out, report } = remapReferences(world, boards, (v, kind) => {
    if (kind === 'exit') return v === index ? { to: 0, cleared: true } : { to: v }
    return { to: v === 0 ? index : v === index ? 0 : v }
  })
  return { ok: true, world: out, index: 0, report }
}

export type ExitResult =
  | {
      readonly ok: true
      readonly world: World
      /** The exit's value before. */
      readonly previous: number
      /** With `reciprocal`: the reverse exit's value before (undefined when none was set). */
      readonly previousReverse?: number
    }
  | { readonly ok: false; readonly error: string }

/** N <-> S, W <-> E. */
export function oppositeExit(dir: number): number {
  assertRange(dir, 0, 3, 'exit direction')
  return dir ^ 1
}

function readOnlyError(i: number): { ok: false; error: string } {
  return { ok: false, error: `Board ${i} could not be decoded and is read-only, so its exits cannot be changed.` }
}

/**
 * Sets board `board`'s exit in direction `dir` (EXIT_NORTH..EXIT_EAST) to
 * `target` (0 = no exit; 1..last board; the board itself makes the player
 * wrap to the opposite edge, 04 P-EXIT). With `reciprocal`, the target's
 * opposite exit is set back to `board` (KevEdit's `*`; 04 P-EXIT-2), which
 * needs `board` >= 1 because exit value 0 means "no exit".
 */
export function setExit(
  world: World,
  board: number,
  dir: number,
  target: number,
  opts: { readonly reciprocal?: boolean } = {},
): ExitResult {
  const len = world.boards.length
  assertRange(board, 0, len - 1, 'board index')
  assertRange(dir, 0, 3, 'exit direction')
  assertRange(target, 0, len - 1, 'exit target')
  const b = world.boards[board] as Board
  if (b.parseError !== undefined) return readOnlyError(board)
  const reciprocal = opts.reciprocal === true && target !== 0
  if (reciprocal) {
    if (board === 0) return { ok: false, error: 'No exit can lead to board 0 (exit value 0 means "no exit"), so a reverse exit cannot be made.' }
    if ((world.boards[target] as Board).parseError !== undefined) return readOnlyError(target)
  }
  const boards = world.boards.slice()
  const previous = b.info.exits[dir] ?? 0
  const setOne = (i: number, d: number, value: number): void => {
    const cur = boards[i] as Board
    const exits = cur.info.exits.slice()
    exits[d] = value
    boards[i] = { ...cur, info: { ...cur.info, exits } }
  }
  setOne(board, dir, target)
  let previousReverse: number | undefined
  if (reciprocal) {
    const back = oppositeExit(dir)
    const before = (boards[target] as Board).info.exits[back] ?? 0
    previousReverse = before === 0 ? undefined : before
    setOne(target, back, board)
  }
  const out: World = { ...world, boards }
  return previousReverse === undefined ? { ok: true, world: out, previous } : { ok: true, world: out, previous, previousReverse }
}

/** Makes the exit `board` -> exits[dir] two-way by setting the destination's opposite exit back to `board`. */
export function makeReciprocalExit(world: World, board: number, dir: number): ExitResult {
  assertRange(board, 0, world.boards.length - 1, 'board index')
  assertRange(dir, 0, 3, 'exit direction')
  const target = (world.boards[board] as Board).info.exits[dir] ?? 0
  if (target === 0) return { ok: false, error: `Board ${board} has no exit in that direction.` }
  if (target >= world.boards.length) return { ok: false, error: `That exit leads to board ${target}, which does not exist.` }
  if (board === 0) return { ok: false, error: 'No exit can lead to board 0 (exit value 0 means "no exit").' }
  return setExit(world, target, oppositeExit(dir), board)
}

export interface ImportReport {
  /** The exits the imported board had (N, S, W, E) before they were cleared. */
  readonly exitsCleared: readonly number[]
  /** The board is read-only (undecodable), so its stored exits could not be cleared. */
  readonly exitsKept: boolean
  /** Passages whose destination is past the last board of this world (04 P-PASS-2, F-6). */
  readonly passagesOutOfRange: ReadonlyArray<{ readonly stat: number; readonly x: number; readonly y: number; readonly p3: number }>
}

export type ImportResult =
  | { readonly ok: true; readonly world: World; readonly index: number; readonly report: ImportReport }
  | { readonly ok: false; readonly error: string }

/**
 * Puts an imported board (.BRD, parseBrd) into the world, like
 * EDITOR.PAS EditorTransferBoard's import: the board replaces board `index`
 * (`index` = length appends it as a new board instead, UI-SPEC §13.2), its
 * four exits are set to 0, passage destinations are kept as they are and
 * the ones pointing past the last board are reported. No other board's
 * references change.
 */
export function importBoard(world: World, index: number, brd: Board): ImportResult {
  const len = world.boards.length
  assertRange(index, 0, len, 'board index')
  if (index === len && len >= MAX_BOARDS) return tooManyBoards()
  const opaque = brd.parseError !== undefined
  const exitsCleared = brd.info.exits.slice()
  const board = opaque || brd.info.exits.every((e) => e === 0) ? brd : { ...brd, info: { ...brd.info, exits: [0, 0, 0, 0] } }
  const boards = world.boards.slice()
  boards[index] = board
  const newLen = boards.length
  const passagesOutOfRange = opaque
    ? []
    : passageStats(board)
        .map((stat) => {
          const s = board.stats[stat] as Stat
          return { stat, x: s.x, y: s.y, p3: s.p3 }
        })
        .filter((p) => p.p3 >= newLen)
  return {
    ok: true,
    world: { ...world, boards },
    index,
    report: { exitsCleared, exitsKept: opaque && exitsCleared.some((e) => e !== 0), passagesOutOfRange },
  }
}
