/**
 * AppShell (UI-SPEC §2.1, BUILD-PLAN §6): composes the editor from every
 * package's components.
 *
 *   TopBar 44 ─────────────────────────────────────────────────────────
 *   Rail 48 │ LeftDock │ CenterHeader 40 / canvas well (board | map)  │ RightDock or Code panel
 *           │          │   BottomDrawer overlays the lower canvas     │ (Help drawer overlays)
 *   StatusBar 28 ──────────────────────────────────────────────────────
 *
 * Plus the floating layers: command palette, which-key, dialogs, toasts,
 * HUD lifetime, screen-reader announcer, WP8's open/drop controllers, WP11's
 * tutorial layers and the playtest overlay (while playtest.status ≠ idle).
 * Home (view.screen === 'home') replaces the editor body.
 *
 * Breakpoints (§2.2), Focus mode (Ctrl+\, §2.3), the Code panel squeeze and
 * dock resize handles (sizes persist in prefs.layout) live here; the maths
 * is in layout.ts.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import { toToastItem, Toasts, ResizeHandle, Drawer, IconButton } from '../primitives'
import { regionProps } from '../input/focus'
import { BoardViewport } from '../board'
import { WorldMap } from '../boards'
import { CodePanel } from '../code'
import { DropOverlay, HomeScreen, OpenController } from '../files'
import { Celebration, CoachCard, HelpDrawer, SpotlightRing, TutorialEngine } from '../help'
import { RightDock } from '../inspector'
import { LeftDock } from '../palette'
import { PlaytestController, PlaytestOverlay } from '../playtest'
import { PreflightSheet } from '../validation'
import { Announcer } from './Announcer'
import { BottomDrawer } from './BottomDrawer'
import { CenterHeader } from './CenterHeader'
import { CommandPalette } from './CommandPalette'
import { DialogHost } from './DialogHost'
import { useWindowSize, usePresence } from './hooks'
import { CloseIcon, PanelRightIcon } from './icons'
import { computeShellLayout, LIMITS } from './layout'
import type { ShellLayout } from './layout'
import { ensureAppPersistence } from './persistence'
import { RegionBoundary } from './RegionBoundary'
import { shellStore, useShell } from './shellStore'
import { HudController, StatusBar } from './StatusBar'
import { ToolRail } from './ToolRail'
import { TopBar } from './TopBar'
import { WhichKey } from './WhichKey'
import styles from './AppShell.module.css'

// Prefs are hydrated before bootstrap and the first render (module load).
ensureAppPersistence()

/** Toasts host (§3.7): the view slice's toasts, auto-dismissed per durationMs by the primitive. */
export function ToastHost() {
  const toasts = useStore((s) => s.view.toasts)
  const registry = useCommandRegistry()
  const items = useMemo(() => toasts.map((t) => toToastItem(t, (id, args) => registry.run(id, { source: 'toast', ...(args !== undefined ? { args } : {}) }))), [toasts, registry])
  return <Toasts toasts={items} onDismiss={(id) => appStore.getState().view.dismissToast(id)} />
}

/** §2.2: a non-blocking, dismissible banner below 1280 px. */
function NarrowBanner() {
  return (
    <div className={styles.banner} role="status">
      <span>ZZT Game Creator is designed for windows 1280 px or wider.</span>
      <IconButton icon={<CloseIcon />} label="Dismiss" size="sm" onClick={() => shellStore.getState().dismissNarrowBanner()} />
    </div>
  )
}

/**
 * Keeps a dock mounted for 240 ms after it is hidden (Focus mode, collapse,
 * squeeze) so it can slide out over the canvas (§2.3, §22) while the grid
 * has already re-fitted the canvas at t = 0. It stays the same React
 * element, so the dock's state survives.
 */
function useLeaving(show: boolean): 'shown' | 'leaving' | 'gone' {
  const { mounted } = usePresence(show, 240)
  return show ? 'shown' : mounted ? 'leaving' : 'gone'
}

function Flyout({ side, width, children }: { side: 'left' | 'right'; width: number; children: ReactNode }) {
  const ref = useRef<HTMLElement | null>(null)
  // A press outside the flyout (and outside its rail toggle) closes it.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target
      if (!(t instanceof Element) || ref.current?.contains(t)) return
      if (t.closest('[data-zgc-layer]') || t.closest('[data-region="toolRail"]')) return
      shellStore.getState().setFlyout(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [])
  return (
    <Drawer
      ref={ref}
      open
      side={side}
      size={width}
      aria-label={side === 'left' ? 'Elements and boards' : 'Inspector'}
      onClose={() => shellStore.getState().setFlyout(null)}
      className={styles.flyout}
      {...regionProps(side === 'left' ? 'leftDock' : 'rightDock')}
    >
      {children}
    </Drawer>
  )
}

