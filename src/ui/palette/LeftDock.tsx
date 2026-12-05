/**
 * LeftDock (UI-SPEC §2.1, BUILD-PLAN §6): tabs Elements | Boards (32 h) with
 * the ElementPalette (WP4) and BoardsTab (WP7, from src/ui/boards), the
 * Brush section pinned at the bottom, a resize handle on the right edge
 * (220–360, double-click resets; sizes persist in prefs.layout) and a
 * collapse button. `MiniToolbelt` is the 48 px strip WP1's ToolRail hosts
 * while the dock is collapsed (§2.1 "Code panel squeeze").
 */

import { useRef, useState } from 'react'
import { appStore, useStore } from '../../state/store'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import type { LeftTab } from '../../state/types'
import { IconButton, Popover, ResizeHandle, TabPanel, Tabs, Tooltip } from '../primitives'
import { LayersIcon, PanelLeftIcon } from '../icons'
import { regionProps } from '../input'
import { BoardsTab } from '../boards/BoardsTab'
import { revealLeftDock } from '../shell/dockAccess'
import { BrushPanel, BrushWell } from './BrushPanel'
import { ColourPair } from './ColourPicker'
import { MatrixHost } from './ColourMatrix'
import { ElementPalette } from './ElementPalette'
import { elementLabel } from './catalog'
import { hexByte } from './colour'
import { paletteStore } from './paletteStore'
import styles from './LeftDock.module.css'

export const LEFT_DOCK_MIN = 220
export const LEFT_DOCK_MAX = 360
const TABS_ID = 'leftdock'

function persistLayout(patch: { leftWidth?: number; leftCollapsed?: boolean }): void {
  const p = appStore.getState().prefs
  p.set('layout', { ...p.layout, ...patch })
}

/** Collapse or expand the dock (view.layout + prefs.layout). */
export function setLeftDockCollapsed(collapsed: boolean): void {
  appStore.getState().view.setLayout({ leftCollapsed: collapsed, ...(collapsed ? {} : { focusMode: false }) })
  persistLayout({ leftCollapsed: collapsed })
}

/**
 * The MiniToolbelt brush chip (ux-3): show the dock again when the user
 * collapsed it; when the dock can't be laid out (the Code panel squeezes it,
 * or below 1280 px) toggle it as the shell's left overlay flyout.
 */
function showLeftDockFromChip(): void {
  if (appStore.getState().view.layout.leftCollapsed) setLeftDockCollapsed(false)
  revealLeftDock(appStore.getState, { toggle: true })
}

export function LeftDock() {
  const tab = useStore((s) => s.view.layout.leftTab)
  const width = useStore((s) => s.view.layout.leftWidth)

  return (
    <div className={styles.dock} data-testid="LeftDock" data-scope="global" {...regionProps('leftDock')}>
      <div className={styles.tabsRow}>
        <Tabs<LeftTab>
          id={TABS_ID}
          aria-label="Left dock"
          value={tab}
          fill
          className={styles.tabs}
          items={[
            { id: 'elements', label: 'Elements' },
            { id: 'boards', label: 'Boards' },
          ]}
          onChange={(t) => appStore.getState().view.setLayout({ leftTab: t })}
        />
        <IconButton icon={<PanelLeftIcon />} label="Hide left dock" size="sm" className={styles.collapse} onClick={() => setLeftDockCollapsed(true)} />
      </div>
      <TabPanel tabsId={TABS_ID} value="elements" selected={tab === 'elements'} className={styles.panel} tabIndex={-1}>
        <ElementPalette />
      </TabPanel>
      <TabPanel tabsId={TABS_ID} value="boards" selected={tab === 'boards'} className={styles.panel} tabIndex={-1}>
        <BoardsTab />
      </TabPanel>
      <BrushPanel />
      <ResizeHandle
        edge="right"
        size={width}
        min={LEFT_DOCK_MIN}
        max={LEFT_DOCK_MAX}
        aria-label="Resize left dock"
        onResize={(w) => appStore.getState().view.setLayout({ leftWidth: w })}
        onResizeEnd={(w) => persistLayout({ leftWidth: w })}
        onReset={() => {
          appStore.getState().view.setLayout({ leftWidth: DEFAULT_LAYOUT.leftWidth })
          persistLayout({ leftWidth: DEFAULT_LAYOUT.leftWidth })
        }}
      />
    </div>
  )
}

/**
 * MiniToolbelt (§2.1): a 48 px vertical strip for the ToolRail while the
 * LeftDock is collapsed: the brush chip (expands the dock), the fg/bg pair
 * (colour matrix) and an element palette flyout.
 */
export function MiniToolbelt() {
  const brush = useStore((s) => s.editor.brush)
  const [open, setOpen] = useState(false)
  const flyoutRef = useRef<HTMLButtonElement | null>(null)
  const self = useRef<HTMLElement | null>(null)
  return (
    <div className={styles.belt} ref={(el) => void (self.current = el)} data-scope="global" data-testid="MiniToolbelt" aria-label="Brush" role="group">
      <Tooltip content={`Brush: ${elementLabel(brush.element)} ${hexByte(brush.colour)} · show the left dock`} side="right" describe={false}>
        <button type="button" className={styles.chip} aria-label={`Brush ${elementLabel(brush.element)}. Show the left dock`} onClick={showLeftDockFromChip}>
          <BrushWell scale={2} className={styles.chipWell} />
        </button>
      </Tooltip>
      <ColourPair onClick={(el) => paletteStore.getState().requestMatrix('mouse', el)} />
      <IconButton ref={flyoutRef} icon={<LayersIcon />} label="Elements" tooltipSide="right" pressed={open} onClick={() => setOpen((o) => !o)} />
      <Popover open={open} anchor={flyoutRef} onClose={() => setOpen(false)} placement="right-start" width={280} aria-label="Elements">
        {open && <ElementPalette compact />}
      </Popover>
      <MatrixHost fallbackAnchor={self} />
    </div>
  )
}
