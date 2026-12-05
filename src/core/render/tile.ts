/**
 * The tile renderer: GAME.PAS BoardDrawTile (L366–398) with every DrawProc,
 * for the editor view and a game-preview view (docs/DESIGN.md §3.6).
 *
 * Research: docs/research/02-elements.md §7 (editor vs game defs), §10
 * (BoardDrawTile), §11 (DrawProcs), §14.4 (monochrome), §15 (darkness and
 * torch), §16 (text), §19 (stat-less tiles), §21 (checklist);
 * 04-limits-and-quirks.md §1 (Stats[-1]), E-ID-1/E-ID-2.
 *
 * Never mutates the board (the engine's Star DrawProc writes the tile colour;
 * we only compute what one draw shows). Never throws for any element, colour
 * or stat value.
 */

import { BOARD_HEIGHT, BOARD_TILES, BOARD_WIDTH, type Board, type Stat } from '../model'
import { E, E_TEXT_MIN, getElement, isTextElement, textElementAttr } from '../elements'
import {
  BLINK_WALL_CHAR,
  STATS_MINUS_ONE,
  UNMODELLED_GLYPH,
  bombChar,
  conveyorCcwChar,
  conveyorCwChar,
  duplicatorChar,
  lineChar,
  lineMask,
  objectChar,
  pusherChar,
  spinningGunChar,
  starChar,
  starColorAfterDraw,
  toInt16,
  transporterChar,
  type DrawStat,
} from './drawProcs'

// ---------------------------------------------------------------------------
// Options and result
// ---------------------------------------------------------------------------

/**
 * 'editor' = what ZZT's built-in editor shows (InitElementsEditor: Invisible
 * drawn as ░, ForceDarknessOff = true; 02 §7). 'game' = the engine's play view
 * (InitElementsGame: Invisible drawn as a space, darkness applies).
 */
export type RenderMode = 'editor' | 'game'

/** A torch centre in 1-based board coordinates. */
export interface TorchPosition {
  readonly x: number
  readonly y: number
}

export interface RenderOptions {
  readonly mode: RenderMode
  /**
   * `CurrentTick` for the tick-animated DrawProcs (spinning gun, conveyors,
   * transporter, star). Default 0, which is what ZZT's editor always uses
   * (`CurrentTick := 0` in EditorLoop). In play it runs 1..420 (02 §11).
   * Treated as a 16-bit integer like the Pascal variable.
   */
  readonly tick?: number
  /**
   * Whether darkness applies. Default: `mode === 'game' && board.info.isDark
   * !== 0` (`Board.Info.IsDark` and not `ForceDarknessOff`). Pass `true` with
   * mode 'editor' for a darkness preview that keeps the editor glyphs
   * (non-authentic: ZZT's editor never shows darkness), or `false` with mode
   * 'game' to light a dark board.
   */
  readonly dark?: boolean
  /**
   * Torch light on a dark board (BoardDrawTile rule 3, 02 §15): tiles with
   * `dx² + 2·dy² < TORCH_DIST_SQR` around the centre are lit. 'player' =
   * `Board.Stats[0]` as the engine does when `World.Info.TorchTicks > 0`; a
   * position = a "what if the player stood here" preview. Absent = no torch
   * (TorchTicks = 0).
   */
  readonly torch?: TorchPosition | 'player'
  /**
   * Monochrome video (VideoMonochrome): text elements use their monochrome
   * attribute and every attribute goes through VideoWriteTextBW80's mapping
   * (02 §14.4), so the result is what lands in video memory.
   */
  readonly monochrome?: boolean
}

/** One drawn cell: CP437 character and text-mode attribute byte (bit 7 = blink). */
export interface TileGlyph {
  readonly char: number
  readonly attr: number
}

export const EDITOR_RENDER_OPTIONS: RenderOptions = Object.freeze({ mode: 'editor' })

// ---------------------------------------------------------------------------
// Engine constants used by the renderer
// ---------------------------------------------------------------------------

