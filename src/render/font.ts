/**
 * The board font (docs/DESIGN.md §3.7): IBM EGA 8x14, CP437, from pcface's
 * oldschool-ega-8x14 arrays (CC BY-SA 4.0, VileR / int10h Ultimate Oldschool
 * PC Font Pack via pcface by Susam Pal; see src/render/fonts/ega8x14.ts and
 * THIRD_PARTY_NOTICES.md). 8x14 is the reference look: ZZT selects 350-line
 * text mode (05-ecosystem-and-playtest.md C.1) and Zeta draws 8x14.
 */

import { EGA_8X14_CELL_H, EGA_8X14_CELL_W, decodeEga8x14Font } from './fonts/ega8x14'

export { EGA_8X14_CELL_H, EGA_8X14_CELL_W }

/** Number of glyphs in a CP437 font. */
export const FONT_GLYPHS = 256

/**
 * `Uint8Array(256 * 14)`: byte `ch * 14 + row` is row `row` of glyph `ch`,
 * bit 7 = leftmost pixel (05 C.3, the MegaZeux/Zeta `.chr` layout). Shared:
 * never write to it.
 */
export const EGA_8X14: Uint8Array = decodeEga8x14Font()
