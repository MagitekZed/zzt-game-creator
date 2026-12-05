/**
 * Pixel tests for the cell blitter (05-ecosystem-and-playtest.md C.3, C.4;
 * 02-elements.md §14.2 blink, §18 palette).
 */

import { describe, expect, it } from 'vitest'
import { PALETTE_RGB } from '../core/elements'
import {
  CellBlitter,
  DEFAULT_PALETTE_PIXELS,
  attrColors,
  blitCells,
  blitCellsToBuffer,
  paletteToPixels,
  parseHexColor,
  rgbaToPixel,
  type BlitContext,
} from './canvas'
import { EGA_8X14 } from './font'

const P = DEFAULT_PALETTE_PIXELS
const cell = (char: number, attr: number): number => (attr << 8) | char

/** Pixels of one 8-wide cell row, as palette indexes ('.' for anything else). */
function rowIndexes(px: Uint32Array, widthPx: number, x0: number, y: number, n = 8): number[] {
  return Array.from({ length: n }, (_, i) => P.indexOf(px[y * widthPx + x0 + i]))
}

/** A fake 2D context recording putImageData calls (Node has no canvas). */
function fakeCtx(): BlitContext & { puts: unknown[][] } {
  const puts: unknown[][] = []
  return {
    puts,
    createImageData: ((w: number, h: number) =>
      ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h, colorSpace: 'srgb' }) as ImageData) as BlitContext['createImageData'],
    putImageData: ((...args: unknown[]) => {
      puts.push(args)
    }) as BlitContext['putImageData'],
  }
}

describe('palette (02 §18, 05 C.4)', () => {
  it('pixels store R, G, B, A bytes in ImageData order', () => {
    const px = new Uint32Array([rgbaToPixel(0x12, 0x34, 0x56)])
    expect(Array.from(new Uint8Array(px.buffer))).toEqual([0x12, 0x34, 0x56, 0xff])
  })

  it('default palette = PALETTE_RGB (brown #AA5500 at 6)', () => {
    expect(P).toHaveLength(16)
    const bytes = new Uint8Array(P.buffer)
    expect(Array.from(bytes.subarray(6 * 4, 6 * 4 + 4))).toEqual([0xaa, 0x55, 0x00, 0xff])
    expect(Array.from(bytes.subarray(9 * 4, 9 * 4 + 4))).toEqual([0x55, 0x55, 0xff, 0xff])
    expect(paletteToPixels(PALETTE_RGB)).toEqual(P)
  })

  it('rejects malformed palettes', () => {
    expect(() => paletteToPixels(['#000000'])).toThrow(RangeError)
    expect(() => parseHexColor('red')).toThrow(RangeError)
  })
})

describe('attrColors (02 §14.2)', () => {
  it('fg = bits 0–3, bg = bits 4–6; bit 7 hides the glyph in the off phase', () => {
    expect(attrColors(0x1f, true)).toEqual({ fg: 15, bg: 1 })
    expect(attrColors(0x9f, true)).toEqual({ fg: 15, bg: 1 })
    expect(attrColors(0x9f, false)).toEqual({ fg: 1, bg: 1 })
    expect(attrColors(0x1f, false)).toEqual({ fg: 15, bg: 1 })
    expect(attrColors(0xf9, false)).toEqual({ fg: 7, bg: 7 })
  })

  it('highBackground: bg = attr >> 4 (0..15), never blinks', () => {
    expect(attrColors(0x9f, false, true)).toEqual({ fg: 15, bg: 9 })
    expect(attrColors(0xf9, true, true)).toEqual({ fg: 9, bg: 15 })
  })
})

