import { describe, expect, it } from 'vitest'
import { DEFAULT_PALETTE_PIXELS } from '../../render/canvas'
import { EGA_8X14 } from '../../render/font'
import { GlyphAtlas, deviceScaleFor, drawGlyph, renderGlyphPixels, type GlyphContext } from './glyphAtlas'

const H = 14
const px = (i: number) => DEFAULT_PALETTE_PIXELS[i]

/** Expected 1× pixels straight from the font bits. */
function expectedCell(ch: number, fg: number, bg: number): number[] {
  const out: number[] = []
  for (let r = 0; r < H; r++) {
    const bits = EGA_8X14[ch * H + r]
    for (let b = 0; b < 8; b++) out.push((bits << b) & 0x80 ? px(fg) : px(bg))
  }
  return out
}

describe('renderGlyphPixels (pure blitter, UI-SPEC §3.4)', () => {
  it('draws ☻ (#2) white on blue exactly like the EGA 8x14 bitmap', () => {
    const g = renderGlyphPixels(2, 0x1f, 1, true)
    expect(g.width).toBe(8)
    expect(g.height).toBe(14)
    expect(Array.from(g.pixels)).toEqual(expectedCell(2, 15, 1))
  })

  it('scales by whole pixels with nearest neighbour', () => {
    const one = renderGlyphPixels(0xdb, 0x0e, 1, true) // █ yellow
    const three = renderGlyphPixels(0xdb, 0x0e, 3, true)
    expect(three.width).toBe(24)
    expect(three.height).toBe(42)
    for (let y = 0; y < 42; y++) {
      for (let x = 0; x < 24; x++) {
        expect(three.pixels[y * 24 + x]).toBe(one.pixels[Math.floor(y / 3) * 8 + Math.floor(x / 3)])
      }
    }
    const smiley = renderGlyphPixels(2, 0x1f, 2, true)
    // Row 2 of ☻ is 0x7E: pixel 0 background, pixel 1 foreground → device columns 0-1 bg, 2-3 fg.
    const row = 2 * 2 * 16
    expect(smiley.pixels[row + 0]).toBe(px(1))
    expect(smiley.pixels[row + 1]).toBe(px(1))
    expect(smiley.pixels[row + 2]).toBe(px(15))
    expect(smiley.pixels[row + 3]).toBe(px(15))
  })

  it('hides blinking glyphs in the blink-off phase and uses only 3 background bits', () => {
    // 0x9C: blink, background 1 (blue), foreground 12 (red).
    const on = renderGlyphPixels(2, 0x9c, 1, true)
    const off = renderGlyphPixels(2, 0x9c, 1, false)
    expect(Array.from(on.pixels)).toEqual(expectedCell(2, 12, 1))
    expect(new Set(off.pixels)).toEqual(new Set([px(1)]))
  })

  it('shows bright backgrounds in the non-authentic bright mode', () => {
    const g = renderGlyphPixels(2, 0x9c, 1, false, { highBackground: true })
    expect(Array.from(g.pixels)).toEqual(expectedCell(2, 12, 9))
  })
})

describe('deviceScaleFor', () => {
  it('never exceeds the CSS box and is at least 1', () => {
    expect(deviceScaleFor(1, 1)).toBe(1)
    expect(deviceScaleFor(2, 1)).toBe(2)
    expect(deviceScaleFor(1, 1.25)).toBe(1)
    expect(deviceScaleFor(1, 1.5)).toBe(1)
    expect(deviceScaleFor(2, 1.5)).toBe(3)
    expect(deviceScaleFor(2, 2)).toBe(4)
    expect(deviceScaleFor(1, 0.5)).toBe(1)
  })
})

describe('GlyphAtlas', () => {
  it('shares bitmaps between attributes that look the same and evicts least-recently used', () => {
    const atlas = new GlyphAtlas(2)
    const a = atlas.get(2, 0x9c, 1, true)
    const b = atlas.get(2, 0x1c, 1, true) // same colours without the blink bit
    expect(b).toBe(a)
    expect(atlas.size).toBe(1)
    atlas.get(3, 0x0f, 1, true)
    atlas.get(2, 0x1c, 1, true) // touch ☻ so ♥ is the oldest
    atlas.get(4, 0x0f, 1, true)
    expect(atlas.size).toBe(2)
    expect(atlas.get(2, 0x1c, 1, true)).toBe(a)
  })

  it('draws through ImageData at the given device position', () => {
    const puts: Array<{ data: Uint8ClampedArray; dx: number; dy: number }> = []
    const ctx: GlyphContext = {
      createImageData: ((w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4), colorSpace: 'srgb' })) as GlyphContext['createImageData'],
      putImageData: ((image: ImageData, dx: number, dy: number) => {
        puts.push({ data: image.data, dx, dy })
      }) as GlyphContext['putImageData'],
    }
    drawGlyph(ctx, 2, 0x1f, 2, true, 5, 7)
    expect(puts).toHaveLength(1)
    expect(puts[0].dx).toBe(5)
    expect(puts[0].dy).toBe(7)
    const expected = renderGlyphPixels(2, 0x1f, 2, true).pixels
    const got = new Uint32Array(puts[0].data.buffer)
    expect(Array.from(got)).toEqual(Array.from(expected))
  })
})
