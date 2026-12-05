/**
 * OverlayCanvas (UI-SPEC §3.3, §5.3, §24.3 WP2): the editor-only layer over
 * the board, drawn imperatively at device resolution. It subscribes to the
 * app store, the pointer store and WP3's toolPreviewStore WITHOUT React
 * hooks, so cursor and hover changes never re-render anything; paints are
 * coalesced into one animation frame (or a timer for blinking cursors).
 *
 * Timed effects it keeps itself: undo/redo/locate flashes (view.flash),
 * refusal shake (view.hud refusals), refused-cell fades (cells leaving
 * toolPreview.refused) and stat-marker pops (stats created on this board).
 */

import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import type { Board } from '../../core/model'
import { appStore } from '../../state/store'
import type { RootState } from '../../state/store'
import { pointerStore } from '../../state/slices/pointer'
import { toolPreviewStore } from '../tools/types'
import { textModeStore } from '../tools'
import type { CellPos } from '../../state/types'
import { boardDiagnostics } from '../../state/validation'
import { prefersReducedMotion } from '../styles/tokens'
import { context2d, glyphSprite } from './canvasSupport'
import { BOARD_PX_H, BOARD_PX_W } from './geometry'
import type { FloatOutline, OverlayEffects, OverlayInput } from './overlayPaint'
import { NO_EFFECTS, liveEffects, paintOverlay } from './overlayPaint'
import { statMarkers } from './overlayModel'
import styles from './BoardViewport.module.css'

/** Overlay margin around the board in device px (locate rings start 24 device px out, §22). */
export function overlayMargin(dpr: number): number {
  return Math.round(32 * (dpr > 0 ? dpr : 1))
}

export interface OverlayCanvasProps {
  /** Integer device scale of the board. */
  readonly scale: number
  readonly dpr: number
  /** Device px around the board covered by the overlay. Default overlayMargin(dpr). */
  readonly margin?: number
  /** The board canvas's current cells (blink-still underline). */
  readonly cellsRef?: { readonly current: Uint16Array | null }
  /** Float outline (the float's tiles are drawn by the board canvas). */
  readonly float?: FloatOutline | null
}

function cellKey(c: CellPos): string {
  return `${c.x},${c.y}`
}

/** The inspected cell when it is on the shown board (Blink wall ray preview, §10.2). */
export function inspectedHere(s: RootState): CellPos | null {
  const r = s.editor.inspected
  return r && r.boardIndex === s.editor.boardIndex ? { x: r.x, y: r.y } : null
}

export interface OverlayViewProps {
  readonly scale: number
  readonly dpr: number
  readonly margin: number
  readonly cells: Uint16Array | null
  readonly float: FloatOutline | null
  readonly reducedMotion: boolean
}

/** Everything the painter needs from the stores (null when the board does not exist). */
export function overlayInputFor(s: RootState, v: OverlayViewProps): OverlayInput | null {
  const board: Board | undefined = s.doc.world.boards[s.editor.boardIndex]
  if (!board) return null
  return {
    world: s.doc.world,
    boardIndex: s.editor.boardIndex,
    board,
    cells: v.cells,
    overlays: s.view.overlays,
    expert: s.prefs.experience === 'expert',
    step: v.scale,
    dpr: v.dpr,
    margin: v.margin,
    cursor: s.editor.cursor,
    mode: s.editor.mode,
    modality: s.editor.modality,
    zztCursor: s.prefs.zztCursor,
    textCaret: s.editor.textCaret,
    shapeAnchor: s.editor.shapeAnchor,
    hover: pointerStore.getState().hover,
    selection: s.editor.selection,
    float: v.float,
    preview: toolPreviewStore.getState().preview,
    // Validator findings, world findings located here and code lint (WP9 boardDiagnostics, §5.3 `O M`).
    diagnostics: boardDiagnostics(s, s.editor.boardIndex),
    ignored: s.doc.meta.ignoredDiagnostics,
    readOnly: board.parseError !== undefined,
    reducedMotion: v.reducedMotion,
    showHandles: s.editor.tool === 'select',
    inspected: inspectedHere(s),
  }
}

