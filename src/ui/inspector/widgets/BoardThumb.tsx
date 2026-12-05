import { useLayoutEffect, useRef } from 'react'
import type { Board } from '../../../core/model'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../../core/model'
import { renderBoardThumbnail } from '../../../render'
import type { ThumbnailImage } from '../../../render'
import { cx } from '../../primitives'
import { useBoard } from '../hooks'
import styles from './widgets.module.css'

const cache = new WeakMap<Board, ThumbnailImage>()

/** 60×25 thumbnail pixels of a board (one per tile), cached per board object. */
export function boardThumbnail(board: Board): ThumbnailImage {
  let t = cache.get(board)
  if (!t) {
    t = renderBoardThumbnail(board)
    cache.set(board, t)
  }
  return t
}

function canDraw(): boolean {
  // jsdom has no canvas; skip quietly there.
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

export interface BoardThumbProps {
  boardIndex: number
  /** CSS size. Default 48×35 (the board's 480×350 aspect at 1/10). */
  width?: number
  height?: number
  className?: string
  label?: string
}

/** A board thumbnail (src/render renderBoardThumbnail) redrawn only when that board changes. */
export function BoardThumb({ boardIndex, width = 48, height = 35, className, label }: BoardThumbProps) {
  const board = useBoard(boardIndex)
  const ref = useRef<HTMLCanvasElement | null>(null)
  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !board || !canDraw()) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    const t = boardThumbnail(board)
    ctx.putImageData(new ImageData(new Uint8ClampedArray(t.data), t.width, t.height), 0, 0)
  }, [board])
  return (
    <canvas
      ref={ref}
      width={BOARD_WIDTH}
      height={BOARD_HEIGHT}
      className={cx(styles.thumb, className)}
      style={{ width, height }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  )
}
