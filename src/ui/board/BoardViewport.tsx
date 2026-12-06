/**
 * BoardViewport (UI-SPEC §2.3, §4.2, §5, §23, §24.3 WP2): the canvas well
 * content in board mode — DPR-exact zoom and Fit, pan (device-pixel
 * snapped, imperative so panning never re-renders React), rulers, frame
 * label, exit chips, the authentic BoardCanvas, the OverlayCanvas, the
 * input surface, HUDs, hover card, board toast, empty-board hint and the
 * F-menu / Find / context-menu / Text-mode character popovers. (Screen-reader
 * announcements of the cursor tile, modes and refusals are WP1's Announcer.)
 *
 * The root carries data-scope="board" and data-region="board"
 * (BUILD-PLAN §4.8), role="application" with aria-roledescription
 * "ZZT board" (§23).
 */

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { Board } from '../../core/model'
import type { BlinkMode } from '../../state/types'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { E } from '../../core/elements'
import { TILE_BORDER } from '../../core/create'
import { appStore, useStore } from '../../state/store'
import type { RootState } from '../../state/store'
import { getEditorServices, isCoreClip } from '../../state/slices/editor'
import { useDevicePixelRatio } from '../primitives'
import { prefersReducedMotion } from '../styles/tokens'
import { MOTION_MS } from '../styles/tokens'
import { BoardCanvas } from './BoardCanvas'
import { BoardContextMenu } from './BoardContextMenu'
import { boardUiStore } from './boardUiStore'
import { CanvasInputController } from './CanvasInputController'
import { DropConfirmPopover } from './DropConfirmPopover'
import { ElementMenuPopover } from './ElementMenuPopover'
import { ExitChips } from './ExitChips'
import { FindOnBoardPopover } from './FindOnBoardPopover'
import { FloatHud } from './FloatHud'
import { FrameLabel } from './FrameLabel'
import { HoverCard } from './HoverCard'
import { OverlayCanvas } from './OverlayCanvas'
import type { FloatOutline } from './overlayPaint'
import { Rulers } from './Rulers'
import { TextCharPicker } from './TextCharPicker'
import { ToolHud } from './ToolHud'
import { anchoredScroll, computeLayout, cssScale, fitStep, isRectVisible, nextZoomStep, scrollToReveal, snapToDevice } from './geometry'
import type { ViewportLayout } from './geometry'
import { boardTitleText } from './exits'
import styles from './BoardViewport.module.css'

const DESCRIPTION = 'Arrow keys move. Tab toggles drawing. F6 moves to panels. Esc returns here.'

interface WellSize {
  readonly w: number
  readonly h: number
}

/** The board shown on the canvas: with an open float, the float stamped on a preview copy (never the document). */
function useDisplayBoard(): { board: Board | undefined; float: FloatOutline | null } {
  const board = useStore((s) => s.doc.world.boards[s.editor.boardIndex])
  const world = useStore((s) => s.doc.world)
  const float = useStore((s) => s.editor.float)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  return useMemo(() => {
    if (!board || !float || float.boardIndex !== boardIndex) return { board, float: null }
    const clip = float.clip
    const mask = isCoreClip(clip) ? clip.mask : undefined
    const outline = (refused: boolean): FloatOutline => ({ x: float.x, y: float.y, w: clip.w, h: clip.h, ...(mask ? { mask } : {}), refused })
    const ops = getEditorServices().floatOps
    if (!ops) return { board, float: outline(false) }
    try {
      const r = ops.stamp(board, float, world)
      if ('refused' in r) return { board, float: outline(true) }
      return { board: r.board, float: outline(false) }
    } catch {
      return { board, float: outline(true) }
    }
  }, [board, float, world, boardIndex])
}

