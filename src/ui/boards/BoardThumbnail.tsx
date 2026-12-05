import { useLayoutEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import { BOARD_HEIGHT, BOARD_WIDTH } from '../../core/model'
import { useStore } from '../../state/store'
import { cx, useDevicePixelRatio } from '../primitives'
import { useThumbnail } from './thumbnails'
import styles from './BoardThumbnail.module.css'

export interface BoardThumbnailProps {
  readonly boardIndex: number
  /** CSS pixels per tile (rows 2 → 120×50, map nodes 3 → 180×75, switcher 1 → 60×25). */
  readonly scale: number
  readonly className?: string
  readonly style?: CSSProperties
}

/**
 * A board thumbnail (§13.1): crisp nearest-neighbour pixels at a whole number
 * of device pixels per tile, 1 px `--border-subtle` frame. Undecodable boards
 * show a hatched placeholder (§19). Decorative: rows and nodes carry the text.
 */
export function BoardThumbnail({ boardIndex, scale, className, style }: BoardThumbnailProps) {
  const dpr = useDevicePixelRatio()
  const opaque = useStore((s) => s.doc.world.boards[boardIndex]?.parseError !== undefined)
  const image = useThumbnail(boardIndex, 1)
  const ref = useRef<HTMLCanvasElement | null>(null)
  const k = Math.max(1, Math.round(scale * dpr))

  useLayoutEffect(() => {
    const c = ref.current
    if (!c || !image) return
    c.width = BOARD_WIDTH * k
    c.height = BOARD_HEIGHT * k
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(image, 0, 0, c.width, c.height)
  }, [image, k])

  const size: CSSProperties = { width: BOARD_WIDTH * scale, height: BOARD_HEIGHT * scale, ...style }
  if (opaque) return <span className={cx(styles.thumb, styles.opaque, className)} style={size} aria-hidden="true" />
  return (
    <span className={cx(styles.thumb, className)} style={size} aria-hidden="true">
      {image && <canvas ref={ref} className={styles.canvas} />}
    </span>
  )
}
