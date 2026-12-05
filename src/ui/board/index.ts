/**
 * WP2 Board canvas: public components and helpers (UI-SPEC §24.3 WP2).
 *
 * AppShell mounts <BoardViewport/> in the canvas well (view.centerMode
 * 'board'); it composes every other component here. The rest are exported
 * for reuse and tests.
 *
 * For other packages:
 * - openElementMenu(1 | 2 | 3) opens the F1/F2/F3 ElementMenuPopover (WP3's
 *   menu.items / menu.creatures / menu.terrain should call it);
 * - openFindOnBoard() opens Find on board;
 * - describeCell / readoutParts / formatReadout / announceCell give the
 *   StatusBar hover readout (§5.4) and screen-reader text;
 * - ELEMENT_DRAG_MIME is the dataTransfer type a palette row drag must set
 *   (value: element ID) for drops on the canvas;
 * - zoomSteps / zoomLabel / stepForCssScale / cssScale for zoom controls.
 */

export { BoardViewport } from './BoardViewport'
export { BoardCanvas } from './BoardCanvas'
export type { BoardCanvasProps } from './BoardCanvas'
export { OverlayCanvas, overlayMargin } from './OverlayCanvas'
export type { OverlayCanvasProps } from './OverlayCanvas'
export { CanvasInputController, ELEMENT_DRAG_MIME } from './CanvasInputController'
export type { CanvasInputControllerProps } from './CanvasInputController'
export { ExitChips } from './ExitChips'
export { FrameLabel } from './FrameLabel'
export { HoverCard } from './HoverCard'
export { ToolHud } from './ToolHud'
export { FloatHud } from './FloatHud'
export { ElementMenuPopover } from './ElementMenuPopover'
export { FindOnBoardPopover } from './FindOnBoardPopover'
export { BoardContextMenu } from './BoardContextMenu'

export { boardUiStore, openElementMenu, openFindOnBoard } from './boardUiStore'
export type { BoardGeometry } from './boardUiStore'
export { announceCell, colourName, describeCell, formatReadout, readoutParts } from './readout'
export type { CellInfo, ReadoutPart } from './readout'
export { cssScale, fitStep, stepForCssScale, zoomLabel, zoomSteps } from './geometry'
export type { MenuCategory } from './elementMenu'
