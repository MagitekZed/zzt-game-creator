/**
 * WP7 Boards & map: public components (UI-SPEC §24.3, BUILD-PLAN §6).
 *
 * - BoardsTab: the LeftDock "Boards" tab (§13.1).
 * - WorldMap: the centre "Map" view (§13.4).
 * - Dialogs for WP1's DialogHost, each `{ dialog, onClose }`:
 *   worldSettings → WorldSettingsDialog, deleteBoard → DeleteBoardDialog,
 *   clearBoard → ClearBoardDialog, transfer → TransferDialog,
 *   brdImport → BrdImportDialog (props: { file?: File, bytes?: Uint8Array,
 *   name?: string, boardIndex?: number, mode?: 'add' | 'replace' }).
 * - useThumbnail(boardIndex, scale) / BoardThumbnail: board thumbnails cached
 *   per board revision (§13.1), for the board switcher, ExitCompass, Home…
 */

export { BoardsTab } from './BoardsTab'
export { WorldMap } from './map/WorldMap'
export { WorldSettingsDialog } from './WorldSettingsDialog'
export type { WorldSettingsDialogProps, WorldSettingsSection } from './WorldSettingsDialog'
export { BrdImportDialog, ClearBoardDialog, DeleteBoardDialog, TransferDialog } from './BoardDialogs'
export type { BoardDialogProps } from './BoardDialogs'
export { BoardThumbnail } from './BoardThumbnail'
export type { BoardThumbnailProps } from './BoardThumbnail'
export { ThumbnailService, thumbnailService, useThumbnail } from './thumbnails'
export {
  addLinkedBoard,
  addNewBoard,
  deleteBoardAt,
  duplicateBoardAt,
  exportBrdBytes,
  importBrdBytes,
  linkBoards,
  makeExitsTwoWay,
  moveBoardTo,
  openDoorway,
} from './boardOps'
export { layoutWorld } from './map/mapLayout'
