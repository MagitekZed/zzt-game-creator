/**
 * Editing operations (DESIGN §3.8): pure functions that return new boards
 * and worlds, each mirroring the engine routine it names.
 */

export { ReadOnlyBoardError } from './args'
export { EMPTY_REPORT, refusalMessage } from './report'
export type { CodeMove, EditReport, EditResult, Refusal, RefusalReason, RemovedStat } from './report'
export {
  MAX_CODE_LENGTH,
  STAT_TEMPLATE_DEFAULT,
  addStat,
  bindGroupOf,
  bindStats,
  codeOwnerOf,
  freeStatSlots,
  moveStat,
  removeStat,
  reorderStat,
  setStatCode,
  statAt,
  statTemplate,
  unbindStat,
  updateStat,
} from './stats'
export type { StatPatch, StatReorderReport, StatReorderResult, StatTemplate } from './stats'
export {
  clearBoard,
  drawLine,
  drawRect,
  eraseTile,
  fillRect,
  floodFill,
  linePoints,
  placeElement,
  setTileRaw,
} from './tiles'
export type { FloodMode, FloodOptions, LineOptions, PlaceOptions } from './tiles'
export { clipWithoutStats, copyRegion, deleteRegion, pasteClip } from './region'
export type { Clip, ClipStat, PasteOptions, PasteReport, PasteResult, Rect } from './region'
export { movePlayer } from './player'
export { typeText } from './text'
export type { TypeTextReport, TypeTextResult } from './text'
export {
  addBoard,
  deleteBoard,
  duplicateBoard,
  findBoardReferences,
  importBoard,
  makeReciprocalExit,
  moveBoard,
  oppositeExit,
  passageStats,
  setExit,
  swapTitleBoard,
} from './boards'
export type { BoardOpReport, BoardOpResult, BoardRef, BoardRefKind, ExitResult, ImportReport, ImportResult } from './boards'
export { WORLD_NAME_MAX, setFlags, setStartBoard, setWorldName } from './world'
export type { WorldEditResult } from './world'
export { checkInvariants } from './invariants'
export type { InvariantRule, InvariantViolation } from './invariants'
