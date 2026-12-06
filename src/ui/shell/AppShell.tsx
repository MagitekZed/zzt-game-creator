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
 * HUD lifetime, screen-reader announcer, WP5's passage destination popover,
 * WP8's open/drop controllers, WP11's tutorial layers and the playtest
 * overlay (while playtest.status ≠ idle). Home (view.screen === 'home')
 * replaces the editor body; the Help drawer overlays either.
 *
 * Breakpoints (§2.2), Focus mode (Ctrl+\, §2.3; focusExit.ts ends it when a
 * hidden panel is asked for), the Code panel squeeze and dock resize handles
 * (sizes persist in prefs.layout) live here; the maths is in layout.ts.
 * Every region and floating group sits in a RegionBoundary, inside one
 * last-resort boundary for the whole editor.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useCommandRegistry } from '../../state/commands'
import { appStore, useStore } from '../../state/store'
import { DEFAULT_LAYOUT } from '../../state/slices/view'
import { toToastItem, Toasts, ResizeHandle, Drawer, IconButton } from '../primitives'
import { regionProps } from '../input/focus'
import { BoardViewport } from '../board'
// Heavy panels and the dialogs are separate chunks (q-2, r4-2): leaf modules only, never the package barrels.
import { LazyWorldMap } from '../boards/map/LazyWorldMap'
import { LazyCodePanel, preloadCodePanel } from '../code/LazyCodePanel'
import { DropOverlay } from '../files/DropOverlay'
import { HomeScreen } from '../files/HomeScreen'
import { OpenController } from '../files/OpenController'
import { LazyHelpDrawer } from '../help/LazyHelpDrawer'
import { Celebration } from '../help/onboarding/Celebration'
import { CoachCard } from '../help/onboarding/CoachCard'
import { SpotlightRing } from '../help/onboarding/SpotlightRing'
import { TutorialEngine } from '../help/onboarding/TutorialEngine'
import { PassageDestinationPopover, RightDock } from '../inspector'
import { LeftDock } from '../palette'
import { PlaytestController } from '../playtest/PlaytestController'
import { LazyPlaytestOverlay } from '../playtest/LazyPlaytestOverlay'
import { PreflightSheet } from '../validation/PreflightSheet'
import { Announcer } from './Announcer'
import { BottomDrawer } from './BottomDrawer'
import { CenterHeader, ToolOptionsBar } from './CenterHeader'
import { CommandPalette } from './CommandPalette'
import { DialogHost } from './DialogHost'
import { installFocusModeExit, installRightDockReveal } from './focusExit'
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

/**
 * The editor, inside a last-resort boundary: a render error that escapes
 * every region boundary shows the retry panel instead of blanking the page
 * (React unmounts the whole root on an uncaught error).
 */
export function AppShell() {
  return (
    <RegionBoundary name="The editor">
      <ShellContent />
    </RegionBoundary>
  )
}

