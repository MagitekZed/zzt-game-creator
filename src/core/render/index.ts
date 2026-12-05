/**
 * Tile glyph and attribute computation (docs/DESIGN.md §3.6). Pure: no DOM,
 * no canvas. The DOM blitter lives in src/render.
 */

export {
  BOARD_EDGE_GLYPH,
  DARKNESS_GLYPH,
  EDITOR_RENDER_OPTIONS,
  EMPTY_GLYPH,
  TORCH_DIST_SQR,
  TORCH_DURATION,
  TORCH_DX,
  TORCH_DY,
  cellAttr,
  cellChar,
  inTorchLight,
  monochromeAttr,
  packCell,
  renderBoardCells,
  tileGlyph,
} from './tile'
export type { RenderMode, RenderOptions, TileGlyph, TorchPosition } from './tile'
export {
  BLINK_WALL_CHAR,
  LINE_CHARS,
  NEIGHBOR_DELTA_X,
  NEIGHBOR_DELTA_Y,
  STAR_ANIM_CHARS,
  STATS_MINUS_ONE,
  TRANSPORTER_EW_CHARS,
  TRANSPORTER_NS_CHARS,
  UNMODELLED_GLYPH,
  bombChar,
  conveyorCcwChar,
  conveyorCwChar,
  duplicatorChar,
  lineChar,
  lineMask,
  objectChar,
  pascalStringByte,
  pusherChar,
  spinningGunChar,
  starChar,
  starColorAfterDraw,
  toInt16,
  transporterChar,
} from './drawProcs'
export type { DrawStat } from './drawProcs'
