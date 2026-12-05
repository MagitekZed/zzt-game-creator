/**
 * BoardCanvas (UI-SPEC §5.1, §2.3, §24.3 WP2): the authentic tile layer.
 *
 * Cells come from core renderBoardCells (editor or game definitions, tick,
 * darkness, torch — never mutating the board) and are painted by the
 * src/render CellBlitter into a 480×350 back buffer that repaints only the
 * cells that changed (a full recompute + diff redraws every changed cell and
 * its line-wall neighbours, whose joins core recomputes) and, on a blink
 * phase flip, only the blinking cells. The changed rectangle is copied to
 * the visible canvas at the integer device scale (nearest neighbour), whose
 * backing store is 480·s × 350·s device px and CSS size that / DPR.
 *
 * One shared BlinkClock (src/render) drives blink; nothing is drawn while
 * the document is hidden.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { Board } from '../../core/model'
import { renderBoardCells } from '../../core/render'
import { CellBlitter, sharedBlinkClock } from '../../render'
import type { BlinkMode } from '../../state/types'
import { canUseCanvas, context2d } from './canvasSupport'
import { BOARD_PX_H, BOARD_PX_W } from './geometry'
import styles from './BoardViewport.module.css'

export interface BoardCanvasProps {
  readonly board: Board
  /** 'editor' = ZZT's editor definitions (Invisible as ░); 'game' = the play view. Default 'editor'. */
  readonly mode?: 'editor' | 'game'
  /** Apply darkness (dark preview of a dark board). */
  readonly dark?: boolean
  /** Light a torch around the player (with `dark`). */
  readonly torch?: boolean
  /** Animate (shared BlinkClock) · Still (glyph always shown) · Bright backgrounds (non-authentic). Default 'animate'. */
  readonly blinkMode?: BlinkMode
  /** CurrentTick for tick-animated DrawProcs (0 = ZZT's editor). */
  readonly tick?: number
  /** Integer device scale. Default 1. */
  readonly scale?: number
  /** Device pixel ratio for the CSS size. Default window.devicePixelRatio. */
  readonly dpr?: number
  /** Receives the rendered cells after each render (overlay uses them for blink markers). */
  readonly onCells?: (cells: Uint16Array) => void
  readonly className?: string
}

interface PaintState {
  off: HTMLCanvasElement | null
  offCtx: CanvasRenderingContext2D | null
  blitter: CellBlitter
  /** Device scale the visible canvas holds a full copy for (0 = needs a full copy). */
  copiedScale: number
}

function hasBlink(cells: Uint16Array): boolean {
  for (let i = 0; i < cells.length; i++) if (cells[i] & 0x8000) return true
  return false
}

function BoardCanvasImpl({
  board,
  mode = 'editor',
  dark = false,
  torch = false,
  blinkMode = 'animate',
  tick = 0,
  scale = 1,
  dpr,
  onCells,
  className,
}: BoardCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const state = useRef<PaintState | null>(null)
  const s = Math.max(1, Math.trunc(scale))
  const ratio = dpr ?? (typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1)

  const cells = useMemo(
    () => renderBoardCells(board, { mode, tick, dark, ...(dark && torch ? { torch: 'player' as const } : {}) }),
    [board, mode, tick, dark, torch],
  )
  const blinking = useMemo(() => hasBlink(cells), [cells])
  const cellsRef = useRef(cells)
  cellsRef.current = cells

  const paint = (): void => {
    const canvas = ref.current
    const ctx = context2d(canvas)
    if (!canvas || !ctx) return
    let st = state.current
    if (!st) {
      st = { off: null, offCtx: null, blitter: new CellBlitter(60, 25), copiedScale: 0 }
      state.current = st
    }
    if (!st.off) {
      st.off = document.createElement('canvas')
      st.off.width = BOARD_PX_W
      st.off.height = BOARD_PX_H
      st.offCtx = st.off.getContext('2d')
    }
    if (!st.offCtx) return
    st.blitter.setHighBackground(blinkMode === 'bright')
    const blinkOn = blinkMode === 'animate' ? sharedBlinkClock().blinkOn : true
    const rect = st.blitter.draw(st.offCtx, cellsRef.current, blinkOn)
    ctx.imageSmoothingEnabled = false
    if (st.copiedScale !== s) {
      ctx.drawImage(st.off, 0, 0, BOARD_PX_W, BOARD_PX_H, 0, 0, BOARD_PX_W * s, BOARD_PX_H * s)
      st.copiedScale = s
    } else if (rect) {
      ctx.drawImage(st.off, rect.x, rect.y, rect.width, rect.height, rect.x * s, rect.y * s, rect.width * s, rect.height * s)
    }
  }
  const paintRef = useRef(paint)
  paintRef.current = paint

  // Resizing the canvas clears it: the next paint copies the whole back buffer.
  useLayoutEffect(() => {
    if (state.current) state.current.copiedScale = 0
  }, [s])

  useLayoutEffect(() => {
    paintRef.current()
    onCells?.(cells)
  }, [cells, s, blinkMode, onCells])

  useEffect(() => {
    if (blinkMode !== 'animate' || !blinking || !canUseCanvas()) return
    const clock = sharedBlinkClock()
    const off = clock.subscribe(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      paintRef.current()
    })
    const onVisible = (): void => {
      if (!document.hidden) paintRef.current()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      off()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [blinkMode, blinking])

  return (
    <canvas
      ref={ref}
      className={className ?? styles.boardCanvas}
      width={BOARD_PX_W * s}
      height={BOARD_PX_H * s}
      style={{ width: (BOARD_PX_W * s) / ratio, height: (BOARD_PX_H * s) / ratio }}
      data-testid="BoardCanvas"
      data-scale={s}
      data-blink={blinkMode}
      aria-hidden
    />
  )
}

/** The authentic board layer (see module comment). */
export const BoardCanvas = memo(BoardCanvasImpl)