/** GAMEVARS.PAS `TORCH_DIST_SQR = 50`: lit when `Sqr(dx) + Sqr(dy) * 2 < 50`. */
export const TORCH_DIST_SQR = 50
/** GAMEVARS.PAS `TORCH_DX = 8`, `TORCH_DY = 5`: only bound redraw rectangles, not the lit shape (02 §15). */
export const TORCH_DX = 8
export const TORCH_DY = 5
/** GAMEVARS.PAS `TORCH_DURATION = 200` player ticks. */
export const TORCH_DURATION = 200

/** BoardDrawTile's darkness glyph: `VideoWriteText(x - 1, y - 1, $07, #176)`. */
export const DARKNESS_GLYPH: TileGlyph = Object.freeze({ char: 176, attr: 0x07 })
/** BoardDrawTile's Empty: `VideoWriteText(x - 1, y - 1, $0F, ' ')` whatever the stored colour. */
export const EMPTY_GLYPH: TileGlyph = Object.freeze({ char: 32, attr: 0x0f })
/**
 * GAME.PAS `TileBoardEdge = (Element: E_BOARD_EDGE; Color: $00)` as
 * BoardDrawTile would draw it (Character ' ', colour 0). Returned for
 * coordinates outside the playfield, which the engine never draws.
 */
export const BOARD_EDGE_GLYPH: TileGlyph = Object.freeze({ char: 32, attr: 0x00 })

/**
 * VIDEO.PAS VideoWriteTextBW80 (also BW40): the attribute a monochrome
 * display receives (02 §14.4).
 */
export function monochromeAttr(color: number): number {
  const c = color & 0xff
  if ((c & 0x08) === 0x08) return (c & 0xf0) === 0 ? 0x0f : 0x7f
  return (c & 0x07) !== 0 ? 0x07 : 0x70
}

/**
 * BoardDrawTile's torch test: `(Sqr(Stats[0].X - x) + Sqr(Stats[0].Y - y) * 2) < TORCH_DIST_SQR`
 * (02 §15: 107 cells, |dx| ≤ 7, |dy| ≤ 4).
 *
 * Every step is 16-bit `integer` arithmetic with overflow checks off, as in
 * the engine: `Sqr` keeps the low word, so a (malformed) player stat with
 * |X − x| or |Y − y| ≥ 182 wraps negative and lights tiles far away.
 */
export function inTorchLight(cx: number, cy: number, x: number, y: number): boolean {
  const dx = toInt16(cx - x)
  const dy = toInt16(cy - y)
  const sqrDx = toInt16(Math.imul(dx, dx))
  const sqrDy2 = toInt16(Math.imul(toInt16(Math.imul(dy, dy)), 2))
  return toInt16(sqrDx + sqrDy2) < TORCH_DIST_SQR
}

// ---------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------

/** Packs a cell as `(attr << 8) | char` (the layout of renderBoardCells and text-mode video memory). */
export function packCell(char: number, attr: number): number {
  return ((attr & 0xff) << 8) | (char & 0xff)
}

export function cellChar(cell: number): number {
  return cell & 0xff
}

export function cellAttr(cell: number): number {
  return (cell >>> 8) & 0xff
}

// ---------------------------------------------------------------------------
// BoardDrawTile
// ---------------------------------------------------------------------------

/** Resolved per-call state shared by tileGlyph and renderBoardCells. */
interface DrawContext {
  readonly board: Board
  readonly mode: RenderMode
  readonly tick: number
  readonly darkness: boolean
  readonly torch: TorchPosition | undefined
  readonly monochrome: boolean
  /** GetStatIdAt: the lowest stat index at (x, y), or −1. */
  readonly statAt: (x: number, y: number) => number
}

function isPlayfield(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 1 && x <= BOARD_WIDTH && y >= 1 && y <= BOARD_HEIGHT
}

