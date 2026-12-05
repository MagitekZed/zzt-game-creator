/**
 * Adversarial verification of the DOM-side renderer: a per-pixel reference
 * for the blitter (02-elements.md §14.2 blink / backgrounds 0–7, §18 palette;
 * 05 C.3 font layout), dirty-rectangle bookkeeping, the blink clock and the
 * thumbnails, on DEMO.ZZT data.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseWorld } from '../core/format'
import { PALETTE_RGB } from '../core/elements'
import { renderBoardCells } from '../core/render'
import { BlinkClock } from './blink'
import { CellBlitter, DEFAULT_PALETTE_PIXELS, blitCellsToBuffer, type BlitContext } from './canvas'
import { EGA_8X14 } from './font'
import { renderBoardThumbnail } from './thumbnail'

const DEMO = new Uint8Array(readFileSync(new URL('../core/__fixtures__/DEMO.ZZT', import.meta.url)))
const demo = parseWorld(DEMO).world
const P = DEFAULT_PALETTE_PIXELS

/** Independent per-pixel reference: what a CGA/EGA text display with blink enabled shows. */
function refPixel(cells: Uint16Array, cols: number, cellW: number, cellH: number, px: number, py: number, blinkOn: boolean): number {
  const cx = Math.floor(px / cellW)
  const cy = Math.floor(py / cellH)
  const v = cells[cy * cols + cx]
  const ch = v & 0xff
  const attr = v >> 8
  const fg = attr & 15
  const bg = (attr >> 4) & 7
  const col = px % cellW
  const row = py % cellH
  const bits = EGA_8X14[ch * cellH + row]
  let on: boolean
  if (col < 8) on = ((bits >> (7 - col)) & 1) === 1
  else on = ch >= 0xc0 && ch <= 0xdf && (bits & 1) === 1 // VGA 9th column
  if (attr & 0x80 && !blinkOn) on = false
  return P[on ? fg : bg]
}

function fakeCtx(): BlitContext & { puts: number[][] } {
  const puts: number[][] = []
  return {
    puts,
    createImageData: ((w: number, h: number) =>
      ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h, colorSpace: 'srgb' }) as ImageData) as BlitContext['createImageData'],
    putImageData: ((_img: ImageData, ...args: number[]) => {
      puts.push(args)
    }) as BlitContext['putImageData'],
  }
}

describe('blitCellsToBuffer against a per-pixel reference', () => {
  it('every DEMO.ZZT board, both blink phases, 8- and 9-pixel cells', () => {
    for (const b of [demo.boards[0], demo.boards[6], demo.boards[7]]) {
      const cells = renderBoardCells(b, { mode: 'editor' })
      for (const cellW of [8, 9]) {
        for (const blinkOn of [true, false]) {
          const w = 60 * cellW
          const h = 25 * 14
          const px = new Uint32Array(w * h)
          blitCellsToBuffer(px, w, cells, 60, 25, EGA_8X14, cellW, 14, blinkOn)
          let bad = 0
          for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * w + x] !== refPixel(cells, 60, cellW, 14, x, y, blinkOn)) bad++
          expect(bad).toBe(0)
        }
      }
    }
  })

  it('a dirty update after both a cell change and a blink flip equals a full redraw', () => {
    const a = renderBoardCells(demo.boards[6])
    const bCells = a.slice()
    bCells[100] = 0x4f41
    bCells[1499] = 0x8e02
    const w = 480
    const px = new Uint32Array(w * 350)
    blitCellsToBuffer(px, w, a, 60, 25, EGA_8X14, 8, 14, true)
    blitCellsToBuffer(px, w, bCells, 60, 25, EGA_8X14, 8, 14, false, P, { prev: a, prevBlinkOn: true })
    const full = new Uint32Array(w * 350)
    blitCellsToBuffer(full, w, bCells, 60, 25, EGA_8X14, 8, 14, false)
    expect(px).toEqual(full)
    // Same cells, same phase: nothing to do.
    expect(blitCellsToBuffer(px, w, bCells, 60, 25, EGA_8X14, 8, 14, false, P, { prev: bCells, prevBlinkOn: false })).toBeNull()
  })
})

