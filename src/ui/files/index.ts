/**
 * WP8 Files & persistence: public components (UI-SPEC §24.3).
 *
 * - HomeScreen: mounted by the AppShell while view.screen === 'home'.
 * - OpenController (+ DropOverlay): mounted once; starts persistence
 *   (storage, autosave, tab lock, crash detection), opens dropped files and
 *   renders the files banners, prompts and progress bar.
 * - Dialogs rendered by WP1's DialogHost by kind, props { dialog, onClose }:
 *   'newWorld' → NewWorldDialog, 'saveAs' → SaveAsDialog,
 *   'sav' → SavDialog, 'versionHistory' → VersionHistoryDialog.
 */

export { HomeScreen } from './HomeScreen'
export { NewWorldDialog } from './NewWorldDialog'
export type { FilesDialogProps } from './NewWorldDialog'
export { SaveAsDialog } from './SaveAsDialog'
export { SavDialog } from './SavDialog'
export { VersionHistoryDialog } from './VersionHistoryDialog'
export { OpenController } from './OpenController'
export type { OpenControllerProps } from './OpenController'
export { DropOverlay } from './DropOverlay'
export { WorldThumb } from './WorldThumb'
export type { WorldThumbProps } from './WorldThumb'
