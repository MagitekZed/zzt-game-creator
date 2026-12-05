/**
 * A board thumbnail (60 × 25 pixels, one per tile; src/render
 * renderBoardThumbnail) shown crisp at any CSS size: the backing store is
 * the 60 × 25 image itself, scaled with `image-rendering: pixelated`.
 * 240 × 175 is exactly 4 × 7 CSS px per tile (half an 8 × 14 cell).
 */

import { useEffect, useRef } from 'react'
import type { CSSProperties } from 'react'
import type { StoredThumb } from '../../state/persistence/types'
import styles from './files.module.css'

function canDraw(): boolean {
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

export interface WorldThumbProps {
  readonly thumb: StoredThumb | null
  readonly width: number
  readonly height: number
  /** Accessible name; decorative when omitted. */
  readonly label?: string
  readonly className?: string
}

export function WorldThumb({ thumb, width, height, label, className }: WorldThumbProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c || !thumb || !canDraw()) return
    c.width = thumb.width
    c.height = thumb.height
    const ctx = c.getContext('2d')
    if (!ctx) return
    const img = ctx.createImageData(thumb.width, thumb.height)
    img.data.set(thumb.data)
    ctx.putImageData(img, 0, 0)
  }, [thumb])
  const style: CSSProperties = { width, height }
  return (
    <canvas
      ref={ref}
      className={[styles.thumb, className].filter(Boolean).join(' ')}
      style={style}
      width={60}
      height={25}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    />
  )
}