describe('blitCellsToBuffer', () => {
  it('draws glyph rows MSB-first in fg/bg (☻ white on blue)', () => {
    const px = new Uint32Array(8 * 14)
    blitCellsToBuffer(px, 8, Uint16Array.of(cell(2, 0x1f)), 1, 1, EGA_8X14)
    expect(rowIndexes(px, 8, 0, 0)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]) // row 0 = 0x00
    expect(rowIndexes(px, 8, 0, 2)).toEqual([1, 15, 15, 15, 15, 15, 15, 1]) // 0x7E
    expect(rowIndexes(px, 8, 0, 4)).toEqual([15, 15, 1, 15, 15, 1, 15, 15]) // 0xDB
  })

  it('places cell (cx, cy) at (cx * cellW, cy * cellH)', () => {
    const w = 3 * 8
    const px = new Uint32Array(w * 2 * 14)
    const cells = Uint16Array.of(cell(32, 0x00), cell(32, 0x00), cell(32, 0x00), cell(32, 0x00), cell(32, 0x00), cell(219, 0x0e))
    blitCellsToBuffer(px, w, cells, 3, 2, EGA_8X14)
    expect(rowIndexes(px, w, 16, 14)).toEqual(Array(8).fill(14)) // █ yellow at (2, 1)
    expect(rowIndexes(px, w, 8, 14)).toEqual(Array(8).fill(0))
    expect(rowIndexes(px, w, 16, 13)).toEqual(Array(8).fill(0))
  })

  it('blink bit: glyph in fg during blink-on, background only during blink-off', () => {
    const px = new Uint32Array(8 * 14)
    const cells = Uint16Array.of(cell(219, 0x9e)) // █ yellow on blue, blinking
    blitCellsToBuffer(px, 8, cells, 1, 1, EGA_8X14, 8, 14, true)
    expect(rowIndexes(px, 8, 0, 5)).toEqual(Array(8).fill(14))
    blitCellsToBuffer(px, 8, cells, 1, 1, EGA_8X14, 8, 14, false)
    expect(rowIndexes(px, 8, 0, 5)).toEqual(Array(8).fill(1))
    // Non-blinking cells are unaffected by the phase.
    blitCellsToBuffer(px, 8, Uint16Array.of(cell(219, 0x1e)), 1, 1, EGA_8X14, 8, 14, false)
    expect(rowIndexes(px, 8, 0, 5)).toEqual(Array(8).fill(14))
  })

  it('background colours are 0–7 in the authentic mode, 0–15 with highBackground', () => {
    const px = new Uint32Array(8 * 14)
    blitCellsToBuffer(px, 8, Uint16Array.of(cell(32, 0xc0)), 1, 1, EGA_8X14) // bg bits 1100 → 4 (red)
    expect(rowIndexes(px, 8, 0, 0)).toEqual(Array(8).fill(4))
    blitCellsToBuffer(px, 8, Uint16Array.of(cell(32, 0xc0)), 1, 1, EGA_8X14, 8, 14, false, P, { highBackground: true })
    expect(rowIndexes(px, 8, 0, 0)).toEqual(Array(8).fill(12))
  })

  it('dirty cells: unchanged cells are not touched, changed cells are, and the rect covers them', () => {
    const cols = 4
    const w = cols * 8
    const px = new Uint32Array(w * 14)
    const a = Uint16Array.of(cell(65, 0x0f), cell(66, 0x0f), cell(67, 0x0f), cell(68, 0x0f))
    expect(blitCellsToBuffer(px, w, a, cols, 1, EGA_8X14)).toEqual({ x: 0, y: 0, width: 32, height: 14 })
    const SENTINEL = 0x12345678
    px.fill(SENTINEL)
    expect(blitCellsToBuffer(px, w, a, cols, 1, EGA_8X14, 8, 14, true, P, { prev: a, prevBlinkOn: true })).toBeNull()
    expect(px.every((v) => v === SENTINEL)).toBe(true)
    const b = a.slice()
    b[2] = cell(219, 0x0c)
    expect(blitCellsToBuffer(px, w, b, cols, 1, EGA_8X14, 8, 14, true, P, { prev: a, prevBlinkOn: true })).toEqual({
      x: 16,
      y: 0,
      width: 8,
      height: 14,
    })
    expect(rowIndexes(px, w, 16, 7)).toEqual(Array(8).fill(12))
    expect(px[7 * w + 15]).toBe(SENTINEL)
    expect(px[7 * w + 24]).toBe(SENTINEL)
  })

  it('dirty cells: a blink phase change redraws only blinking cells', () => {
    const w = 3 * 8
    const px = new Uint32Array(w * 14)
    const cells = Uint16Array.of(cell(219, 0x0e), cell(219, 0x9e), cell(219, 0x0e))
    blitCellsToBuffer(px, w, cells, 3, 1, EGA_8X14, 8, 14, true)
    const rect = blitCellsToBuffer(px, w, cells, 3, 1, EGA_8X14, 8, 14, false, P, { prev: cells, prevBlinkOn: true })
    expect(rect).toEqual({ x: 8, y: 0, width: 8, height: 14 })
    expect(rowIndexes(px, w, 8, 3)).toEqual(Array(8).fill(1))
    expect(rowIndexes(px, w, 0, 3)).toEqual(Array(8).fill(14))
    // Unknown previous phase: blinking cells are redrawn to be safe.
    expect(blitCellsToBuffer(px, w, cells, 3, 1, EGA_8X14, 8, 14, false, P, { prev: cells })).toEqual(rect)
  })

  it('cellW 9: line-graphics $C0..$DF extend into column 9, others get background', () => {
    const w = 2 * 9
    const px = new Uint32Array(w * 14)
    // ─ ($C4) is line graphics; ▓ ($B2) is not, though its rows have bit 0 set.
    blitCellsToBuffer(px, w, Uint16Array.of(cell(0xc4, 0x0f), cell(0xb2, 0x0f)), 2, 1, EGA_8X14, 9, 14)
    const dash = EGA_8X14.subarray(0xc4 * 14, 0xc4 * 14 + 14).findIndex((r) => r === 0xff)
    expect(rowIndexes(px, w, 0, dash, 9)).toEqual(Array(9).fill(15))
    const shade = EGA_8X14.subarray(0xb2 * 14, 0xb2 * 14 + 14)
    const r = shade.findIndex((row) => (row & 1) === 1)
    expect(r).toBeGreaterThanOrEqual(0)
    expect(rowIndexes(px, w, 9, r, 9)[7]).toBe(15)
    for (let y = 0; y < 14; y++) expect(rowIndexes(px, w, 17, y, 1)).toEqual([0])
  })

  it('rejects buffers that are too small', () => {
    const cells = new Uint16Array(4)
    expect(() => blitCellsToBuffer(new Uint32Array(10), 16, cells, 2, 2, EGA_8X14)).toThrow(RangeError)
    expect(() => blitCellsToBuffer(new Uint32Array(16 * 28), 8, cells, 2, 2, EGA_8X14)).toThrow(RangeError)
    expect(() => blitCellsToBuffer(new Uint32Array(16 * 28), 16, cells, 2, 2, new Uint8Array(10))).toThrow(RangeError)
    expect(() => blitCellsToBuffer(new Uint32Array(16 * 28), 16, new Uint16Array(3), 2, 2, EGA_8X14)).toThrow(RangeError)
  })
})

