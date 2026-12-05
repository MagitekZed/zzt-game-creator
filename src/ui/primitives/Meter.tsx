import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from './internal/cx'
import { Tooltip } from './Tooltip'
import styles from './Meter.module.css'

export type MeterLevel = 'normal' | 'warn' | 'block'

const RANK: Record<MeterLevel, number> = { normal: 0, warn: 1, block: 2 }

/**
 * Meter colour level: 'block' at or above `blockAt` (default `max`),
 * 'warn' at or above `warnAt`, else 'normal'.
 */
export function meterLevel(value: number, max: number, warnAt?: number, blockAt?: number): MeterLevel {
  if (value >= (blockAt ?? max)) return 'block'
  if (warnAt !== undefined && value >= warnAt) return 'warn'
  return 'normal'
}

export interface MeterProps {
  /** Short label, e.g. "BYTES" (rendered uppercase, --t-micro). */
  label: string
  value: number
  max: number
  /** Warn threshold (inclusive). */
  warnAt?: number
  /** Block threshold (inclusive). Default `max`. For "over the limit" semantics pass max + 1. */
  blockAt?: number
  /** Explicit level (overrides the thresholds). */
  level?: MeterLevel
  /** Value text shown, e.g. "14.9k / 20k". Default "value / max". */
  display?: ReactNode
  /** Screen-reader value, e.g. "14,900 of 20,000 bytes". */
  valueText?: string
  /** Label + value only, no bar (M breakpoint). */
  compact?: boolean
  /** Makes the meter a button (opens the MeterPopover). */
  onClick?: () => void
  /** Tooltip text. */
  tooltip?: ReactNode
  className?: string
}

/**
 * Limit meter (UI-SPEC §3.7, §14.2): role="meter" with aria-valuetext.
 * Crossing into warn/block pulses the value once (1→1.12→1, 240 ms);
 * reaching full shakes the bar once (3 px). Never colour alone: the value
 * is always shown as a number.
 */
export function Meter({
  label,
  value,
  max,
  warnAt,
  blockAt,
  level: forced,
  display,
  valueText,
  compact,
  onClick,
  tooltip,
  className,
}: MeterProps) {
  const level = forced ?? meterLevel(value, max, warnAt, blockAt)
  const full = value >= max
  const prev = useRef({ level, full })
  const [pulse, setPulse] = useState(0)
  const [shake, setShake] = useState(0)

  useEffect(() => {
    const p = prev.current
    if (RANK[level] > RANK[p.level]) setPulse((n) => n + 1)
    if (full && !p.full) setShake((n) => n + 1)
    prev.current = { level, full }
  }, [level, full])

  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0
  // role="meter" has presentational children, so the optional button is a
  // sibling of the meter (inside a positioned wrapper), never a child of it.
  const meter = (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuetext={valueText}
      data-level={level}
      className={cx(
        styles.meter,
        level === 'warn' && styles.warn,
        level === 'block' && styles.block,
        compact && styles.compact,
        onClick && styles.interactive,
        !onClick && className,
      )}
    >
      <div className={styles.row}>
        <span className={styles.label} aria-hidden="true">
          {label}
        </span>
        <span key={`v${pulse}`} className={cx(styles.value, pulse > 0 && styles.pulse)} aria-hidden="true">
          {display ?? `${value} / ${max}`}
        </span>
      </div>
      {!compact && (
        <div key={`t${shake}`} className={cx(styles.track, shake > 0 && styles.shake)} aria-hidden="true">
          <div className={styles.fill} style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
    </div>
  )
  const body = onClick ? (
    <div className={cx(styles.wrap, compact && styles.compact, className)}>
      {meter}
      <button
        type="button"
        className={styles.hit}
        aria-label={`${label}: ${valueText ?? `${value} of ${max}`}. Show details`}
        aria-haspopup="dialog"
        onClick={onClick}
      />
    </div>
  ) : (
    meter
  )
  return tooltip !== undefined ? <Tooltip content={tooltip}>{body}</Tooltip> : body
}
