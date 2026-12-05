/**
 * Rulers (UI-SPEC §5.2): 16 px strips above and left of the board, a 1 px
 * tick per cell, 10 px mono labels at 1, 5, 10 … (multiples of 10 only
 * below 2×). The keyboard cursor's column/row gets a 2 px --accent tick and
 * a --text-1 label. Drawn on canvases at device resolution and redrawn
 * imperatively when the cursor moves (no React renders).
 */

import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { appStore } from '../../state/store'
import { CHROME_COLORS, FONT_FAMILIES } from '../styles/tokens'
import { context2d } from './canvasSupport'
import { RULER_PX, rulerLabels } from './geometry'
import styles from './BoardViewport.module.css'

export interface RulersProps {
  /** CSS size of one cell. */
  readonly cellW: number
  readonly cellH: number
  readonly dpr: number
  readonly cssScale: number
}

function drawRuler(canvas: HTMLCanvasElement | null, horizontal: boolean, count: number, cell: number, dpr: number, cssScaleValue: number, current: number): void {
  const ctx = context2d(canvas)
  if (!canvas || !ctx) return
  const w = canvas.width
  const h = canvas.height
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = CHROME_COLORS.bgPanel
  ctx.fillRect(0, 0, w, h)
  const labels = new Set(rulerLabels(count, cssScaleValue))
  ctx.font = `${Math.round(10 * dpr)}px "${FONT_FAMILIES.mono}", ui-monospace, monospace`
  ctx.textBaseline = 'middle'
  const strip = RULER_PX * dpr
  for (let i = 1; i <= count; i++) {
    const start = Math.round((i - 1) * cell * dpr)
    const isCur = i === current
    const tickLen = labels.has(i) ? Math.round(5 * dpr) : Math.round(3 * dpr)
    ctx.fillStyle = isCur ? CHROME_COLORS.accent : CHROME_COLORS.borderStrong
    const thick = isCur ? Math.max(2, Math.round(2 * dpr)) : 1
    if (horizontal) ctx.fillRect(start, h - (isCur ? strip * 0.45 : tickLen), thick, isCur ? strip * 0.45 : tickLen)
    else ctx.fillRect(w - (isCur ? strip * 0.45 : tickLen), start, isCur ? strip * 0.45 : tickLen, thick)
    if (labels.has(i) || isCur) {
      ctx.fillStyle = isCur ? CHROME_COLORS.text1 : CHROME_COLORS.text3
      const text = String(i)
      const mid = start + (cell * dpr) / 2
      if (horizontal) {
        ctx.textAlign = 'center'
        ctx.fillText(text, Math.min(w - 2 * dpr, Math.max(4 * dpr, mid)), h * 0.4)
      } else {
        ctx.textAlign = 'right'
        ctx.fillText(text, w - 6 * dpr, mid)
      }
    }
  }
}

function RulersImpl({ cellW, cellH, dpr, cssScale }: RulersProps) {
  const top = useRef<HTMLCanvasElement | null>(null)
  const left = useRef<HTMLCanvasElement | null>(null)
  const draw = useRef<() => void>(() => {})
  draw.current = () => {
    const c = appStore.getState().editor.cursor
    drawRuler(top.current, true, BOARD_WIDTH, cellW, dpr, cssScale, c.x)
    drawRuler(left.current, false, BOARD_HEIGHT, cellH, dpr, cssScale, c.y)
  }
  useLayoutEffect(() => draw.current(), [cellW, cellH, dpr, cssScale])
  useEffect(
    () =>
      appStore.subscribe(
        (s) => s.editor.cursor,
        () => draw.current(),
      ),
    [],
  )
  const boardW = cellW * BOARD_WIDTH
  const boardH = cellH * BOARD_HEIGHT
  return (
    <>
      <canvas
        ref={top}
        className={styles.rulerTop}
        width={Math.round(boardW * dpr)}
        height={Math.round(RULER_PX * dpr)}
        style={{ width: boardW, height: RULER_PX }}
        aria-hidden
        data-testid="RulerTop"
      />
      <canvas
        ref={left}
        className={styles.rulerLeft}
        width={Math.round(RULER_PX * dpr)}
        height={Math.round(boardH * dpr)}
        style={{ width: RULER_PX, height: boardH }}
        aria-hidden
        data-testid="RulerLeft"
      />
    </>
  )
}

export const Rulers = memo(RulersImpl)
