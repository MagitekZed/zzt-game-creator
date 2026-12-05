/**
 * Shell layout maths (UI-SPEC §2.1, §2.2): breakpoints, dock widths per
 * breakpoint, the Code panel squeeze and the grid columns. Pure.
 */

import type { LayoutState } from '../../state/types'
import { DEFAULT_LAYOUT } from '../../state/slices/view'

/** Browser content-width classes (§2.2). 's' = below 1280. */
export type Breakpoint = 'xl' | 'l' | 'm' | 's'

export const RAIL_W = 48
/** Narrowest canvas column (§2.1 "Canvas well ≥ 536 w"). */
export const MIN_CANVAS_W = 536
/** Collapsed RightDock tab (§2.1 "collapsible to a 28 px vertical tab"). */
export const COLLAPSED_TAB_W = 28
export const HELP_DRAWER_W = 520

/** Resize limits (§2.1). */
export const LIMITS = Object.freeze({
  left: [220, 360] as const,
  right: [280, 480] as const,
  code: [480, 900] as const,
  drawerMin: 160,
  /** Bottom drawer max height as a share of the viewport. */
  drawerMaxShare: 0.6,
})

export function breakpointFor(width: number): Breakpoint {
  if (width >= 1680) return 'xl'
  if (width >= 1440) return 'l'
  if (width >= 1280) return 'm'
  return 's'
}

/** Height < 760: the CenterHeader merges into the TopBar; BottomDrawer default height 200 (§2.2). */
export function isShortViewport(height: number): boolean {
  return height < 760
}

/** The MenuBar collapses into one "Menu" button below 1366 px (§2.2). */
export function menuCollapsed(width: number): boolean {
  return width < 1366
}

/** StatusBar meters: full (bar + caption), compact (label + value, M) or one "Limits" chip below 1366 (§14.2). */
export function meterMode(width: number): 'full' | 'compact' | 'chip' {
  if (width < 1366) return 'chip'
  if (width < 1440) return 'compact'
  return 'full'
}

/** Default dock widths per breakpoint (§2.2). */
export function dockDefaults(bp: Breakpoint): { left: number; right: number } {
  switch (bp) {
    case 'l':
      return { left: 248, right: 320 }
    case 'm':
    case 's':
      return { left: 232, right: 296 }
    default:
      return { left: DEFAULT_LAYOUT.leftWidth, right: DEFAULT_LAYOUT.rightWidth }
  }
}

/**
 * Dock widths to use: a width the user never changed (still the XL default)
 * follows the breakpoint's default; a resized width is kept.
 */
export function effectiveDockWidths(layout: Pick<LayoutState, 'leftWidth' | 'rightWidth'>, bp: Breakpoint): { left: number; right: number } {
  const d = dockDefaults(bp)
  return {
    left: layout.leftWidth === DEFAULT_LAYOUT.leftWidth ? d.left : layout.leftWidth,
    right: layout.rightWidth === DEFAULT_LAYOUT.rightWidth ? d.right : layout.rightWidth,
  }
}

export interface ShellLayoutInput {
  readonly windowWidth: number
  readonly windowHeight: number
  readonly layout: LayoutState
  readonly codeOpen: boolean
  readonly codeMaximized: boolean
  readonly screen: 'home' | 'editor'
}

export interface ShellLayout {
  readonly bp: Breakpoint
  readonly short: boolean
  /** Docks are overlay flyouts (< 1280). */
  readonly flyouts: boolean
  readonly showRail: boolean
  readonly showLeft: boolean
  /** The LeftDock is hidden because the Code panel needs the room (§2.1 squeeze): show the MiniToolbelt. */
  readonly squeezed: boolean
  /**
   * What the right column holds: the RightDock (WP5) at the dock width, at
   * the Code panel width while code is open (RightDock renders the
   * CodePanel then), at 28 px when collapsed (RightDock renders its tab);
   * the shell's own flyout tab below 1280 px; nothing in Focus mode or while
   * the Code panel is maximised into the canvas column.
   */
  readonly right: 'dock' | 'code' | 'collapsed' | 'flyoutTab' | 'none'
  readonly leftWidth: number
  readonly rightWidth: number
  readonly codeWidth: number
  /** CSS grid-template-columns of the body. */
  readonly columns: string
}

/** Grid columns and dock visibility for the editor body. */
export function computeShellLayout(i: ShellLayoutInput): ShellLayout {
  const bp = breakpointFor(i.windowWidth)
  const short = isShortViewport(i.windowHeight)
  const flyouts = bp === 's'
  const focus = i.layout.focusMode
  const widths = effectiveDockWidths(i.layout, bp)
  const codeWidth = Math.max(LIMITS.code[0], Math.min(LIMITS.code[1], i.layout.codeWidth))
  const showRail = !focus
  const codeColumn = i.codeOpen && !i.codeMaximized

  let right: ShellLayout['right'] = 'none'
  if (!focus) {
    if (flyouts) right = 'flyoutTab'
    else if (i.codeOpen) right = i.codeMaximized ? 'none' : 'code'
    else if (i.layout.rightCollapsed) right = 'collapsed'
    else right = 'dock'
  }

  const wantLeft = !focus && !flyouts && !i.layout.leftCollapsed
  const rightW = right === 'code' ? codeWidth : right === 'dock' ? widths.right : right === 'collapsed' || right === 'flyoutTab' ? COLLAPSED_TAB_W : 0
  // §2.1 squeeze: opening the Code panel must leave the canvas ≥ 536 px; else the LeftDock folds into the MiniToolbelt.
  const squeezed = wantLeft && codeColumn && i.windowWidth - RAIL_W - widths.left - rightW < MIN_CANVAS_W
  const showLeft = wantLeft && !squeezed

  const cols: string[] = []
  if (showRail) cols.push(`${RAIL_W}px`)
  if (showLeft) cols.push(`${widths.left}px`)
  cols.push('minmax(0, 1fr)')
  if (rightW > 0) cols.push(`${rightW}px`)

  return { bp, short, flyouts, showRail, showLeft, squeezed, right, leftWidth: widths.left, rightWidth: widths.right, codeWidth, columns: cols.join(' ') }
}

/** Bottom drawer height clamped to 160..60% of the viewport (§2.1). */
export function clampDrawerHeight(h: number, windowHeight: number): number {
  const max = Math.max(LIMITS.drawerMin, Math.floor(windowHeight * LIMITS.drawerMaxShare))
  return Math.round(Math.max(LIMITS.drawerMin, Math.min(max, h)))
}