export function BoardViewport() {
  const wellRef = useRef<HTMLDivElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const descId = useId()
  const dpr = useDevicePixelRatio()
  const [well, setWell] = useState<WellSize>({ w: 0, h: 0 })
  const step = useStore((s) => s.view.zoomStep)
  const fit = useStore((s) => s.view.fit)
  const focusMode = useStore((s) => s.view.layout.focusMode)
  const drawerOpen = useStore((s) => s.view.layout.drawer.open)
  const drawerHeight = useStore((s) => s.view.layout.drawer.height)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const overlays = useStore((s) => s.view.overlays)
  const isDark = useStore((s) => (s.doc.world.boards[s.editor.boardIndex]?.info.isDark ?? 0) !== 0)
  const title = useStore((s) => boardTitleText(s.doc.world, s.editor.boardIndex))
  const [tick, setTick] = useState(0)
  const bottomInset = drawerOpen ? drawerHeight : 0

  // --- Layout --------------------------------------------------------------

  const layoutFor = useCallback(
    (scroll: { x: number; y: number }, s = step): ViewportLayout =>
      computeLayout({ wellW: well.w, wellH: well.h, step: s, dpr, focusMode, scroll, bottomInset }),
    [well.w, well.h, step, dpr, focusMode, bottomInset],
  )
  const layoutForRef = useRef(layoutFor)
  layoutForRef.current = layoutFor

  /** Position the stage from the store's scroll (device-pixel snapped) and publish the geometry. */
  const applyLayout = useCallback(() => {
    const el = wellRef.current
    const stage = stageRef.current
    if (!el || !stage) return
    const v = appStore.getState().view
    const layout = layoutForRef.current(v.scroll)
    if (layout.scrollX !== v.scroll.x || layout.scrollY !== v.scroll.y) {
      appStore.getState().view.setScroll(layout.scrollX, layout.scrollY)
      return // the store subscription calls back with the clamped value
    }
    const rect = el.getBoundingClientRect()
    const left = snapToDevice(layout.boardLeft, rect.left, dpr)
    const top = snapToDevice(layout.boardTop, rect.top, dpr)
    stage.style.transform = `translate(${left}px, ${top}px)`
    boardUiStore.getState().setGeometry({
      dpr,
      step,
      boardClientX: rect.left + left,
      boardClientY: rect.top + top,
      cellW: layout.cellW,
      cellH: layout.cellH,
      well: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    })
  }, [dpr, step])
  const applyRef = useRef(applyLayout)
  applyRef.current = applyLayout

  // Well size.
  useLayoutEffect(() => {
    const el = wellRef.current
    if (!el) return
    const measure = (): void => {
      const r = el.getBoundingClientRect()
      setWell((w) => (w.w === r.width && w.h === r.height ? w : { w: r.width, h: r.height }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const ro = new ResizeObserver(() => {
      measure()
      applyRef.current()
    })
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  // Fit (default when a world opens; re-evaluated on resize while active, §2.3).
  useLayoutEffect(() => {
    if (!fit || well.w <= 0 || well.h <= 0) return
    const s = fitStep(well.w, well.h, dpr, focusMode)
    if (s !== appStore.getState().view.zoomStep) appStore.getState().view.setZoom(s, { keepFit: true })
  }, [fit, well.w, well.h, dpr, focusMode])

  useEffect(() => {
    if (fit) appStore.getState().view.setScroll(0, 0)
  }, [fit])

  // Zoom anchoring: keep the anchored board point (wheel pointer / keyboard cursor) in place.
  const prevStep = useRef(step)
  useLayoutEffect(() => {
    if (prevStep.current === step) return
    const before = prevStep.current
    prevStep.current = step
    if (well.w <= 0) return
    const anchor = boardUiStore.getState().zoomAnchor
    boardUiStore.getState().setZoomAnchor(null)
    const v = appStore.getState().view
    let a = anchor
    if (!a) {
      const old = layoutForRef.current(v.scroll, before)
      a = { u: Math.max(0, Math.min(1, (well.w / 2 - old.boardLeft) / old.boardW)), v: Math.max(0, Math.min(1, (well.h / 2 - old.boardTop) / old.boardH)), px: well.w / 2, py: well.h / 2 }
    }
    const next = layoutForRef.current({ x: 0, y: 0 }, step)
    const sc = anchoredScroll(next, well.w, well.h, a.u, a.v, a.px, a.py)
    v.setScroll(sc.x, sc.y)
  }, [step, well.w, well.h])

  // Apply on every relevant change, and imperatively on pan.
  useLayoutEffect(() => {
    applyLayout()
  }, [applyLayout, layoutFor])
  useEffect(
    () =>
      appStore.subscribe(
        (s) => s.view.scroll,
        () => applyRef.current(),
      ),
    [],
  )

  // Keep the keyboard cursor in view (keyboard modality).
  useEffect(
    () =>
      appStore.subscribe(
        (s) => s.editor.cursor,
        (c) => {
          const s = appStore.getState()
          if (s.editor.modality !== 'keyboard' || well.w <= 0) return
          const layout = layoutForRef.current(s.view.scroll)
          const r = { x: c.x, y: c.y, w: 1, h: 1 }
          const inset = s.view.layout.drawer.open ? s.view.layout.drawer.height : 0
          if (isRectVisible(layout, well.w, well.h, r, inset)) return
          const sc = scrollToReveal(layout, well.w, well.h, r, Math.max(layout.cellW, 8), inset)
          s.view.setScroll(sc.x, sc.y)
        },
      ),
    [well.w, well.h],
  )

  // Locate: bring an off-screen target into view, 240 ms ease-in-out in whole device px (§22).
  useEffect(() => {
    let raf = 0
    const unsub = appStore.subscribe(
      (s) => s.view.flash,
      (f) => {
        const s = appStore.getState()
        if (!f || f.kind !== 'locate' || f.boardIndex !== s.editor.boardIndex || well.w <= 0) return
        const inset = s.view.layout.drawer.open ? s.view.layout.drawer.height : 0
        const layout = layoutForRef.current(s.view.scroll)
        if (isRectVisible(layout, well.w, well.h, f.rect, inset)) return
        const target = scrollToReveal(layout, well.w, well.h, f.rect, 48, inset)
        if (prefersReducedMotion()) {
          s.view.setScroll(target.x, target.y)
          return
        }
        const from = { x: layout.scrollX, y: layout.scrollY }
        const start = performance.now()
        cancelAnimationFrame(raf)
        const stepAnim = (): void => {
          const t = Math.min(1, (performance.now() - start) / MOTION_MS.dur4)
          const k = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
          const snap = (n: number): number => Math.round(n * dpr) / dpr
          appStore.getState().view.setScroll(snap(from.x + (target.x - from.x) * k), snap(from.y + (target.y - from.y) * k))
          if (t < 1) raf = requestAnimationFrame(stepAnim)
        }
        raf = requestAnimationFrame(stepAnim)
      },
    )
    return () => {
      unsub()
      cancelAnimationFrame(raf)
    }
  }, [well.w, well.h, dpr])

  // Animate ticks (`O A`): 1 tick / 110 ms, preview only.
  useEffect(() => {
    if (!overlays.animateTicks) {
      setTick(0)
      return
    }
    const id = setInterval(() => setTick((t) => (t % 420) + 1), 110)
    return () => clearInterval(id)
  }, [overlays.animateTicks])

  // --- Callbacks for the input surface -------------------------------------

  const panBy = useCallback((dx: number, dy: number) => {
    const v = appStore.getState().view
    const layout = layoutForRef.current({ x: v.scroll.x + dx, y: v.scroll.y + dy })
    v.setScroll(layout.scrollX, layout.scrollY)
  }, [])

  const zoomAt = useCallback(
    (dir: 1 | -1, clientX: number, clientY: number) => {
      const g = boardUiStore.getState().geometry
      const v = appStore.getState().view
      const next = nextZoomStep(v.zoomStep, dir, dpr)
      if (next === v.zoomStep) return
      if (g) {
        const u = (clientX - g.boardClientX) / (g.cellW * BOARD_WIDTH)
        const w = (clientY - g.boardClientY) / (g.cellH * BOARD_HEIGHT)
        boardUiStore.getState().setZoomAnchor({ u: Math.max(0, Math.min(1, u)), v: Math.max(0, Math.min(1, w)), px: clientX - g.well.x, py: clientY - g.well.y })
      }
      v.setZoom(next)
    },
    [dpr],
  )

  const focusWell = useCallback(() => {
    const el = wellRef.current
    if (el && document.activeElement !== el) el.focus({ preventScroll: true })
  }, [])

  const getGeometry = useCallback(() => boardUiStore.getState().geometry, [])

  // --- Render ---------------------------------------------------------------

  const layout = layoutFor(appStore.getState().view.scroll)
  const k = cssScale(step, dpr)
  const dark = overlays.darkPreview && isDark
  const showChrome = !focusMode

  return (
    <div
      ref={wellRef}
      className={styles.viewport}
      data-scope="board"
      data-region="board"
      data-testid="BoardViewport"
      tabIndex={0}
      role="application"
      aria-roledescription="ZZT board"
      aria-label={`Board ${boardIndex}${title ? ` · ${title}` : ''}`}
      aria-describedby={descId}
    >
      <CanvasInputController getGeometry={getGeometry} panBy={panBy} zoomAt={zoomAt} focusBoard={focusWell} />
      <div ref={stageRef} className={styles.stage} style={{ width: layout.boardW, height: layout.boardH }}>
        <BoardLayers
          step={step}
          dpr={dpr}
          mode={overlays.invisibleAsBlock ? 'editor' : 'game'}
          dark={dark}
          torch={dark && overlays.torchLit}
          // Reduced motion only changes the default (Still, applied when the overlays are loaded, §22);
          // an explicit Animate (O B / Overlays popover) is honoured so the board matches the control.
          blinkMode={overlays.blink}
          tick={tick}
          cellW={layout.cellW}
          cellH={layout.cellH}
        />
        {showChrome && overlays.rulers && <Rulers cellW={layout.cellW} cellH={layout.cellH} dpr={dpr} cssScale={k} />}
        {showChrome && <FrameLabel />}
        {showChrome && <ExitChips />}
        <ToolHud cellW={layout.cellW} cellH={layout.cellH} />
        {showChrome && <EmptyBoardHint />}
      </div>
      <BoardToast />
      <HoverCard />
      <ElementMenuPopover />
      <FindOnBoardPopover />
      <BoardContextMenu />
      <DropConfirmPopover />
      <TextCharPicker />
      <div id={descId} className="zgc-sr-only">
        {DESCRIPTION}
      </div>
    </div>
  )
}

interface BoardLayersProps {
  readonly step: number
  readonly dpr: number
  readonly mode: 'editor' | 'game'
  readonly dark: boolean
  readonly torch: boolean
  readonly blinkMode: BlinkMode
  readonly tick: number
  readonly cellW: number
  readonly cellH: number
}

/**
 * The layers that change with the document (board canvas with the float
 * preview, overlay, float pill, read-only note): the only part of the
 * viewport that re-renders on every edit.
 */
const BoardLayers = memo(function BoardLayers({ step, dpr, mode, dark, torch, blinkMode, tick, cellW, cellH }: BoardLayersProps) {
  const { board, float } = useDisplayBoard()
  const cellsRef = useRef<Uint16Array | null>(null)
  const onCells = useCallback((cells: Uint16Array) => {
    cellsRef.current = cells
  }, [])
  return (
    <>
      {board && <BoardCanvas board={board} mode={mode} dark={dark} torch={torch} blinkMode={blinkMode} tick={tick} scale={step} dpr={dpr} onCells={onCells} />}
      <OverlayCanvas scale={step} dpr={dpr} cellsRef={cellsRef} float={float} />
      <FloatHud cellW={cellW} cellH={cellH} refused={float?.refused ?? false} />
      {board?.parseError !== undefined && <div className={styles.readOnlyNote}>This board is cut short in the file, so it can't be edited.</div>}
    </>
  )
})

/** §5.6: "Board 4 · Crystal cave" pill top-left of the well on every board switch (not on load). */
function BoardToast() {
  const lastSwitch = useStore((s) => s.editor.lastSwitch)
  const boardIndex = useStore((s) => s.editor.boardIndex)
  const title = useStore((s) => boardTitleText(s.doc.world, s.editor.boardIndex))
  const [shown, setShown] = useState<{ key: number; text: string } | null>(null)
  const lastAt = useRef(lastSwitch?.at ?? 0)
  useEffect(() => {
    if (!lastSwitch || lastSwitch.at === lastAt.current) return
    lastAt.current = lastSwitch.at
    if (lastSwitch.via === 'load') return
    setShown({ key: lastSwitch.at, text: `Board ${boardIndex}${title ? ` · ${title}` : ''}` })
    const id = setTimeout(() => setShown(null), 120 + 1200 + 300)
    return () => clearTimeout(id)
  }, [lastSwitch, boardIndex, title])
  if (!shown) return null
  return (
    <div key={shown.key} className={styles.boardToast} role="status" data-testid="BoardToast">
      {shown.text}
    </div>
  )
}

const emptyBoardCache = new WeakMap<Board, boolean>()

/**
 * A new, still empty board (§18.4/§19 "New board, first sessions"): only the
 * player stat, and every tile Empty except the player and ZZT's default
 * border (Normal walls on the edge rows/columns, any of them possibly opened
 * to Empty for a doorway). Cached per board object.
 */
export function isEmptyNewBoard(board: Board | undefined): boolean {
  if (!board || board.parseError !== undefined) return false
  const cached = emptyBoardCache.get(board)
  if (cached !== undefined) return cached
  let empty = board.stats.length <= 1
  const p = board.stats[0]
  for (let i = 0; empty && i < board.elements.length; i++) {
    const el = board.elements[i]
    if (el === E.EMPTY) continue
    const x = (i % BOARD_WIDTH) + 1
    const y = Math.floor(i / BOARD_WIDTH) + 1
    if (el === E.PLAYER && p !== undefined && p.x === x && p.y === y) continue
    const edge = x === 1 || x === BOARD_WIDTH || y === 1 || y === BOARD_HEIGHT
    if (edge && el === TILE_BORDER.element && board.colors[i] === TILE_BORDER.color) continue
    empty = false
  }
  emptyBoardCache.set(board, empty)
  return empty
}

/**
 * Board objects painted on, or painted back to empty (§18.4: the hint goes
 * after the first paint on a board, and an undo or an erase back to an empty
 * board does not bring it back). Undo restores the very board object from
 * before the paint, so marking both sides of a paint covers it.
 */
const paintedBoards = new WeakSet<Board>()

/**
 * Records a paint on the board shown between two store states (ba-7): the
 * same world, board number and board count, another board object, and
 * either side not an empty new board (or the old one painted before).
 * Board operations (add, delete, move, import: the count or the number
 * changes), board switches and changes that leave an untouched board empty
 * (an exit, a title, the doorway "+ New board" opens) are not paints.
 * Returns true when it marked a board.
 */
export function notePaint(s: RootState, prev: RootState): boolean {
  if (s.doc.world === prev.doc.world || s.doc.worldId !== prev.doc.worldId) return false
  const i = s.editor.boardIndex
  if (i !== prev.editor.boardIndex || s.doc.world.boards.length !== prev.doc.world.boards.length) return false
  const before = prev.doc.world.boards[i]
  const after = s.doc.world.boards[i]
  if (!before || !after || before === after) return false
  const wasPainted = paintedBoards.has(before)
  if (!wasPainted && isEmptyNewBoard(before) && isEmptyNewBoard(after)) return false
  if (wasPainted && paintedBoards.has(after)) return false
  paintedBoards.add(before)
  paintedBoards.add(after)
  return true
}

/** True when the empty-board hint belongs on the board shown (§18.4, §19 "New board, first sessions"). */
export function showsEmptyBoardHint(s: RootState): boolean {
  const board = s.doc.world.boards[s.editor.boardIndex]
  return s.prefs.onboarding.sessions <= 3 && s.prefs.onboarding.tourStep === null && board !== undefined && !paintedBoards.has(board) && isEmptyNewBoard(board)
}

/**
 * §18.4 empty-board hint: first 3 sessions, no tutorial running, on an empty
 * new board — one opened or one added in this session — until the first
 * paint on it; then it fades out over 180 ms (reduced motion: at once).
 * Sits below the south exit chip when there is one (ux-18).
 */
function EmptyBoardHint() {
  // A paint that leaves the board empty (an undo, an erase) re-renders through this (the selector reads paintedBoards).
  const [, repaint] = useReducer((n: number) => n + 1, 0)
  useEffect(
    () =>
      appStore.subscribe((s, prev) => {
        if (notePaint(s, prev)) repaint()
      }),
    [],
  )
  const show = useStore(showsEmptyBoardHint)
  const southExit = useStore((s) => (s.doc.world.boards[s.editor.boardIndex]?.info.exits[1] ?? 0) !== 0)
  // Keep the node mounted for the exit animation (decided during render, so it never blinks out first).
  const [prevShow, setPrevShow] = useState(show)
  const [leaving, setLeaving] = useState(false)
  if (show !== prevShow) {
    setPrevShow(show)
    setLeaving(!show && !prefersReducedMotion())
  }
  useEffect(() => {
    if (!leaving) return
    const id = setTimeout(() => setLeaving(false), MOTION_MS.dur3)
    return () => clearTimeout(id)
  }, [leaving])
  if (!show && !leaving) return null
  return (
    <div
      className={`${styles.emptyHint} ${southExit ? styles.emptyHintLow : ''} ${!show ? styles.emptyHintOut : ''}`}
      data-testid="EmptyBoardHint"
      data-leaving={!show || undefined}
      aria-hidden={!show || undefined}
    >
      Pick an element on the left, then click to paint · F1–F3 ZZT menus · Tab draw · Ctrl+Enter play · ? keys
    </div>
  )
}
