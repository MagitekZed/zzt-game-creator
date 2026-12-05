/**
 * WP10 Playtest: public components (UI-SPEC §17, §24.3).
 *
 * Mount (BUILD-PLAN §6): `PlaytestController` (headless) and
 * `PlaytestOverlay` — both may be mounted always (they render nothing while
 * idle) or only while `playtest.status !== 'idle'`. `PlayWithDialog` is the
 * DialogHost component for dialogs of kind 'playWith' (`{ dialog, onClose }`);
 * the same kind also carries the playtest pre-flight sheet.
 */

export { PlaytestController } from './PlaytestController'
export { PlaytestOverlay } from './PlaytestOverlay'
export { PlayWithDialog } from './PlayWithDialog'
export type { PlayWithDialogProps } from './PlayWithDialog'

// Parts and helpers other packages may use (e.g. WP1's Play menu).
export { PlaytestBar } from './PlaytestBar'
export { EmulatorFrame } from './EmulatorFrame'
export { FocusVeil } from './FocusVeil'
export { CheatSheet } from './CheatSheet'
export { StatusChip } from './StatusChip'
export { PlaytestPreflight } from './PlaytestPreflight'
/** "Play from cursor (12, 7)" label data: disabled on the player, warning when a stat is removed (§17.1). */
export { cursorStartInfo } from './model'
export type { CursorStartInfo } from './model'
export { PlaytestHost } from './host'
export { PlaytestHostContext, appPlaytestHost } from './hostContext'
