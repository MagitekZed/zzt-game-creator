/**
 * A 60×25 board thumbnail (1 px per tile, src/render renderBoardThumbnail),
 * cached per board object (boards are immutable, so identity = revision).
 */

import { useLayoutEffect, useRef } from 'react'
import type { Board } from '../../core/model'
import { renderBoardThumbnail } from '../../render'
import type { ThumbnailImage } from '../../render'
import styles from './BoardThumb.module.css'

const cache = new WeakMap<Board, ThumbnailImage>()

export function thumbnailFor(board: Board): ThumbnailImage {
  let t = cache.get(board)
  if (!t) {
    t = renderBoardThumbnail(board)
    cache.set(board, t)
  }
  return t
}

function canDraw(): boolean {
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

export function BoardThumb({ board, scale = 1 }: { board: Board; scale?: number }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !canDraw() || typeof ImageData === 'undefined') return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const t = thumbnailFor(board)
    ctx.putImageData(new ImageData(new Uint8ClampedArray(t.data), t.width, t.height), 0, 0)
  }, [board])
  return <canvas ref={ref} width={60} height={25} className={styles.thumb} style={{ width: 60 * scale, height: 25 * scale }} aria-hidden="true" />
}
