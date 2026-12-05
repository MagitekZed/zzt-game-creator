/**
 * Glyph pixels for chrome (palette rows, swatches, pickers, badges): one
 * CP437 cell drawn with the board's EGA 8x14 font through the same pure
 * blitter the board uses (src/render blitCellsToBuffer), so chrome glyphs
 * match the board exactly (UI-SPEC §3.4). Scaled by whole device pixels
 * (nearest neighbour), cached in an LRU atlas.
 */

import { DEFAULT_PALETTE_PIXELS, attrColors, blitCellsToBuffer } from '../../render/canvas'
import { EGA_8X14, EGA_8X14_CELL_H, EGA_8X14_CELL_W } from '../../render/font'

/** animate: bit 7 blinks with the shared BlinkClock · still: glyph always shown · bright: bit 7 = bright background (non-authentic preview). */
export type GlyphBlinkMode = 'animate' | 'still' | 'bright'

export interface GlyphPixels {
  width: number
  height: number
  /** One Uint32 per pixel in platform byte order (write through ImageData.data's buffer). */
  pixels: Uint32Array
}

export interface GlyphRenderOptions {
  /** Bit 7 selects bright backgrounds 8–15 instead of blinking. */
  highBackground?: boolean
  /** Font bytes (256 × cellH, bit 7 = leftmost). Default EGA_8X14. */
  font?: Uint8Array
  cellH?: number
  /** 16 palette pixels (src/render paletteToPixels). Default PALETTE_RGB. */
  palette?: Uint32Array
}

/**
 * Device scale for a glyph shown at integer CSS `scale` on a `dpr` screen:
 * the largest whole number of device pixels per font pixel that does not
 * exceed the CSS box (so nearest-neighbour upscaling never drops rows).
 */
export function deviceScaleFor(scale: number, dpr: number): number {
  return Math.max(1, Math.floor(scale * dpr + 1e-6))
}

/**
 * Pixels of one cell: `ch` in `attr` (ZZT text attribute: fg bits 0–3,
 * bg bits 4–6, bit 7 blink), at integer `scale`. In the blink-off phase a
 * blinking cell shows only its background, as in ZZT.
 */
export function renderGlyphPixels(
  ch: number,
  attr: number,
  scale: number,
  blinkOn: boolean,
  options: GlyphRenderOptions = {},
): GlyphPixels {
  const font = options.font ?? EGA_8X14
  const cellH = options.cellH ?? (options.font ? Math.floor(font.length / 256) : EGA_8X14_CELL_H)
  const cellW = EGA_8X14_CELL_W
  const s = Math.max(1, Math.floor(scale))
  const base = new Uint32Array(cellW * cellH)
  const cells = Uint16Array.of(((attr & 0xff) << 8) | (ch & 0xff))
  blitCellsToBuffer(base, cellW, cells, 1, 1, font, cellW, cellH, blinkOn, options.palette ?? DEFAULT_PALETTE_PIXELS, {
    highBackground: options.highBackground,
  })
  if (s === 1) return { width: cellW, height: cellH, pixels: base }
  const w = cellW * s
  const h = cellH * s
  const out = new Uint32Array(w * h)
  for (let y = 0; y < h; y++) {
    const srcRow = Math.floor(y / s) * cellW
    const dstRow = y * w
    for (let x = 0; x < w; x++) out[dstRow + x] = base[srcRow + Math.floor(x / s)]
  }
  return { width: w, height: h, pixels: out }
}

/** The canvas calls a glyph draw needs (lets tests pass a stub). */
export type GlyphContext = Pick<CanvasRenderingContext2D, 'createImageData' | 'putImageData'>

/**
 * LRU cache of rendered cells keyed by what they look like
 * (char, resolved fg/bg, scale), so all glyphs share bitmaps.
 */
export class GlyphAtlas {
  private readonly cache = new Map<number, GlyphPixels>()
  readonly capacity: number
  private readonly options: GlyphRenderOptions

  constructor(capacity = 2048, options: GlyphRenderOptions = {}) {
    this.capacity = Math.max(1, capacity)
    this.options = options
  }

  get size(): number {
    return this.cache.size
  }

  /** Cached pixels for a cell. Do not modify the returned array. */
  get(ch: number, attr: number, scale: number, blinkOn: boolean, highBackground = false): GlyphPixels {
    const s = Math.max(1, Math.floor(scale))
    const { fg, bg } = attrColors(attr, blinkOn, highBackground)
    // Colours are resolved, so the key no longer depends on blink or mode.
    const key = (ch & 0xff) | (fg << 8) | (bg << 12) | (s << 16)
    const hit = this.cache.get(key)
    if (hit) {
      this.cache.delete(key)
      this.cache.set(key, hit)
      return hit
    }
    // Render with an attribute that already has the resolved colours and no blink bit.
    const resolved = renderGlyphPixels(ch, (bg << 4) | fg, s, true, { ...this.options, highBackground: bg > 7 })
    this.cache.set(key, resolved)
    if (this.cache.size > this.capacity) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    return resolved
  }

  /** Draws a cell at device pixel (dx, dy) of `ctx`. */
  draw(ctx: GlyphContext, ch: number, attr: number, scale: number, blinkOn: boolean, dx = 0, dy = 0, highBackground = false): void {
    const g = this.get(ch, attr, scale, blinkOn, highBackground)
    const image = ctx.createImageData(g.width, g.height)
    new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.byteLength >>> 2).set(g.pixels)
    ctx.putImageData(image, dx, dy)
  }

  clear(): void {
    this.cache.clear()
  }
}

/** The app-wide atlas used by <Glyph> and drawGlyph. */
export const glyphAtlas = new GlyphAtlas()

/**
 * Draws one CP437 cell on a canvas at integer device `scale` (UI-SPEC C4
 * `drawGlyph(ctx, ch, attr, scale, blinkOn)`), from the shared atlas.
 */
export function drawGlyph(
  ctx: GlyphContext,
  ch: number,
  attr: number,
  scale: number,
  blinkOn: boolean,
  dx = 0,
  dy = 0,
  mode: GlyphBlinkMode = 'animate',
): void {
  glyphAtlas.draw(ctx, ch, attr, scale, mode === 'animate' ? blinkOn : true, dx, dy, mode === 'bright')
}
