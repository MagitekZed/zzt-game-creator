/**
 * WP1 Shell: public components (UI-SPEC §24.3) and shared shell helpers.
 */

export { AppShell, ToastHost } from './AppShell'
export { TopBar, AppMark } from './TopBar'
export { MenuBar } from './MenuBar'
export { WorldChip, RenamePopover } from './WorldChip'
export { BoardNav, BoardSwitcher } from './BoardNav'
export { ProblemsPill } from './ProblemsPill'
export { PlayButton, PlayMenu } from './PlayButton'
export { ToolRail } from './ToolRail'
export { CenterHeader, ToolOptionsBar, ViewSwitch, OverlaysPopover, ZoomControl } from './CenterHeader'
export { StatusBar, CursorReadout, AutosaveIndicator, LimitMeters, MeterPopover, HudController } from './StatusBar'
export { ModeChip, ModeChips, modeChips } from './ModeChip'
export { BottomDrawer } from './BottomDrawer'
export { HistoryView } from './HistoryView'
export { CommandPalette } from './CommandPalette'
export { ShortcutSheet } from './ShortcutSheet'
export { WhichKey } from './WhichKey'
export { SettingsDialog } from './SettingsDialog'
export { KeymapEditor } from './KeymapEditor'
export { DialogHost, ConfirmDialogAdapter } from './DialogHost'
export type { DialogComponentProps } from './DialogHost'
export { RegionBoundary } from './RegionBoundary'

// Pure helpers other packages may reuse (zoom maths §2.3, breakpoints §2.2).
export { BOARD_PX_W, BOARD_PX_H, FIT_MARGIN, FRAME_LABEL_H, FOCUS_FIT_MARGIN, boardCssSize, cssScale, fitStep, stepZoom, zoomLabel, zoomSteps } from './zoom'
export { breakpointFor, isShortViewport, computeShellLayout } from './layout'
export type { Breakpoint, ShellLayout } from './layout'
