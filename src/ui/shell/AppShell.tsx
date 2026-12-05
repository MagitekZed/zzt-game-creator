/**
 * AppShell — INITIAL PLACEHOLDER by WP0a, owned and replaced by WP1.
 *
 * Lays out the UI-SPEC §2.1 regions with every work package's (placeholder)
 * components so the app renders end-to-end: TopBar · ToolRail · LeftDock ·
 * CenterHeader + canvas well (board or world map, BottomDrawer overlay) ·
 * RightDock or Code panel · Help drawer · StatusBar, plus the command
 * palette and playtest overlay layers. Home replaces the editor when
 * view.screen is 'home'.
 *
 * Region wrappers carry `data-region` (F6 cycling, Esc cascade).
 */

import type { CSSProperties } from 'react'
import { useStore } from '../../state/store'
import { regionProps } from '../input/focus'
import { BoardViewport } from '../board'
import { WorldMap } from '../boards'
import { CodePanel } from '../code'
import { HomeScreen } from '../files'
import { HelpDrawer } from '../help'
import { RightDock } from '../inspector'
import { LeftDock } from '../palette'
import { PlaytestOverlay } from '../playtest'
import { BottomDrawer, CenterHeader, CommandPalette, StatusBar, ToolRail, TopBar } from './parts'
import styles from './AppShell.module.css'

export function AppShell() {
  const screen = useStore((s) => s.view.screen)
  const focusMode = useStore((s) => s.view.layout.focusMode)
  const leftCollapsed = useStore((s) => s.view.layout.leftCollapsed)
  const leftWidth = useStore((s) => s.view.layout.leftWidth)
  const rightCollapsed = useStore((s) => s.view.layout.rightCollapsed)
  const rightWidth = useStore((s) => s.view.layout.rightWidth)
  const codeWidth = useStore((s) => s.view.layout.codeWidth)
  const drawerOpen = useStore((s) => s.view.layout.drawer.open)
  const drawerHeight = useStore((s) => s.view.layout.drawer.height)
  const helpOpen = useStore((s) => s.view.layout.helpOpen)
  const centerMode = useStore((s) => s.view.centerMode)
  const codeOpen = useStore((s) => s.code.panelOpen)
  const paletteOpen = useStore((s) => s.view.paletteOpen)
  const playing = useStore((s) => s.playtest.status !== 'idle')

  const showLeft = !focusMode && !leftCollapsed
  const showRight = !focusMode && (codeOpen || !rightCollapsed)
  const columns = [focusMode ? null : '48px', showLeft ? `${leftWidth}px` : null, 'minmax(0, 1fr)', showRight ? `${codeOpen ? codeWidth : rightWidth}px` : null]
    .filter((c): c is string => c !== null)
    .join(' ')
  const bodyStyle: CSSProperties = { gridTemplateColumns: columns }

  return (
    <div className={styles.shell} data-testid="AppShell">
      <header className={styles.top} {...regionProps('topBar')}>
        <TopBar />
      </header>
      {screen === 'home' ? (
        <main className={styles.home}>
          <HomeScreen />
        </main>
      ) : (
        <div className={styles.body} style={bodyStyle}>
          {!focusMode && (
            <nav className={styles.rail} {...regionProps('toolRail')}>
              <ToolRail />
            </nav>
          )}
          {showLeft && (
            <aside className={styles.left} {...regionProps('leftDock')}>
              <LeftDock />
            </aside>
          )}
          <section className={styles.center}>
            <div className={styles.centerHeader} {...regionProps('centerHeader')}>
              <CenterHeader />
            </div>
            <div className={styles.well} {...regionProps('board')}>
              {centerMode === 'map' ? <WorldMap /> : <BoardViewport />}
              {drawerOpen && (
                <div className={styles.drawer} style={{ height: drawerHeight }} {...regionProps('drawer')}>
                  <BottomDrawer />
                </div>
              )}
            </div>
          </section>
          {showRight && (
            <aside className={styles.right} {...regionProps(codeOpen ? 'code' : 'rightDock')}>
              {codeOpen ? <CodePanel /> : <RightDock />}
            </aside>
          )}
          {helpOpen && (
            <aside className={styles.help} {...regionProps('help')}>
              <HelpDrawer />
            </aside>
          )}
        </div>
      )}
      <footer className={styles.status} {...regionProps('statusBar')}>
        <StatusBar />
      </footer>
      {paletteOpen && (
        <div className={styles.palette}>
          <CommandPalette />
        </div>
      )}
      {playing && (
        <div className={styles.playtest}>
          <PlaytestOverlay />
        </div>
      )}
    </div>
  )
}
