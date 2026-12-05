/**
 * Software blitter for CP437 text cells (docs/DESIGN.md §3.7;
 * 05-ecosystem-and-playtest.md C.3, C.4; 02-elements.md §14, §18).
 *
 * Cells are `(attr << 8) | char` (core/render renderBoardCells). The
 * attribute is drawn the way ZZT 3.2's video mode shows it: foreground =
 * bits 0–3, background = bits 4–6 (colours 0–7 only), bit 7 = BLINK — the
 * glyph is shown in the foreground colour only in the blink-on phase and the
 * cell shows only its background in the blink-off phase (02 §14.2: ZZT never
 * turns blink off). `highBackground` is the non-authentic KevEdit/Zeta `-b`
 * preview where bit 7 selects bright backgrounds 8–15 instead.
 *
 * blitCellsToBuffer is pure (no DOM) and unit-tested in Node; blitCells and
 * CellBlitter put the result on a canvas through ImageData.
 */

import { PALETTE_RGB } from '../core/elements'
import { EGA_8X14, EGA_8X14_CELL_H, EGA_8X14_CELL_W, FONT_GLYPHS } from './font'

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04

/**
 * One ImageData pixel as a Uint32 in platform byte order, so that writing it
 * through a Uint32Array view over `ImageData.data` stores the bytes R, G, B, A.
 */
