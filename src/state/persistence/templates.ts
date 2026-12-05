/**
 * New-world starting points (UI-SPEC §15.2), built only from core routines
 * (createWorld / createBoard / ops), so every tile and stat is exactly what
 * ZZT's own editor would make.
 *
 * - 'titleAndBoard' (default): WorldCreate's title screen + one BoardCreate
 *   board, which is the starting board.
 * - 'starter': title screen + three boards linked east–west with open
 *   doorways, a key and its door, a lion and an object that talks.
 * - 'blank' (Expert): the title screen only, exactly WorldCreate.
 */

import type { Board, World } from '../../core/model'
import { BOARD_WIDTH, EXIT_EAST } from '../../core/model'
import { createBoard, createWorld } from '../../core/create'
import { E } from '../../core/elements'
import { unicodeToBstr } from '../../core/cp437'
import { eraseTile, placeElement, setExit, setStatCode, typeText } from '../../core/ops'
import { upcase } from './naming'

export type StartingPoint = 'titleAndBoard' | 'starter' | 'blank'

export interface TemplateOptions {
  /** World name = file stem (already validated: 1–8 of A–Z 0–9 '-'). */
  readonly name: string
  readonly start?: StartingPoint
  /** Write the world name on the title screen (white on blue, centred on row 8). Default true. */
  readonly writeNameOnTitle?: boolean
}

const TITLE_ROW = 8

function bstr(s: string): string {
  return unicodeToBstr(s).value
}

function setBoard(world: World, i: number, board: Board): World {
  const boards = world.boards.slice()
  boards[i] = board
  return { ...world, boards }
}

/** Text tiles centred on a row (core typeText; Blue text = white on blue). */
export function writeCentred(board: Board, y: number, text: string, element: number = E.TEXT_BLUE): Board {
  const t = bstr(text).slice(0, BOARD_WIDTH)
  const x = Math.floor((BOARD_WIDTH - t.length) / 2) + 1
  return typeText(board, x, y, t, element).board
}

function place(board: Board, x: number, y: number, element: number, chosen: number): Board {
  return placeElement(board, x, y, element, chosen).board
}

/** Opens a 3-tile doorway in an edge wall (erasing ZZT's yellow border, colour kept). */
function doorway(board: Board, side: 'west' | 'east', rows: readonly number[] = [11, 12, 13]): Board {
  const x = side === 'west' ? 1 : BOARD_WIDTH
  let b = board
  for (const y of rows) b = eraseTile(b, x, y).board
  return b
}

/** ZZT-OOP with CR line ends, ending in a CR like code written by ZZT's own editor. */
const GUIDE_CODE = ['@Guide', '#end', ':touch', 'Welcome to your first ZZT world!', 'The hall is east. Grab the blue key:', 'the blue door in the hall needs it.', '#end', ''].join('\r')

function starterWorld(base: World): World {
  let world = base
  // Board 1: the courtyard (start). Doorway east, a talking object, the key.
  let b1 = createBoard(bstr('The Courtyard'))
  b1 = doorway(b1, 'east')
  b1 = place(b1, 20, 8, E.OBJECT, 0x0e)
  b1 = setStatCode(b1, b1.stats.length - 1, GUIDE_CODE)
  b1 = place(b1, 44, 18, E.KEY, 0x09)
  // Board 2: the hall. Doorways both sides, the blue door in the east doorway, a lion.
  let b2 = createBoard(bstr('The Hall'))
  b2 = doorway(b2, 'west')
  b2 = doorway(b2, 'east', [12])
  b2 = place(b2, BOARD_WIDTH, 12, E.DOOR, 0x09)
  b2 = place(b2, 30, 6, E.LION, 0x0c)
  // Board 3: the treasure room.
  let b3 = createBoard(bstr('The Treasure Room'))
  b3 = doorway(b3, 'west', [12])
  for (let x = 26; x <= 34; x += 2) b3 = place(b3, x, 8, E.GEM, 0x0b)
  b3 = writeCentred(b3, 5, 'You found the treasure!', E.TEXT_YELLOW)
  world = { ...world, boards: [...world.boards, b1, b2, b3], info: { ...world.info, currentBoard: 1 } }
  for (const [from, to] of [
    [1, 2],
    [2, 3],
  ] as const) {
    const r = setExit(world, from, EXIT_EAST, to, { reciprocal: true })
    if (r.ok) world = r.world
  }
  return world
}

/** Builds a new world per §15.2. The name is upper-cased; callers validate it first. */
export function buildNewWorld(opts: TemplateOptions): World {
  const name = bstr(upcase(opts.name).slice(0, 8))
  const start = opts.start ?? 'titleAndBoard'
  const base = createWorld()
  let world: World = { ...base, info: { ...base.info, name } }
  if (opts.writeNameOnTitle !== false && name.length > 0) {
    world = setBoard(world, 0, writeCentred(world.boards[0], TITLE_ROW, opts.name.toUpperCase()))
  }
  if (start === 'blank') return world
  if (start === 'starter') return starterWorld(world)
  return { ...world, info: { ...world.info, currentBoard: 1 }, boards: [...world.boards, createBoard(bstr('Untitled 1'))] }
}
