/**
 * PlaytestOverlay (UI-SPEC §17.2, §17.5): the full-window playtest surface
 * (z 70) shown while `playtest.status !== 'idle'`: PlaytestBar on top, the
 * EmulatorFrame centred at the largest device-integer scale that fits beside
 * the 300 px CheatSheet, run notes, and the focus veil.
 *
 * - Portalled to <body> with its own z-index so no shell stacking context
 *   can hide it; registers a z floor (pushZFloor(Z_LAYERS.playtest)) so
 *   tooltips and menus opened on it stay visible.
 * - Opens with the scrim 0→.94 (200 ms) and the frame .98→1 + fade (220 ms,
 *   80 ms in); returns with a 140 ms fade/scale out while stop() collects
 *   saved games; instant under reduced motion.
 * - A modal surface: focus starts on it, Tab wraps inside it; the editor
 *   underneath is never touched, so Back to editor restores it exactly.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { appStore, useStore } from '../../state/store'
import { Portal, cx, pushZFloor, useDevicePixelRatio } from '../primitives'
import { Z_LAYERS } from '../styles/tokens'
import { CheatSheet } from './CheatSheet'
import { EmulatorFrame } from './EmulatorFrame'
import { deviceScaleFor, emulatorCssSize, zoomFits } from './model'
import type { EmulatorZoom } from './model'
import { PlaytestBar } from './PlaytestBar'
import { restoreBoardFocus } from './PlaytestController'
import { RunNotes } from './RunNotes'
import styles from './PlaytestOverlay.module.css'

/** Width below which the cheat sheet starts collapsed (§17.3). */
export const CHEAT_SHEET_MIN_WINDOW = 1600

/** Stage padding around the emulator, CSS px. */
const STAGE_PAD = 16

/** Zoom and cheat-sheet choices survive between runs (this session). */
const remembered: { zoom: EmulatorZoom; cheatSheet: boolean | null } = { zoom: 'fit', cheatSheet: null }

function useElementSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (el === null) return
    const measure = (): void => {
      const width = el.clientWidth
      const height = el.clientHeight
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])'

function OverlaySurface() {
  const stopping = useStore((s) => s.playtest.stopping)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const [zoom, setZoom] = useState<EmulatorZoom>(remembered.zoom)
  const [cheatSheet, setCheatSheet] = useState<boolean>(
    () => remembered.cheatSheet ?? (typeof window === 'undefined' || window.innerWidth >= CHEAT_SHEET_MIN_WINDOW),
  )
  const dpr = useDevicePixelRatio()
  const stage = useElementSize(stageRef)

  useEffect(() => pushZFloor(Z_LAYERS.playtest), [])

  // Back in the editor: the board gets the keyboard again (also done by
  // PlaytestController; harmless twice). Skipped for StrictMode's test unmount.
  useEffect(
    () => () => {
      if (appStore.getState().playtest.status === 'idle') restoreBoardFocus()
    },
    [],
  )

  // Focus starts on the overlay (the game takes it once ZZT is running).
  useEffect(() => {
    const root = rootRef.current
    if (root !== null && !root.contains(document.activeElement)) root.focus({ preventScroll: true })
  }, [])

  const availW = stage.width - 2 * STAGE_PAD
  const availH = stage.height - 2 * STAGE_PAD
  const measured = stage.width > 0 && stage.height > 0
  const scale = measured ? deviceScaleFor(zoom, availW, availH, dpr) : Math.max(1, Math.round(dpr))
  const css = emulatorCssSize(scale, dpr)
  const zoomDisabled = new Set<EmulatorZoom>(measured ? (['1x', '2x'] as const).filter((z) => !zoomFits(z, availW, availH, dpr)) : [])

  const onZoom = (z: EmulatorZoom): void => {
    remembered.zoom = z
    setZoom(z)
  }
  const onToggleCheatSheet = (): void => {
    setCheatSheet((open) => {
      remembered.cheatSheet = !open
      return !open
    })
  }

  // Tab wraps inside the overlay (the editor underneath is covered).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key !== 'Tab') return
    const root = rootRef.current
    if (root === null) return
    const items = [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => el.getAttribute('aria-hidden') !== 'true')
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === root)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <Portal>
      <div
        ref={rootRef}
        className={cx(styles.root, stopping && styles.closing)}
        role="dialog"
        aria-modal="true"
        aria-label="Playtest"
        aria-describedby={titleId}
        tabIndex={-1}
        data-scope="playtest"
        data-testid="PlaytestOverlay"
        onKeyDown={onKeyDown}
      >
        <div className={styles.scrim} aria-hidden="true" />
        <div className={styles.frame}>
          <PlaytestBar
            zoom={zoom}
            onZoom={onZoom}
            zoomDisabled={zoomDisabled}
            cheatSheetOpen={cheatSheet}
            onToggleCheatSheet={onToggleCheatSheet}
            titleId={titleId}
          />
          <div className={styles.body}>
            <div ref={stageRef} className={styles.stage}>
              <EmulatorFrame width={css.width} height={css.height} />
              <RunNotes />
            </div>
            {cheatSheet && <CheatSheet />}
          </div>
        </div>
      </div>
    </Portal>
  )
}

export function PlaytestOverlay() {
  const active = useStore((s) => s.playtest.status !== 'idle')
  return active ? <OverlaySurface /> : null
}
