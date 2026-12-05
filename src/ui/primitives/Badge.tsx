import type { HTMLAttributes, ReactNode } from 'react'
import { cx } from './internal/cx'
import styles from './Badge.module.css'

export type BadgeTone = 'neutral' | 'accent' | 'info' | 'warn' | 'error' | 'block' | 'ok' | 'style'
export type BadgeVariant = 'outline' | 'soft' | 'solid'
export type BadgeShape = 'pill' | 'circle' | 'square'
/** Element badges from UI-SPEC §3.7. */
export type BadgePreset = 'ns' | 'trick' | 'unsafe' | 'stat'

const PRESETS: Record<BadgePreset, { tone: BadgeTone; variant: BadgeVariant; shape: BadgeShape; text: string; title: string }> = {
  ns: { tone: 'info', variant: 'outline', shape: 'pill', text: 'NS', title: 'Non-standard' },
  trick: { tone: 'warn', variant: 'outline', shape: 'pill', text: 'Trick', title: 'Relies on an engine trick' },
  unsafe: { tone: 'block', variant: 'soft', shape: 'pill', text: 'Unsafe', title: 'Can crash or corrupt ZZT' },
  stat: { tone: 'neutral', variant: 'outline', shape: 'circle', text: 'S', title: 'Uses a stat' },
}

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  variant?: BadgeVariant
  shape?: BadgeShape
  /** NS (--info outline) · Trick (--warn outline) · Unsafe (--block-bg fill, --block text) · S (14 px circle). */
  preset?: BadgePreset
  children?: ReactNode
}

/**
 * Small status pill (UI-SPEC §3.7: 11/500, h16). Presets cover the element
 * badges; tones cover counts and states. Colour is never the only signal:
 * badges always carry text, and presets add a title.
 */
export function Badge({ tone, variant, shape, preset, className, children, title, ...rest }: BadgeProps) {
  const p = preset ? PRESETS[preset] : undefined
  const t = tone ?? p?.tone ?? 'neutral'
  const v = variant ?? p?.variant ?? 'soft'
  const s = shape ?? p?.shape ?? 'pill'
  return (
    <span
      className={cx(styles.badge, styles[t], styles[v], s !== 'pill' && styles[s], className)}
      title={title ?? p?.title}
      {...rest}
    >
      {children ?? p?.text}
    </span>
  )
}
