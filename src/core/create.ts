/**
 * New boards and worlds, mirroring the engine's BoardCreate and WorldCreate
 * (GAME.PAS) with the canonical values our writer uses for the fields the
 * engine leaves stale (docs/research/01-file-format.md §4.5, §4.7;
 * 04-limits-and-quirks.md §4.1, B-INFO-7).
 */

import {
  BOARD_HEIGHT,
  BOARD_TILES,
  BOARD_WIDTH,
  KEY_NAMES,
  MAX_FLAG,
  tileIndex,
  type Board,
  type BoardInfo,
  type ByteString,
  type Stat,
  type World,
  type WorldInfo,
} from './model'
import { E, getElement } from './elements'

/** GAME.PAS `TileBorder: TTile = (Element: E_NORMAL; Color: $0E)`: the yellow wall BoardCreate draws around a new board. */
export const TILE_BORDER = Object.freeze({ element: E.NORMAL, color: 0x0e })

/**
 * GAME.PAS `TileBoardEdge: TTile = (Element: E_BOARD_EDGE; Color: $00)`: the
 * in-memory ring at x = 0/61, y = 0/26. It is never stored in files, so the
 * model (60x25 tiles) has no place for it; exported for renderers that need
 * to treat out-of-board neighbours as board edge (e.g. Line joining, 02 §11.1).
 */
export const TILE_BOARD_EDGE = Object.freeze({ element: E.BOARD_EDGE, color: 0x00 })

/** BoardCreate puts the player at (BOARD_WIDTH div 2, BOARD_HEIGHT div 2) = (30, 12). */
export const PLAYER_START_X = Math.floor(BOARD_WIDTH / 2)
export const PLAYER_START_Y = Math.floor(BOARD_HEIGHT / 2)

/** The board 0 title WorldCreate sets (`Board.Name := 'Title screen'`). */
export const TITLE_SCREEN_TITLE: ByteString = 'Title screen'

/** WorldCreate: `World.Info.Health := 100`. */
export const DEFAULT_HEALTH = 100

/** BoardCreate: `Board.Info.MaxShots := 255`. */
export const DEFAULT_MAX_SHOTS = 255

/**
 * The canonical player stat (stat 0) for a new board at (x, y).
 *
 * BoardCreate (GAME.PAS) sets only X, Y, Cycle := 1, Under := (E_EMPTY, 0),
 * Data := nil, DataLen := 0 and leaves StepX/Y, P1–P3, Follower, Leader and
 * DataPos as stale memory. Our writer uses the canonical values of
 * 01-file-format.md §4.7 ("Our writer"): step 0/0, cycle 1, P1–P3 0,
 * follower/leader −1, under 0/0, dataPos 0, no code, no bind.
 */
export function createPlayerStat(x: number = PLAYER_START_X, y: number = PLAYER_START_Y): Stat {
  return {
    x,
    y,
    stepX: 0,
    stepY: 0,
    cycle: 1,
    p1: 0,
    p2: 0,
    p3: 0,
    follower: -1,
    leader: -1,
    underElement: E.EMPTY,
    underColor: 0,
    dataPos: 0,
    code: '',
    bindIndex: 0,
  }
}

/**
 * Board info as BoardCreate sets it (GAME.PAS): Message '', MaxShots 255,
 * IsDark false, ReenterWhenZapped false, TimeLimitSec 0, NeighborBoards 0,0,0,0.
 * BoardCreate does not set StartPlayerX/Y (stale memory); we write the
 * player's start position per 04 B-INFO-7 (AUTO-FIX to stat 0's X/Y) and
 * 00-index §4 #7. `BoardEnter` overwrites them on every entry anyway.
 */
export function createBoardInfo(): BoardInfo {
  return {
    maxShots: DEFAULT_MAX_SHOTS,
    isDark: 0,
    exits: [0, 0, 0, 0],
    reenterWhenZapped: 0,
    message: '',
    startPlayerX: PLAYER_START_X,
    startPlayerY: PLAYER_START_Y,
    timeLimitSec: 0,
  }
}

