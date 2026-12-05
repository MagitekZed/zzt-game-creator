import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cx } from './internal/cx'
import { firstEnabledIndex, rovingTarget } from './internal/roving'
import { Tooltip } from './Tooltip'
import styles from './Segmented.module.css'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  icon?: ReactNode
  disabled?: boolean
  /** Tooltip (e.g. the shortcut hint). */
  tooltip?: ReactNode
  /** Accessible name when `label` is not text (icon-only segments). */
  'aria-label'?: string
}

export interface SegmentedProps<T extends string> {
  value: T
  options: ReadonlyArray<SegmentedOption<T>>
  onChange: (value: T) => void
  'aria-label'?: string
  'aria-labelledby'?: string
  /** md h28 (default) · sm h24. */
  size?: 'sm' | 'md'
  fullWidth?: boolean
  disabled?: boolean
  className?: string
}

/**
 * Segmented control (UI-SPEC §3.7: h28, track --bg-input, selected
 * --bg-active), e.g. [Board | Map]. A radiogroup with roving focus: arrow
 * keys move and select, Home/End jump, Tab leaves the group.
 * data-scope="global" keeps board keys (arrows, letters) out while a
 * segment has focus (WP0a InputDispatcher).
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  fullWidth,
  disabled,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
}: SegmentedProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const enabled = options.map((o) => !disabled && !o.disabled)
  const selected = options.findIndex((o) => o.value === value)
  const tabStop = selected >= 0 && enabled[selected] ? selected : firstEnabledIndex(enabled)

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const target = rovingTarget(e.key, enabled, index)
    if (target === null) return
    e.preventDefault()
    if (target < 0) return
    refs.current[target]?.focus()
    const opt = options[target]
    if (opt.value !== value) onChange(opt.value)
  }

  return (
    <div
      role="radiogroup"
      data-scope="global"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      aria-disabled={disabled || undefined}
      className={cx(styles.group, size === 'sm' && styles.sm, fullWidth && styles.fullWidth, className)}
    >
      {options.map((opt, i) => {
        const checked = opt.value === value
        const button = (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-disabled={!enabled[i] || undefined}
            aria-label={opt['aria-label']}
            tabIndex={i === tabStop ? 0 : -1}
            className={styles.option}
            onClick={() => {
              if (enabled[i] && !checked) onChange(opt.value)
            }}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {opt.icon !== undefined && <span aria-hidden="true">{opt.icon}</span>}
            {opt.label !== undefined && opt.label !== null && <span className={styles.optionLabel}>{opt.label}</span>}
          </button>
        )
        return opt.tooltip !== undefined ? (
          <Tooltip key={opt.value} content={opt.tooltip}>
            {button}
          </Tooltip>
        ) : (
          button
        )
      })}
    </div>
  )
}
