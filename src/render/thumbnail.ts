/**
 * Board thumbnails for board lists: one pixel per cell (60 x 25), each the
 * cell's dominant colour as drawn by core/render (so Empty is black, text
 * shows its background, dark boards can be previewed via the render options).
 *
 * Dominant colour of a cell (fg = attr & 15, bg = (attr >> 4) & 7):
 * - no lit pixels (space, NUL) or fg = bg → bg;
 * - glyph covers at least half the cell (█ ▓ ▒ ☻ …) → fg;
 * - smaller glyph on a black background (gems, keys, creatures) → fg, since
 *   it is the only colour in the cell;
 * - otherwise → bg (░ water/forest, text letters on their background).
 * Blink is ignored (glyphs count as visible).
 */

import { BOARD_HEIGHT, BOARD_WIDTH, type Board } from '../core/model'
import { PALETTE_RGB } from '../core/elements'
import { EDITOR_RENDER_OPTIONS, renderBoardCells, type RenderOptions } from '../core/render'
import { parseHexColor } from './canvas'
import { EGA_8X14, EGA_8X14_CELL_H, FONT_GLYPHS } from './font'

/** RGBA pixels, row-major; `new ImageData(t.data, t.width, t.height)` in a browser. */
export interface ThumbnailImage {
  readonly width: number
  readonly height: number
  readonly data: Uint8ClampedArray
}

export interface ThumbnailOptions {
  /** How to render the board first (default: the editor view). */
  readonly render?: RenderOptions
  /** 16 '#RRGGBB' colours (default PALETTE_RGB). */
  readonly palette?: readonly string[]
  /** Font used to measure glyph coverage (default EGA 8x14) and its cell height. */
  readonly font?: Uint8Array
  readonly cellH?: number
}

const coverageCache = new WeakMap<Uint8Array, Map<number, Uint16Array>>()

/** Lit pixels per glyph (8 columns x cellH rows). Cached per font. */
export function glyphCoverage(font: Uint8Array, cellH: number): Uint16Array {
  let byH = coverageCache.get(font)
  if (byH === undefined) {
    byH = new Map()
    coverageCache.set(font, byH)
  }
  let cov = byH.get(cellH)
  if (cov === undefined) {
    cov = new Uint16Array(FONT_GLYPHS)
    for (let ch = 0; ch < FONT_GLYPHS; ch++) {
      let n = 0
      for (let r = 0; r < cellH; r++) {
        let bits = font[ch * cellH + r] ?? 0
        while (bits !== 0) {
          n += bits & 1
          bits >>>= 1
        }
      }
      cov[ch] = n
    }
    byH.set(cellH, cov)
  }
  return cov
}

/** The palette index a cell contributes to its thumbnail pixel (rules in the module comment). */
export function dominantColorIndex(cell: number, coverage: Uint16Array, cellPixels: number): number {
  const ch = cell & 0xff
  const attr = (cell >>> 8) & 0xff
  const fg = attr & 0x0f
  const bg = (attr >> 4) & 0x07
  const lit = coverage[ch] ?? 0
  if (lit === 0 || fg === bg) return bg
  if (lit * 2 >= cellPixels) return fg
  return bg === 0 ? fg : bg
}

/** A `cols x rows` thumbnail of cells `(attr << 8) | char`. */
export function thumbnailFromCells(cells: Uint16Array, cols: number, rows: number, options: ThumbnailOptions = {}): ThumbnailImage {
  const font = options.font ?? EGA_8X14
  const cellH = options.cellH ?? EGA_8X14_CELL_H
  const rgb = (options.palette ?? PALETTE_RGB).map(parseHexColor)
  if (rgb.length !== 16) throw new RangeError(`a text-mode palette has 16 colours, got ${rgb.length}`)
  const coverage = glyphCoverage(font, cellH)
  const data = new Uint8ClampedArray(cols * rows * 4)
  for (let i = 0; i < cols * rows; i++) {
    const [r, g, b] = rgb[dominantColorIndex(cells[i] ?? 0, coverage, 8 * cellH)]
    data[i * 4] = r
    data[i * 4 + 1] = g
    data[i * 4 + 2] = b
    data[i * 4 + 3] = 255
  }
  return { width: cols, height: rows, data }
}

/** A 60 x 25 RGBA thumbnail of a board (1 pixel per tile). */
export function renderBoardThumbnail(board: Board, options: ThumbnailOptions = {}): ThumbnailImage {
  const cells = renderBoardCells(board, options.render ?? EDITOR_RENDER_OPTIONS)
  return thumbnailFromCells(cells, BOARD_WIDTH, BOARD_HEIGHT, options)
}
