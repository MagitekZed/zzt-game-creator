/**
 * WP9 Validation: public components (UI-SPEC §14, §17.1, §24.3).
 *
 * - `ProblemsView` — BottomDrawer › Problems.
 * - `FindView` — BottomDrawer › Find (Find in world).
 * - `ExportGateDialog` — dialog kind 'exportGate' ({ dialog, onClose }).
 * - `PreflightSheet` — mount once next to the Play button; `guardPlaytest`
 *   (src/state/validation) opens it.
 *
 * Services, selectors and the export-gate / pre-flight entry points live in
 * src/state/validation.
 */

export { ProblemsView } from './ProblemsView'
export type { ProblemsViewProps } from './ProblemsView'
export { FindView, locateFindResult } from './FindView'
export { ExportGateDialog } from './ExportGateDialog'
export type { ExportGateDialogProps } from './ExportGateDialog'
export { PreflightSheet } from './PreflightSheet'
export type { PreflightSheetProps } from './PreflightSheet'
export { LevelIcon } from './LevelIcon'
export type { LevelIconProps } from './LevelIcon'
export { requestPanelFocus } from './focusRequests'
