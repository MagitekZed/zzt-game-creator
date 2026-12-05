/**
 * Tile operations that behave exactly like ZZT 3.2's built-in editor
 * (EDITOR.PAS EditorLoop / EditorPlaceTile / EditorFloodFill; 02 §13,
 * 05 A.1.3-A.1.6, UI-SPEC §7.0), built on the engine routines in draft.ts.
 */

import { BOARD_HEIGHT, BOARD_WIDTH, inBoard, tileIndex } from '../model'
import type { Board } from '../model'
import {
  E,
  EDITOR_STAT_DEFAULTS,
  editorPlacementColor,
  editorPlacementStatParams,
  elementUsesStat,
  getElement,
} from '../elements'
import type { EditorStatSetting } from '../elements'
import { createBoard, createBoardInfo } from '../create'
import { assertByte, assertCoord, assertEditable, assertInt16, assertTemplate } from './args'
import { BoardDraft, STAT_TEMPLATE_DEFAULT } from './draft'
import type { StatTemplate } from './draft'
import type { EditResult } from './report'

export interface PlaceOptions {
  /**
   * Place a copy of a stat instead of a fresh one: the editor's copied-stat
   * placement (EditorPlaceTile, pattern slot 6:
   * `AddStat(x, y, copiedTile.Element, copiedTile.Color, copiedStat.Cycle, copiedStat)`).
   * Cycle comes from `template.cycle` (default: the element's), every other
   * template field including Follower/Leader is copied, code by value; no
   * editor defaults are seeded. Ignored for elements without a stat. With
   * the Player element it adds a player clone (as ZZT's editor does after
   * Enter on the player) instead of moving stat 0.
   */
  readonly template?: StatTemplate
  /**
   * The remembered prompt values for this element (`World.EditorStatSettings[element]`,
   * 02 §13.1). Default: EDITOR_STAT_DEFAULTS (InitEditorStatSettings).
   */
  readonly statDefaults?: EditorStatSetting
  /**
   * true: `color` is written as the colour byte. false: `color` is the
   * editor's chosen colour and the byte is editorPlacementColor(element, color)
   * (choice-on-black, white-on-choice, fixed colours; 02 §2.1), except Empty,
   * which ZZT places from a pattern slot with the chosen colour unchanged.
   * Default: true with a template (the copied tile's real colour), else false.
   */
  readonly exactColor?: boolean
}

/**
 * The built-in editor's placement at one cell (EDITOR.PAS EditorLoop, F1/F2/F3
 * branch, and EditorPlaceTile for the copied slot), applied to a draft:
 * - Player (4) without a template: `if EditorPrepareModifyTile then MoveStat(0, x, y)`
 *   (moves stat 0); with a template it is a copied stat like any other and
 *   makes a player clone;
 * - Empty (pattern slot 4): the chosen colour is written as is;
 * - element without a stat (Cycle = -1): `if EditorPrepareModifyTile then
 *   Element, Color := element, colour` (EditorSetAndCopyTile);
 * - element with a stat: refused while the board has 151 stats, checked
 *   **before** the tile is touched (EditorPrepareModifyStatAtCursor); then
 *   BoardPrepareTileForPlacement and AddStat with StatTemplateDefault, Cycle
 *   = the element's, and P1/P2/Step/P3 seeded from the editor settings only
 *   where the element has that prompt (editorPlacementStatParams);
 * - the player's cell is never modified.
 */
