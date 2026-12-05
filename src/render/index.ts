/**
 * DOM-side rendering (docs/DESIGN.md §3.7): font, canvas blitter, blink
 * clock, thumbnails. Glyph/attribute computation lives in src/core/render.
 */

export { EGA_8X14, EGA_8X14_CELL_H, EGA_8X14_CELL_W, FONT_GLYPHS } from './font'
export {
  ATTR_BLINK,
  CellBlitter,
  DEFAULT_PALETTE_PIXELS,
  attrColors,
  blitCells,
  blitCellsToBuffer,
  paletteToPixels,
  parseHexColor,
  rgbaToPixel,
} from './canvas'
export type { BlitCellsOptions, BlitContext, BlitOptions, CellBlitterOptions, DirtyRect } from './canvas'
export { BLINK_CYCLE_MS, BLINK_CYCLE_SECONDS, BlinkClock, sharedBlinkClock } from './blink'
export type { BlinkClockOptions, BlinkListener } from './blink'
export { canUseCanvas } from './support'
export { dominantColorIndex, glyphCoverage, renderBoardThumbnail, thumbnailFromCells } from './thumbnail'
export type { ThumbnailImage, ThumbnailOptions } from './thumbnail'
