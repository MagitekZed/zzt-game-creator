import { useLayoutEffect, useRef } from 'react'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../../core/model'
import { canUseCanvas } from '../../../render/support'
import { useThumbnail } from '../../boards/thumbnails'
import { cx } from '../../primitives'
import styles from './widgets.module.css'

export interface BoardThumbProps {
  boardIndex: number
  /** CSS size. Default 48×35 (the board's 480×350 aspect at 1/10). */
  width?: number
  height?: number
  className?: string
  label?: string
}

/**
 * A board thumbnail from the app's one ThumbnailService (boards/thumbnails
 * useThumbnail, UI-SPEC §13.1; q-11): one shared cache, and while a stroke is
 * open (or right after a change) it keeps the previous image and redraws 300
 * ms after the last change, never on every stroke cell.
 */
export function BoardThumb({ boardIndex, width = 48, height = 35, className, label }: BoardThumbProps) {
  const image = useThumbnail(boardIndex, 1)
  const ref = useRef<HTMLCanvasElement | null>(null)
  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !image || !canUseCanvas()) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.drawImage(image, 0, 0)
  }, [image])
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