export function rgbaToPixel(r: number, g: number, b: number, a = 255): number {
  return LITTLE_ENDIAN
    ? (((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff)) >>> 0
    : (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | (a & 0xff)) >>> 0
}

/** Parses '#RRGGBB'. @throws RangeError for anything else. */
export function parseHexColor(hex: string): [r: number, g: number, b: number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (m === null) throw new RangeError(`expected a #RRGGBB colour, got ${JSON.stringify(hex)}`)
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
}

/**
 * The 16 text-mode colours as ImageData pixels (index = colour 0..15).
 * Default: PALETTE_RGB, the EGA/VGA default palette that Zeta uses (02 §18, 05 C.4).
 * @throws RangeError unless exactly 16 '#RRGGBB' colours are given.
 */
export function paletteToPixels(colors: readonly string[] = PALETTE_RGB): Uint32Array {
  if (colors.length !== 16) throw new RangeError(`a text-mode palette has 16 colours, got ${colors.length}`)
  return Uint32Array.from(colors, (c) => {
    const [r, g, b] = parseHexColor(c)
    return rgbaToPixel(r, g, b)
  })
}

/** PALETTE_RGB as pixels. Shared: never write to it. */
export const DEFAULT_PALETTE_PIXELS: Uint32Array = paletteToPixels(PALETTE_RGB)

// ---------------------------------------------------------------------------
// Attribute decoding
// ---------------------------------------------------------------------------

/** Text-mode attribute bit 7. */
export const ATTR_BLINK = 0x80

/**
 * Foreground and background colour indexes (0..15) a cell is painted with.
 * Authentic: bg = (attr >> 4) & 7; with bit 7 set the glyph is hidden (fg = bg)
 * in the blink-off phase. highBackground: bg = attr >> 4, no blinking.
 */
export function attrColors(attr: number, blinkOn: boolean, highBackground = false): { fg: number; bg: number } {
  const a = attr & 0xff
  if (highBackground) return { fg: a & 0x0f, bg: a >> 4 }
  const bg = (a >> 4) & 0x07
  return { fg: (a & ATTR_BLINK) !== 0 && !blinkOn ? bg : a & 0x0f, bg }
}

// ---------------------------------------------------------------------------
// Pure blitter
// ---------------------------------------------------------------------------

export interface BlitOptions {
  /**
   * The cells this buffer currently shows (from the previous blit into the
   * same buffer). When given, only cells that differ are redrawn, plus
   * blinking cells when the blink phase changed (dirty-cell update).
   */
  readonly prev?: Uint16Array | null
  /** The blink phase `prev` was drawn with. Unknown (undefined) = assume it changed. */
  readonly prevBlinkOn?: boolean
  /** Non-authentic preview: bit 7 = bright background instead of blink (05 C.1). */
  readonly highBackground?: boolean
}

/** A rectangle in pixels. */
export interface DirtyRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

function checkInt(name: string, v: number, min: number): void {
  if (!Number.isInteger(v) || v < min) throw new RangeError(`${name} must be an integer >= ${min}, got ${v}`)
}

/**
 * Draws `cols × rows` cells into a 32-bit pixel buffer `widthPx` pixels wide
 * (cell (cx, cy) at pixel (cx * cellW, cy * cellH)). Glyph rows come from
 * `font[ch * cellH + row]`, bit 7 = leftmost pixel. For `cellW` 9 the ninth
 * column repeats the eighth for characters $C0..$DF and is background
 * otherwise (VGA line-graphics rule); `cellW` < 8 crops.
 *
 * @returns the pixel bounding box of the redrawn cells, or null if none.
 * @throws RangeError when the geometry does not fit the buffers.
 */
export function blitCellsToBuffer(
  px: Uint32Array,
  widthPx: number,
  cells: Uint16Array,
  cols: number,
  rows: number,
  font: Uint8Array,
  cellW = EGA_8X14_CELL_W,
  cellH = EGA_8X14_CELL_H,
  blinkOn = true,
  palette: Uint32Array = DEFAULT_PALETTE_PIXELS,
  options: BlitOptions = {},
): DirtyRect | null {
  checkInt('cols', cols, 0)
  checkInt('rows', rows, 0)
  checkInt('cellW', cellW, 1)
  checkInt('cellH', cellH, 1)
  checkInt('widthPx', widthPx, cols * cellW)
  if (cellW > 9) throw new RangeError(`cellW must be 1..9, got ${cellW}`)
  if (cells.length < cols * rows) throw new RangeError(`need ${cols * rows} cells, got ${cells.length}`)
  if (font.length < FONT_GLYPHS * cellH) throw new RangeError(`font needs ${FONT_GLYPHS * cellH} bytes for cellH ${cellH}, got ${font.length}`)
  if (px.length < widthPx * rows * cellH) throw new RangeError(`pixel buffer needs ${widthPx * rows * cellH} pixels, got ${px.length}`)
  if (palette.length < 16) throw new RangeError(`palette needs 16 colours, got ${palette.length}`)

  const highBackground = options.highBackground === true
  const prev = options.prev !== undefined && options.prev !== null && options.prev.length >= cols * rows ? options.prev : null
  const blinkChanged = options.prevBlinkOn !== blinkOn
  const glyphCols = Math.min(cellW, 8)

  let minCx = cols
  let minCy = rows
  let maxCx = -1
  let maxCy = -1

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const i = cy * cols + cx
      const v = cells[i]
      if (prev !== null) {
        const same = prev[i] === v
        if (same && !(blinkChanged && !highBackground && (v & 0x8000) !== 0)) continue
      }
      const ch = v & 0xff
      const { fg, bg } = attrColors(v >>> 8, blinkOn, highBackground)
      const fgPx = palette[fg]
      const bgPx = palette[bg]
      const ninth = cellW === 9 && ch >= 0xc0 && ch <= 0xdf
      const glyphBase = ch * cellH
      let rowStart = cy * cellH * widthPx + cx * cellW
      for (let r = 0; r < cellH; r++) {
        const bits = font[glyphBase + r]
        let o = rowStart
        for (let b = 0; b < glyphCols; b++) px[o++] = (bits << b) & 0x80 ? fgPx : bgPx
        if (cellW === 9) px[o] = ninth && bits & 0x01 ? fgPx : bgPx
        rowStart += widthPx
      }
      if (cx < minCx) minCx = cx
      if (cx > maxCx) maxCx = cx
      if (cy < minCy) minCy = cy
      if (cy > maxCy) maxCy = cy
    }
  }
  if (maxCx < 0) return null
  return {
    x: minCx * cellW,
    y: minCy * cellH,
    width: (maxCx - minCx + 1) * cellW,
    height: (maxCy - minCy + 1) * cellH,
  }
}

// ---------------------------------------------------------------------------
// Canvas
// ---------------------------------------------------------------------------

/** The subset of CanvasRenderingContext2D the blitter needs (lets tests pass a stub). */
export type BlitContext = Pick<CanvasRenderingContext2D, 'createImageData' | 'putImageData'>

export interface BlitCellsOptions extends BlitOptions {
  /**
   * Reuse this ImageData (exactly cols·cellW × rows·cellH) as the back buffer.
   * Required for dirty updates: `prev` must describe what it holds.
   * Without it a fresh ImageData is created and fully drawn (prev is ignored).
   */
  readonly image?: ImageData
  /** Canvas position of the cell grid's top-left pixel. Default 0, 0. */
  readonly dx?: number
  readonly dy?: number
}

function pixelView(image: ImageData): Uint32Array {
  return new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.byteLength >>> 2)
}

/**
 * Draws cells on a canvas through ImageData. With `options.image` and
 * `options.prev`, only the changed cells are redrawn and only their bounding
 * rectangle is put on the canvas.
 * @returns the canvas-relative rectangle that was updated, or null.
 */