describe('CellBlitter', () => {
  it('repaints everything when drawn at a different position, even if the cells did not change', () => {
    const ctx = fakeCtx()
    const blit = new CellBlitter(2, 1)
    const cells = new Uint16Array([0x1f02, 0x0e41])
    blit.draw(ctx, cells, true, 0, 0)
    const rect = blit.draw(ctx, cells, true, 100, 50)
    expect(rect).toEqual({ x: 100, y: 50, width: 16, height: 14 })
    expect(ctx.puts.at(-1)).toEqual([100, 50, 0, 0, 16, 14])
    // Same position again: nothing to repaint.
    expect(blit.draw(ctx, cells, true, 100, 50)).toBeNull()
  })

  it('a blink flip repaints only blinking cells, and the canvas gets just their rectangle', () => {
    const ctx = fakeCtx()
    const blit = new CellBlitter(3, 1)
    const cells = new Uint16Array([0x0f41, 0x8f42, 0x0f43])
    blit.draw(ctx, cells, true)
    expect(blit.draw(ctx, cells, false)).toEqual({ x: 8, y: 0, width: 8, height: 14 })
  })
})

describe('BlinkClock edge cases', () => {
  function harness(): { clock: BlinkClock; advance: (ms: number) => void; t: () => number } {
    let now = 0
    let pending: { at: number; fn: () => void } | undefined
    const clock = new BlinkClock({
      now: () => now,
      setTimer: (fn, ms) => {
        pending = { at: now + ms, fn }
        return pending
      },
      clearTimer: (h) => {
        if (pending === h) pending = undefined
      },
    })
    const advance = (ms: number): void => {
      const end = now + ms
      while (pending !== undefined && pending.at <= end) {
        const p = pending
        pending = undefined
        now = p.at
        p.fn()
      }
      now = end
    }
    return { clock, advance, t: () => now }
  }

  it('flips every 267 ms (half of 534) and a listener added twice is called once per flip', () => {
    const { clock, advance } = harness()
    const seen: boolean[] = []
    const l = (on: boolean): void => {
      seen.push(on)
    }
    clock.subscribe(l)
    clock.subscribe(l)
    advance(266)
    expect(seen).toEqual([])
    advance(1)
    expect(seen).toEqual([false])
    advance(267)
    expect(seen).toEqual([false, true])
  })

  it('pause while nobody listens, then subscribe, then resume', () => {
    const { clock, advance } = harness()
    clock.pause(false)
    const seen: boolean[] = []
    clock.subscribe((on) => seen.push(on))
    expect(clock.blinkOn).toBe(false)
    advance(1000)
    expect(seen).toEqual([])
    clock.resume()
    expect(seen).toEqual([true])
    advance(267)
    expect(seen).toEqual([true, false])
  })
})

describe('renderBoardThumbnail on DEMO.ZZT', () => {
  it('the player ☻ ($1F) shows its white foreground; every pixel is opaque', () => {
    const b = demo.boards[0]
    const t = renderBoardThumbnail(b)
    const rgb = (x: number, y: number): string => {
      const i = ((y - 1) * 60 + (x - 1)) * 4
      return '#' + [t.data[i], t.data[i + 1], t.data[i + 2]].map((v) => v.toString(16).padStart(2, '0').toUpperCase()).join('')
    }
    const p = b.stats[0]
    // ☻ lights 60 of 112 pixels (≥ half) → foreground white.
    expect(rgb(p.x, p.y)).toBe(PALETTE_RGB[15])
    for (let i = 3; i < t.data.length; i += 4) expect(t.data[i]).toBe(255)
  })
})