/** Element at (x, y), with the in-memory edge ring (E_BOARD_EDGE) outside the playfield (GAME.PAS TileBoardEdge). */
function elementAt(board: Board, x: number, y: number): number {
  if (!isPlayfield(x, y)) return E.BOARD_EDGE
  return (board.elements[(y - 1) * BOARD_WIDTH + (x - 1)] ?? E.EMPTY) & 0xff
}

function colorAt(board: Board, x: number, y: number): number {
  return (board.colors[(y - 1) * BOARD_WIDTH + (x - 1)] ?? 0) & 0xff
}

/**
 * GAME.PAS GetStatIdAt (L971–984): scans Stats[0..StatCount] and returns the
 * first (lowest) index at (x, y), else −1. Linear; renderBoardCells uses a
 * precomputed table instead.
 */
function scanStatAt(board: Board, x: number, y: number): number {
  const stats = board.stats
  for (let i = 0; i < stats.length; i++) {
    const s = stats[i]
    if (s !== undefined && s.x === x && s.y === y) return i
  }
  return -1
}

/** `Board.Stats[GetStatIdAt(x, y)]`, with the derived Stats[−1] garbage record for stat-less tiles (02 §19). */
function drawStatAt(ctx: DrawContext, x: number, y: number): DrawStat {
  const id = ctx.statAt(x, y)
  const s: Stat | undefined = id >= 0 ? ctx.board.stats[id] : undefined
  return s ?? STATS_MINUS_ONE
}

function torchCentre(board: Board, torch: RenderOptions['torch']): TorchPosition | undefined {
  if (torch === undefined) return undefined
  if (torch === 'player') {
    const p = board.stats[0]
    return p === undefined ? undefined : { x: p.x, y: p.y }
  }
  return torch
}

function makeContext(board: Board, opts: RenderOptions, statAt: DrawContext['statAt']): DrawContext {
  const mode: RenderMode = opts.mode === 'game' ? 'game' : 'editor'
  return {
    board,
    mode,
    tick: toInt16(opts.tick ?? 0),
    darkness: opts.dark ?? (mode === 'game' && board.info.isDark !== 0),
    torch: torchCentre(board, opts.torch),
    monochrome: opts.monochrome === true,
    statAt,
  }
}

/** The DrawProc of an element whose def has HasDrawProc (ELEMENTS.PAS, assigned in InitElementDefs). */
function runDrawProc(ctx: DrawContext, element: number, x: number, y: number): number {
  switch (element) {
    case E.LINE:
      return lineChar(lineMask(x, y, (nx, ny) => elementAt(ctx.board, nx, ny)))
    case E.SPINNING_GUN:
      return spinningGunChar(ctx.tick)
    case E.CONVEYOR_CW:
      return conveyorCwChar(ctx.tick)
    case E.CONVEYOR_CCW:
      return conveyorCcwChar(ctx.tick)
    case E.STAR:
      return starChar(ctx.tick)
    case E.BLINK_WALL:
      return BLINK_WALL_CHAR
    case E.TRANSPORTER:
      return transporterChar(drawStatAt(ctx, x, y), ctx.tick)
    case E.BOMB:
      return bombChar(drawStatAt(ctx, x, y).p1)
    case E.DUPLICATOR:
      return duplicatorChar(drawStatAt(ctx, x, y).p1)
    case E.OBJECT:
      return objectChar(drawStatAt(ctx, x, y).p1)
    case E.PUSHER: {
      const s = drawStatAt(ctx, x, y)
      return pusherChar(s.stepX, s.stepY)
    }
    default:
      // ElementDefaultDraw (`ch := Ord('?')`). Unreachable in ZZT 3.2: every
      // HasDrawProc element assigns its own DrawProc.
      return UNMODELLED_GLYPH
  }
}

