/**
 * TopBar (UI-SPEC §2.4), left to right with 8 px gaps: app mark (→ Home),
 * MenuBar, World chip · BoardNav (centred) · ProblemsPill, Play split
 * button, palette button, Help, Settings. Breakpoints (§2.2): the wordmark
 * shows only at XL; the MenuBar collapses into "Menu" below 1366; the world
 * chip's status text and the palette button's text hide at M; with a short
 * viewport the CenterHeader controls join the right side.
 */

import type { ReactNode } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { useRegistryVersion, useRunCommand } from '../input/useCommand'
import { useFirstKeyLabel } from './hooks'
import { Button, Glyph, IconButton, Tooltip } from '../primitives'
import { BoardNav } from './BoardNav'
import { HelpIcon, SearchIcon, SettingsIcon } from './icons'
import type { Breakpoint } from './layout'
import { menuCollapsed } from './layout'
import { MenuBar } from './MenuBar'
import { PlayButton } from './PlayButton'
import { ProblemsPill } from './ProblemsPill'
import { WorldChip } from './WorldChip'
import styles from './TopBar.module.css'

export interface TopBarProps {
  readonly bp?: Breakpoint
  readonly width?: number
  /** CenterHeader content merged into the right side (height < 760). */
  readonly merged?: ReactNode
}

/** App mark (§2.4 item 1): 28×28, radius 6, EGA blue, CP437 ☻ (#2) white at 2×. Click → Home. */
export function AppMark() {
  const run = useRunCommand()
  const screen = useStore((s) => s.view.screen)
  return (
    <Tooltip content={screen === 'home' ? 'ZZT Game Creator' : 'Home — your world is autosaved'} describe={false}>
      <button
        type="button"
        className={styles.mark}
        aria-label={screen === 'home' ? 'ZZT Game Creator' : 'Home (your world is autosaved)'}
        onClick={() => {
          if (appStore.getState().view.screen === 'editor') run('app.home', undefined, 'button')
        }}
      >
        <Glyph char={2} attr={0x1f} scale={2} />
      </button>
    </Tooltip>
  )
}

export function TopBar({ bp = 'xl', width = 1920, merged }: TopBarProps) {
  const registry = useCommandRegistry()
  useRegistryVersion()
  const run = useRunCommand()
  const screen = useStore((s) => s.view.screen)
  const paletteKey = useFirstKeyLabel('view.commandPalette')
  const helpKey = useFirstKeyLabel(registry.has('help.open') ? 'help.open' : 'view.shortcutSheet')
  const settingsKey = useFirstKeyLabel('app.settings')
  const editing = screen === 'editor'
  const compact = bp === 'm' || bp === 's'

  const openHelp = () => {
    if (registry.has('help.open') && run('help.open', undefined, 'button')) return
    const v = appStore.getState().view
    if (v.layout.helpOpen) v.closeHelp()
    else v.openHelp()
  }

  return (
    <div className={styles.bar} data-testid="TopBar" data-bp={bp}>
      <div className={styles.left}>
        <AppMark />
        {bp === 'xl' && <span className={styles.wordmark}>ZZT Game Creator</span>}
        <MenuBar collapsed={menuCollapsed(width)} />
        {editing && <WorldChip compact={compact} />}
      </div>
      <div className={styles.center}>{editing && <BoardNav />}</div>
      <div className={styles.right}>
        {merged && <div className={styles.merged}>{merged}</div>}
        {editing && <ProblemsPill />}
        {editing && <PlayButton />}
        {compact ? (
          <IconButton icon={<SearchIcon />} label="Search commands" shortcut={paletteKey || undefined} onClick={() => run('view.commandPalette', undefined, 'button')} />
        ) : (
          <Button variant="ghost" icon={<SearchIcon />} className={styles.search} onClick={() => run('view.commandPalette', undefined, 'button')} aria-keyshortcuts={paletteKey || undefined}>
            <span>Search…</span>
            {paletteKey && <span className={styles.searchKey}>{paletteKey}</span>}
          </Button>
        )}
        <IconButton icon={<HelpIcon />} label="Help" shortcut={helpKey || undefined} onClick={openHelp} />
        <IconButton icon={<SettingsIcon />} label="Settings" shortcut={settingsKey || undefined} onClick={() => run('app.settings', undefined, 'button')} />
      </div>
    </div>
  )
}