export function placeOnDraft(d: BoardDraft, x: number, y: number, element: number, color: number, opts: PlaceOptions): void {
  if (!inBoard(x, y)) {
    d.refuse(x, y, 'out-of-board')
    return
  }
  // F1 Z moves stat 0. A copied player stat (Enter on the player, then place
  // from the copied slot) goes through EditorPlaceTile's AddStat like any
  // copied stat and makes a player clone (04 S-PLR-DUP), so only the
  // template-less Player is the move.
  if (element === E.PLAYER && opts.template === undefined) {
    d.movePlayer(x, y)
    return
  }
  const exact = opts.exactColor ?? opts.template !== undefined
  // Empty is in no F1-F3 menu; ZZT's editor places it only from pattern slot 4,
  // and EditorPlaceTile's pattern branch writes `Color := cursorColor` as is
  // (Empty's def colour $70 is never used for placement).
  const tileColor = exact || element === E.EMPTY ? color : editorPlacementColor(element, color)
  if (!elementUsesStat(element)) {
    if (d.prepareTileForPlacement(x, y)) d.setTile(x, y, element, tileColor)
    else d.refuse(x, y, 'player')
    return
  }
  if (d.isFull()) {
    d.refuse(x, y, 'stat-limit')
    return
  }
  if (!d.prepareTileForPlacement(x, y)) {
    d.refuse(x, y, 'player')
    return
  }
  const def = getElement(element)
  if (opts.template !== undefined) {
    d.addStat(x, y, element, tileColor, opts.template.cycle ?? def.cycle, opts.template)
    return
  }
  // editorPlacementStatParams is defined for every stat element except the Player (handled above).
  const p = editorPlacementStatParams(element, opts.statDefaults ?? EDITOR_STAT_DEFAULTS[element])
  const template: StatTemplate = p
    ? { ...STAT_TEMPLATE_DEFAULT, p1: p.p1, p2: p.p2, p3: p.p3, stepX: p.stepX, stepY: p.stepY }
    : STAT_TEMPLATE_DEFAULT
  d.addStat(x, y, element, tileColor, def.cycle, template)
}

/**
 * The erase of ZZT's editor (Space on a non-empty tile, EDITOR.PAS
 * EditorLoop): `EditorPrepareModifyTile(x, y)` then `Element := E_EMPTY`,
 * **keeping the colour byte** (04 E-COL-1). A stat there is removed first and
 * its Under shows through (so an object on water leaves Empty with the
 * water's colour). `color` overrides the kept colour (UI "Erase leaves: Empty $00").
 */
export function eraseOnDraft(d: BoardDraft, x: number, y: number, color?: number): void {
  if (!inBoard(x, y)) {
    d.refuse(x, y, 'out-of-board')
    return
  }
  if (!d.prepareTileForPlacement(x, y)) {
    d.refuse(x, y, 'player')
    return
  }
  d.setTile(x, y, E.EMPTY, color ?? d.tile(x, y).color)
}

function assertPlaceArgs(element: number, color: number, opts: PlaceOptions): void {
  assertByte(element, 'element')
  assertByte(color, 'color')
  const s = opts.statDefaults
  if (s !== undefined) {
    assertByte(s.p1, 'statDefaults.p1')
    assertByte(s.p2, 'statDefaults.p2')
    assertByte(s.p3, 'statDefaults.p3')
    assertInt16(s.stepX, 'statDefaults.stepX')
    assertInt16(s.stepY, 'statDefaults.stepY')
  }
  if (opts.template !== undefined) assertTemplate(opts.template)
}

function assertNotPlayer(element: number, what: string): void {
  if (element === E.PLAYER) throw new RangeError(`${what} cannot place the Player; use movePlayer`)
}

/**
 * Places `element` at (x, y) exactly as ZZT's editor does (placeOnDraft).
 * `color` is the editor's chosen colour unless `opts.exactColor` (or a
 * template) makes it the literal byte. Refusals (player cell, stat limit,
 * outside the board) leave the board unchanged and are reported.
 */
export function placeElement(
  board: Board,
  x: number,
  y: number,
  element: number,
  color: number,
  opts: PlaceOptions = {},
): EditResult {
  assertCoord(x, y)
  assertPlaceArgs(element, color, opts)
  const d = new BoardDraft(board)
  placeOnDraft(d, x, y, element, color, opts)
  return d.finish()
}

/** Erases (x, y) like ZZT's editor (eraseOnDraft). The player's cell is refused. */
export function eraseTile(board: Board, x: number, y: number, opts: { readonly color?: number } = {}): EditResult {
  assertCoord(x, y)
  if (opts.color !== undefined) assertByte(opts.color, 'color')
  const d = new BoardDraft(board)
  eraseOnDraft(d, x, y, opts.color)
  return d.finish()
}

/**
 * **Unsafe.** Writes the element and colour bytes of one tile and nothing
 * else: no stat is added, removed or moved, so it can create a statted tile
 * without a stat, a stat on a statless tile, or overwrite the player's tile
 * (04 §5.4-5.5 explain what ZZT then does). For expert raw editing and for
 * colour-only changes of statless tiles.
 */