function OverlayCanvasImpl({ scale, dpr, margin, cellsRef, float = null }: OverlayCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const m = margin ?? overlayMargin(dpr)
  const props = useRef({ scale, dpr, m, cellsRef, float })
  props.current = { scale, dpr, m, cellsRef, float }
  const effects = useRef<OverlayEffects>(NO_EFFECTS)
  const pending = useRef<{ raf: number | null; timer: ReturnType<typeof setTimeout> | null; at: number }>({ raf: null, timer: null, at: Infinity })
  const paintRef = useRef<() => void>(() => {})
  const scheduleRef = useRef<(delay: number) => void>(() => {})

  const width = BOARD_PX_W * scale + 2 * m
  const height = BOARD_PX_H * scale + 2 * m

  paintRef.current = () => {
    const canvas = ref.current
    const ctx = context2d(canvas)
    if (!canvas || !ctx) return
    const p = props.current
    const s: RootState = appStore.getState()
    const now = performance.now()
    const reduced = prefersReducedMotion()
    const input = overlayInputFor(s, { scale: p.scale, dpr: p.dpr, margin: p.m, cells: p.cellsRef?.current ?? null, float: p.float, reducedMotion: reduced })
    if (!input) return
    effects.current = liveEffects(effects.current, now, reduced)
    const next = paintOverlay(ctx, input, effects.current, now, (ch, attr) => glyphSprite(ch, attr), { width: canvas.width, height: canvas.height })
    if (next !== null) scheduleRef.current(next)
  }

  scheduleRef.current = (delay: number) => {
    const pd = pending.current
    if (typeof window === 'undefined' || !context2d(ref.current)) return
    if (delay <= 0) {
      if (pd.raf !== null) return
      if (pd.timer !== null) {
        clearTimeout(pd.timer)
        pd.timer = null
      }
      pd.raf = requestAnimationFrame(() => {
        pd.raf = null
        pd.at = Infinity
        paintRef.current()
      })
      return
    }
    if (pd.raf !== null) return
    const at = performance.now() + delay
    if (pd.timer !== null && pd.at <= at) return
    if (pd.timer !== null) clearTimeout(pd.timer)
    pd.at = at
    pd.timer = setTimeout(() => {
      pd.timer = null
      pd.at = Infinity
      scheduleRef.current(0)
    }, delay)
  }

  useEffect(() => {
    const schedule = (): void => scheduleRef.current(0)
    let prev = appStore.getState()
    let prevBoardIndex = prev.editor.boardIndex
    let prevBoard: Board | undefined = prev.doc.world.boards[prevBoardIndex]
    let prevFlashId = prev.view.flash?.id ?? -1
    let prevHudTs = prev.view.hud?.ts ?? -1
    const unsubApp = appStore.subscribe((s) => {
      const p = prev
      prev = s
      const e = s.editor
      const pe = p.editor
      const now = performance.now()
      const flash = s.view.flash
      if (flash && flash.id !== prevFlashId) {
        prevFlashId = flash.id
        if (flash.boardIndex === e.boardIndex) {
          effects.current = { ...effects.current, flashes: [...effects.current.flashes.filter((f) => f.kind !== flash.kind || flash.kind !== 'locate'), { rect: flash.rect, kind: flash.kind, start: now }] }
        }
      }
      const hud = s.view.hud
      if (hud && hud.ts !== prevHudTs) {
        prevHudTs = hud.ts
        if (hud.kind === 'refusal') effects.current = { ...effects.current, shake: { start: now } }
      }
      const board = s.doc.world.boards[e.boardIndex]
      if (board !== prevBoard) {
        if (e.boardIndex === prevBoardIndex && prevBoard && board && s.view.overlays.statMarkers && s.doc.worldId === p.doc.worldId) {
          const before = new Set(statMarkers(prevBoard).map(cellKey))
          const born = statMarkers(board).filter((mk) => !before.has(cellKey(mk)))
          if (born.length > 0 && born.length <= 40) {
            effects.current = { ...effects.current, pops: [...effects.current.pops, ...born.map((b) => ({ x: b.x, y: b.y, start: now }))] }
          }
        }
        prevBoard = board
        prevBoardIndex = e.boardIndex
      }
      if (
        s.doc.world !== p.doc.world ||
        e !== pe ||
        s.view.overlays !== p.view.overlays ||
        s.view.flash !== p.view.flash ||
        s.view.hud !== p.view.hud ||
        s.validation !== p.validation ||
        s.prefs.zztCursor !== p.prefs.zztCursor ||
        s.prefs.experience !== p.prefs.experience ||
        s.doc.meta.ignoredDiagnostics !== p.doc.meta.ignoredDiagnostics
      ) {
        schedule()
      }
    })
    let prevRefused = toolPreviewStore.getState().preview?.refused ?? []
    const unsubPreview = toolPreviewStore.subscribe((st) => {
      const refused = st.preview?.refused ?? []
      if (refused !== prevRefused) {
        const keep = new Set(refused.map(cellKey))
        const gone = prevRefused.filter((c) => !keep.has(cellKey(c)))
        if (gone.length) {
          const now = performance.now()
          effects.current = { ...effects.current, refused: [...effects.current.refused, ...gone.map((c) => ({ x: c.x, y: c.y, start: now }))] }
        }
        prevRefused = refused
      }
      schedule()
    })
    const unsubPointer = pointerStore.subscribe((st, ps) => {
      if (st.hover !== ps.hover) schedule()
    })
    // Text caret: shake on an unmappable character, bump at column 60 (WP3's textModeStore, §7.8).
    const unsubText = textModeStore.subscribe((st, ps) => {
      const now = performance.now()
      if (st.shakeId !== ps.shakeId) effects.current = { ...effects.current, shake: { start: now } }
      if (st.bumpId !== ps.bumpId) effects.current = { ...effects.current, bump: { start: now } }
      if (st.shakeId !== ps.shakeId || st.bumpId !== ps.bumpId) schedule()
    })
    const pd = pending.current
    return () => {
      unsubApp()
      unsubPreview()
      unsubPointer()
      unsubText()
      if (pd.raf !== null) cancelAnimationFrame(pd.raf)
      if (pd.timer !== null) clearTimeout(pd.timer)
      pd.raf = null
      pd.timer = null
    }
  }, [])

  useLayoutEffect(() => {
    paintRef.current()
  }, [scale, dpr, m, float, width, height])

  return (
    <canvas
      ref={ref}
      className={styles.overlayCanvas}
      width={width}
      height={height}
      style={{ width: width / dpr, height: height / dpr, left: -m / dpr, top: -m / dpr }}
      data-testid="OverlayCanvas"
      aria-hidden
    />
  )
}

/** The editor overlay (see module comment). */
export const OverlayCanvas = memo(OverlayCanvasImpl)
