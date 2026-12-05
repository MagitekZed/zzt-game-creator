/**
 * WP4 Brush & palette: public components and helpers (UI-SPEC §6, §9.1, §24.3).
 *
 * - `LeftDock`: tabs Elements | Boards (BoardsTab from src/ui/boards), the
 *   pinned BrushPanel, resize handle and collapse (mounted by WP1's AppShell).
 * - `ElementPalette`, `BrushPanel`: the two halves of the dock.
 * - `MiniToolbelt`: 48 px brush strip for the ToolRail while the dock is collapsed.
 * - `CP437Picker` / `CP437PickerPopover`: the shared CP437 character picker
 *   (Inspector, code editor, brush).
 * - Drag-and-drop: palette rows carry `ELEMENT_DRAG_TYPE`
 *   ('application/x-zgc-element', value = element ID); the canvas drop target
 *   reads it with `readElementDrag` and places with `dropElementAt` (Unsafe
 *   refusal outside Expert, Player row moves the player).
 * - Placement (`placeBrushAt`, `movePlayerAt`, `dropElementAt`) goes through
 *   WP3's `placeSingle(get, at, 'palette')`: one rule set with the F-menus.
 */

export { LeftDock, MiniToolbelt, setLeftDockCollapsed } from './LeftDock'
export { ElementPalette } from './ElementPalette'
export { BrushPanel } from './BrushPanel'
export { CP437Picker, CP437PickerPopover, describeChar } from './CP437Picker'
export type { CP437PickerPopoverProps, CP437PickerProps } from './CP437Picker'
export { ColourMatrixPopover } from './ColourMatrix'
export {
  ELEMENT_DRAG_TYPE,
  armMovePlayer,
  cancelMovePlayer,
  dropElementAt,
  isMovePlayerArmed,
  movePlayerAt,
  placeBrushAt,
  readElementDrag,
} from './placement'
export { elementFacts, elementLabel, entryFor } from './catalog'
