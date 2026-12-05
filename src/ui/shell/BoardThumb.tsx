/**
 * A 60×25 board thumbnail (1 px per tile) for the board switcher, drawn from
 * the app's one ThumbnailService cache (boards/thumbnails, UI-SPEC §13.1;
 * q-11): boards are immutable, so the cache is keyed by the board object and
 * shared with the Boards tab, the world map and the inspector.
 */

import { useLayoutEffect, useRef } from 'react'
import type { Board } from '../../core/model'
import { canUseCanvas } from '../../render/support'
import { thumbnailService } from '../boards/thumbnails'
import styles from './BoardThumb.module.css'

export function BoardThumb({ board, scale = 1 }: { board: Board; scale?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !canUseCanvas()) return
    const image = thumbnailService.get(board, 1)
    const ctx = c.getContext('2d')
    if (!image || !ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.drawImage(image, 0, 0)
  }, [board])
  return <canvas ref={ref} width={60} height={25} className={styles.thumb} style={{ width: 60 * scale, height: 25 * scale }} aria-hidden="true" />
}