/**
 * A new board exactly as GAME.PAS BoardCreate makes it:
 * - every tile Empty with colour 0;
 * - a TileBorder (Normal, $0E) on rows 1 and 25 and columns 1 and 60;
 * - the player tile (E_PLAYER, ElementDefs[E_PLAYER].Color = $1F) at (30, 12);
 * - one stat (StatCount 0): the canonical player stat (createPlayerStat);
 * - board info per createBoardInfo.
 * BoardCreate sets `Board.Name := ''`; `title` defaults to that.
 */
export function createBoard(title: ByteString = ''): Board {
  const elements = new Uint8Array(BOARD_TILES) // E_EMPTY = 0
  const colors = new Uint8Array(BOARD_TILES) // colour 0

  const setTile = (x: number, y: number, element: number, color: number): void => {
    const i = tileIndex(x, y)
    elements[i] = element
    colors[i] = color
  }

  // for ix := 1 to BOARD_WIDTH: Tiles[ix][1] := TileBorder; Tiles[ix][BOARD_HEIGHT] := TileBorder
  for (let x = 1; x <= BOARD_WIDTH; x++) {
    setTile(x, 1, TILE_BORDER.element, TILE_BORDER.color)
    setTile(x, BOARD_HEIGHT, TILE_BORDER.element, TILE_BORDER.color)
  }
  // for iy := 1 to BOARD_HEIGHT: Tiles[1][iy] := TileBorder; Tiles[BOARD_WIDTH][iy] := TileBorder
  for (let y = 1; y <= BOARD_HEIGHT; y++) {
    setTile(1, y, TILE_BORDER.element, TILE_BORDER.color)
    setTile(BOARD_WIDTH, y, TILE_BORDER.element, TILE_BORDER.color)
  }

  const playerColor = getElement(E.PLAYER).color // ElementDefs[E_PLAYER].Color = $1F
  setTile(PLAYER_START_X, PLAYER_START_Y, E.PLAYER, playerColor)

  return {
    title,
    elements,
    colors,
    info: createBoardInfo(),
    stats: [createPlayerStat(PLAYER_START_X, PLAYER_START_Y)],
  }
}

/**
 * World info as GAME.PAS WorldCreate sets it: IsSave false, CurrentBoard 0,
 * Ammo/Gems 0, Health 100, EnergizerTicks/Torches/TorchTicks/Score 0,
 * BoardTimeSec/Hsec 0, Keys[1..7] false, Flags[1..MAX_FLAG] '', Name ''.
 * WorldCreate leaves `unk1` unset; we write 0 (01 §10 item 1).
 */
export function createWorldInfo(): WorldInfo {
  return {
    ammo: 0,
    gems: 0,
    keys: KEY_NAMES.map(() => 0),
    health: DEFAULT_HEALTH,
    currentBoard: 0,
    torches: 0,
    torchTicks: 0,
    energizerTicks: 0,
    unk1: 0,
    score: 0,
    name: '',
    flags: Array.from({ length: MAX_FLAG }, () => ''),
    boardTimeSec: 0,
    boardTimeHsec: 0,
    isSave: 0,
  }
}

/**
 * A new world as GAME.PAS WorldCreate makes it: BoardCount 0 (one board),
 * board 0 from BoardCreate then titled 'Title screen', world info per
 * createWorldInfo, written in the ZZT 3.2 header layout ('zzt32').
 * (WorldCreate's `BoardChange(0)` re-stamps the player tile as E_PLAYER/$1F,
 * which createBoard already has.)
 */
export function createWorld(): World {
  return {
    headerFormat: 'zzt32',
    info: createWorldInfo(),
    boards: [createBoard(TITLE_SCREEN_TITLE)],
  }
}
