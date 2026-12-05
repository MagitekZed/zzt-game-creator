/**
 * WP2 Board canvas: public components (UI-SPEC §24.3).
 *
 * INITIAL STUB by WP0a: placeholders with the final export names so the app
 * renders end-to-end. WP2 owns this file and replaces each placeholder
 * with the real component, keeping the export name.
 */

import { makePlaceholder } from '../../app/Placeholder'

export const BoardViewport = makePlaceholder('BoardViewport', { scope: 'board', focusable: true, label: 'ZZT board' })
export const BoardCanvas = makePlaceholder('BoardCanvas')
export const OverlayCanvas = makePlaceholder('OverlayCanvas', { hidden: true })
export const CanvasInputController = makePlaceholder('CanvasInputController', { hidden: true })
export const ExitChips = makePlaceholder('ExitChips', { hidden: true })
export const FrameLabel = makePlaceholder('FrameLabel', { hidden: true })
export const HoverCard = makePlaceholder('HoverCard', { hidden: true })
export const ToolHud = makePlaceholder('ToolHud', { hidden: true })
export const FloatHud = makePlaceholder('FloatHud', { hidden: true })
export const ElementMenuPopover = makePlaceholder('ElementMenuPopover', { hidden: true })
export const FindOnBoardPopover = makePlaceholder('FindOnBoardPopover', { hidden: true })