export function setTileRaw(board: Board, x: number, y: number, element: number, color: number): Board {
  assertEditable(board)
  assertCoord(x, y)
  assertByte(element, 'element')
  assertByte(color, 'color')
  const i = tileIndex(x, y)
  if (i < 0) throw new RangeError(`setTileRaw: (${x},${y}) is outside the ${BOARD_WIDTH}x${BOARD_HEIGHT} board`)
  if (board.elements[i] === element && board.colors[i] === color) return board
  const elements = board.elements.slice()
  const colors = board.colors.slice()
  elements[i] = element
  colors[i] = color
  return { ...board, elements, colors }
}

/**
 * The cells of a straight line from (x0, y0) to (x1, y1), both ends included,
 * in drawing order (Bresenham). With connectivity 4, a diagonal step is split
 * in two so consecutive cells share an edge (useful for Line walls).
 */
export function linePoints(x0: number, y0: number, x1: number, y1: number, connectivity: 4 | 8 = 8): Array<[number, number]> {
  assertCoord(x0, y0)
  assertCoord(x1, y1)
  const points: Array<[number, number]> = []
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  let x = x0
  let y = y0
  for (;;) {
    points.push([x, y])
    if (x === x1 && y === y1) break
    const e2 = 2 * err
    const stepX = e2 >= dy
    const stepY = e2 <= dx
    if (stepX && stepY && connectivity === 4) {
      // Take the horizontal step first, then the vertical one, as two cells.
      err += dy
      x += sx
      points.push([x, y])
      err += dx
      y += sy
      continue
    }
    if (stepX) {
      err += dy
      x += sx
    }
    if (stepY) {
      err += dx
      y += sy
    }
  }
  return points
}

function placeAll(board: Board, cells: ReadonlyArray<readonly [number, number]>, element: number, color: number, opts: PlaceOptions): EditResult {
  const d = new BoardDraft(board)
  for (const [x, y] of cells) placeOnDraft(d, x, y, element, color, opts)
  return d.finish()
}

export interface LineOptions extends PlaceOptions {
  readonly connectivity?: 4 | 8
}

/**
 * Places `element` on every cell of the line (linePoints), in order, each
 * with placeElement's rules; cells outside the board and refused cells are
 * reported. New stats are appended in drawing order.
 */
export function drawLine(
  board: Board,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  element: number,
  color: number,
  opts: LineOptions = {},
): EditResult {
  assertPlaceArgs(element, color, opts)
  assertNotPlayer(element, 'drawLine')
  return placeAll(board, linePoints(x0, y0, x1, y1, opts.connectivity ?? 8), element, color, opts)
}

function rectCells(x0: number, y0: number, x1: number, y1: number, filled: boolean): Array<[number, number]> {
  assertCoord(x0, y0)
  assertCoord(x1, y1)
  const left = Math.min(x0, x1)
  const right = Math.max(x0, x1)
  const top = Math.min(y0, y1)
  const bottom = Math.max(y0, y1)
  const cells: Array<[number, number]> = []
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      if (filled || y === top || y === bottom || x === left || x === right) cells.push([x, y])
    }
  }
  return cells
}

/** The outline of the rectangle with corners (x0, y0) and (x1, y1), placed row by row (top to bottom, left to right). */
export function drawRect(
  board: Board,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  element: number,
  color: number,
  opts: PlaceOptions = {},
): EditResult {
  assertPlaceArgs(element, color, opts)
  assertNotPlayer(element, 'drawRect')
  return placeAll(board, rectCells(x0, y0, x1, y1, false), element, color, opts)
}

/** Every cell of the rectangle with corners (x0, y0) and (x1, y1), row by row. */
export function fillRect(
  board: Board,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  element: number,
  color: number,
  opts: PlaceOptions = {},
): EditResult {
  assertPlaceArgs(element, color, opts)
  assertNotPlayer(element, 'fillRect')
  return placeAll(board, rectCells(x0, y0, x1, y1, true), element, color, opts)
}

/**
 * 'zzt': EditorFloodFill's rule — a neighbour joins when
 * `Element = from.Element and ((from.Element = E_EMPTY) or (Color = from.Color))`
 * (Empty matches Empty of any colour). 'sameElement': the element alone.
 */
