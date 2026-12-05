/**
 * WP3 Tools & services: public API (UI-SPEC §24.3 WP3). Non-visual: the
 * board canvas (WP2) drives the tool modules and draws `toolPreviewStore`;
 * other packages use the services below.
 *
 * - Tool modules: `getToolModule(id)` (pencil, eraser, line, rect, fill,
 *   select, eyedropper, text, hand), contract in ./types.
 * - Keyboard drawing (Space, Tab, Enter, Insert, Del, F/X/f) and the shape
 *   anchor two-step: ./keyboardDrawing.
 * - Placement prompts (§10.4): `placeSingle`, `concludePlacement`, `promptStyle`.
 * - Selection and floats (§8): ./selectionService.
 * - Clipboard (§8.5): ./clipboardService.
 * - F1–F3 menus: commands open WP2's ElementMenuPopover; `chooseMenuElement` places with prompts.
 * - Text mode: `textModeStore` (CP437 picker request), `insertPickedCharacter`.
 * - Editor services are installed by registerCommands (./services).
 */

export * from './types'
export { getToolModule, cancelAllToolGestures, publishToolHint } from './toolRegistry'
export { selectTool, wp3Commands } from './commands'
export { installToolServices } from './services'
export {
  applyAtCursor,
  cancelShapeAnchor,
  commitShapeAnchor,
  eraseAtCursorOrSelection,
  fillAtCursorOrSelection,
  inspectAtCursor,
  pickUpAtCursor,
  plotAtCursor,
  startShapeAnchor,
  toggleDrawMode,
} from './keyboardDrawing'
export { concludePlacement, placeSingle, promptDecision, promptStyle } from './placementPrompt'
export type { PlacementOrigin, PromptDecision } from './placementPrompt'
export {
  combineSelection,
  commitFloatChecked,
  commitFloatWithoutStats,
  deleteFloat,
  deleteSelection,
  duplicateSelection,
  fillSelection,
  moveSelection,
  nudgeSelection,
  outlineMask,
  outlineSelection,
  randomFill,
  recolourSelection,
  selectAll,
  selectFloodAt,
  selectSimilarAt,
  selectionSummary,
} from './selectionService'
export type { SelectMode } from './selectionService'
export {
  clipArt,
  clipPreviewBoard,
  clipboardClip,
  copyToClipboard,
  decodeClip,
  encodeClip,
  handleCopyEvent,
  handlePasteEvent,
  hasClipboardClip,
  pasteClipAsFloat,
  pasteFromClipboard,
  textToClip,
} from './clipboardService'
export { TOOL_FLOAT_OPS, copySelectionClip, planStamp } from './floatOps'
export type { ToolClip } from './floatOps'
export { chooseMenuElement, menuEntries, menuPlacesAtCursor, openElementMenu } from './elementMenu'
export type { ElementMenuEntry, MenuCategory } from './elementMenu'
export {
  cycleTextColour,
  enterTextMode,
  exitTextMode,
  insertPickedCharacter,
  textModeStore,
  toggleTextMode,
  typeCharCode,
} from './textMode'
export type { TextModeState } from './textMode'
export { fillAt } from './tools/fill'
export { commitLine, commitRect } from './tools/shapes'