export function AppShell() {
  const { width, height } = useWindowSize()
  const screen = useStore((s) => s.view.screen)
  const layout = useStore((s) => s.view.layout)
  const centerMode = useStore((s) => s.view.centerMode)
  const codeOpen = useStore((s) => s.code.panelOpen)
  const codeMaximized = useStore((s) => s.code.maximized)
  const playing = useStore((s) => s.playtest.status !== 'idle')
  const flyout = useShell((s) => s.flyout)
  const bannerDismissed = useShell((s) => s.narrowBannerDismissed)

  const shell = computeShellLayout({ windowWidth: width, windowHeight: height, layout, codeOpen, codeMaximized, screen })
  const editing = screen === 'editor'
  const leftFlyout = (shell.flyouts || shell.squeezed) && flyout === 'left'
  const rightFlyout = shell.flyouts && flyout === 'right'

  // Panels returning from Focus mode slide back in (§2.3: 170 ms --ease-in).
  const [returning, setReturning] = useState(false)
  const wasFocus = useRef(layout.focusMode)
  useEffect(() => {
    if (wasFocus.current && !layout.focusMode) {
      setReturning(true)
      const t = setTimeout(() => setReturning(false), 200)
      wasFocus.current = layout.focusMode
      return () => clearTimeout(t)
    }
    wasFocus.current = layout.focusMode
  }, [layout.focusMode])

  // Leaving the flyout breakpoint closes any open flyout.
  useEffect(() => {
    if (!shell.flyouts && !shell.squeezed && flyout !== null) shellStore.getState().setFlyout(null)
  }, [shell.flyouts, shell.squeezed, flyout])

  const setLayout = (patch: Parameters<ReturnType<typeof appStore.getState>['view']['setLayout']>[0]) => appStore.getState().view.setLayout(patch)
  const rightShown = shell.right === 'dock' || shell.right === 'code' || shell.right === 'collapsed'
  const rail = useLeaving(shell.showRail)
  const left = useLeaving(shell.showLeft)
  const right = useLeaving(rightShown)
  // Width the right column had while shown (kept while it slides out).
  const lastRight = useRef<{ kind: ShellLayout['right']; width: number }>({ kind: 'dock', width: shell.rightWidth })
  if (rightShown) lastRight.current = { kind: shell.right, width: shell.right === 'code' ? shell.codeWidth : shell.right === 'collapsed' ? 28 : shell.rightWidth }
  const rightKind = rightShown ? shell.right : lastRight.current.kind
  const cls = (base: string, phase: 'shown' | 'leaving' | 'gone', leaving: string): string => (phase === 'leaving' ? `${base} ${leaving}` : base)
  const merged = editing && shell.short

  return (
    <div className={styles.shell} data-testid="AppShell" data-bp={shell.bp} data-focus={layout.focusMode || undefined} data-returning={returning || undefined}>
      {!playing && (
        <header className={styles.top} {...regionProps('topBar')}>
          <RegionBoundary name="The top bar" compact>
            <TopBar bp={shell.bp} width={width} merged={merged ? <CenterHeader merged toolOptions={shell.bp === 'xl'} /> : undefined} />
          </RegionBoundary>
        </header>
      )}
      {shell.flyouts && !bannerDismissed && <NarrowBanner />}
      {!editing ? (
        <main className={styles.home}>
          <RegionBoundary name="The home screen">
            <HomeScreen />
          </RegionBoundary>
        </main>
      ) : (
        <div className={styles.body} style={{ gridTemplateColumns: shell.columns }}>
          {rail !== 'gone' && (
            <nav className={cls(styles.rail, rail, styles.leavingLeft)} aria-label="Tool rail" {...regionProps('toolRail')}>
              <ToolRail showBrushChip={shell.squeezed || layout.leftCollapsed || shell.flyouts} flyouts={shell.flyouts} />
            </nav>
          )}
          {left !== 'gone' && (
            <aside
              className={cls(styles.left, left, styles.leavingLeft)}
              style={left === 'leaving' ? { width: shell.leftWidth, left: rail !== 'gone' ? 48 : 0 } : undefined}
              aria-label="Elements and boards"
              {...regionProps('leftDock')}
            >
              <RegionBoundary name="The left dock">
                <LeftDock />
              </RegionBoundary>
            </aside>
          )}
          <section className={styles.center}>
            {!shell.short && (
              <div className={styles.centerHeader} {...regionProps('centerHeader')}>
                <RegionBoundary name="The tool options" compact>
                  <CenterHeader />
                </RegionBoundary>
              </div>
            )}
            <div className={styles.well} {...(codeOpen && codeMaximized ? regionProps('code') : regionProps('board'))}>
              <RegionBoundary name={codeOpen && codeMaximized ? 'The code panel' : centerMode === 'map' ? 'The world map' : 'The board'}>
                {codeOpen && codeMaximized ? <CodePanel /> : centerMode === 'map' ? <WorldMap /> : <BoardViewport />}
              </RegionBoundary>
              <WhichKey />
              <BottomDrawer />
              {leftFlyout && (
                <Flyout side="left" width={shell.leftWidth}>
                  <LeftDock />
                </Flyout>
              )}
              {rightFlyout && (
                <Flyout side="right" width={codeOpen ? Math.min(shell.codeWidth, Math.max(320, width - 96)) : shell.rightWidth}>
                  <RightDock />
                </Flyout>
              )}
            </div>
          </section>
          {right !== 'gone' && (
            <aside
              className={cls(styles.right, right, styles.leavingRight)}
              style={right === 'leaving' ? { width: lastRight.current.width } : undefined}
              aria-label={rightKind === 'code' ? 'Code' : 'Inspector'}
              {...(rightKind === 'code' ? {} : regionProps('rightDock'))}
            >
              {/* RightDock (WP5) shows the inspector tabs, its collapsed tab, or the CodePanel while code is open (BUILD-PLAN §6). */}
              <RegionBoundary name={rightKind === 'code' ? 'The code panel' : 'The inspector'}>
                <RightDock />
              </RegionBoundary>
              {right === 'shown' && rightKind === 'dock' && (
                <ResizeHandle
                  edge="left"
                  size={shell.rightWidth}
                  min={LIMITS.right[0]}
                  max={LIMITS.right[1]}
                  aria-label="Resize the inspector"
                  onResize={(w) => setLayout({ rightWidth: w })}
                  onReset={() => setLayout({ rightWidth: DEFAULT_LAYOUT.rightWidth })}
                />
              )}
              {right === 'shown' && rightKind === 'code' && (
                <ResizeHandle
                  edge="left"
                  size={shell.codeWidth}
                  min={LIMITS.code[0]}
                  max={LIMITS.code[1]}
                  aria-label="Resize the code panel"
                  onResize={(w) => setLayout({ codeWidth: w })}
                  onReset={() => setLayout({ codeWidth: DEFAULT_LAYOUT.codeWidth })}
                />
              )}
            </aside>
          )}
          {shell.right === 'flyoutTab' && (
            <aside className={styles.collapsedTab}>
              <button
                type="button"
                className={styles.collapsedButton}
                aria-label={codeOpen ? 'Show the code panel' : 'Show the inspector'}
                aria-expanded={flyout === 'right'}
                onClick={() => {
                  if (layout.rightCollapsed) setLayout({ rightCollapsed: false })
                  shellStore.getState().setFlyout(flyout === 'right' ? null : 'right')
                }}
              >
                <PanelRightIcon size={14} aria-hidden="true" />
                <span className={styles.verticalText}>{codeOpen ? 'Code' : 'Inspector'}</span>
              </button>
            </aside>
          )}
          {layout.helpOpen && (
            <aside className={styles.help} aria-label="Help" {...regionProps('help')}>
              <RegionBoundary name="Help">
                <HelpDrawer />
              </RegionBoundary>
            </aside>
          )}
        </div>
      )}
      <footer className={styles.status} {...regionProps('statusBar')}>
        <RegionBoundary name="The status bar" compact>
          <StatusBar width={width} />
        </RegionBoundary>
      </footer>

      <CommandPalette />
      <DialogHost />
      <ToastHost />
      <HudController />
      <Announcer />
      {/* WP9's playtest pre-flight sheet, anchored under the Play button ([data-play-button]). */}
      {editing && !playing && <PreflightSheet />}
      <OpenController />
      <DropOverlay />
      <TutorialEngine />
      <CoachCard />
      <SpotlightRing />
      <Celebration />
      {playing && (
        <div className={styles.playtest}>
          <RegionBoundary name="Playtest">
            <PlaytestController />
            <PlaytestOverlay />
          </RegionBoundary>
        </div>
      )}
    </div>
  )
}