describe('blitCells / CellBlitter (ImageData)', () => {
  it('blitCells without a reused image draws everything and puts the whole grid', () => {
    const ctx = fakeCtx()
    const rect = blitCells(ctx, Uint16Array.of(cell(2, 0x1f), cell(32, 0x40)), 2, 1, EGA_8X14, 8, 14, true, P, { dx: 5, dy: 7 })
    expect(rect).toEqual({ x: 5, y: 7, width: 16, height: 14 })
    expect(ctx.puts).toHaveLength(1)
    const [image, dx, dy, sx, sy, sw, sh] = ctx.puts[0]!
    expect([dx, dy, sx, sy, sw, sh]).toEqual([5, 7, 0, 0, 16, 14])
    const data = (image as ImageData).data
    // Pixel (8, 0) is the second cell's red background: RGBA AA 00 00 FF.
    expect(Array.from(data.subarray(8 * 4, 8 * 4 + 4))).toEqual([0xaa, 0x00, 0x00, 0xff])
  })

  it('CellBlitter repaints only what changed and puts only the dirty rectangle', () => {
    const ctx = fakeCtx()
    const blitter = new CellBlitter(60, 25)
    expect(blitter.widthPx).toBe(480)
    expect(blitter.heightPx).toBe(350)
    const cells = new Uint16Array(1500).fill(cell(32, 0x0f))
    expect(blitter.draw(ctx, cells, true)).toEqual({ x: 0, y: 0, width: 480, height: 350 })
    expect(blitter.draw(ctx, cells, false)).toBeNull() // no blinking cells
    const next = cells.slice()
    next[2 * 60 + 3] = cell(2, 0x1f)
    expect(blitter.draw(ctx, next, false)).toEqual({ x: 24, y: 28, width: 8, height: 14 })
    expect(ctx.puts.at(-1)!.slice(1)).toEqual([0, 0, 24, 28, 8, 14])
    // A different context gets a full repaint.
    expect(blitter.draw(fakeCtx(), next, false)).toEqual({ x: 0, y: 0, width: 480, height: 350 })
    blitter.invalidate()
    expect(blitter.draw(ctx, next, false)).toEqual({ x: 0, y: 0, width: 480, height: 350 })
  })
})