function ShellContent() {
  const registry = useCommandRegistry()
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
  const backToEditor = useMemo(() => ({ label: 'Back to editor', onClick: () => void registry.run('playtest.stop', { source: 'button' }) }), [registry])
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

  // Code panel, inspector tabs and prompts asked for while in Focus mode show their panel (§2.3).
  useEffect(() => installFocusModeExit(appStore), [])
  // Below 1280 px the same requests open the right flyout (bb-6).
  useEffect(() => installRightDockReveal(appStore), [])

  // Warm the Code panel chunk once the editor is up and the browser is idle, so Ctrl+E opens without a wait (q-2).
  // A failure is reported when the panel is opened (its RegionBoundary offers Reload, r4-1), not at idle.
  useEffect(() => {
    if (screen !== 'editor' || typeof window === 'undefined' || typeof window.requestIdleCallback !== 'function') return
    const id = window.requestIdleCallback(() => void preloadCodePanel().catch(() => undefined), { timeout: 5000 })
    return () => window.cancelIdleCallback(id)
  }, [screen])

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
  // §2.2: on short windows the CenterHeader joins the TopBar; there is room for the
  // tool options there only at XL, so below XL they keep a slim row of their own.
  const mergedOptions = shell.bp === 'xl'

  const help = layout.helpOpen && (
    <aside className={styles.help} aria-label="Help" {...regionProps('help')}>
      <RegionBoundary name="Help">
        <LazyHelpDrawer />
      </RegionBoundary>
    </aside>
  )

  return (
    <div className={styles.shell} data-testid="AppShell" data-bp={shell.bp} data-focus={layout.focusMode || undefined} data-returning={returning || undefined}>
      {!playing && (
        <header className={styles.top} {...regionProps('topBar')}>
          <RegionBoundary name="The top bar" compact>
            <TopBar bp={shell.bp} width={width} merged={merged ? <CenterHeader merged toolOptions={mergedOptions} /> : undefined} />
          </RegionBoundary>
        </header>
      )}
      {shell.flyouts && !bannerDismissed && <NarrowBanner />}
      {!editing ? (
        // Home: the Help drawer works here too (Licences link, Help button and menu).
        <div className={styles.homeBody}>
          <main className={styles.home}>
            <RegionBoundary name="The home screen">
              <HomeScreen />
            </RegionBoundary>
          </main>
          {help}
        </div>
      ) : (
        <div className={styles.body} style={{ gridTemplateColumns: shell.columns }}>
          {rail !== 'gone' && (
            <nav className={cls(styles.rail, rail, styles.leavingLeft)} aria-label="Tool rail" {...regionProps('toolRail')}>
              <RegionBoundary name="The tool rail" compact>
                <ToolRail showBrushChip={shell.squeezed || layout.leftCollapsed || shell.flyouts} flyouts={shell.flyouts} />
              </RegionBoundary>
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
            {shell.short && !mergedOptions && (
              <div className={styles.optionsRow} data-testid="ToolOptionsRow" {...regionProps('centerHeader')}>
                <RegionBoundary name="The tool options" compact>
                  <ToolOptionsBar />
                </RegionBoundary>
              </div>
            )}
            <div className={styles.well} {...(codeOpen && codeMaximized ? regionProps('code') : regionProps('board'))}>
              {/* Keyed by what the well shows: a failure (e.g. the map chunk, r4-1) is not carried over to the board. */}
              <RegionBoundary key={codeOpen && codeMaximized ? 'code' : centerMode} name={codeOpen && codeMaximized ? 'The code panel' : centerMode === 'map' ? 'The world map' : 'The board'}>
                {codeOpen && codeMaximized ? <LazyCodePanel /> : centerMode === 'map' ? <LazyWorldMap /> : <BoardViewport />}
              </RegionBoundary>
              <RegionBoundary name="The key hints" compact>
                <WhichKey />
              </RegionBoundary>
              <RegionBoundary name="The bottom drawer">
                <BottomDrawer />
              </RegionBoundary>
              {leftFlyout && (
                <Flyout side="left" width={shell.leftWidth}>
                  <RegionBoundary name="The left dock">
                    <LeftDock />
                  </RegionBoundary>
                </Flyout>
              )}
              {rightFlyout && (
                <Flyout side="right" width={codeOpen ? Math.min(shell.codeWidth, Math.max(320, width - 96)) : shell.rightWidth}>
                  <RegionBoundary key={codeOpen ? 'code' : 'inspector'} name={codeOpen ? 'The code panel' : 'The inspector'}>
                    <RightDock />
                  </RegionBoundary>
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
              <RegionBoundary key={rightKind === 'code' ? 'code' : 'inspector'} name={rightKind === 'code' ? 'The code panel' : 'The inspector'}>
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
                  if (flyout === 'right') {
                    shellStore.getState().setFlyout(null)
                    return
                  }
                  if (layout.rightCollapsed) setLayout({ rightCollapsed: false })
                  shellStore.getState().setFlyout('right')
                }}
              >
                <PanelRightIcon size={14} aria-hidden="true" />
                <span className={styles.verticalText}>{codeOpen ? 'Code' : 'Inspector'}</span>
              </button>
            </aside>
          )}
          {help}
        </div>
      )}
      <footer className={styles.status} {...regionProps('statusBar')}>
        <RegionBoundary name="The status bar" compact>
          <StatusBar width={width} />
        </RegionBoundary>
      </footer>

      {/* Floating layers, each group in its own boundary so one failing overlay keeps the rest. */}
      <RegionBoundary name="The command palette" compact>
        <CommandPalette />
      </RegionBoundary>
      <RegionBoundary name="The dialogs" compact>
        <DialogHost />
      </RegionBoundary>
      <RegionBoundary name="Notifications" compact>
        <ToastHost />
        <HudController />
        <Announcer />
      </RegionBoundary>
      {/* WP5's "Where does this passage lead?" popover, in every layout (Focus mode, flyouts, code maximised); a singleton. */}
      {editing && (
        <RegionBoundary name="The passage popover" compact>
          <PassageDestinationPopover />
        </RegionBoundary>
      )}
      {/* WP9's playtest pre-flight sheet, anchored under the Play button ([data-play-button]). */}
      {editing && !playing && (
        <RegionBoundary name="The playtest check" compact>
          <PreflightSheet />
        </RegionBoundary>
      )}
      <RegionBoundary name="Opening files" compact>
        <OpenController />
        <DropOverlay />
      </RegionBoundary>
      <RegionBoundary name="The tutorial" compact>
        <TutorialEngine />
        <CoachCard />
        <SpotlightRing />
        <Celebration />
      </RegionBoundary>
      {playing && (
        <div className={styles.playtest}>
          {/* The TopBar is hidden while playing: a failed overlay (or its chunk, r4-1) must still leave a way back. */}
          <RegionBoundary name="The playtest controller" fill action={backToEditor}>
            <PlaytestController />
          </RegionBoundary>
          <RegionBoundary name="The playtest" fill action={backToEditor}>
            <LazyPlaytestOverlay />
          </RegionBoundary>
        </div>
      )}
    </div>
  )
}
