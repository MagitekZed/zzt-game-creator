/**
 * WP1 Shell placeholders (INITIAL STUB by WP0a; WP1 replaces them).
 */

import { makePlaceholder } from '../../app/Placeholder'

export const TopBar = makePlaceholder('TopBar')
export const MenuBar = makePlaceholder('MenuBar')
export const WorldChip = makePlaceholder('WorldChip')
export const RenamePopover = makePlaceholder('RenamePopover', { hidden: true })
export const BoardNav = makePlaceholder('BoardNav')
export const BoardSwitcher = makePlaceholder('BoardSwitcher', { hidden: true })
export const ProblemsPill = makePlaceholder('ProblemsPill')
export const PlayButton = makePlaceholder('PlayButton')
export const PlayMenu = makePlaceholder('PlayMenu', { hidden: true })
export const ToolRail = makePlaceholder('ToolRail', { role: 'toolbar', label: 'Tools' })
export const CenterHeader = makePlaceholder('CenterHeader')
export const StatusBar = makePlaceholder('StatusBar')
export const BottomDrawer = makePlaceholder('BottomDrawer')
export const CommandPalette = makePlaceholder('CommandPalette', { scope: 'popover' })
export const ShortcutSheet = makePlaceholder('ShortcutSheet', { hidden: true })
export const WhichKey = makePlaceholder('WhichKey', { hidden: true })
export const SettingsDialog = makePlaceholder('SettingsDialog', { hidden: true })
