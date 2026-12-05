/**
 * WP7 Boards & map: public components (UI-SPEC §24.3).
 *
 * INITIAL STUB by WP0a: placeholders with the final export names so the app
 * renders end-to-end. WP7 owns this file and replaces each placeholder
 * with the real component, keeping the export name.
 */

import { makePlaceholder } from '../../app/Placeholder'

export const BoardsTab = makePlaceholder('BoardsTab', { scope: 'list' })
export const DeleteBoardDialog = makePlaceholder('DeleteBoardDialog', { hidden: true })
export const ClearBoardDialog = makePlaceholder('ClearBoardDialog', { hidden: true })
export const TransferDialog = makePlaceholder('TransferDialog', { hidden: true })
export const BrdImportDialog = makePlaceholder('BrdImportDialog', { hidden: true })
export const WorldMap = makePlaceholder('WorldMap', { scope: 'atlas', focusable: true, label: 'World map' })
export const WorldSettingsDialog = makePlaceholder('WorldSettingsDialog', { hidden: true })

/** Board thumbnail for (boardIndex, scale), cached per board revision (§13.1). Stub: always null until WP7 lands. */
export function useThumbnail(_boardIndex: number, _scale: number): CanvasImageSource | null {
  return null
}