export type FloodMode = 'zzt' | 'sameElement'

export interface FloodOptions extends PlaceOptions {
  /** Fill every matching cell of the board, not just the connected region (UI-SPEC §7.5 Shift+click). */
  readonly global?: boolean
}

/** NeighborDeltaX/Y (GAME.PAS): north, south, west, east. */
const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

/**
 * Flood fill from (x, y) (EDITOR.PAS EditorFloodFill):
 *   from := the start tile; queue := [start];
 *   repeat: place at the next queued cell; if that changed its element or
 *   colour, queue every N/S/W/E neighbour that matches `from`; until the queue is empty.
 * Cells are placed in that first-in-first-out order with placeElement's rules
 * (so stat elements get stats, in fill order, and the player is never
 * replaced). Differences from the built-in editor, all of them its defects:
 * the queue is unbounded (ZZT's 256-entry byte-indexed ring can wrap,
 * 04 X-ZZTED-8); a queued cell that no longer matches `from` is skipped
 * instead of being placed again; the fill never leaves the 60x25 board; and
 * stat placement clears the cell being filled (ZZT's copied-stat fill clears
 * the cursor cell, 04 X-ZZTED-12).
 */
export function floodFill(
  board: Board,
  x: number,
  y: number,
  element: number,
  color: number,
  mode: FloodMode = 'zzt',
  opts: FloodOptions = {},
): EditResult {
  assertCoord(x, y)
  assertPlaceArgs(element, color, opts)
  assertNotPlayer(element, 'floodFill')
  const d = new BoardDraft(board)
  if (!inBoard(x, y)) {
    d.refuse(x, y, 'out-of-board')
    return d.finish()
  }
  const from = d.tile(x, y)
  const matches = (tx: number, ty: number): boolean => {
    const t = d.tile(tx, ty)
    if (t.element !== from.element) return false
    return mode === 'sameElement' || from.element === E.EMPTY || t.color === from.color
  }

  if (opts.global === true) {
    const cells: Array<[number, number]> = []
    for (let ty = 1; ty <= BOARD_HEIGHT; ty++) for (let tx = 1; tx <= BOARD_WIDTH; tx++) if (matches(tx, ty)) cells.push([tx, ty])
    for (const [tx, ty] of cells) placeOnDraft(d, tx, ty, element, color, opts)
    return d.finish()
  }

  const queue: Array<[number, number]> = [[x, y]]
  for (let head = 0; head < queue.length; head++) {
    const [cx, cy] = queue[head] as [number, number]
    if (head > 0 && !matches(cx, cy)) continue
    const before = d.tile(cx, cy)
    placeOnDraft(d, cx, cy, element, color, opts)
    const after = d.tile(cx, cy)
    if (after.element === before.element && after.color === before.color) continue
    for (const [ndx, ndy] of NEIGHBORS) {
      const nx = cx + ndx
      const ny = cy + ndy
      if (inBoard(nx, ny) && matches(nx, ny)) queue.push([nx, ny])
    }
  }
  return d.finish()
}

/**
 * Clears a board like the editor's Z key: every stat except the player is
 * removed and the tiles become BoardCreate's (Empty $00, yellow Normal
 * border, player at (30,12) with colour $1F; stat 0 canonical). The title and
 * board settings are kept unless `resetSettings` (ZZT behaviour: BoardCreate
 * also blanks the title and resets the info) (EDITOR.PAS EditorLoop 'Z';
 * UI-SPEC §13.2).
 */
export function clearBoard(board: Board, opts: { readonly resetSettings?: boolean } = {}): EditResult {
  assertEditable(board)
  const fresh = createBoard(opts.resetSettings === true ? '' : board.title)
  const removedStats = board.stats.slice(1).map((stat, k) => ({
    index: k + 1,
    stat,
    element: board.elements[tileIndex(stat.x, stat.y)] ?? 0,
  }))
  const result: Board = {
    ...board,
    title: fresh.title,
    elements: fresh.elements,
    colors: fresh.colors,
    stats: fresh.stats,
    info: opts.resetSettings === true ? createBoardInfo() : board.info,
  }
  return { board: result, report: { removedStats, addedStats: [], codeMoves: [], linksCut: [], refused: [] } }
}
