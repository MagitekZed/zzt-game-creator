/**
 * The renderer on the official DEMO.ZZT (written by ZZT 3.2): every board,
 * every element present, every view renders without throwing, plus golden
 * cells checked by hand against BoardDrawTile / the DrawProcs (02 §10–§16).
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BOARD_TILES, tileIndex, type Board } from '../model'
import { E } from '../elements'
import { parseWorld } from '../format'
import { DARKNESS_GLYPH, packCell, renderBoardCells, tileGlyph, type RenderOptions } from './tile'

const DEMO = new Uint8Array(readFileSync(new URL('../__fixtures__/DEMO.ZZT', import.meta.url)))
const { world } = parseWorld(DEMO)
const board = (i: number): Board => {
  const b = world.boards[i]
  if (b === undefined) throw new Error(`DEMO.ZZT has no board ${i}`)
  return b
}
const ch = (s: string): number => s.charCodeAt(0)

describe('DEMO.ZZT renders', () => {
  const views: RenderOptions[] = [
    { mode: 'editor' },
    { mode: 'game' },
    { mode: 'game', torch: 'player' },
    { mode: 'editor', monochrome: true },
    { mode: 'game', dark: true, torch: 'player', monochrome: true },
    ...[1, 2, 3, 5, 7, 11, 419, 420].map((tick): RenderOptions => ({ mode: 'game', tick })),
  ]

  it('every board in every view without throwing, cells consistent with tileGlyph, data untouched', () => {
    expect(world.boards).toHaveLength(16)
    const seen = new Set<number>()
    for (const b of world.boards) {
      const elements = b.elements.slice()
      const colors = b.colors.slice()
      for (const opts of views) {
        const cells = renderBoardCells(b, opts)
        expect(cells).toHaveLength(BOARD_TILES)
        for (let t = 0; t < BOARD_TILES; t++) {
          seen.add(b.elements[t])
          const g = tileGlyph(b, (t % 60) + 1, Math.floor(t / 60) + 1, opts)
          expect(cells[t]).toBe(packCell(g.char, g.attr))
        }
      }
      expect(b.elements).toEqual(elements)
      expect(b.colors).toEqual(colors)
    }
    // DEMO.ZZT has every DrawProc element except Star, Transporter and Counter conveyor (tested synthetically in tile.test.ts).
    for (const e of [E.LINE, E.DUPLICATOR, E.BOMB, E.CONVEYOR_CW, E.BLINK_WALL, E.OBJECT, E.SPINNING_GUN, E.PUSHER, E.INVISIBLE]) {
      expect(seen.has(e)).toBe(true)
    }
  })
})

describe('DEMO.ZZT golden cells', () => {
  it('board 0: player ☻ $1F; text tiles draw their colour byte', () => {
    const b = board(0)
    const p = b.stats[0]
    expect(tileGlyph(b, p.x, p.y)).toEqual({ char: 2, attr: 0x1f })
    // (10,22) E_TEXT_YELLOW holding a space; (6,16) E_TEXT_WHITE holding a space.
    expect(b.elements[tileIndex(10, 22)]).toBe(E.TEXT_YELLOW)
    expect(tileGlyph(b, 10, 22)).toEqual({ char: b.colors[tileIndex(10, 22)], attr: 0x6f })
    expect(tileGlyph(b, 6, 16)).toEqual({ char: b.colors[tileIndex(6, 16)], attr: 0x0f })
  })

  it('board 1 "Menu": line walls join only to lines (solid walls ignored)', () => {
    const b = board(1)
    // Row 2 from x = 13: lines with solid walls above (row 1) and lines below.
    expect(b.elements[tileIndex(13, 2)]).toBe(E.LINE)
    expect(b.elements[tileIndex(13, 1)]).toBe(E.SOLID)
    expect(tileGlyph(b, 13, 2).char).toBe(201) // ╔: S + E
    expect(tileGlyph(b, 14, 2).char).toBe(203) // ╦: S + W + E
    expect(tileGlyph(b, 15, 2).char).toBe(205) // ═: W + E (text below, not a line)
    expect(tileGlyph(b, 13, 3).char).toBe(204) // ╠: N + S + E
  })

  it('board 2 "Items": duplicator P1 0 → ·, bomb P1 0 → ♂', () => {
    const b = board(2)
    expect(b.elements[tileIndex(13, 20)]).toBe(E.DUPLICATOR)
    expect(tileGlyph(b, 13, 20)).toEqual({ char: 250, attr: 0x0f })
    expect(b.elements[tileIndex(29, 17)]).toBe(E.BOMB)
    expect(tileGlyph(b, 29, 17)).toEqual({ char: 11, attr: 0x0d })
  })

  it('board 5 "Creatures": invisible wall ░ in the editor, space in the game; object draws its P1', () => {
    const b = board(5)
    expect(b.elements[tileIndex(11, 2)]).toBe(E.INVISIBLE)
    expect(tileGlyph(b, 11, 2, { mode: 'editor' })).toEqual({ char: 176, attr: 0x0e })
    expect(tileGlyph(b, 11, 2, { mode: 'game' })).toEqual({ char: 32, attr: 0x0e })
    expect(b.elements[tileIndex(10, 23)]).toBe(E.OBJECT)
    const obj = b.stats.find((s) => s.x === 10 && s.y === 23)!
    expect(tileGlyph(b, 10, 23)).toEqual({ char: obj.p1, attr: 0x0f })
  })

  it('board 6 "Terrains": blink wall ╬', () => {
    const b = board(6)
    expect(tileGlyph(b, 53, 22)).toEqual({ char: 206, attr: 0x0f })
  })

  it('board 7 "A Dark Room": lit in the editor, dark in the game, torch ellipse around the player', () => {
    const b = board(7)
    expect(b.info.isDark).not.toBe(0)
    const p = b.stats[0]
    const wall = { x: p.x - 4, y: p.y - 4 } // inside the ellipse (16 + 32 < 50)
    expect(tileGlyph(b, wall.x, wall.y, { mode: 'game' })).toEqual(DARKNESS_GLYPH)
    const lit = tileGlyph(b, wall.x, wall.y, { mode: 'game', torch: 'player' })
    expect(lit).toEqual(tileGlyph(b, wall.x, wall.y, { mode: 'editor' }))
    expect(lit).not.toEqual(DARKNESS_GLYPH)
    expect(tileGlyph(b, p.x, p.y, { mode: 'game' })).toEqual({ char: 2, attr: 0x1f })
    // Clockwise conveyor at (42,16): │ at tick 0, / at tick 3.
    expect(b.elements[tileIndex(42, 16)]).toBe(E.CONVEYOR_CW)
    expect(tileGlyph(b, 42, 16)).toEqual({ char: 179, attr: 0x0c })
    expect(tileGlyph(b, 42, 16, { mode: 'editor', tick: 3 }).char).toBe(ch('/'))
  })

  it('board 12 "More Creatures": spinning gun ↑ at tick 0, pusher ► (StepX 1)', () => {
    const b = board(12)
    expect(b.elements[tileIndex(6, 7)]).toBe(E.SPINNING_GUN)
    expect(tileGlyph(b, 6, 7)).toEqual({ char: 24, attr: 0x0f })
    expect(tileGlyph(b, 6, 7, { mode: 'game', tick: 2 }).char).toBe(26)
    expect(b.elements[tileIndex(6, 11)]).toBe(E.PUSHER)
    expect(tileGlyph(b, 6, 11)).toEqual({ char: 16, attr: 0x0e })
  })
})
