/**
 * Pure World → World helpers for inspector edits. Engine behaviour comes
 * from src/core/ops; these only route a board-level result back into the
 * world and set plain board-info fields (title, darkness, shots, …) that no
 * core operation covers.
 */

import type { Board, BoardInfo, ByteString, World } from '../../../core/model'
import { BOARD_HEIGHT, BOARD_TITLE_CAPACITY, BOARD_WIDTH, EXIT_EAST, EXIT_NORTH, EXIT_SOUTH, EXIT_WEST } from '../../../core/model'
import { createBoard } from '../../../core/create'
import { ReadOnlyBoardError, addBoard, eraseTile, makeReciprocalExit, oppositeExit, setExit } from '../../../core/ops'

/** World with board `index` replaced (the same world when nothing changed). */
export function replaceBoard(world: World, index: number, board: Board): World {
  if (world.boards[index] === board) return world
  const boards = world.boards.slice()
  boards[index] = board
  return { ...world, boards }
}

/** Apply a board-level change to board `index`. */
export function mapBoard(world: World, index: number, fn: (b: Board) => Board): World {
  const b = world.boards[index]
  if (!b) return world
  return replaceBoard(world, index, fn(b))
}

/** Set plain board-info fields (returns the same board when nothing changes). */
export function setBoardInfo(board: Board, patch: Partial<BoardInfo>): Board {
  if (board.parseError !== undefined) throw new ReadOnlyBoardError('This board could not be decoded and is read-only.')
  let changed = false
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    const cur = board.info[k as keyof BoardInfo]
    if (Array.isArray(cur) ? JSON.stringify(cur) !== JSON.stringify(v) : cur !== v) changed = true
  }
  if (!changed) return board
  return { ...board, info: { ...board.info, ...patch } }
}

/** Longest board title ZZT stores (string[50]). */
export const BOARD_TITLE_MAX = BOARD_TITLE_CAPACITY

/** Set the board title (CP437 bytes, capped at 50). */
export function setBoardTitle(board: Board, title: ByteString): Board {
  if (board.parseError !== undefined) throw new ReadOnlyBoardError('This board could not be decoded and is read-only.')
  const t = title.slice(0, BOARD_TITLE_MAX)
  if (board.title === t) return board
  return { ...board, title: t }
}

// ---------------------------------------------------------------------------
// Exits (§10.3 ExitCompass)
// ---------------------------------------------------------------------------

export type ExitKind = 'none' | 'twoWay' | 'oneWay' | 'missing' | 'self'

export interface ExitStatus {
  readonly dir: number
  readonly target: number
  readonly kind: ExitKind
  /** The destination's opposite exit (oneWay/twoWay only). */
  readonly reverse: number
  /** Whether "Make two-way" can work (oneWay with an empty reverse, from a board ≥ 1). */
  readonly canMakeTwoWay: boolean
}

export function exitStatus(world: World, boardIndex: number, dir: number): ExitStatus {
  const board = world.boards[boardIndex]
  const target = board?.info.exits[dir] ?? 0
  if (target === 0) return { dir, target, kind: 'none', reverse: 0, canMakeTwoWay: false }
  if (target >= world.boards.length) return { dir, target, kind: 'missing', reverse: 0, canMakeTwoWay: false }
  if (target === boardIndex) return { dir, target, kind: 'self', reverse: 0, canMakeTwoWay: false }
  const t = world.boards[target]
  const reverse = t.info.exits[oppositeExit(dir)] ?? 0
  if (reverse === boardIndex && boardIndex !== 0) return { dir, target, kind: 'twoWay', reverse, canMakeTwoWay: false }
  const canMakeTwoWay = boardIndex !== 0 && t.parseError === undefined
  return { dir, target, kind: 'oneWay', reverse, canMakeTwoWay }
}

/** Every one-way exit of a board whose reverse is empty becomes two-way; reverses that lead elsewhere are left alone. */
export function makeBoardExitsTwoWay(world: World, boardIndex: number): { world: World; made: number; skipped: number } {
  let w = world
  let made = 0
  let skipped = 0
  for (let dir = 0; dir < 4; dir++) {
    const st = exitStatus(w, boardIndex, dir)
    if (st.kind !== 'oneWay') continue
    if (!st.canMakeTwoWay || st.reverse !== 0) {
      skipped++
      continue
    }
    const r = makeReciprocalExit(w, boardIndex, dir)
    if (r.ok) {
      w = r.world
      made++
    } else skipped++
  }
  return { world: w, made, skipped }
}

/** The three doorway cells on a board's edge (§10.3: rows 12–14 for E/W, columns 29–31 for N/S). */
export function doorwayCells(dir: number): { x: number; y: number }[] {
  const cols = [29, 30, 31]
  const rows = [12, 13, 14]
  switch (dir) {
    case EXIT_NORTH:
      return cols.map((x) => ({ x, y: 1 }))
    case EXIT_SOUTH:
      return cols.map((x) => ({ x, y: BOARD_HEIGHT }))
    case EXIT_WEST:
      return rows.map((y) => ({ x: 1, y }))
    case EXIT_EAST:
      return rows.map((y) => ({ x: BOARD_WIDTH, y }))
    default:
      return []
  }
}

/** Erase the doorway cells on one edge of a board (ZZT erase: Empty, colour kept unless `eraseColour`). */
export function openDoorway(board: Board, dir: number, eraseColour?: number): Board {
  let b = board
  for (const c of doorwayCells(dir)) b = eraseTile(b, c.x, c.y, eraseColour === undefined ? {} : { color: eraseColour }).board
  return b
}

export type LinkResult =
  | { readonly ok: true; readonly world: World; readonly index: number; readonly twoWay: boolean }
  | { readonly ok: false; readonly error: string }

/**
 * "+ New board to the east" (§10.3): appends a ZZT default board (BoardCreate),
 * links it both ways (one way from the title screen, whose index no exit can
 * name) and optionally opens a 3-cell doorway in both shared border walls.
 */
export function addLinkedBoard(
  world: World,
  boardIndex: number,
  dir: number,
  opts: { readonly title: ByteString; readonly doorway: boolean; readonly eraseColour?: number },
): LinkResult {
  const added = addBoard(world, createBoard(opts.title))
  if (!added.ok) return added
  const index = added.index
  const twoWay = boardIndex !== 0
  const linked = setExit(added.world, boardIndex, dir, index, { reciprocal: twoWay })
  if (!linked.ok) return linked
  let w = linked.world
  if (opts.doorway) {
    w = mapBoard(w, boardIndex, (b) => (b.parseError === undefined ? openDoorway(b, dir, opts.eraseColour) : b))
    w = mapBoard(w, index, (b) => openDoorway(b, oppositeExit(dir), opts.eraseColour))
  }
  return { ok: true, world: w, index, twoWay }
}
