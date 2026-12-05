/**
 * The generated EGA 8x14 font (scripts/gen-font.mjs) against its pcface source
 * (05-ecosystem-and-playtest.md C.2, C.3: 256 x 14 bytes, bit 7 = leftmost pixel).
 */

import { existsSync, readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import { EGA_8X14, EGA_8X14_CELL_H, EGA_8X14_CELL_W, FONT_GLYPHS } from './font'
import { EGA_8X14_FONT, decodeEga8x14Font } from './fonts/ega8x14'

const glyph = (ch: number): number[] => Array.from(EGA_8X14.subarray(ch * 14, ch * 14 + 14))

describe('EGA 8x14 font', () => {
  it('is 256 glyphs x 14 rows, 8 pixels wide', () => {
    expect(EGA_8X14_CELL_W).toBe(8)
    expect(EGA_8X14_CELL_H).toBe(14)
    expect(FONT_GLYPHS).toBe(256)
    expect(EGA_8X14).toBeInstanceOf(Uint8Array)
    expect(EGA_8X14).toHaveLength(256 * 14)
  })

  it('glyph 2 (☻, the player) decodes row by row, bit 7 = leftmost pixel', () => {
    expect(glyph(2)).toEqual([0x00, 0x00, 0x7e, 0xff, 0xdb, 0xff, 0xff, 0xc3, 0xe7, 0xff, 0x7e, 0x00, 0x00, 0x00])
    // Row 4 of ☻ is 0xDB = ##.##.## : the eyes are the 3rd and 6th pixels.
    const row4 = Array.from({ length: 8 }, (_, b) => (0xdb >> (7 - b)) & 1)
    expect(row4).toEqual([1, 1, 0, 1, 1, 0, 1, 1])
  })

  it('blank, solid and shade glyphs', () => {
    expect(glyph(0).every((b) => b === 0)).toBe(true)
    expect(glyph(32).every((b) => b === 0)).toBe(true)
    expect(glyph(255).every((b) => b === 0)).toBe(true)
    expect(glyph(219).every((b) => b === 0xff)).toBe(true) // █
    expect(glyph(220).slice(7)).toEqual([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]) // ▄ lower half
  })

  it('decodeEga8x14Font returns a fresh copy each time', () => {
    const a = decodeEga8x14Font()
    const b = decodeEga8x14Font()
    expect(a).not.toBe(b)
    expect(a).toEqual(EGA_8X14)
    expect(EGA_8X14_FONT.length).toBe(Math.ceil((256 * 14) / 3) * 4)
  })

  const source = new URL('../../node_modules/pcface/out/oldschool-ega-8x14/fontlist.js', import.meta.url)
  it.skipIf(!existsSync(source))('matches pcface oldschool-ega-8x14 byte for byte', () => {
    const list: unknown = vm.runInNewContext(`${readFileSync(source, 'utf8')}\n;PC_FACE_OLDSCHOOL_EGA_8X14_FONT_LIST`)
    expect(Array.isArray(list)).toBe(true)
    const flat = (list as number[][]).flat()
    expect(Array.from(EGA_8X14)).toEqual(flat)
  })
})
