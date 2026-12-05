import { useId, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { NumberField, Tooltip, cx } from '../../primitives'
import { WarningIcon } from '../../icons'
import { SLIDER_MAX } from '../logic/params'
import styles from './widgets.module.css'

export interface ParamSliderProps {
  /** Stored value (0..8 in ZZT's editor; anything 0..255 is shown). */
  value: number
  /** Called with the new stored value (repeatedly while dragging; callers coalesce). */
  onChange: (value: number) => void
  /** Plain label, e.g. "Intelligence". */
  label: string
  /** End labels (§10.2: Slow…Fast, Fast…Slow, else 1…9). */
  ends?: readonly [string, string]
  /** ZZT's prompt (tooltip), e.g. "Intelligence?". */
  prompt?: string
  /** Raw field name for the Expert caption ("P1 = 4"). */
  field?: string
  showRaw?: boolean
  /** One-line explanation under the slider. */
  help?: ReactNode
  /** Warning text for out-of-range values (04 §5.13 explanation). */
  warning?: ReactNode
  /** Largest storable value (255 for P1/P2; 127 for the firing rate bits). */
  rawMax?: number
  disabled?: boolean
  /** Several stats with different values (multi-cell selection): shows "—". */
  mixed?: boolean
  className?: string
}

const SEGMENTS = SLIDER_MAX + 1

/**
 * ZZT's 9-step parameter slider (UI-SPEC §10.2): 9 segments storing 0–8,
 * labelled 1–9. ←/→ ±1, digits 1–9 set value = digit − 1 (ZZT), Home/End =
 * 0/8. Out-of-range stored values show hatched segments, "Custom: n", a
 * number field and a warning chip.
 */
export function ParamSlider({
  value,
  onChange,
  label,
  ends = ['1', '9'],
  prompt,
  field,
  showRaw,
  help,
  warning,
  rawMax = 255,
  disabled,
  mixed = false,
  className,
}: ParamSliderProps) {
  const labelId = useId()
  const helpId = useId()
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dragging = useRef(false)
  const custom = !mixed && (value > SLIDER_MAX || value < 0)
  const shown = Math.max(0, Math.min(SLIDER_MAX, value))

  const set = (v: number): void => {
    if (disabled) return
    const c = Math.max(0, Math.min(SLIDER_MAX, v))
    if (c !== value || mixed) onChange(c)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled || e.ctrlKey || e.altKey || e.metaKey) return
    let next: number | null = null
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = (custom ? SLIDER_MAX : shown) - 1
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next = custom ? SLIDER_MAX : shown + 1
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = SLIDER_MAX
        break
      default: {
        const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)
        const d = m ? Number(m[1]) : /^[1-9]$/.test(e.key) ? Number(e.key) : 0
        if (d > 0 && !e.shiftKey) next = d - 1
      }
    }
    if (next === null) return
    e.preventDefault()
    set(next)
  }

  const segmentAt = (clientX: number): number | null => {
    const el = trackRef.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    if (r.width <= 0) return null
    return Math.max(0, Math.min(SLIDER_MAX, Math.floor(((clientX - r.left) / r.width) * SEGMENTS)))
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || e.button !== 0) return
    dragging.current = true
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* jsdom / synthetic pointers */
    }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragging.current) return
    const s = segmentAt(e.clientX)
    if (s !== null) set(s)
  }
  const onPointerUp = (): void => {
    dragging.current = false
  }

  const ariaText = mixed ? 'Mixed values' : custom ? `Custom value ${value}` : `${shown + 1} of 9${ends[0] !== '1' ? ` (${ends[0]} to ${ends[1]})` : ''}`

  return (
    <div className={cx(styles.slider, className)}>
      <div className={styles.sliderHead}>
        <Tooltip content={prompt ? `ZZT prompt: ${prompt}` : undefined}>
          <span id={labelId} className={styles.sliderLabel}>
            {label}
          </span>
        </Tooltip>
        <span className={styles.sliderValue}>{mixed ? '—' : custom ? `Custom: ${value}` : `${shown + 1} / 9`}</span>
      </div>
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelId}
        aria-describedby={help ? helpId : undefined}
        aria-valuemin={1}
        aria-valuemax={9}
        aria-valuenow={custom || mixed ? undefined : shown + 1}
        aria-valuetext={ariaText}
        aria-disabled={disabled || undefined}
        className={cx(styles.track, custom && styles.trackCustom, disabled && styles.disabled)}
        ref={trackRef}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {Array.from({ length: SEGMENTS }, (_, i) => (
          <span
            key={i}
            data-segment={i}
            className={cx(styles.segment, !custom && !mixed && i <= shown && styles.segmentOn, custom && styles.segmentHatched)}
            onPointerDown={(e) => {
              if (disabled || e.button !== 0) return
              set(i)
            }}
          />
        ))}
      </div>
      <div className={styles.sliderEnds} aria-hidden="true">
        <span>{ends[0]}</span>
        {showRaw && field && (
          <span className={styles.raw}>
            {field} = {value}
          </span>
        )}
        <span>{ends[1]}</span>
      </div>
      {custom && (
        <div className={styles.customRow}>
          <NumberField
            value={value}
            min={0}
            max={rawMax}
            onChange={(v) => !disabled && v !== value && onChange(v)}
            aria-label={`${label} (custom value)`}
            disabled={disabled}
            className={styles.customField}
          />
          <span className={styles.warnChip} role="note">
            <WarningIcon size={14} aria-hidden="true" />
            <span>{warning ?? "Outside the 1–9 range of ZZT's editor."}</span>
          </span>
        </div>
      )}
      {help && (
        <p id={helpId} className={styles.help}>
          {help}
        </p>
      )}
    </div>
  )
}
