import { useId, useRef, type KeyboardEvent } from 'react'
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon } from '../../icons'
import { cx } from '../../primitives'
import { DIRECTION_STEPS, directionOf, type DirectionName } from '../logic/format'
import styles from './widgets.module.css'

export interface DirectionPadProps {
  stepX: number
  stepY: number
  onChange: (step: { stepX: number; stepY: number }) => void
  /** Group label, e.g. "Pushes". */
  label: string
  /** Offer the centre "Idle" (0, 0) button (Object walk only). */
  allowIdle?: boolean
  /** Meaning of the current value, e.g. "Pushes north". */
  meaning?: string
  disabled?: boolean
  className?: string
}

const CELLS: readonly (DirectionName | null)[] = [null, 'north', null, 'west', 'idle', 'east', null, 'south', null]

const ICONS = {
  north: ChevronUpIcon,
  south: ChevronDownIcon,
  west: ChevronLeftIcon,
  east: ChevronRightIcon,
} as const

const KEY_DIR: Readonly<Record<string, DirectionName>> = {
  ArrowUp: 'north',
  ArrowDown: 'south',
  ArrowLeft: 'west',
  ArrowRight: 'east',
}

/**
 * Direction chooser (UI-SPEC §10.2): a 3×3 pad of 28×28 buttons (↑ ← → ↓,
 * centre "Idle" only where meaningful). Arrow keys choose a direction
 * directly; the selected button uses --accent-fill; a meaning label explains
 * the value. Diagonal or long steps show as "Custom".
 */
export function DirectionPad({ stepX, stepY, onChange, label, allowIdle = false, meaning, disabled, className }: DirectionPadProps) {
  const labelId = useId()
  const refs = useRef<Partial<Record<DirectionName, HTMLButtonElement | null>>>({})
  const current = directionOf(stepX, stepY)

  const choose = (d: DirectionName, focus = false): void => {
    if (disabled) return
    if (d === 'idle' && !allowIdle) return
    const [dx, dy] = DIRECTION_STEPS[d]
    if (dx !== stepX || dy !== stepY) onChange({ stepX: dx, stepY: dy })
    if (focus) refs.current[d]?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    const d = KEY_DIR[e.key]
    if (!d) return
    e.preventDefault()
    choose(d, true)
  }

  const tabStop: DirectionName = current !== null && (current !== 'idle' || allowIdle) ? current : 'north'

  return (
    <div className={cx(styles.padWrap, className)}>
      <div role="radiogroup" aria-labelledby={labelId} aria-disabled={disabled || undefined} className={styles.pad} onKeyDown={onKeyDown}>
        <span id={labelId} className="zgc-sr-only">
          {label}
        </span>
        {CELLS.map((d, i) => {
          if (d === null || (d === 'idle' && !allowIdle)) return <span key={i} className={styles.padEmpty} aria-hidden="true" />
          const Icon = d === 'idle' ? null : ICONS[d]
          const name = d === 'idle' ? 'Idle' : d[0].toUpperCase() + d.slice(1)
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={current === d}
              aria-label={name}
              aria-disabled={disabled || undefined}
              tabIndex={d === tabStop ? 0 : -1}
              title={name}
              className={styles.padButton}
              ref={(el) => {
                refs.current[d] = el
              }}
              onClick={() => choose(d)}
            >
              {Icon ? <Icon size={16} aria-hidden="true" /> : <span aria-hidden="true">·</span>}
            </button>
          )
        })}
      </div>
      <span className={styles.padMeaning} aria-live="polite">
        {current === null ? `Custom step (${stepX}, ${stepY}). ` : ''}
        {meaning}
      </span>
    </div>
  )
}
