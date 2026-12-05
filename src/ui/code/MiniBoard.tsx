/**
 * The live board preview shown while the Code panel is maximised (UI-SPEC
 * §11.1): the board at device scale 1 (one font pixel per device pixel),
 * redrawn when the board changes; blinking cells follow the shared clock.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { renderBoardCells } from '../../core/render'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { sharedBlinkClock } from '../../render/blink'
import { useStore } from '../../state/store'
import { useDevicePixelRatio } from '../primitives'
import { paintGrid } from './paintGrid'
import styles from './CodePanel.module.css'

export function MiniBoard({ boardIndex }: { readonly boardIndex: number }) {
  const board = useStore((s) => s.doc.world.boards[boardIndex])
  const animate = useStore((s) => s.view.overlays.blink === 'animate')
  const dpr = useDevicePixelRatio()
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const [blinkOn, setBlinkOn] = useState(true)
  useEffect(() => {
    if (!animate) {
      setBlinkOn(true)
      return
    }
    const clock = sharedBlinkClock()
    setBlinkOn(clock.blinkOn)
    return clock.subscribe(setBlinkOn)
  }, [animate])
  useLayoutEffect(() => {
    if (!board || !canvas.current) return
    paintGrid(canvas.current, { cols: BOARD_WIDTH, rows: BOARD_HEIGHT, cells: renderBoardCells(board) }, 1, dpr, blinkOn)
  }, [board, dpr, blinkOn])
  if (!board) return null
  return (
    <div className={styles.miniColumn}>
      <canvas ref={canvas} className={styles.miniCanvas} role="img" aria-label={`Board ${boardIndex} (live preview)`} />
      <div className={styles.miniCaption}>Board {boardIndex} · live</div>
    </div>
  )
}