function drawTile(ctx: DrawContext, x: number, y: number): TileGlyph {
  if (!isPlayfield(x, y)) return BOARD_EDGE_GLYPH
  const { board, monochrome } = ctx
  const element = elementAt(board, x, y)
  const color = colorAt(board, x, y)
  // ElementDefs after InitElementsEditor / InitElementsGame (02 §7). IDs
  // 54..255 read past ElementDefs in the engine (04 E-ID-1); getElement gives
  // them the all-defaults record (HasDrawProc false, VisibleInDark false),
  // which assumes the garbage bytes are 0 — the only path on which the engine
  // does not call a garbage DrawProc pointer and crash. (derived, UNVERIFIED)
  const def = getElement(element, ctx.mode)

  // Lighting test (02 §10 step 1, §15).
  const lit =
    !ctx.darkness ||
    def.visibleInDark ||
    (ctx.torch !== undefined && inTorchLight(ctx.torch.x, ctx.torch.y, x, y))
  if (!lit) return DARKNESS_GLYPH // $07 → BW80 $07: unchanged in monochrome

  let char: number
  let attr: number
  if (element === E.EMPTY) {
    return monochrome ? { char: EMPTY_GLYPH.char, attr: monochromeAttr(EMPTY_GLYPH.attr) } : EMPTY_GLYPH
  } else if (def.hasDrawProc) {
    char = runDrawProc(ctx, element, x, y)
    // The attribute is the tile colour read AFTER the DrawProc; only
    // ElementStarDraw changes it (02 §10 step 3, §11.2).
    attr = element === E.STAR ? starColorAfterDraw(color) : color
  } else if (element < E_TEXT_MIN) {
    // ElementDefs[e].Character in the tile colour (1, 2, 3 and 46 have
    // Character ' ', so only the background shows; 02 §10 step 6).
    char = def.char
    attr = color
  } else {
    // Text branch (02 §16): glyph = colour byte, fixed attribute.
    char = color
    if (isTextElement(element)) {
      attr = textElementAttr(element, monochrome)
    } else {
      // 54..255 under the assumption above: the same expression,
      // `((Element - E_TEXT_MIN) + 1) * 16 (+ $F)`, is computed as an integer
      // and passed to VideoWriteText's byte parameter, i.e. mod 256.
      attr = ((element - E_TEXT_MIN + 1) * 16 + (monochrome ? 0 : 0x0f)) & 0xff
    }
  }
  return { char, attr: monochrome ? monochromeAttr(attr) : attr }
}

/**
 * What BoardDrawTile writes for board tile (x, y) (1-based), as
 * `{ char, attr }`. Coordinates outside 1..60 × 1..25 (which the engine
 * never draws) return BOARD_EDGE_GLYPH.
 */
export function tileGlyph(board: Board, x: number, y: number, opts: RenderOptions = EDITOR_RENDER_OPTIONS): TileGlyph {
  return drawTile(makeContext(board, opts, (sx, sy) => scanStatAt(board, sx, sy)), x, y)
}

/**
 * The 1500 board cells (index `(y − 1) * 60 + (x − 1)`), each
 * `(attr << 8) | char`, exactly as tileGlyph would give them.
 */
export function renderBoardCells(board: Board, opts: RenderOptions = EDITOR_RENDER_OPTIONS): Uint16Array {
  // GetStatIdAt table: lowest stat index per tile (stats outside the playfield never match a tile).
  const statIndex = new Int32Array(BOARD_TILES).fill(-1)
  board.stats.forEach((s, i) => {
    if (s !== undefined && isPlayfield(s.x, s.y)) {
      const t = (s.y - 1) * BOARD_WIDTH + (s.x - 1)
      if (statIndex[t] === -1) statIndex[t] = i
    }
  })
  const ctx = makeContext(board, opts, (x, y) => statIndex[(y - 1) * BOARD_WIDTH + (x - 1)] ?? -1)
  const cells = new Uint16Array(BOARD_TILES)
  for (let y = 1; y <= BOARD_HEIGHT; y++) {
    for (let x = 1; x <= BOARD_WIDTH; x++) {
      const g = drawTile(ctx, x, y)
      cells[(y - 1) * BOARD_WIDTH + (x - 1)] = packCell(g.char, g.attr)
    }
  }
  return cells
}