export function blitCells(
  ctx: BlitContext,
  cells: Uint16Array,
  cols: number,
  rows: number,
  font: Uint8Array = EGA_8X14,
  cellW = EGA_8X14_CELL_W,
  cellH = EGA_8X14_CELL_H,
  blinkOn = true,
  palette: Uint32Array = DEFAULT_PALETTE_PIXELS,
  options: BlitCellsOptions = {},
): DirtyRect | null {
  const w = cols * cellW
  const h = rows * cellH
  const reuse = options.image
  if (reuse !== undefined && (reuse.width !== w || reuse.height !== h)) {
    throw new RangeError(`image is ${reuse.width}x${reuse.height}, expected ${w}x${h}`)
  }
  const image = reuse ?? ctx.createImageData(w, h)
  const rect = blitCellsToBuffer(pixelView(image), w, cells, cols, rows, font, cellW, cellH, blinkOn, palette, {
    prev: reuse !== undefined ? options.prev : null,
    prevBlinkOn: options.prevBlinkOn,
    highBackground: options.highBackground,
  })
  if (rect === null) return null
  const dx = options.dx ?? 0
  const dy = options.dy ?? 0
  ctx.putImageData(image, dx, dy, rect.x, rect.y, rect.width, rect.height)
  return { x: dx + rect.x, y: dy + rect.y, width: rect.width, height: rect.height }
}

export interface CellBlitterOptions {
  readonly font?: Uint8Array
  readonly cellW?: number
  readonly cellH?: number
  readonly palette?: Uint32Array
  readonly highBackground?: boolean
}

/**
 * Stateful canvas painter for one cell grid: keeps the back buffer, the
 * cells last drawn and the blink phase, so each draw() repaints only what
 * changed (cells that differ, blinking cells on a phase flip). Drawing to a
 * different context or position, or changing palette/mode, repaints everything.
 */
export class CellBlitter {
  readonly cols: number
  readonly rows: number
  readonly font: Uint8Array
  readonly cellW: number
  readonly cellH: number
  private palette: Uint32Array
  private highBackground: boolean
  private image: ImageData | null = null
  private prev: Uint16Array | null = null
  private prevBlinkOn: boolean | undefined = undefined
  private lastCtx: BlitContext | null = null
  private lastDx = 0
  private lastDy = 0

  constructor(cols: number, rows: number, options: CellBlitterOptions = {}) {
    checkInt('cols', cols, 1)
    checkInt('rows', rows, 1)
    this.cols = cols
    this.rows = rows
    this.font = options.font ?? EGA_8X14
    this.cellW = options.cellW ?? EGA_8X14_CELL_W
    this.cellH = options.cellH ?? EGA_8X14_CELL_H
    this.palette = options.palette ?? DEFAULT_PALETTE_PIXELS
    this.highBackground = options.highBackground === true
  }

  get widthPx(): number {
    return this.cols * this.cellW
  }

  get heightPx(): number {
    return this.rows * this.cellH
  }

  setPalette(palette: Uint32Array): void {
    this.palette = palette
    this.invalidate()
  }

  setHighBackground(on: boolean): void {
    if (on !== this.highBackground) {
      this.highBackground = on
      this.invalidate()
    }
  }

  /** Forces the next draw() to repaint every cell (e.g. after the canvas was cleared or resized). */
  invalidate(): void {
    this.prev = null
    this.prevBlinkOn = undefined
  }

  /** Paints `cells` at (dx, dy). @returns the canvas rectangle updated, or null if nothing changed. */
  draw(ctx: BlitContext, cells: Uint16Array, blinkOn: boolean, dx = 0, dy = 0): DirtyRect | null {
    if (ctx !== this.lastCtx || this.image === null) {
      this.image = ctx.createImageData(this.widthPx, this.heightPx)
      this.lastCtx = ctx
      this.invalidate()
    }
    // The canvas only holds the grid where it was last put: a new position needs every cell.
    if (dx !== this.lastDx || dy !== this.lastDy) {
      this.lastDx = dx
      this.lastDy = dy
      this.invalidate()
    }
    const rect = blitCells(ctx, cells, this.cols, this.rows, this.font, this.cellW, this.cellH, blinkOn, this.palette, {
      image: this.image,
      prev: this.prev,
      prevBlinkOn: this.prevBlinkOn,
      highBackground: this.highBackground,
      dx,
      dy,
    })
    this.prev = cells.slice(0, this.cols * this.rows)
    this.prevBlinkOn = blinkOn
    return rect
  }
}
