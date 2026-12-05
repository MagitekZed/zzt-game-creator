/**
 * Small canvas helpers shared by the board's canvases: environment check
 * (jsdom has no canvas), a 2D context getter that never throws, and a sprite
 * cache of CP437 glyphs (EGA 8×14, scale 1) for drawing with alpha
 * (ghosts, coloured empties) — the pixels come from the same pure blitter
 * as the board (WP0b renderGlyphPixels).
 */

import { renderGlyphPixels } from '../primitives'

/** False under jsdom (tests): skip drawing quietly instead of logging "not implemented". */
export function canUseCanvas(): boolean {
  if (typeof document === 'undefined') return false
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

export function context2d(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  if (!canvas || !canUseCanvas()) return null
  try {
    return canvas.getContext('2d')
  } catch {
    return null
  }
}

const sprites = new Map<number, HTMLCanvasElement>()

/** A 8×14 canvas with the glyph `ch` in `attr` (blink phase applied), cached. */
export function glyphSprite(ch: number, attr: number, blinkOn = true): HTMLCanvasElement | null {
  if (!canUseCanvas()) return null
  const key = ((blinkOn ? 1 : 0) << 16) | ((attr & 0xff) << 8) | (ch & 0xff)
  const hit = sprites.get(key)
  if (hit) return hit
  const g = renderGlyphPixels(ch, attr, 1, blinkOn)
  const c = document.createElement('canvas')
  c.width = g.width
  c.height = g.height
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(g.width, g.height)
  new Uint32Array(img.data.buffer, img.data.byteOffset, img.data.byteLength >>> 2).set(g.pixels)
  ctx.putImageData(img, 0, 0)
  if (sprites.size > 1024) sprites.clear()
  sprites.set(key, c)
  return c
}
