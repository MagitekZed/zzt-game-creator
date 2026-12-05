/**
 * Board thumbnails: one RGBA pixel per tile in the cell's dominant colour.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { tileIndex, type Board } from '../core/model'
import { E } from '../core/elements'
import { createBoard } from '../core/create'
import { parseWorld } from '../core/format'
import { dominantColorIndex, glyphCoverage, renderBoardThumbnail, thumbnailFromCells } from './thumbnail'
import { EGA_8X14 } from './font'

const rgbaAt = (t: { data: Uint8ClampedArray; width: number }, x: number, y: number): number[] =>
  Array.from(t.data.subarray(((y - 1) * t.width + (x - 1)) * 4, ((y - 1) * t.width + x) * 4))

function boardWith(tiles: ReadonlyArray<readonly [number, number, number, number]>): Board {
  const b = createBoard()
  const elements = b.elements.slice()
  const colors = b.colors.slice()
  for (const [x, y, e, c] of tiles) {
    elements[tileIndex(x, y)] = e
    colors[tileIndex(x, y)] = c
  }
  return { ...b, elements, colors }
}

describe('glyph coverage', () => {
  it('counts lit pixels per glyph', () => {
    const cov = glyphCoverage(EGA_8X14, 14)
    expect(cov[32]).toBe(0)
    expect(cov[219]).toBe(112)
    expect(cov[2]).toBe(60) // ☻
    expect(glyphCoverage(EGA_8X14, 14)).toBe(cov) // cached
  })

  it('dominant colour rules', () => {
    const cov = glyphCoverage(EGA_8X14, 14)
    const d = (char: number, attr: number) => dominantColorIndex((attr << 8) | char, cov, 112)
    expect(d(32, 0x1f)).toBe(1) // space → bg
    expect(d(219, 0x0e)).toBe(14) // █ → fg
    expect(d(2, 0x1f)).toBe(15) // ☻ covers > half → fg
    expect(d(176, 0x9f)).toBe(1) // ░ water on blue → bg
    expect(d(4, 0x0d)).toBe(13) // small ♦ on black → fg
    expect(d(65, 0x4f)).toBe(4) // letter on red → bg
    expect(d(219, 0x11)).toBe(1) // fg = bg
  })
})

describe('renderBoardThumbnail', () => {
  it('is 60 x 25 RGBA', () => {
    const t = renderBoardThumbnail(createBoard())
    expect(t.width).toBe(60)
    expect(t.height).toBe(25)
    expect(t.data).toBeInstanceOf(Uint8ClampedArray)
    expect(t.data).toHaveLength(60 * 25 * 4)
  })

  it('BoardCreate: yellow border, black floor, white player', () => {
    const t = renderBoardThumbnail(createBoard())
    expect(rgbaAt(t, 1, 1)).toEqual([0xff, 0xff, 0x55, 0xff]) // Normal ▓ $0E
    expect(rgbaAt(t, 10, 10)).toEqual([0, 0, 0, 0xff]) // Empty
    expect(rgbaAt(t, 30, 12)).toEqual([0xff, 0xff, 0xff, 0xff]) // ☻ $1F
  })

  it('water shows its background, a gem its foreground, text its background', () => {
    const b = boardWith([
      [5, 5, E.WATER, 0x9f],
      [6, 5, E.GEM, 0x0a],
      [7, 5, E.TEXT_RED, 65],
    ])
    const t = renderBoardThumbnail(b)
    expect(rgbaAt(t, 5, 5)).toEqual([0x00, 0x00, 0xaa, 0xff])
    expect(rgbaAt(t, 6, 5)).toEqual([0x55, 0xff, 0x55, 0xff])
    expect(rgbaAt(t, 7, 5)).toEqual([0xaa, 0x00, 0x00, 0xff])
  })

  it('follows the render options (dark board in game mode)', () => {
    const base = createBoard()
    const dark: Board = { ...base, info: { ...base.info, isDark: 1 } }
    const t = renderBoardThumbnail(dark, { render: { mode: 'game' } })
    expect(rgbaAt(t, 10, 10)).toEqual([0xaa, 0xaa, 0xaa, 0xff]) // ░ $07 on black → fg grey
    expect(rgbaAt(renderBoardThumbnail(dark), 10, 10)).toEqual([0, 0, 0, 0xff]) // editor: lit
  })

  it('renders every DEMO.ZZT board', () => {
    const demo = new Uint8Array(readFileSync(new URL('../core/__fixtures__/DEMO.ZZT', import.meta.url)))
    for (const b of parseWorld(demo).world.boards) expect(renderBoardThumbnail(b).data).toHaveLength(6000)
  })

  it('thumbnailFromCells accepts any grid', () => {
    const t = thumbnailFromCells(Uint16Array.of((0x0c << 8) | 219, 0), 2, 1)
    expect(Array.from(t.data)).toEqual([0xff, 0x55, 0x55, 0xff, 0, 0, 0, 0xff])
  })
})
