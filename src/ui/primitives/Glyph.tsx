import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { sharedBlinkClock } from '../../render/blink'
import { EGA_8X14_CELL_H, EGA_8X14_CELL_W } from '../../render/font'
import { deviceScaleFor, glyphAtlas, type GlyphBlinkMode } from './glyphAtlas'
import { cx } from './internal/cx'
import { useDevicePixelRatio } from './internal/useDevicePixelRatio'
import styles from './Glyph.module.css'

export interface GlyphProps {
  /** CP437 code 0..255. */
  char: number
  /** ZZT text attribute: fg bits 0–3, bg bits 4–6, bit 7 blink. */
  attr: number
  /** Integer CSS scale (1 = 8×14 CSS px). Default 1. */
  scale?: number
  /**
   * Blink handling for attributes with bit 7: true / 'animate' blinks with
   * the shared BlinkClock (0.534 s, like the board and Zeta); false / 'still'
   * (default) always shows the glyph; 'bright' shows bright backgrounds.
   */
  blink?: boolean | GlyphBlinkMode
  /** Accessible name (role="img"); without it the glyph is decorative (aria-hidden). */
  label?: string
  className?: string
  style?: CSSProperties
}

function canDraw(): boolean {
  // jsdom has no canvas: skip drawing quietly instead of logging "not implemented".
  return typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent)
}

/**
 * One CP437 cell drawn from the EGA 8×14 bitmap (UI-SPEC §3.4, C4): the
 * same pixels as the board, at an integer scale, crisp at any DPR (backing
 * store in whole device pixels, nearest-neighbour). Bitmaps come from the
 * shared GlyphAtlas.
 */
export function Glyph({ char, attr, scale = 1, blink = 'still', label, className, style }: GlyphProps) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const dpr = useDevicePixelRatio()
  const s = Math.max(1, Math.round(scale))
  const k = deviceScaleFor(s, dpr)
  const mode: GlyphBlinkMode = blink === true ? 'animate' : blink === false ? 'still' : blink
  const blinks = mode === 'animate' && (attr & 0x80) !== 0
  const [blinkOn, setBlinkOn] = useState(true)

  useEffect(() => {
    if (!blinks) return
    const clock = sharedBlinkClock()
    setBlinkOn(clock.blinkOn)
    return clock.subscribe(setBlinkOn)
  }, [blinks])

  const phase = blinks ? blinkOn : true
  useLayoutEffect(() => {
    const canvas = ref.current
    if (!canvas || !canDraw()) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    glyphAtlas.draw(ctx, char, attr, k, phase, 0, 0, mode === 'bright')
  }, [char, attr, k, phase, mode])

  return (
    <canvas
      ref={ref}
      width={EGA_8X14_CELL_W * k}
      height={EGA_8X14_CELL_H * k}
      role={label !== undefined ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      data-char={char}
      data-attr={attr}
      className={cx(styles.glyph, className)}
      style={{ width: EGA_8X14_CELL_W * s, height: EGA_8X14_CELL_H * s, ...style }}
    />
  )
}
